import { useState, useMemo } from "react";
import * as XLSX from "xlsx";
import { T } from "../theme";
import { money } from "../utils";
import { Tarjeta, KPI, EncabezadoSeccion, Btn, Sel, Ico } from "../components/ui";
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Legend } from "recharts";
import { CustomReportBuilder } from "./CustomReportBuilder";
import { sileo } from "../utils/sileo";

const COLORS = ["#111111", "#16A34A", "#D97706", "#2563EB", "#DC2626", "#7C3AED", "#0F766E"];

export const Reportes = (props) => {
  const { db, guardarEnSupa, eliminarDeSupa } = props;
  const pipelines = db.pipelines || [];
  const [filtros, setFiltros] = useState({
    pipeline_id: pipelines[0]?.id || "",
    responsable: "todos"
  });

  const responsables = ["todos", ...Array.from(new Set((db.usuariosApp || []).map(u => u.name).filter(Boolean)))];
  const s = k => e => setFiltros(p => ({ ...p, [k]: e.target.value }));

  const pl = pipelines.find(p => p.id === filtros.pipeline_id) || pipelines[0];
  const plId = pl?.id || "";

  const deals = useMemo(() => {
    return (db.deals || []).filter(d =>
      (!plId || d.pipeline_id === plId) &&
      (filtros.responsable === "todos" || d.responsable === filtros.responsable)
    );
  }, [db.deals, plId, filtros.responsable]);

  const etapas = useMemo(
    () => (pl?.etapas || []).slice().sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0)),
    [pl]
  );

  const stageById = useMemo(() => {
    const m = new Map();
    etapas.forEach(e => m.set(e.id, e));
    return m;
  }, [etapas]);

  const isWonStage = (et) => Boolean(et && (et.es_ganado || /ganad|exito|éxito/i.test(et.nombre || "")));
  const isLostStage = (et) => Boolean(et && (et.es_perdido || /perdid/i.test(et.nombre || "")));

  const ganados = deals.filter(d => isWonStage(stageById.get(d.etapa_id)));
  const perdidos = deals.filter(d => isLostStage(stageById.get(d.etapa_id)));
  const activos = deals.filter(d => !isWonStage(stageById.get(d.etapa_id)) && !isLostStage(stageById.get(d.etapa_id)));

  const totalValor = deals.reduce((acc, d) => acc + (Number(d.valor) || 0), 0);
  const valGanados = ganados.reduce((acc, d) => acc + (Number(d.valor) || 0), 0);
  const valPerdidos = perdidos.reduce((acc, d) => acc + (Number(d.valor) || 0), 0);
  const ticketPromedio = ganados.length > 0 ? Math.round(valGanados / ganados.length) : 0;
  const cerrados = ganados.length + perdidos.length;
  const winRate = cerrados > 0
    ? Math.round((ganados.length / cerrados) * 100)
    : (deals.length > 0 ? Math.round((ganados.length / deals.length) * 100) : 0);

  // Tiempo promedio de cierre (en días) de deals ganados
  const avgDaysToClose = useMemo(() => {
    const diffs = [];
    ganados.forEach(d => {
      const start = d.creado ? new Date(d.creado) : null;
      const endStr = d.custom_fields?.fecha_ganado || d.fecha_cierre;
      const end = endStr ? new Date(endStr) : null;
      if (start && end && !isNaN(start.getTime()) && !isNaN(end.getTime())) {
        const days = Math.max(0, Math.round((end.getTime() - start.getTime()) / 86400000));
        if (days <= 365) diffs.push(days);
      }
    });
    if (diffs.length === 0) return null;
    return Math.round(diffs.reduce((a, b) => a + b, 0) / diffs.length);
  }, [ganados]);

  // 1. EMBUDO DE CONVERSIÓN ETAPA POR ETAPA (excluye perdidos; cuenta acumulado de quienes llegaron al menos a esa etapa)
  const funnelData = useMemo(() => {
    const nonLostStages = etapas.filter(e => !isLostStage(e));
    const stageOrder = new Map(nonLostStages.map((e, idx) => [e.id, idx]));
    const totalNonLost = deals.filter(d => !isLostStage(stageById.get(d.etapa_id))).length;
    const baseTotal = Math.max(deals.length, totalNonLost, 1);

    return nonLostStages.map((et, idx) => {
      const inStage = deals.filter(d => d.etapa_id === et.id);
      const reached = deals.filter(d => {
        const stIdx = stageOrder.get(d.etapa_id);
        return stIdx !== undefined && stIdx >= idx;
      });
      const prevReached = idx === 0
        ? baseTotal
        : Math.max(1, deals.filter(d => {
            const stIdx = stageOrder.get(d.etapa_id);
            return stIdx !== undefined && stIdx >= idx - 1;
          }).length);

      return {
        id: et.id,
        nombre: et.nombre,
        color: et.color || COLORS[idx % COLORS.length],
        actuales: inStage.length,
        alcanzaron: reached.length,
        valorActual: inStage.reduce((acc, d) => acc + (Number(d.valor) || 0), 0),
        valorAcumulado: reached.reduce((acc, d) => acc + (Number(d.valor) || 0), 0),
        pctDesdeInicio: deals.length > 0 ? Math.round((reached.length / deals.length) * 100) : 0,
        pctPasoAnterior: idx === 0 ? 100 : Math.min(100, Math.round((reached.length / prevReached) * 100))
      };
    });
  }, [etapas, deals, stageById]);

  // 2. ANÁLISIS DE MOTIVOS DE PÉRDIDA
  const lossAnalysis = useMemo(() => {
    const map = {};
    perdidos.forEach(d => {
      const reason = d.custom_fields?.motivo_perdida || d.motivo_perdida || "Sin motivo registrado";
      if (!map[reason]) map[reason] = { motivo: reason, cantidad: 0, monto: 0 };
      map[reason].cantidad += 1;
      map[reason].monto += Number(d.valor) || 0;
    });
    return Object.values(map).sort((a, b) => b.cantidad - a.cantidad);
  }, [perdidos]);

  // 3. RENTABILIDAD POR CANAL / FUENTE (Leads, Deals Ganados, Win Rate y Dinero Real)
  const sourceProfitability = useMemo(() => {
    const contactById = new Map((db.contactos || []).map(c => [c.id, c]));
    const stats = {};
    const ensure = (src) => {
      const key = (src || "Directo / Sin fuente").trim();
      if (!stats[key]) stats[key] = { fuente: key, leads: 0, deals: 0, ganados: 0, ingresos: 0 };
      return stats[key];
    };

    (db.contactos || []).forEach(c => {
      ensure(c.fuente).leads += 1;
    });

    const allDealsForOrg = filtros.responsable === "todos"
      ? (db.deals || [])
      : (db.deals || []).filter(d => d.responsable === filtros.responsable);

    const allStageMap = new Map();
    pipelines.forEach(p => (p.etapas || []).forEach(e => allStageMap.set(e.id, e)));

    allDealsForOrg.forEach(d => {
      const ct = contactById.get(d.contacto_id);
      const src = d.custom_fields?.fuente || ct?.fuente || (Array.isArray(d.etiquetas) && d.etiquetas.includes("whatsapp") ? "WhatsApp" : "Directo / Sin fuente");
      const entry = ensure(src);
      entry.deals += 1;
      if (isWonStage(allStageMap.get(d.etapa_id))) {
        entry.ganados += 1;
        entry.ingresos += Number(d.valor) || 0;
      }
    });

    return Object.values(stats)
      .map(r => ({
        ...r,
        conversion: r.deals > 0 ? Math.round((r.ganados / r.deals) * 100) : 0
      }))
      .sort((a, b) => b.ingresos - a.ingresos || b.leads - a.leads);
  }, [db.contactos, db.deals, pipelines, filtros.responsable]);

  const dataPipeline = [
    { name: "Activos", cantidad: activos.length, valor: activos.reduce((acc, d) => acc + (Number(d.valor) || 0), 0), fill: T.teal },
    { name: "Ganados", cantidad: ganados.length, valor: valGanados, fill: T.green },
    { name: "Perdidos", cantidad: perdidos.length, valor: valPerdidos, fill: T.red }
  ];

  const descargarExcelCompleto = () => {
    try {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(funnelData.map(f => ({
        Etapa: f.nombre,
        "Deals Actuales": f.actuales,
        "Deals que Alcanzaron": f.alcanzaron,
        "Conversión desde Inicio (%)": `${f.pctDesdeInicio}%`,
        "Paso Anterior (%)": `${f.pctPasoAnterior}%`,
        "Valor Actual ($)": f.valorActual
      }))), "Embudo");

      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(
        lossAnalysis.length > 0
          ? lossAnalysis.map(l => ({ Motivo: l.motivo, "Deals Perdidos": l.cantidad, "Monto Perdido ($)": l.monto }))
          : [{ Motivo: "Sin pérdidas registradas", "Deals Perdidos": 0, "Monto Perdido ($)": 0 }]
      ), "Motivos Perdida");

      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sourceProfitability.map(s => ({
        Canal: s.fuente,
        Leads: s.leads,
        Oportunidades: s.deals,
        Ganados: s.ganados,
        "Conversión (%)": `${s.conversion}%`,
        "Ingresos Reales ($)": s.ingresos
      }))), "Rentabilidad Canales");

      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(deals.map(d => ({
        Titulo: d.titulo,
        Valor: d.valor || 0,
        Etapa: stageById.get(d.etapa_id)?.nombre || "N/A",
        Responsable: d.responsable || "",
        "Motivo Perdida": d.custom_fields?.motivo_perdida || "",
        Creado: d.creado || ""
      }))), "Oportunidades");

      XLSX.writeFile(wb, `reporte_comercial_${new Date().toISOString().slice(0, 10)}.xlsx`);
      sileo.success("Reporte comercial completo descargado en Excel (.xlsx)");
    } catch (e) {
      sileo.error("No se pudo generar el Excel: " + e.message);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <EncabezadoSeccion
        title="Analítica Comercial & Reportes Pro"
        sub="Embudo de conversión etapa por etapa, motivos de pérdida y rentabilidad por canal"
        actions={
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: T.whiteDim }}>Pipeline:</span>
              <Sel value={plId} onChange={s("pipeline_id")} style={{ width: 155 }}>
                {pipelines.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </Sel>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: T.whiteDim }}>Asesor:</span>
              <Sel value={filtros.responsable} onChange={s("responsable")} style={{ width: 155 }}>
                {responsables.map(r => <option key={r} value={r}>{r === "todos" ? "Todos los usuarios" : r}</option>)}
              </Sel>
            </div>
            <Btn onClick={descargarExcelCompleto} variant="secundario" size="sm">
              <Ico k="download" size={13} /> Exportar Excel (.xlsx)
            </Btn>
          </div>
        }
      />

      {/* KPIs PRINCIPALES */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: 14 }}>
        <KPI label="Valor Pipeline" value={money(totalValor)} sub={`${deals.length} oportunidades`} color={T.teal} icon="funnel" />
        <KPI label="Ingresos Cerrados" value={money(valGanados)} sub={`${ganados.length} ganados`} color={T.green} icon="trend" />
        <KPI label="Tasa de Cierre" value={`${winRate}%`} sub={cerrados > 0 ? `${ganados.length}G / ${perdidos.length}P` : "Win Rate"} color={T.amber} icon="star" />
        <KPI label="Ticket Promedio" value={money(ticketPromedio)} sub="Por venta ganada" color="#2563EB" icon="money" />
        <KPI label="Ciclo de Venta" value={avgDaysToClose !== null ? `${avgDaysToClose} días` : "—"} sub="Tiempo promedio cierre" color="#7C3AED" icon="clock" />
        <KPI label="Monto Perdido" value={money(valPerdidos)} sub={`${perdidos.length} perdidos`} color={T.red} icon="slash" />
      </div>

      {/* EMBUDO DE CONVERSIÓN ETAPA POR ETAPA */}
      <Tarjeta style={{ padding: 20, background: T.bg1 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
          <div>
            <div style={{ fontSize: 15.5, fontWeight: 800, color: T.white }}>Embudo de Conversión Etapa por Etapa ({pl?.nombre || "Pipeline"})</div>
            <div style={{ fontSize: 12.5, color: T.whiteDim }}>Muestra qué porcentaje de tus prospectos avanza a cada fase hasta el cierre.</div>
          </div>
        </div>

        {funnelData.length === 0 ? (
          <div style={{ padding: 24, textAlign: "center", color: T.whiteDim, fontSize: 13 }}>Selecciona un pipeline con etapas configuradas.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {funnelData.map((st, idx) => (
              <div key={st.id} style={{ display: "grid", gridTemplateColumns: "180px 1fr 165px", gap: 12, alignItems: "center" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: T.white, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {idx + 1}. {st.nombre}
                  </div>
                  <div style={{ fontSize: 11, color: T.whiteDim }}>
                    {st.actuales} aquí · {money(st.valorActual)}
                  </div>
                </div>

                <div style={{ height: 26, borderRadius: 7, background: T.bg0, border: `1px solid ${T.border}`, overflow: "hidden", position: "relative" }}>
                  <div
                    style={{
                      height: "100%",
                      width: `${Math.max(st.alcanzaron > 0 ? 6 : 0, st.pctDesdeInicio)}%`,
                      background: st.color,
                      borderRadius: 6,
                      transition: "width .4s ease",
                      display: "flex",
                      alignItems: "center",
                      paddingLeft: 10,
                      color: "#FFFFFF",
                      fontSize: 11.5,
                      fontWeight: 800,
                      whiteSpace: "nowrap"
                    }}
                  >
                    {st.alcanzaron > 0 ? `${st.alcanzaron} deals (${st.pctDesdeInicio}%)` : ""}
                  </div>
                </div>

                <div style={{ textAlign: "right", fontSize: 11.5, color: T.whiteDim }}>
                  <strong style={{ color: T.white }}>{st.pctPasoAnterior}%</strong> vs anterior
                </div>
              </div>
            ))}
          </div>
        )}
      </Tarjeta>

      {/* MOTIVOS DE PÉRDIDA + DESEMPEÑO MACRO */}
      <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.15fr 1fr", gap: 18 }}>
        <Tarjeta style={{ padding: 20, background: T.bg1, display: "flex", flexDirection: "column", gap: 12 }}>
          <div>
            <div style={{ fontSize: 15.5, fontWeight: 800, color: T.white }}>Análisis de Motivos de Pérdida</div>
            <div style={{ fontSize: 12.5, color: T.whiteDim }}>Identifica por qué se caen tus negocios y cuánto dinero representan.</div>
          </div>

          {lossAnalysis.length === 0 ? (
            <div style={{ padding: 32, textAlign: "center", color: T.whiteDim, fontSize: 13 }}>
              Aún no hay negocios perdidos en este filtro. Cuando muevas un deal a <strong>Perdido</strong>, el CRM registrará automáticamente el motivo aquí.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {lossAnalysis.map((item, i) => {
                const share = perdidos.length > 0 ? Math.round((item.cantidad / perdidos.length) * 100) : 0;
                return (
                  <div key={i} style={{ padding: "10px 12px", borderRadius: 9, background: T.bg0, border: `1px solid ${T.border}` }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                      <span style={{ fontSize: 13, fontWeight: 700, color: T.white }}>{item.motivo}</span>
                      <span style={{ fontSize: 12, fontWeight: 700, color: T.red }}>
                        {item.cantidad} ({share}%) · {money(item.monto)}
                      </span>
                    </div>
                    <div style={{ height: 6, borderRadius: 99, background: T.bg2, overflow: "hidden" }}>
                      <div style={{ height: "100%", width: `${share}%`, background: T.red, borderRadius: 99 }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Tarjeta>

        <Tarjeta style={{ padding: 20, background: T.bg1, display: "flex", flexDirection: "column", minHeight: 310 }}>
          <div style={{ fontSize: 15.5, fontWeight: 800, color: T.white, marginBottom: 4 }}>Valor del Pipeline ({pl?.nombre})</div>
          <div style={{ fontSize: 12.5, color: T.whiteDim, marginBottom: 14 }}>Comparativa entre oportunidades activas, ganadas y perdidas.</div>
          <div style={{ flex: 1, minHeight: 220 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dataPipeline} margin={{ top: 10, right: 20, left: 10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={T.borderHi} />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12.5, fontWeight: 700, fill: T.whiteDim }} />
                <YAxis axisLine={false} tickLine={false} tickFormatter={v => `$${v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v}`} tick={{ fontSize: 11, fill: T.whiteDim }} />
                <Tooltip
                  cursor={{ fill: T.bg2 }}
                  contentStyle={{ background: T.bg1, border: `1px solid ${T.borderHi}`, borderRadius: 8 }}
                  formatter={(val) => [money(val), "Monto"]}
                />
                <Bar dataKey="valor" radius={[6, 6, 0, 0]} barSize={46}>
                  {dataPipeline.map((entry, index) => <Cell key={`cell-${index}`} fill={entry.fill} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Tarjeta>
      </div>

      {/* RENTABILIDAD POR CANAL / FUENTE */}
      <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.35fr 1fr", gap: 18 }}>
        <Tarjeta style={{ padding: 20, background: T.bg1 }}>
          <div style={{ fontSize: 15.5, fontWeight: 800, color: T.white, marginBottom: 4 }}>Rentabilidad por Canal / Fuente</div>
          <div style={{ fontSize: 12.5, color: T.whiteDim, marginBottom: 14 }}>Descubre qué canal realmente cierra dinero y cuál solo trae volumen.</div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${T.border}`, textAlign: "left", color: T.whiteDim, fontSize: 11, textTransform: "uppercase" }}>
                  <th style={{ padding: "8px 6px" }}>Canal / Fuente</th>
                  <th style={{ padding: "8px 6px", textAlign: "right" }}>Leads</th>
                  <th style={{ padding: "8px 6px", textAlign: "right" }}>Ganados</th>
                  <th style={{ padding: "8px 6px", textAlign: "right" }}>Cierre %</th>
                  <th style={{ padding: "8px 6px", textAlign: "right" }}>Ingresos</th>
                </tr>
              </thead>
              <tbody>
                {sourceProfitability.map((row, idx) => (
                  <tr key={idx} style={{ borderBottom: `1px solid ${T.border}` }}>
                    <td style={{ padding: "9px 6px", fontWeight: 700, color: T.white }}>
                      <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", background: COLORS[idx % COLORS.length], marginRight: 8 }} />
                      {row.fuente}
                    </td>
                    <td style={{ padding: "9px 6px", textAlign: "right", color: T.whiteOff }}>{row.leads}</td>
                    <td style={{ padding: "9px 6px", textAlign: "right", color: T.green, fontWeight: 700 }}>{row.ganados}</td>
                    <td style={{ padding: "9px 6px", textAlign: "right", color: T.whiteDim }}>{row.conversion}%</td>
                    <td style={{ padding: "9px 6px", textAlign: "right", fontWeight: 800, color: T.white, fontVariantNumeric: "tabular-nums" }}>{money(row.ingresos)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Tarjeta>

        <Tarjeta style={{ padding: 20, background: T.bg1, display: "flex", flexDirection: "column", minHeight: 300 }}>
          <div style={{ fontSize: 15.5, fontWeight: 800, color: T.white, marginBottom: 4 }}>Distribución de Leads por Fuente</div>
          <div style={{ fontSize: 12.5, color: T.whiteDim, marginBottom: 12 }}>Participación de cada canal en tu base de contactos.</div>
          <div style={{ flex: 1, minHeight: 220 }}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={sourceProfitability.filter(x => x.leads > 0).map(x => ({ name: x.fuente, value: x.leads }))}
                  cx="50%"
                  cy="50%"
                  innerRadius={52}
                  outerRadius={84}
                  paddingAngle={4}
                  dataKey="value"
                  stroke="none"
                >
                  {sourceProfitability.filter(x => x.leads > 0).map((_, idx) => (
                    <Cell key={`src-${idx}`} fill={COLORS[idx % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{ background: T.bg1, border: `1px solid ${T.borderHi}`, borderRadius: 8, fontWeight: 700 }}
                  formatter={(val, name) => [`${val} leads`, name]}
                />
                <Legend verticalAlign="bottom" height={36} iconType="circle" wrapperStyle={{ fontSize: 11.5, color: T.whiteDim }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </Tarjeta>
      </div>

      {/* CUSTOM REPORT BUILDER */}
      <CustomReportBuilder db={db} guardarEnSupa={guardarEnSupa} eliminarDeSupa={eliminarDeSupa} />
    </div>
  );
};

import { useState, useMemo } from "react";
import { T } from "../theme";
import { money, uid, fdate } from "../utils";
import { Btn, Ico, Tarjeta, Modal, Inp, Sel, EncabezadoSeccion, KPI } from "../components/ui";
import { sileo } from "../utils/sileo";

export const Finanzas = ({ db, guardarEnSupa, eliminarDeSupa }) => {
  const [showGastoModal, setShowGastoModal] = useState(false);
  const [showRatesModal, setShowRatesModal] = useState(false);
  const [fGasto, setFGasto] = useState({ deal_id: "", categoria: "Publicidad", descripcion: "", monto: 0 });
  const [syncingCom, setSyncingCom] = useState(false);

  const gastos = db.finanzas_gastos || [];
  const comisiones = db.finanzas_comisiones || [];
  const deals = db.deals || [];
  const pipelines = db.pipelines || [];
  const myOrgId = db.usuario?.org_id;
  const orgActual = (db.organizacion || []).find(o => o.id === myOrgId) || (db.organizacion || [])[0] || null;
  const orgUsers = useMemo(
    () => (db.usuariosApp || []).filter(u => u && (!myOrgId || !u.org_id || u.org_id === myOrgId)),
    [db.usuariosApp, myOrgId]
  );

  const savedRates = orgActual?.config?.comisiones_pct || {};
  const defaultRate = Number(orgActual?.config?.comision_default_pct ?? 10);
  const [ratesDraft, setRatesDraft] = useState({});
  const [defaultDraft, setDefaultDraft] = useState(defaultRate);

  if (db.usuario?.role !== "admin") {
    return (
      <div style={{ padding: 40, textAlign: "center" }}>
        <Ico k="lock" size={64} style={{ color: T.red, marginBottom: 20 }} />
        <h2 style={{ color: T.white }}>Acceso Denegado</h2>
        <p style={{ color: T.whiteDim }}>Solo los administradores pueden ver la información financiera.</p>
      </div>
    );
  }

  const esGanado = (d) => {
    if (!d) return false;
    const pl = pipelines.find(p => p.id == d.pipeline_id);
    const et = pl?.etapas?.find(e => e.id == d.etapa_id);
    if (et?.es_ganado) return true;
    return String(d.etapa_id || "").toLowerCase().includes("won") || d.status === "won";
  };

  const wonDeals = useMemo(() => deals.filter(esGanado), [deals, pipelines]);
  const totalGastos = useMemo(() => gastos.reduce((acc, g) => acc + (Number(g.monto) || 0), 0), [gastos]);
  const totalComisionesPend = useMemo(() => comisiones.filter(c => c.status !== "pagada").reduce((acc, c) => acc + (Number(c.monto) || 0), 0), [comisiones]);
  const totalComisionesAll = useMemo(() => comisiones.reduce((acc, c) => acc + (Number(c.monto) || 0), 0), [comisiones]);
  const totalVentas = useMemo(() => wonDeals.reduce((acc, d) => acc + (Number(d.valor) || 0), 0), [wonDeals]);
  const margenNeto = totalVentas - totalGastos - totalComisionesAll;

  const abrirConfigTasas = () => {
    const draft = {};
    orgUsers.forEach(u => {
      draft[u.id] = savedRates[u.id] !== undefined ? Number(savedRates[u.id]) : defaultRate;
    });
    setRatesDraft(draft);
    setDefaultDraft(defaultRate);
    setShowRatesModal(true);
  };

  const guardarTasas = async () => {
    if (!orgActual) return;
    const cleanRates = {};
    Object.entries(ratesDraft).forEach(([uidKey, val]) => {
      const n = Number(val);
      if (!isNaN(n) && n >= 0 && n <= 100) cleanRates[uidKey] = n;
    });
    const defNum = Math.max(0, Math.min(100, Number(defaultDraft) || 0));
    const { error } = await guardarEnSupa("organizacion", {
      ...orgActual,
      config: { ...(orgActual.config || {}), comisiones_pct: cleanRates, comision_default_pct: defNum }
    });
    if (!error) {
      sileo.success("Porcentajes de comisión guardados");
      setShowRatesModal(false);
    }
  };

  const sincronizarComisionesGanadas = async () => {
    setSyncingCom(true);
    try {
      let creadas = 0;
      for (const d of wonDeals) {
        if (!(Number(d.valor) > 0)) continue;
        if (comisiones.some(c => c.deal_id === d.id)) continue;
        const seller = orgUsers.find(u =>
          (d.responsable_id && String(u.id) === String(d.responsable_id)) ||
          (d.responsable && String(u.name || "").trim().toLowerCase() === String(d.responsable).trim().toLowerCase())
        ) || db.usuario;
        const pct = seller && savedRates[seller.id] !== undefined ? Number(savedRates[seller.id]) : defaultRate;
        if (pct <= 0) continue;
        const monto = Math.round(Number(d.valor) * (pct / 100) * 100) / 100;
        await guardarEnSupa("finanzas_comisiones", {
          id: "com" + uid(),
          deal_id: d.id,
          vendedor_id: seller?.id || db.usuario?.id,
          monto,
          porcentaje: pct,
          status: "pendiente",
          creado: new Date().toISOString()
        });
        creadas++;
      }
      if (creadas > 0) sileo.success(`Se generaron ${creadas} comisiones automáticamente`);
      else sileo.info("Todas las ventas ganadas ya tienen su comisión registrada");
    } finally {
      setSyncingCom(false);
    }
  };

  const toggleComisionPagada = async (c) => {
    const nextStatus = c.status === "pagada" ? "pendiente" : "pagada";
    await guardarEnSupa("finanzas_comisiones", { ...c, status: nextStatus });
    sileo.success(nextStatus === "pagada" ? "Comisión marcada como pagada" : "Comisión marcada como pendiente");
  };

  const handleGuardarGasto = async () => {
    if (!fGasto.monto) return sileo.error("Por favor, ingresa un monto válido.");
    const payload = {
      ...fGasto,
      id: "gst" + uid(),
      deal_id: fGasto.deal_id || null,
      creado: new Date().toISOString()
    };
    await guardarEnSupa("finanzas_gastos", payload);
    setShowGastoModal(false);
    setFGasto({ deal_id: "", categoria: "Publicidad", descripcion: "", monto: 0 });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <EncabezadoSeccion
        title="Control Financiero y Comisiones"
        sub="Rentabilidad real, gastos operativos y cálculo automático de comisiones por vendedor"
        actions={
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Btn variant="secundario" onClick={abrirConfigTasas}>
              <Ico k="cog" size={14} /> % Comisiones
            </Btn>
            <Btn variant="secundario" onClick={sincronizarComisionesGanadas} disabled={syncingCom}>
              <Ico k="refresh" size={14} /> {syncingCom ? "Calculando..." : "Calcular Pendientes"}
            </Btn>
            <Btn onClick={() => setShowGastoModal(true)} variant="primario">
              <Ico k="plus" size={14} /> Registrar Gasto
            </Btn>
          </div>
        }
      />

      <div className="crm-grid-4-mobile-2" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 14 }}>
        <KPI label="Ventas Ganadas (Bruto)" value={money(totalVentas)} sub={`${wonDeals.length} cierres`} color={T.teal} icon="trend" />
        <KPI label="Gastos Operativos" value={money(totalGastos)} color={T.red} icon="arrow" />
        <KPI label="Comisiones x Pagar" value={money(totalComisionesPend)} sub={`Total: ${money(totalComisionesAll)}`} color={T.amber} icon="users" />
        <KPI label="Margen Neto (ROI)" value={money(margenNeto)} color={T.green} icon="star" sub={`${totalVentas > 0 ? Math.round((margenNeto / totalVentas) * 100) : 0}% rentabilidad`} />
      </div>

      <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.35fr 1fr", gap: 18 }}>
        <Tarjeta style={{ padding: 20 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: T.white, marginBottom: 12 }}>Gastos Operativos ({gastos.length})</div>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: `1px solid ${T.borderHi}`, color: T.whiteDim, fontSize: 11.5 }}>
                <th style={{ padding: "10px 8px" }}>Categoría</th>
                <th>Descripción</th>
                <th>Monto</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {gastos.map(g => (
                <tr key={g.id} style={{ borderBottom: `1px solid ${T.border}`, fontSize: 13, color: T.white }}>
                  <td style={{ padding: "11px 8px" }}><span style={{ background: T.bg2, padding: "3px 8px", borderRadius: 6, fontSize: 11, fontWeight: 700 }}>{g.categoria}</span></td>
                  <td>{g.descripcion}</td>
                  <td style={{ fontWeight: 700, color: T.red }}>-{money(g.monto)}</td>
                  <td style={{ textAlign: "right" }}><Btn variant="fantasma" size="sm" onClick={() => eliminarDeSupa("finanzas_gastos", g.id)} style={{ color: T.red }}><Ico k="trash" size={13} /></Btn></td>
                </tr>
              ))}
              {gastos.length === 0 && <tr><td colSpan={4} style={{ textAlign: "center", padding: 36, color: T.whiteDim, fontSize: 12.5 }}>No hay gastos registrados.</td></tr>}
            </tbody>
          </table>
        </Tarjeta>

        <Tarjeta style={{ padding: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: T.white }}>Comisiones de Ventas ({comisiones.length})</div>
            <span style={{ fontSize: 11, color: T.whiteDim }}>Base: {defaultRate}%</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {comisiones.map(c => {
              const vendedor = db.usuariosApp?.find(u => u.id === c.vendedor_id);
              const dealObj = db.deals?.find(d => d.id === c.deal_id);
              const pagada = c.status === "pagada";
              return (
                <div key={c.id} style={{ padding: 13, background: T.bg0, borderRadius: 10, border: `1px solid ${pagada ? T.green + "50" : T.border}`, display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13.5, color: T.white }}>{vendedor?.name || "Ejecutivo"}</div>
                      <div style={{ fontSize: 11.5, color: T.whiteDim }}>
                        {dealObj?.titulo || "Venta cerrada"} · {c.porcentaje || defaultRate}% · {fdate(c.creado)}
                      </div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontWeight: 800, fontSize: 15, color: pagada ? T.green : T.amber }}>{money(c.monto)}</div>
                      <span style={{ fontSize: 9.5, fontWeight: 700, textTransform: "uppercase", color: pagada ? T.green : T.amber }}>
                        {pagada ? "✓ Pagada" : "Pendiente"}
                      </span>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                    <Btn size="sm" variant={pagada ? "secundario" : "exito"} onClick={() => toggleComisionPagada(c)} style={{ height: 26, fontSize: 11 }}>
                      <Ico k="check" size={11} /> {pagada ? "Marcar pendiente" : "Marcar pagada"}
                    </Btn>
                    <Btn size="sm" variant="fantasma" onClick={() => eliminarDeSupa("finanzas_comisiones", c.id)} style={{ height: 26, color: T.red }}>
                      <Ico k="trash" size={12} />
                    </Btn>
                  </div>
                </div>
              );
            })}
            {comisiones.length === 0 && (
              <div style={{ textAlign: "center", padding: 36, color: T.whiteDim, fontSize: 12.5 }}>
                Sin comisiones aún. Se generan automáticamente cuando un lead pasa a <strong>Ganado</strong> o al pulsar <strong>Calcular Pendientes</strong>.
              </div>
            )}
          </div>
        </Tarjeta>
      </div>

      {/* MODAL CONFIGURAR PORCENTAJES DE COMISIÓN */}
      <Modal open={showRatesModal} onClose={() => setShowRatesModal(false)} title="Configurar % de Comisión por Vendedor" width={480}>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ fontSize: 12.5, color: T.whiteDim }}>
            Cada vez que un negocio pase a <strong>Ganado</strong>, se calculará automáticamente la comisión usando el porcentaje del ejecutivo asignado.
          </div>
          <div style={{ padding: 12, borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: T.white }}>Comisión general por defecto (%)</div>
            <Inp type="number" min="0" max="100" step="0.5" value={defaultDraft} onChange={e => setDefaultDraft(e.target.value)} style={{ width: 90, textAlign: "right", fontWeight: 700 }} />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {orgUsers.map(u => (
              <div key={u.id} style={{ padding: "10px 12px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: T.white }}>{u.name}</div>
                  <div style={{ fontSize: 11, color: T.whiteDim, textTransform: "capitalize" }}>{u.role || "ventas"}</div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <Inp
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={ratesDraft[u.id] ?? defaultDraft}
                    onChange={e => setRatesDraft(p => ({ ...p, [u.id]: e.target.value }))}
                    style={{ width: 82, textAlign: "right", fontWeight: 700 }}
                  />
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: T.whiteDim }}>%</span>
                </div>
              </div>
            ))}
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" onClick={() => setShowRatesModal(false)}>Cancelar</Btn>
            <Btn onClick={guardarTasas}>Guardar Porcentajes</Btn>
          </div>
        </div>
      </Modal>

      {showGastoModal && (
        <Modal open={true} title="Nuevo Gasto" onClose={() => setShowGastoModal(false)}>
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div>
              <label style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim }}>VINCULAR A NEGOCIO (OPCIONAL)</label>
              <Sel value={fGasto.deal_id} onChange={e => setFGasto({ ...fGasto, deal_id: e.target.value })}>
                <option value="">Gasto General (Sin Deal)</option>
                {deals.map(d => <option key={d.id} value={d.id}>{d.titulo || d.name || d.id}</option>)}
              </Sel>
            </div>
            <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim }}>CATEGORÍA</label>
                <Sel value={fGasto.categoria} onChange={e => setFGasto({ ...fGasto, categoria: e.target.value })}>
                  <option>Publicidad</option>
                  <option>Viáticos</option>
                  <option>Software</option>
                  <option>Legales</option>
                  <option>Otros</option>
                </Sel>
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim }}>MONTO</label>
                <Inp type="number" value={fGasto.monto} onChange={e => setFGasto({ ...fGasto, monto: Number(e.target.value) })} />
              </div>
            </div>
            <div>
              <label style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim }}>DESCRIPCIÓN</label>
              <Inp value={fGasto.descripcion} onChange={e => setFGasto({ ...fGasto, descripcion: e.target.value })} placeholder="Ej: Campaña Facebook Ads" />
            </div>
            <div style={{ display: "flex", gap: 10, marginTop: 6 }}>
              <Btn variant="secundario" onClick={() => setShowGastoModal(false)} full>Cancelar</Btn>
              <Btn onClick={handleGuardarGasto} full>Guardar Gasto</Btn>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};

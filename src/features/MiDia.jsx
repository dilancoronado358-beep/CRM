import { useState, useMemo } from "react";
import { T } from "../theme";
import { money, fdate, uid, getApiUrl } from "../utils";
import { Btn, Inp, Sel, Campo, Modal, Tarjeta, Ico, Vacio } from "../components/ui";
import { sileo } from "../utils/sileo";
import { getAccessibleWhatsAppAccounts } from "../utils/whatsappAccess";
import { canConfigureLeadSettings } from "../utils/customFields";
import { buildPropuestaLink } from "./Cotizaciones";
import { downloadExecutiveReportPdf } from "../utils/executiveReportPdf";

const daysUntil = (ymd) => {
  if (!ymd) return 999;
  const target = new Date(String(ymd).slice(0, 10) + "T00:00:00");
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (isNaN(target.getTime())) return 999;
  return Math.round((target.getTime() - today.getTime()) / 86400000);
};

const addMonthsToYmd = (ymd, months) => {
  const base = ymd ? new Date(ymd + "T12:00:00") : new Date();
  if (isNaN(base.getTime())) return new Date().toISOString().slice(0, 10);
  base.setMonth(base.getMonth() + (Number(months) || 1));
  return base.toISOString().slice(0, 10);
};

const FREQ_MONTHS = { mensual: 1, trimestral: 3, semestral: 6, anual: 12 };

export const MiDia = ({ db, guardarEnSupa, setModulo, setFocusDealId }) => {
  const canSeeTeam = canConfigureLeadSettings(db.usuario);
  const [scope, setScope] = useState(canSeeTeam ? "equipo" : "mio"); // "mio" | "equipo"
  const [waModal, setWaModal] = useState(null);
  const [sendingWa, setSendingWa] = useState(false);
  const [quickTaskOpen, setQuickTaskOpen] = useState(false);
  const [quickTask, setQuickTask] = useState({ titulo: "", vencimiento: new Date().toISOString().slice(0, 10), prioridad: "alta" });

  const myName = String(db.usuario?.name || "").trim().toLowerCase();
  const myId = String(db.usuario?.id || "");
  const pipelines = db.pipelines || [];

  const waAccs = useMemo(
    () => getAccessibleWhatsAppAccounts(db.whatsapp_accounts, db.usuario),
    [db.whatsapp_accounts, db.usuario]
  );

  const esGanado = (d) => Boolean(pipelines.find(p => p.id == d.pipeline_id)?.etapas?.find(e => e.id == d.etapa_id)?.es_ganado);
  const esPerdido = (d) => Boolean(pipelines.find(p => p.id == d.pipeline_id)?.etapas?.find(e => e.id == d.etapa_id)?.es_perdido);

  const isMine = (item) => {
    if (scope === "equipo") return true;
    const ownerName = String(item.responsable || item.asignado || item.vendedor_nombre || "").trim().toLowerCase();
    const ownerId = String(item.responsable_id || item.usuario_id || item.vendedor_id || "");
    if (!ownerName && !ownerId) return true;
    return (ownerId && ownerId === myId) || (ownerName && ownerName === myName);
  };

  // 1. TAREAS Y CITAS DE HOY / VENCIDAS
  const agendaHoy = useMemo(() => {
    const items = [];
    (db.tareas || []).forEach(t => {
      if (!t || t.estado === "completada" || !isMine(t)) return;
      const d = daysUntil(t.vencimiento);
      if (d <= 0) {
        items.push({
          kind: "tarea",
          id: t.id,
          raw: t,
          titulo: t.titulo || "Tarea pendiente",
          sub: d < 0 ? `Vencida hace ${Math.abs(d)}d` : "Vence hoy",
          urgent: d < 0,
          sort: d
        });
      }
    });
    (db.actividades || []).forEach(a => {
      if (!a || a.hecho || !a.fecha || !isMine(a)) return;
      const d = daysUntil(a.fecha);
      if (d <= 0 && d >= -2) {
        const hhmm = String(a.fecha).includes("T") ? String(a.fecha).slice(11, 16) : "";
        items.push({
          kind: "actividad",
          id: a.id,
          raw: a,
          titulo: a.titulo || "Reunión / Llamada",
          sub: d === 0 ? `Hoy ${hhmm}` : `Pendiente (${fdate(a.fecha)})`,
          urgent: d < 0,
          sort: d
        });
      }
    });
    return items.sort((a, b) => a.sort - b.sort);
  }, [db.tareas, db.actividades, scope, myId, myName]);

  // 2. PROPUESTAS ENVIADAS SIN FIRMAR
  const propuestasPendientes = useMemo(() => {
    return (db.cotizaciones || [])
      .filter(q => q && q.estado !== "aceptada" && isMine(q))
      .map(q => {
        const ts = new Date(q.creado || q.fecha || Date.now()).getTime();
        const ageDays = Math.max(0, Math.floor((Date.now() - ts) / 86400000));
        return { ...q, ageDays };
      })
      .sort((a, b) => (Number(b.total) || 0) - (Number(a.total) || 0));
  }, [db.cotizaciones, scope, myId, myName]);

  const montoPropuestasPend = propuestasPendientes.reduce((s, q) => s + (Number(q.total) || 0), 0);

  // 3. LEADS EN RIESGO DE ENFRIARSE (+24H SIN SEGUIMIENTO)
  const leadsFrios = useMemo(() => {
    const cutoff = Date.now() - 24 * 3600 * 1000;
    const actsByDeal = new Map();
    (db.actividades || []).forEach(a => {
      if (!a?.deal_id) return;
      const ts = new Date(a.creado || a.fecha || 0).getTime();
      if (!isNaN(ts)) actsByDeal.set(a.deal_id, Math.max(actsByDeal.get(a.deal_id) || 0, ts));
    });
    (db.whatsapp_messages || []).forEach(m => {
      if (!m?.deal_id) return;
      const ts = new Date(m.creado || 0).getTime();
      if (!isNaN(ts)) actsByDeal.set(m.deal_id, Math.max(actsByDeal.get(m.deal_id) || 0, ts));
    });

    return (db.deals || [])
      .filter(d => d && !esGanado(d) && !esPerdido(d) && isMine(d))
      .map(d => {
        const lastTs = Math.max(
          actsByDeal.get(d.id) || 0,
          new Date(d.actualizado || d.creado || 0).getTime() || 0
        );
        const hoursAgo = Math.floor((Date.now() - lastTs) / 3600000);
        const contact = (db.contactos || []).find(c => c.id === d.contacto_id) || null;
        return { ...d, contact, lastTs, hoursAgo };
      })
      .filter(d => d.lastTs < cutoff)
      .sort((a, b) => (Number(b.valor) || 0) - (Number(a.valor) || 0));
  }, [db.deals, db.actividades, db.whatsapp_messages, db.contactos, pipelines, scope, myId, myName]);

  // 4. COBROS RECURRENTES PRÓXIMOS O VENCIDOS (<= 7 DÍAS)
  const cobrosUrgentes = useMemo(() => {
    return (db.cobros_recurrentes || [])
      .filter(c => c && c.estado === "activo" && daysUntil(c.proximo_cobro) <= 7)
      .sort((a, b) => daysUntil(a.proximo_cobro) - daysUntil(b.proximo_cobro));
  }, [db.cobros_recurrentes]);

  // ACCIONES EN 1 CLIC
  const completarItemAgenda = async (item) => {
    if (item.kind === "tarea") {
      await guardarEnSupa("tareas", { ...item.raw, estado: "completada" });
    } else {
      await guardarEnSupa("actividades", { ...item.raw, hecho: true });
    }
    sileo.success("¡Completado!");
  };

  const registrarPagoRapido = async (cb) => {
    const months = FREQ_MONTHS[cb.frecuencia] || 1;
    const nextDate = addMonthsToYmd(cb.proximo_cobro, months);
    const hoy = new Date().toISOString().slice(0, 10);
    await guardarEnSupa("cobros_recurrentes", {
      ...cb,
      ultimo_pago: hoy,
      proximo_cobro: nextDate,
      historial_pagos: [{ fecha: hoy, monto: Number(cb.monto) || 0, registrado_por: db.usuario?.name || "Usuario" }, ...(cb.historial_pagos || [])]
    });
    sileo.success(`Pago de ${money(cb.monto)} registrado`);
  };

  const crearTareaRapida = async () => {
    if (!quickTask.titulo.trim()) return sileo.error("Escribe el título de la tarea.");
    await guardarEnSupa("tareas", {
      id: "t" + uid(),
      titulo: quickTask.titulo.trim(),
      vencimiento: quickTask.vencimiento || new Date().toISOString().slice(0, 10),
      prioridad: quickTask.prioridad || "alta",
      estado: "pendiente",
      responsable: db.usuario?.name || "",
      creado: new Date().toISOString()
    });
    sileo.success("Tarea agregada a tu día");
    setQuickTask({ titulo: "", vencimiento: new Date().toISOString().slice(0, 10), prioridad: "alta" });
    setQuickTaskOpen(false);
  };

  const abrirWaConfirm = ({ title, phone, texto, dealId = null }) => {
    const activeWa = waAccs.find(a => a.estado === "conectado" || a.ready) || waAccs[0];
    setWaModal({ title, phone: phone || "", texto, dealId, accountId: activeWa?.id || "" });
  };

  const confirmarWa = async () => {
    if (!waModal) return;
    const cleanPhone = String(waModal.phone || "").trim();
    const cleanText = String(waModal.texto || "").trim();
    if (!cleanText) return sileo.error("El mensaje no puede estar vacío.");
    const chosenAcc = waAccs.find(a => String(a.id) === String(waModal.accountId)) || waAccs[0];
    if (chosenAcc && cleanPhone) {
      setSendingWa(true);
      try {
        const r = await fetch(`${getApiUrl(db)}/api/whatsapp/send`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accountId: chosenAcc.id, phone: cleanPhone, text: cleanText, dealId: waModal.dealId, org_id: db.usuario?.org_id })
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) {
          sileo.success("Seguimiento enviado por WhatsApp");
          setWaModal(null);
          return;
        }
      } catch (_) {}
      finally {
        setSendingWa(false);
      }
    }
    const digits = cleanPhone.replace(/\D/g, "");
    window.open(digits ? `https://wa.me/${digits}?text=${encodeURIComponent(cleanText)}` : `https://wa.me/?text=${encodeURIComponent(cleanText)}`, "_blank", "noopener,noreferrer");
    setWaModal(null);
  };

  const hour = new Date().getHours();
  const saludo = hour < 12 ? "Buenos días" : hour < 19 ? "Buenas tardes" : "Buenas noches";
  const firstName = (db.usuario?.name || "Ejecutivo").split(" ")[0];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, paddingBottom: 40 }}>
      {/* CABECERA */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, borderBottom: `1px solid ${T.border}`, paddingBottom: 14 }}>
        <div>
          <h1 style={{ fontSize: 21, fontWeight: 800, color: T.white, margin: 0, letterSpacing: "-.02em" }}>
            {saludo}, {firstName}
          </h1>
          <p style={{ fontSize: 12.5, color: T.whiteDim, margin: "3px 0 0" }}>
            Tu centro de enfoque diario · Prioridades de seguimiento, propuestas y cobros
          </p>
        </div>

        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {canSeeTeam && (
            <div style={{ display: "flex", gap: 2, background: T.bg1, padding: 3, borderRadius: 7, border: `1px solid ${T.border}` }}>
              {[
                { id: "mio", label: "Solo lo mío" },
                { id: "equipo", label: "Todo el equipo" }
              ].map(s => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setScope(s.id)}
                  style={{
                    padding: "5px 10px", borderRadius: 5, border: "none", fontSize: 11.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
                    background: scope === s.id ? T.teal : "transparent",
                    color: scope === s.id ? T.btnText : T.whiteDim
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          )}
          <Btn variant="secundario" onClick={() => setQuickTaskOpen(true)}>
            <Ico k="plus" size={13} /> Tarea rápida
          </Btn>
          <Btn onClick={() => { downloadExecutiveReportPdf({ db, rango: "30" }); sileo.success("Reporte Ejecutivo PDF descargado"); }}>
            <Ico k="download" size={13} /> Reporte PDF
          </Btn>
        </div>
      </div>

      {/* RESUMEN RÁPIDO (4 TARJETAS) */}
      <div className="crm-grid-4-mobile-2" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
        {[
          { label: "Tareas / Citas Hoy", val: agendaHoy.length, sub: "Acciones inmediatas", color: agendaHoy.length > 0 ? T.amber : T.green, icon: "check" },
          { label: "Propuestas sin Firmar", val: propuestasPendientes.length, sub: money(montoPropuestasPend) + " por cerrar", color: T.white, icon: "note" },
          { label: "Leads en Riesgo (+24h)", val: leadsFrios.length, sub: "Sin seguimiento reciente", color: leadsFrios.length > 0 ? T.red : T.green, icon: "clock" },
          { label: "Cobros Próximos", val: cobrosUrgentes.length, sub: "Vencen en ≤7 días", color: cobrosUrgentes.length > 0 ? T.amber : T.green, icon: "credit-card" }
        ].map((k, i) => (
          <Tarjeta key={i} style={{ padding: "14px 16px", background: T.bg1, display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 11, fontWeight: 600, color: T.whiteDim }}>{k.label}</span>
              <Ico k={k.icon} size={13} style={{ color: T.whiteDim }} />
            </div>
            <div style={{ fontSize: 23, fontWeight: 800, color: k.color, fontVariantNumeric: "tabular-nums" }}>{k.val}</div>
            <div style={{ fontSize: 11, color: T.whiteDim }}>{k.sub}</div>
          </Tarjeta>
        ))}
      </div>

      {/* GRID PRINCIPAL 2 COLUMNAS */}
      <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>

        {/* BLOQUE 1: TAREAS Y CITAS DE HOY */}
        <Tarjeta style={{ padding: 16, background: T.bg1, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ fontSize: 13.5, fontWeight: 800, color: T.white, display: "flex", alignItems: "center", gap: 7 }}>
              <Ico k="calendar" size={14} /> Agenda y Tareas de Hoy ({agendaHoy.length})
            </div>
            <button type="button" onClick={() => setModulo?.("tareas")} style={{ background: "none", border: "none", color: T.whiteDim, fontSize: 11.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
              Ver todas →
            </button>
          </div>
          {agendaHoy.length === 0 ? (
            <Vacio text="¡Al día! No tienes tareas ni citas vencidas para hoy." />
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {agendaHoy.slice(0, 6).map(it => (
                <div key={`${it.kind}-${it.id}`} style={{ padding: "10px 12px", borderRadius: 8, background: T.bg0, border: `1px solid ${it.urgent ? T.red + "50" : T.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: T.white, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.titulo}</div>
                    <div style={{ fontSize: 11, color: it.urgent ? T.red : T.whiteDim, fontWeight: 600, marginTop: 2 }}>{it.sub}</div>
                  </div>
                  <Btn size="sm" variant="exito" onClick={() => completarItemAgenda(it)} style={{ height: 28, flexShrink: 0 }}>
                    <Ico k="check" size={12} /> Listo
                  </Btn>
                </div>
              ))}
            </div>
          )}
        </Tarjeta>

        {/* BLOQUE 2: PROPUESTAS ENVIADAS SIN FIRMAR */}
        <Tarjeta style={{ padding: 16, background: T.bg1, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ fontSize: 13.5, fontWeight: 800, color: T.white, display: "flex", alignItems: "center", gap: 7 }}>
              <Ico k="note" size={14} /> Propuestas sin Firmar ({propuestasPendientes.length})
            </div>
            <button type="button" onClick={() => setModulo?.("cotizaciones")} style={{ background: "none", border: "none", color: T.whiteDim, fontSize: 11.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
              Ir a Propuestas →
            </button>
          </div>
          {propuestasPendientes.length === 0 ? (
            <Vacio text="No tienes propuestas pendientes de aprobación." />
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {propuestasPendientes.slice(0, 6).map(q => (
                <div key={q.id} style={{ padding: "10px 12px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: T.white }}>{q.numero} · {q.cliente_nombre}</div>
                    <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 2 }}>
                      <strong style={{ color: T.green }}>{money(q.total)}</strong> · {q.ageDays === 0 ? "Enviada hoy" : `Hace ${q.ageDays} días`}
                    </div>
                  </div>
                  <Btn
                    size="sm"
                    onClick={() => abrirWaConfirm({
                      title: `Seguimiento de propuesta ${q.numero}`,
                      phone: q.cliente_telefono,
                      dealId: q.deal_id,
                      texto: `Hola ${q.cliente_nombre}, ¿pudiste revisar la propuesta *${q.numero}* por *${money(q.total)}*? Quedo atento a cualquier duda. Aquí tienes el enlace para aprobarla en 1 clic:\n${buildPropuestaLink(q.token || q.id)}`
                    })}
                    style={{ height: 28, fontSize: 11.5 }}
                  >
                    <Ico k="phone" size={12} /> Seguimiento
                  </Btn>
                </div>
              ))}
            </div>
          )}
        </Tarjeta>

        {/* BLOQUE 3: LEADS EN RIESGO DE ENFRIARSE (+24H) */}
        <Tarjeta style={{ padding: 16, background: T.bg1, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ fontSize: 13.5, fontWeight: 800, color: T.white, display: "flex", alignItems: "center", gap: 7 }}>
              <Ico k="clock" size={14} style={{ color: T.red }} /> Leads sin Seguimiento +24h ({leadsFrios.length})
            </div>
            <button type="button" onClick={() => setModulo?.("pipeline")} style={{ background: "none", border: "none", color: T.whiteDim, fontSize: 11.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
              Ir al Pipeline →
            </button>
          </div>
          {leadsFrios.length === 0 ? (
            <Vacio text="Excelente ritmo: todos tus leads activos tienen movimiento reciente." />
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {leadsFrios.slice(0, 6).map(d => (
                <div key={d.id} style={{ padding: "10px 12px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: T.white }}>{d.titulo}</div>
                    <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 2 }}>
                      {d.contact?.nombre ? `${d.contact.nombre} · ` : ""}<strong style={{ color: T.white }}>{money(d.valor || 0)}</strong> · {Math.floor(d.hoursAgo / 24)}d sin actividad
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    <Btn
                      size="sm"
                      onClick={() => abrirWaConfirm({
                        title: `Reactivar lead: ${d.titulo}`,
                        phone: d.contact?.telefono || "",
                        dealId: d.id,
                        texto: `Hola ${d.contact?.nombre || ""}, te escribo para dar seguimiento a *${d.titulo}*. ¿Cómo vas con esto? Quedo pendiente para ayudarte.`
                      })}
                      style={{ height: 28, fontSize: 11.5 }}
                    >
                      <Ico k="phone" size={12} /> WhatsApp
                    </Btn>
                    <Btn
                      size="sm"
                      variant="secundario"
                      onClick={() => { setFocusDealId?.(d.id); setModulo?.("pipeline"); }}
                      style={{ height: 28, fontSize: 11.5 }}
                    >
                      Abrir
                    </Btn>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Tarjeta>

        {/* BLOQUE 4: COBROS RECURRENTES PRÓXIMOS / VENCIDOS */}
        <Tarjeta style={{ padding: 16, background: T.bg1, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ fontSize: 13.5, fontWeight: 800, color: T.white, display: "flex", alignItems: "center", gap: 7 }}>
              <Ico k="credit-card" size={14} style={{ color: T.amber }} /> Cobros y Renovaciones ({cobrosUrgentes.length})
            </div>
            <button type="button" onClick={() => setModulo?.("portal_clientes")} style={{ background: "none", border: "none", color: T.whiteDim, fontSize: 11.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
              Gestionar →
            </button>
          </div>
          {cobrosUrgentes.length === 0 ? (
            <Vacio text="Sin cobros vencidos ni renovaciones en los próximos 7 días." />
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {cobrosUrgentes.slice(0, 6).map(cb => {
                const d = daysUntil(cb.proximo_cobro);
                return (
                  <div key={cb.id} style={{ padding: "10px 12px", borderRadius: 8, background: T.bg0, border: `1px solid ${d < 0 ? T.red + "50" : T.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: T.white }}>{cb.cliente_nombre} · {money(cb.monto)}</div>
                      <div style={{ fontSize: 11.5, color: d < 0 ? T.red : T.amber, fontWeight: 600, marginTop: 2 }}>
                        {cb.concepto} · {d < 0 ? `Vencido hace ${Math.abs(d)}d` : d === 0 ? "Vence hoy" : `Vence en ${d}d`}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <Btn size="sm" variant="exito" onClick={() => registrarPagoRapido(cb)} style={{ height: 28, fontSize: 11.5 }}>
                        <Ico k="check" size={12} /> Cobrado
                      </Btn>
                      <Btn
                        size="sm"
                        onClick={() => abrirWaConfirm({
                          title: `Recordar pago · ${cb.cliente_nombre}`,
                          phone: cb.cliente_telefono,
                          dealId: cb.deal_id,
                          texto: `Hola ${cb.cliente_nombre}, te recordamos tu renovación de *${cb.concepto}* por *${money(cb.monto)}* (fecha: ${fdate(cb.proximo_cobro)}). ¡Gracias!`
                        })}
                        style={{ height: 28, fontSize: 11.5 }}
                      >
                        <Ico k="phone" size={12} />
                      </Btn>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Tarjeta>
      </div>

      {/* MODAL TAREA RÁPIDA */}
      <Modal open={quickTaskOpen} onClose={() => setQuickTaskOpen(false)} title="Agregar Tarea Rápida" width={420}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Campo label="¿Qué necesitas hacer hoy? *">
            <Inp value={quickTask.titulo} onChange={e => setQuickTask(p => ({ ...p, titulo: e.target.value }))} placeholder="Ej: Llamar a Klever para confirmar inicio..." />
          </Campo>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Fecha">
              <Inp type="date" value={quickTask.vencimiento} onChange={e => setQuickTask(p => ({ ...p, vencimiento: e.target.value }))} />
            </Campo>
            <Campo label="Prioridad">
              <Sel value={quickTask.prioridad} onChange={e => setQuickTask(p => ({ ...p, prioridad: e.target.value }))}>
                <option value="alta">Alta</option>
                <option value="media">Media</option>
                <option value="baja">Baja</option>
              </Sel>
            </Campo>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 6, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" onClick={() => setQuickTaskOpen(false)}>Cancelar</Btn>
            <Btn onClick={crearTareaRapida}>Guardar Tarea</Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL CONFIRMACIÓN WHATSAPP */}
      <Modal open={Boolean(waModal)} onClose={() => { if (!sendingWa) setWaModal(null); }} title={waModal?.title || "Confirmar envío por WhatsApp"} width={470}>
        {waModal && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {waAccs.length > 0 && (
              <Campo label="Enviar desde línea de WhatsApp">
                <Sel value={waModal.accountId} onChange={e => setWaModal(p => ({ ...p, accountId: e.target.value }))}>
                  {waAccs.map(a => <option key={a.id} value={a.id}>{a.nombre || a.phone || a.id}</option>)}
                </Sel>
              </Campo>
            )}
            <Campo label="Número de destino">
              <Inp value={waModal.phone} onChange={e => setWaModal(p => ({ ...p, phone: e.target.value }))} placeholder="+593 99 123 4567" />
            </Campo>
            <Campo label="Mensaje">
              <Inp rows={5} value={waModal.texto} onChange={e => setWaModal(p => ({ ...p, texto: e.target.value }))} />
            </Campo>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 6, borderTop: `1px solid ${T.border}` }}>
              <Btn variant="secundario" onClick={() => setWaModal(null)}>Cancelar</Btn>
              <Btn onClick={confirmarWa} disabled={sendingWa}>
                <Ico k="send" size={13} /> {sendingWa ? "Enviando..." : "Confirmar y Enviar"}
              </Btn>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

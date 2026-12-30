import { useState, useMemo, useEffect } from "react";
import { T } from "../theme";
import { uid, money, fdate, getApiUrl, ESTADO_CFG } from "../utils";
import { Av, Chip, Btn, Inp, Sel, Campo, Modal, Tarjeta, EncabezadoSeccion, Ico, Vacio } from "../components/ui";
import { sileo } from "../utils/sileo";
import { getAccessibleWhatsAppAccounts } from "../utils/whatsappAccess";
import { downloadAccountStatementPdf } from "../utils/accountStatementPdf";
import { downloadWorkOrderPdf } from "../utils/workOrderPdf";
import { DEFAULT_BANK_DETAILS, buildCobroLink } from "./CobroPublico";
import { useIsMobile } from "../hooks/useIsMobile";

const normPhone = (p) => String(p || "").replace(/\D/g, "").slice(-9);
const normStr = (s) => String(s || "").trim().toLowerCase();

const resolveCedula = (c, deals = []) => {
  if (!c) return "";
  const scan = (obj) => {
    if (!obj || typeof obj !== "object") return "";
    for (const [k, v] of Object.entries(obj)) {
      if (v && /ced|ruc|dni|ident|nit/i.test(k)) return String(v).trim();
    }
    return "";
  };
  const direct = c.cedula || c.ruc || c.ci || c.identificacion || scan(c.custom_fields);
  if (direct) return String(direct).trim();
  for (const d of deals) {
    const f = scan(d?.custom_fields);
    if (f) return f;
  }
  return "";
};

export const Cliente360 = ({ db, guardarEnSupa, setModulo, focusContactoId, setFocusContactoId }) => {
  const isMobile = useIsMobile(960);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [innerTab, setInnerTab] = useState("timeline"); // timeline | cobros | comercial | operacion | comunicaciones
  const [waModal, setWaModal] = useState(null);
  const [sendingWa, setSendingWa] = useState(false);
  const [quickPayModal, setQuickPayModal] = useState(false);
  const [quickPayForm, setQuickPayForm] = useState({ concepto: "", monto: 0, fecha_vencimiento: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10) });
  const [quickTaskModal, setQuickTaskModal] = useState(false);
  const [quickTaskForm, setQuickTaskForm] = useState({ titulo: "", fecha: new Date(Date.now() + 86400000).toISOString().slice(0, 10), hora: "10:00", tipo: "Llamada" });
  const [noteText, setNoteText] = useState("");
  const [savingQuick, setSavingQuick] = useState(false);

  const orgActual = (db.organizacion || []).find(o => o.id === db.usuario?.org_id) || (db.organizacion || [])[0];
  const orgName = orgActual?.nombre || db.empresaConfigs?.nombre || "Ensing";
  const bankDetails = useMemo(
    () => ({ ...DEFAULT_BANK_DETAILS, ...(orgActual?.config?.datos_bancarios || {}) }),
    [orgActual]
  );

  const waAccs = useMemo(
    () => getAccessibleWhatsAppAccounts(db.whatsapp_accounts, db.usuario),
    [db.whatsapp_accounts, db.usuario]
  );
  const allowedWaIds = useMemo(() => new Set(waAccs.map(a => String(a.id))), [waAccs]);

  const contactos = useMemo(
    () => (db.contactos || []).slice().sort((a, b) => String(a?.nombre || "").localeCompare(String(b?.nombre || ""))),
    [db.contactos]
  );

  // Abrir automáticamente contacto enfocado desde Contactos o Inbox Único
  useEffect(() => {
    if (focusContactoId) {
      setSelectedId(focusContactoId);
      setInnerTab("timeline");
      if (setFocusContactoId) setFocusContactoId(null);
    } else if (!selectedId && !isMobile && contactos.length > 0) {
      setSelectedId(contactos[0].id);
    }
  }, [focusContactoId, setFocusContactoId, selectedId, isMobile, contactos]);

  const clientMatchFn = (contact) => {
    const cid = contact?.id;
    const nameL = normStr(contact?.nombre);
    const emailL = normStr(contact?.email);
    const phone9 = normPhone(contact?.telefono);

    return (rec) => {
      if (!rec) return false;
      if (cid && (rec.contacto_id === cid || rec.contact_id === cid)) return true;
      if (nameL && (normStr(rec.cliente_nombre) === nameL || normStr(rec.contacto_nombre) === nameL)) return true;
      if (emailL && (normStr(rec.cliente_email) === emailL || normStr(rec.email) === emailL || normStr(rec.de) === emailL || normStr(rec.para) === emailL)) return true;
      if (phone9 && phone9.length >= 7) {
        const rp = normPhone(rec.cliente_telefono || rec.telefono || rec.chat_id || rec.from_phone || rec.to_phone);
        if (rp && rp === phone9) return true;
      }
      return false;
    };
  };

  // Índices ligeros para la lista lateral
  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contactos.filter(c => {
      if (!q) return true;
      const ced = resolveCedula(c);
      const hay = [c.nombre, c.empresa, c.email, c.telefono, c.cargo, ced].filter(Boolean).join(" ").toLowerCase();
      return hay.includes(q);
    });
  }, [contactos, search]);

  const activeContact = useMemo(
    () => contactos.find(c => c.id === selectedId) || null,
    [contactos, selectedId]
  );

  // Consolidación 360° de todos los módulos para el cliente activo
  const dossier = useMemo(() => {
    if (!activeContact) return null;
    const match = clientMatchFn(activeContact);

    const deals = (db.deals || []).filter(d => d && (d.contacto_id === activeContact.id || match(d)));
    const dealIds = new Set(deals.map(d => d.id));
    const matchOrDeal = (r) => match(r) || (r?.deal_id && dealIds.has(r.deal_id));

    const enlaces = (db.enlaces_cobro || []).filter(matchOrDeal);
    const planes = (db.planes_pago || []).filter(matchOrDeal);
    const cobrosRec = (db.cobros_recurrentes || []).filter(matchOrDeal);
    const cotizaciones = (db.cotizaciones || []).filter(matchOrDeal);
    const contratos = (db.contratos_legales || []).filter(matchOrDeal);
    const proyectos = (db.proyectos_entrega || []).filter(matchOrDeal);
    const ordenes = (db.ordenes_trabajo || []).filter(matchOrDeal);
    const tickets = (db.tickets_soporte || []).filter(matchOrDeal);
    const activos = (db.activos_clientes || []).filter(matchOrDeal);
    const tareas = (db.tareas || []).filter(matchOrDeal);
    const actividades = (db.actividades || []).filter(matchOrDeal);
    const notas = (db.notas || []).filter(n => n && (n.contacto_id === activeContact.id || (n.deal_id && dealIds.has(n.deal_id)) || (activeContact.nombre && String(n.titulo || "").toLowerCase().includes(normStr(activeContact.nombre)))));
    const emails = (db.emails || []).filter(e => {
      const em = normStr(activeContact.email);
      if (!em) return false;
      return normStr(e?.de).includes(em) || normStr(e?.para).includes(em) || normStr(e?.from).includes(em) || normStr(e?.to).includes(em);
    });
    const phone9 = normPhone(activeContact.telefono);
    const waMsgs = phone9.length >= 7
      ? (db.whatsapp_messages || []).filter(m => {
          if (!m) return false;
          const accId = String(m.account_id || m.accountId || "");
          if (accId && allowedWaIds.size > 0 && !allowedWaIds.has(accId)) return false;
          const p = normPhone(m.chat_id || m.from || m.to || m.phone);
          return p && p === phone9;
        }).slice(0, 40)
      : [];

    // Finanzas consolidadas sin duplicar cuotas que ya están en enlaces
    const coveredCuotas = new Set();
    let totalCobrado = 0;
    let saldoPendiente = 0;

    enlaces.forEach(e => {
      if (e.plan_pago_id && e.cuota_id) coveredCuotas.add(`${e.plan_pago_id}::${e.cuota_id}`);
      const amt = Number(e.monto) || 0;
      if (e.estado === "aprobado") totalCobrado += amt;
      else saldoPendiente += amt;
    });

    planes.forEach(pl => {
      (pl.cuotas || []).forEach(c => {
        if (coveredCuotas.has(`${pl.id}::${c.id}`)) return;
        const amt = Number(c.monto) || 0;
        if (c.estado === "pagada") totalCobrado += amt;
        else saldoPendiente += amt;
      });
    });

    const pipelineActivo = deals.reduce((s, d) => s + (Number(d.valor) || 0), 0);
    const cedula = resolveCedula(activeContact, deals);

    // Línea de tiempo unificada
    const timeline = [];
    deals.forEach(d => timeline.push({ id: `dl_${d.id}`, tipo: "Negocio", color: "#2563EB", titulo: d.titulo, detalle: `Valor: ${money(d.valor || 0)} · Resp: ${d.responsable || "—"}`, fecha: d.creado || d.fechaCierre }));
    enlaces.forEach(e => timeline.push({ id: `plk_${e.id}`, tipo: e.estado === "aprobado" ? "Pago Aprobado" : "Enlace de Cobro", color: e.estado === "aprobado" ? "#15803D" : "#D97706", titulo: e.concepto, detalle: `${money(e.monto || 0)} · Estado: ${e.estado}`, fecha: e.fecha_aprobacion || e.creado }));
    cotizaciones.forEach(c => timeline.push({ id: `cot_${c.id}`, tipo: "Cotización", color: "#7C3AED", titulo: c.titulo || c.numero || "Cotización", detalle: `${money(c.total || 0)} · ${c.estado || "borrador"}`, fecha: c.creado }));
    contratos.forEach(c => timeline.push({ id: `ctr_${c.id}`, tipo: "Contrato", color: "#0F766E", titulo: c.titulo || c.numero, detalle: `Estado: ${c.estado || "borrador"}`, fecha: c.fecha_firma || c.creado }));
    proyectos.forEach(p => timeline.push({ id: `prj_${p.id}`, tipo: "Proyecto", color: "#0284C7", titulo: p.titulo, detalle: `Estado: ${p.estado || "en_curso"}`, fecha: p.creado }));
    ordenes.forEach(o => timeline.push({ id: `ot_${o.id}`, tipo: "Orden de Trabajo", color: "#111111", titulo: `${o.codigo || "OT"} · ${o.titulo}`, detalle: `Estado: ${o.estado} · Técnico: ${o.tecnico_nombre || "—"}`, fecha: o.firma_fecha || o.creado }));
    tickets.forEach(t => timeline.push({ id: `tk_${t.id}`, tipo: "Ticket Soporte", color: "#DC2626", titulo: t.asunto, detalle: `Prioridad: ${t.prioridad || "media"} · ${t.estado}`, fecha: t.creado }));
    actividades.forEach(a => timeline.push({ id: `act_${a.id}`, tipo: a.tipo || "Actividad", color: "#64748B", titulo: a.titulo || a.descripcion || "Actividad", detalle: a.descripcion || "", fecha: a.fecha || a.creado }));
    notas.forEach(n => timeline.push({ id: `nt_${n.id}`, tipo: "Nota", color: "#475569", titulo: n.titulo || "Nota interna", detalle: String(n.contenido || "").slice(0, 140), fecha: n.creado }));
    timeline.sort((a, b) => new Date(b.fecha || 0).getTime() - new Date(a.fecha || 0).getTime());

    return {
      cedula,
      deals,
      enlaces,
      planes,
      cobrosRec,
      cotizaciones,
      contratos,
      proyectos,
      ordenes,
      tickets,
      activos,
      tareas,
      actividades,
      notas,
      emails,
      waMsgs,
      totalCobrado,
      saldoPendiente,
      pipelineActivo,
      timeline
    };
  }, [activeContact, db, allowedWaIds]);

  const abrirWa = (textoPre = "") => {
    if (!activeContact) return;
    const activeWa = waAccs.find(a => a.estado === "conectado" || a.ready) || waAccs[0];
    setWaModal({
      title: `Enviar WhatsApp · ${activeContact.nombre}`,
      phone: activeContact.telefono || "",
      accountId: activeWa?.id || "",
      dealId: dossier?.deals?.[0]?.id || null,
      texto: textoPre || `Hola ${activeContact.nombre}, te escribimos desde ${orgName}. ¿Cómo podemos ayudarte hoy?`
    });
  };

  const confirmarWa = async () => {
    if (!waModal) return;
    const cleanPhone = String(waModal.phone || "").trim();
    const cleanText = String(waModal.texto || "").trim();
    if (!cleanText) return sileo.error("Escribe el mensaje.");
    const chosenAcc = waAccs.find(a => String(a.id) === String(waModal.accountId)) || waAccs[0];
    if (chosenAcc && cleanPhone) {
      setSendingWa(true);
      try {
        const r = await fetch(`${getApiUrl(db)}/api/whatsapp/send`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            accountId: chosenAcc.id,
            phone: cleanPhone,
            text: cleanText,
            dealId: waModal.dealId || null,
            org_id: db.usuario?.org_id
          })
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) {
          sileo.success("Mensaje enviado por WhatsApp");
          setWaModal(null);
          return;
        }
      } catch (_) {}
      finally {
        setSendingWa(false);
      }
    }
    const digits = cleanPhone.replace(/\D/g, "");
    window.open(
      digits ? `https://wa.me/${digits}?text=${encodeURIComponent(cleanText)}` : `https://wa.me/?text=${encodeURIComponent(cleanText)}`,
      "_blank",
      "noopener,noreferrer"
    );
    setWaModal(null);
  };

  const crearCobroRapido = async () => {
    if (!activeContact || savingQuick) return;
    if (!quickPayForm.concepto.trim() || !(Number(quickPayForm.monto) > 0)) {
      return sileo.error("Indica el concepto y un monto mayor a 0.");
    }
    setSavingQuick(true);
    try {
      const tok = "pay" + uid();
      const rec = {
        id: "plk" + uid(),
        token: tok,
        contacto_id: activeContact.id,
        deal_id: dossier?.deals?.[0]?.id || null,
        cliente_nombre: activeContact.nombre,
        cliente_cedula: dossier?.cedula || "",
        cliente_telefono: activeContact.telefono || "",
        cliente_email: activeContact.email || "",
        concepto: quickPayForm.concepto.trim(),
        monto: Number(quickPayForm.monto) || 0,
        fecha_vencimiento: quickPayForm.fecha_vencimiento,
        empresa_emisora: orgName,
        datos_bancarios: { ...bankDetails },
        estado: "pendiente",
        creado: new Date().toISOString()
      };
      const { error } = await guardarEnSupa("enlaces_cobro", rec);
      if (!error) {
        const url = buildCobroLink(tok);
        setQuickPayModal(false);
        setQuickPayForm({ concepto: "", monto: 0, fecha_vencimiento: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10) });
        sileo.success("Enlace de cobro creado");
        abrirWa(`Estimado/a ${activeContact.nombre}, le compartimos su enlace de pago por *${rec.concepto}* (${money(rec.monto)}).\n\nEn el siguiente enlace encontrará los datos bancarios de ${bankDetails.banco} y podrá adjuntar su comprobante:\n${url}`);
      }
    } finally {
      setSavingQuick(false);
    }
  };

  const crearSeguimientoRapido = async () => {
    if (!activeContact || savingQuick) return;
    if (!quickTaskForm.titulo.trim()) return sileo.error("Indica el motivo del seguimiento.");
    setSavingQuick(true);
    try {
      const rec = {
        id: "act" + uid(),
        tipo: quickTaskForm.tipo || "Llamada",
        titulo: quickTaskForm.titulo.trim(),
        descripcion: `Seguimiento con ${activeContact.nombre}`,
        contacto_id: activeContact.id,
        deal_id: dossier?.deals?.[0]?.id || null,
        fecha: `${quickTaskForm.fecha}T${quickTaskForm.hora || "10:00"}`,
        responsable: db.usuario?.name || "",
        completada: false,
        creado: new Date().toISOString()
      };
      const { error } = await guardarEnSupa("actividades", rec);
      if (!error) {
        setQuickTaskModal(false);
        setQuickTaskForm({ titulo: "", fecha: new Date(Date.now() + 86400000).toISOString().slice(0, 10), hora: "10:00", tipo: "Llamada" });
        sileo.success("Seguimiento agendado en el calendario");
      }
    } finally {
      setSavingQuick(false);
    }
  };

  const agregarNotaRapida = async () => {
    if (!activeContact || !noteText.trim()) return;
    const rec = {
      id: "nt" + uid(),
      titulo: `Nota · ${activeContact.nombre}`,
      contenido: noteText.trim(),
      contacto_id: activeContact.id,
      deal_id: dossier?.deals?.[0]?.id || null,
      autor: db.usuario?.name || "Usuario",
      creado: new Date().toISOString()
    };
    const { error } = await guardarEnSupa("notas", rec);
    if (!error) {
      setNoteText("");
      sileo.success("Nota guardada en el expediente");
    }
  };

  const cambiarEtapaDeal = async (deal, newStageId) => {
    const { error } = await guardarEnSupa("deals", { ...deal, etapa_id: newStageId });
    if (!error) sileo.success("Etapa actualizada");
  };

  const showListPane = !isMobile || !activeContact;
  const showDetailPane = !isMobile || Boolean(activeContact);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <EncabezadoSeccion
        title="Expediente 360° del Cliente"
        sub="Vista consolidada de cartera, contratos, proyectos, órdenes de trabajo, tickets y comunicaciones en un solo lugar"
      />

      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "300px 1fr", gap: 14, alignItems: "start" }}>
        {/* DIRECTORIO IZQUIERDO */}
        {showListPane && (
          <Tarjeta style={{ padding: 12, background: T.bg1, display: "flex", flexDirection: "column", gap: 10, maxHeight: isMobile ? "none" : "calc(100vh - 170px)", overflow: "hidden" }}>
            <div style={{ position: "relative" }}>
              <Ico k="search" size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: T.whiteDim, pointerEvents: "none" }} />
              <Inp value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar cliente, cédula, empresa..." style={{ paddingLeft: 30 }} />
            </div>
            <div style={{ fontSize: 11, color: T.whiteDim, fontWeight: 600 }}>
              {filteredContacts.length} cliente{filteredContacts.length === 1 ? "" : "s"}
            </div>
            <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 6, flex: 1 }}>
              {filteredContacts.map(c => {
                const active = activeContact?.id === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => { setSelectedId(c.id); setInnerTab("timeline"); }}
                    style={{
                      textAlign: "left", padding: "10px 11px", borderRadius: 8, cursor: "pointer", fontFamily: "inherit",
                      display: "flex", alignItems: "center", gap: 10,
                      background: active ? T.bg2 : "transparent",
                      border: `1px solid ${active ? T.teal : T.border}`
                    }}
                  >
                    <Av text={c.avatar || (c.nombre || "?").slice(0, 2).toUpperCase()} color={c.color || T.teal} size={34} fs={12} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: T.white, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.nombre}</div>
                      <div style={{ fontSize: 11, color: T.whiteDim, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {c.empresa || c.telefono || c.email || "Sin detalle"}
                      </div>
                    </div>
                  </button>
                );
              })}
              {filteredContacts.length === 0 && <Vacio text="Sin clientes encontrados" />}
            </div>
          </Tarjeta>
        )}

        {/* PANEL DERECHO: EXPEDIENTE 360° */}
        {showDetailPane && (
          !activeContact || !dossier ? (
            <Tarjeta style={{ padding: 48, textAlign: "center", background: T.bg1 }}>
              <Vacio text="Selecciona un cliente de la lista para abrir su Expediente 360° completo." />
            </Tarjeta>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {/* CABECERA EJECUTIVA DEL CLIENTE */}
              <Tarjeta style={{ padding: 18, background: T.bg1, display: "flex", flexDirection: "column", gap: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                  <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
                    {isMobile && (
                      <Btn size="sm" variant="secundario" onClick={() => setSelectedId(null)}>←</Btn>
                    )}
                    <Av text={activeContact.avatar || (activeContact.nombre || "?").slice(0, 2).toUpperCase()} color={activeContact.color || T.teal} size={48} fs={16} />
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <h3 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: T.white }}>{activeContact.nombre}</h3>
                        <Chip
                          label={(ESTADO_CFG[activeContact.estado] || ESTADO_CFG.lead).label}
                          color={(ESTADO_CFG[activeContact.estado] || ESTADO_CFG.lead).color}
                          bg={(ESTADO_CFG[activeContact.estado] || ESTADO_CFG.lead).bg}
                        />
                      </div>
                      <div style={{ fontSize: 12.5, color: T.whiteDim, marginTop: 3, display: "flex", gap: 12, flexWrap: "wrap" }}>
                        {activeContact.empresa && <span>{activeContact.empresa}{activeContact.cargo ? ` · ${activeContact.cargo}` : ""}</span>}
                        {dossier.cedula && <span>C.I./RUC: <strong style={{ color: T.whiteOff }}>{dossier.cedula}</strong></span>}
                        {activeContact.telefono && <span>{activeContact.telefono}</span>}
                        {activeContact.email && <span>{activeContact.email}</span>}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <Btn size="sm" onClick={() => abrirWa()}><Ico k="phone" size={12} /> WhatsApp</Btn>
                    <Btn size="sm" variant="secundario" onClick={() => setQuickPayModal(true)}><Ico k="credit-card" size={12} /> Cobro Rápido</Btn>
                    <Btn size="sm" variant="secundario" onClick={() => setQuickTaskModal(true)}><Ico k="calendar" size={12} /> Seguimiento</Btn>
                    {setModulo && (
                      <Btn size="sm" variant="secundario" onClick={() => setModulo("cotizaciones")}><Ico k="note" size={12} /> Cotizar</Btn>
                    )}
                  </div>
                </div>

                {/* 4 KPIs EJECUTIVOS */}
                <div className="crm-grid-4-mobile-2" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 10 }}>
                  {[
                    { label: "Total Cobrado (LTV)", val: money(dossier.totalCobrado), color: T.green },
                    { label: "Saldo Pendiente", val: money(dossier.saldoPendiente), color: dossier.saldoPendiente > 0 ? T.amber : T.whiteDim },
                    { label: "Negocios / Pipeline", val: `${dossier.deals.length} (${money(dossier.pipelineActivo)})`, color: T.white },
                    { label: "Proyectos / OT / Tickets", val: `${dossier.proyectos.length} · ${dossier.ordenes.length} · ${dossier.tickets.length}`, color: T.whiteOff }
                  ].map((k, i) => (
                    <div key={i} style={{ padding: "11px 13px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}` }}>
                      <div style={{ fontSize: 10, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase" }}>{k.label}</div>
                      <div style={{ fontSize: 16, fontWeight: 800, color: k.color, marginTop: 3, fontVariantNumeric: "tabular-nums" }}>{k.val}</div>
                    </div>
                  ))}
                </div>
              </Tarjeta>

              {/* TABS DEL EXPEDIENTE */}
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {[
                  { id: "timeline", label: `Línea de Tiempo (${dossier.timeline.length})` },
                  { id: "cobros", label: `Cobros & Planes (${dossier.enlaces.length + dossier.planes.length})` },
                  { id: "comercial", label: `Comercial (${dossier.deals.length + dossier.cotizaciones.length + dossier.contratos.length})` },
                  { id: "operacion", label: `Operación (${dossier.proyectos.length + dossier.ordenes.length + dossier.tickets.length + dossier.activos.length})` },
                  { id: "comunicaciones", label: `Comunicaciones & Notas (${dossier.waMsgs.length + dossier.emails.length + dossier.notas.length})` }
                ].map(t => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setInnerTab(t.id)}
                    style={{
                      padding: "7px 13px", borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
                      background: innerTab === t.id ? T.teal : T.bg1,
                      color: innerTab === t.id ? T.btnText : T.whiteOff,
                      border: `1px solid ${innerTab === t.id ? T.teal : T.border}`
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* TAB 1: LÍNEA DE TIEMPO */}
              {innerTab === "timeline" && (
                <Tarjeta style={{ padding: 16, background: T.bg1 }}>
                  {dossier.timeline.length === 0 ? (
                    <Vacio text="Aún no hay movimientos registrados para este cliente." />
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      {dossier.timeline.slice(0, 60).map(ev => (
                        <div key={ev.id} style={{ display: "flex", gap: 12, alignItems: "flex-start", paddingBottom: 10, borderBottom: `1px solid ${T.border}` }}>
                          <span style={{ fontSize: 10.5, fontWeight: 700, padding: "3px 8px", borderRadius: 99, background: T.bg0, border: `1px solid ${ev.color}`, color: ev.color, whiteSpace: "nowrap" }}>
                            {ev.tipo}
                          </span>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 13, fontWeight: 700, color: T.white }}>{ev.titulo}</div>
                            {ev.detalle && <div style={{ fontSize: 12, color: T.whiteDim, marginTop: 2 }}>{ev.detalle}</div>}
                          </div>
                          <div style={{ fontSize: 11.5, color: T.whiteDim, whiteSpace: "nowrap" }}>{fdate(ev.fecha)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </Tarjeta>
              )}

              {/* TAB 2: COBROS Y PLANES */}
              {innerTab === "cobros" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {dossier.planes.map(plan => (
                    <Tarjeta key={plan.id} style={{ padding: 15, background: T.bg1, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                      <div>
                        <div style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase" }}>Plan de Pagos</div>
                        <div style={{ fontSize: 14, fontWeight: 700, color: T.white }}>{plan.concepto}</div>
                        <div style={{ fontSize: 12, color: T.whiteDim }}>
                          Total: {money(plan.monto_total || 0)} · {(plan.cuotas || []).filter(c => c.estado === "pagada").length}/{(plan.cuotas || []).length} cuotas pagadas
                        </div>
                      </div>
                      <Btn size="sm" variant="secundario" onClick={() => {
                        downloadAccountStatementPdf({ plan, empresa: orgName, bank: bankDetails, emitidoPor: db.usuario?.name || "" });
                        sileo.success("Estado de Cuenta PDF generado");
                      }}>
                        <Ico k="download" size={12} /> Estado de Cuenta PDF
                      </Btn>
                    </Tarjeta>
                  ))}
                  {dossier.enlaces.map(pl => (
                    <Tarjeta key={pl.id} style={{ padding: 14, background: T.bg1, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                      <div>
                        <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white }}>{pl.concepto}</div>
                        <div style={{ fontSize: 12, color: T.whiteDim }}>
                          {money(pl.monto || 0)} · Vence: {fdate(pl.fecha_vencimiento)} · Estado: <strong>{pl.estado}</strong>
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 6 }}>
                        <Btn size="sm" variant="secundario" onClick={async () => {
                          const u = buildCobroLink(pl.token || pl.id);
                          try { await navigator.clipboard.writeText(u); sileo.success("Link copiado"); } catch (_) {}
                        }}>Copiar Link</Btn>
                        <Btn size="sm" onClick={() => abrirWa(`Estimado/a ${activeContact.nombre}, aquí tiene el enlace de pago por ${pl.concepto} (${money(pl.monto)}):\n${buildCobroLink(pl.token || pl.id)}`)}>
                          WhatsApp
                        </Btn>
                      </div>
                    </Tarjeta>
                  ))}
                  {dossier.planes.length === 0 && dossier.enlaces.length === 0 && (
                    <Tarjeta style={{ padding: 30, textAlign: "center", background: T.bg1 }}>
                      <Vacio text="Este cliente no tiene planes de pago ni enlaces de cobro aún." />
                    </Tarjeta>
                  )}
                </div>
              )}

              {/* TAB 3: COMERCIAL */}
              {innerTab === "comercial" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {dossier.deals.map(d => {
                    const pl = (db.pipelines || []).find(p => p.id === d.pipeline_id);
                    return (
                      <Tarjeta key={d.id} style={{ padding: 14, background: T.bg1, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                        <div>
                          <div style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase" }}>Negocio / Pipeline</div>
                          <div style={{ fontSize: 14.5, fontWeight: 700, color: T.white }}>{d.titulo}</div>
                          <div style={{ fontSize: 12, color: T.whiteDim }}>Valor: <strong style={{ color: T.green }}>{money(d.valor || 0)}</strong> · Resp: {d.responsable || "—"}</div>
                        </div>
                        {pl?.etapas?.length > 0 && (
                          <Sel value={d.etapa_id || ""} onChange={e => cambiarEtapaDeal(d, e.target.value)} style={{ width: 190, height: 32, fontSize: 12 }}>
                            {pl.etapas.map(et => <option key={et.id} value={et.id}>{et.nombre}</option>)}
                          </Sel>
                        )}
                      </Tarjeta>
                    );
                  })}
                  {dossier.cotizaciones.map(c => (
                    <Tarjeta key={c.id} style={{ padding: 14, background: T.bg1, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <div>
                        <div style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim }}>COTIZACIÓN · {c.numero || ""}</div>
                        <div style={{ fontSize: 14, fontWeight: 700, color: T.white }}>{c.titulo || "Propuesta comercial"}</div>
                      </div>
                      <div style={{ fontSize: 14, fontWeight: 800, color: T.white }}>{money(c.total || 0)}</div>
                    </Tarjeta>
                  ))}
                  {dossier.contratos.map(c => (
                    <Tarjeta key={c.id} style={{ padding: 14, background: T.bg1, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <div>
                        <div style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim }}>CONTRATO · {c.numero || ""}</div>
                        <div style={{ fontSize: 14, fontWeight: 700, color: T.white }}>{c.titulo}</div>
                      </div>
                      <span style={{ fontSize: 11.5, fontWeight: 700, color: c.estado === "firmado" ? T.green : T.amber }}>{String(c.estado || "borrador").toUpperCase()}</span>
                    </Tarjeta>
                  ))}
                  {dossier.deals.length === 0 && dossier.cotizaciones.length === 0 && dossier.contratos.length === 0 && (
                    <Tarjeta style={{ padding: 30, textAlign: "center", background: T.bg1 }}>
                      <Vacio text="Sin negocios, cotizaciones ni contratos vinculados." />
                    </Tarjeta>
                  )}
                </div>
              )}

              {/* TAB 4: OPERACIÓN */}
              {innerTab === "operacion" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {dossier.proyectos.map(p => {
                    const tot = (p.tareas || []).length;
                    const done = (p.tareas || []).filter(t => t.completada).length;
                    const pct = tot > 0 ? Math.round((done / tot) * 100) : 0;
                    return (
                      <Tarjeta key={p.id} style={{ padding: 14, background: T.bg1 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, fontWeight: 700, color: T.white }}>
                          <span>Proyecto: {p.titulo}</span>
                          <span>{pct}%</span>
                        </div>
                        <div style={{ height: 5, borderRadius: 99, background: T.bg2, marginTop: 8, overflow: "hidden" }}>
                          <div style={{ width: `${pct}%`, height: "100%", background: T.teal }} />
                        </div>
                      </Tarjeta>
                    );
                  })}
                  {dossier.ordenes.map(ot => (
                    <Tarjeta key={ot.id} style={{ padding: 14, background: T.bg1, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                      <div>
                        <div style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim }}>{ot.codigo} · {ot.tipo}</div>
                        <div style={{ fontSize: 14, fontWeight: 700, color: T.white }}>{ot.titulo}</div>
                        <div style={{ fontSize: 12, color: T.whiteDim }}>Estado: {ot.estado} · Técnico: {ot.tecnico_nombre || "—"}</div>
                      </div>
                      <Btn size="sm" variant="secundario" onClick={() => downloadWorkOrderPdf({ orden: ot, empresa: orgName, emitidoPor: db.usuario?.name })}>
                        <Ico k="download" size={12} /> Acta PDF
                      </Btn>
                    </Tarjeta>
                  ))}
                  {dossier.tickets.map(tk => (
                    <Tarjeta key={tk.id} style={{ padding: 14, background: T.bg1, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <div>
                        <div style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim }}>TICKET · {tk.numero || ""}</div>
                        <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white }}>{tk.asunto}</div>
                      </div>
                      <span style={{ fontSize: 11, fontWeight: 700, color: tk.estado === "cerrado" ? T.green : T.amber }}>{tk.estado}</span>
                    </Tarjeta>
                  ))}
                  {dossier.activos.map(a => (
                    <Tarjeta key={a.id} style={{ padding: 14, background: T.bg1, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <div>
                        <div style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim }}>ACTIVO · {a.tipo}</div>
                        <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white }}>{a.nombre}</div>
                      </div>
                      <span style={{ fontSize: 12, color: T.whiteDim }}>Vence: {fdate(a.fecha_vencimiento)}</span>
                    </Tarjeta>
                  ))}
                  {dossier.proyectos.length === 0 && dossier.ordenes.length === 0 && dossier.tickets.length === 0 && dossier.activos.length === 0 && (
                    <Tarjeta style={{ padding: 30, textAlign: "center", background: T.bg1 }}>
                      <Vacio text="Sin proyectos, órdenes de trabajo, tickets ni activos registrados para este cliente." />
                    </Tarjeta>
                  )}
                </div>
              )}

              {/* TAB 5: COMUNICACIONES Y NOTAS */}
              {innerTab === "comunicaciones" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <Tarjeta style={{ padding: 14, background: T.bg1, display: "flex", flexDirection: "column", gap: 8 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: T.white }}>Agregar Nota Rápida al Expediente</div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <Inp value={noteText} onChange={e => setNoteText(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); agregarNotaRapida(); } }} placeholder="Escribe un acuerdo, observación o comentario interno..." style={{ flex: 1 }} />
                      <Btn size="sm" onClick={agregarNotaRapida}>Guardar</Btn>
                    </div>
                  </Tarjeta>

                  {dossier.notas.map(n => (
                    <Tarjeta key={n.id} style={{ padding: 13, background: T.bg1 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, color: T.whiteDim }}>
                        <strong>{n.autor || "Nota interna"}</strong>
                        <span>{fdate(n.creado)}</span>
                      </div>
                      <div style={{ fontSize: 13, color: T.whiteOff, marginTop: 4, whiteSpace: "pre-wrap" }}>{n.contenido}</div>
                    </Tarjeta>
                  ))}

                  {dossier.waMsgs.slice(0, 15).map(m => (
                    <Tarjeta key={m.id} style={{ padding: 12, background: T.bg1 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: T.whiteDim }}>
                        <span style={{ fontWeight: 700, color: "#15803D" }}>WhatsApp · {m.from_me ? "Enviado" : "Recibido"}</span>
                        <span>{fdate(m.timestamp || m.creado)}</span>
                      </div>
                      <div style={{ fontSize: 12.5, color: T.whiteOff, marginTop: 3 }}>{m.body || m.texto || "[Adjunto]"}</div>
                    </Tarjeta>
                  ))}

                  {dossier.emails.slice(0, 10).map(e => (
                    <Tarjeta key={e.id} style={{ padding: 12, background: T.bg1 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: T.whiteDim }}>
                        <span style={{ fontWeight: 700, color: "#2563EB" }}>Correo · {e.asunto || e.subject || "(Sin asunto)"}</span>
                        <span>{fdate(e.fecha || e.creado)}</span>
                      </div>
                      <div style={{ fontSize: 12, color: T.whiteDim, marginTop: 3 }}>{String(e.cuerpo || e.body || "").replace(/<[^>]+>/g, " ").slice(0, 180)}</div>
                    </Tarjeta>
                  ))}
                </div>
              )}
            </div>
          )
        )}
      </div>

      {/* MODAL COBRO RÁPIDO */}
      <Modal open={quickPayModal} onClose={() => setQuickPayModal(false)} title={`Enlace de Cobro Rápido · ${activeContact?.nombre || ""}`} width={480}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Campo label="Concepto *">
            <Inp value={quickPayForm.concepto} onChange={e => setQuickPayForm(p => ({ ...p, concepto: e.target.value }))} placeholder="Ej. Abono inicial proyecto / Cuota mensual" />
          </Campo>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Monto (USD) *">
              <Inp type="number" min={1} value={quickPayForm.monto} onChange={e => setQuickPayForm(p => ({ ...p, monto: e.target.value }))} />
            </Campo>
            <Campo label="Vencimiento">
              <Inp type="date" value={quickPayForm.fecha_vencimiento} onChange={e => setQuickPayForm(p => ({ ...p, fecha_vencimiento: e.target.value }))} />
            </Campo>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <Btn variant="secundario" onClick={() => setQuickPayModal(false)}>Cancelar</Btn>
            <Btn onClick={crearCobroRapido} disabled={savingQuick}>{savingQuick ? "Creando..." : "Generar y Enviar por WA"}</Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL SEGUIMIENTO RÁPIDO */}
      <Modal open={quickTaskModal} onClose={() => setQuickTaskModal(false)} title={`Agendar Seguimiento · ${activeContact?.nombre || ""}`} width={480}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Campo label="Motivo / Actividad *">
            <Inp value={quickTaskForm.titulo} onChange={e => setQuickTaskForm(p => ({ ...p, titulo: e.target.value }))} placeholder="Ej. Llamar para confirmar propuesta" />
          </Campo>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
            <Campo label="Tipo">
              <Sel value={quickTaskForm.tipo} onChange={e => setQuickTaskForm(p => ({ ...p, tipo: e.target.value }))}>
                <option value="Llamada">Llamada</option>
                <option value="Reunión">Reunión</option>
                <option value="Visita">Visita</option>
                <option value="WhatsApp">WhatsApp</option>
              </Sel>
            </Campo>
            <Campo label="Fecha">
              <Inp type="date" value={quickTaskForm.fecha} onChange={e => setQuickTaskForm(p => ({ ...p, fecha: e.target.value }))} />
            </Campo>
            <Campo label="Hora">
              <Inp type="time" value={quickTaskForm.hora} onChange={e => setQuickTaskForm(p => ({ ...p, hora: e.target.value }))} />
            </Campo>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <Btn variant="secundario" onClick={() => setQuickTaskModal(false)}>Cancelar</Btn>
            <Btn onClick={crearSeguimientoRapido} disabled={savingQuick}>{savingQuick ? "Agendando..." : "Agendar"}</Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL WHATSAPP */}
      <Modal open={Boolean(waModal)} onClose={() => setWaModal(null)} title={waModal?.title || "Enviar WhatsApp"} width={520}>
        {waModal && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {waAccs.length > 0 && (
              <Campo label="Cuenta WhatsApp">
                <Sel value={waModal.accountId} onChange={e => setWaModal(m => ({ ...m, accountId: e.target.value }))}>
                  {waAccs.map(a => <option key={a.id} value={a.id}>{a.nombre || a.phone || a.id}</option>)}
                </Sel>
              </Campo>
            )}
            <Campo label="Teléfono destino">
              <Inp value={waModal.phone} onChange={e => setWaModal(m => ({ ...m, phone: e.target.value }))} />
            </Campo>
            <Campo label="Mensaje">
              <textarea
                rows={6}
                value={waModal.texto}
                onChange={e => setWaModal(m => ({ ...m, texto: e.target.value }))}
                style={{ width: "100%", boxSizing: "border-box", padding: 10, borderRadius: 8, border: `1px solid ${T.border}`, background: T.bg0, color: T.white, fontSize: 12.5, fontFamily: "inherit" }}
              />
            </Campo>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Btn variant="secundario" onClick={() => setWaModal(null)}>Cancelar</Btn>
              <Btn onClick={confirmarWa} disabled={sendingWa}>{sendingWa ? "Enviando..." : "Confirmar envío"}</Btn>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

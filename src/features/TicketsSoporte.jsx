import { useState, useMemo, useRef } from "react";
import { T } from "../theme";
import { uid, fdate, getApiUrl } from "../utils";
import { Btn, Inp, Sel, Campo, Modal, Tarjeta, EncabezadoSeccion, Ico, Vacio } from "../components/ui";
import { sileo } from "../utils/sileo";
import { getAccessibleWhatsAppAccounts } from "../utils/whatsappAccess";

const PRIORIDADES = {
  urgente: { label: "Urgente", sla: 4, color: "#991B1B", bg: "rgba(153,27,27,0.10)" },
  alta: { label: "Alta", sla: 12, color: "#92400E", bg: "rgba(146,64,14,0.10)" },
  media: { label: "Media", sla: 24, color: "#1E40AF", bg: "rgba(30,64,175,0.10)" },
  baja: { label: "Baja", sla: 48, color: "#475569", bg: "rgba(71,85,105,0.10)" }
};

const ESTADOS_TK = {
  abierto: { label: "Abierto", color: "#991B1B", bg: "rgba(153,27,27,0.10)" },
  en_progreso: { label: "En progreso", color: "#1E40AF", bg: "rgba(30,64,175,0.10)" },
  esperando_cliente: { label: "Esperando cliente", color: "#92400E", bg: "rgba(146,64,14,0.10)" },
  resuelto: { label: "Resuelto", color: "#065F46", bg: "rgba(6,95,70,0.10)" },
  cerrado: { label: "Cerrado", color: "#64748B", bg: "rgba(100,116,139,0.12)" }
};

const CATEGORIAS = [
  "Soporte Técnico",
  "Cambio / Mejora",
  "Incidencia Crítica",
  "Accesos / Correo",
  "Facturación / Cobros",
  "Consulta General"
];

const compressScreenshot = (file) => new Promise((resolve, reject) => {
  if (!file.type.startsWith("image/")) return reject(new Error("Adjunta una imagen JPG o PNG."));
  const reader = new FileReader();
  reader.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      const MAX = 1000;
      let w = img.width, h = img.height;
      if (w > MAX || h > MAX) {
        if (w > h) { h = Math.round((h * MAX) / w); w = MAX; }
        else { w = Math.round((w * MAX) / h); h = MAX; }
      }
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(c.toDataURL("image/jpeg", 0.76));
    };
    img.onerror = () => resolve(ev.target.result);
    img.src = ev.target.result;
  };
  reader.onerror = () => reject(new Error("No se pudo leer la imagen."));
  reader.readAsDataURL(file);
});

const getSlaStatus = (tk) => {
  if (!tk || tk.estado === "resuelto" || tk.estado === "cerrado") {
    return { expired: false, label: "Completado", color: "#065F46" };
  }
  const slaH = Number(tk.sla_horas) || PRIORIDADES[tk.prioridad]?.sla || 24;
  const createdMs = new Date(tk.creado || Date.now()).getTime();
  const elapsedH = Math.max(0, (Date.now() - createdMs) / 3600000);
  const remH = slaH - elapsedH;
  if (remH < 0) {
    return { expired: true, label: `SLA vencido (${Math.abs(Math.round(remH))}h)`, color: "#991B1B" };
  }
  if (remH <= 3) {
    return { expired: false, warning: true, label: `Vence en ${Math.max(1, Math.round(remH))}h`, color: "#92400E" };
  }
  return { expired: false, label: `SLA: ${Math.round(remH)}h restantes`, color: "#475569" };
};

export const TicketsSoporte = ({ db, guardarEnSupa, eliminarDeSupa }) => {
  const [filtroEstado, setFiltroEstado] = useState("activos");
  const [filtroPrio, setFiltroPrio] = useState("todas");
  const [busqueda, setBusqueda] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [showNewModal, setShowNewModal] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [isInternal, setIsInternal] = useState(false);
  const [replyImg, setReplyImg] = useState(null);
  const [zoomImg, setZoomImg] = useState(null);
  const [waModal, setWaModal] = useState(null);
  const [sendingWa, setSendingWa] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const fileInputRef = useRef(null);
  const detailRef = useRef(null);

  const tickets = useMemo(
    () => (db.tickets_soporte || []).slice().sort((a, b) => new Date(b.actualizado || b.creado || 0) - new Date(a.actualizado || a.creado || 0)),
    [db.tickets_soporte]
  );

  const waAccs = useMemo(
    () => getAccessibleWhatsAppAccounts(db.whatsapp_accounts, db.usuario),
    [db.whatsapp_accounts, db.usuario]
  );

  const orgActual = (db.organizacion || []).find(o => o.id === db.usuario?.org_id) || (db.organizacion || [])[0];
  const orgName = orgActual?.nombre || db.empresaConfigs?.nombre || "Ensing";

  const [form, setForm] = useState({
    contacto_id: "",
    cliente_nombre: "",
    cliente_email: "",
    cliente_telefono: "",
    asunto: "",
    categoria: CATEGORIAS[0],
    prioridad: "media",
    responsable: db.usuario?.name || "",
    descripcion: ""
  });

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return tickets.filter(t => {
      const st = t.estado || "abierto";
      if (filtroEstado === "activos" && (st === "resuelto" || st === "cerrado")) return false;
      if (filtroEstado !== "todos" && filtroEstado !== "activos" && st !== filtroEstado) return false;
      if (filtroPrio !== "todas" && (t.prioridad || "media") !== filtroPrio) return false;
      if (!q) return true;
      return [t.numero, t.asunto, t.cliente_nombre, t.categoria, t.responsable].some(v => String(v || "").toLowerCase().includes(q));
    });
  }, [tickets, filtroEstado, filtroPrio, busqueda]);

  const selectedTk = tickets.find(t => t.id === selectedId) || null;

  const kpis = useMemo(() => {
    const abiertos = tickets.filter(t => (t.estado || "abierto") === "abierto").length;
    const progreso = tickets.filter(t => t.estado === "en_progreso" || t.estado === "esperando_cliente").length;
    const urgentes = tickets.filter(t => t.estado !== "resuelto" && t.estado !== "cerrado" && (t.prioridad === "urgente" || getSlaStatus(t).expired)).length;
    const resueltos = tickets.filter(t => t.estado === "resuelto" || t.estado === "cerrado").length;
    return { abiertos, progreso, urgentes, resueltos };
  }, [tickets]);

  const crearTicket = async () => {
    if (savingRef.current) return;
    if (!form.asunto.trim() || !form.cliente_nombre.trim()) {
      return sileo.error("Indica el cliente y el asunto del ticket.");
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const maxSeq = tickets.reduce((mx, t) => Math.max(mx, parseInt(String(t.numero || "").replace(/\D/g, ""), 10) || 0), 0);
      const nextNum = `TK-${String(maxSeq + 1).padStart(4, "0")}`;
      const nowIso = new Date().toISOString();
      const rec = {
        id: "tkt" + uid(),
        numero: nextNum,
        contacto_id: form.contacto_id || null,
        cliente_nombre: form.cliente_nombre.trim(),
        cliente_email: form.cliente_email.trim(),
        cliente_telefono: form.cliente_telefono.trim(),
        asunto: form.asunto.trim(),
        categoria: form.categoria,
        prioridad: form.prioridad,
        sla_horas: PRIORIDADES[form.prioridad]?.sla || 24,
        estado: "abierto",
        responsable: form.responsable || db.usuario?.name || "",
        descripcion: form.descripcion.trim(),
        mensajes: form.descripcion.trim()
          ? [{ id: "m" + uid(), autor: form.cliente_nombre.trim(), es_cliente: true, interno: false, texto: form.descripcion.trim(), fecha: nowIso }]
          : [],
        creado: nowIso,
        actualizado: nowIso
      };
      const { error } = await guardarEnSupa("tickets_soporte", rec);
      if (!error) {
        sileo.success(`Ticket ${nextNum} registrado`);
        setShowNewModal(false);
        setSelectedId(rec.id);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const updateTicket = async (tk, patch) => {
    await guardarEnSupa("tickets_soporte", {
      ...tk,
      ...patch,
      actualizado: new Date().toISOString()
    });
  };

  const enviarRespuesta = async () => {
    if (savingRef.current || !selectedTk || (!replyText.trim() && !replyImg)) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const msg = {
        id: "tm" + uid(),
        autor: db.usuario?.name || "Soporte",
        es_cliente: false,
        interno: Boolean(isInternal),
        texto: replyText.trim(),
        adjunto_data: replyImg || null,
        fecha: new Date().toISOString()
      };
      const nextEstado = !isInternal && selectedTk.estado === "abierto" ? "en_progreso" : selectedTk.estado;
      await updateTicket(selectedTk, {
        estado: nextEstado,
        mensajes: [...(selectedTk.mensajes || []), msg]
      });
      setReplyText("");
      setReplyImg(null);
      setIsInternal(false);
      sileo.success(isInternal ? "Nota interna registrada" : "Respuesta publicada en el ticket");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const abrirWaTicket = (tk) => {
    const activeWa = waAccs.find(a => a.estado === "conectado" || a.ready) || waAccs[0];
    const stLabel = ESTADOS_TK[tk.estado || "abierto"]?.label || "En atención";
    const lastTeamMsg = (tk.mensajes || []).slice().reverse().find(m => !m.es_cliente && !m.interno);
    setWaModal({
      title: `Notificar Ticket ${tk.numero} · ${tk.cliente_nombre}`,
      phone: tk.cliente_telefono || "",
      accountId: activeWa?.id || "",
      texto: `Estimado/a ${tk.cliente_nombre}, le informamos una actualización de su ticket *${tk.numero}* (${tk.asunto}).\n\nEstado actual: *${stLabel}*${lastTeamMsg?.texto ? `\n\nDetalle: ${lastTeamMsg.texto}` : ""}\n\nAtentamente, equipo de soporte de ${orgName}.`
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
            org_id: db.usuario?.org_id
          })
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) {
          sileo.success("Actualización enviada por WhatsApp");
          setWaModal(null);
          return;
        }
      } catch (_) {}
      finally { setSendingWa(false); }
    }
    const digits = cleanPhone.replace(/\D/g, "");
    window.open(digits ? `https://wa.me/${digits}?text=${encodeURIComponent(cleanText)}` : `https://wa.me/?text=${encodeURIComponent(cleanText)}`, "_blank", "noopener,noreferrer");
    setWaModal(null);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <EncabezadoSeccion
        title="Mesa de Ayuda & Tickets de Soporte"
        sub="Centraliza requerimientos post-venta con control SLA y sincronización directa con el Portal del Cliente"
        actions={
          <Btn
            size="sm"
            onClick={() => {
              setForm({
                contacto_id: "",
                cliente_nombre: "",
                cliente_email: "",
                cliente_telefono: "",
                asunto: "",
                categoria: CATEGORIAS[0],
                prioridad: "media",
                responsable: db.usuario?.name || "",
                descripcion: ""
              });
              setShowNewModal(true);
            }}
          >
            <Ico k="plus" size={13} /> Nuevo Ticket
          </Btn>
        }
      />

      {/* KPIs */}
      <div className="crm-grid-4-mobile-2" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
        {[
          { label: "Abiertos", val: kpis.abiertos, color: kpis.abiertos > 0 ? T.red : T.white },
          { label: "En Atención", val: kpis.progreso, color: T.white },
          { label: "Urgentes / SLA Vencido", val: kpis.urgentes, color: kpis.urgentes > 0 ? T.amber : T.whiteDim },
          { label: "Resueltos", val: kpis.resueltos, color: T.green }
        ].map((k, i) => (
          <Tarjeta key={i} style={{ padding: "14px 16px", background: T.bg1 }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".04em" }}>{k.label}</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: k.color, marginTop: 4, fontVariantNumeric: "tabular-nums" }}>{k.val}</div>
          </Tarjeta>
        ))}
      </div>

      {/* FILTROS */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {[
            { id: "activos", label: "Activos" },
            { id: "abierto", label: "Abiertos" },
            { id: "en_progreso", label: "En progreso" },
            { id: "esperando_cliente", label: "Esperando cliente" },
            { id: "resuelto", label: "Resueltos" },
            { id: "todos", label: `Todos (${tickets.length})` }
          ].map(f => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFiltroEstado(f.id)}
              style={{
                padding: "6px 11px", borderRadius: 5, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
                background: filtroEstado === f.id ? T.teal : T.bg1,
                color: filtroEstado === f.id ? T.btnText : T.whiteOff,
                border: `1px solid ${filtroEstado === f.id ? T.teal : T.border}`
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ width: 145 }}>
            <Sel value={filtroPrio} onChange={e => setFiltroPrio(e.target.value)}>
              <option value="todas">Todas prioridades</option>
              {Object.entries(PRIORIDADES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </Sel>
          </div>
          <div style={{ width: 220 }}>
            <Inp value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar TK, cliente o asunto..." />
          </div>
        </div>
      </div>

      {/* LISTA + HILO DE CONVERSACIÓN */}
      {filtrados.length === 0 ? (
        <Tarjeta style={{ padding: 38, textAlign: "center" }}>
          <Vacio text="No hay tickets en esta vista. Los tickets que abran tus clientes desde su Portal aparecerán aquí automáticamente." />
          <div style={{ marginTop: 14 }}>
            <Btn size="sm" onClick={() => setShowNewModal(true)}><Ico k="plus" size={13} /> Crear Ticket Manual</Btn>
          </div>
        </Tarjeta>
      ) : (
        <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: selectedTk ? "360px 1fr" : "1fr", gap: 14, alignItems: "start" }}>
          {/* LISTA */}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {filtrados.map(tk => {
              const pr = PRIORIDADES[tk.prioridad || "media"] || PRIORIDADES.media;
              const st = ESTADOS_TK[tk.estado || "abierto"] || ESTADOS_TK.abierto;
              const sla = getSlaStatus(tk);
              const isSel = selectedTk?.id === tk.id;
              return (
                <Tarjeta
                  key={tk.id}
                  onClick={() => {
                    setSelectedId(tk.id);
                    if (typeof window !== "undefined" && window.innerWidth <= 900) {
                      setTimeout(() => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
                    }
                  }}
                  style={{
                    padding: 14, cursor: "pointer", background: T.bg1,
                    border: `1.5px solid ${isSel ? T.teal : T.border}`,
                    display: "flex", flexDirection: "column", gap: 7
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                    <span style={{ fontSize: 11.5, fontWeight: 800, color: T.whiteDim, fontFamily: "monospace" }}>{tk.numero}</span>
                    <div style={{ display: "flex", gap: 5 }}>
                      <span style={{ fontSize: 9.5, fontWeight: 700, padding: "2px 7px", borderRadius: 4, background: pr.bg, color: pr.color, textTransform: "uppercase" }}>
                        {pr.label}
                      </span>
                      <span style={{ fontSize: 9.5, fontWeight: 700, padding: "2px 7px", borderRadius: 4, background: st.bg, color: st.color, textTransform: "uppercase" }}>
                        {st.label}
                      </span>
                    </div>
                  </div>

                  <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white }}>{tk.asunto}</div>
                  <div style={{ fontSize: 11.5, color: T.whiteDim }}>
                    {tk.cliente_nombre} · {tk.categoria || "Soporte"}
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: T.whiteDim, paddingTop: 4, borderTop: `1px solid ${T.border}` }}>
                    <span style={{ color: sla.color, fontWeight: sla.expired ? 700 : 600 }}>{sla.label}</span>
                    <span>{fdate(tk.actualizado || tk.creado)}</span>
                  </div>
                </Tarjeta>
              );
            })}
          </div>

          {/* DETALLE E HILO */}
          {selectedTk && (() => {
            const sla = getSlaStatus(selectedTk);
            return (
              <div ref={detailRef}>
              <Tarjeta style={{ padding: 18, background: T.bg1, display: "flex", flexDirection: "column", gap: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap", paddingBottom: 12, borderBottom: `1px solid ${T.border}` }}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontSize: 12, fontWeight: 800, color: T.whiteDim, fontFamily: "monospace" }}>{selectedTk.numero}</span>
                      <span style={{ fontSize: 11, fontWeight: 700, color: sla.color }}>{sla.label}</span>
                    </div>
                    <div style={{ fontSize: 16, fontWeight: 800, color: T.white, marginTop: 2 }}>{selectedTk.asunto}</div>
                    <div style={{ fontSize: 12, color: T.whiteDim, marginTop: 2 }}>
                      Cliente: <strong style={{ color: T.whiteOff }}>{selectedTk.cliente_nombre}</strong>
                      {selectedTk.cliente_telefono ? ` · ${selectedTk.cliente_telefono}` : ""}
                      {selectedTk.categoria ? ` · ${selectedTk.categoria}` : ""}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                    <Btn size="sm" onClick={() => abrirWaTicket(selectedTk)}>
                      <Ico k="phone" size={12} /> Notificar WA
                    </Btn>
                    {eliminarDeSupa && (
                      <Btn
                        size="sm"
                        variant="fantasma"
                        onClick={async () => {
                          if (!confirm(`¿Eliminar el ticket ${selectedTk.numero}?`)) return;
                          await eliminarDeSupa("tickets_soporte", selectedTk.id);
                          setSelectedId(null);
                        }}
                        style={{ color: T.red }}
                      >
                        <Ico k="trash" size={12} />
                      </Btn>
                    )}
                    <Btn size="sm" variant="fantasma" onClick={() => setSelectedId(null)}>
                      <Ico k="x" size={14} />
                    </Btn>
                  </div>
                </div>

                {/* CONTROLES DE GESTIÓN */}
                <div className="crm-grid-3-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
                  <Campo label="Estado">
                    <Sel value={selectedTk.estado || "abierto"} onChange={e => updateTicket(selectedTk, { estado: e.target.value })}>
                      {Object.entries(ESTADOS_TK).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                    </Sel>
                  </Campo>
                  <Campo label="Prioridad">
                    <Sel value={selectedTk.prioridad || "media"} onChange={e => updateTicket(selectedTk, { prioridad: e.target.value, sla_horas: PRIORIDADES[e.target.value]?.sla || 24 })}>
                      {Object.entries(PRIORIDADES).map(([k, v]) => <option key={k} value={k}>{v.label} (SLA {v.sla}h)</option>)}
                    </Sel>
                  </Campo>
                  <Campo label="Responsable">
                    <Sel value={selectedTk.responsable || ""} onChange={e => updateTicket(selectedTk, { responsable: e.target.value })}>
                      <option value="">Sin asignar</option>
                      {(db.usuariosApp || []).map(u => <option key={u.id} value={u.name}>{u.name}</option>)}
                    </Sel>
                  </Campo>
                </div>

                {/* HILO DE MENSAJES */}
                <div style={{ display: "flex", flexDirection: "column", gap: 10, maxHeight: 340, overflowY: "auto", padding: 12, borderRadius: 6, background: T.bg0, border: `1px solid ${T.border}` }}>
                  {(selectedTk.mensajes || []).length === 0 ? (
                    <div style={{ textAlign: "center", padding: 20, fontSize: 12.5, color: T.whiteDim }}>Sin mensajes registrados en el hilo.</div>
                  ) : (
                    (selectedTk.mensajes || []).map(m => (
                      <div
                        key={m.id}
                        style={{
                          padding: "10px 12px",
                          borderRadius: 6,
                          background: m.interno ? T.bg2 : T.bg1,
                          border: `1px solid ${m.interno ? T.amber : T.border}`,
                          borderLeft: `3px solid ${m.interno ? T.amber : m.es_cliente ? T.whiteDim : T.teal}`
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 11, marginBottom: 4 }}>
                          <span style={{ fontWeight: 700, color: T.white }}>
                            {m.autor}
                            {m.es_cliente && <span style={{ marginLeft: 6, fontSize: 9.5, padding: "1px 6px", borderRadius: 3, background: T.bg2, color: T.whiteDim }}>CLIENTE</span>}
                            {m.interno && <span style={{ marginLeft: 6, fontSize: 9.5, padding: "1px 6px", borderRadius: 3, background: T.amberS, color: T.amber }}>NOTA INTERNA</span>}
                          </span>
                          <span style={{ color: T.whiteDim }}>{fdate(m.fecha)}</span>
                        </div>
                        {m.texto && <div style={{ fontSize: 12.5, color: T.whiteOff, whiteSpace: "pre-wrap", lineHeight: 1.5 }}>{m.texto}</div>}
                        {m.adjunto_data && (
                          <img
                            src={m.adjunto_data}
                            alt="Captura adjunta"
                            onClick={() => setZoomImg(m.adjunto_data)}
                            style={{ marginTop: 8, maxHeight: 150, borderRadius: 5, border: `1px solid ${T.border}`, cursor: "zoom-in", display: "block" }}
                          />
                        )}
                      </div>
                    ))
                  )}
                </div>

                {/* COMPOSITOR DE RESPUESTA */}
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <Inp
                    rows={3}
                    value={replyText}
                    onChange={e => setReplyText(e.target.value)}
                    placeholder={isInternal ? "Escribe una nota interna (invisible para el cliente)..." : "Escribe tu respuesta (visible en el Portal del Cliente)..."}
                  />
                  {replyImg && (
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <img src={replyImg} alt="Adjunto" style={{ height: 48, borderRadius: 4, border: `1px solid ${T.border}` }} />
                      <Btn size="sm" variant="fantasma" onClick={() => setReplyImg(null)} style={{ color: T.red }}>Quitar imagen</Btn>
                    </div>
                  )}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                      <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: T.whiteOff, cursor: "pointer" }}>
                        <input type="checkbox" checked={isInternal} onChange={e => setIsInternal(e.target.checked)} />
                        <span>Nota interna (solo equipo)</span>
                      </label>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          try { setReplyImg(await compressScreenshot(f)); } catch (err) { sileo.error(err.message); }
                          e.target.value = "";
                        }}
                      />
                      <Btn size="sm" variant="secundario" onClick={() => fileInputRef.current?.click()}>
                        <Ico k="image" size={12} /> Adjuntar captura
                      </Btn>
                    </div>
                    <Btn size="sm" onClick={enviarRespuesta} disabled={saving || (!replyText.trim() && !replyImg)}>
                      <Ico k="send" size={12} /> {saving ? "Enviando..." : (isInternal ? "Guardar Nota Interna" : "Enviar Respuesta")}
                    </Btn>
                  </div>
                </div>
              </Tarjeta>
              </div>
            );
          })()}
        </div>
      )}

      {/* MODAL NUEVO TICKET */}
      <Modal open={showNewModal} onClose={() => setShowNewModal(false)} title="Registrar Nuevo Ticket de Soporte" width={580}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {(db.contactos || []).length > 0 && (
            <Campo label="Seleccionar Cliente (opcional)">
              <Sel
                value={form.contacto_id}
                onChange={e => {
                  const ct = (db.contactos || []).find(c => c.id === e.target.value);
                  setForm(p => ({
                    ...p,
                    contacto_id: e.target.value,
                    cliente_nombre: ct?.nombre || p.cliente_nombre,
                    cliente_email: ct?.email || p.cliente_email,
                    cliente_telefono: ct?.telefono || p.cliente_telefono
                  }));
                }}
              >
                <option value="">— Elegir contacto —</option>
                {(db.contactos || []).map(c => <option key={c.id} value={c.id}>{c.nombre} {c.empresa ? `(${c.empresa})` : ""}</option>)}
              </Sel>
            </Campo>
          )}
          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Nombre del cliente *">
              <Inp value={form.cliente_nombre} onChange={e => setForm(p => ({ ...p, cliente_nombre: e.target.value }))} placeholder="Nombre completo" />
            </Campo>
            <Campo label="WhatsApp / Teléfono">
              <Inp value={form.cliente_telefono} onChange={e => setForm(p => ({ ...p, cliente_telefono: e.target.value }))} placeholder="+593 99..." />
            </Campo>
          </div>
          <Campo label="Asunto del ticket *">
            <Inp value={form.asunto} onChange={e => setForm(p => ({ ...p, asunto: e.target.value }))} placeholder="Ej. Error al emitir factura electrónica" />
          </Campo>
          <div className="crm-grid-3-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
            <Campo label="Categoría">
              <Sel value={form.categoria} onChange={e => setForm(p => ({ ...p, categoria: e.target.value }))}>
                {CATEGORIAS.map(c => <option key={c} value={c}>{c}</option>)}
              </Sel>
            </Campo>
            <Campo label="Prioridad">
              <Sel value={form.prioridad} onChange={e => setForm(p => ({ ...p, prioridad: e.target.value }))}>
                {Object.entries(PRIORIDADES).map(([k, v]) => <option key={k} value={k}>{v.label} (SLA {v.sla}h)</option>)}
              </Sel>
            </Campo>
            <Campo label="Responsable">
              <Sel value={form.responsable} onChange={e => setForm(p => ({ ...p, responsable: e.target.value }))}>
                {(db.usuariosApp || []).map(u => <option key={u.id} value={u.name}>{u.name}</option>)}
              </Sel>
            </Campo>
          </div>
          <Campo label="Descripción detallada">
            <Inp rows={4} value={form.descripcion} onChange={e => setForm(p => ({ ...p, descripcion: e.target.value }))} placeholder="Describe el incidente o requerimiento..." />
          </Campo>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" onClick={() => setShowNewModal(false)} disabled={saving}>Cancelar</Btn>
            <Btn onClick={crearTicket} disabled={saving}>{saving ? "Creando..." : "Crear Ticket"}</Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL WHATSAPP */}
      <Modal open={!!waModal} onClose={() => { if (!sendingWa) setWaModal(null); }} title={waModal?.title || "Notificar por WhatsApp"} width={540}>
        {waModal && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: waAccs.length > 0 ? "1fr 1fr" : "1fr", gap: 10 }}>
              {waAccs.length > 0 && (
                <Campo label="Línea WhatsApp">
                  <Sel value={waModal.accountId} onChange={e => setWaModal(p => ({ ...p, accountId: e.target.value }))}>
                    {waAccs.map(a => <option key={a.id} value={a.id}>{a.nombre || a.id}</option>)}
                  </Sel>
                </Campo>
              )}
              <Campo label="Teléfono destino">
                <Inp value={waModal.phone} onChange={e => setWaModal(p => ({ ...p, phone: e.target.value }))} />
              </Campo>
            </div>
            <Campo label="Mensaje">
              <Inp rows={7} value={waModal.texto} onChange={e => setWaModal(p => ({ ...p, texto: e.target.value }))} style={{ minHeight: 150 }} />
            </Campo>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
              <Btn variant="secundario" onClick={() => setWaModal(null)}>Cancelar</Btn>
              <Btn onClick={confirmarWa} disabled={sendingWa}>
                <Ico k="send" size={13} /> {sendingWa ? "Enviando..." : "Confirmar y Enviar"}
              </Btn>
            </div>
          </div>
        )}
      </Modal>

      {zoomImg && (
        <div onClick={() => setZoomImg(null)} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.88)", zIndex: 99999, display: "flex", alignItems: "center", justifyContent: "center", padding: 20, cursor: "zoom-out" }}>
          <img src={zoomImg} alt="Captura ampliada" style={{ maxWidth: "92vw", maxHeight: "90vh", objectFit: "contain", borderRadius: 6 }} />
        </div>
      )}
    </div>
  );
};

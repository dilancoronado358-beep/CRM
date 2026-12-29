import { useState, useMemo } from "react";
import { T } from "../theme";
import { uid, fdtm } from "../utils";
import { Btn, Inp, Sel, Campo, Modal, Tarjeta, EncabezadoSeccion, Ico, Vacio } from "../components/ui";
import { sileo } from "../utils/sileo";
import { getAccessibleWhatsAppAccounts } from "../utils/whatsappAccess";
import { dispatchScheduledMessage } from "../utils/scheduledSender";

function toLocalDateTimeValue(dateObj) {
  const d = dateObj || new Date(Date.now() + 3600000);
  const pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const MensajesProgramados = ({ db, guardarEnSupa, eliminarDeSupa }) => {
  const [tab, setTab] = useState("pendiente"); // pendiente | enviado | fallido
  const [showNew, setShowNew] = useState(false);
  const [sendingId, setSendingId] = useState(null);

  const waAccounts = useMemo(
    () => getAccessibleWhatsAppAccounts(db.whatsapp_accounts, db.usuario),
    [db.whatsapp_accounts, db.usuario]
  );
  const emailAccounts = db.email_accounts || [];

  const makeDefault = () => ({
    canal: "whatsapp",
    account_id: waAccounts[0]?.id || "",
    contacto_id: "",
    deal_id: "",
    destino_nombre: "",
    destino: "",
    asunto: "",
    mensaje: "",
    programado_para: toLocalDateTimeValue(new Date(Date.now() + 3600000))
  });

  const [f, setF] = useState(makeDefault);

  const items = useMemo(() => {
    const isAdmin = String(db.usuario?.role || "").toLowerCase() === "admin";
    return (db.scheduled_messages || [])
      .filter(m => m && (isAdmin || !m.usuario_id || m.usuario_id === db.usuario?.id))
      .sort((a, b) => new Date(a.programado_para || 0) - new Date(b.programado_para || 0));
  }, [db.scheduled_messages, db.usuario?.id, db.usuario?.role]);

  const filtered = items.filter(m => {
    const st = m.estado || "pendiente";
    if (tab === "fallido") return st === "fallido" || st === "cancelado";
    return st === tab;
  });
  const counts = {
    pendiente: items.filter(m => (m.estado || "pendiente") === "pendiente").length,
    enviado: items.filter(m => m.estado === "enviado").length,
    fallido: items.filter(m => m.estado === "fallido" || m.estado === "cancelado").length
  };

  const applyPresetTime = (type) => {
    const d = new Date();
    if (type === "1h") d.setHours(d.getHours() + 1);
    else if (type === "tomorrow9") { d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); }
    else if (type === "3days10") { d.setDate(d.getDate() + 3); d.setHours(10, 0, 0, 0); }
    setF(p => ({ ...p, programado_para: toLocalDateTimeValue(d) }));
  };

  const handleSelectContact = (contactId) => {
    const c = (db.contactos || []).find(x => x.id === contactId);
    if (!c) {
      setF(p => ({ ...p, contacto_id: "" }));
      return;
    }
    setF(p => ({
      ...p,
      contacto_id: c.id,
      destino_nombre: c.nombre || "",
      destino: p.canal === "whatsapp" ? (c.telefono || "") : (c.email || "")
    }));
  };

  const handleSwitchChannel = (canal) => {
    const c = (db.contactos || []).find(x => x.id === f.contacto_id);
    setF(p => ({
      ...p,
      canal,
      account_id: canal === "whatsapp" ? (waAccounts[0]?.id || "") : (emailAccounts.find(a => a.active)?.id || emailAccounts[0]?.id || ""),
      destino: c ? (canal === "whatsapp" ? (c.telefono || "") : (c.email || "")) : p.destino
    }));
  };

  const guardarProgramado = async () => {
    if (!f.destino.trim()) return sileo.error(f.canal === "whatsapp" ? "Ingresa o selecciona un número de WhatsApp." : "Ingresa o selecciona un correo electrónico.");
    if (!f.mensaje.trim()) return sileo.error("Escribe el mensaje a programar.");
    if (!f.programado_para) return sileo.error("Selecciona la fecha y hora de envío.");
    if (f.canal === "email" && !f.asunto.trim()) return sileo.error("Escribe el asunto del correo.");

    const record = {
      id: "sch_" + uid(),
      canal: f.canal,
      account_id: f.account_id || "",
      contacto_id: f.contacto_id || null,
      deal_id: f.deal_id || null,
      destino_nombre: f.destino_nombre.trim() || f.destino.trim(),
      destino: f.destino.trim(),
      asunto: f.canal === "email" ? f.asunto.trim() : "",
      mensaje: f.mensaje.trim(),
      programado_para: new Date(f.programado_para).toISOString(),
      estado: "pendiente",
      error_msg: "",
      usuario_id: db.usuario?.id || "",
      usuario_nombre: db.usuario?.name || "",
      creado: new Date().toISOString()
    };

    const { error } = await guardarEnSupa("scheduled_messages", record);
    if (!error) {
      sileo.success(`Mensaje programado para ${fdtm(record.programado_para)}`);
      setShowNew(false);
      setF(makeDefault());
      setTab("pendiente");
    }
  };

  const handleEnviarAhora = async (item) => {
    setSendingId(item.id);
    try {
      const res = await dispatchScheduledMessage(item, db, guardarEnSupa);
      if (res.ok) sileo.success(`Mensaje enviado por ${item.canal === "whatsapp" ? "WhatsApp" : "Correo"}`);
      else sileo.error("Error al enviar: " + res.error);
    } finally {
      setSendingId(null);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <EncabezadoSeccion
        title="Mensajes Programados"
        sub="Deja listos tus seguimientos por WhatsApp o Correo y se enviarán automáticamente a la hora exacta"
        actions={
          <Btn onClick={() => { setF(makeDefault()); setShowNew(true); }}>
            <Ico k="plus" size={14} /> Programar Mensaje
          </Btn>
        }
      />

      {/* TABS */}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {[
          { id: "pendiente", label: `Pendientes (${counts.pendiente})` },
          { id: "enviado", label: `Enviados (${counts.enviado})` },
          { id: "fallido", label: `Fallidos / Cancelados (${counts.fallido})` }
        ].map(t => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            style={{
              padding: "7px 14px", borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: "pointer",
              border: `1px solid ${tab === t.id ? T.teal : T.border}`,
              background: tab === t.id ? T.teal : T.bg1,
              color: tab === t.id ? T.btnText : T.whiteDim,
              fontFamily: "inherit"
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* LISTADO */}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {filtered.map(m => {
          const isWa = m.canal === "whatsapp";
          return (
            <Tarjeta key={m.id} style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                  <div style={{
                    width: 34, height: 34, borderRadius: 8,
                    background: isWa ? "#DCFCE7" : T.bg0,
                    color: isWa ? "#16A34A" : T.white,
                    border: `1px solid ${isWa ? "#86EFAC" : T.border}`,
                    display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0
                  }}>
                    <Ico k={isWa ? "phone" : "mail"} size={15} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span>{m.destino_nombre || m.destino}</span>
                      <span style={{ fontSize: 11, fontWeight: 500, color: T.whiteDim }}>({m.destino})</span>
                      {m.cancel_on_stage_change && m.estado === "pendiente" && (
                        <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 99, background: T.bg2, border: `1px solid ${T.borderHi}`, color: T.whiteOff }}>
                          ⚡ Auto-cancela si avanza
                        </span>
                      )}
                      {m.estado === "cancelado" && (
                        <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 99, background: T.bg2, color: T.whiteDim }}>
                          Cancelado
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 2, display: "flex", alignItems: "center", gap: 6 }}>
                      <Ico k="clock" size={11} />
                      <span>
                        {m.estado === "enviado"
                          ? `Enviado el ${fdtm(m.enviado_en || m.programado_para)}`
                          : `Programado para ${fdtm(m.programado_para)}`}
                      </span>
                    </div>
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                  {(m.estado === "pendiente" || m.estado === "fallido") && (
                    <Btn size="sm" variant="secundario" disabled={sendingId === m.id} onClick={() => handleEnviarAhora(m)}>
                      <Ico k="send" size={12} /> {sendingId === m.id ? "Enviando..." : (m.estado === "fallido" ? "Reintentar" : "Enviar ahora")}
                    </Btn>
                  )}
                  <Btn size="sm" variant="fantasma" onClick={() => eliminarDeSupa("scheduled_messages", m.id)} style={{ color: T.red }}>
                    <Ico k="trash" size={13} />
                  </Btn>
                </div>
              </div>

              {m.asunto && (
                <div style={{ fontSize: 12.5, fontWeight: 700, color: T.white }}>Asunto: {m.asunto}</div>
              )}

              <div style={{ padding: "10px 12px", background: T.bg0, borderRadius: 7, border: `1px solid ${T.border}`, fontSize: 12.5, color: T.whiteOff, whiteSpace: "pre-wrap", lineHeight: 1.5 }}>
                {m.mensaje}
              </div>

              {m.error_msg && (
                <div style={{ fontSize: 11.5, color: m.estado === "cancelado" ? T.whiteDim : T.red, fontWeight: 600 }}>
                  {m.estado === "cancelado" ? m.error_msg : `Error: ${m.error_msg}`}
                </div>
              )}
            </Tarjeta>
          );
        })}

        {filtered.length === 0 && (
          <Vacio
            text={
              tab === "pendiente"
                ? "No tienes mensajes programados pendientes. Crea uno para automatizar tus seguimientos."
                : tab === "enviado"
                  ? "Aún no se han enviado mensajes programados."
                  : "Sin envíos fallidos."
            }
          />
        )}
      </div>

      {/* MODAL NUEVO MENSAJE PROGRAMADO */}
      <Modal open={showNew} onClose={() => setShowNew(false)} title="Programar Envío de Mensaje" width={540}>
        <div style={{ display: "flex", flexDirection: "column", gap: 13 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, background: T.bg0, padding: 4, borderRadius: 8, border: `1px solid ${T.border}` }}>
            {[
              { id: "whatsapp", label: "WhatsApp", icon: "phone" },
              { id: "email", label: "Correo Electrónico", icon: "mail" }
            ].map(ch => (
              <button
                key={ch.id}
                type="button"
                onClick={() => handleSwitchChannel(ch.id)}
                style={{
                  padding: "8px 10px", borderRadius: 6, border: "none", cursor: "pointer",
                  background: f.canal === ch.id ? T.teal : "transparent",
                  color: f.canal === ch.id ? T.btnText : T.whiteDim,
                  fontWeight: 700, fontSize: 12.5, display: "flex", alignItems: "center", justifyContent: "center", gap: 7, fontFamily: "inherit"
                }}
              >
                <Ico k={ch.icon} size={13} /> {ch.label}
              </button>
            ))}
          </div>

          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label={f.canal === "whatsapp" ? "Cuenta WhatsApp emisora" : "Cuenta Correo emisora"}>
              <Sel value={f.account_id} onChange={e => setF(p => ({ ...p, account_id: e.target.value }))}>
                {f.canal === "whatsapp"
                  ? (waAccounts.length > 0 ? waAccounts.map(a => <option key={a.id} value={a.id}>{a.nombre || a.telefono || a.id}</option>) : <option value="">Sin cuenta conectada</option>)
                  : (emailAccounts.length > 0 ? emailAccounts.map(a => <option key={a.id} value={a.id}>{a.email}</option>) : <option value="">Sin cuenta conectada</option>)}
              </Sel>
            </Campo>

            <Campo label="Elegir contacto (opcional)">
              <Sel value={f.contacto_id} onChange={e => handleSelectContact(e.target.value)}>
                <option value="">— Escribir manual —</option>
                {(db.contactos || []).map(c => (
                  <option key={c.id} value={c.id}>{c.nombre} ({f.canal === "whatsapp" ? (c.telefono || "sin tel.") : (c.email || "sin email")})</option>
                ))}
              </Sel>
            </Campo>
          </div>

          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label={f.canal === "whatsapp" ? "Número de WhatsApp *" : "Correo destino *"}>
              <Inp
                value={f.destino}
                onChange={e => setF(p => ({ ...p, destino: e.target.value }))}
                placeholder={f.canal === "whatsapp" ? "+593 99 123 4567" : "cliente@empresa.com"}
              />
            </Campo>
            <Campo label="Fecha y hora de envío *">
              <Inp
                type="datetime-local"
                value={f.programado_para}
                onChange={e => setF(p => ({ ...p, programado_para: e.target.value }))}
              />
            </Campo>
          </div>

          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <span style={{ fontSize: 11, color: T.whiteDim, alignSelf: "center" }}>Atajos:</span>
            {[
              { id: "1h", label: "En 1 hora" },
              { id: "tomorrow9", label: "Mañana 9:00 AM" },
              { id: "3days10", label: "En 3 días 10:00 AM" }
            ].map(pr => (
              <button
                key={pr.id}
                type="button"
                onClick={() => applyPresetTime(pr.id)}
                style={{ padding: "4px 10px", borderRadius: 99, border: `1px solid ${T.borderHi}`, background: T.bg0, color: T.white, fontSize: 11, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}
              >
                {pr.label}
              </button>
            ))}
          </div>

          {f.canal === "email" && (
            <Campo label="Asunto del correo *">
              <Inp value={f.asunto} onChange={e => setF(p => ({ ...p, asunto: e.target.value }))} placeholder="Seguimiento de tu propuesta" />
            </Campo>
          )}

          {f.canal === "whatsapp" && (db.whatsapp_plantillas || []).length > 0 && (
            <Campo label="Usar plantilla rápida (opcional)">
              <Sel value="" onChange={e => {
                const tpl = (db.whatsapp_plantillas || []).find(t => t.id === e.target.value);
                if (tpl) setF(p => ({ ...p, mensaje: tpl.mensaje || "" }));
              }}>
                <option value="">— Seleccionar plantilla de WhatsApp —</option>
                {(db.whatsapp_plantillas || []).map(t => <option key={t.id} value={t.id}>{t.titulo}</option>)}
              </Sel>
            </Campo>
          )}

          <Campo label="Mensaje *">
            <Inp rows={4} value={f.mensaje} onChange={e => setF(p => ({ ...p, mensaje: e.target.value }))} placeholder="Escribe el mensaje que se enviará automáticamente..." />
          </Campo>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" onClick={() => setShowNew(false)}>Cancelar</Btn>
            <Btn onClick={guardarProgramado}>Programar Envío</Btn>
          </div>
        </div>
      </Modal>
    </div>
  );
};

import { useState, useMemo, useRef, useEffect } from "react";
import { T } from "../theme";
import { uid, fdate, getApiUrl } from "../utils";
import { Btn, Inp, Sel, Campo, Modal, Tarjeta, Ico, Vacio } from "../components/ui";
import { sileo } from "../utils/sileo";
import { getAccessibleWhatsAppAccounts } from "../utils/whatsappAccess";
import { buildBookingLink } from "./AgendaCitas";

export const WA_CHAT_TAGS = [
  { id: "vip", label: "VIP", color: "#D97706", bg: "rgba(217,119,6,0.14)" },
  { id: "por_pagar", label: "Por pagar", color: "#DC2626", bg: "rgba(220,38,38,0.13)" },
  { id: "urgente", label: "Urgente", color: "#E11D48", bg: "rgba(225,29,72,0.13)" },
  { id: "seguimiento", label: "Seguimiento", color: "#2563EB", bg: "rgba(37,99,235,0.13)" },
  { id: "soporte", label: "Soporte", color: "#7C3AED", bg: "rgba(124,58,237,0.13)" },
  { id: "cerrado", label: "Cliente / Cerrado", color: "#16A34A", bg: "rgba(22,163,74,0.14)" }
];

const DIAS_BOT = [
  { id: 1, short: "Lun" },
  { id: 2, short: "Mar" },
  { id: 3, short: "Mié" },
  { id: 4, short: "Jue" },
  { id: 5, short: "Vie" },
  { id: 6, short: "Sáb" },
  { id: 0, short: "Dom" }
];

const DEFAULT_OPTIONS = [
  { id: "op1", clave: "1, precio, precios, cotizar, cotizacion", titulo: "Precios / Cotizar", respuesta: "Con gusto te preparamos una cotización a medida. ¿Qué servicio o producto te interesa y cuántas unidades necesitas?", notificar: true },
  { id: "op2", clave: "2, agendar, cita, reunion, demo", titulo: "Agendar una reunión", respuesta: "Puedes elegir el día, la hora y la plataforma (Meet, Teams o Zoom) directo en nuestra agenda:\n\n{link_agenda}", notificar: false },
  { id: "op3", clave: "3, soporte, ayuda, problema", titulo: "Soporte técnico", respuesta: "Recibimos tu solicitud de soporte. Cuéntanos brevemente qué necesitas y un especialista te atenderá en minutos.", notificar: true },
  { id: "op4", clave: "4, asesor, humano, ventas", titulo: "Hablar con un asesor", respuesta: "¡Perfecto! Ya avisamos a un asesor comercial para que continúe atendiéndote por aquí mismo.", notificar: true }
];

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ═════════════════════════════════════════════════════════════════════════════
// 1. BOT DE MENÚ INTERACTIVO + HORARIO DE ATENCIÓN (100% REGLAS, CERO IA)
// ═════════════════════════════════════════════════════════════════════════════
export function WhatsAppMenuBotPanel({ db, guardarEnSupa, misCuentas = [] }) {
  const orgId = db.usuario?.org_id || "00000000-0000-0000-0000-000000000001";
  const orgActual = (db.organizacion || []).find(o => o.id === orgId);
  const orgName = orgActual?.nombre || db.empresaConfigs?.nombre || "Ensing";
  const existingCfg = (db.wa_bot_config || [])[0] || null;
  const firstBk = (db.booking_links || []).find(b => b && b.activo !== false) || (db.booking_links || [])[0];
  const defaultAgendaLink = firstBk ? buildBookingLink(firstBk.slug) : "";

  const makeInitial = (src) => ({
    id: src?.id || `wabot_${orgId.slice(0, 12)}`,
    nombre: "Bot Menú WhatsApp",
    activo: Boolean(src?.activo),
    account_id: src?.account_id || "",
    cooldown_min: Number(src?.cooldown_min ?? 60),
    saludo_triggers: src?.saludo_triggers || "hola, buenas, info, informacion, menu, inicio, buenos dias, buenas tardes, buenas noches",
    mensaje_menu: src?.mensaje_menu || `¡Hola! 👋 Bienvenido a *${orgName}*. Responde con el número de tu opción:\n\n1️⃣ Cotizar / Precios\n2️⃣ Agendar una reunión\n3️⃣ Soporte técnico\n4️⃣ Hablar con un asesor`,
    opciones: Array.isArray(src?.opciones) && src.opciones.length > 0 ? src.opciones : DEFAULT_OPTIONS,
    horario_activo: Boolean(src?.horario_activo),
    dias_atencion: Array.isArray(src?.dias_atencion) && src.dias_atencion.length > 0 ? src.dias_atencion : [1, 2, 3, 4, 5],
    hora_inicio: src?.hora_inicio || "08:30",
    hora_fin: src?.hora_fin || "18:30",
    zona_horaria: src?.zona_horaria || Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Guayaquil",
    mensaje_fuera_horario: src?.mensaje_fuera_horario || `¡Hola! Gracias por escribir a *${orgName}*. En este momento estamos fuera de horario de atención (Lun a Vie, 08:30 a 18:30).\n\nPuedes agendar una reunión automática aquí y te atendemos a primera hora:\n{link_agenda}`,
    link_agenda: src?.link_agenda || defaultAgendaLink
  });

  const [cfg, setCfg] = useState(() => makeInitial(existingCfg));
  const [saving, setSaving] = useState(false);
  const [simInput, setSimInput] = useState("");
  const [simChat, setSimChat] = useState([]);

  useEffect(() => {
    if (existingCfg?.id) setCfg(makeInitial(existingCfg));
  }, [existingCfg?.id]);

  const toggleDia = (dId) => {
    setCfg(p => {
      const has = p.dias_atencion.includes(dId);
      const next = has ? p.dias_atencion.filter(x => x !== dId) : [...p.dias_atencion, dId];
      return { ...p, dias_atencion: next.length > 0 ? next : p.dias_atencion };
    });
  };

  const addOption = () => {
    const num = cfg.opciones.length + 1;
    setCfg(p => ({
      ...p,
      opciones: [...p.opciones, { id: "op" + uid(), clave: String(num), titulo: `Opción ${num}`, respuesta: "", notificar: false }]
    }));
  };

  const updateOption = (id, patch) => {
    setCfg(p => ({ ...p, opciones: p.opciones.map(o => o.id === id ? { ...o, ...patch } : o) }));
  };

  const removeOption = (id) => {
    setCfg(p => ({ ...p, opciones: p.opciones.filter(o => o.id !== id) }));
  };

  const guardarBot = async () => {
    setSaving(true);
    try {
      const payload = {
        ...cfg,
        org_id: orgId,
        link_agenda: cfg.link_agenda || defaultAgendaLink,
        actualizado: new Date().toISOString()
      };
      const { error } = await guardarEnSupa("wa_bot_config", payload);
      if (!error) {
        sileo.success(payload.activo ? "Bot Menú guardado y ACTIVADO 24/7" : "Configuración del Bot guardada (en pausa)");
      }
    } finally {
      setSaving(false);
    }
  };

  // Simulador local 100% fiel al motor del servidor
  const simularMensaje = (e) => {
    e?.preventDefault();
    const txt = simInput.trim();
    if (!txt) return;
    const norm = txt.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const link = cfg.link_agenda || defaultAgendaLink || "https://crm.ensing.lat/#/agendar/tu-agenda";
    const fill = (s) => String(s || "").replace(/{link_agenda}/g, link);

    let reply = null;
    for (const op of cfg.opciones || []) {
      const keys = String(op.clave || "").split(",").map(k => k.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")).filter(Boolean);
      const matched = keys.some(k => norm === k || (k.length >= 3 && norm.includes(k)));
      if (matched) {
        reply = fill(op.respuesta) + (op.notificar ? "\n\n_(🔔 También se envía alerta al asesor en el CRM)_" : "");
        break;
      }
    }

    if (!reply) {
      const greetKeys = String(cfg.saludo_triggers || "").split(",").map(k => k.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")).filter(Boolean);
      const isGreet = greetKeys.some(k => norm === k || norm.includes(k));
      if (isGreet) {
        reply = fill(cfg.mensaje_menu);
      } else {
        reply = "_(Sin coincidencia de palabra clave — el bot no interrumpe una conversación normal con un humano)_";
      }
    }

    setSimChat(prev => [...prev, { from: "client", text: txt }, { from: "bot", text: reply }]);
    setSimInput("");
  };

  return (
    <div style={{ flex: 1, overflowY: "auto", padding: "16px 18px 40px", background: T.bg0 }}>
      <div style={{ maxWidth: 1120, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 }}>

        {/* BARRA SUPERIOR DE ACTIVACIÓN */}
        <Tarjeta style={{ padding: 16, background: T.bg1, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 38, height: 38, borderRadius: 8, background: cfg.activo ? T.greenS : T.bg2, border: `1px solid ${cfg.activo ? T.green : T.border}`, color: cfg.activo ? T.green : T.whiteDim, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Ico k="zap" size={18} />
            </div>
            <div>
              <div style={{ fontSize: 15, fontWeight: 700, color: T.white, display: "flex", alignItems: "center", gap: 8 }}>
                <span>Bot de Menú Automático y Horario (Sin IA)</span>
                <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 99, background: cfg.activo ? T.greenS : T.bg2, color: cfg.activo ? T.green : T.whiteDim, border: `1px solid ${cfg.activo ? T.green : T.border}` }}>
                  {cfg.activo ? "ACTIVO 24/7" : "PAUSADO"}
                </span>
              </div>
              <div style={{ fontSize: 12, color: T.whiteDim }}>Responde al instante con menú numérico, palabras clave y mensaje fuera de horario sin costo de IA.</div>
            </div>
          </div>

          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "7px 12px", borderRadius: 7, background: T.bg0, border: `1px solid ${T.borderHi}`, cursor: "pointer", fontSize: 12.5, fontWeight: 700, color: T.white }}>
              <input type="checkbox" checked={cfg.activo} onChange={e => setCfg(p => ({ ...p, activo: e.target.checked }))} />
              Activar Bot
            </label>
            <Btn onClick={guardarBot} disabled={saving}>
              <Ico k="check" size={13} /> {saving ? "Guardando..." : "Guardar Configuración"}
            </Btn>
          </div>
        </Tarjeta>

        <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.35fr 1fr", gap: 16, alignItems: "start" }}>
          {/* IZQUIERDA: CONFIGURACIÓN */}
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <Tarjeta style={{ padding: 16, background: T.bg1, display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: T.white, textTransform: "uppercase", letterSpacing: ".05em" }}>1. Menú de Bienvenida</div>
              <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <Campo label="Aplicar a línea WhatsApp">
                  <Sel value={cfg.account_id} onChange={e => setCfg(p => ({ ...p, account_id: e.target.value }))}>
                    <option value="">Todas las líneas conectadas</option>
                    {misCuentas.map(a => <option key={a.id} value={a.id}>{a.nombre}</option>)}
                  </Sel>
                </Campo>
                <Campo label="No repetir bienvenida al mismo cliente por (min)">
                  <Inp type="number" min="5" value={cfg.cooldown_min} onChange={e => setCfg(p => ({ ...p, cooldown_min: Math.max(5, Number(e.target.value) || 60) }))} />
                </Campo>
              </div>
              <Campo label="Palabras que disparan el menú (separadas por coma)">
                <Inp value={cfg.saludo_triggers} onChange={e => setCfg(p => ({ ...p, saludo_triggers: e.target.value }))} />
              </Campo>
              <Campo label="Mensaje de Bienvenida / Menú Principal">
                <Inp rows={5} value={cfg.mensaje_menu} onChange={e => setCfg(p => ({ ...p, mensaje_menu: e.target.value }))} />
              </Campo>
              <Campo label="Enlace para la variable {link_agenda}">
                <Inp value={cfg.link_agenda} onChange={e => setCfg(p => ({ ...p, link_agenda: e.target.value }))} placeholder="https://crm.ensing.lat/#/agendar/..." />
              </Campo>
            </Tarjeta>

            {/* OPCIONES DEL MENÚ */}
            <Tarjeta style={{ padding: 16, background: T.bg1, display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: T.white, textTransform: "uppercase", letterSpacing: ".05em" }}>2. Opciones del Menú y Palabras Clave</div>
                <Btn size="sm" variant="secundario" onClick={addOption}><Ico k="plus" size={12} /> Agregar opción</Btn>
              </div>
              {cfg.opciones.map((op, idx) => (
                <div key={op.id} style={{ padding: 12, borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim }}>OPCIÓN #{idx + 1}</span>
                    <button type="button" onClick={() => removeOption(op.id)} style={{ background: "none", border: "none", color: T.red, cursor: "pointer", padding: 2 }}>
                      <Ico k="trash" size={12} />
                    </button>
                  </div>
                  <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    <Campo label="Si el cliente escribe (comas)">
                      <Inp value={op.clave} onChange={e => updateOption(op.id, { clave: e.target.value })} placeholder="Ej: 1, precio, cotizar" />
                    </Campo>
                    <Campo label="Nombre corto">
                      <Inp value={op.titulo} onChange={e => updateOption(op.id, { titulo: e.target.value })} placeholder="Ej: Cotizar" />
                    </Campo>
                  </div>
                  <Campo label="Respuesta automática (soporta {link_agenda})">
                    <Inp rows={2} value={op.respuesta} onChange={e => updateOption(op.id, { respuesta: e.target.value })} />
                  </Campo>
                  <label style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 11.5, color: T.whiteOff, cursor: "pointer" }}>
                    <input type="checkbox" checked={Boolean(op.notificar)} onChange={e => updateOption(op.id, { notificar: e.target.checked })} />
                    Notificar con alerta en el CRM cuando el cliente elija esta opción
                  </label>
                </div>
              ))}
            </Tarjeta>

            {/* HORARIO DE ATENCIÓN */}
            <Tarjeta style={{ padding: 16, background: T.bg1, display: "flex", flexDirection: "column", gap: 12 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, fontWeight: 700, color: T.white, cursor: "pointer" }}>
                <input type="checkbox" checked={cfg.horario_activo} onChange={e => setCfg(p => ({ ...p, horario_activo: e.target.checked }))} />
                3. Activar Mensaje Automático Fuera de Horario Laboral
              </label>
              {cfg.horario_activo && (
                <>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {DIAS_BOT.map(d => {
                      const act = cfg.dias_atencion.includes(d.id);
                      return (
                        <button key={d.id} type="button" onClick={() => toggleDia(d.id)} style={{
                          padding: "5px 10px", borderRadius: 6, fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
                          background: act ? T.teal : T.bg0, color: act ? T.btnText : T.whiteDim, border: `1px solid ${act ? T.teal : T.borderHi}`
                        }}>
                          {d.short}
                        </button>
                      );
                    })}
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    <Campo label="Apertura">
                      <Inp type="time" value={cfg.hora_inicio} onChange={e => setCfg(p => ({ ...p, hora_inicio: e.target.value }))} />
                    </Campo>
                    <Campo label="Cierre">
                      <Inp type="time" value={cfg.hora_fin} onChange={e => setCfg(p => ({ ...p, hora_fin: e.target.value }))} />
                    </Campo>
                  </div>
                  <Campo label="Mensaje fuera de horario (noches y días cerrados)">
                    <Inp rows={4} value={cfg.mensaje_fuera_horario} onChange={e => setCfg(p => ({ ...p, mensaje_fuera_horario: e.target.value }))} />
                  </Campo>
                </>
              )}
            </Tarjeta>
          </div>

          {/* DERECHA: SIMULADOR EN VIVO */}
          <Tarjeta style={{ padding: 16, background: T.bg1, display: "flex", flexDirection: "column", gap: 12, position: "sticky", top: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: T.white }}>Simulador en Vivo</div>
                <div style={{ fontSize: 11, color: T.whiteDim }}>Prueba escribir "Hola", "1", "2" o "precio"</div>
              </div>
              {simChat.length > 0 && (
                <button type="button" onClick={() => setSimChat([])} style={{ background: "none", border: "none", color: T.whiteDim, fontSize: 11, cursor: "pointer", fontFamily: "inherit" }}>Limpiar</button>
              )}
            </div>

            <div style={{ height: 340, overflowY: "auto", padding: 12, borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 8 }}>
              {simChat.length === 0 ? (
                <div style={{ margin: "auto", textAlign: "center", fontSize: 12, color: T.whiteDim, maxWidth: 220 }}>
                  Escribe abajo como si fueras un cliente para verificar las respuestas exactas de tu bot.
                </div>
              ) : simChat.map((m, i) => (
                <div key={i} style={{ display: "flex", justifyContent: m.from === "client" ? "flex-end" : "flex-start" }}>
                  <div style={{
                    maxWidth: "85%", padding: "8px 11px", borderRadius: 9, fontSize: 12, lineHeight: 1.45, whiteSpace: "pre-wrap",
                    background: m.from === "client" ? T.teal : T.bg1,
                    color: m.from === "client" ? T.btnText : T.white,
                    border: m.from === "client" ? "none" : `1px solid ${T.border}`
                  }}>
                    {m.text}
                  </div>
                </div>
              ))}
            </div>

            <form onSubmit={simularMensaje} style={{ display: "flex", gap: 6 }}>
              <Inp value={simInput} onChange={e => setSimInput(e.target.value)} placeholder="Prueba: Hola, 1, 2, precio..." />
              <Btn type="submit" size="sm">Probar</Btn>
            </form>
          </Tarjeta>
        </div>
      </div>
    </div>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. CAMPAÑAS / DIFUSIONES MASIVAS POR WHATSAPP (CON CONTROL ANTI-BLOQUEO)
// ═════════════════════════════════════════════════════════════════════════════
export function WhatsAppCampaignsPanel({ db, guardarEnSupa, eliminarDeSupa, misCuentas = [] }) {
  const [nombre, setNombre] = useState("");
  const [accountId, setAccountId] = useState(misCuentas[0]?.id || "");
  const [filterEstado, setFilterEstado] = useState("todos");
  const [filterPipelineId, setFilterPipelineId] = useState("");
  const [filterEtapaId, setFilterEtapaId] = useState("");
  const [filterChatTag, setFilterChatTag] = useState("");
  const [delayPreset, setDelayPreset] = useState("safe"); // fast (5-9s) | safe (10-16s) | ultra (18-28s)
  const [mensaje, setMensaje] = useState("Hola {nombre} 👋 Te compartimos una novedad especial de nuestra empresa...");
  const [excludedIds, setExcludedIds] = useState([]);
  const [showConfirm, setShowConfirm] = useState(false);

  // Estado de ejecución en vivo
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const stopRef = useRef(false);
  const [progress, setProgress] = useState({ total: 0, sent: 0, failed: 0, current: "", log: [] });

  useEffect(() => {
    if (!accountId && misCuentas[0]?.id) setAccountId(misCuentas[0].id);
  }, [misCuentas, accountId]);

  const orgActual = (db.organizacion || []).find(o => o.id === db.usuario?.org_id);
  const chatTagsMap = orgActual?.config?.wa_chat_tags || {};
  const firstBk = (db.booking_links || []).find(b => b && b.activo !== false) || (db.booking_links || [])[0];
  const agendaLink = firstBk ? buildBookingLink(firstBk.slug) : "";

  const selectedPipeline = (db.pipelines || []).find(p => p.id === filterPipelineId);

  // Calcular audiencia filtrada (solo contactos con teléfono válido, deduplicados por número)
  const audience = useMemo(() => {
    const deals = db.deals || [];
    const seenPhones = new Set();
    const list = [];

    for (const c of db.contactos || []) {
      const digits = String(c?.telefono || "").replace(/\D/g, "");
      if (digits.length < 7) continue;
      if (seenPhones.has(digits.slice(-9))) continue;

      if (filterEstado !== "todos" && String(c.estado || "lead").toLowerCase() !== filterEstado) continue;

      if (filterPipelineId) {
        const cDeals = deals.filter(d => d.contacto_id === c.id && d.pipeline_id === filterPipelineId);
        if (cDeals.length === 0) continue;
        if (filterEtapaId && !cDeals.some(d => d.etapa_id === filterEtapaId)) continue;
      }

      if (filterChatTag) {
        const tail = digits.slice(-9);
        const hasTag = Object.entries(chatTagsMap).some(([k, tags]) =>
          k.replace(/\D/g, "").endsWith(tail) && Array.isArray(tags) && tags.includes(filterChatTag)
        );
        if (!hasTag) continue;
      }

      seenPhones.add(digits.slice(-9));
      list.push(c);
    }
    return list;
  }, [db.contactos, db.deals, filterEstado, filterPipelineId, filterEtapaId, filterChatTag, chatTagsMap]);

  const activeAudience = useMemo(
    () => audience.filter(c => !excludedIds.includes(c.id)),
    [audience, excludedIds]
  );

  const renderForContact = (c) =>
    String(mensaje || "")
      .replace(/{nombre}/g, c?.nombre || "Cliente")
      .replace(/{empresa}/g, c?.empresa || "")
      .replace(/{telefono}/g, c?.telefono || "")
      .replace(/{link_agenda}/g, agendaLink);

  const startCampaign = async () => {
    if (activeAudience.length === 0) return sileo.error("No hay destinatarios seleccionados.");
    if (!mensaje.trim()) return sileo.error("Escribe el mensaje de la campaña.");
    const acc = misCuentas.find(a => a.id === accountId) || misCuentas[0];
    if (!acc) return sileo.error("Conecta primero una cuenta de WhatsApp.");

    setShowConfirm(false);
    setRunning(true);
    setPaused(false);
    pausedRef.current = false;
    stopRef.current = false;
    setProgress({ total: activeAudience.length, sent: 0, failed: 0, current: "", log: [] });

    const [minSec, maxSec] = delayPreset === "fast" ? [5, 9] : delayPreset === "ultra" ? [18, 28] : [10, 16];
    const apiBase = getApiUrl(db);
    let sent = 0;
    let failed = 0;
    const logs = [];

    for (let i = 0; i < activeAudience.length; i++) {
      while (pausedRef.current && !stopRef.current) {
        await sleep(500);
      }
      if (stopRef.current) break;

      const c = activeAudience[i];
      setProgress(p => ({ ...p, current: `${c.nombre} (${c.telefono})` }));

      try {
        const r = await fetch(`${apiBase}/api/whatsapp/send`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            accountId: acc.id,
            phone: c.telefono,
            text: renderForContact(c),
            org_id: db.usuario?.org_id
          })
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) {
          sent++;
          logs.unshift({ nombre: c.nombre, ok: true });
        } else {
          failed++;
          logs.unshift({ nombre: c.nombre, ok: false, err: j.error || `HTTP ${r.status}` });
        }
      } catch (e) {
        failed++;
        logs.unshift({ nombre: c.nombre, ok: false, err: e.message });
      }

      setProgress({ total: activeAudience.length, sent, failed, current: c.nombre, log: logs.slice(0, 30) });

      if (i < activeAudience.length - 1 && !stopRef.current) {
        const waitMs = Math.round((minSec + Math.random() * (maxSec - minSec)) * 1000);
        const steps = Math.ceil(waitMs / 500);
        for (let s = 0; s < steps && !stopRef.current; s++) {
          while (pausedRef.current && !stopRef.current) await sleep(500);
          await sleep(500);
        }
      }
    }

    const campRecord = {
      id: "camp" + uid(),
      nombre: nombre.trim() || `Campaña ${fdate(new Date().toISOString())}`,
      mensaje: mensaje.trim(),
      total: activeAudience.length,
      enviados: sent,
      fallidos: failed,
      detenida: stopRef.current,
      creado_por: db.usuario?.name || "Usuario",
      creado: new Date().toISOString()
    };
    await guardarEnSupa("wa_campanas", campRecord);
    setRunning(false);
    sileo.success(`Campaña finalizada: ${sent} enviados, ${failed} fallidos`);
  };

  const history = useMemo(
    () => (db.wa_campanas || []).slice().sort((a, b) => new Date(b.creado || 0) - new Date(a.creado || 0)),
    [db.wa_campanas]
  );

  return (
    <div style={{ flex: 1, overflowY: "auto", padding: "16px 18px 40px", background: T.bg0 }}>
      <div style={{ maxWidth: 1120, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 }}>

        {/* CONSOLA EN VIVO SI ESTÁ CORRIENDO */}
        {running && (
          <Tarjeta style={{ padding: 18, background: T.bg1, border: `1.5px solid ${T.teal}`, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 800, color: T.white }}>
                  {paused ? "⏸ Campaña en pausa" : "📡 Enviando campaña masiva con pausa anti-bloqueo..."}
                </div>
                <div style={{ fontSize: 12, color: T.whiteDim, marginTop: 2 }}>
                  Actual: <strong>{progress.current || "Preparando..."}</strong> · Enviados: <strong style={{ color: T.green }}>{progress.sent}</strong> · Fallidos: <strong style={{ color: T.red }}>{progress.failed}</strong> / {progress.total}
                </div>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <Btn size="sm" variant="secundario" onClick={() => { pausedRef.current = !pausedRef.current; setPaused(pausedRef.current); }}>
                  {paused ? "Reanudar" : "Pausar"}
                </Btn>
                <Btn size="sm" variant="peligro" onClick={() => { stopRef.current = true; }}>
                  Detener
                </Btn>
              </div>
            </div>
            <div style={{ height: 8, borderRadius: 99, background: T.bg2, overflow: "hidden" }}>
              <div style={{ height: "100%", width: `${Math.round(((progress.sent + progress.failed) / Math.max(1, progress.total)) * 100)}%`, background: T.green, transition: "width .3s" }} />
            </div>
          </Tarjeta>
        )}

        <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.25fr 1fr", gap: 16, alignItems: "start" }}>
          {/* COMPOSITOR DE CAMPAÑA */}
          <Tarjeta style={{ padding: 16, background: T.bg1, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontSize: 14, fontWeight: 800, color: T.white }}>Nueva Difusión Masiva por WhatsApp</div>
            <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: 10 }}>
              <Campo label="Nombre de la campaña">
                <Inp value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Ej: Promo Fin de Mes / Reactivación" />
              </Campo>
              <Campo label="Línea emisora">
                <Sel value={accountId} onChange={e => setAccountId(e.target.value)}>
                  {misCuentas.map(a => <option key={a.id} value={a.id}>{a.nombre}</option>)}
                </Sel>
              </Campo>
            </div>

            <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <Campo label="Filtrar por tipo de contacto">
                <Sel value={filterEstado} onChange={e => setFilterEstado(e.target.value)}>
                  <option value="todos">Todos los contactos</option>
                  <option value="lead">Solo Leads</option>
                  <option value="prospecto">Solo Prospectos</option>
                  <option value="cliente">Solo Clientes</option>
                </Sel>
              </Campo>
              <Campo label="Filtrar por etiqueta de chat WA">
                <Sel value={filterChatTag} onChange={e => setFilterChatTag(e.target.value)}>
                  <option value="">Todas las etiquetas</option>
                  {WA_CHAT_TAGS.map(tg => <option key={tg.id} value={tg.id}>{tg.label}</option>)}
                </Sel>
              </Campo>
            </div>

            <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <Campo label="Filtrar por Pipeline (opcional)">
                <Sel value={filterPipelineId} onChange={e => { setFilterPipelineId(e.target.value); setFilterEtapaId(""); }}>
                  <option value="">Cualquier pipeline</option>
                  {(db.pipelines || []).map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                </Sel>
              </Campo>
              <Campo label="Etapa específica">
                <Sel value={filterEtapaId} onChange={e => setFilterEtapaId(e.target.value)} disabled={!filterPipelineId}>
                  <option value="">Todas las etapas</option>
                  {(selectedPipeline?.etapas || []).map(et => <option key={et.id} value={et.id}>{et.nombre}</option>)}
                </Sel>
              </Campo>
            </div>

            <Campo label="Velocidad anti-bloqueo (pausa aleatoria entre cada envío)">
              <Sel value={delayPreset} onChange={e => setDelayPreset(e.target.value)}>
                <option value="safe">Recomendada (10 a 16 seg entre mensajes)</option>
                <option value="ultra">Ultra segura (18 a 28 seg — listas grandes)</option>
                <option value="fast">Rápida (5 a 9 seg — pocos contactos)</option>
              </Sel>
            </Campo>

            {(db.whatsapp_plantillas || []).length > 0 && (
              <Campo label="Cargar desde plantilla (opcional)">
                <Sel value="" onChange={e => {
                  const tpl = (db.whatsapp_plantillas || []).find(t => t.id === e.target.value);
                  if (tpl) setMensaje(tpl.mensaje);
                }}>
                  <option value="">— Elegir plantilla guardada —</option>
                  {(db.whatsapp_plantillas || []).map(t => <option key={t.id} value={t.id}>{t.titulo}</option>)}
                </Sel>
              </Campo>
            )}

            <Campo label="Mensaje de la campaña">
              <Inp rows={5} value={mensaje} onChange={e => setMensaje(e.target.value)} />
            </Campo>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase" }}>Variables:</span>
              {["{nombre}", "{empresa}", "{link_agenda}"].map(v => (
                <button key={v} type="button" onClick={() => setMensaje(p => p + v)} style={{ padding: "2px 8px", borderRadius: 4, border: `1px solid ${T.border}`, background: T.bg0, color: T.white, fontSize: 11, fontFamily: "monospace", cursor: "pointer" }}>{v}</button>
              ))}
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
              <span style={{ fontSize: 12.5, fontWeight: 700, color: T.white }}>
                Destinatarios listos: <span style={{ color: T.green }}>{activeAudience.length}</span>
              </span>
              <Btn disabled={running || activeAudience.length === 0} onClick={() => setShowConfirm(true)}>
                <Ico k="send" size={13} /> Lanzar Campaña ({activeAudience.length})
              </Btn>
            </div>
          </Tarjeta>

          {/* AUDIENCIA SELECCIONADA */}
          <Tarjeta style={{ padding: 16, background: T.bg1, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white }}>Destinatarios ({activeAudience.length}/{audience.length})</div>
              {excludedIds.length > 0 && (
                <button type="button" onClick={() => setExcludedIds([])} style={{ background: "none", border: "none", color: T.whiteDim, fontSize: 11, cursor: "pointer", fontFamily: "inherit" }}>Marcar todos</button>
              )}
            </div>
            <div style={{ maxHeight: 420, overflowY: "auto", display: "flex", flexDirection: "column", gap: 6 }}>
              {audience.length === 0 ? (
                <Vacio text="Ningún contacto con teléfono coincide con estos filtros." />
              ) : audience.map(c => {
                const checked = !excludedIds.includes(c.id);
                return (
                  <label key={c.id} style={{ display: "flex", alignItems: "center", gap: 9, padding: "8px 10px", borderRadius: 7, background: T.bg0, border: `1px solid ${T.border}`, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => setExcludedIds(p => checked ? [...p, c.id] : p.filter(id => id !== c.id))}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 600, color: T.white, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.nombre}</div>
                      <div style={{ fontSize: 11, color: T.whiteDim }}>{c.telefono} {c.empresa ? `· ${c.empresa}` : ""}</div>
                    </div>
                  </label>
                );
              })}
            </div>
          </Tarjeta>
        </div>

        {/* HISTORIAL DE CAMPAÑAS */}
        {history.length > 0 && (
          <Tarjeta style={{ padding: 16, background: T.bg1 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white, marginBottom: 10 }}>Historial de Campañas ({history.length})</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {history.map(h => (
                <div key={h.id} style={{ padding: "10px 12px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: T.white }}>{h.nombre}</div>
                    <div style={{ fontSize: 11.5, color: T.whiteDim }}>
                      {fdate(h.creado)} · Enviados: <strong style={{ color: T.green }}>{h.enviados}</strong> · Fallidos: <strong style={{ color: h.fallidos > 0 ? T.red : T.whiteDim }}>{h.fallidos}</strong> / {h.total}
                    </div>
                  </div>
                  {eliminarDeSupa && (
                    <Btn size="sm" variant="fantasma" onClick={() => eliminarDeSupa("wa_campanas", h.id)} style={{ color: T.red }}>
                      <Ico k="trash" size={12} />
                    </Btn>
                  )}
                </div>
              ))}
            </div>
          </Tarjeta>
        )}
      </div>

      {/* MODAL DE CONFIRMACIÓN ANTES DE LANZAR CAMPAÑA */}
      <Modal open={showConfirm} onClose={() => setShowConfirm(false)} title="Confirmar envío de campaña masiva" width={470}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ padding: 12, borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, fontSize: 12.5, color: T.whiteOff }}>
            Se enviará este mensaje a <strong>{activeAudience.length} contactos</strong> con pausa aleatoria anti-bloqueo. Mantén esta pestaña abierta durante el envío (puedes pausarlo en cualquier momento).
          </div>
          {activeAudience[0] && (
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", marginBottom: 4 }}>Vista previa ({activeAudience[0].nombre})</div>
              <div style={{ padding: 11, borderRadius: 8, background: T.bg2, fontSize: 12.5, color: T.white, whiteSpace: "pre-wrap", lineHeight: 1.45 }}>
                {renderForContact(activeAudience[0])}
              </div>
            </div>
          )}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" onClick={() => setShowConfirm(false)}>Cancelar</Btn>
            <Btn onClick={startCampaign}><Ico k="send" size={13} /> Confirmar e Iniciar</Btn>
          </div>
        </div>
      </Modal>
    </div>
  );
}

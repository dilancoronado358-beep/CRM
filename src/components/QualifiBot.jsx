import React, { useState, useEffect, useRef, useCallback } from "react";
import { T } from "../theme";
import { uid, money } from "../utils";
import { Btn, Inp, Sel, Ico } from "./ui";
import { sileo } from "../utils/sileo";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import { runAssistantCommand, buildCrmVars, generateExcel, executeTool } from "../assistantEngine";
import { useIsMobile } from "../hooks/useIsMobile";

const CustomTooltip = ({ active, payload }) => {
  if (active && payload && payload.length) {
    return (
      <div style={{ background: T.bg1, border: `1px solid ${T.borderHi}`, padding: "6px 10px", borderRadius: 6, boxShadow: "0 4px 12px rgba(0,0,0,0.12)", color: T.white, fontSize: 12, fontWeight: 600 }}>
        {payload[0].name}: {payload[0].value}
      </div>
    );
  }
  return null;
};

// ─── FORMULARIOS RÁPIDOS INLINE ──────────────────────────────────────────────
const ContactForm = ({ db, setDb, guardarEnSupa }) => {
  const [formData, setFormData] = useState({ nombre: "", telefono: "", correo: "" });
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  const saveToDb = async () => {
    if (!formData.nombre.trim()) return;
    setSaving(true);
    const nuevo = {
      id: "c" + uid(),
      nombre: formData.nombre.trim(),
      telefono: formData.telefono.trim(),
      email: formData.correo.trim(),
      estado: "lead",
      fuente: "Asistente Ensing",
      responsable: db.usuario?.name || "",
      creado: new Date().toISOString().slice(0, 10)
    };
    const { error } = guardarEnSupa ? await guardarEnSupa("contactos", nuevo) : { error: new Error("Sin conexión") };
    setSaving(false);
    if (!error) {
      setDb?.(d => ({ ...d, contactos: [nuevo, ...(d.contactos || [])] }));
      setDone(true);
      sileo.success("Contacto guardado");
    } else {
      sileo.error("Error guardando contacto", { description: error.message });
    }
  };

  if (done) return <div style={{ background: T.bg0, padding: "9px 12px", borderRadius: 6, border: `1px solid ${T.border}`, borderLeft: "3px solid #10B981", marginTop: 8, fontSize: 12 }}>Contacto <strong>{formData.nombre}</strong> guardado correctamente.</div>;
  return (
    <div style={{ background: T.bg0, border: `1px solid ${T.border}`, padding: 12, borderRadius: 6, marginTop: 8, display: "flex", flexDirection: "column", gap: 8 }}>
      <Inp placeholder="Nombre completo *" value={formData.nombre} onChange={e => setFormData({ ...formData, nombre: e.target.value })} />
      <Inp placeholder="Teléfono / WhatsApp" value={formData.telefono} onChange={e => setFormData({ ...formData, telefono: e.target.value })} />
      <Inp placeholder="Correo electrónico" value={formData.correo} onChange={e => setFormData({ ...formData, correo: e.target.value })} />
      <Btn variant="primario" size="sm" onClick={saveToDb} disabled={saving || !formData.nombre.trim()} style={{ justifyContent: "center" }}>
        {saving ? "Guardando..." : "Guardar Contacto"}
      </Btn>
    </div>
  );
};

const EmpresaForm = ({ setDb, guardarEnSupa }) => {
  const [formData, setFormData] = useState({ nombre: "", industria: "", sitio: "" });
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  const saveToDb = async () => {
    if (!formData.nombre.trim()) return;
    setSaving(true);
    const nueva = { id: "e" + uid(), nombre: formData.nombre.trim(), industria: formData.industria.trim(), sitio: formData.sitio.trim(), creado: new Date().toISOString().slice(0, 10) };
    const { error } = guardarEnSupa ? await guardarEnSupa("empresas", nueva) : { error: new Error("Sin conexión") };
    setSaving(false);
    if (!error) {
      setDb?.(d => ({ ...d, empresas: [nueva, ...(d.empresas || [])] }));
      setDone(true);
      sileo.success("Empresa registrada");
    } else {
      sileo.error("Error guardando empresa", { description: error.message });
    }
  };

  if (done) return <div style={{ background: T.bg0, padding: "9px 12px", borderRadius: 6, border: `1px solid ${T.border}`, borderLeft: "3px solid #10B981", marginTop: 8, fontSize: 12 }}>Empresa <strong>{formData.nombre}</strong> registrada.</div>;
  return (
    <div style={{ background: T.bg0, border: `1px solid ${T.border}`, padding: 12, borderRadius: 6, marginTop: 8, display: "flex", flexDirection: "column", gap: 8 }}>
      <Inp placeholder="Nombre de la empresa *" value={formData.nombre} onChange={e => setFormData({ ...formData, nombre: e.target.value })} />
      <Inp placeholder="Industria / Sector" value={formData.industria} onChange={e => setFormData({ ...formData, industria: e.target.value })} />
      <Inp placeholder="Sitio web" value={formData.sitio} onChange={e => setFormData({ ...formData, sitio: e.target.value })} />
      <Btn variant="primario" size="sm" onClick={saveToDb} disabled={saving || !formData.nombre.trim()} style={{ justifyContent: "center" }}>
        {saving ? "Guardando..." : "Crear Empresa"}
      </Btn>
    </div>
  );
};

const TareaForm = ({ db, setDb, guardarEnSupa }) => {
  const [formData, setFormData] = useState({ titulo: "", prioridad: "alta", fecha: new Date().toISOString().slice(0, 10) });
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  const saveToDb = async () => {
    if (!formData.titulo.trim()) return;
    setSaving(true);
    const nueva = { id: "t" + uid(), titulo: formData.titulo.trim(), prioridad: formData.prioridad, estado: "pendiente", vencimiento: formData.fecha, asignado: db.usuario?.name || "", creado: new Date().toISOString().slice(0, 10) };
    const { error } = guardarEnSupa ? await guardarEnSupa("tareas", nueva) : { error: new Error("Sin conexión") };
    setSaving(false);
    if (!error) {
      setDb?.(d => ({ ...d, tareas: [nueva, ...(d.tareas || [])] }));
      setDone(true);
      sileo.success("Tarea programada");
    } else {
      sileo.error("Error guardando tarea", { description: error.message });
    }
  };

  if (done) return <div style={{ background: T.bg0, padding: "9px 12px", borderRadius: 6, border: `1px solid ${T.border}`, borderLeft: "3px solid #10B981", marginTop: 8, fontSize: 12 }}>Tarea <strong>{formData.titulo}</strong> programada para {formData.fecha}.</div>;
  return (
    <div style={{ background: T.bg0, border: `1px solid ${T.border}`, padding: 12, borderRadius: 6, marginTop: 8, display: "flex", flexDirection: "column", gap: 8 }}>
      <Inp placeholder="Título de la tarea *" value={formData.titulo} onChange={e => setFormData({ ...formData, titulo: e.target.value })} />
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <Inp type="date" value={formData.fecha} onChange={e => setFormData({ ...formData, fecha: e.target.value })} />
        <Sel value={formData.prioridad} onChange={e => setFormData({ ...formData, prioridad: e.target.value })}>
          <option value="alta">Prioridad Alta</option>
          <option value="media">Prioridad Media</option>
          <option value="baja">Prioridad Baja</option>
        </Sel>
      </div>
      <Btn variant="primario" size="sm" onClick={saveToDb} disabled={saving || !formData.titulo.trim()} style={{ justifyContent: "center" }}>
        {saving ? "Guardando..." : "Programar Tarea"}
      </Btn>
    </div>
  );
};

const CotizadorForm = () => {
  const [usuarios, setUsuarios] = useState(3);
  const [meses, setMeses] = useState(1);
  const total = (50 + usuarios * 20) * meses * (meses >= 12 ? 0.8 : 1);

  return (
    <div style={{ background: T.bg0, border: `1px solid ${T.border}`, padding: 12, borderRadius: 6, marginTop: 8, display: "flex", flexDirection: "column", gap: 10 }}>
      <div>
        <div style={{ fontSize: 11.5, color: T.whiteDim, display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
          <span>Usuarios</span><strong style={{ color: T.white }}>{usuarios}</strong>
        </div>
        <input type="range" min="1" max="20" value={usuarios} onChange={e => setUsuarios(Number(e.target.value))} style={{ width: "100%", accentColor: T.teal }} />
      </div>
      <div>
        <div style={{ fontSize: 11.5, color: T.whiteDim, display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
          <span>Duración</span><strong style={{ color: T.white }}>{meses} meses {meses >= 12 ? "(20% dto.)" : ""}</strong>
        </div>
        <input type="range" min="1" max="24" value={meses} onChange={e => setMeses(Number(e.target.value))} style={{ width: "100%", accentColor: T.teal }} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 6, padding: "8px 12px" }}>
        <span style={{ fontSize: 11.5, color: T.whiteDim }}>Total estimado</span>
        <span style={{ fontSize: 17, fontWeight: 700, color: T.white, fontVariantNumeric: "tabular-nums" }}>{money(total)}</span>
      </div>
      <Btn variant="primario" size="sm" onClick={() => { navigator.clipboard?.writeText(`Cotización Ensing CRM: ${usuarios} usuarios x ${meses} meses = ${money(total)} USD.`); sileo.success("Propuesta copiada"); }} style={{ justifyContent: "center" }}>
        <Ico k="copy" size={13} /> Copiar Propuesta
      </Btn>
    </div>
  );
};

const TimelineView = ({ db }) => {
  const hoyStr = new Date().toISOString().slice(0, 10);
  const events = [];
  (db.contactos || []).forEach(c => { if (String(c.creado || "").startsWith(hoyStr)) events.push(`Contacto creado: ${c.nombre}`); });
  (db.deals || []).forEach(d => { if (String(d.creado || "").startsWith(hoyStr)) events.push(`Oportunidad creada: ${d.titulo}`); });
  (db.tareas || []).forEach(t => { if (String(t.creado || "").startsWith(hoyStr)) events.push(`Tarea programada: ${t.titulo}`); });
  (db.actividades || []).forEach(a => { if (String(a.fecha || "").startsWith(hoyStr)) events.push(`Actividad: ${a.titulo}`); });

  if (events.length === 0) return <div style={{ fontSize: 12, color: T.whiteDim, marginTop: 6 }}>No hay actividad nueva registrada el día de hoy.</div>;
  return (
    <div style={{ marginTop: 8, borderLeft: `2px solid ${T.border}`, paddingLeft: 12, display: "flex", flexDirection: "column", gap: 6 }}>
      {events.map((ev, i) => <div key={i} style={{ fontSize: 12, color: T.white }}>{ev}</div>)}
    </div>
  );
};

// ─── TARJETA DE MENSAJE REDACTADO (COPIAR + ENVÍO DIRECTO 1 CLIC) ────────────
const DraftCard = ({ data, fullCtx }) => {
  const [sending, setSending] = useState(false);
  const [sentLabel, setSentLabel] = useState("");
  const { subject, body, contacto } = data || {};

  const copiar = () => {
    navigator.clipboard?.writeText(body || "");
    sileo.success("Mensaje copiado al portapapeles");
  };

  const enviarWA = async () => {
    if (!contacto?.telefono) return;
    setSending(true);
    const res = await executeTool("send_whatsapp", { contacto: contacto.id, phone: contacto.telefono, mensaje: body }, fullCtx);
    setSending(false);
    if (res.ok) {
      setSentLabel(`Enviado por WhatsApp a ${contacto.nombre}`);
      sileo.success(res.title);
    } else {
      sileo.error(res.detail || res.title);
    }
  };

  const enviarEmail = async () => {
    if (!contacto?.email) return;
    setSending(true);
    const res = await executeTool("send_email", { contacto: contacto.id, to: contacto.email, asunto: subject, mensaje: body }, fullCtx);
    setSending(false);
    if (res.ok) {
      setSentLabel(`Enviado por correo a ${contacto.email}`);
      sileo.success(res.title);
    } else {
      sileo.error(res.detail || res.title);
    }
  };

  return (
    <div style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6, padding: 12, marginTop: 6, display: "flex", flexDirection: "column", gap: 8 }}>
      {subject && (
        <div style={{ fontSize: 11.5, color: T.whiteDim }}>
          <strong style={{ color: T.white }}>Asunto:</strong> {subject}
        </div>
      )}
      <div style={{ fontSize: 12.5, color: T.white, lineHeight: 1.55, whiteSpace: "pre-wrap", background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 6, padding: "10px 12px" }}>
        {body}
      </div>
      {sentLabel ? (
        <div style={{ fontSize: 11.5, fontWeight: 600, color: "#10B981" }}>{sentLabel}</div>
      ) : (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <Btn variant="secundario" size="sm" onClick={copiar} style={{ height: 28, fontSize: 11.5 }}>
            <Ico k="copy" size={12} /> Copiar mensaje
          </Btn>
          {contacto?.telefono && (
            <Btn variant="primario" size="sm" disabled={sending} onClick={enviarWA} style={{ height: 28, fontSize: 11.5 }}>
              <Ico k="phone" size={12} /> {sending ? "Enviando..." : `Enviar WhatsApp a ${contacto.nombre}`}
            </Btn>
          )}
          {contacto?.email && (
            <Btn variant="secundario" size="sm" disabled={sending} onClick={enviarEmail} style={{ height: 28, fontSize: 11.5 }}>
              <Ico k="mail" size={12} /> Enviar correo
            </Btn>
          )}
        </div>
      )}
    </div>
  );
};

// ─── RENDER DE TARJETA DE RESULTADO ──────────────────────────────────────────
const ResultCard = ({ res, fullCtx, onSuggest }) => {
  const { db, setDb, guardarEnSupa, setModulo, setFocusContactoId, setFocusDealId } = fullCtx;

  const openRecord = (table, rec) => {
    if (table === "contactos") { setFocusContactoId?.(rec.id); setModulo?.("contactos"); }
    else if (table === "deals") { setFocusDealId?.(rec.id); setModulo?.("pipeline"); }
    else if (table === "empresas") setModulo?.("empresas");
    else if (table === "tareas") setModulo?.("tareas");
    else if (table === "productos") setModulo?.("catalogo");
    else if (table === "facturas") setModulo?.("facturacion");
    else if (table === "notas") setModulo?.("notas");
    else if (table === "actividades") setModulo?.("actividades");
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {res.badge && (
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 6, height: 6, borderRadius: "50%", background: res.ok ? "#10B981" : T.red }} />
          <span style={{ fontSize: 10, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em" }}>{res.badge}</span>
        </div>
      )}
      {res.title && <div style={{ fontSize: 13, fontWeight: 600, color: T.white, lineHeight: 1.45 }}>{res.title}</div>}
      {res.detail && <div style={{ fontSize: 12.2, color: T.whiteDim, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{res.detail}</div>}

      {res.cardType === "form_contact" && <ContactForm db={db} setDb={setDb} guardarEnSupa={guardarEnSupa} />}
      {res.cardType === "form_company" && <EmpresaForm setDb={setDb} guardarEnSupa={guardarEnSupa} />}
      {res.cardType === "form_task" && <TareaForm db={db} setDb={setDb} guardarEnSupa={guardarEnSupa} />}
      {res.cardType === "cotizador" && <CotizadorForm />}
      {res.cardType === "timeline" && <TimelineView db={db} />}
      {res.cardType === "draft_message" && <DraftCard data={res.data} fullCtx={fullCtx} />}

      {res.cardType === "kpis" && Array.isArray(res.data) && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 8, marginTop: 4 }}>
          {res.data.map((k, i) => (
            <div key={i} style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6, padding: "8px 10px" }}>
              <div style={{ fontSize: 10, fontWeight: 600, color: T.whiteDim, textTransform: "uppercase" }}>{k.label}</div>
              <div style={{ fontSize: 15.5, fontWeight: 700, color: T.white, fontVariantNumeric: "tabular-nums" }}>{k.value}</div>
            </div>
          ))}
        </div>
      )}

      {res.cardType === "analytics_pipeline" && res.data && (
        <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
            {res.data.kpis.map((k, i) => (
              <div key={i} style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6, padding: "8px 10px" }}>
                <div style={{ fontSize: 10, fontWeight: 600, color: T.whiteDim, textTransform: "uppercase" }}>{k.label}</div>
                <div style={{ fontSize: 15, fontWeight: 700, color: T.white, fontVariantNumeric: "tabular-nums" }}>{k.value}</div>
              </div>
            ))}
          </div>
          {res.data.chart?.length > 0 && (
            <div style={{ width: "100%", height: 150 }}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={res.data.chart} innerRadius={38} outerRadius={60} dataKey="value" stroke="none" paddingAngle={4}>
                    {res.data.chart.map((e, i) => <Cell key={i} fill={e.color} />)}
                  </Pie>
                  <Tooltip content={<CustomTooltip />} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
          {res.data.deals?.length > 0 && (
            <Btn variant="secundario" size="sm" onClick={() => generateExcel(res.data.deals, "Pipeline", "Reporte_Pipeline")} style={{ alignSelf: "flex-start" }}>
              <Ico k="download" size={12} /> Descargar Excel
            </Btn>
          )}
        </div>
      )}

      {res.cardType === "list" && Array.isArray(res.data) && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>
          {res.data.length === 0 ? (
            <div style={{ fontSize: 12, color: T.whiteDim }}>Sin elementos para mostrar.</div>
          ) : res.data.map((item, i) => (
            <div key={i} style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6, padding: "8px 10px" }}>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: T.white }}>{item.primary}</div>
              {item.secondary && <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 2, lineHeight: 1.4 }}>{item.secondary}</div>}
            </div>
          ))}
        </div>
      )}

      {res.cardType === "search_results" && Array.isArray(res.data) && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>
          {res.data.map(({ table, rec }, i) => (
            <div key={i} style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6, padding: "8px 10px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12.5, fontWeight: 600, color: T.white }}>{rec.nombre || rec.titulo || rec.numero || rec.texto?.slice(0, 40) || "Registro"}</div>
                <div style={{ fontSize: 11, color: T.whiteDim }}>
                  <span style={{ textTransform: "uppercase", fontWeight: 600 }}>{table}</span>
                  {rec.telefono ? ` · ${rec.telefono}` : ""}
                  {rec.email ? ` · ${rec.email}` : ""}
                  {rec.valor ? ` · ${money(rec.valor)}` : ""}
                </div>
              </div>
              <Btn variant="secundario" size="sm" onClick={() => openRecord(table, rec)} style={{ height: 26, fontSize: 11, flexShrink: 0 }}>Abrir</Btn>
            </div>
          ))}
        </div>
      )}

      {res.cardType === "help" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 6, fontSize: 11.5 }}>
          {[
            ["Asesoría y Plan Diario", '"¿Qué debo hacer hoy?", "Hazme un diagnóstico de mi CRM", "¿Cómo cierro [negocio]?"'],
            ["Redacción y Objeciones", '"Redacta un seguimiento para [cliente]", "El cliente dice que está caro", "No me contesta"'],
            ["Ventas y Pipeline", '"Crea un negocio de 3000 dólares para [cliente]", "Mueve [deal] a Ganado", "Háblame de [cliente]"'],
            ["WhatsApp y Correo", '"Envía un WhatsApp a [cliente] diciendo Hola", "Envía un correo a [cliente] asunto Propuesta"'],
            ["Tareas, Facturas y Finanzas", '"Recuérdame llamar mañana prioridad alta", "Crea factura de 1200", "Calcula 1500 más IVA"'],
            ["Automatizaciones y Guías", '"Crea automatización de Nuevo Lead a En Proceso", "¿Cómo conecto WhatsApp?", "Exportar contactos en PDF"']
          ].map(([cat, ex]) => (
            <div key={cat} style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6, padding: "8px 10px" }}>
              <div style={{ fontWeight: 700, color: T.white, marginBottom: 3 }}>{cat}</div>
              <div style={{ color: T.whiteDim, lineHeight: 1.4 }}>{ex}</div>
            </div>
          ))}
        </div>
      )}

      {res.navAction && (
        <div style={{ marginTop: 4 }}>
          <Btn variant="secundario" size="sm" onClick={res.navAction.run} style={{ height: 27, fontSize: 11.5 }}>
            {res.navAction.label} <Ico k="arrow" size={11} />
          </Btn>
        </div>
      )}

      {Array.isArray(res.suggestions) && res.suggestions.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6, paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
          {res.suggestions.map((sug, i) => (
            <button
              key={i}
              type="button"
              onClick={() => onSuggest?.(sug)}
              style={{
                padding: "4px 9px", borderRadius: 5, fontSize: 11, fontWeight: 500,
                background: T.bg0, border: `1px solid ${T.border}`, color: T.whiteOff,
                cursor: "pointer", fontFamily: "inherit"
              }}
              onMouseEnter={e => { e.currentTarget.style.borderColor = T.teal; e.currentTarget.style.color = T.white; }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = T.border; e.currentTarget.style.color = T.whiteOff; }}
            >
              {sug}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

// ─── COMPONENTE PRINCIPAL: ASISTENTE ENSING ──────────────────────────────────
export function QualifiBot(props) {
  const { db, setDb, guardarEnSupa, eliminarDeSupa, setModulo, setFocusDealId, setFocusContactoId, recargar, applyTheme } = props;

  const [messages, setMessages] = useState([]);
  const [inputVal, setInputVal] = useState("");
  const [processing, setProcessing] = useState(false);
  const [isListening, setIsListening] = useState(false);

  const lastContextRef = useRef({});
  const endRef = useRef(null);
  const recognitionRef = useRef(null);

  const vars = buildCrmVars(db);

  const buildWelcome = useCallback(() => {
    const v = buildCrmVars(db);
    return {
      id: Date.now(),
      sender: "bot",
      results: [{
        ok: true,
        badge: `${v.saludo_hora}, ${v.primer_nombre}`,
        title: `Soy Asistente Ensing. Tengo acceso en tiempo real a todo tu CRM para ayudarte en lo que necesites.`,
        detail: `Estado actual: ${v.deals_activos.length} negocio(s) activo(s) (${money(v.valor_activo)}), ${v.contactos.length} contacto(s) y ${v.tareas_pendientes.length} tarea(s) pendiente(s). Escríbeme con tus propias palabras: puedo planificar tu día, diagnosticar tu embudo, redactar respuestas a clientes con sus datos reales, ejecutar cualquier acción del CRM o guiarte paso a paso.`,
        suggestions: [
          "¿Qué debo hacer hoy?",
          "Hazme un diagnóstico de mi CRM",
          "Redacta un seguimiento comercial",
          "¿Qué puedes hacer?"
        ]
      }]
    };
  }, [db]);

  useEffect(() => {
    if (messages.length === 0) setMessages([buildWelcome()]);
  }, [messages.length, buildWelcome]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, processing]);

  useEffect(() => {
    return () => { try { recognitionRef.current?.abort(); } catch {} };
  }, []);

  const submitQuery = useCallback(async (txt) => {
    const clean = String(txt || "").trim();
    if (!clean) return;
    setInputVal("");
    setMessages(prev => [...prev, { id: Date.now(), sender: "user", text: clean }]);
    setProcessing(true);

    try {
      const { results, lastContext } = await runAssistantCommand(clean, {
        db, setDb, guardarEnSupa, eliminarDeSupa, setModulo, setFocusDealId, setFocusContactoId, recargar, applyTheme,
        lastContext: lastContextRef.current
      });
      lastContextRef.current = lastContext || lastContextRef.current;
      setMessages(prev => [...prev, { id: Date.now() + 1, sender: "bot", results }]);
    } catch (err) {
      setMessages(prev => [...prev, { id: Date.now() + 1, sender: "bot", results: [{ ok: false, badge: "Error", title: "No pude procesar esa solicitud", detail: err?.message || String(err) }] }]);
    } finally {
      setProcessing(false);
    }
  }, [db, setDb, guardarEnSupa, eliminarDeSupa, setModulo, setFocusDealId, setFocusContactoId, recargar, applyTheme]);

  const toggleMic = () => {
    const SpeechRec = typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!SpeechRec) {
      sileo.error("Tu navegador no soporta dictado por voz.");
      return;
    }
    if (isListening) {
      try { recognitionRef.current?.stop(); } catch {}
      setIsListening(false);
      return;
    }
    const rec = new SpeechRec();
    rec.lang = "es-EC";
    rec.continuous = false;
    rec.onstart = () => setIsListening(true);
    rec.onresult = (ev) => {
      const text = ev.results?.[0]?.[0]?.transcript;
      if (text) submitQuery(text);
    };
    rec.onerror = () => setIsListening(false);
    rec.onend = () => setIsListening(false);
    recognitionRef.current = rec;
    try { rec.start(); } catch {}
  };

  const fullCtx = { db, setDb, guardarEnSupa, eliminarDeSupa, setModulo, setFocusDealId, setFocusContactoId, recargar, applyTheme, lastContext: lastContextRef.current };

  const quickGroups = [
    {
      title: "Asesoría Inteligente",
      items: [
        { label: "¿Qué debo hacer hoy?", icon: "clock", cmd: "¿Qué debo hacer hoy?" },
        { label: "Diagnóstico de mi CRM", icon: "pie-chart", cmd: "Hazme un diagnóstico de mi CRM" },
        { label: "Resumen ejecutivo", icon: "chart", cmd: "Dame el resumen ejecutivo del CRM" },
        { label: "Mejores clientes", icon: "users", cmd: "¿Quién es mi mejor cliente?" },
        { label: "Resumen financiero", icon: "trend", cmd: "¿Cómo están las finanzas?" }
      ]
    },
    {
      title: "Redacción y Objeciones",
      items: [
        { label: "Mensaje de seguimiento", icon: "mail", cmd: "Redacta un mensaje de seguimiento comercial" },
        { label: "Cliente dice: «Está caro»", icon: "dollar", cmd: "Ayúdame a responder a un cliente que dice que está muy caro" },
        { label: "Cliente dice: «Lo pensaré»", icon: "message", cmd: "Qué le respondo si dice que lo va a pensar" },
        { label: "Reactivar cliente frío", icon: "refresh", cmd: "Redacta un mensaje para reactivar un cliente que no contesta" }
      ]
    },
    {
      title: "Acciones y Reportes",
      items: [
        { label: "Nuevo contacto", icon: "users", cmd: "Crear nuevo contacto" },
        { label: "Nueva empresa", icon: "building", cmd: "Crear nueva empresa" },
        { label: "Programar tarea", icon: "check", cmd: "Crear nueva tarea" },
        { label: "Simulador de cotización", icon: "dollar", cmd: "Abrir cotizador" },
        { label: "Respaldo total (.xlsx)", icon: "database", cmd: "Descargar respaldo completo" }
      ]
    }
  ];

  const isMobile = useIsMobile(820);

  return (
    <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 276px", gap: 14, height: isMobile ? "calc(var(--app-height, 100dvh) - 68px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))" : "calc(100vh - 96px)", minHeight: isMobile ? 0 : 520 }}>
      {/* PANEL PRINCIPAL */}
      <div style={{ display: "flex", flexDirection: "column", background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, overflow: "hidden", minHeight: 0 }}>

        {/* CABECERA LIMPIA Y CORPORATIVA */}
        <div style={{ minHeight: 52, padding: isMobile ? "8px 12px" : "0 18px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexShrink: 0, background: T.bg1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            <div style={{ width: 30, height: 30, borderRadius: 6, background: "#111111", display: "flex", alignItems: "center", justifyContent: "center", padding: 5, flexShrink: 0 }}>
              <img src="/brand/symbol.png" alt="Ensing" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white, letterSpacing: "-0.01em" }}>Asistente Ensing</div>
              <div style={{ fontSize: 10.5, color: T.whiteDim, display: "flex", alignItems: "center", gap: 5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#10B981", flexShrink: 0 }} />
                {isMobile ? `${vars.contactos.length} cont · ${vars.deals.length} deals` : `En línea · ${vars.contactos.length} contactos · ${vars.deals.length} negocios · ${vars.tareas_pendientes.length} tareas pendientes`}
              </div>
            </div>
          </div>
          <Btn variant="secundario" size="sm" onClick={() => { lastContextRef.current = {}; setMessages([buildWelcome()]); }} style={{ height: 30, fontSize: 11.5, flexShrink: 0 }}>
            {isMobile ? "Limpiar" : "Limpiar chat"}
          </Btn>
        </div>

        {/* CONVERSACIÓN */}
        <div id="botScrollContainer" style={{ flex: 1, overflowY: "auto", padding: isMobile ? "12px" : "18px 20px", display: "flex", flexDirection: "column", gap: 12, background: T.bg0 }}>
          {messages.map(m => (
            <div
              key={m.id}
              style={{
                alignSelf: m.sender === "user" ? "flex-end" : "flex-start",
                maxWidth: isMobile ? (m.sender === "user" ? "85%" : "96%") : (m.sender === "user" ? "72%" : "88%"),
                background: m.sender === "user" ? T.teal : T.bg1,
                color: m.sender === "user" ? T.btnText : T.white,
                padding: isMobile ? "10px 12px" : "11px 14px",
                borderRadius: 8,
                border: m.sender === "bot" ? `1px solid ${T.border}` : "none",
                fontSize: 13,
                lineHeight: 1.5
              }}
            >
              {m.sender === "user" ? (
                <span>{m.text}</span>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {(m.results || []).map((res, idx) => (
                    <div key={idx} style={{ paddingTop: idx > 0 ? 10 : 0, borderTop: idx > 0 ? `1px solid ${T.border}` : "none" }}>
                      <ResultCard res={res} fullCtx={fullCtx} onSuggest={submitQuery} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
          {processing && (
            <div style={{ alignSelf: "flex-start", padding: "9px 14px", borderRadius: 8, background: T.bg1, border: `1px solid ${T.border}`, fontSize: 12, color: T.whiteDim }}>
              Analizando tu CRM...
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* ATAJOS RÁPIDOS MÓVIL (HORIZONTAL) */}
        {isMobile && (
          <div className="crm-no-scrollbar" style={{ display: "flex", gap: 6, overflowX: "auto", padding: "7px 10px", background: T.bg1, borderTop: `1px solid ${T.border}`, flexShrink: 0 }}>
            {quickGroups.flatMap(g => g.items).slice(0, 8).map(item => (
              <button
                key={item.label}
                type="button"
                onClick={() => submitQuery(item.cmd)}
                style={{
                  display: "inline-flex", alignItems: "center", gap: 5, whiteSpace: "nowrap",
                  padding: "5px 10px", borderRadius: 99, background: T.bg0, border: `1px solid ${T.border}`,
                  color: T.white, fontSize: 11.5, fontWeight: 500, cursor: "pointer", flexShrink: 0
                }}
              >
                <Ico k={item.icon} size={11} style={{ color: T.whiteDim }} />
                {item.label}
              </button>
            ))}
          </div>
        )}

        {/* COMPOSER */}
        <form
          onSubmit={e => { e.preventDefault(); submitQuery(inputVal); }}
          style={{ padding: isMobile ? "8px 10px" : "12px 16px", background: T.bg1, borderTop: `1px solid ${T.border}`, display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}
        >
          <button
            type="button"
            onClick={toggleMic}
            title="Dictar por voz"
            style={{
              width: 36, height: 36, borderRadius: 6,
              background: isListening ? "#DC2626" : T.bg0,
              border: `1px solid ${isListening ? "#DC2626" : T.border}`,
              color: isListening ? "#FFFFFF" : T.white,
              display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0
            }}
          >
            <Ico k="mic" size={16} />
          </button>
          <Inp
            id="botInput"
            value={inputVal}
            onChange={e => setInputVal(e.target.value)}
            placeholder={isListening ? "Escuchando..." : isMobile ? "Escribe tu consulta..." : "Pregúntame o pídeme cualquier cosa del CRM con tus propias palabras..."}
            style={{ flex: 1, height: 36 }}
          />
          <Btn type="submit" variant="primario" size="sm" disabled={!inputVal.trim() || processing} style={{ height: 36, padding: isMobile ? "0 12px" : "0 16px", flexShrink: 0 }}>
            <Ico k="send" size={13} />{!isMobile && " Enviar"}
          </Btn>
        </form>
      </div>

      {/* PANEL DERECHO: ACCIONES Y ASESORÍA RÁPIDA */}
      {!isMobile && (
        <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, padding: 14, display: "flex", flexDirection: "column", gap: 14, overflowY: "auto" }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: T.white, textTransform: "uppercase", letterSpacing: ".05em" }}>Atajos Inteligentes</div>
            <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 2 }}>Asesoría, redacción y acciones en un clic.</div>
          </div>

          {quickGroups.map(g => (
            <div key={g.title} style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <div style={{ fontSize: 10, fontWeight: 700, color: T.whiteFade, textTransform: "uppercase", letterSpacing: ".06em" }}>{g.title}</div>
              {g.items.map(item => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => submitQuery(item.cmd)}
                  style={{
                    display: "flex", alignItems: "center", gap: 8, width: "100%",
                    padding: "7px 10px", borderRadius: 6, textAlign: "left",
                    background: T.bg0, border: `1px solid ${T.border}`, color: T.white,
                    fontSize: 12, fontWeight: 500, cursor: "pointer", fontFamily: "inherit"
                  }}
                  onMouseEnter={e => { e.currentTarget.style.borderColor = T.teal; e.currentTarget.style.background = T.bg2; }}
                  onMouseLeave={e => { e.currentTarget.style.borderColor = T.border; e.currentTarget.style.background = T.bg0; }}
                >
                  <Ico k={item.icon} size={13} style={{ color: T.whiteDim, flexShrink: 0 }} />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.label}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

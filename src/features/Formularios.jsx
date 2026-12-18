import { useState, useEffect, useRef } from "react";
import { T } from "../theme";
import { uid, uuid } from "../utils";
import { Btn, Inp, Ico, Sel, ConfirmModal } from "../components/ui";
import { sileo as toast } from "../utils/sileo";
import { checkPlanLimit, getPlanLimitError } from "../utils/planes";

const FIELD_TYPES = [
  { value: "text", label: "Texto Corto", icon: "file" },
  { value: "email", label: "Email", icon: "mail" },
  { value: "tel", label: "Teléfono", icon: "phone" },
  { value: "number", label: "Número", icon: "grid" },
  { value: "textarea", label: "Área de Texto", icon: "note" },
  { value: "select", label: "Desplegable", icon: "list" },
  { value: "checkbox", label: "Casilla", icon: "check" },
  { value: "url", label: "Sitio Web", icon: "link" },
  { value: "date", label: "Fecha", icon: "calendar" },
  { value: "section", label: "Sección", icon: "board" },
];

const DEFAULT_FORM = () => ({
  id: uuid(),
  nombre: "Formulario de Contacto",
  pipeline_id: "",
  apariencia: {
    accentColor: "#111111",
    bgColor: "#ffffff",
    textColor: "#111111",
    fontFamily: "'Inter', sans-serif",
    borderRadius: 8,
    buttonText: "Enviar solicitud",
    subtitulo: "Completa tus datos y nuestro equipo se pondrá en contacto.",
    footerText: "Tus datos están protegidos y se tratan de forma confidencial.",
    theme: "solid",
  },
  campos: [
    { id: "c1x", tipo: "text", etiqueta: "Nombre Completo", req: true, opciones: "" },
    { id: "c2x", tipo: "email", etiqueta: "Correo Electrónico", req: true, opciones: "" },
    { id: "c3x", tipo: "tel", etiqueta: "Teléfono / WhatsApp", req: false, opciones: "" },
    { id: "c4x", tipo: "textarea", etiqueta: "Mensaje", req: false, opciones: "" },
  ],
});

const BASE_URL = window.location.origin;

export const Formularios = ({ db, guardarEnSupa, eliminarDeSupa }) => {
  const pipelines = db.pipelines || [];
  const [forms, setForms] = useState([]);
  const [activoId, setActivoId] = useState(null);
  const [tab, setTab] = useState("campos");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [dragging, setDragging] = useState(null);
  const [dragOver, setDragOver] = useState(null);
  const [idToDelete, setIdToDelete] = useState(null);
  const [activeFieldId, setActiveFieldId] = useState(null);
  const dragRef = useRef(null);

  useEffect(() => {
    if (db.formularios_publicos) {
      const parsed = db.formularios_publicos.map((f) => ({
        ...f,
        campos: Array.isArray(f.campos) ? f.campos : JSON.parse(f.campos || "[]"),
        apariencia: typeof f.apariencia === "object" && f.apariencia !== null
          ? f.apariencia
          : JSON.parse(f.apariencia || "{}"),
      }));
      setForms(parsed);
      if (parsed.length > 0 && !activoId) setActivoId(parsed[0].id);
      setLoading(false);
    } else {
      setLoading(false);
    }
  }, [db.formularios_publicos]);

  const activo = forms.find((f) => f.id === activoId) || null;

  const updateActivo = (upd) => setForms((prev) => prev.map((f) => f.id === activoId ? { ...f, ...upd } : f));
  const updateApariencia = (upd) => updateActivo({ apariencia: { ...(activo?.apariencia || {}), ...upd } });

  const addCampo = (tipo = "text") => {
    if (!activo) return;
    const def = FIELD_TYPES.find(t => t.value === tipo);
    const nc = { id: "c" + uid(), tipo, etiqueta: def?.label || "Nuevo Campo", req: false, opciones: "" };
    updateActivo({ campos: [...activo.campos, nc] });
    setActiveFieldId(nc.id);
  };
  const delCampo = (id) => updateActivo({ campos: activo.campos.filter((c) => c.id !== id) });
  const upCampo = (id, k, v) => updateActivo({ campos: activo.campos.map((c) => (c.id === id ? { ...c, [k]: v } : c)) });

  const onDragStart = (e, idx) => {
    setDragging(idx);
    dragRef.current = e.currentTarget;
    setTimeout(() => { if (dragRef.current) dragRef.current.style.opacity = "0.4"; }, 0);
  };
  const onDragEnd = () => {
    if (dragging !== null && dragOver !== null && dragging !== dragOver) {
      const arr = [...(activo?.campos || [])];
      const [r] = arr.splice(dragging, 1);
      arr.splice(dragOver, 0, r);
      updateActivo({ campos: arr });
    }
    if (dragRef.current) dragRef.current.style.opacity = "1";
    setDragging(null); setDragOver(null); dragRef.current = null;
  };

  const guardar = async () => {
    if (!activo) return;
    setSaving(true);
    const payload = {
      id: activo.id,
      nombre: activo.nombre,
      color: activo.apariencia?.accentColor || "#111111",
      campos: activo.campos || [],
      apariencia: activo.apariencia || {},
      pipeline_id: activo.pipeline_id || null,
    };
    const { error } = await guardarEnSupa("formularios_publicos", payload);
    setSaving(false);
    if (error) toast.error("Error al guardar: " + error.message);
    else {
      toast.success("Formulario guardado correctamente");
    }
  };

  const nuevoFormulario = async () => {
    const nf = DEFAULT_FORM();
    nf.nombre = `Formulario ${forms.length + 1}`;
    const payload = {
      id: nf.id,
      nombre: nf.nombre,
      color: "#111111",
      campos: nf.campos,
      apariencia: nf.apariencia,
      pipeline_id: pipelines[0]?.id || null,
    };
    nf.pipeline_id = payload.pipeline_id;
    const { error } = await guardarEnSupa("formularios_publicos", payload);
    if (!error) {
      setForms((p) => [...p, nf]);
      setActivoId(nf.id);
      setTab("campos");
      toast.success("Formulario creado");
    }
  };

  const confirmEliminar = async () => {
    if (!idToDelete) return;
    await eliminarDeSupa("formularios_publicos", idToDelete);
    const remaining = forms.filter((f) => f.id !== idToDelete);
    setForms(remaining);
    setActivoId(remaining[0]?.id || null);
    toast.success("Formulario eliminado");
    setIdToDelete(null);
  };

  const copyLink = () => {
    if (!activo) return;
    navigator.clipboard?.writeText(`${BASE_URL}/#/f/${activo.id}`);
    toast.success("Enlace público copiado");
  };

  if (loading) return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 320, color: T.whiteDim, fontSize: 13 }}>
      Cargando formularios...
    </div>
  );

  const A = activo?.apariencia || {};
  const accent = A.accentColor || "#111111";
  const selectedPipeline = pipelines.find((p) => p.id === activo?.pipeline_id);

  return (
    <div className="crm-split-mobile" style={{ display: "flex", height: "calc(100vh - 96px)", overflow: "hidden", background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8 }}>
      {/* PANEL IZQUIERDO: CONFIGURACIÓN */}
      <div className="crm-split-mobile-side" style={{ width: 340, display: "flex", flexDirection: "column", background: T.bg1, borderRight: `1px solid ${T.border}`, flexShrink: 0 }}>
        
        {/* HEADER */}
        <div style={{ padding: "14px 16px", borderBottom: `1px solid ${T.border}`, flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: T.white, letterSpacing: "-0.01em" }}>Formularios</div>
              <div style={{ fontSize: 11.5, color: T.whiteDim }}>Captura de leads conectada al CRM</div>
            </div>
            <Btn
              variant="secundario"
              size="sm"
              onClick={() => { if (!checkPlanLimit(db, "formularios")) return toast.error(getPlanLimitError("formularios")); nuevoFormulario(); }}
              style={{ height: 28, padding: "0 10px", fontSize: 11.5 }}
            >
              <Ico k="plus" size={12} /> Nuevo
            </Btn>
          </div>

          {forms.length > 0 && (
            <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 4, marginBottom: 10 }}>
              {forms.map((f) => {
                const isSel = activoId === f.id;
                return (
                  <button
                    key={f.id}
                    onClick={() => setActivoId(f.id)}
                    style={{
                      padding: "5px 10px",
                      borderRadius: 5,
                      border: `1px solid ${isSel ? T.teal : T.border}`,
                      background: isSel ? T.teal : T.bg0,
                      color: isSel ? T.btnText : T.whiteDim,
                      fontSize: 11.5,
                      fontWeight: isSel ? 600 : 500,
                      cursor: "pointer",
                      whiteSpace: "nowrap"
                    }}
                  >
                    {f.nombre}
                  </button>
                );
              })}
            </div>
          )}

          <div style={{ display: "flex", gap: 6 }}>
            <Btn variant="secundario" size="sm" onClick={copyLink} disabled={!activo} style={{ flex: 1, height: 30, fontSize: 11.5 }}>
              <Ico k="link" size={12} /> Copiar enlace
            </Btn>
            <Btn variant="primario" size="sm" onClick={guardar} disabled={saving || !activo} style={{ flex: 1, height: 30, fontSize: 11.5 }}>
              {saving ? "Guardando..." : "Guardar"}
            </Btn>
            {activo && (
              <button
                onClick={() => setIdToDelete(activo.id)}
                title="Eliminar formulario"
                style={{ width: 30, height: 30, borderRadius: 6, border: `1px solid ${T.border}`, background: T.bg0, color: T.red, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}
              >
                <Ico k="trash" size={12} />
              </button>
            )}
          </div>
        </div>

        {/* TABS */}
        <div style={{ display: "flex", borderBottom: `1px solid ${T.border}`, background: T.bg0, flexShrink: 0 }}>
          {[["campos", "Campos"], ["apariencia", "Diseño"], ["config", "Integración"]].map(([k, lbl]) => {
            const act = tab === k;
            return (
              <button
                key={k}
                onClick={() => setTab(k)}
                style={{
                  flex: 1,
                  padding: "10px 0",
                  background: "transparent",
                  border: "none",
                  borderBottom: `2px solid ${act ? T.teal : "transparent"}`,
                  color: act ? T.white : T.whiteDim,
                  fontWeight: act ? 600 : 500,
                  fontSize: 12,
                  cursor: "pointer"
                }}
              >
                {lbl}
              </button>
            );
          })}
        </div>

        {/* CONTENT */}
        <div style={{ flex: 1, overflowY: "auto", padding: 14 }}>
          {!activo ? (
            <div style={{ textAlign: "center", padding: "48px 16px", color: T.whiteDim }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: T.white, marginBottom: 6 }}>Sin formulario seleccionado</div>
              <div style={{ fontSize: 12, marginBottom: 14 }}>Crea un formulario para generar tu enlace de captura de leads.</div>
              <Btn variant="primario" size="sm" onClick={nuevoFormulario}><Ico k="plus" size={12} /> Crear formulario</Btn>
            </div>
          ) : (
            <>
              {/* CAMPOS */}
              {tab === "campos" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {activo.campos.map((c, idx) => {
                    const isActive = activeFieldId === c.id;
                    const isDragOver = dragOver === idx;
                    const fieldDef = FIELD_TYPES.find(t => t.value === c.tipo) || FIELD_TYPES[0];

                    return (
                      <div
                        key={c.id}
                        draggable
                        onDragStart={(e) => onDragStart(e, idx)}
                        onDragEnter={() => setDragOver(idx)}
                        onDragEnd={onDragEnd}
                        onDragOver={(e) => e.preventDefault()}
                        onClick={() => !isActive && setActiveFieldId(c.id)}
                        style={{
                          background: isDragOver ? T.bg2 : T.bg0,
                          border: `1px solid ${isActive ? T.teal : T.border}`,
                          borderRadius: 6,
                          padding: "10px 12px",
                          cursor: isActive ? "default" : "pointer"
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ cursor: "grab", color: T.whiteFade, fontSize: 12 }}>⠿</span>
                          <Ico k={fieldDef.icon} size={13} style={{ color: T.whiteDim, flexShrink: 0 }} />
                          <div style={{ flex: 1, fontWeight: 600, color: T.white, fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.etiqueta}</div>
                          {c.req && <span style={{ fontSize: 9.5, border: `1px solid ${T.borderHi}`, color: T.whiteDim, padding: "1px 5px", borderRadius: 4, fontWeight: 600 }}>REQ</span>}
                          <button onClick={(e) => { e.stopPropagation(); delCampo(c.id); }} style={{ background: "none", border: "none", color: T.whiteDim, cursor: "pointer", padding: 2 }}>
                            <Ico k="x" size={12} />
                          </button>
                        </div>

                        {isActive && (
                          <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 10 }}>
                            <div>
                              <div style={lblStyle}>Etiqueta</div>
                              <Inp value={c.etiqueta} onChange={(e) => upCampo(c.id, "etiqueta", e.target.value)} />
                            </div>
                            <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
                              <div style={{ flex: 1 }}>
                                <div style={lblStyle}>Tipo</div>
                                <Sel value={c.tipo} onChange={(e) => upCampo(c.id, "tipo", e.target.value)}>
                                  {FIELD_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                                </Sel>
                              </div>
                              {c.tipo !== "section" && (
                                <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: T.white, cursor: "pointer", height: 34, padding: "0 4px" }}>
                                  <input type="checkbox" checked={!!c.req} onChange={(e) => upCampo(c.id, "req", e.target.checked)} style={{ accentColor: T.teal }} />
                                  Obligatorio
                                </label>
                              )}
                            </div>
                            {c.tipo === "select" && (
                              <div>
                                <div style={lblStyle}>Opciones (separadas por coma)</div>
                                <Inp value={c.opciones || ""} onChange={(e) => upCampo(c.id, "opciones", e.target.value)} placeholder="Opción 1, Opción 2" />
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  <div style={{ marginTop: 8, paddingTop: 10, borderTop: `1px solid ${T.border}`, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                    <button onClick={() => addCampo("text")} style={addBtnStyle}><Ico k="plus" size={11} /> Texto</button>
                    <button onClick={() => addCampo("email")} style={addBtnStyle}><Ico k="plus" size={11} /> Email</button>
                    <button onClick={() => addCampo("tel")} style={addBtnStyle}><Ico k="plus" size={11} /> Teléfono</button>
                    <button onClick={() => addCampo("select")} style={addBtnStyle}><Ico k="plus" size={11} /> Lista</button>
                    <button onClick={() => addCampo("textarea")} style={addBtnStyle}><Ico k="plus" size={11} /> Mensaje</button>
                    <button onClick={() => addCampo("section")} style={addBtnStyle}><Ico k="plus" size={11} /> Sección</button>
                  </div>
                </div>
              )}

              {/* DISEÑO */}
              {tab === "apariencia" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                  <Section title="Textos">
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      <div><div style={lblStyle}>Título</div><Inp value={activo.nombre} onChange={(e) => updateActivo({ nombre: e.target.value })} /></div>
                      <div><div style={lblStyle}>Subtítulo</div><Inp value={A.subtitulo || ""} onChange={(e) => updateApariencia({ subtitulo: e.target.value })} placeholder="Descripción breve..." /></div>
                      <div><div style={lblStyle}>Texto del botón</div><Inp value={A.buttonText || "Enviar"} onChange={(e) => updateApariencia({ buttonText: e.target.value })} /></div>
                      <div><div style={lblStyle}>Nota al pie</div><Inp value={A.footerText ?? ""} onChange={(e) => updateApariencia({ footerText: e.target.value })} placeholder="Opcional" /></div>
                    </div>
                  </Section>

                  <Section title="Estilo Visual">
                    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                      <div>
                        <div style={lblStyle}>Tema</div>
                        <div style={{ display: "flex", gap: 6 }}>
                          {[{ v: "solid", l: "Claro" }, { v: "dark", l: "Oscuro" }].map(t => (
                            <button
                              key={t.v}
                              onClick={() => updateApariencia({ theme: t.v, bgColor: t.v === "dark" ? "#111111" : "#ffffff", textColor: t.v === "dark" ? "#f4f4f5" : "#111111" })}
                              style={{
                                flex: 1, padding: "7px", borderRadius: 6,
                                background: A.theme === t.v ? T.teal : T.bg0,
                                border: `1px solid ${A.theme === t.v ? T.teal : T.border}`,
                                color: A.theme === t.v ? T.btnText : T.white,
                                fontSize: 12, fontWeight: 600, cursor: "pointer"
                              }}
                            >
                              {t.l}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                        <div>
                          <div style={lblStyle}>Color acento</div>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, background: T.bg0, padding: "4px 8px", borderRadius: 6, border: `1px solid ${T.border}`, height: 34 }}>
                            <input type="color" value={accent} onChange={(e) => updateApariencia({ accentColor: e.target.value })} style={{ width: 20, height: 20, border: "none", background: "transparent", cursor: "pointer", padding: 0 }} />
                            <span style={{ fontSize: 12, color: T.white, fontFamily: "monospace" }}>{accent}</span>
                          </div>
                        </div>
                        <div>
                          <div style={lblStyle}>Redondeo</div>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, height: 34 }}>
                            <input type="range" min="0" max="16" value={A.borderRadius ?? 8} onChange={(e) => updateApariencia({ borderRadius: +e.target.value })} style={{ flex: 1, accentColor: T.teal }} />
                            <span style={{ fontSize: 12, color: T.white, width: 28 }}>{A.borderRadius ?? 8}px</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </Section>
                </div>
              )}

              {/* INTEGRACIÓN */}
              {tab === "config" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                  <Section title="Destino de Leads">
                    <div style={lblStyle}>Pipeline destino</div>
                    <Sel value={activo.pipeline_id || ""} onChange={(e) => updateActivo({ pipeline_id: e.target.value })}>
                      <option value="">Solo guardar en Contactos</option>
                      {pipelines.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                    </Sel>
                    {selectedPipeline && (
                      <div style={{ marginTop: 10, padding: "9px 11px", background: T.bg0, borderRadius: 6, border: `1px solid ${T.border}`, fontSize: 12, color: T.whiteDim }}>
                        Cada envío creará un contacto y un lead en <strong style={{ color: T.white }}>{selectedPipeline.nombre}</strong> ({selectedPipeline.etapas?.[0]?.nombre || "Primera etapa"}).
                      </div>
                    )}
                  </Section>

                  <Section title="Enlace e Inserción">
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      <div>
                        <div style={lblStyle}>URL Pública</div>
                        <div style={{ display: "flex", gap: 6 }}>
                          <Inp readOnly value={`${BASE_URL}/#/f/${activo.id}`} style={{ fontSize: 11.5 }} />
                          <Btn variant="secundario" size="sm" onClick={copyLink} style={{ flexShrink: 0 }}>Copiar</Btn>
                        </div>
                      </div>
                      <div>
                        <div style={lblStyle}>Código Embed (Iframe)</div>
                        <textarea
                          readOnly
                          value={`<iframe src="${BASE_URL}/#/f/${activo.id}" width="100%" height="600" frameborder="0" style="border:none;"></iframe>`}
                          rows={3}
                          style={{ width: "100%", padding: "8px 10px", background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6, fontFamily: "monospace", fontSize: 11, color: T.whiteDim, resize: "none", outline: "none" }}
                        />
                      </div>
                    </div>
                  </Section>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* PANEL DERECHO: VISTA PREVIA SOBRIA */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", background: "#F4F4F5", overflow: "hidden" }}>
        <div style={{ height: 44, background: T.bg1, borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 16px", gap: 12, flexShrink: 0 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: T.white }}>Vista Previa</div>
          {activo && (
            <div style={{ fontSize: 11.5, color: T.whiteDim, background: T.bg0, border: `1px solid ${T.border}`, padding: "3px 10px", borderRadius: 5, fontFamily: "monospace", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 360 }}>
              {BASE_URL}/#/f/{activo.id}
            </div>
          )}
          {activo ? (
            <a href={`${BASE_URL}/#/f/${activo.id}`} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}>
              <Btn variant="secundario" size="sm" style={{ height: 28, fontSize: 11.5 }}>Abrir enlace</Btn>
            </a>
          ) : <div />}
        </div>

        <div style={{ flex: 1, overflowY: "auto", display: "flex", padding: "28px 20px" }}>
          {!activo ? (
            <div style={{ margin: "auto", textAlign: "center", color: T.whiteDim, fontSize: 13 }}>
              Crea o selecciona un formulario en el panel izquierdo para previsualizarlo aquí.
            </div>
          ) : (
            <div style={{ margin: "auto", width: "100%", maxWidth: 460 }}>
              <div style={{
                background: A.theme === "dark" ? "#111111" : "#ffffff",
                borderRadius: A.borderRadius ?? 8,
                padding: "28px 26px",
                border: A.theme === "dark" ? "1px solid #27272A" : "1px solid #E4E4E7",
                boxShadow: "0 4px 16px rgba(0,0,0,0.05)",
                fontFamily: A.fontFamily || "'Inter', sans-serif",
                color: A.theme === "dark" ? "#F4F4F5" : "#111111"
              }}>
                <div style={{ marginBottom: 22 }}>
                  <h2 style={{ margin: "0 0 6px", fontSize: 20, fontWeight: 700, letterSpacing: "-0.02em" }}>{activo.nombre}</h2>
                  {A.subtitulo && <p style={{ margin: 0, fontSize: 13, opacity: 0.7, lineHeight: 1.5 }}>{A.subtitulo}</p>}
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  {activo.campos.map((c) => (
                    <div key={c.id}>
                      {c.tipo === "section" ? (
                        <div style={{ marginTop: 8, paddingBottom: 6, borderBottom: `1px solid ${A.theme === "dark" ? "#27272A" : "#E4E4E7"}` }}>
                          <span style={{ fontSize: 13, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".04em" }}>{c.etiqueta}</span>
                        </div>
                      ) : (
                        <>
                          <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 5 }}>
                            {c.etiqueta} {c.req && <span style={{ color: "#DC2626" }}>*</span>}
                          </label>
                          {c.tipo === "textarea" ? (
                            <textarea rows={3} readOnly placeholder={`Escribe tu ${c.etiqueta.toLowerCase()}...`} style={getPreviewInputStyle(A)} />
                          ) : c.tipo === "select" ? (
                            <select disabled style={getPreviewInputStyle(A)}>
                              <option>Seleccionar opción</option>
                              {(c.opciones || "").split(",").filter(Boolean).map((o, i) => <option key={i}>{o.trim()}</option>)}
                            </select>
                          ) : c.tipo === "checkbox" ? (
                            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5 }}>
                              <input type="checkbox" readOnly style={{ width: 15, height: 15, accentColor: accent }} />
                              Acepto los términos y condiciones
                            </label>
                          ) : (
                            <input type={c.tipo} readOnly placeholder={`Ingresa ${c.etiqueta.toLowerCase()}...`} style={getPreviewInputStyle(A)} />
                          )}
                        </>
                      )}
                    </div>
                  ))}

                  <button style={{
                    width: "100%", padding: "10px 16px", marginTop: 6,
                    background: accent, color: "#ffffff", border: "none",
                    borderRadius: Math.min(A.borderRadius ?? 8, 8),
                    fontSize: 13, fontWeight: 600, cursor: "pointer"
                  }}>
                    {A.buttonText || "Enviar solicitud"}
                  </button>
                </div>

                {A.footerText && (
                  <div style={{ textAlign: "center", marginTop: 18, paddingTop: 14, borderTop: `1px solid ${A.theme === "dark" ? "#27272A" : "#E4E4E7"}` }}>
                    <p style={{ margin: 0, fontSize: 11.5, opacity: 0.6 }}>{A.footerText}</p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfirmModal open={!!idToDelete} onClose={() => setIdToDelete(null)} onConfirm={confirmEliminar} title="¿Eliminar Formulario?" description="Esta acción es irreversible." confirmText="Eliminar" variant="danger" />
    </div>
  );
};

const Section = ({ title, children }) => (
  <div>
    <div style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 8 }}>{title}</div>
    {children}
  </div>
);

const lblStyle = { fontSize: 11.5, fontWeight: 600, color: T.whiteDim, marginBottom: 4 };
const addBtnStyle = { padding: "7px 10px", background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6, color: T.white, fontSize: 11.5, fontWeight: 500, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 5 };

const getPreviewInputStyle = (A) => ({
  width: "100%",
  padding: "8px 10px",
  background: A.theme === "dark" ? "#18181B" : "#FAFAFA",
  border: A.theme === "dark" ? "1px solid #27272A" : "1px solid #D4D4D8",
  borderRadius: Math.min(A.borderRadius ?? 8, 6),
  fontSize: 13,
  fontFamily: "inherit",
  color: "inherit",
  outline: "none",
  boxSizing: "border-box"
});

import { useState, useMemo } from "react";
import { T } from "../theme";
import { uid, getApiUrl } from "../utils";
import { Btn, Inp, Sel, Campo, Modal, Tarjeta, EncabezadoSeccion, Ico, Vacio } from "../components/ui";
import { sileo } from "../utils/sileo";

export const buildWidgetPublicUrl = (token) => {
  if (typeof window === "undefined") return `#/widget/${token}`;
  return `${window.location.origin}${window.location.pathname}#/widget/${token}`;
};

const COLOR_PRESETS = ["#111111", "#0F766E", "#2563EB", "#16A34A", "#7C3AED", "#DC2626"];

export const WidgetWeb = ({ db, guardarEnSupa, eliminarDeSupa }) => {
  const orgActual = (db.organizacion || []).find(o => o.id === db.usuario?.org_id) || (db.organizacion || [])[0];
  const orgName = orgActual?.nombre || db.empresaConfigs?.nombre || "Ensing";
  const defaultPl = (db.pipelines || [])[0];

  const widgets = useMemo(
    () => (db.web_widgets || []).slice().sort((a, b) => new Date(b.creado || 0) - new Date(a.creado || 0)),
    [db.web_widgets]
  );

  const [selectedId, setSelectedId] = useState(widgets[0]?.id || null);
  const [showModal, setShowModal] = useState(false);
  const [editId, setEditId] = useState(null);
  const [previewOpen, setPreviewOpen] = useState(true);
  const [previewTopic, setPreviewTopic] = useState("");

  const activeWidget = widgets.find(w => w.id === selectedId) || widgets[0] || null;

  const defaultForm = () => ({
    nombre: `Widget ${orgName}`,
    marca: orgName,
    titulo: "¿En qué podemos ayudarte?",
    subtitulo: "Déjanos tus datos y un asesor te contactará enseguida.",
    texto_boton: "Enviar consulta",
    color: "#111111",
    posicion: "right",
    temas: "Cotizar Página Web, Sistema Contable, CRM Empresarial, Soporte",
    pipeline_id: defaultPl?.id || "",
    etapa_id: defaultPl?.etapas?.[0]?.id || "",
    whatsapp_destino: db.usuario?.telefono || "",
    activo: true
  });

  const [form, setForm] = useState(defaultForm);

  const abrirCrear = () => {
    setEditId(null);
    setForm(defaultForm());
    setShowModal(true);
  };

  const abrirEditar = (w) => {
    setEditId(w.id);
    setForm({
      nombre: w.nombre || "",
      marca: w.marca || orgName,
      titulo: w.titulo || "¿En qué podemos ayudarte?",
      subtitulo: w.subtitulo || "",
      texto_boton: w.texto_boton || "Enviar consulta",
      color: w.color || "#111111",
      posicion: w.posicion || "right",
      temas: Array.isArray(w.temas) ? w.temas.join(", ") : (w.temas || ""),
      pipeline_id: w.pipeline_id || defaultPl?.id || "",
      etapa_id: w.etapa_id || defaultPl?.etapas?.[0]?.id || "",
      whatsapp_destino: w.whatsapp_destino || "",
      activo: w.activo !== false
    });
    setShowModal(true);
  };

  const guardarWidget = async () => {
    if (!form.nombre.trim()) return sileo.error("Indica un nombre para el widget.");
    const existing = widgets.find(w => w.id === editId);
    const token = existing?.token || ("wdg" + uid());
    const plSel = (db.pipelines || []).find(p => p.id === form.pipeline_id) || defaultPl;
    const temasArr = String(form.temas || "").split(",").map(s => s.trim()).filter(Boolean);

    const rec = {
      ...(existing || {}),
      id: editId || ("ww" + uid()),
      token,
      nombre: form.nombre.trim(),
      marca: form.marca.trim() || orgName,
      titulo: form.titulo.trim() || "¿En qué podemos ayudarte?",
      subtitulo: form.subtitulo.trim(),
      texto_boton: form.texto_boton.trim() || "Enviar consulta",
      color: form.color || "#111111",
      posicion: form.posicion || "right",
      temas: temasArr,
      pipeline_id: plSel?.id || "",
      etapa_id: form.etapa_id || plSel?.etapas?.[0]?.id || "",
      whatsapp_destino: form.whatsapp_destino.trim(),
      activo: form.activo !== false,
      capturas: Number(existing?.capturas) || 0,
      creado: existing?.creado || new Date().toISOString()
    };

    const { error } = await guardarEnSupa("web_widgets", rec);
    if (!error) {
      sileo.success(editId ? "Widget actualizado" : "Widget Web creado");
      setShowModal(false);
      setSelectedId(rec.id);
    }
  };

  const copyCode = async (txt, label = "Código") => {
    try {
      await navigator.clipboard.writeText(txt);
      sileo.success(`${label} copiado al portapapeles`);
    } catch (_) {
      window.prompt(`Copia ${label}:`, txt);
    }
  };

  const apiBase = getApiUrl(db);
  const scriptSnippet = activeWidget
    ? `<script src="${apiBase}/api/widget.js?token=${activeWidget.token || activeWidget.id}" async></script>`
    : "";
  const directUrl = activeWidget ? buildWidgetPublicUrl(activeWidget.token || activeWidget.id) : "";

  const plForForm = (db.pipelines || []).find(p => p.id === form.pipeline_id) || defaultPl;
  const previewTopics = Array.isArray(activeWidget?.temas) ? activeWidget.temas : [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <EncabezadoSeccion
        title="Widget Flotante para tu Página Web"
        sub="Pega 1 línea de código en tu sitio web y convierte visitantes en Leads dentro de tu Pipeline en tiempo real"
        actions={
          <Btn size="sm" onClick={abrirCrear}>
            <Ico k="plus" size={13} /> Nuevo Widget Web
          </Btn>
        }
      />

      {widgets.length === 0 ? (
        <Tarjeta style={{ padding: 40, textAlign: "center" }}>
          <Vacio text="Aún no has creado un Widget Web. Crea uno en 30 segundos, personaliza sus colores y pégalo en ensing.lat o en el sitio de tus clientes." />
          <div style={{ marginTop: 14 }}>
            <Btn onClick={abrirCrear}><Ico k="plus" size={14} /> Crear mi primer Widget Web</Btn>
          </div>
        </Tarjeta>
      ) : (
        <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "320px 1fr", gap: 16, alignItems: "start" }}>
          {/* LISTA DE WIDGETS */}
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {widgets.map(w => {
              const sel = activeWidget?.id === w.id;
              const pl = (db.pipelines || []).find(p => p.id === w.pipeline_id);
              return (
                <Tarjeta
                  key={w.id}
                  onClick={() => setSelectedId(w.id)}
                  style={{
                    padding: 14, cursor: "pointer", background: T.bg1,
                    border: `1.5px solid ${sel ? T.teal : T.border}`,
                    display: "flex", flexDirection: "column", gap: 8
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                      <span style={{ width: 12, height: 12, borderRadius: "50%", background: w.color || "#111111", flexShrink: 0, border: `1px solid ${T.borderHi}` }} />
                      <span style={{ fontSize: 13.5, fontWeight: 700, color: T.white, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{w.nombre}</span>
                    </div>
                    <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 99, background: w.activo !== false ? T.greenS : T.bg2, color: w.activo !== false ? T.green : T.whiteDim }}>
                      {w.activo !== false ? "Activo" : "Pausado"}
                    </span>
                  </div>
                  <div style={{ fontSize: 11.5, color: T.whiteDim }}>
                    Destino: <strong>{pl?.nombre || "Pipeline principal"}</strong> · {w.capturas || 0} leads captados
                  </div>
                  <div style={{ display: "flex", gap: 6, marginTop: 2 }} onClick={e => e.stopPropagation()}>
                    <Btn size="sm" variant="secundario" onClick={() => abrirEditar(w)} style={{ height: 26, fontSize: 11 }}>
                      <Ico k="edit" size={11} /> Editar
                    </Btn>
                    <Btn
                      size="sm"
                      variant="fantasma"
                      onClick={() => guardarEnSupa("web_widgets", { ...w, activo: w.activo === false })}
                      style={{ height: 26, fontSize: 11 }}
                    >
                      {w.activo !== false ? "Pausar" : "Activar"}
                    </Btn>
                    {eliminarDeSupa && (
                      <Btn
                        size="sm"
                        variant="fantasma"
                        onClick={() => { if (confirm(`¿Eliminar widget "${w.nombre}"?`)) eliminarDeSupa("web_widgets", w.id); }}
                        style={{ height: 26, color: T.red, marginLeft: "auto" }}
                      >
                        <Ico k="trash" size={11} />
                      </Btn>
                    )}
                  </div>
                </Tarjeta>
              );
            })}
          </div>

          {/* DETALLE: CÓDIGO EMBEBIBLE + VISTA PREVIA INTERACTIVA */}
          {activeWidget && (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {/* BLOQUE DE INSTALACIÓN */}
              <Tarjeta style={{ padding: 18, background: T.bg1, display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 800, color: T.white }}>Instalar en tu Página Web</div>
                    <div style={{ fontSize: 12, color: T.whiteDim }}>Copia esta línea y pégala antes de cerrar la etiqueta <code>&lt;/body&gt;</code> de tu sitio web (HTML, WordPress, Wix, Shopify, Next.js).</div>
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    <Btn size="sm" variant="secundario" onClick={() => window.open(directUrl, "_blank")}>
                      <Ico k="eye" size={12} /> Probar enlace
                    </Btn>
                    <Btn size="sm" onClick={() => copyCode(scriptSnippet, "Código script")}>
                      <Ico k="copy" size={12} /> Copiar Código
                    </Btn>
                  </div>
                </div>

                <div style={{ padding: "12px 14px", borderRadius: 8, background: "#09090B", color: "#E4E4E7", fontFamily: "monospace", fontSize: 12, overflowX: "auto", border: `1px solid ${T.borderHi}` }}>
                  {scriptSnippet}
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, fontSize: 11.5, color: T.whiteDim }}>
                  <span>Enlace directo (también usable en bio de Instagram o QR): <strong style={{ color: T.whiteOff }}>{directUrl}</strong></span>
                  <Btn size="sm" variant="fantasma" onClick={() => copyCode(directUrl, "Enlace directo")} style={{ height: 26, fontSize: 11 }}>
                    <Ico k="copy" size={11} /> Copiar link
                  </Btn>
                </div>
              </Tarjeta>

              {/* SIMULADOR INTERACTIVO EN VIVO */}
              <Tarjeta style={{ padding: 18, background: T.bg1, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white }}>Vista Previa en Vivo sobre tu Web</div>
                  <Btn size="sm" variant="secundario" onClick={() => setPreviewOpen(v => !v)} style={{ height: 27, fontSize: 11.5 }}>
                    {previewOpen ? "Minimizar burbuja" : "Abrir ventana"}
                  </Btn>
                </div>

                <div style={{ position: "relative", height: 470, borderRadius: 12, background: "linear-gradient(135deg, #F4F4F5 0%, #E4E4E7 100%)", border: `1px solid ${T.border}`, overflow: "hidden", padding: 20 }}>
                  {/* Maqueta de sitio web de fondo */}
                  <div style={{ display: "flex", gap: 6, marginBottom: 18 }}>
                    <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#D4D4D8" }} />
                    <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#D4D4D8" }} />
                    <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#D4D4D8" }} />
                  </div>
                  <div style={{ maxWidth: 320 }}>
                    <div style={{ width: 140, height: 14, borderRadius: 6, background: "#D4D4D8", marginBottom: 10 }} />
                    <div style={{ width: 260, height: 24, borderRadius: 6, background: "#A1A1AA", marginBottom: 10 }} />
                    <div style={{ width: 220, height: 10, borderRadius: 5, background: "#D4D4D8", marginBottom: 6 }} />
                    <div style={{ width: 180, height: 10, borderRadius: 5, background: "#D4D4D8" }} />
                  </div>

                  {/* POPUP WIDGET */}
                  {previewOpen && (
                    <div style={{
                      position: "absolute",
                      bottom: 76,
                      [activeWidget.posicion === "left" ? "left" : "right"]: 18,
                      width: 310,
                      maxWidth: "calc(100% - 36px)",
                      background: "#FFFFFF",
                      borderRadius: 14,
                      boxShadow: "0 18px 42px rgba(0,0,0,0.22)",
                      border: "1px solid #E4E4E7",
                      overflow: "hidden",
                      color: "#111111"
                    }}>
                      <div style={{ background: activeWidget.color || "#111111", color: "#FFFFFF", padding: "14px 16px", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                        <div>
                          <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", opacity: 0.75 }}>{activeWidget.marca}</div>
                          <div style={{ fontSize: 14.5, fontWeight: 800, marginTop: 2 }}>{activeWidget.titulo}</div>
                          {activeWidget.subtitulo && <div style={{ fontSize: 11.5, opacity: 0.85, marginTop: 2 }}>{activeWidget.subtitulo}</div>}
                        </div>
                        <button type="button" onClick={() => setPreviewOpen(false)} style={{ background: "none", border: "none", color: "#FFFFFF", cursor: "pointer", fontSize: 16, lineHeight: 1 }}>×</button>
                      </div>
                      <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 8 }}>
                        {previewTopics.length > 0 && (
                          <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                            {previewTopics.slice(0, 4).map((tp, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => setPreviewTopic(tp)}
                                style={{
                                  padding: "4px 8px", borderRadius: 99, fontSize: 10.5, fontWeight: 700, cursor: "pointer",
                                  background: previewTopic === tp ? (activeWidget.color || "#111111") : "#F4F4F5",
                                  color: previewTopic === tp ? "#FFFFFF" : "#18181B",
                                  border: "1px solid #E4E4E7"
                                }}
                              >
                                {tp}
                              </button>
                            ))}
                          </div>
                        )}
                        <input disabled placeholder="Tu nombre completo *" style={{ padding: "8px 10px", borderRadius: 7, border: "1px solid #D4D4D8", fontSize: 12, background: "#FAFAFA" }} />
                        <input disabled placeholder="Tu WhatsApp (+593...) *" style={{ padding: "8px 10px", borderRadius: 7, border: "1px solid #D4D4D8", fontSize: 12, background: "#FAFAFA" }} />
                        <input disabled placeholder="¿Qué necesitas cotizar?" style={{ padding: "8px 10px", borderRadius: 7, border: "1px solid #D4D4D8", fontSize: 12, background: "#FAFAFA" }} />
                        <button type="button" style={{ padding: "9px 12px", borderRadius: 8, border: "none", background: activeWidget.color || "#111111", color: "#FFFFFF", fontSize: 12.5, fontWeight: 700 }}>
                          {activeWidget.texto_boton || "Enviar consulta"}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* BURBUJA FLOTANTE */}
                  <button
                    type="button"
                    onClick={() => setPreviewOpen(v => !v)}
                    style={{
                      position: "absolute",
                      bottom: 16,
                      [activeWidget.posicion === "left" ? "left" : "right"]: 18,
                      height: 48,
                      padding: "0 18px",
                      borderRadius: 99,
                      border: "none",
                      background: activeWidget.color || "#111111",
                      color: "#FFFFFF",
                      fontSize: 13,
                      fontWeight: 700,
                      boxShadow: "0 10px 24px rgba(0,0,0,0.25)",
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8
                    }}
                  >
                    <Ico k="chat" size={16} /> {activeWidget.marca}
                  </button>
                </div>
              </Tarjeta>
            </div>
          )}
        </div>
      )}

      {/* MODAL CREAR / EDITAR WIDGET */}
      <Modal open={showModal} onClose={() => setShowModal(false)} title={editId ? "Editar Widget Web" : "Crear Widget Flotante Web"} width={580}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Nombre interno del widget *">
              <Inp value={form.nombre} onChange={e => setForm(p => ({ ...p, nombre: e.target.value }))} placeholder="Ej. Widget ensing.lat" />
            </Campo>
            <Campo label="Nombre visible / Marca">
              <Inp value={form.marca} onChange={e => setForm(p => ({ ...p, marca: e.target.value }))} placeholder="Ensing" />
            </Campo>
          </div>

          <Campo label="Título de bienvenida">
            <Inp value={form.titulo} onChange={e => setForm(p => ({ ...p, titulo: e.target.value }))} />
          </Campo>

          <Campo label="Subtítulo">
            <Inp value={form.subtitulo} onChange={e => setForm(p => ({ ...p, subtitulo: e.target.value }))} />
          </Campo>

          <Campo label="Temas rápidos (separados por coma)">
            <Inp value={form.temas} onChange={e => setForm(p => ({ ...p, temas: e.target.value }))} placeholder="Página Web, Sistema Contable, Soporte" />
          </Campo>

          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Pipeline destino para nuevos leads">
              <Sel value={form.pipeline_id} onChange={e => {
                const pl = (db.pipelines || []).find(x => x.id === e.target.value);
                setForm(p => ({ ...p, pipeline_id: e.target.value, etapa_id: pl?.etapas?.[0]?.id || "" }));
              }}>
                {(db.pipelines || []).map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </Sel>
            </Campo>
            <Campo label="Etapa inicial">
              <Sel value={form.etapa_id} onChange={e => setForm(p => ({ ...p, etapa_id: e.target.value }))}>
                {(plForForm?.etapas || []).map(et => <option key={et.id} value={et.id}>{et.nombre}</option>)}
              </Sel>
            </Campo>
          </div>

          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="WhatsApp para continuar chat (opcional)">
              <Inp value={form.whatsapp_destino} onChange={e => setForm(p => ({ ...p, whatsapp_destino: e.target.value }))} placeholder="+593 96 993 0639" />
            </Campo>
            <Campo label="Posición en pantalla">
              <Sel value={form.posicion} onChange={e => setForm(p => ({ ...p, posicion: e.target.value }))}>
                <option value="right">Abajo a la derecha</option>
                <option value="left">Abajo a la izquierda</option>
              </Sel>
            </Campo>
          </div>

          <Campo label="Color principal">
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              {COLOR_PRESETS.map(c => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setForm(p => ({ ...p, color: c }))}
                  style={{
                    width: 28, height: 28, borderRadius: "50%", background: c, cursor: "pointer",
                    border: form.color === c ? "3px solid #16A34A" : "2px solid #D4D4D8"
                  }}
                />
              ))}
              <input type="color" value={form.color} onChange={e => setForm(p => ({ ...p, color: e.target.value }))} style={{ width: 32, height: 28, border: "none", background: "none", cursor: "pointer" }} />
            </div>
          </Campo>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" size="sm" onClick={() => setShowModal(false)}>Cancelar</Btn>
            <Btn size="sm" onClick={guardarWidget}>{editId ? "Guardar Cambios" : "Crear Widget"}</Btn>
          </div>
        </div>
      </Modal>
    </div>
  );
};

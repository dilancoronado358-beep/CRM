import { useState, useRef } from "react";
import { T } from "../theme";
import { Btn, Inp, Sel, Campo, Modal, ConfirmModal, Ico } from "./ui";
import { sileo as toast } from "../utils/sileo";
import { uid } from "../utils";
import {
  WA_TEMPLATE_CATS,
  WA_TEMPLATE_VARS,
  DEFAULT_WA_TEMPLATES,
  cleanShortcut,
  renderWaTemplate
} from "../utils/waTemplates";

const EMPTY_FORM = {
  id: null,
  titulo: "",
  atajo: "",
  categoria: "Primer Contacto",
  mensaje: ""
};

export function WhatsAppTemplatesManager({
  templates = [],
  db,
  setDb,
  guardarEnSupa,
  eliminarDeSupa,
  onUseTemplate,
  isMobile = false
}) {
  const [busqueda, setBusqueda] = useState("");
  const [catFiltro, setCatFiltro] = useState("Todas");
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const textareaRef = useRef(null);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setShowModal(true);
  };

  const openEdit = (tpl) => {
    setForm({
      id: tpl.id,
      titulo: tpl.titulo || "",
      atajo: tpl.atajo || "",
      categoria: tpl.categoria || "Primer Contacto",
      mensaje: tpl.mensaje || ""
    });
    setShowModal(true);
  };

  const handleDuplicate = async (tpl) => {
    const nuevo = {
      id: "wtpl_" + uid(),
      org_id: db?.usuario?.org_id,
      titulo: `${tpl.titulo || "Plantilla"} (Copia)`,
      atajo: tpl.atajo ? cleanShortcut(`${tpl.atajo}_2`) : "",
      categoria: tpl.categoria || "Primer Contacto",
      mensaje: tpl.mensaje || "",
      creado_por: db?.usuario?.name || "",
      creado: new Date().toISOString()
    };
    const { error } = await guardarEnSupa("whatsapp_plantillas", nuevo);
    if (!error) toast.success("Plantilla duplicada.");
  };

  const handleInsertVar = (varKey) => {
    const el = textareaRef.current;
    if (!el) {
      setForm(p => ({ ...p, mensaje: (p.mensaje ? p.mensaje + " " : "") + varKey }));
      return;
    }
    const start = el.selectionStart ?? form.mensaje.length;
    const end = el.selectionEnd ?? form.mensaje.length;
    const nextText = form.mensaje.slice(0, start) + varKey + form.mensaje.slice(end);
    setForm(p => ({ ...p, mensaje: nextText }));
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + varKey.length, start + varKey.length);
    }, 20);
  };

  const handleSave = async () => {
    const titulo = form.titulo.trim();
    const mensaje = form.mensaje.trim();
    if (!titulo) return toast.error("Ingresa un título para la plantilla.");
    if (!mensaje) return toast.error("Escribe el texto del mensaje.");

    setSaving(true);
    try {
      const isEdit = Boolean(form.id);
      const existing = isEdit ? templates.find(x => x.id === form.id) : null;
      const payload = {
        ...(existing || {}),
        id: isEdit ? form.id : ("wtpl_" + uid()),
        org_id: existing?.org_id || db?.usuario?.org_id,
        titulo,
        atajo: cleanShortcut(form.atajo),
        categoria: form.categoria || "Primer Contacto",
        mensaje,
        creado_por: existing?.creado_por || db?.usuario?.name || "",
        actualizado: new Date().toISOString(),
        creado: existing?.creado || new Date().toISOString()
      };
      const { error } = await guardarEnSupa("whatsapp_plantillas", payload);
      if (!error) {
        toast.success(isEdit ? "Plantilla actualizada." : "Plantilla creada.");
        setShowModal(false);
        setForm(EMPTY_FORM);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async (tpl) => {
    if (!tpl?.id) return;
    const { error } = await eliminarDeSupa("whatsapp_plantillas", tpl.id);
    if (!error) {
      toast.success(`Plantilla "${tpl.titulo}" eliminada.`);
    }
    setDeleteTarget(null);
  };

  const handleRestoreDefaults = async () => {
    const existingKeys = new Set(
      templates.map(t => (t.atajo || t.titulo || "").toLowerCase().trim())
    );
    const faltantes = DEFAULT_WA_TEMPLATES
      .filter(d => !existingKeys.has(d.atajo) && !existingKeys.has(d.titulo.toLowerCase()))
      .map(d => ({
        id: "wtpl_" + uid(),
        org_id: db?.usuario?.org_id,
        titulo: d.titulo,
        atajo: d.atajo,
        categoria: d.categoria,
        mensaje: d.mensaje,
        creado_por: db?.usuario?.name || "Sistema",
        creado: new Date().toISOString()
      }));

    if (faltantes.length === 0) {
      toast.info("Ya tienes todas las plantillas sugeridas cargadas.");
      return;
    }
    const { error } = await guardarEnSupa("whatsapp_plantillas", faltantes);
    if (!error) {
      toast.success(`Se agregaron ${faltantes.length} plantillas sugeridas.`);
    }
  };

  const filtradas = templates.filter(tpl => {
    const matchCat = catFiltro === "Todas" || tpl.categoria === catFiltro;
    if (!matchCat) return false;
    if (!busqueda.trim()) return true;
    const q = busqueda.toLowerCase();
    return (
      String(tpl.titulo || "").toLowerCase().includes(q) ||
      String(tpl.mensaje || "").toLowerCase().includes(q) ||
      String(tpl.atajo || "").toLowerCase().includes(q) ||
      String(tpl.categoria || "").toLowerCase().includes(q)
    );
  });

  const previewText = renderWaTemplate(form.mensaje, {
    nombre: "Carlos Mendoza",
    empresa: "Grupo Andino",
    vendedor: db?.usuario?.name || "Tu nombre",
    telefono: "+593 99 123 4567"
  });

  return (
    <div style={{ flex: 1, overflowY: "auto", padding: isMobile ? 12 : 20, background: T.bg0 }}>
      <div style={{ maxWidth: 1080, margin: "0 auto", display: "flex", flexDirection: "column", gap: 14 }}>
        {/* HEADER */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, padding: isMobile ? "12px 14px" : "14px 18px" }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, color: T.white, letterSpacing: "-0.01em" }}>
              Plantillas de Mensajes para Vendedores
            </div>
            <div style={{ fontSize: 12, color: T.whiteDim, marginTop: 2 }}>
              Crea respuestas rápidas con variables (<code>{"{nombre}"}</code>, <code>{"{empresa}"}</code>, <code>{"{vendedor}"}</code>) y úsalas con 1 clic o escribiendo <strong>/atajo</strong> en el chat.
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Btn variant="secundario" size="sm" onClick={handleRestoreDefaults}>
              <Ico k="refresh" size={13} /> Cargar sugeridas
            </Btn>
            <Btn variant="primario" size="sm" onClick={openCreate}>
              <Ico k="plus" size={13} /> Nueva Plantilla
            </Btn>
          </div>
        </div>

        {/* BUSCADOR + FILTROS */}
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ position: "relative", flex: "1 1 240px", minWidth: 0 }}>
              <Ico k="search" size={13} style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", color: T.whiteDim }} />
              <Inp
                value={busqueda}
                onChange={e => setBusqueda(e.target.value)}
                placeholder="Buscar por título, mensaje o /atajo..."
                style={{ paddingLeft: 32, background: T.bg1 }}
              />
            </div>
            <div style={{ fontSize: 12, color: T.whiteDim, fontWeight: 500 }}>
              {filtradas.length} de {templates.length} plantillas
            </div>
          </div>

          <div className="crm-no-scrollbar" style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 2 }}>
            {["Todas", ...WA_TEMPLATE_CATS].map(cat => {
              const active = catFiltro === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCatFiltro(cat)}
                  style={{
                    padding: "5px 11px",
                    borderRadius: 6,
                    border: `1px solid ${active ? T.teal : T.border}`,
                    background: active ? T.teal : T.bg1,
                    color: active ? T.btnText : T.whiteOff,
                    fontSize: 12,
                    fontWeight: active ? 600 : 500,
                    cursor: "pointer",
                    whiteSpace: "nowrap",
                    flexShrink: 0,
                    fontFamily: "inherit"
                  }}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        {/* GRILLA DE PLANTILLAS */}
        {filtradas.length === 0 ? (
          <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, padding: "40px 20px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: T.white }}>No hay plantillas en esta vista</div>
            <div style={{ fontSize: 12.5, color: T.whiteDim }}>Crea tu propia plantilla personalizada o carga el catálogo sugerido para tu equipo.</div>
            <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
              <Btn variant="secundario" size="sm" onClick={handleRestoreDefaults}>Cargar sugeridas</Btn>
              <Btn variant="primario" size="sm" onClick={openCreate}><Ico k="plus" size={13} /> Nueva Plantilla</Btn>
            </div>
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 300px), 1fr))", gap: 12 }}>
            {filtradas.map(tpl => (
              <div
                key={tpl.id}
                style={{
                  background: T.bg1,
                  border: `1px solid ${T.border}`,
                  borderRadius: 8,
                  padding: 14,
                  display: "flex",
                  flexDirection: "column",
                  gap: 10
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white, lineHeight: 1.3 }}>
                      {tpl.titulo}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginTop: 5 }}>
                      <span style={{ fontSize: 10.5, fontWeight: 600, padding: "2px 7px", borderRadius: 4, background: T.bg0, border: `1px solid ${T.border}`, color: T.whiteDim }}>
                        {tpl.categoria || "General"}
                      </span>
                      {tpl.atajo && (
                        <span style={{ fontSize: 10.5, fontWeight: 700, fontFamily: "monospace", padding: "2px 7px", borderRadius: 4, background: T.bg2, border: `1px solid ${T.borderHi}`, color: T.white }}>
                          /{tpl.atajo}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    flex: 1,
                    background: T.bg0,
                    border: `1px solid ${T.border}`,
                    borderRadius: 6,
                    padding: "10px 12px",
                    fontSize: 12.5,
                    color: T.whiteOff,
                    lineHeight: 1.5,
                    whiteSpace: "pre-wrap",
                    wordBreak: "break-word"
                  }}
                >
                  {tpl.mensaje}
                </div>

                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, paddingTop: 4, borderTop: `1px solid ${T.border}` }}>
                  <div style={{ display: "flex", gap: 4 }}>
                    <Btn variant="secundario" size="sm" onClick={() => openEdit(tpl)} title="Editar plantilla">
                      <Ico k="edit" size={12} /> Editar
                    </Btn>
                    <Btn variant="fantasma" size="sm" onClick={() => handleDuplicate(tpl)} title="Duplicar">
                      <Ico k="copy" size={12} />
                    </Btn>
                    <Btn variant="fantasma" size="sm" onClick={() => setDeleteTarget(tpl)} title="Eliminar" style={{ color: T.red }}>
                      <Ico k="trash" size={12} />
                    </Btn>
                  </div>
                  {onUseTemplate && (
                    <Btn variant="primario" size="sm" onClick={() => onUseTemplate(tpl)}>
                      Usar
                    </Btn>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* MODAL CREAR / EDITAR PLANTILLA */}
      <Modal
        open={showModal}
        onClose={() => !saving && setShowModal(false)}
        title={form.id ? "Editar Plantilla de WhatsApp" : "Nueva Plantilla de WhatsApp"}
        width={560}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Campo label="Título de la plantilla *">
            <Inp
              value={form.titulo}
              onChange={e => setForm(p => ({ ...p, titulo: e.target.value }))}
              placeholder="Ej: Seguimiento después de cotización"
            />
          </Campo>

          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Campo label="Categoría">
              <Sel value={form.categoria} onChange={e => setForm(p => ({ ...p, categoria: e.target.value }))}>
                {WA_TEMPLATE_CATS.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </Sel>
            </Campo>
            <Campo label="Atajo rápido (ej. saludo → /saludo)">
              <div style={{ display: "flex", alignItems: "center", background: T.bg1, border: `1px solid ${T.borderHi}`, borderRadius: 6, paddingLeft: 10 }}>
                <span style={{ color: T.whiteDim, fontWeight: 700, fontFamily: "monospace", fontSize: 13 }}>/</span>
                <input
                  value={form.atajo}
                  onChange={e => setForm(p => ({ ...p, atajo: cleanShortcut(e.target.value) }))}
                  placeholder="seguimiento"
                  style={{ flex: 1, height: 34, border: "none", background: "transparent", color: T.white, fontSize: 13, fontFamily: "monospace", padding: "0 8px", outline: "none" }}
                />
              </div>
            </Campo>
          </div>

          <Campo label="Mensaje de la plantilla *">
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
              <span style={{ fontSize: 11, color: T.whiteDim, alignSelf: "center" }}>Insertar variable:</span>
              {WA_TEMPLATE_VARS.map(v => (
                <button
                  key={v.key}
                  type="button"
                  onClick={() => handleInsertVar(v.key)}
                  style={{
                    padding: "3px 8px",
                    borderRadius: 5,
                    border: `1px solid ${T.borderHi}`,
                    background: T.bg0,
                    color: T.white,
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: "pointer",
                    fontFamily: "monospace"
                  }}
                >
                  {v.key}
                </button>
              ))}
            </div>
            <textarea
              ref={textareaRef}
              value={form.mensaje}
              onChange={e => setForm(p => ({ ...p, mensaje: e.target.value }))}
              rows={5}
              placeholder="Hola {nombre}, gracias por escribirnos..."
              style={{
                width: "100%",
                boxSizing: "border-box",
                padding: "10px 12px",
                borderRadius: 6,
                border: `1px solid ${T.borderHi}`,
                background: T.bg0,
                color: T.white,
                fontSize: 13,
                lineHeight: 1.5,
                resize: "vertical",
                fontFamily: "inherit",
                outline: "none"
              }}
            />
          </Campo>

          {form.mensaje.trim() && (
            <div style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8, padding: "10px 12px" }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em", marginBottom: 6 }}>
                Vista previa en WhatsApp
              </div>
              <div style={{ display: "inline-block", maxWidth: "100%", background: T.teal, color: T.btnText, padding: "8px 12px", borderRadius: "10px 10px 3px 10px", fontSize: 12.5, lineHeight: 1.45, whiteSpace: "pre-wrap" }}>
                {previewText}
              </div>
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" size="sm" onClick={() => setShowModal(false)} disabled={saving}>
              Cancelar
            </Btn>
            <Btn variant="primario" size="sm" onClick={handleSave} disabled={saving}>
              {saving ? "Guardando..." : form.id ? "Guardar Cambios" : "Crear Plantilla"}
            </Btn>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => handleConfirmDelete(deleteTarget)}
        title={`¿Eliminar plantilla "${deleteTarget?.titulo || ""}"?`}
        description="Esta plantilla se eliminará permanentemente para toda la organización y dejará de aparecer en el selector de WhatsApp."
        confirmText="Eliminar"
        variant="danger"
      />
    </div>
  );
}

/**
 * Modal limpio para insertar una plantilla en 1 clic desde cualquier chat de WhatsApp.
 */
export function WhatsAppTemplatePickerModal({
  open,
  onClose,
  templates = [],
  context = {},
  onPick,
  onManage
}) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("Todas");

  if (!open) return null;

  const list = templates.filter(t => {
    if (cat !== "Todas" && t.categoria !== cat) return false;
    if (!q.trim()) return true;
    const s = q.toLowerCase();
    return (
      String(t.titulo || "").toLowerCase().includes(s) ||
      String(t.mensaje || "").toLowerCase().includes(s) ||
      String(t.atajo || "").toLowerCase().includes(s)
    );
  });

  return (
    <Modal open={open} onClose={onClose} title="Plantillas de WhatsApp" width={540}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <div style={{ position: "relative", flex: 1 }}>
            <Ico k="search" size={13} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: T.whiteDim }} />
            <Inp
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder="Buscar plantilla o /atajo..."
              style={{ paddingLeft: 30 }}
            />
          </div>
          {onManage && (
            <Btn variant="secundario" size="sm" onClick={() => { onClose(); onManage(); }} style={{ whiteSpace: "nowrap" }}>
              <Ico k="cog" size={12} /> Gestionar
            </Btn>
          )}
        </div>

        <div className="crm-no-scrollbar" style={{ display: "flex", gap: 5, overflowX: "auto", paddingBottom: 2 }}>
          {["Todas", ...WA_TEMPLATE_CATS].map(c => (
            <button
              key={c}
              type="button"
              onClick={() => setCat(c)}
              style={{
                padding: "4px 9px",
                borderRadius: 5,
                border: `1px solid ${cat === c ? T.teal : T.border}`,
                background: cat === c ? T.teal : T.bg0,
                color: cat === c ? T.btnText : T.whiteDim,
                fontSize: 11.5,
                fontWeight: 600,
                cursor: "pointer",
                whiteSpace: "nowrap",
                flexShrink: 0,
                fontFamily: "inherit"
              }}
            >
              {c}
            </button>
          ))}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: "52vh", overflowY: "auto" }}>
          {list.length === 0 ? (
            <div style={{ padding: 28, textAlign: "center", color: T.whiteDim, fontSize: 12.5 }}>
              No se encontraron plantillas con ese filtro.
            </div>
          ) : (
            list.map(tpl => {
              const rendered = renderWaTemplate(tpl.mensaje, context);
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    onPick(rendered, tpl);
                    onClose();
                  }}
                  style={{
                    textAlign: "left",
                    background: T.bg0,
                    border: `1px solid ${T.border}`,
                    borderRadius: 7,
                    padding: "10px 12px",
                    cursor: "pointer",
                    display: "flex",
                    flexDirection: "column",
                    gap: 5,
                    fontFamily: "inherit",
                    transition: "border-color .15s"
                  }}
                  onMouseEnter={e => { e.currentTarget.style.borderColor = T.teal; }}
                  onMouseLeave={e => { e.currentTarget.style.borderColor = T.border; }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ fontSize: 13, fontWeight: 700, color: T.white }}>{tpl.titulo}</span>
                    <div style={{ display: "flex", alignItems: "center", gap: 5, flexShrink: 0 }}>
                      {tpl.atajo && (
                        <span style={{ fontSize: 10.5, fontFamily: "monospace", fontWeight: 700, padding: "1px 6px", borderRadius: 4, background: T.bg2, color: T.white, border: `1px solid ${T.border}` }}>
                          /{tpl.atajo}
                        </span>
                      )}
                      <span style={{ fontSize: 10, fontWeight: 600, color: T.whiteDim }}>{tpl.categoria}</span>
                    </div>
                  </div>
                  <div style={{ fontSize: 12, color: T.whiteOff, lineHeight: 1.45, whiteSpace: "pre-wrap" }}>
                    {rendered}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </Modal>
  );
}

/**
 * Barra flotante de sugerencias cuando el vendedor escribe `/atajo` en la caja de texto.
 */
export function WhatsAppSlashBar({ inputValue, templates = [], context = {}, onPick }) {
  if (!inputValue || !inputValue.startsWith("/")) return null;
  const query = inputValue.slice(1).toLowerCase().trim();
  const matches = templates.filter(t => {
    if (!query) return true;
    return (
      String(t.atajo || "").toLowerCase().includes(query) ||
      String(t.titulo || "").toLowerCase().includes(query)
    );
  }).slice(0, 5);

  if (matches.length === 0) return null;

  return (
    <div
      style={{
        marginBottom: 8,
        background: T.bg1,
        border: `1px solid ${T.borderHi}`,
        borderRadius: 8,
        boxShadow: "0 8px 24px rgba(0,0,0,0.14)",
        overflow: "hidden",
        maxHeight: 210,
        overflowY: "auto"
      }}
    >
      <div style={{ padding: "5px 10px", fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em", borderBottom: `1px solid ${T.border}`, background: T.bg0 }}>
        Atajos de Plantillas ({matches.length})
      </div>
      {matches.map(tpl => {
        const rendered = renderWaTemplate(tpl.mensaje, context);
        return (
          <button
            key={tpl.id}
            type="button"
            onClick={() => onPick(rendered, tpl)}
            style={{
              width: "100%",
              textAlign: "left",
              padding: "8px 12px",
              border: "none",
              borderBottom: `1px solid ${T.border}`,
              background: "transparent",
              cursor: "pointer",
              display: "flex",
              flexDirection: "column",
              gap: 2,
              fontFamily: "inherit"
            }}
            onMouseEnter={e => { e.currentTarget.style.background = T.bg2; }}
            onMouseLeave={e => { e.currentTarget.style.background = "transparent"; }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {tpl.atajo && (
                <span style={{ fontSize: 11, fontFamily: "monospace", fontWeight: 700, color: T.white, background: T.bg2, border: `1px solid ${T.border}`, borderRadius: 4, padding: "1px 5px" }}>
                  /{tpl.atajo}
                </span>
              )}
              <span style={{ fontSize: 12, fontWeight: 600, color: T.white }}>{tpl.titulo}</span>
            </div>
            <div style={{ fontSize: 11.5, color: T.whiteDim, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {rendered}
            </div>
          </button>
        );
      })}
    </div>
  );
}

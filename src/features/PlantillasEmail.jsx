import { useState, useRef, useEffect } from "react";
import { T } from "../theme";
import { uid, TPL_CATS } from "../utils";
import { Btn, Inp, Sel, Campo, Vacio, EncabezadoSeccion, BuscadorBar, Ico } from "../components/ui";
import { sileo } from "../utils/sileo";
import { checkPlanLimit, getPlanLimitError } from "../utils/planes";

const stripHtml = (html = "") =>
  String(html).replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

const VARIABLES = [
  { key: "{nombre}", label: "Nombre" },
  { key: "{empresa}", label: "Empresa" },
  { key: "{titulo}", label: "Deal" },
  { key: "{valor}", label: "Monto" },
  { key: "{responsable}", label: "Responsable" }
];

const VisualEditor = ({ editorRef, html, onChange, onSelectionChange }) => {
  const isFocusedRef = useRef(false);

  useEffect(() => {
    if (editorRef.current && !isFocusedRef.current && editorRef.current.innerHTML !== (html || "")) {
      editorRef.current.innerHTML = html || "";
    }
  }, [html, editorRef]);

  return (
    <div
      ref={editorRef}
      contentEditable
      suppressContentEditableWarning
      onFocus={() => { isFocusedRef.current = true; }}
      onBlur={(e) => {
        isFocusedRef.current = false;
        onChange?.(e.currentTarget.innerHTML);
      }}
      onInput={(e) => {
        onChange?.(e.currentTarget.innerHTML);
        onSelectionChange?.();
      }}
      onKeyUp={onSelectionChange}
      onMouseUp={onSelectionChange}
      style={{
        outline: "none",
        minHeight: 380,
        padding: "24px 28px",
        background: "#ffffff",
        color: "#111111",
        fontSize: 13.5,
        lineHeight: 1.65,
        cursor: "text",
        fontFamily: "'Inter', sans-serif"
      }}
    />
  );
};

export const PlantillasEmail = ({ db, setDb, guardarEnSupa, eliminarDeSupa }) => {
  const [showForm, setShowForm] = useState(false);
  const [f, setF] = useState({ titulo: "", categoria: "prospectacion", asunto: "", cuerpo: "", tipo: "texto" });
  const [editorTab, setEditorTab] = useState("visual"); // 'visual' | 'html' | 'preview'
  const [activeStyles, setActiveStyles] = useState({});
  const [editando, setEditando] = useState(null);
  const [busqueda, setBusqueda] = useState("");
  const fileInputRef = useRef(null);
  const editorRef = useRef(null);

  const s = k => e => setF(p => ({ ...p, [k]: e.target.value }));

  const checkStyles = () => {
    if (editorTab !== "visual") return;
    try {
      setActiveStyles({
        bold: document.queryCommandState("bold"),
        italic: document.queryCommandState("italic"),
        underline: document.queryCommandState("underline"),
        strike: document.queryCommandState("strikeThrough"),
        "align-left": document.queryCommandState("justifyLeft"),
        "align-center": document.queryCommandState("justifyCenter"),
        "align-right": document.queryCommandState("justifyRight")
      });
    } catch {}
  };

  const insertVariable = (varStr) => {
    if (editorTab === "visual" && editorRef.current) {
      editorRef.current.focus();
      document.execCommand("insertText", false, varStr);
      setF(p => ({ ...p, cuerpo: editorRef.current.innerHTML }));
    } else {
      setF(p => ({ ...p, cuerpo: (p.cuerpo || "") + varStr }));
    }
  };

  const filtradas = (db.plantillasEmail || []).filter(p =>
    p && [p.nombre, p.titulo, p.asunto, p.cuerpo].some(v => v?.toLowerCase().includes(busqueda.toLowerCase()))
  );

  const abrirNueva = () => {
    if (!checkPlanLimit(db, "plantillas")) return sileo.error(getPlanLimitError("plantillas"));
    setEditando(null);
    setF({ titulo: "", categoria: "prospectacion", asunto: "", cuerpo: "", tipo: "texto" });
    setEditorTab("visual");
    setShowForm(true);
  };

  const abrirEditar = (p) => {
    const tp = p.vars?.tipo || "texto";
    setEditando(p);
    setF({
      titulo: p.nombre || p.titulo || "",
      categoria: p.categoria || "prospectacion",
      asunto: p.asunto || "",
      cuerpo: p.cuerpo || "",
      tipo: tp
    });
    setEditorTab(tp === "html" ? "html" : "visual");
    setShowForm(true);
  };

  const guardar = async () => {
    const cuerpoFinal = editorTab === "visual" && editorRef.current ? editorRef.current.innerHTML : f.cuerpo;
    if (!f.titulo.trim()) return sileo.error("Ingresa un nombre para la plantilla");
    if (!stripHtml(cuerpoFinal) && !cuerpoFinal.trim()) return sileo.error("Escribe el contenido del correo");

    const tipoFinal = editorTab === "html" ? "html" : "texto";
    const dataObj = {
      nombre: f.titulo.trim(),
      categoria: f.categoria || "prospectacion",
      asunto: f.asunto || "",
      cuerpo: cuerpoFinal,
      vars: { tipo: tipoFinal }
    };

    const isEdit = !!editando;
    const registro = isEdit
      ? { ...editando, ...dataObj }
      : { ...dataObj, id: "tpl" + uid() };
    delete registro.creador;
    delete registro.titulo;

    setDb(d => ({
      ...d,
      plantillasEmail: isEdit
        ? (d.plantillasEmail || []).map(p => p.id === registro.id ? registro : p)
        : [registro, ...(d.plantillasEmail || [])]
    }));
    setShowForm(false);
    setEditando(null);

    const { error } = await guardarEnSupa("plantillasEmail", registro);
    if (!error) sileo.success(isEdit ? "Plantilla actualizada" : "Plantilla guardada");
  };

  const eliminar = async id => {
    if (!confirm("¿Eliminar plantilla?")) return;
    setDb(d => ({ ...d, plantillasEmail: (d.plantillasEmail || []).filter(p => p.id !== id) }));
    await eliminarDeSupa("plantillasEmail", id);
    sileo.success("Plantilla eliminada");
  };

  const handleUploadHtml = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      setF(p => ({ ...p, cuerpo: ev.target.result, tipo: "html" }));
      setEditorTab("html");
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const toolBtnStyle = (active) => ({
    width: 28,
    height: 28,
    borderRadius: 5,
    border: `1px solid ${active ? T.teal : "transparent"}`,
    background: active ? T.teal : "transparent",
    color: active ? T.btnText : T.whiteOff,
    cursor: "pointer",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center"
  });

  if (showForm) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {/* CABECERA PÁGINA COMPLETA */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingBottom: 12, borderBottom: `1px solid ${T.border}` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Btn variant="secundario" size="sm" onClick={() => { setShowForm(false); setEditando(null); }}>
              <Ico k="arrow" size={13} style={{ transform: "rotate(180deg)" }} /> Volver
            </Btn>
            <div>
              <div style={{ fontSize: 10.5, color: T.whiteDim, fontWeight: 500 }}>Plantillas de Correo / {editando ? "Editar" : "Nueva"}</div>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: T.white, letterSpacing: "-0.02em" }}>
                {f.titulo.trim() || (editando ? "Editar Plantilla" : "Nueva Plantilla de Correo")}
              </h2>
            </div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <Btn variant="secundario" size="sm" onClick={() => { setShowForm(false); setEditando(null); }}>Descartar</Btn>
            <Btn variant="primario" size="sm" onClick={guardar}>Guardar Plantilla</Btn>
          </div>
        </div>

        {/* DATOS DE LA PLANTILLA */}
        <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="crm-grid-3-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.2fr 1.4fr 0.8fr", gap: 12 }}>
            <Campo label="Nombre interno *">
              <Inp value={f.titulo} onChange={s("titulo")} placeholder="Ej. Seguimiento Propuesta B2B" />
            </Campo>
            <Campo label="Asunto del correo">
              <Inp value={f.asunto} onChange={s("asunto")} placeholder="Ej. Propuesta comercial para {empresa}" />
            </Campo>
            <Campo label="Categoría">
              <Sel value={f.categoria} onChange={s("categoria")}>
                {Object.entries(TPL_CATS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </Sel>
            </Campo>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".04em" }}>Insertar variable:</span>
            {VARIABLES.map(v => (
              <button
                key={v.key}
                type="button"
                onClick={() => insertVariable(v.key)}
                style={{ padding: "3px 9px", borderRadius: 5, border: `1px solid ${T.border}`, background: T.bg0, color: T.white, fontSize: 11.5, fontFamily: "monospace", cursor: "pointer" }}
                onMouseEnter={e => e.currentTarget.style.borderColor = T.teal}
                onMouseLeave={e => e.currentTarget.style.borderColor = T.border}
              >
                {v.key}
              </button>
            ))}
          </div>
        </div>

        {/* EDITOR CORPORATIVO */}
        <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, overflow: "hidden" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "8px 12px", background: T.bg0, borderBottom: `1px solid ${T.border}`, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              {/* MODO */}
              <div style={{ display: "flex", background: T.bg2, borderRadius: 6, padding: 2, border: `1px solid ${T.border}` }}>
                {[["visual", "Visual"], ["html", "HTML"], ["preview", "Vista previa"]].map(([k, lbl]) => {
                  const act = editorTab === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => {
                        setEditorTab(k);
                        if (k === "html") setF(p => ({ ...p, tipo: "html" }));
                        if (k === "visual") setF(p => ({ ...p, tipo: "texto" }));
                      }}
                      style={{
                        padding: "4px 10px", borderRadius: 4, border: "none",
                        background: act ? T.bg1 : "transparent",
                        color: act ? T.white : T.whiteDim,
                        fontSize: 11.5, fontWeight: act ? 600 : 500, cursor: "pointer",
                        boxShadow: act ? "0 1px 2px rgba(0,0,0,0.06)" : "none"
                      }}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </div>

              {/* HERRAMIENTAS DE FORMATO (SOLO EN VISUAL) */}
              {editorTab === "visual" && (
                <div style={{ display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
                  <div style={{ width: 1, height: 18, background: T.border, margin: "0 4px" }} />
                  {[
                    { k: "bold", cmd: "bold" },
                    { k: "italic", cmd: "italic" },
                    { k: "underline", cmd: "underline" },
                    { k: "strike", cmd: "strikeThrough" },
                    { k: "eraser", cmd: "removeFormat" }
                  ].map(b => (
                    <button key={b.k} type="button" onMouseDown={e => e.preventDefault()} onClick={() => { document.execCommand(b.cmd, false, null); checkStyles(); }} style={toolBtnStyle(activeStyles[b.k])}>
                      <Ico k={b.k} size={13} />
                    </button>
                  ))}

                  <div style={{ width: 1, height: 18, background: T.border, margin: "0 4px" }} />
                  {[
                    { k: "align-left", cmd: "justifyLeft" },
                    { k: "align-center", cmd: "justifyCenter" },
                    { k: "align-right", cmd: "justifyRight" }
                  ].map(b => (
                    <button key={b.k} type="button" onMouseDown={e => e.preventDefault()} onClick={() => { document.execCommand(b.cmd, false, null); checkStyles(); }} style={toolBtnStyle(activeStyles[b.k])}>
                      <Ico k={b.k} size={13} />
                    </button>
                  ))}

                  <div style={{ width: 1, height: 18, background: T.border, margin: "0 4px" }} />
                  <select
                    onMouseDown={e => e.stopPropagation()}
                    onChange={(e) => document.execCommand("fontName", false, e.target.value)}
                    style={{ height: 28, padding: "0 7px", borderRadius: 5, border: `1px solid ${T.border}`, background: T.bg1, color: T.white, fontSize: 11.5, outline: "none", cursor: "pointer" }}
                  >
                    <option value="Inter, Arial, sans-serif">Sans-serif</option>
                    <option value="Arial">Arial</option>
                    <option value="Georgia">Georgia</option>
                    <option value="Courier New">Monospace</option>
                  </select>

                  <label title="Color de texto" style={{ width: 28, height: 28, borderRadius: 5, border: `1px solid ${T.border}`, background: T.bg1, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", position: "relative", overflow: "hidden" }}>
                    <span style={{ fontSize: 11.5, fontWeight: 700, color: T.white }}>A</span>
                    <input type="color" onChange={(e) => document.execCommand("foreColor", false, e.target.value)} style={{ position: "absolute", opacity: 0, inset: 0, cursor: "pointer" }} />
                  </label>

                  <div style={{ width: 1, height: 18, background: T.border, margin: "0 4px" }} />
                  {[
                    { k: "list", cmd: "insertUnorderedList" },
                    { k: "link", cmd: "createLink", prompt: "Ingresa la URL:" },
                    { k: "image", cmd: "insertImage", prompt: "URL de la imagen:" },
                    { k: "table", cmd: "insertHTML", val: `<table style="width:100%; border-collapse:collapse; margin:12px 0; border:1px solid #e4e4e7;"><tr><td style="border:1px solid #e4e4e7; padding:8px;">Concepto</td><td style="border:1px solid #e4e4e7; padding:8px;">Detalle</td></tr><tr><td style="border:1px solid #e4e4e7; padding:8px;">—</td><td style="border:1px solid #e4e4e7; padding:8px;">—</td></tr></table><p><br></p>` },
                    { k: "quote", cmd: "insertHTML", val: `<blockquote style="border-left:3px solid #111111; padding:8px 14px; margin:12px 0; color:#52525b; background:#fafafa;">Cita o nota destacada</blockquote><p><br></p>` }
                  ].map(b => (
                    <button
                      key={b.k}
                      type="button"
                      onMouseDown={e => e.preventDefault()}
                      onClick={() => {
                        let val = b.val || null;
                        if (b.prompt) val = prompt(b.prompt);
                        if (val || !b.prompt) {
                          document.execCommand(b.cmd, false, val);
                          if (editorRef.current) setF(p => ({ ...p, cuerpo: editorRef.current.innerHTML }));
                        }
                      }}
                      style={toolBtnStyle(false)}
                    >
                      <Ico k={b.k} size={13} />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              {editorTab === "html" && (
                <Btn variant="secundario" size="sm" onClick={() => fileInputRef.current?.click()} style={{ height: 28, fontSize: 11.5 }}>
                  <Ico k="upload" size={12} /> Importar .html
                </Btn>
              )}
            </div>
          </div>

          {editorTab === "html" ? (
            <textarea
              value={f.cuerpo}
              onChange={s("cuerpo")}
              style={{ width: "100%", height: 420, background: T.bg0, border: "none", color: T.white, padding: "18px 20px", fontSize: 12.5, outline: "none", resize: "vertical", lineHeight: 1.6, fontFamily: "monospace", boxSizing: "border-box" }}
              placeholder="Escribe o pega aquí tu código HTML..."
            />
          ) : editorTab === "preview" ? (
            <div style={{ background: "#ffffff", minHeight: 420, padding: "24px 28px" }}>
              <div style={{ paddingBottom: 12, marginBottom: 16, borderBottom: "1px solid #e4e4e7", fontSize: 12.5, color: "#52525b" }}>
                <strong style={{ color: "#111111" }}>Asunto:</strong> {f.asunto || "(Sin asunto)"}
              </div>
              {f.tipo === "html" ? (
                <iframe title="Preview" srcDoc={f.cuerpo} style={{ width: "100%", height: 380, border: "none" }} />
              ) : (
                <div style={{ color: "#111111", fontSize: 13.5, lineHeight: 1.65 }} dangerouslySetInnerHTML={{ __html: f.cuerpo || "<span style='color:#9ca3af'>Sin contenido todavía.</span>" }} />
              )}
            </div>
          ) : (
            <div style={{ width: "100%", minHeight: 420, maxHeight: 520, background: "#ffffff", overflowY: "auto" }}>
              <VisualEditor
                editorRef={editorRef}
                html={f.cuerpo}
                onChange={(html) => setF(p => ({ ...p, cuerpo: html }))}
                onSelectionChange={checkStyles}
              />
            </div>
          )}
          <input type="file" hidden ref={fileInputRef} accept=".html,.htm" onChange={handleUploadHtml} />
        </div>
      </div>
    );
  }

  return (
    <div>
      <EncabezadoSeccion
        title="Plantillas de Correo"
        sub={`${filtradas.length} plantillas listas para usar`}
        actions={
          <Btn size="sm" onClick={abrirNueva}>
            <Ico k="plus" size={13} /> Nueva Plantilla
          </Btn>
        }
      />

      <div style={{ marginBottom: 16, maxWidth: 420 }}>
        <BuscadorBar value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar plantillas por nombre o asunto..." />
      </div>

      {filtradas.length === 0 ? (
        <Vacio text="No hay plantillas creadas todavía." />
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 12 }}>
          {filtradas.map(p => {
            const catLabel = TPL_CATS[p.categoria]?.label || p.categoria || "General";
            const previewText = stripHtml(p.cuerpo) || "Sin contenido";
            return (
              <div
                key={p.id}
                style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 10, transition: "border-color .15s" }}
                onMouseEnter={e => e.currentTarget.style.borderColor = T.teal}
                onMouseLeave={e => e.currentTarget.style.borderColor = T.border}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <div style={{ display: "flex", gap: 6 }}>
                    <span style={{ fontSize: 10, fontWeight: 600, color: T.whiteDim, background: T.bg2, border: `1px solid ${T.border}`, padding: "2px 7px", borderRadius: 4, textTransform: "uppercase", letterSpacing: ".04em" }}>{catLabel}</span>
                    <span style={{ fontSize: 10, fontWeight: 600, color: T.whiteFade, background: T.bg0, border: `1px solid ${T.border}`, padding: "2px 6px", borderRadius: 4 }}>{p.vars?.tipo === "html" ? "HTML" : "VISUAL"}</span>
                  </div>
                  <div style={{ display: "flex", gap: 4 }}>
                    <button onClick={() => abrirEditar(p)} title="Editar" style={{ width: 26, height: 26, borderRadius: 5, border: `1px solid ${T.border}`, background: T.bg0, color: T.whiteDim, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <Ico k="edit" size={12} />
                    </button>
                    <button onClick={() => eliminar(p.id)} title="Eliminar" style={{ width: 26, height: 26, borderRadius: 5, border: `1px solid ${T.border}`, background: T.bg0, color: T.red, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <Ico k="trash" size={12} />
                    </button>
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: 14, fontWeight: 600, color: T.white, marginBottom: 3 }}>{p.nombre}</div>
                  <div style={{ fontSize: 12, color: T.whiteDim }}>Asunto: <span style={{ color: T.whiteOff, fontWeight: 500 }}>{p.asunto || "—"}</span></div>
                </div>

                <div style={{ background: T.bg0, borderRadius: 6, border: `1px solid ${T.border}`, padding: "10px 12px", fontSize: 12, color: T.whiteDim, lineHeight: 1.5, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical" }}>
                  {previewText}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

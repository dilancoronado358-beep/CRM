import { useState, useEffect } from "react";
import { T } from "../theme";
import { uid, money, fdate, ESTADO_CFG } from "../utils";
import { Av, Chip, Btn, Inp, Sel, Campo, Modal, Tarjeta, CabeceraTabla, FilaTabla, Celda, Barra, AnilloScore, BuscadorBar, Vacio, EncabezadoSeccion, ControlSegmentado, Ico, MenuDatos } from "../components/ui";
import { BulkImport } from "../components/BulkImport";
import { detectDuplicateGroups } from "./DataHygiene";
import { sileo } from "../utils/sileo";
import { exportToExcel } from "../utils/export";
import { checkPlanLimit, getPlanLimitError } from "../utils/planes";

const FormContacto = ({ init = {}, empresas = [], onCrearEmpresa, onGuardar, onCancelar }) => {
  const [f, setF] = useState({
    nombre: init.nombre || "",
    email: init.email || "",
    telefono: init.telefono || "",
    empresa: init.empresa || "",
    cargo: init.cargo || "",
    estado: init.estado || "lead",
    fuente: init.fuente || "WhatsApp",
    valor: init.valor ?? 0,
    score: init.score ?? 50,
    etiquetas: Array.isArray(init.etiquetas) ? init.etiquetas.join(", ") : (init.etiquetas || ""),
    notas: init.notas || ""
  });
  const [creandoEmp, setCreandoEmp] = useState(false);
  const [nuevaEmpNombre, setNuevaEmpNombre] = useState("");
  const [guardandoEmp, setGuardandoEmp] = useState(false);

  const s = k => e => setF(p => ({ ...p, [k]: e.target.value }));

  const nombresEmpresas = Array.from(
    new Set([
      ...(empresas || []).map(e => e.nombre).filter(Boolean),
      ...(f.empresa ? [f.empresa] : [])
    ])
  );

  const handleAgregarEmpresa = async () => {
    const nom = nuevaEmpNombre.trim();
    if (!nom) return;
    setGuardandoEmp(true);
    try {
      await onCrearEmpresa(nom);
      setF(p => ({ ...p, empresa: nom }));
      setNuevaEmpNombre("");
      setCreandoEmp(false);
    } finally {
      setGuardandoEmp(false);
    }
  };

  return (
    <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
      <Campo label="Nombre completo *"><Inp value={f.nombre} onChange={s("nombre")} placeholder="Ana García" /></Campo>
      <Campo label="Email"><Inp value={f.email} onChange={s("email")} placeholder="ana@empresa.com" /></Campo>
      <Campo label="Teléfono"><Inp value={f.telefono} onChange={s("telefono")} placeholder="+593 99 123 4567" /></Campo>
      <Campo label="Empresa">
        {!creandoEmp ? (
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <div style={{ flex: 1 }}>
              <Sel value={f.empresa} onChange={s("empresa")}>
                <option value="">— Sin empresa —</option>
                {nombresEmpresas.map(nom => (
                  <option key={nom} value={nom}>{nom}</option>
                ))}
              </Sel>
            </div>
            <Btn
              variant="secundario"
              size="sm"
              onClick={() => setCreandoEmp(true)}
              style={{ height: 34, padding: "0 10px", flexShrink: 0 }}
              title="Crear nueva empresa"
            >
              <Ico k="plus" size={12} /> Nueva
            </Btn>
          </div>
        ) : (
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <Inp
              value={nuevaEmpNombre}
              onChange={e => setNuevaEmpNombre(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); handleAgregarEmpresa(); } }}
              placeholder="Nombre de la nueva empresa..."
              style={{ flex: 1 }}
            />
            <Btn variant="primario" size="sm" onClick={handleAgregarEmpresa} disabled={guardandoEmp || !nuevaEmpNombre.trim()} style={{ height: 34, padding: "0 10px", flexShrink: 0 }}>
              {guardandoEmp ? "..." : "Crear"}
            </Btn>
            <Btn variant="secundario" size="sm" onClick={() => { setCreandoEmp(false); setNuevaEmpNombre(""); }} style={{ height: 34, padding: "0 8px", flexShrink: 0 }}>
              <Ico k="x" size={12} />
            </Btn>
          </div>
        )}
      </Campo>
      <Campo label="Cargo"><Inp value={f.cargo} onChange={s("cargo")} placeholder="CEO, Dir. Marketing..." /></Campo>
      <Campo label="Estado">
        <Sel value={f.estado} onChange={s("estado")}>
          <option value="lead">Lead</option>
          <option value="prospecto">Prospecto</option>
          <option value="cliente">Cliente</option>
          <option value="inactivo">Inactivo</option>
        </Sel>
      </Campo>
      <Campo label="Valor potencial ($)"><Inp type="number" value={f.valor} onChange={s("valor")} /></Campo>
      <Campo label="Lead Score (0-100)"><Inp type="number" value={f.score} onChange={s("score")} /></Campo>
      <Campo label="Fuente">
        <Sel value={f.fuente} onChange={s("fuente")}>
          <option value="WhatsApp">WhatsApp</option>
          <option value="Web">Web</option>
          <option value="LinkedIn">LinkedIn</option>
          <option value="Referido">Referido</option>
          <option value="Evento">Evento</option>
          <option value="Llamada fría">Llamada fría</option>
          <option value="Email">Email</option>
          <option value="Otro">Otro</option>
        </Sel>
      </Campo>
      <Campo label="Etiquetas (separadas por coma)"><Inp value={f.etiquetas} onChange={s("etiquetas")} placeholder="vip, tech, startup" /></Campo>
      <Campo label="Notas" col={2}><Inp value={f.notas} onChange={s("notas")} rows={3} placeholder="Observaciones..." /></Campo>
      <div style={{ gridColumn: "span 2", display: "flex", gap: 10, justifyContent: "flex-end", paddingTop: 12, borderTop: `1px solid ${T.border}` }}>
        <Btn variant="secundario" size="sm" onClick={onCancelar}>Cancelar</Btn>
        <Btn variant="primario" size="sm" onClick={() => {
          if (!f.nombre.trim()) return;
          onGuardar({
            ...f,
            valor: +f.valor || 0,
            score: +f.score || 0,
            etiquetas: f.etiquetas.split(",").map(t => t.trim()).filter(Boolean),
            avatar: f.nombre.split(" ").filter(Boolean).map(w => w[0]).join("").slice(0, 2).toUpperCase()
          });
        }}>Guardar Contacto</Btn>
      </div>
    </div>
  );
};

export const Contactos = ({ db, setDb, guardarEnSupa, eliminarDeSupa, focusContactoId, setFocusContactoId, setModulo }) => {
  const [busqueda, setBusqueda] = useState("");
  const [estadoF, setEstadoF] = useState("todos");
  const [vista, setVista] = useState("tabla");
  const [showForm, setShowForm] = useState(false);
  const [editando, setEditando] = useState(null);
  const [detalle, setDetalle] = useState(null);
  const [showImport, setShowImport] = useState(false);
  const [seleccionados, setSeleccionados] = useState(new Set());
  
  // Soporte para Navegación Profunda (Deep Linking)
  useEffect(() => {
    if (focusContactoId && db.contactos?.length > 0) {
      const c = db.contactos.find(x => x.id === focusContactoId);
      if (c) {
        setDetalle(c);
        setFocusContactoId(null);
      }
    }
  }, [focusContactoId, db.contactos]);

  const filtrados = db.contactos.filter(c =>
    (estadoF === "todos" || c.estado === estadoF) &&
    [c.nombre, c.email, c.empresa, c.cargo].some(v => v?.toLowerCase().includes(busqueda.toLowerCase()))
  );

  const crearEmpresaRapida = async (nombre) => {
    const yaExiste = (db.empresas || []).find(e => e.nombre?.toLowerCase() === nombre.toLowerCase());
    if (yaExiste) return yaExiste;
    const nueva = {
      id: "co" + uid(),
      nombre,
      industria: "Servicios",
      tamaño: "1-10",
      sitio: "",
      ingresos: "",
      ciudad: "",
      color: "#111111",
      logo: nombre.split(" ").filter(Boolean).map(w => w[0]).join("").slice(0, 2).toUpperCase(),
      contactos: [],
      deals: []
    };
    setDb(d => ({ ...d, empresas: [nueva, ...(d.empresas || [])] }));
    await guardarEnSupa("empresas", nueva);
    sileo.success(`Empresa "${nombre}" creada y vinculada`);
    return nueva;
  };

  const guardar = async (form) => {
    const isEdit = !!editando;
    const registro = isEdit
      ? { ...editando, ...form }
      : { ...form, id: "c" + uid(), color: "#111111", creado: new Date().toISOString().slice(0, 10), ultimo_contacto: new Date().toISOString().slice(0, 10) };

    setDb(d => ({
      ...d,
      contactos: isEdit
        ? (d.contactos || []).map(c => c.id === registro.id ? registro : c)
        : [registro, ...(d.contactos || [])]
    }));
    setShowForm(false);
    setEditando(null);

    const res = await guardarEnSupa("contactos", registro);
    if (!res?.error) {
      sileo.success(isEdit ? "Contacto actualizado" : "Contacto creado");
    }
  };

  const eliminar = async (id) => {
    if (!confirm("¿Eliminar contacto?")) return;
    setDb(d => ({ ...d, contactos: d.contactos.filter(c => c.id !== id) }));
    await eliminarDeSupa("contactos", id);
    setSeleccionados(prev => { const n = new Set(prev); n.delete(id); return n; });
  };

  const eliminarSeleccionados = async () => {
    if (!confirm(`¿Estás seguro de eliminar los ${seleccionados.size} contactos seleccionados de forma permanente?`)) return;
    const arrayIds = Array.from(seleccionados);
    setDb(d => ({ ...d, contactos: d.contactos.filter(c => !seleccionados.has(c.id)) }));
    setSeleccionados(new Set());
    
    // Eliminación asíncrona múltiple de Supabase
    Promise.all(arrayIds.map(idStr => eliminarDeSupa("contactos", idStr))).then(() => {
      sileo.success(`${arrayIds.length} contactos eliminados correctamente.`);
    }).catch(e => {
      console.error(e);
      sileo.error("Ocurrió un error al eliminar algunos contactos de la base de datos.");
    });
  };

  const handleSelectAll = (e) => {
    if (e.target.checked) setSeleccionados(new Set(filtrados.map(c => c.id)));
    else setSeleccionados(new Set());
  };

  const handleSelect = (id, checked) => {
    const next = new Set(seleccionados);
    if (checked) next.add(id); else next.delete(id);
    setSeleccionados(next);
  };

  const handleBulkImport = async (data, meta = {}) => {
    const colores = [T.teal, T.green, T.amber, "#8B5CF6", "#EC4899", "#3B82F6"];
    const hoy = new Date().toISOString().slice(0, 10);
    const nuevosContactos = data.map(item => {
      const nombre = String(item.nombre || item.name || "Sin Nombre").trim();
      return {
        id: "c" + uid(),
        nombre,
        email: String(item.email || item.correo || "").trim(),
        telefono: String(item.telefono || item.phone || "").trim(),
        empresa: String(item.empresa || item.company || "").trim(),
        cargo: String(item.cargo || item.role || "").trim(),
        estado: String(item.estado || item.status || "lead").toLowerCase(),
        fuente: String(item.fuente || item.source || "Excel").trim(),
        valor: Number(item.valor || item.value || 0),
        score: Number(item.score || 50),
        etiquetas: String(item.etiquetas || item.tags || "").split(",").map(t => t.trim()).filter(Boolean),
        notas: String(item.notas || item.notes || "").trim(),
        creado: hoy,
        ultimo_contacto: hoy,
        color: colores[Math.floor(Math.random() * colores.length)],
        avatar: nombre.split(" ").filter(Boolean).map(w => w[0]).join("").slice(0, 2).toUpperCase() || "CT"
      };
    });

    setDb(d => ({ ...d, contactos: [...nuevosContactos, ...d.contactos] }));
    await guardarEnSupa("contactos", nuevosContactos);

    if (meta?.createDeals && meta?.pipeline_id) {
      const nuevosDeals = nuevosContactos.map(c => ({
        id: "d" + uid(),
        titulo: c.empresa ? `${c.empresa} — ${c.nombre}` : c.nombre,
        contacto_id: c.id,
        pipeline_id: meta.pipeline_id,
        etapa_id: meta.etapa_id || "",
        valor: Number(c.valor) || 0,
        prob: 20,
        responsable: db.usuario?.name || "",
        etiquetas: ["excel"],
        notas: c.notas || "Importado desde Excel",
        creado: hoy,
        custom_fields: { fuente: c.fuente || "Excel" }
      }));
      setDb(d => ({ ...d, deals: [...nuevosDeals, ...(d.deals || [])] }));
      await guardarEnSupa("deals", nuevosDeals);
    }

    const dupNote = meta?.skippedDuplicates > 0 ? ` (${meta.skippedDuplicates} duplicados omitidos)` : "";
    sileo.success(`${nuevosContactos.length} contactos importados${meta?.createDeals ? " + creados en Pipeline" : ""}${dupNote}`);
  };

  const handleExport = () => {
    const data = (filtrados || []).map(c => ({
      Nombre: c.nombre || "Sin nombre",
      Email: c.email || "N/A",
      Teléfono: c.telefono || "N/A",
      Empresa: c.empresa || "N/A",
      Cargo: c.cargo || "N/A",
      Estado: c.estado || "N/A",
      Fuente: c.fuente || "N/A",
      Valor: c.valor || 0,
      Score: c.score || 0,
      Etiquetas: Array.isArray(c.etiquetas) ? c.etiquetas.join(", ") : "",
      Notas: c.notas || "",
      Creado: c.creado || "N/A",
      "Último Contacto": c.ultimo_contacto || "N/A"
    }));
    exportToExcel(data, "contactos", "Contactos");
  };

  if (showForm) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, paddingBottom: 12, borderBottom: `1px solid ${T.border}` }}>
          <Btn variant="secundario" size="sm" onClick={() => { setShowForm(false); setEditando(null); }}>
            <Ico k="arrow" size={13} style={{ transform: "rotate(180deg)" }} /> Volver
          </Btn>
          <div>
            <div style={{ fontSize: 10.5, color: T.whiteDim, fontWeight: 500 }}>Directorio de Contactos / {editando ? "Editar" : "Nuevo"}</div>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: T.white, letterSpacing: "-0.02em" }}>{editando ? editando.nombre : "Nuevo Contacto"}</h2>
          </div>
        </div>
        <Tarjeta style={{ maxWidth: 740, padding: 18 }}>
          <FormContacto
            init={editando || {}}
            empresas={db.empresas || []}
            onCrearEmpresa={crearEmpresaRapida}
            onGuardar={guardar}
            onCancelar={() => { setShowForm(false); setEditando(null); }}
          />
        </Tarjeta>
      </div>
    );
  }

  if (detalle) {
    const cActual = db.contactos?.find(c => c.id === detalle.id) || detalle;
    const ec = ESTADO_CFG[cActual.estado] || ESTADO_CFG.lead;
    const dealsContacto = (db.deals || []).filter(d => d.contacto_id === cActual.id);
    const tareasContacto = (db.tareas || []).filter(t => t.contacto_id === cActual.id);
    const subtitulo = [cActual.cargo, cActual.empresa].filter(Boolean).join(" · ");
    const iniciales = (cActual.avatar || cActual.nombre?.split(" ").filter(Boolean).map(w => w[0]).join("").slice(0, 2) || "CT").toUpperCase();

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {/* CABECERA */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10, paddingBottom: 12, borderBottom: `1px solid ${T.border}` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Btn variant="secundario" size="sm" onClick={() => setDetalle(null)}>
              <Ico k="arrow" size={13} style={{ transform: "rotate(180deg)" }} /> Volver
            </Btn>
            <div>
              <div style={{ fontSize: 10.5, color: T.whiteDim, fontWeight: 500 }}>Contactos / Perfil del Cliente</div>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: T.white, letterSpacing: "-0.02em" }}>{cActual.nombre}</h2>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Btn variant="secundario" size="sm" onClick={async () => { await eliminar(cActual.id); setDetalle(null); }} style={{ color: T.red }}>
              <Ico k="trash" size={13} /> Eliminar
            </Btn>
            <Btn variant="primario" size="sm" onClick={() => { setEditando(cActual); setDetalle(null); setShowForm(true); }}>
              <Ico k="edit" size={13} /> Editar Contacto
            </Btn>
          </div>
        </div>

        {/* TARJETA RESUMEN EJECUTIVA */}
        <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, padding: "16px 20px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 20, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, minWidth: 0 }}>
            <div style={{ width: 46, height: 46, borderRadius: 8, background: T.bg2, border: `1px solid ${T.borderHi}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 700, color: T.white, flexShrink: 0 }}>
              {iniciales}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontSize: 16, fontWeight: 700, color: T.white }}>{cActual.nombre}</span>
                <Chip label={ec.label} color={ec.color} bg={ec.bg} />
              </div>
              {subtitulo && <div style={{ fontSize: 12.5, color: T.whiteDim, marginTop: 2 }}>{subtitulo}</div>}
              {(cActual.etiquetas || []).length > 0 && (
                <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginTop: 6 }}>
                  {cActual.etiquetas.map(tag => (
                    <span key={tag} style={{ fontSize: 10.5, fontWeight: 600, color: T.whiteDim, background: T.bg2, border: `1px solid ${T.border}`, borderRadius: 4, padding: "1px 7px", textTransform: "uppercase", letterSpacing: ".03em" }}>
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 10.5, color: T.whiteDim, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".04em" }}>Valor Potencial</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: T.white, fontVariantNumeric: "tabular-nums" }}>{money(cActual.valor || 0)}</div>
            </div>
            <div style={{ width: 1, height: 30, background: T.border }} />
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 10.5, color: T.whiteDim, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".04em" }}>Calificación</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: T.white, fontVariantNumeric: "tabular-nums" }}>{cActual.score || 0}<span style={{ fontSize: 12, fontWeight: 500, color: T.whiteDim }}>/100</span></div>
            </div>
            <div style={{ width: 1, height: 30, background: T.border }} />
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 10.5, color: T.whiteDim, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".04em" }}>Oportunidades</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: T.white, fontVariantNumeric: "tabular-nums" }}>{dealsContacto.length}</div>
            </div>
          </div>
        </div>

        {/* DETALLE EN 2 COLUMNAS */}
        <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1.2fr", gap: 14, alignItems: "start" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, padding: "14px 16px" }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: T.white, textTransform: "uppercase", letterSpacing: ".05em", paddingBottom: 9, marginBottom: 4, borderBottom: `1px solid ${T.border}` }}>
                Información de Contacto
              </div>
              {[
                ["phone", "Teléfono", cActual.telefono],
                ["mail", "Correo electrónico", cActual.email],
                ["building", "Empresa", cActual.empresa],
                ["user", "Cargo", cActual.cargo],
                ["star", "Fuente", cActual.fuente],
                ["calendar", "Fecha de registro", fdate(cActual.creado)],
                ["clock", "Último contacto", fdate(cActual.ultimo_contacto)]
              ].map(([icon, lbl, val], idx, arr) => (
                <div key={lbl} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "9px 0", borderBottom: idx < arr.length - 1 ? `1px solid ${T.border}` : "none", gap: 12 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: T.whiteDim }}>
                    <Ico k={icon} size={13} style={{ color: T.whiteFade }} />
                    <span>{lbl}</span>
                  </div>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: val ? T.white : T.whiteFade, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                    {val || "—"}
                  </div>
                </div>
              ))}
            </div>

            <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, padding: "14px 16px" }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: T.white, textTransform: "uppercase", letterSpacing: ".05em", paddingBottom: 9, marginBottom: 10, borderBottom: `1px solid ${T.border}` }}>
                Notas
              </div>
              <div style={{ fontSize: 12.5, color: cActual.notas ? T.whiteOff : T.whiteDim, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
                {cActual.notas || "Sin notas registradas para este contacto."}
              </div>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, padding: "14px 16px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingBottom: 9, marginBottom: 10, borderBottom: `1px solid ${T.border}` }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: T.white, textTransform: "uppercase", letterSpacing: ".05em" }}>Oportunidades Asociadas</span>
                <span style={{ fontSize: 11, fontWeight: 600, color: T.whiteDim }}>{dealsContacto.length}</span>
              </div>
              {dealsContacto.length === 0 ? (
                <div style={{ fontSize: 12, color: T.whiteDim, padding: "12px 0" }}>No hay oportunidades vinculadas a este contacto.</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {dealsContacto.map(d => {
                    const pl = (db.pipelines || []).find(p => p.id === d.pipeline_id);
                    const et = pl?.etapas?.find(e => e.id === d.etapa_id);
                    return (
                      <div key={d.id} style={{ padding: "10px 12px", background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 600, color: T.white }}>{d.titulo}</div>
                          <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 2 }}>
                            {pl?.nombre || "Pipeline"}{et ? ` · ${et.nombre}` : ""}
                          </div>
                        </div>
                        <div style={{ textAlign: "right", flexShrink: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 700, color: T.white, fontVariantNumeric: "tabular-nums" }}>{money(d.valor || 0)}</div>
                          <div style={{ fontSize: 10.5, color: T.whiteFade }}>{fdate(d.creado)}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, padding: "14px 16px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingBottom: 9, marginBottom: 10, borderBottom: `1px solid ${T.border}` }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: T.white, textTransform: "uppercase", letterSpacing: ".05em" }}>Tareas Relacionadas</span>
                <span style={{ fontSize: 11, fontWeight: 600, color: T.whiteDim }}>{tareasContacto.length}</span>
              </div>
              {tareasContacto.length === 0 ? (
                <div style={{ fontSize: 12, color: T.whiteDim, padding: "12px 0" }}>No hay tareas registradas para este contacto.</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {tareasContacto.map(t => (
                    <div key={t.id} style={{ padding: "8px 10px", background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontSize: 12.5, fontWeight: 500, color: T.white }}>{t.titulo}</span>
                      <span style={{ fontSize: 11, color: T.whiteDim }}>{t.vencimiento ? fdate(t.vencimiento) : t.estado}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <EncabezadoSeccion title="Contactos" sub={`${db.contactos.length} contactos en total`}
        actions={
          <div style={{ display: "flex", gap: 12 }}>
            {seleccionados.size > 0 && (
              <Btn variant="peligro" onClick={eliminarSeleccionados}>
                <Ico k="trash" size={14} /> Eliminar ({seleccionados.size})
              </Btn>
            )}
            {(() => {
              const dupCount = detectDuplicateGroups(db.contactos || []).length;
              if (dupCount === 0 || !setModulo) return null;
              return (
                <Btn variant="secundario" size="sm" onClick={() => setModulo("hygiene")} style={{ color: T.amber, borderColor: T.amber }}>
                  <Ico k="alert" size={13} /> Duplicados ({dupCount})
                </Btn>
              );
            })()}
            <MenuDatos onImport={() => {
              if(!checkPlanLimit(db, "contactos")) return sileo.error(getPlanLimitError("contactos"));
              setShowImport(true);
            }} onExport={handleExport} />
            <Btn onClick={() => { 
              if(!checkPlanLimit(db, "contactos")) return sileo.error(getPlanLimitError("contactos"));
              setEditando(null); setShowForm(true); 
            }}><Ico k="plus" size={14} />Nuevo Contacto</Btn>
          </div>
        } />

      <div style={{ display: "flex", gap: 6, marginBottom: 16, flexWrap: "wrap" }}>
        {[["todos", "Todos"], ["cliente", "Clientes"], ["lead", "Leads"], ["prospecto", "Prospectos"], ["inactivo", "Inactivos"]].map(([k, label]) => (
          <button key={k} onClick={() => setEstadoF(k)}
            style={{ padding: "5px 12px", borderRadius: 6, border: `1px solid ${estadoF === k ? T.teal : T.border}`, background: estadoF === k ? T.teal : T.bg1, color: estadoF === k ? T.btnText : T.whiteOff, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", transition: "all .15s" }}
            onMouseEnter={e => { if (estadoF !== k) e.currentTarget.style.background = T.bg2; }}
            onMouseLeave={e => { if (estadoF !== k) e.currentTarget.style.background = T.bg1; }}>
            {label} <span style={{ opacity: estadoF === k ? 0.75 : 0.55, marginLeft: 5 }}>{k === "todos" ? db.contactos.length : db.contactos.filter(c => c.estado === k).length}</span>
          </button>
        ))}
      </div>

      <div style={{ display: "flex", gap: 12, marginBottom: 20, alignItems: "center" }}>
        <BuscadorBar value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar por nombre, email, empresa..." />
        <ControlSegmentado value={vista} onChange={setVista} options={[{ value: "tabla", label: "Lista", icon: "list" }, { value: "tarjetas", label: "Tarjetas", icon: "grid" }]} />
      </div>

      {vista === "tabla" && (
        <Tarjeta>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <CabeceraTabla cols={[
              <input type="checkbox" onChange={handleSelectAll} checked={filtrados.length > 0 && seleccionados.size === filtrados.length} style={{ width: 16, height: 16, cursor: "pointer", accentColor: T.teal }} />,
              "Contacto", "Empresa", "Estado", "Score", "Valor", "Fuente", "Últ. Contacto", ""
            ]} />
            <tbody>
              {filtrados.map(c => {
                const ec = ESTADO_CFG[c.estado] || ESTADO_CFG.lead;
                return (
                  <FilaTabla key={c.id} onClick={() => setDetalle(c)}>
                    <Celda style={{ width: 40 }} onClick={e => e.stopPropagation()}>
                      <input type="checkbox" checked={seleccionados.has(c.id)} onChange={e => handleSelect(c.id, e.target.checked)} style={{ width: 16, height: 16, cursor: "pointer", accentColor: T.teal }} />
                    </Celda>
                    <Celda><div style={{ display: "flex", gap: 12, alignItems: "center" }}><Av text={c.avatar} color={c.color} size={36} fs={13} /><div><div style={{ fontWeight: 700, color: T.white, fontSize: 13 }}>{c.nombre}</div><div style={{ fontSize: 11, color: T.whiteDim }}>{c.email}</div></div></div></Celda>
                    <Celda><div style={{ fontSize: 13, fontWeight: 600 }}>{c.empresa}</div><div style={{ fontSize: 11, color: T.whiteDim }}>{c.cargo}</div></Celda>
                    <Celda><Chip label={ec.label} color={ec.color} bg={ec.bg} /></Celda>
                    <Celda><AnilloScore score={c.score} size={36} /></Celda>
                    <Celda style={{ fontWeight: 800, color: T.green }}>{money(c.valor)}</Celda>
                    <Celda><span style={{ fontSize: 12, color: T.whiteOff }}>{c.fuente}</span></Celda>
                    <Celda style={{ fontSize: 12, color: T.whiteDim }}>{fdate(c.ultimo_contacto)}</Celda>
                    <Celda><div style={{ display: "flex", gap: 6 }} onClick={e => e.stopPropagation()}>
                      <Btn variant="secundario" size="sm" onClick={() => { if (setFocusContactoId) setFocusContactoId(c.id); if (setModulo) setModulo("cliente_360"); }} title="Abrir Expediente 360°">360°</Btn>
                      <Btn variant="secundario" size="sm" onClick={() => { setEditando(c); setShowForm(true); }}><Ico k="edit" size={14} /></Btn>
                      <Btn variant="fantasma" size="sm" onClick={() => eliminar(c.id)}><Ico k="trash" size={14} style={{ color: T.red }} /></Btn>
                    </div></Celda>
                  </FilaTabla>
                );
              })}
              {filtrados.length === 0 && <tr><td colSpan={9}><Vacio text="No se encontraron contactos" /></td></tr>}
            </tbody>
          </table>
        </Tarjeta>
      )}

      {vista === "tarjetas" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(280px,1fr))", gap: 16 }}>
          {filtrados.map(c => {
            const ec = ESTADO_CFG[c.estado] || ESTADO_CFG.lead;
            return (
              <Tarjeta key={c.id} onClick={() => setDetalle(c)} style={{ padding: 20, cursor: "pointer", transition: "all .2s", display: "flex", flexDirection: "column", position: "relative", border: seleccionados.has(c.id) ? `1px solid ${T.teal}` : undefined }}
                onMouseEnter={e => { e.currentTarget.style.borderColor = c.color.startsWith("#") ? c.color + "60" : c.color; e.currentTarget.style.transform = "translateY(-2px)"; e.currentTarget.style.boxShadow = "0 10px 25px rgba(0,0,0,0.05)"; }}
                onMouseLeave={e => { e.currentTarget.style.borderColor = seleccionados.has(c.id) ? T.teal : T.border; e.currentTarget.style.transform = ""; e.currentTarget.style.boxShadow = "0 1px 3px rgba(0,0,0,0.05)"; }}>
                
                <div style={{ position: "absolute", top: 16, right: 16, zIndex: 10 }} onClick={e => e.stopPropagation()}>
                  <input type="checkbox" checked={seleccionados.has(c.id)} onChange={e => handleSelect(c.id, e.target.checked)} style={{ width: 18, height: 18, cursor: "pointer", accentColor: T.teal }} />
                </div>

                <div style={{ display: "flex", gap: 12, marginBottom: 16, alignItems: "flex-start", paddingRight: 24 }}>
                  <Av text={c.avatar} color={c.color} size={48} fs={16} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 800, color: T.white, fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.nombre}</div>
                    <div style={{ fontSize: 12, color: T.whiteDim, fontWeight: 500 }}>{c.cargo}</div>
                  </div>
                  <AnilloScore score={c.score} size={36} />
                </div>
                <div style={{ fontSize: 12, color: T.whiteOff, marginBottom: 6, display: "flex", alignItems: "center", gap: 6 }}><Ico k="building" size={14} style={{ color: T.whiteDim }} /> {c.empresa}</div>
                <div style={{ fontSize: 12, color: T.whiteDim, marginBottom: 16, display: "flex", alignItems: "center", gap: 6 }}><Ico k="mail" size={14} style={{ color: T.whiteDim }} /> {c.email}</div>
                <div style={{ marginTop: "auto", display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 14, borderTop: `1px solid ${T.border}` }}>
                  <Chip label={ec.label} color={ec.color} bg={ec.bg} />
                  <span style={{ fontSize: 15, fontWeight: 800, color: T.green }}>{money(c.valor)}</span>
                </div>
              </Tarjeta>
            );
          })}
        </div>
      )}

      <BulkImport
        open={showImport}
        onClose={() => setShowImport(false)}
        onImport={handleBulkImport}
        type="contactos"
        existingContacts={db.contactos || []}
        pipelines={db.pipelines || []}
      />
    </div>
  );
};

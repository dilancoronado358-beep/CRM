import { useState, useEffect, useRef } from "react";
import { T } from "../theme";
import { uid, money, fdate, getApiUrl } from "../utils";
import { Chip, Btn, Inp, Sel, LocalInput, Campo, Modal, ConfirmModal, SidePanel, Tarjeta, SelColor, EncabezadoSeccion, ControlSegmentado, MenuVistas, Ico, Barra, Vacio, MenuDatos } from "../components/ui";
import { BulkImport } from "../components/BulkImport";
import { sileo } from "../utils/sileo";
import { exportToExcel } from "../utils/export";
import { checkPlanLimit, getPlanLimitError } from "../utils/planes";
import { LeadTimeline } from "./LeadTimeline";
import { WhatsAppHistoryLead } from "./WhatsAppHistoryLead";
import { Cotizaciones } from "./Cotizaciones";
import { sb } from "../hooks/useSupaState";
import { useIsMobile } from "../hooks/useIsMobile";

import { executeRules, executeFieldRules } from "../automationRunner";
import {
  STANDARD_LEAD_FIELDS,
  canConfigureLeadSettings,
  getCustomOnlyFields,
  getStandardFieldRowId,
  findStandardFieldRow,
  getFieldOptions,
  getFieldStageConfig,
  getStandardFieldStageConfig,
  packFieldOptions,
  isFieldVisibleInStage,
  isStandardFieldVisibleInStage,
  getFieldVisibilityLabel,
  getStandardFieldVisibilityLabel
} from "../utils/customFields";

const calculateLeadScore = (db, deal) => {
  let score = 0;
  if (!db || !deal) return 0;
  const contacto = db.contactos?.find(c => c.id === deal.contacto_id);

  if (deal.valor > 0) score += 20;
  if (contacto?.telefono) score += 15;
  if (contacto?.email) score += 10;
  if (deal.empresa_id || deal.empresa) score += 15;

  const acts = (db.actividades || []).filter(a => a.deal_id === deal.id);
  if (acts.length > 0) score += 20;
  if (acts.length > 2) score += 10;

  const waMsgs = (db.whatsapp_messages || []).filter(m => m.deal_id === deal.id);
  if (waMsgs.length > 0) score += 10;

  return Math.min(100, score);
};

const FormDeal = ({ db, setDb, f, setF, editDeal, onGuardar, onCancelar, guardarEnSupa, eliminarDeSupa, ejecutarAutomaciones, ejecutarAutomacionesPorCampo, canManageLeads, setModulo, setShowConfigCampos, focusEmailId, setFocusEmailId, focusDealId, setFocusDealId, setFocusContactoId }) => {
  const isMobile = useIsMobile(900);
  const allCamposDef = db.campos_personalizados || [];
  const customFieldsDef = getCustomOnlyFields(allCamposDef);
  const [rightTab, setRightTab] = useState("timeline");
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef(null);

  const plActual = db.pipelines?.find(p => p.id === f.pipeline_id);
  const stages = plActual?.etapas || [];
  const currentEtIdx = stages.findIndex(s => s.id === f.etapa_id);

  // Visibilidad progresiva por etapa (aplica a TODOS los campos: integrados + personalizados)
  const isStdVisible = (key) => isStandardFieldVisibleInStage(allCamposDef, key, plActual, f.etapa_id);
  const stdLabel = (key, base) => {
    const cfg = getStandardFieldStageConfig(allCamposDef, key);
    return cfg.requerido ? `${base} *` : base;
  };

  const visibleCustomFields = customFieldsDef.filter(cf => isFieldVisibleInStage(cf, plActual, f.etapa_id));
  const hiddenCustomCount = customFieldsDef.filter(cf => {
    const cfg = getFieldStageConfig(cf);
    if (cfg.modo === "siempre") return false;
    if (cfg.pipeline_id && plActual?.id && String(cfg.pipeline_id) !== String(plActual.id)) return false;
    return !isFieldVisibleInStage(cf, plActual, f.etapa_id);
  }).length;
  const hiddenStdCount = STANDARD_LEAD_FIELDS.filter(sf => {
    const cfg = getStandardFieldStageConfig(allCamposDef, sf.key);
    if (cfg.modo === "siempre") return false;
    if (cfg.pipeline_id && plActual?.id && String(cfg.pipeline_id) !== String(plActual.id)) return false;
    return !isStdVisible(sf.key);
  }).length;
  const hiddenStageFieldsCount = hiddenCustomCount + hiddenStdCount;

  const commitStandardField = async (key, nextValue) => {
    const prevDealSnapshot = editDeal
      ? ((db.deals || []).find(dl => dl.id === editDeal.id) || { ...editDeal, ...f })
      : null;
    const nextF = { ...f, [key]: nextValue };
    setF(nextF);
    if (editDeal) {
      const updatedDeal = { ...editDeal, ...nextF };
      setDb(d => ({ ...d, deals: (d.deals || []).map(dl => dl.id === editDeal.id ? updatedDeal : dl) }));
      await guardarEnSupa("deals", updatedDeal);
      if (ejecutarAutomacionesPorCampo) {
        await ejecutarAutomacionesPorCampo(updatedDeal, prevDealSnapshot);
      }
    }
  };

  const commitCustomField = async (cf, rawValue) => {
    const prevCustomFields = f.custom_fields || {};
    const prevDealSnapshot = editDeal
      ? ((db.deals || []).find(dl => dl.id === editDeal.id) || { ...editDeal, custom_fields: prevCustomFields })
      : null;
    const nextCustomFields = { ...prevCustomFields, [cf.id]: rawValue };
    const nextF = { ...f, custom_fields: nextCustomFields };
    setF(nextF);
    if (editDeal) {
      const updatedDeal = { ...editDeal, ...nextF, custom_fields: nextCustomFields };
      setDb(d => ({ ...d, deals: (d.deals || []).map(dl => dl.id === editDeal.id ? updatedDeal : dl) }));
      await guardarEnSupa("deals", updatedDeal);
      if (ejecutarAutomacionesPorCampo) {
        await ejecutarAutomacionesPorCampo(updatedDeal, prevDealSnapshot);
      }
    }
  };

  const inputStyle = {
    background: T.bg0,
    border: `1px solid ${T.border}`,
    borderRadius: 6,
    height: 32,
    padding: "0 10px",
    fontSize: 12.5,
    fontWeight: 500,
    color: T.white
  };

  const renderCustomFieldInput = (cf) => {
    const val = f.custom_fields?.[cf.id] ?? "";
    const cfg = getFieldStageConfig(cf);
    const cleanOpts = getFieldOptions(cf);
    const labelText = cfg.requerido ? `${cf.nombre} *` : cf.nombre;

    return (
      <Campo key={cf.id} label={labelText}>
        {cf.tipo === "lista" ? (
          <Sel value={val} onChange={e => commitCustomField(cf, e.target.value)} style={inputStyle}>
            <option value="">— Seleccionar —</option>
            {cleanOpts.map(opt => <option key={opt} value={opt}>{opt}</option>)}
          </Sel>
        ) : cf.tipo === "si_no" ? (
          <Sel value={val} onChange={e => commitCustomField(cf, e.target.value)} style={inputStyle}>
            <option value="">— Seleccionar —</option>
            <option value="Sí">Sí</option>
            <option value="No">No</option>
          </Sel>
        ) : cf.tipo === "fecha" ? (
          <LocalInput type="date" value={val} onCommit={v => commitCustomField(cf, v)} style={inputStyle} />
        ) : (cf.tipo === "numero" || cf.tipo === "dinero") ? (
          <LocalInput type="number" value={val} onCommit={v => commitCustomField(cf, v)} style={inputStyle} placeholder={cf.tipo === "dinero" ? "0.00" : "0"} />
        ) : (
          <LocalInput value={val} onCommit={v => commitCustomField(cf, v)} style={inputStyle} placeholder={`Completar ${cf.nombre}...`} />
        )}
      </Campo>
    );
  };

  const selContacto = db.contactos?.find(c => c.id === f.contacto_id);

  const [subiendoArchivos, setSubiendoArchivos] = useState(false);

  const procesarArchivos = async files => {
    if (!files || files.length === 0) return;
    setSubiendoArchivos(true);
    try {
      const nuevos = [];
      for (const file of Array.from(files)) {
        let fileUrl = null;
        try {
          const ext = file.name.split(".").pop()?.toLowerCase() || "bin";
          const path = `${db.usuario?.org_id || "general"}/deals/${uid()}.${ext}`;
          const { error: upErr } = await sb.storage.from("crm-documentos").upload(path, file);
          if (!upErr) {
            const { data: pub } = sb.storage.from("crm-documentos").getPublicUrl(path);
            fileUrl = pub?.publicUrl || null;
          }
        } catch (_) {}

        if (!fileUrl && file.size <= 2 * 1024 * 1024) {
          fileUrl = await new Promise(resolve => {
            const r = new FileReader();
            r.onload = () => resolve(r.result);
            r.onerror = () => resolve(null);
            r.readAsDataURL(file);
          });
        }

        nuevos.push({
          id: "f" + uid(),
          nombre: file.name,
          size: file.size > 1048576 ? (file.size / 1048576).toFixed(2) + " MB" : (file.size / 1024).toFixed(1) + " KB",
          tipo: file.type.includes("image") ? "img" : "doc",
          url: fileUrl
        });
      }

      const prevDealSnapshot = editDeal
        ? ((db.deals || []).find(dl => dl.id === editDeal.id) || { ...editDeal, ...f })
        : null;
      const listaActualizada = [...(f.archivos || []), ...nuevos];
      const nextF = { ...f, archivos: listaActualizada };
      setF(nextF);
      if (editDeal) {
        const actualizado = { ...editDeal, ...nextF };
        setDb(d => ({ ...d, deals: (d.deals || []).map(dl => dl.id === editDeal.id ? actualizado : dl) }));
        await guardarEnSupa("deals", actualizado);
        if (ejecutarAutomacionesPorCampo) {
          await ejecutarAutomacionesPorCampo(actualizado, prevDealSnapshot);
        }
      }
      sileo.success(nuevos.length === 1 ? "Archivo guardado" : `${nuevos.length} archivos guardados`);
    } catch (err) {
      console.error("Error subiendo archivo al deal:", err);
      sileo.error("No se pudo guardar el archivo");
    } finally {
      setSubiendoArchivos(false);
    }
  };

  const handleDrop = e => {
    e.preventDefault(); setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      procesarArchivos(e.dataTransfer.files);
    }
  };

  const quitarArchivo = async id => {
    const listaActualizada = (f.archivos || []).filter(a => a.id !== id);
    const nextF = { ...f, archivos: listaActualizada };
    setF(nextF);
    if (editDeal) {
      const actualizado = { ...editDeal, ...nextF };
      setDb(d => ({ ...d, deals: (d.deals || []).map(dl => dl.id === editDeal.id ? actualizado : dl) }));
      await guardarEnSupa("deals", actualizado);
    }
  };

  const cardStyle = {
    background: T.bg1,
    border: `1px solid ${T.border}`,
    borderRadius: 8,
    padding: "14px 16px"
  };

  const sectionHeaderStyle = {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
    paddingBottom: 9,
    borderBottom: `1px solid ${T.border}`
  };

  const sectionTitleStyle = {
    fontSize: 11,
    fontWeight: 700,
    color: T.white,
    letterSpacing: ".05em",
    textTransform: "uppercase",
    display: "flex",
    alignItems: "center",
    gap: 7
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, color: T.white }}>
      {/* BARRA DE ETAPAS */}
      {stages.length > 0 && (
        <div className="crm-no-scrollbar" style={{ display: "flex", background: T.bg1, padding: 3, borderRadius: 7, border: `1px solid ${T.border}`, gap: 2, overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
          {stages.map((st, idx) => {
            const isActive = st.id === f.etapa_id;
            const isPast = idx < currentEtIdx;
            return (
              <div key={st.id} onClick={async () => {
                  const prevEtapaId = f.etapa_id;
                  const nextF = { ...f, etapa_id: st.id, prob: st.probabilidad };
                  setF(nextF);
                  if (editDeal) {
                    const updatedDeal = { ...editDeal, ...nextF };
                    setDb(d => ({ ...d, deals: (d.deals || []).map(dl => dl.id === editDeal.id ? updatedDeal : dl) }));
                    await guardarEnSupa("deals", updatedDeal);
                    if (st.id !== prevEtapaId) await ejecutarAutomaciones(updatedDeal, st.id, prevEtapaId);
                  }
                }}
                style={{ flex: isMobile ? "0 0 auto" : 1, padding: isMobile ? "6px 12px" : "6px 8px", textAlign: "center", cursor: "pointer", borderRadius: 5, background: isActive ? T.teal : "transparent", transition: "background .15s ease", whiteSpace: "nowrap" }}>
                <div style={{ fontSize: 10.5, fontWeight: isActive ? 600 : 500, color: isActive ? T.btnText : isPast ? T.white : T.whiteDim, letterSpacing: ".04em", textTransform: "uppercase", display: "flex", alignItems: "center", justifyContent: "center", gap: 4 }}>
                  {isPast && <Ico k="check" size={10} />}
                  {st.nombre}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1.15fr", gap: 14, alignItems: "start" }}>
        
        {/* COLUMNA IZQUIERDA: INFORMACIÓN COMPACTA Y FORMAL */}
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>

          {/* SECTION 1: INFORMACIÓN CENTRAL */}
          <div style={cardStyle}>
             <div style={sectionHeaderStyle}>
                <div style={sectionTitleStyle}>
                  <Ico k="board" size={13} style={{ color: T.whiteDim }} />
                  Información Central
                </div>
                <div style={{ background: T.bg2, padding: "2px 8px", borderRadius: 5, fontSize: 10.5, fontWeight: 600, color: T.whiteDim, border: `1px solid ${T.border}` }}>
                  Score: {calculateLeadScore(db, f)}
                </div>
             </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
               <Campo label="Título del negocio">
                 <LocalInput value={f.titulo} onCommit={v => commitStandardField("titulo", v)} style={{ ...inputStyle, fontSize: 13.5, fontWeight: 600, height: 34 }} placeholder="Ej: Proyecto Expansión Q2" />
               </Campo>

               {(isStdVisible("valor") || isStdVisible("prob")) && (
                 <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: (isStdVisible("valor") && isStdVisible("prob")) ? "1fr 1fr" : "1fr", gap: 10 }}>
                   {isStdVisible("valor") && (
                     <Campo label={stdLabel("valor", "Valor proyectado")}>
                       <div style={{ display: "flex", alignItems: "center", gap: 6, background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6, padding: "0 10px", height: 32 }}>
                         <span style={{ fontSize: 12, fontWeight: 600, color: T.whiteDim }}>$</span>
                         <LocalInput type="number" value={f.valor} onCommit={v => commitStandardField("valor", v)} style={{ color: T.white, fontSize: 13, fontWeight: 600, background: "transparent", border: "none", padding: 0, width: "100%", fontVariantNumeric: "tabular-nums" }} />
                       </div>
                     </Campo>
                   )}
                   {isStdVisible("prob") && (
                     <Campo label={stdLabel("prob", "Probabilidad de cierre")}>
                       <div style={{ display: "flex", alignItems: "center", gap: 6, background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6, padding: "0 10px", height: 32 }}>
                         <LocalInput type="number" value={f.prob} onCommit={v => commitStandardField("prob", v)} style={{ fontWeight: 600, fontSize: 13, background: "transparent", border: "none", padding: 0, width: "100%", color: T.white, fontVariantNumeric: "tabular-nums" }} />
                         <span style={{ fontSize: 11.5, fontWeight: 600, color: T.whiteDim }}>%</span>
                       </div>
                     </Campo>
                   )}
                 </div>
               )}

               {(isStdVisible("creado") || isStdVisible("fecha_cierre") || isStdVisible("etiquetas") || visibleCustomFields.some(cf => cf.seccion === "detalles")) && (
                 <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
                    {isStdVisible("creado") && (
                      <Campo label={stdLabel("creado", "Fecha creación")}>
                        <LocalInput type="date" value={f.creado || ""} onCommit={v => commitStandardField("creado", v)} style={inputStyle} />
                      </Campo>
                    )}
                    {isStdVisible("fecha_cierre") && (
                      <Campo label={stdLabel("fecha_cierre", "Cierre estimado")}>
                        <LocalInput type="date" value={f.fecha_cierre || ""} onCommit={v => commitStandardField("fecha_cierre", v)} style={inputStyle} />
                      </Campo>
                    )}
                    {isStdVisible("etiquetas") && (
                      <Campo label={stdLabel("etiquetas", "Etiquetas")} col={2}>
                        <LocalInput value={Array.isArray(f.etiquetas) ? f.etiquetas.join(", ") : (f.etiquetas || "")} onCommit={v => {
                          const tags = typeof v === "string" ? v.split(",").map(t => t.trim()).filter(Boolean) : [];
                          commitStandardField("etiquetas", tags);
                        }} style={inputStyle} placeholder="vip, prospecto, urgente" />
                      </Campo>
                    )}

                    {visibleCustomFields.filter(cf => cf.seccion === "detalles").sort((a,b) => (a.orden || 0) - (b.orden || 0)).map(renderCustomFieldInput)}
                 </div>
               )}
             </div>
          </div>
           {/* SECTION 2: RELACIONES & RESPONSABLE */}
           {(isStdVisible("contacto_id") || isStdVisible("empresa_id") || isStdVisible("responsable") || visibleCustomFields.some(cf => cf.seccion === "relaciones")) && (
             <div style={cardStyle}>
               <div style={sectionHeaderStyle}>
                  <div style={sectionTitleStyle}>
                    <Ico k="users" size={13} style={{ color: T.whiteDim }} />
                    Relaciones & Responsable
                  </div>
               </div>

               <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                 {(isStdVisible("contacto_id") || isStdVisible("empresa_id")) && (
                   <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: (isStdVisible("contacto_id") && isStdVisible("empresa_id")) ? "1fr 1fr" : "1fr", gap: 10 }}>
                      {isStdVisible("contacto_id") && (
                        <Campo label={stdLabel("contacto_id", "Contacto principal")}>
                          <Sel value={f.contacto_id} onChange={e => commitStandardField("contacto_id", e.target.value)} style={inputStyle}>
                            <option value="">— Sin asignar —</option>
                            {db.contactos?.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                          </Sel>
                        </Campo>
                      )}
                      {isStdVisible("empresa_id") && (
                        <Campo label={stdLabel("empresa_id", "Empresa asociada")}>
                          <Sel value={f.empresa_id} onChange={e => commitStandardField("empresa_id", e.target.value)} style={inputStyle}>
                            <option value="">— Independiente —</option>
                            {db.empresas?.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}
                          </Sel>
                        </Campo>
                      )}
                   </div>
                 )}

                 {selContacto && isStdVisible("contacto_id") && (
                   <div style={{ background: T.bg0, padding: "9px 12px", borderRadius: 6, border: `1px solid ${T.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                      <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12, color: T.whiteDim }}>
                          <Ico k="mail" size={12} style={{ color: T.whiteFade }} />
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{selContacto.email || "Sin email"}</span>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12, color: T.white, fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>
                          <Ico k="phone" size={12} style={{ color: T.whiteFade }} />
                          <span>{selContacto.telefono || "Sin teléfono"}</span>
                        </div>
                      </div>
                      <Btn variant="secundario" size="sm" onClick={() => {
                          setFocusContactoId(selContacto.id);
                          setModulo("contactos");
                          onCancelar();
                      }} style={{ height: 28, padding: "0 10px", fontSize: 11.5 }}>Ver Perfil</Btn>
                   </div>
                 )}

                 {isStdVisible("responsable") && (
                   <Campo label={stdLabel("responsable", "Responsable asignado")}>
                     <Sel value={f.responsable} onChange={e => commitStandardField("responsable", e.target.value)} style={inputStyle}>
                       {(db.usuariosApp || []).map(u => {
                         const org = db.organizacion?.find(o => o.id === u.org_id);
                         return <option key={u.id} value={u.name}>{u.name} {org ? `(${org.nombre})` : ""}</option>
                       })}
                     </Sel>
                   </Campo>
                 )}

                 {visibleCustomFields.filter(cf => cf.seccion === "relaciones").sort((a,b) => (a.orden || 0) - (b.orden || 0)).map(renderCustomFieldInput)}
               </div>
             </div>
           )}

           {/* SECTION 3: NOTAS ESTRATÉGICAS */}
           {isStdVisible("notas") && (
             <div style={cardStyle}>
                <div style={sectionHeaderStyle}>
                   <div style={sectionTitleStyle}>
                     <Ico k="file" size={13} style={{ color: T.whiteDim }} />
                     {stdLabel("notas", "Notas Estratégicas")}
                   </div>
                </div>
                <textarea 
                   value={f.notas || ""} 
                   onChange={e => setF(prev => ({ ...prev, notas: e.target.value }))}
                   onBlur={() => commitStandardField("notas", f.notas || "")}
                   placeholder="Plan de acción, requerimientos clave o próximos pasos..."
                   style={{ width: "100%", minHeight: 82, background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6, padding: "9px 11px", color: T.white, fontSize: 12.5, fontFamily: "inherit", resize: "vertical", outline: "none", lineHeight: 1.5 }}
                />
             </div>
           )}

           {/* SECTION 4: ATRIBUTOS PERSONALIZADOS */}
           <div style={cardStyle}>
              <div style={sectionHeaderStyle}>
                 <div style={sectionTitleStyle}>
                   <Ico k="cog" size={13} style={{ color: T.whiteDim }} />
                   Atributos Personalizados
                 </div>
                 {canManageLeads && (
                   <Btn variant="secundario" size="sm" onClick={() => setShowConfigCampos(true)} style={{ height: 24, padding: "0 8px", fontSize: 11 }}>
                      Gestionar
                   </Btn>
                 )}
              </div>
              <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                 {visibleCustomFields.filter(cf => (cf.seccion || "avanzado") === "avanzado").sort((a,b) => (a.orden || 0) - (b.orden || 0)).map(renderCustomFieldInput)}
                 {visibleCustomFields.filter(cf => (cf.seccion || "avanzado") === "avanzado").length === 0 && (
                   <div style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "8px 10px", background: T.bg0, borderRadius: 6, border: `1px dashed ${T.borderHi}` }}>
                     <span style={{ color: T.whiteDim, fontSize: 12 }}>
                       {hiddenStageFieldsCount > 0
                         ? `${hiddenStageFieldsCount} ${hiddenStageFieldsCount === 1 ? "campo adicional aparecerá" : "campos adicionales aparecerán"} en etapas posteriores.`
                         : "Sin campos adicionales configurados para esta etapa."}
                     </span>
                     {canManageLeads && (
                       <Btn variant="secundario" size="sm" onClick={() => setShowConfigCampos(true)} style={{ height: 26, padding: "0 10px", fontSize: 11, flexShrink: 0 }}>Configurar</Btn>
                     )}
                   </div>
                 )}
              </div>
              {hiddenStageFieldsCount > 0 && visibleCustomFields.filter(cf => (cf.seccion || "avanzado") === "avanzado").length > 0 && (
                <div style={{ marginTop: 8, fontSize: 11, color: T.whiteDim }}>
                  + {hiddenStageFieldsCount} {hiddenStageFieldsCount === 1 ? "campo adicional se habilitará" : "campos adicionales se habilitarán"} al avanzar de etapa.
                </div>
              )}
           </div>

           {/* SECTION 5: DOCUMENTOS */}
           {isStdVisible("archivos") && (
             <div style={cardStyle}>
               <div style={sectionHeaderStyle}>
                  <div style={sectionTitleStyle}>
                     <Ico k="upload" size={13} style={{ color: T.whiteDim }} />
                     {stdLabel("archivos", "Documentos Adjuntos")}
                  </div>
                  <Btn variant="secundario" size="sm" onClick={() => fileInputRef.current?.click()} style={{ height: 24, padding: "0 8px", fontSize: 11 }}>
                     + Subir
                  </Btn>
               </div>
               
               <div 
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={e => { e.preventDefault(); setDragActive(true); }} 
                  onDragLeave={() => setDragActive(false)} 
                  onDrop={handleDrop}
                  style={{ 
                      cursor: "pointer",
                      border: `1px dashed ${dragActive ? T.teal : T.borderHi}`, 
                      borderRadius: 6, 
                      display: "flex", 
                      alignItems: "center", 
                      justifyContent: "center", 
                      gap: 8, 
                      padding: "12px 14px", 
                      background: dragActive ? T.bg2 : T.bg0,
                      fontSize: 12,
                      color: T.whiteDim
                  }}
               >
                 <input type="file" multiple ref={fileInputRef} hidden onChange={e => { procesarArchivos(e.target.files); e.target.value = ""; }} />
                 <Ico k="upload" size={14} style={{ color: T.whiteDim }} />
                 <span>{subiendoArchivos ? "Subiendo archivos..." : "Haz clic o arrastra archivos para adjuntar"}</span>
               </div>

               {f.archivos?.length > 0 && (
                 <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
                   {(f.archivos || []).map(a => (
                     <div key={a.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: T.bg0, padding: "7px 10px", borderRadius: 6, border: `1px solid ${T.border}` }}>
                       <div style={{ display: "flex", alignItems: "center", gap: 8, overflow: "hidden" }}>
                         <Ico k={a.tipo === "img" ? "image" : "file"} size={13} style={{ color: T.whiteDim, flexShrink: 0 }} />
                         {a.url ? (
                           <a href={a.url} target="_blank" rel="noreferrer" download={a.nombre} style={{ fontSize: 12, color: T.white, fontWeight: 500, textDecoration: "none", whiteSpace: "nowrap", textOverflow: "ellipsis", overflow: "hidden" }}>
                             {a.nombre}
                           </a>
                         ) : (
                           <span style={{ fontSize: 12, color: T.white, fontWeight: 500, whiteSpace: "nowrap", textOverflow: "ellipsis", overflow: "hidden" }}>{a.nombre}</span>
                         )}
                         <span style={{ fontSize: 10.5, color: T.whiteFade, flexShrink: 0 }}>{a.size}</span>
                       </div>
                       <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                         {a.url && (
                           <a href={a.url} target="_blank" rel="noreferrer" download={a.nombre} title="Descargar" style={{ color: T.whiteDim, padding: 3, display: "inline-flex" }}>
                             <Ico k="download" size={12} />
                           </a>
                         )}
                         <button onClick={(e) => { e.stopPropagation(); quitarArchivo(a.id); }} style={{ background: "none", border: "none", color: T.whiteDim, cursor: "pointer", padding: 3 }}>
                           <Ico k="trash" size={12} />
                         </button>
                       </div>
                     </div>
                   ))}
                 </div>
               )}
             </div>
           )}

          {/* SECCIÃN DE BOTONES MOVIDA ARRIBA */}
        </div>

        {/* COLUMNA DERECHA: PANEL STICKY (FEED / WHATSAPP EN VIVO / FINANZAS / HISTORIAL) */}
        <div style={{ height: isMobile ? "72dvh" : "calc(100vh - 180px)", minHeight: isMobile ? 420 : 520, position: isMobile ? "static" : "sticky", top: 10, background: T.bg1, borderRadius: 8, border: `1px solid ${T.border}`, overflow: "hidden", display: "flex", flexDirection: "column" }}>
          
          <div style={{ display: "flex", background: T.bg2, padding: 3, gap: 2, borderBottom: `1px solid ${T.border}`, flexShrink: 0 }}>
             {[
               { id: "timeline", label: "Feed" },
               { id: "whatsapp", label: "WhatsApp" },
               { id: "finanzas", label: "Finanzas" },
               { id: "historial", label: "Historial" }
             ].map(tk => {
               const act = rightTab === tk.id;
               return (
                 <div key={tk.id} onClick={() => setRightTab(tk.id)} style={{
                   flex: 1, padding: "7px 6px", textAlign: "center", fontSize: 11, fontWeight: act ? 600 : 500,
                   textTransform: "uppercase", letterSpacing: ".04em", cursor: "pointer",
                   background: act ? T.bg1 : "transparent",
                   color: act ? T.white : T.whiteDim,
                   borderRadius: 5,
                   boxShadow: act ? "0 1px 2px rgba(0,0,0,0.06)" : "none",
                   transition: "all .15s"
                 }}>
                   {tk.label}
                 </div>
               );
             })}
          </div>

          <div style={{ flex: 1, minHeight: 0, overflowY: rightTab === "whatsapp" ? "hidden" : "auto", display: "flex", flexDirection: "column" }}>
            {rightTab === "timeline" && (
              <LeadTimeline
                deal={editDeal}
                contacto={selContacto || {}}
                db={db} setDb={setDb} guardarEnSupa={guardarEnSupa} setModulo={setModulo}
                focusEmailId={focusEmailId} setFocusEmailId={setFocusEmailId}
                onOpenWhatsApp={() => setRightTab("whatsapp")}
              />
            )}

            {rightTab === "whatsapp" && (
              <WhatsAppHistoryLead
                telefono={selContacto?.telefono}
                nombre={selContacto?.nombre || f.titulo}
                dealId={editDeal?.id}
                db={db}
                setModulo={setModulo}
              />
            )}
            
            {rightTab === "finanzas" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <div style={{ padding: "14px 14px 4px" }}>
                   <div style={{ fontSize: 11.5, fontWeight: 700, color: T.white, textTransform: "uppercase", letterSpacing: ".05em", marginBottom: 10 }}>Resumen Financiero</div>
                   <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                     <div style={{ padding: 12, background: T.bg0, borderRadius: 6, border: `1px solid ${T.border}` }}>
                       <div style={{ fontSize: 10.5, color: T.whiteDim, fontWeight: 600, textTransform: "uppercase", marginBottom: 4 }}>Ingreso proyectado</div>
                       <div style={{ fontSize: 19, fontWeight: 700, color: T.white, fontVariantNumeric: "tabular-nums" }}>{money(f.valor || editDeal?.valor || 0)}</div>
                     </div>
                     <div style={{ padding: 12, background: T.bg0, borderRadius: 6, border: `1px solid ${T.border}` }}>
                       <div style={{ fontSize: 10.5, color: T.whiteDim, fontWeight: 600, textTransform: "uppercase", marginBottom: 4 }}>Costos asociados</div>
                       <div style={{ fontSize: 19, fontWeight: 700, color: T.red, fontVariantNumeric: "tabular-nums" }}>{money((db.finanzas_gastos || []).filter(g => g.deal_id === editDeal?.id).reduce((acc, g) => acc + g.monto, 0))}</div>
                     </div>
                   </div>
                </div>
                {editDeal && (
                  <Cotizaciones db={db} deal={editDeal} guardarEnSupa={guardarEnSupa} eliminarDeSupa={eliminarDeSupa} />
                )}
              </div>
            )}

            {rightTab === "historial" && (
              <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 8 }}>
                {(db.auditoria || []).filter(a => a.entidad_id === editDeal?.id).sort((a,b) => new Date(b.creado) - new Date(a.creado)).map(a => (
                  <div key={a.id} style={{ display: "flex", gap: 10, padding: "10px 12px", background: T.bg0, borderRadius: 6, border: `1px solid ${T.border}` }}>
                     <div style={{ width: 3, background: T.teal, borderRadius: 2, flexShrink: 0 }} />
                     <div style={{ fontSize: 12, color: T.whiteOff }}>
                       <span style={{ fontWeight: 600, color: T.white }}>{a.usuario_nombre}</span> actualizó {a.campo} a <span style={{ fontWeight: 600, color: T.white }}>{a.valor_nuevo}</span>
                     </div>
                  </div>
                ))}
                {(db.auditoria || []).filter(a => a.entidad_id === editDeal?.id).length === 0 && (
                  <div style={{ textAlign: "center", padding: 24, color: T.whiteDim, fontSize: 12 }}>Sin registros de auditoría aún.</div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export const Pipeline = ({ db, setDb, guardarEnSupa, eliminarDeSupa, t, setModulo, focusEmailId, setFocusEmailId, focusDealId, setFocusDealId, focusContactoId, setFocusContactoId }) => {
  const isMobile = useIsMobile(820);
  const canManageLeads = canConfigureLeadSettings(db.usuario);
  const [plActivo, setPlActivo] = useState(localStorage.getItem("crm_active_pipeline") || db.pipelines?.[0]?.id || "");
  useEffect(() => { if (plActivo) localStorage.setItem("crm_active_pipeline", plActivo); }, [plActivo]);

  // Si db.pipelines carga después o plActivo apunta a un pipeline eliminado, inicializar con el primero
  useEffect(() => {
    if (db.pipelines?.length > 0 && (!plActivo || !db.pipelines.some(p => p.id === plActivo))) {
      setPlActivo(db.pipelines[0].id);
    }
  }, [db.pipelines, plActivo]);

  const [plAEliminar, setPlAEliminar] = useState(null);
  const [eliminandoPL, setEliminandoPL] = useState(false);

  const [tab, setTab] = useState("kanban");
  useEffect(() => {
    if (!canManageLeads && tab === "configurar") setTab("kanban");
  }, [canManageLeads, tab]);
  const [showConfetti, setShowConfetti] = useState(false);

  const [showNuevoPL, setShowNuevoPL] = useState(false);
  const [nuevoPL, setNuevoPL] = useState({ nombre: "", color: T.teal });
  const [showDealForm, setShowDealForm] = useState(false);
  const [editDeal, setEditDeal] = useState(null);
  const [preEtapa, setPreEtapa] = useState(null);
  const [dragDeal, setDragDeal] = useState(null);
  const [dragSobre, setDragSobre] = useState(null);
  const [etEditando, setEtEditando] = useState(null);
  const [showNuevaEt, setShowNuevaEt] = useState(null); // null o pipeline.id
  const [nuevaEt, setNuevaEt] = useState({ nombre: "", color: T.teal, probabilidad: 50 });
  const [showConfigCampos, setShowConfigCampos] = useState(false);
  const [camposModalTab, setCamposModalTab] = useState("estandar"); // 'estandar' | 'personalizados'
  const [editandoStdField, setEditandoStdField] = useState(null);
  const defaultCampoState = () => ({
    nombre: "",
    tipo: "cadena",
    opciones: [],
    seccion: "avanzado",
    orden: 0,
    vis_modo: "siempre",
    vis_pipeline_id: plActivo || db.pipelines?.[0]?.id || "",
    vis_etapa_id: "",
    vis_etapa_ids: [],
    requerido: false
  });
  const [nuevoCampo, setNuevoCampo] = useState(defaultCampoState);
  const [editandoCampo, setEditandoCampo] = useState(null); // ID del campo siendo editado
  const [dragEtapa, setDragEtapa] = useState(null); // para reordenar etapas
  const [filtroRapido, setFiltroRapido] = useState("todos");
  const [selectedIds, setSelectedIds] = useState([]); // Acciones masivas
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [eliminandoBulk, setEliminandoBulk] = useState(false);

  // ?? DEEP NAVIGATION: Abrir negocio enfocado desde otros módulos
  useEffect(() => {
    if (focusDealId && db.deals?.length > 0) {
      const target = db.deals.find(d => d.id === focusDealId);
      if (target) {
        setPlActivo(target.pipeline_id);
        setEditDeal(target);
        setShowDealForm(true);
        setFocusDealId(null);
      }
    }
  }, [focusDealId, db.deals]);

  // Filtros Avanzados
  const [busqueda, setBusqueda] = useState("");
  const [fResp, setFResp] = useState("todos");
  const [fFecha, setFFecha] = useState("todas");
  const [fEmpresa, setFEmpresa] = useState("todas");
  const [showFiltros, setShowFiltros] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [lossModal, setLossModal] = useState(null); // { deal, targetEtapaId, targetEtNombre, motivo, nota }
  const [wonPromptDeal, setWonPromptDeal] = useState(null);
  const [creatingProj, setCreatingProj] = useState(false);
  const creatingProjRef = useRef(false);

  const LOSS_REASONS = [
    "Precio / Presupuesto",
    "Eligió a la competencia",
    "Sin respuesta (Ghosting)",
    "Proyecto postergado",
    "No cumple requisitos",
    "Otro"
  ];

  // MOVE OUTSIDE LATER

  const getDealStatus = (deal) => {
    const acts = (db.actividades || []).filter(a => a.deal_id === deal.id);
    const tareas = (db.tareas || []).filter(t => t.deal_id === deal.id && t.estado !== "completada");

    const now = Date.now();
    const lastAct = acts.length > 0 ? Math.max(...acts.map(a => new Date(a.fecha).getTime())) : new Date(deal.creado).getTime();
    const diff = now - lastAct;

    // TODO: Considerar mensajes de WhatsApp si estuvieran en db.whatsapp_messages

    if (diff <= 86400000) return { label: "Hot", color: "#FF4500", icon: "🔥", glow: "0 0 12px #FF450060", desc: "Actividad en las últimas 24h" };
    if (diff <= 86400000 * 3) return { label: "Warm", color: T.amber, icon: "⚡", glow: "none", desc: "Actividad en los últimos 3 días" };
    if (diff >= 86400000 * 5) return { label: "Cold", color: T.whiteDim, icon: "❄️", glow: "none", desc: "Sin actividad por más de 5 días", cold: true };
    return { label: "Normal", color: T.green, icon: "🌱", glow: "none", desc: "Actividad regular" };
  };

  const chequearComision = async (dealId, etapaId, valor) => {
    const dealObj = (db.deals || []).find(d => d.id === dealId);
    const pl = db.pipelines.find(p => p.id === (dealObj?.pipeline_id || plActivo));
    const etapa = pl?.etapas.find(e => e.id === etapaId);
    if (etapa && (etapa.es_ganado || ["ganado", "venta", "exito", "éxito", "cerrado"].some(k => (etapa.nombre || "").toLowerCase().includes(k)))) {
      const yaExiste = (db.finanzas_comisiones || []).some(c => c.deal_id === dealId);
      if (!yaExiste && Number(valor) > 0) {
        const orgAct = (db.organizacion || []).find(o => o.id === db.usuario?.org_id) || (db.organizacion || [])[0];
        const rates = orgAct?.config?.comisiones_pct || {};
        const defaultPct = Number(orgAct?.config?.comision_default_pct ?? 10);
        const seller = (db.usuariosApp || []).find(u =>
          (dealObj?.responsable_id && String(u.id) === String(dealObj.responsable_id)) ||
          (dealObj?.responsable && String(u.name || "").trim().toLowerCase() === String(dealObj.responsable).trim().toLowerCase())
        ) || db.usuario;
        const pct = seller && rates[seller.id] !== undefined ? Number(rates[seller.id]) : defaultPct;
        if (pct > 0) {
          const comision = {
            id: "com" + uid(),
            deal_id: dealId,
            vendedor_id: seller?.id || db.usuario?.id,
            monto: Math.round(Number(valor) * (pct / 100) * 100) / 100,
            porcentaje: pct,
            status: "pendiente",
            creado: new Date().toISOString()
          };
          await guardarEnSupa("finanzas_comisiones", comision);
        }
      }
    }
  };

  const ejecutarAutomaciones = async (deal, nuevaEtapaId, etapaAnteriorId) => {
    try {
      const fromStageId = etapaAnteriorId !== undefined ? etapaAnteriorId : (deal.etapa_id !== nuevaEtapaId ? deal.etapa_id : "");
      await executeRules(db, deal, nuevaEtapaId, { guardarEnSupa, eliminarDeSupa, fromStageId });
    } catch (err) {
      console.error("Error al ejecutar automatizaciones dinámicas:", err);
    }
  };

  const ejecutarAutomacionesPorCampo = async (deal, prevDeal) => {
    try {
      const results = await executeFieldRules(db, deal, prevDeal, { guardarEnSupa, eliminarDeSupa });
      const ran = (results || []).filter(r => r.ok && !r.skipped);
      if (ran.length > 0) {
        sileo.success(
          ran.length === 1
            ? `Automatización ejecutada: ${ran[0].rule?.nombre}`
            : `${ran.length} automatizaciones ejecutadas al completar campo.`
        );
      }
    } catch (err) {
      console.error("Error al ejecutar automatizaciones por campo:", err);
    }
  };



  // Estado del formulario de Deal elevado al nivel de Pipeline para sobrevivir re-renders de Supabase Realtime.
  const defaultF = () => ({
    titulo: "", contacto_id: "", empresa_id: "",
    pipeline_id: db.pipelines?.[0]?.id || "",
    etapa_id: db.pipelines?.[0]?.etapas?.[0]?.id || "",
    valor: 0, prob: 50, fecha_cierre: "",
    responsable: db.usuario?.name || "",
    etiquetas: "", notas: "", archivos: [], custom_fields: {}
  });
  const [f, setF] = useState(defaultF);
  const [dragActive, setDragActive] = useState(false);


  const pipeline = db.pipelines?.find(p => p.id === plActivo);

  const plDeals = db.deals?.filter(d => {
    if (d.pipeline_id !== plActivo) return false;

    // RBAC: Los vendedores solo ven sus propios leads
    if (db.usuario?.role !== "admin" && d.responsable !== db.usuario?.name) return false;

    // Filtro Rápido
    if (filtroRapido === "mios") { if (d.responsable !== db.usuario?.name) return false; }
    else if (filtroRapido === "frios") {
      const acts = (db.actividades || []).filter(a => a.deal_id === d.id);
      if (acts.length > 0) {
        const ultimaAct = Math.max(...acts.map(a => new Date(a.fecha).getTime()));
        if ((Date.now() - ultimaAct) <= (86400000 * 2)) return false;
      }
    }
    else if (filtroRapido === "cierre") {
      if (!d.fecha_cierre) return false;
      const hoy = new Date();
      const cierre = new Date(d.fecha_cierre);
      if (cierre.getMonth() !== hoy.getMonth() || cierre.getFullYear() !== hoy.getFullYear()) return false;
    }

    // Filtros Avanzados
    if (busqueda && !d.titulo.toLowerCase().includes(busqueda.toLowerCase())) {
      const contacto = db.contactos?.find(c => c.id === d.contacto_id);
      if (!contacto?.nombre?.toLowerCase().includes(busqueda.toLowerCase())) return false;
    }
    if (fResp !== "todos" && d.responsable !== fResp) return false;
    if (fEmpresa !== "todas" && d.empresa_id !== fEmpresa) return false;
    if (fFecha !== "todas") {
      const creado = new Date(d.creado);
      const hoy = new Date();
      if (fFecha === "hoy" && creado.toDateString() !== hoy.toDateString()) return false;
      if (fFecha === "semana") {
        const haceUnaSemana = new Date(hoy.getTime() - 7 * 86400000);
        if (creado < haceUnaSemana) return false;
      }
      if (fFecha === "mes" && (creado.getMonth() !== hoy.getMonth() || creado.getFullYear() !== hoy.getFullYear())) return false;
    }

    return true;
  });


  // Inicializar el formulario cuando se abre el modal (editDeal cambia o showDealForm se activa)
  useEffect(() => {
    if (showDealForm) {
      const init = editDeal || {};
      setF({
        ...defaultF(),
        pipeline_id: plActivo,
        etapa_id: preEtapa || pipeline?.etapas?.[0]?.id || "",
        ...init,
        etiquetas: Array.isArray(init.etiquetas)
          ? init.etiquetas.join(", ")
          : (init.etiquetas || "")
      });
    }
  }, [editDeal?.id, showDealForm, preEtapa]);


  const actPipeline = (up, persist = false) => {
    setDb(d => ({ ...d, pipelines: d.pipelines.map(p => p.id === up.id ? up : p) }));
    if (persist) {
      guardarEnSupa("pipelines", up);
    }
  };

  const moverOrdenEtapa = (pl, idx, dir) => {
    if (!pl?.etapas) return;
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= pl.etapas.length) return;
    const nextEtapas = [...pl.etapas];
    const [moved] = nextEtapas.splice(idx, 1);
    nextEtapas.splice(targetIdx, 0, moved);
    actPipeline({ ...pl, etapas: nextEtapas.map((e, i) => ({ ...e, orden: i })) }, true);
    sileo.success(`"${moved.nombre}" movida a posición ${targetIdx + 1}`);
  };

  const moverDealEtapa = async (deal, targetEtapaId, opts = {}) => {
    if (!deal || !targetEtapaId || deal.etapa_id === targetEtapaId) return;
    const prevEtapaId = deal.etapa_id;
    const plTarget = (db.pipelines || []).find(p => p.id === deal.pipeline_id) || pipeline;
    const targetEt = plTarget?.etapas?.find(et => et.id === targetEtapaId);

    // Pedir motivo de pérdida cuando pasa a una etapa perdida
    if (targetEt?.es_perdido && !opts.skipLossModal) {
      setLossModal({
        deal,
        targetEtapaId,
        targetEtNombre: targetEt.nombre || "Perdido",
        motivo: deal.custom_fields?.motivo_perdida || LOSS_REASONS[0],
        nota: deal.custom_fields?.nota_perdida || ""
      });
      return;
    }

    const hoy = new Date().toISOString().slice(0, 10);
    const nextCf = { ...(deal.custom_fields || {}) };
    if (targetEt?.es_perdido) {
      nextCf.motivo_perdida = opts.motivo_perdida || "Sin especificar";
      nextCf.nota_perdida = opts.nota_perdida || "";
      nextCf.fecha_perdido = hoy;
    } else if (targetEt?.es_ganado) {
      nextCf.fecha_ganado = hoy;
    }

    const updated = {
      ...deal,
      etapa_id: targetEtapaId,
      custom_fields: nextCf,
      ...(targetEt?.probabilidad !== undefined ? { prob: targetEt.probabilidad } : {})
    };
    setDb(d => ({ ...d, deals: (d.deals || []).map(dl => dl.id === deal.id ? updated : dl) }));
    await guardarEnSupa("deals", updated);
    await ejecutarAutomaciones(deal, targetEtapaId, prevEtapaId);
    await chequearComision(deal.id, targetEtapaId, deal.valor);
    if (targetEt?.es_ganado) {
      setShowConfetti(true);
      setTimeout(() => setShowConfetti(false), 4000);
      setWonPromptDeal(updated);
    }
    sileo.success(`Movido a "${targetEt?.nombre || "nueva etapa"}"`);
  };

  const crearProyectoDesdeDealGanado = async (deal) => {
    if (!deal || creatingProjRef.current) return;
    const yaProyecto = (db.proyectos_entrega || []).find(p => p.deal_id === deal.id);
    if (yaProyecto) {
      setWonPromptDeal(null);
      sileo.info("Este negocio ya tiene un proyecto de entrega activo.");
      if (setModulo) setModulo("proyectos");
      return;
    }
    creatingProjRef.current = true;
    setCreatingProj(true);
    try {
      const ct = (db.contactos || []).find(c => c.id === deal.contacto_id);
      const orgAct = (db.organizacion || []).find(o => o.id === db.usuario?.org_id) || (db.organizacion || [])[0];
      const orgName = orgAct?.nombre || db.empresaConfigs?.nombre || "Ensing";
      const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
      const tpls = Array.isArray(orgAct?.config?.project_templates) && orgAct.config.project_templates.length > 0
        ? orgAct.config.project_templates
        : null;
      const firstTplTasks = tpls?.[0]?.tareas || [
        { titulo: "Recepción de requerimientos y accesos del cliente", dias: 2, visible_cliente: true },
        { titulo: "Desarrollo / Implementación inicial", dias: 7, visible_cliente: true },
        { titulo: "Revisión con cliente y ajustes finales", dias: 11, visible_cliente: true },
        { titulo: "Entrega final y capacitación", dias: 14, visible_cliente: true }
      ];
      const proj = {
        id: "prj" + uid(),
        deal_id: deal.id,
        contacto_id: ct?.id || null,
        cliente_nombre: ct?.nombre || deal.titulo,
        cliente_telefono: ct?.telefono || "",
        cliente_email: ct?.email || "",
        titulo: deal.titulo,
        responsable: deal.responsable || db.usuario?.name || "",
        fecha_entrega: addDays(15),
        estado: "en_curso",
        notas: deal.notas || "",
        tareas: firstTplTasks.map((t, i) => ({
          id: "ptk" + uid() + i,
          titulo: t.titulo,
          completada: false,
          visible_cliente: t.visible_cliente !== false,
          fecha_limite: addDays(t.dias || (i + 1) * 3),
          responsable: deal.responsable || db.usuario?.name || ""
        })),
        creado: new Date().toISOString()
      };
      const { error } = await guardarEnSupa("proyectos_entrega", proj);
      if (error) return;
      // Crear Portal si no existe
      const yaPortal = (db.client_portals || []).some(p => p.deal_id === deal.id);
      if (!yaPortal) {
        await guardarEnSupa("client_portals", {
          id: "pt" + uid(),
          token: "cli" + uid(),
          deal_id: deal.id,
          contacto_id: ct?.id || null,
          cliente_nombre: ct?.nombre || deal.titulo,
          cliente_email: ct?.email || "",
          cliente_telefono: ct?.telefono || "",
          proyecto_titulo: deal.titulo,
          empresa_emisora: orgName,
          asesor_nombre: deal.responsable || db.usuario?.name || "Ejecutivo",
          asesor_telefono: db.usuario?.telefono || "",
          mensaje_bienvenida: "Aquí puedes seguir paso a paso el avance de tu proyecto y tus documentos en tiempo real.",
          mostrar_etapas: true,
          mostrar_cotizaciones: true,
          mostrar_facturas: true,
          activo: true,
          creado: new Date().toISOString()
        });
      }
      setWonPromptDeal(null);
      sileo.success("Proyecto de entrega y Portal del Cliente creados");
      if (setModulo) setModulo("proyectos");
    } finally {
      creatingProjRef.current = false;
      setCreatingProj(false);
    }
  };

  const confirmarEliminarPipeline = async (plTarget) => {
    const pl = plTarget || plAEliminar;
    if (!pl || eliminandoPL) return;
    const restantes = (db.pipelines || []).filter(p => p.id !== pl.id);
    if (restantes.length === 0) {
      sileo.error("Debe existir al menos un pipeline activo en el CRM.");
      setPlAEliminar(null);
      return;
    }

    setEliminandoPL(true);
    try {
      const destino = restantes.find(p => p.es_principal) || restantes[0];
      const primeraEtapaDestino = destino?.etapas?.[0]?.id || "";

      // Si el pipeline tenía deals, reasignarlos primero al pipeline destino para no dejarlos huérfanos
      const dealsAfectados = (db.deals || []).filter(d => d.pipeline_id === pl.id);
      if (dealsAfectados.length > 0 && destino) {
        const reasignados = dealsAfectados.map(d => ({
          ...d,
          pipeline_id: destino.id,
          etapa_id: primeraEtapaDestino
        }));
        await guardarEnSupa("deals", reasignados);
      }

      // Eliminar definitivamente en Supabase (y actualizar db + sessionStorage)
      const { error } = await eliminarDeSupa("pipelines", pl.id);
      if (error) {
        sileo.error("No se pudo eliminar el pipeline: " + error.message);
        return;
      }

      // Si era el pipeline principal, promover al pipeline destino como principal
      if (pl.es_principal && destino) {
        await guardarEnSupa("pipelines", { ...destino, es_principal: true });
      }

      // Si era el pipeline seleccionado actualmente, cambiar al siguiente disponible
      if (plActivo === pl.id && destino) {
        setPlActivo(destino.id);
        localStorage.setItem("crm_active_pipeline", destino.id);
      }

      sileo.success(`Pipeline "${pl.nombre}" eliminado correctamente.`);
      setPlAEliminar(null);
    } finally {
      setEliminandoPL(false);
    }
  };


  const crearPipeline = async () => {
    if (!nuevoPL.nombre.trim()) return;
    const np = {
      id: "pl" + uid(), nombre: nuevoPL.nombre, color: nuevoPL.color, es_principal: false, etapas: [
        { id: "e" + uid(), nombre: "Nuevo Lead", color: T.whiteDim, orden: 0, probabilidad: 10 },
        { id: "e" + uid(), nombre: "En Proceso", color: "#60A5FA", orden: 1, probabilidad: 40 },
        { id: "e" + uid(), nombre: "Propuesta", color: "#A78BFA", orden: 2, probabilidad: 60 },
        { id: "e" + uid(), nombre: "Ganado", color: T.green, orden: 3, probabilidad: 100, es_ganado: true },
        { id: "e" + uid(), nombre: "Perdido", color: T.red, orden: 4, probabilidad: 0, es_perdido: true },
      ]
    };
    setDb(d => ({ ...d, pipelines: [...d.pipelines, np] }));
    await guardarEnSupa("pipelines", np);
    setPlActivo(np.id); setShowNuevoPL(false); setNuevoPL({ nombre: "", color: T.teal });
  };

  const agregarEtapa = async (targetPl) => {
    if (!nuevaEt.nombre.trim()) return;
    const plObj = targetPl || pipeline;
    if (!plObj) return;
    const et = { id: "e" + uid(), nombre: nuevaEt.nombre.trim(), color: nuevaEt.color, probabilidad: +nuevaEt.probabilidad, orden: plObj?.etapas?.length || 0 };
    const updated = { ...plObj, etapas: [...(plObj.etapas || []), et] };
    actPipeline(updated);
    await guardarEnSupa("pipelines", updated);
    setShowNuevaEt(null); setNuevaEt({ nombre: "", color: T.teal, probabilidad: 50 });
  };

  // MOVE OUTSIDE LATER

  const guardarDeal = async (form) => {
    if (editDeal) {
      const act = { ...editDeal, ...form };

      // --- LOGICA DE AUDITORIA ---
      const camposAObservar = ["titulo", "valor", "responsable", "etapa_id"];
      for (const c of camposAObservar) {
        if (form[c] !== undefined && String(form[c]) !== String(editDeal[c])) {
          const log = {
            id: "aud" + uid(),
            usuario_id: db.usuario?.id,
            usuario_nombre: db.usuario?.name,
            entidad_tipo: "deal",
            entidad_id: editDeal.id,
            campo: c === "etapa_id" ? "Etapa" : (c.charAt(0).toUpperCase() + c.slice(1)),
            valor_anterior: String(editDeal[c] === undefined ? "" : editDeal[c]),
            valor_nuevo: String(form[c]),
            creado: new Date().toISOString()
          };
          // Si es etapa_id, intentamos poner el nombre de la etapa para que sea humano
          if (c === "etapa_id") {
            const pl = db.pipelines?.find(p => p.id === editDeal.pipeline_id);
            log.valor_anterior = pl?.etapas?.find(e => e.id === editDeal[c])?.nombre || editDeal[c];
            log.valor_nuevo = pl?.etapas?.find(e => e.id === form[c])?.nombre || form[c];
          }
          await guardarEnSupa("auditoria", log);
        }
      }

      // 4. NOTIFICACIONES & WEBHOOKS (Phase 40 & 42)
      // DISPARAR WEBHOOKS SEGÚN ETAPA (Phase 42)
      const pl = db.pipelines?.find(p => p.id === form.pipeline_id);
      const etapa = pl?.etapas?.find(e => e.id === form.etapa_id);

      if (etapa && etapa.id !== editDeal.etapa_id) {
        let event = null;
        if (etapa.es_ganado || etapa.es_ganado === true) event = 'deal.ganado';
        else if (etapa.es_perdido || etapa.es_perdido === true) event = 'deal.perdido';

        if (event) {
          const API_URL = getApiUrl(db);
          import("axios").then(axios => {
            axios.default.post(`${API_URL}/api/internal/trigger-webhook`, {
              event,
              payload: { deal: act, pipeline: pl.nombre, etapa: etapa.nombre, user: db.usuario?.name }
            }).catch(() => { });
          });
        }
      }

      // Notificación si cambia el responsable
      if (form.responsable && form.responsable !== editDeal.responsable) {
        const targetUser = db.usuariosApp?.find(u => u.name === form.responsable);
        if (targetUser && targetUser.id !== db.usuario?.id) {
          const noti = {
            id: "not" + uid(),
            usuario_id: targetUser.id,
            titulo: "🤝 Nuevo Lead Asignado",
            mensaje: `Se te ha asignado el lead: ${form.titulo || editDeal.titulo}`,
            tipo: "success",
            url: "pipeline",
            leida: false,
            creado: new Date().toISOString()
          };
          guardarEnSupa("notificaciones", noti);
        }
      }

      const prevDeal = (db.deals || []).find(d => d.id === editDeal.id) || editDeal;
      setDb(d => ({ ...d, deals: d.deals.map(deal => deal.id === editDeal.id ? act : deal) }));
      await guardarEnSupa("deals", act);
      if (act.etapa_id && act.etapa_id !== prevDeal.etapa_id) {
        await ejecutarAutomaciones(act, act.etapa_id, prevDeal.etapa_id);
      } else {
        await ejecutarAutomacionesPorCampo(act, prevDeal);
      }
    } else {
      const nv = { 
        ...form, 
        id: "d" + uid(), 
        creado: new Date().toISOString().slice(0, 10),
        pipeline_id: form.pipeline_id || plActivo || db.pipelines?.[0]?.id,
        etapa_id: form.etapa_id || db.pipelines?.find(p => p.id === (form.pipeline_id || plActivo))?.etapas?.[0]?.id
      };

      // Notificación si se asigna a otro al crear
      if (nv.responsable && nv.responsable !== db.usuario?.name) {
        const targetUser = db.usuariosApp?.find(u => u.name === nv.responsable);
        if (targetUser) {
          const noti = {
            id: "not" + uid(),
            usuario_id: targetUser.id,
            titulo: "🆕 Nuevo Lead",
            mensaje: `Tienes un nuevo lead asignado: ${nv.titulo}`,
            tipo: "info",
            url: "pipeline",
            leida: false,
            creado: new Date().toISOString()
          };
          await guardarEnSupa("notificaciones", noti);
        }
      }

      setDb(d => ({ ...d, deals: [nv, ...d.deals] }));
      await guardarEnSupa("deals", nv);
      await ejecutarAutomaciones(nv, nv.etapa_id, "");
      await ejecutarAutomacionesPorCampo(nv, null);
    }
    setShowDealForm(false); setEditDeal(null); setPreEtapa(null);
  };

  const crearCampo = async () => {
    if (!canManageLeads) return sileo.error("Solo Administradores y Managers pueden configurar campos de leads.");
    if (!nuevoCampo.nombre.trim()) return;

    const cleanOpts = nuevoCampo.tipo === "lista"
      ? (Array.isArray(nuevoCampo.opciones)
          ? nuevoCampo.opciones
          : String(nuevoCampo.opciones || "").split(",").map(o => o.trim()).filter(Boolean))
      : [];

    const visModo = nuevoCampo.vis_modo || "siempre";
    const visPlId = nuevoCampo.vis_pipeline_id || plActivo || db.pipelines?.[0]?.id || "";
    const plVis = (db.pipelines || []).find(p => String(p.id) === String(visPlId)) || (db.pipelines || [])[0];
    const visEtapaId = visModo === "desde_etapa" ? (nuevoCampo.vis_etapa_id || plVis?.etapas?.[0]?.id || "") : "";
    const visEtapaIds = visModo === "solo_etapas" ? (nuevoCampo.vis_etapa_ids || []) : [];

    if (visModo === "solo_etapas" && visEtapaIds.length === 0) {
      return sileo.error("Selecciona al menos una etapa donde aparecerá este campo.");
    }

    const stageCfg = {
      modo: visModo,
      pipeline_id: visModo === "siempre" ? "" : visPlId,
      etapa_id: visEtapaId,
      etapa_ids: visEtapaIds,
      requerido: Boolean(nuevoCampo.requerido)
    };

    // Si estamos editando, mantenemos el ID original
    const campo = {
      id: editandoCampo || ("cf" + uid()),
      nombre: nuevoCampo.nombre.trim(),
      tipo: nuevoCampo.tipo,
      opciones: packFieldOptions(cleanOpts, stageCfg),
      entidad: "deal",
      seccion: nuevoCampo.seccion || "avanzado",
      orden: editandoCampo ? nuevoCampo.orden : (db.campos_personalizados?.length || 0)
    };

    // Sincronizar con Supabase y estado local
    setDb(d => {
       const listaActual = d.campos_personalizados || [];
       const existe = listaActual.find(c => c.id === campo.id);
       const nuevaLista = existe 
         ? listaActual.map(c => c.id === campo.id ? campo : c) 
         : [...listaActual, campo];
       return { ...d, campos_personalizados: nuevaLista };
    });
    
    await guardarEnSupa("campos_personalizados", campo);
    sileo.success(editandoCampo ? "Campo actualizado correctamente." : "Campo creado correctamente.");

    setNuevoCampo(defaultCampoState());
    setEditandoCampo(null);
  };

  const moverCampo = async (id, dir) => {
    if (!canManageLeads) return;
    const allFields = db.campos_personalizados || [];
    const customList = getCustomOnlyFields(allFields).sort((a, b) => (a.orden || 0) - (b.orden || 0));
    const idx = customList.findIndex(c => c.id === id);
    if (idx === -1) return;
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= customList.length) return;

    // Swap ordering values
    const a = { ...customList[idx] };
    const b = { ...customList[targetIdx] };
    const temp = a.orden || idx;
    a.orden = b.orden || targetIdx;
    b.orden = temp === a.orden ? targetIdx : temp;

    const newAll = allFields.map(c => {
      if (c.id === a.id) return a;
      if (c.id === b.id) return b;
      return c;
    });

    setDb(d => ({ ...d, campos_personalizados: newAll }));
    await guardarEnSupa("campos_personalizados", a);
    await guardarEnSupa("campos_personalizados", b);
  };

  const prepararEdicionStdField = (sf) => {
    if (!canManageLeads) return;
    const cfg = getStandardFieldStageConfig(db.campos_personalizados, sf.key);
    const defaultPlId = cfg.pipeline_id || plActivo || db.pipelines?.[0]?.id || "";
    const targetPl = (db.pipelines || []).find(p => String(p.id) === String(defaultPlId)) || (db.pipelines || [])[0];
    setEditandoStdField({
      ...sf,
      vis_modo: cfg.modo || "siempre",
      vis_pipeline_id: defaultPlId,
      vis_etapa_id: cfg.etapa_id || targetPl?.etapas?.[0]?.id || "",
      vis_etapa_ids: cfg.etapa_ids || [],
      requerido: Boolean(cfg.requerido)
    });
  };

  const guardarStdFieldConfig = async (overrideCfg = null) => {
    if (!canManageLeads || !editandoStdField) return;
    const src = overrideCfg || editandoStdField;
    const visModo = src.vis_modo || "siempre";
    const visPlId = src.vis_pipeline_id || plActivo || db.pipelines?.[0]?.id || "";
    const plVis = (db.pipelines || []).find(p => String(p.id) === String(visPlId)) || (db.pipelines || [])[0];
    const visEtapaId = visModo === "desde_etapa" ? (src.vis_etapa_id || plVis?.etapas?.[0]?.id || "") : "";
    const visEtapaIds = visModo === "solo_etapas" ? (src.vis_etapa_ids || []) : [];

    if (visModo === "solo_etapas" && visEtapaIds.length === 0) {
      return sileo.error("Selecciona al menos una etapa donde aparecerá este campo.");
    }

    const existing = findStandardFieldRow(db.campos_personalizados, editandoStdField.key);
    const rowId = existing?.id || getStandardFieldRowId(db.usuario?.org_id, editandoStdField.key);
    const stageCfg = {
      modo: visModo,
      pipeline_id: visModo === "siempre" ? "" : visPlId,
      etapa_id: visEtapaId,
      etapa_ids: visEtapaIds,
      requerido: Boolean(src.requerido),
      std_key: editandoStdField.key
    };

    const row = {
      id: rowId,
      nombre: editandoStdField.label,
      tipo: editandoStdField.tipo || "cadena",
      opciones: packFieldOptions([], stageCfg),
      entidad: "deal_std",
      seccion: editandoStdField.seccion || "detalles",
      orden: 0
    };

    setDb(d => {
      const lista = d.campos_personalizados || [];
      const exists = lista.some(c => c.id === row.id);
      return {
        ...d,
        campos_personalizados: exists ? lista.map(c => c.id === row.id ? row : c) : [...lista, row]
      };
    });

    await guardarEnSupa("campos_personalizados", row);
    sileo.success(`Visibilidad de "${editandoStdField.label}" actualizada.`);
    setEditandoStdField(null);
  };

  const prepararEdicionCampo = (cf) => {
    if (!canManageLeads) return;
    const cfg = getFieldStageConfig(cf);
    setEditandoCampo(cf.id);
    setNuevoCampo({ 
      nombre: cf.nombre, 
      tipo: cf.tipo, 
      opciones: getFieldOptions(cf),
      seccion: cf.seccion || "avanzado",
      orden: cf.orden || 0,
      vis_modo: cfg.modo || "siempre",
      vis_pipeline_id: cfg.pipeline_id || plActivo || db.pipelines?.[0]?.id || "",
      vis_etapa_id: cfg.etapa_id || "",
      vis_etapa_ids: cfg.etapa_ids || [],
      requerido: Boolean(cfg.requerido)
    });
  };

  const eliminarCampo = async (id) => {
    if (!canManageLeads) return;
    if (!confirm("¿Eliminar este campo global? Se borrarán sus valores en todos los deals.")) return;
    setDb(d => ({ ...d, campos_personalizados: d.campos_personalizados.filter(c => c.id !== id) }));
    await eliminarDeSupa("campos_personalizados", id);
  };

  const eliminarDeal = async (id) => {
    if (!confirm("¿Eliminar deal?")) return;
    setDb(d => ({ ...d, deals: d.deals.filter(deal => deal.id !== id) }));
    await eliminarDeSupa("deals", id);
  };

  // --- ACCIONES MASIVAS ---
  const handleBulkStage = async (newEtapaId) => {
    if (!selectedIds.length) return;
    setDb(prev => ({
      ...prev,
      deals: prev.deals.map(d => selectedIds.includes(d.id) ? { ...d, etapa_id: newEtapaId } : d)
    }));
    for (const id of selectedIds) {
      const d = db.deals?.find(x => x.id === id);
      if (d) {
        await guardarEnSupa("deals", { ...d, etapa_id: newEtapaId });
        if (d.etapa_id !== newEtapaId) await ejecutarAutomaciones(d, newEtapaId, d.etapa_id);
      }
    }
    setSelectedIds([]);
  };

  const handleBulkResp = async (newResp) => {
    if (!selectedIds.length) return;
    setDb(prev => ({
      ...prev,
      deals: prev.deals.map(d => selectedIds.includes(d.id) ? { ...d, responsable: newResp } : d)
    }));
    for (const id of selectedIds) {
      const d = db.deals.find(x => x.id === id);
      await guardarEnSupa("deals", { ...d, responsable: newResp });
    }
    setSelectedIds([]);
  };

  const handleBulkDelete = () => {
    if (!selectedIds.length) return;
    setConfirmBulkDelete(true);
  };

  const ejecutarBulkDelete = async () => {
    if (!selectedIds.length || eliminandoBulk) return;
    setEliminandoBulk(true);
    try {
      const idsABorrar = [...selectedIds];
      setDb(prev => ({
        ...prev,
        deals: prev.deals.filter(d => !idsABorrar.includes(d.id))
      }));
      for (const id of idsABorrar) {
        await eliminarDeSupa("deals", id);
      }
      setSelectedIds([]);
      setConfirmBulkDelete(false);
      sileo.success(idsABorrar.length === 1 ? "Lead eliminado correctamente." : `${idsABorrar.length} leads eliminados correctamente.`);
    } finally {
      setEliminandoBulk(false);
    }
  };

  const handleBulkImport = async (data) => {
    const nuevosDeals = data.map(item => {
      const titulo = item.titulo || item.title || "Negocio Sin Título";
      
      // Resolve Contact ID
      const contactoNombre = item.contacto || item.contact || "";
      const contacto = db.contactos?.find(c => c.nombre.toLowerCase() === contactoNombre.toLowerCase());
      
      // Resolve Company ID
      const empresaNombre = item.empresa || item.company || "";
      const empresa = db.empresas?.find(e => e.nombre.toLowerCase() === empresaNombre.toLowerCase());

      return {
        id: "d" + uid(),
        titulo,
        valor: Number(item.valor || item.value || 0),
        prob: Number(item.probabilidad || item.probability || 50),
        fecha_cierre: item.fecha_cierre || item.closing_date || "",
        contacto_id: contacto?.id || "",
        empresa_id: empresa?.id || "",
        pipeline_id: plActivo,
        etapa_id: pipeline?.etapas?.[0]?.id || "",
        responsable: item.responsable || item.owner || db.usuario?.name || "",
        etiquetas: (item.etiquetas || item.tags || "").split(",").map(t => t.trim()).filter(Boolean),
        notas: item.notas || item.notes || "",
        creado: new Date().toISOString().slice(0, 10),
        archivos: [],
        custom_fields: {}
      };
    });

    setDb(d => ({ ...d, deals: [...nuevosDeals, ...d.deals] }));
    await guardarEnSupa("deals", nuevosDeals);
    sileo.success(`${nuevosDeals.length} negocios importados correctamente`);
  };

  const handleExport = () => {
    // Flatten deals and map Contact/Company names
    const data = (db.deals || []).filter(d => d.pipeline_id === plActivo).map(d => {
      const contacto = (db.contactos || []).find(c => c.id === d.contacto_id);
      const empresa = (db.empresas || []).find(e => e.id === d.empresa_id);
      const etapa = (pipeline?.etapas || []).find(et => et.id === d.etapa_id);

      return {
        Título: d.titulo || "Sin Título",
        Valor: d.valor || 0,
        Probabilidad: (d.prob || 0) + "%",
        Etapa: etapa?.nombre || "N/A",
        Contacto: contacto?.nombre || "N/A",
        Empresa: empresa?.nombre || "N/A",
        Responsable: d.responsable || "Sin asignar",
        "Fecha Cierre": d.fecha_cierre || "N/A",
        Creado: d.creado || "N/A",
        Etiquetas: Array.isArray(d.etiquetas) ? d.etiquetas.join(", ") : "",
        Notas: d.notas || ""
      };
    });
    exportToExcel(data, `pipeline_${pipeline?.nombre || "ventas"}`, "Negocios");
  };

  const renderConfigCamposModal = () => {
    if (!canManageLeads) return null;
    const customList = getCustomOnlyFields(db.campos_personalizados).sort((a, b) => (a.orden || 0) - (b.orden || 0));
    const plVis = (db.pipelines || []).find(p => String(p.id) === String(nuevoCampo.vis_pipeline_id)) || pipeline || (db.pipelines || [])[0];
    const etapasVis = plVis?.etapas || [];
    const currentOpts = Array.isArray(nuevoCampo.opciones)
      ? nuevoCampo.opciones
      : (nuevoCampo.opciones ? String(nuevoCampo.opciones).split(",").map(o => o.trim()).filter(Boolean) : []);

    const stdPlVis = editandoStdField
      ? ((db.pipelines || []).find(p => String(p.id) === String(editandoStdField.vis_pipeline_id)) || pipeline || (db.pipelines || [])[0])
      : (pipeline || (db.pipelines || [])[0]);
    const stdEtapasVis = stdPlVis?.etapas || [];

    const stdConfiguredCount = STANDARD_LEAD_FIELDS.filter(sf => {
      const cfg = getStandardFieldStageConfig(db.campos_personalizados, sf.key);
      return cfg.modo !== "siempre" || cfg.requerido;
    }).length;

    const closeModal = () => {
      setShowConfigCampos(false);
      setEditandoCampo(null);
      setEditandoStdField(null);
      setNuevoCampo(defaultCampoState());
    };

    return (
      <Modal open={showConfigCampos} onClose={closeModal} title="Configurar Campos de Leads" width={600}>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {/* TABS: TODOS LOS CAMPOS DEL LEAD vs PERSONALIZADOS */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4, background: T.bg0, padding: 4, borderRadius: 8, border: `1px solid ${T.border}` }}>
            <button
              type="button"
              onClick={() => { setCamposModalTab("estandar"); setEditandoCampo(null); }}
              style={{
                padding: "8px 10px",
                borderRadius: 6,
                border: "none",
                cursor: "pointer",
                fontFamily: "inherit",
                fontSize: 12,
                fontWeight: 600,
                background: camposModalTab === "estandar" ? T.teal : "transparent",
                color: camposModalTab === "estandar" ? T.btnText : T.whiteDim,
                transition: "all .15s"
              }}
            >
              Campos del Lead ({STANDARD_LEAD_FIELDS.length}){stdConfiguredCount > 0 ? ` · ${stdConfiguredCount}` : ""}
            </button>
            <button
              type="button"
              onClick={() => { setCamposModalTab("personalizados"); setEditandoStdField(null); }}
              style={{
                padding: "8px 10px",
                borderRadius: 6,
                border: "none",
                cursor: "pointer",
                fontFamily: "inherit",
                fontSize: 12,
                fontWeight: 600,
                background: camposModalTab === "personalizados" ? T.teal : "transparent",
                color: camposModalTab === "personalizados" ? T.btnText : T.whiteDim,
                transition: "all .15s"
              }}
            >
              Personalizados ({customList.length})
            </button>
          </div>

          {camposModalTab === "estandar" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ fontSize: 12, color: T.whiteDim, lineHeight: 1.45 }}>
                Elige desde qué etapa aparece cada campo dentro de la ficha del lead. Al llenarlo también podrás disparar reglas en <strong style={{ color: T.white }}>Automatizaciones</strong>.
              </div>

              {editandoStdField && (
                <div style={{ background: T.bg0, padding: 14, borderRadius: 8, border: `1px solid ${T.teal}`, display: "flex", flexDirection: "column", gap: 11 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <div>
                      <div style={{ fontSize: 10, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em" }}>
                        {editandoStdField.seccionLabel}
                      </div>
                      <h4 style={{ margin: "2px 0 0", fontSize: 13.5, fontWeight: 700, color: T.white }}>
                        {editandoStdField.label}
                      </h4>
                    </div>
                    <Btn variant="fantasma" size="xs" onClick={() => setEditandoStdField(null)} style={{ color: T.red }}>
                      Cancelar
                    </Btn>
                  </div>

                  <Campo label="Aparición por Etapa">
                    <Sel
                      value={editandoStdField.vis_modo || "siempre"}
                      onChange={e => {
                        const nextModo = e.target.value;
                        const firstEtId = stdEtapasVis[0]?.id || "";
                        setEditandoStdField(p => ({
                          ...p,
                          vis_modo: nextModo,
                          vis_pipeline_id: p.vis_pipeline_id || stdPlVis?.id || "",
                          vis_etapa_id: p.vis_etapa_id || firstEtId,
                          vis_etapa_ids: p.vis_etapa_ids?.length ? p.vis_etapa_ids : (firstEtId ? [firstEtId] : [])
                        }));
                      }}
                    >
                      <option value="siempre">Todas las etapas</option>
                      <option value="desde_etapa">Desde una etapa en adelante</option>
                      <option value="solo_etapas">Solo en etapas seleccionadas</option>
                    </Sel>
                  </Campo>

                  {(editandoStdField.vis_modo === "desde_etapa" || editandoStdField.vis_modo === "solo_etapas") && (
                    <div style={{ padding: 12, background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 7, display: "flex", flexDirection: "column", gap: 10 }}>
                      <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: editandoStdField.vis_modo === "desde_etapa" ? "1fr 1fr" : "1fr", gap: 10 }}>
                        <Campo label="Pipeline">
                          <Sel
                            value={editandoStdField.vis_pipeline_id || stdPlVis?.id || ""}
                            onChange={e => {
                              const pid = e.target.value;
                              const targetPl = (db.pipelines || []).find(p => String(p.id) === String(pid));
                              const firstEt = targetPl?.etapas?.[0]?.id || "";
                              setEditandoStdField(p => ({
                                ...p,
                                vis_pipeline_id: pid,
                                vis_etapa_id: firstEt,
                                vis_etapa_ids: firstEt ? [firstEt] : []
                              }));
                            }}
                          >
                            {(db.pipelines || []).map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                          </Sel>
                        </Campo>

                        {editandoStdField.vis_modo === "desde_etapa" && (
                          <Campo label="Aparece desde la etapa">
                            <Sel
                              value={editandoStdField.vis_etapa_id || stdEtapasVis[0]?.id || ""}
                              onChange={e => setEditandoStdField(p => ({ ...p, vis_etapa_id: e.target.value }))}
                            >
                              {stdEtapasVis.map((et, idx) => (
                                <option key={et.id} value={et.id}>{idx + 1}. {et.nombre}</option>
                              ))}
                            </Sel>
                          </Campo>
                        )}
                      </div>

                      {editandoStdField.vis_modo === "solo_etapas" && (
                        <div>
                          <div style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em", marginBottom: 6 }}>
                            Selecciona las etapas donde será visible
                          </div>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                            {stdEtapasVis.map(et => {
                              const checked = (editandoStdField.vis_etapa_ids || []).includes(et.id);
                              return (
                                <button
                                  key={et.id}
                                  type="button"
                                  onClick={() => {
                                    setEditandoStdField(p => {
                                      const curr = p.vis_etapa_ids || [];
                                      const next = curr.includes(et.id) ? curr.filter(x => x !== et.id) : [...curr, et.id];
                                      return { ...p, vis_etapa_ids: next };
                                    });
                                  }}
                                  style={{
                                    padding: "5px 10px",
                                    borderRadius: 6,
                                    fontSize: 11.5,
                                    fontWeight: 600,
                                    cursor: "pointer",
                                    border: `1px solid ${checked ? T.teal : T.border}`,
                                    background: checked ? T.teal : T.bg0,
                                    color: checked ? T.btnText : T.whiteDim,
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 5
                                  }}
                                >
                                  {checked && <Ico k="check" size={11} />}
                                  {et.nombre}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div style={{ fontSize: 11, color: T.whiteDim, lineHeight: 1.45 }}>
                        {editandoStdField.vis_modo === "desde_etapa"
                          ? "Este campo permanecerá oculto en etapas anteriores y aparecerá automáticamente al llegar a esta etapa y siguientes."
                          : "Este campo aparecerá únicamente cuando el lead se encuentre en las etapas marcadas."}
                      </div>
                    </div>
                  )}

                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: T.white, cursor: "pointer", userSelect: "none" }}>
                    <input
                      type="checkbox"
                      checked={Boolean(editandoStdField.requerido)}
                      onChange={e => setEditandoStdField(p => ({ ...p, requerido: e.target.checked }))}
                    />
                    <span>Marcar como campo requerido (*) al aparecer en la etapa</span>
                  </label>

                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <Btn onClick={() => guardarStdFieldConfig()} style={{ flex: 1 }}>
                      Guardar visibilidad del campo
                    </Btn>
                    {(editandoStdField.vis_modo !== "siempre" || editandoStdField.requerido) && (
                      <Btn
                        variant="secundario"
                        onClick={() => guardarStdFieldConfig({ ...editandoStdField, vis_modo: "siempre", vis_etapa_id: "", vis_etapa_ids: [], requerido: false })}
                      >
                        Todas las etapas
                      </Btn>
                    )}
                  </div>
                </div>
              )}

              <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                {STANDARD_LEAD_FIELDS.map(sf => {
                  const cfg = getStandardFieldStageConfig(db.campos_personalizados, sf.key);
                  const visLabel = getStandardFieldVisibilityLabel(db.campos_personalizados, sf.key, db.pipelines);
                  const isEditingThis = editandoStdField?.key === sf.key;
                  return (
                    <div
                      key={sf.key}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 10,
                        background: isEditingThis ? T.bg0 : T.bg1,
                        padding: "9px 12px",
                        borderRadius: 7,
                        border: `1px solid ${isEditingThis ? T.teal : T.border}`
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 600, color: T.white, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <span>{sf.label}{cfg.requerido ? " *" : ""}</span>
                          <span style={{ fontSize: 10, fontWeight: 600, padding: "1px 6px", borderRadius: 4, background: cfg.modo === "siempre" ? T.bg2 : T.teal, color: cfg.modo === "siempre" ? T.whiteDim : T.btnText, border: `1px solid ${cfg.modo === "siempre" ? T.border : T.teal}` }}>
                            {visLabel}
                          </span>
                        </div>
                        <div style={{ fontSize: 10.5, color: T.whiteDim, marginTop: 2, textTransform: "uppercase" }}>
                          {sf.seccionLabel}
                        </div>
                      </div>
                      <Btn
                        variant={isEditingThis ? "primario" : "secundario"}
                        size="sm"
                        onClick={() => prepararEdicionStdField(sf)}
                        style={{ height: 28, padding: "0 10px", fontSize: 11.5, flexShrink: 0 }}
                      >
                        <Ico k="edit" size={11} /> Etapa
                      </Btn>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={{ background: T.bg0, padding: 14, borderRadius: 8, border: `1px solid ${T.border}` }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                  <h4 style={{ margin: 0, fontSize: 12.5, fontWeight: 700, color: T.white, textTransform: "uppercase", letterSpacing: ".04em" }}>
                    {editandoCampo ? "Editar Campo" : "Crear Nuevo Campo"}
                  </h4>
                  {editandoCampo && (
                    <Btn variant="fantasma" size="xs" onClick={() => { setEditandoCampo(null); setNuevoCampo(defaultCampoState()); }} style={{ color: T.red }}>
                      Cancelar edición
                    </Btn>
                  )}
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 11 }}>
                  <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 10 }}>
                    <Campo label="Nombre del Campo">
                      <Inp value={nuevoCampo.nombre} onChange={e => setNuevoCampo(p => ({ ...p, nombre: e.target.value }))} placeholder="Ej: Verificación de Pago" />
                    </Campo>
                    <Campo label="Sección en el Lead">
                      <Sel value={nuevoCampo.seccion || "avanzado"} onChange={e => setNuevoCampo(p => ({ ...p, seccion: e.target.value }))}>
                        <option value="detalles">Información Central</option>
                        <option value="relaciones">Relaciones</option>
                        <option value="avanzado">Atributos Personalizados</option>
                      </Sel>
                    </Campo>
                  </div>

                  <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    <Campo label="Tipo de Dato">
                      <Sel value={nuevoCampo.tipo} onChange={e => setNuevoCampo(p => ({ ...p, tipo: e.target.value }))}>
                        <option value="cadena">Texto</option>
                        <option value="lista">Lista desplegable</option>
                        <option value="fecha">Fecha</option>
                        <option value="dinero">Dinero ($)</option>
                        <option value="numero">Número</option>
                        <option value="si_no">Sí / No</option>
                      </Sel>
                    </Campo>
                    <Campo label="Aparición por Etapa">
                      <Sel
                        value={nuevoCampo.vis_modo || "siempre"}
                        onChange={e => {
                          const nextModo = e.target.value;
                          const firstEtId = etapasVis[0]?.id || "";
                          setNuevoCampo(p => ({
                            ...p,
                            vis_modo: nextModo,
                            vis_pipeline_id: p.vis_pipeline_id || plVis?.id || "",
                            vis_etapa_id: p.vis_etapa_id || firstEtId,
                            vis_etapa_ids: p.vis_etapa_ids?.length ? p.vis_etapa_ids : (firstEtId ? [firstEtId] : [])
                          }));
                        }}
                      >
                        <option value="siempre">Todas las etapas</option>
                        <option value="desde_etapa">Desde una etapa en adelante</option>
                        <option value="solo_etapas">Solo en etapas seleccionadas</option>
                      </Sel>
                    </Campo>
                  </div>

                  {(nuevoCampo.vis_modo === "desde_etapa" || nuevoCampo.vis_modo === "solo_etapas") && (
                    <div style={{ padding: 12, background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 7, display: "flex", flexDirection: "column", gap: 10 }}>
                      <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: nuevoCampo.vis_modo === "desde_etapa" ? "1fr 1fr" : "1fr", gap: 10 }}>
                        <Campo label="Pipeline">
                          <Sel
                            value={nuevoCampo.vis_pipeline_id || plVis?.id || ""}
                            onChange={e => {
                              const pid = e.target.value;
                              const targetPl = (db.pipelines || []).find(p => String(p.id) === String(pid));
                              const firstEt = targetPl?.etapas?.[0]?.id || "";
                              setNuevoCampo(p => ({
                                ...p,
                                vis_pipeline_id: pid,
                                vis_etapa_id: firstEt,
                                vis_etapa_ids: firstEt ? [firstEt] : []
                              }));
                            }}
                          >
                            {(db.pipelines || []).map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                          </Sel>
                        </Campo>

                        {nuevoCampo.vis_modo === "desde_etapa" && (
                          <Campo label="Aparece desde la etapa">
                            <Sel
                              value={nuevoCampo.vis_etapa_id || etapasVis[0]?.id || ""}
                              onChange={e => setNuevoCampo(p => ({ ...p, vis_etapa_id: e.target.value }))}
                            >
                              {etapasVis.map((et, idx) => (
                                <option key={et.id} value={et.id}>{idx + 1}. {et.nombre}</option>
                              ))}
                            </Sel>
                          </Campo>
                        )}
                      </div>

                      {nuevoCampo.vis_modo === "solo_etapas" && (
                        <div>
                          <div style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em", marginBottom: 6 }}>
                            Selecciona las etapas donde será visible
                          </div>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                            {etapasVis.map(et => {
                              const checked = (nuevoCampo.vis_etapa_ids || []).includes(et.id);
                              return (
                                <button
                                  key={et.id}
                                  type="button"
                                  onClick={() => {
                                    setNuevoCampo(p => {
                                      const curr = p.vis_etapa_ids || [];
                                      const next = curr.includes(et.id) ? curr.filter(x => x !== et.id) : [...curr, et.id];
                                      return { ...p, vis_etapa_ids: next };
                                    });
                                  }}
                                  style={{
                                    padding: "5px 10px",
                                    borderRadius: 6,
                                    fontSize: 11.5,
                                    fontWeight: 600,
                                    cursor: "pointer",
                                    border: `1px solid ${checked ? T.teal : T.border}`,
                                    background: checked ? T.teal : T.bg0,
                                    color: checked ? T.btnText : T.whiteDim,
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 5
                                  }}
                                >
                                  {checked && <Ico k="check" size={11} />}
                                  {et.nombre}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div style={{ fontSize: 11, color: T.whiteDim, lineHeight: 1.45 }}>
                        {nuevoCampo.vis_modo === "desde_etapa"
                          ? "El campo permanecerá oculto en etapas anteriores y aparecerá automáticamente al llegar a esta etapa y siguientes."
                          : "El campo aparecerá únicamente cuando el lead se encuentre en las etapas marcadas."}
                      </div>
                    </div>
                  )}

                  {nuevoCampo.tipo === "lista" && (
                    <Campo label="Opciones de la Lista">
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        <Inp
                          placeholder="Escribe una opción y pulsa Enter..."
                          onKeyDown={e => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              const val = e.target.value.trim();
                              if (val && !currentOpts.includes(val)) {
                                setNuevoCampo(p => ({ ...p, opciones: [...currentOpts, val] }));
                              }
                              e.target.value = "";
                            }
                          }}
                        />
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, minHeight: 36, padding: "7px 10px", background: T.bg1, border: `1px dashed ${T.borderHi}`, borderRadius: 6 }}>
                          {currentOpts.map((opt, i) => (
                            <div key={i} style={{ display: "inline-flex", alignItems: "center", gap: 6, background: T.bg2, color: T.white, padding: "3px 9px", borderRadius: 5, fontSize: 11.5, fontWeight: 600, border: `1px solid ${T.border}` }}>
                              {opt}
                              <button type="button" onClick={() => setNuevoCampo(p => ({ ...p, opciones: currentOpts.filter(o => o !== opt) }))} style={{ background: "none", border: "none", color: T.whiteDim, cursor: "pointer", padding: 0, display: "flex" }}>
                                <Ico k="x" size={10} />
                              </button>
                            </div>
                          ))}
                          {currentOpts.length === 0 && (
                            <span style={{ fontSize: 11.5, color: T.whiteDim }}>Sin opciones añadidas...</span>
                          )}
                        </div>
                      </div>
                    </Campo>
                  )}

                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: T.white, cursor: "pointer", userSelect: "none" }}>
                    <input
                      type="checkbox"
                      checked={Boolean(nuevoCampo.requerido)}
                      onChange={e => setNuevoCampo(p => ({ ...p, requerido: e.target.checked }))}
                    />
                    <span>Marcar como campo requerido (*) al aparecer en la etapa</span>
                  </label>

                  <Btn onClick={crearCampo} disabled={!nuevoCampo.nombre.trim()} style={{ marginTop: 4 }}>
                    {editandoCampo ? "Guardar cambios del campo" : "Crear campo de lead"}
                  </Btn>
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em" }}>
                  Campos personalizados ({customList.length})
                </div>
                {customList.map((cf, idx, arr) => {
                  const visLabel = getFieldVisibilityLabel(cf, db.pipelines);
                  const cfg = getFieldStageConfig(cf);
                  return (
                    <div key={cf.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, background: T.bg1, padding: "9px 12px", borderRadius: 7, border: `1px solid ${T.border}` }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 600, color: T.white, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <span>{cf.nombre}{cfg.requerido ? " *" : ""}</span>
                          <span style={{ fontSize: 10, fontWeight: 600, padding: "1px 6px", borderRadius: 4, background: cfg.modo === "siempre" ? T.bg2 : T.teal, color: cfg.modo === "siempre" ? T.whiteDim : T.btnText, border: `1px solid ${cfg.modo === "siempre" ? T.border : T.teal}` }}>
                            {visLabel}
                          </span>
                        </div>
                        <div style={{ fontSize: 10.5, color: T.whiteDim, marginTop: 2, textTransform: "uppercase" }}>
                          {cf.seccion || "avanzado"} · {cf.tipo}
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 4, alignItems: "center", flexShrink: 0 }}>
                        <div style={{ display: "flex", flexDirection: "column" }}>
                          <button disabled={idx === 0} onClick={() => moverCampo(cf.id, -1)} style={{ background: "none", border: "none", color: idx === 0 ? T.whiteFade : T.white, cursor: "pointer", padding: 0 }}><Ico k="chevron-down" size={10} style={{ transform: "rotate(180deg)" }} /></button>
                          <button disabled={idx === arr.length - 1} onClick={() => moverCampo(cf.id, 1)} style={{ background: "none", border: "none", color: idx === arr.length - 1 ? T.whiteFade : T.white, cursor: "pointer", padding: 0 }}><Ico k="chevron-down" size={10} /></button>
                        </div>
                        <Btn variant="fantasma" size="sm" onClick={() => prepararEdicionCampo(cf)} style={{ color: T.whiteDim }} title="Editar"><Ico k="edit" size={12} /></Btn>
                        <Btn variant="fantasma" size="sm" onClick={() => eliminarCampo(cf.id)} style={{ color: T.red }} title="Eliminar"><Ico k="trash" size={12} /></Btn>
                      </div>
                    </div>
                  );
                })}
                {customList.length === 0 && <Vacio text="No hay campos personalizados." />}
              </div>
            </div>
          )}
        </div>
      </Modal>
    );
  };

  if (showDealForm) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10, paddingBottom: 10, borderBottom: `1px solid ${T.border}` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Btn variant="secundario" size="sm" onClick={() => { setShowDealForm(false); setEditDeal(null); }}>
              <Ico k="arrow" size={13} style={{ transform: "rotate(180deg)" }} /> Volver
            </Btn>
            <div>
              <div style={{ fontSize: 10.5, color: T.whiteDim, fontWeight: 500 }}>{pipeline?.nombre || "Pipeline"} / {editDeal ? "Detalle del Lead" : "Nuevo Lead"}</div>
              <h2 style={{ margin: 0, fontSize: 15.5, fontWeight: 600, color: T.white, letterSpacing: "-0.02em" }}>{editDeal ? (f.titulo || "Sin título") : "Nuevo Lead"}</h2>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Btn variant="secundario" size="sm" onClick={() => { setShowDealForm(false); setEditDeal(null); }}>Descartar</Btn>
            <Btn variant="primario" size="sm" onClick={() => guardarDeal(f)}>Guardar cambios</Btn>
          </div>
        </div>

        <FormDeal
          db={db}
          setDb={setDb}
          f={f}
          setF={setF}
          editDeal={editDeal}
          onGuardar={guardarDeal}
          onCancelar={() => { setShowDealForm(false); setEditDeal(null); }}
          guardarEnSupa={guardarEnSupa}
          eliminarDeSupa={eliminarDeSupa}
          ejecutarAutomaciones={ejecutarAutomaciones}
          ejecutarAutomacionesPorCampo={ejecutarAutomacionesPorCampo}
          canManageLeads={canManageLeads}
          setModulo={setModulo}
          setShowConfigCampos={setShowConfigCampos}
          focusEmailId={focusEmailId}
          setFocusEmailId={setFocusEmailId}
          focusDealId={focusDealId}
          setFocusDealId={setFocusDealId}
          setFocusContactoId={setFocusContactoId}
        />

        {renderConfigCamposModal()}
      </div>
    );
  }

  if (showNuevoPL) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, paddingBottom: 14, borderBottom: `1px solid ${T.border}` }}>
          <Btn variant="secundario" onClick={() => setShowNuevoPL(false)}>
            <Ico k="arrow" size={14} style={{ transform: "rotate(180deg)" }} /> Volver al Pipeline
          </Btn>
          <div>
            <div style={{ fontSize: 11, color: T.whiteDim, fontWeight: 500 }}>Pipeline CRM / Configuración</div>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: T.white, letterSpacing: "-0.02em" }}>Crear Nuevo Pipeline</h2>
          </div>
        </div>

        <Tarjeta style={{ maxWidth: 560, padding: 24, display: "flex", flexDirection: "column", gap: 18 }}>
          <Campo label="Nombre del Pipeline">
            <Inp value={nuevoPL.nombre} onChange={e => setNuevoPL(p => ({ ...p, nombre: e.target.value }))} placeholder="ej. Ventas Enterprise, Partnerships..." />
          </Campo>
          <div>
            <span style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em", display: "block", marginBottom: 8 }}>Color identificador</span>
            <SelColor value={nuevoPL.color} onChange={c => setNuevoPL(p => ({ ...p, color: c }))} />
          </div>
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", paddingTop: 12, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" onClick={() => setShowNuevoPL(false)}>Cancelar</Btn>
            <Btn onClick={crearPipeline} disabled={!nuevoPL.nombre.trim()}>Crear Pipeline</Btn>
          </div>
        </Tarjeta>
      </div>
    );
  }

  return (
    <div>
      <EncabezadoSeccion title="Pipeline CRM" sub="Gestiona tus oportunidades en etapas visuales"
        actions={
           <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <MenuVistas value={tab} onChange={setTab} canConfigure={canManageLeads} />
            {canManageLeads && (
              <Btn variant="secundario" onClick={() => setShowConfigCampos(true)} title="Configurar Campos de Leads"><Ico k="cog" size={14} /> Campos</Btn>
            )}
            <MenuDatos onImport={() => setShowImport(true)} onExport={handleExport} />
            <Btn onClick={() => { setEditDeal(null); setPreEtapa(null); setShowDealForm(true); }}><Ico k="plus" size={14} />Nuevo Deal</Btn>
          </div>
        } />

      {showConfetti && (
        <div style={{ position: "fixed", inset: 0, zIndex: 9999, pointerEvents: "none", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
          {[...Array(50)].map((_, i) => (
            <div key={i} style={{
              position: "absolute",
              width: 10,
              height: 10,
              background: [T.teal, T.green, "#FFD700", "#FF4500", "#1E90FF"][i % 5],
              borderRadius: i % 2 === 0 ? "50%" : "0",
              top: "-10%",
              left: `${Math.random() * 100}%`,
              opacity: 0.8,
              animation: `confetti-fall ${1 + Math.random() * 2}s linear forwards`,
              animationDelay: `${Math.random() * 2}s`
            }} />
          ))}
          <style>{`
             @keyframes confetti-fall {
               0% { transform: translateY(0) rotate(0deg); opacity: 1; }
               100% { transform: translateY(110vh) rotate(720deg); opacity: 0; }
             }
           `}</style>
          <div style={{ background: "rgba(0,0,0,0.8)", padding: "20px 40px", borderRadius: 20, border: `2px solid ${T.green}`, color: "#fff", fontSize: 24, fontWeight: 900, boxShadow: "var(--shadow-xl)", animation: "pop-in 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275)" }}>
            🎉 ¡DEAL GANADO! 🚀
          </div>
          <style>{`
             @keyframes pop-in {
               0% { transform: scale(0.5); opacity: 0; }
               100% { transform: scale(1); opacity: 1; }
             }
           `}</style>
        </div>
      )}


      <div style={{ display: "flex", gap: 10, marginBottom: 16, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, background: T.bg1, border: `1px solid ${T.borderHi}`, borderRadius: 10, padding: "2px 12px", boxShadow: "0 2px 4px rgba(0,0,0,0.02)", flex: "1 1 200px", minWidth: 0 }}>
          <span style={{ fontSize: 12.5, fontWeight: 700, color: T.whiteDim, whiteSpace: "nowrap" }}>Pipeline:</span>
          <Sel
            value={plActivo}
            onChange={e => setPlActivo(e.target.value)}
            style={{ flex: 1, minWidth: 0 }}
            innerStyle={{ background: "transparent", border: "none", padding: "6px 0", height: "auto" }}>
            {db.pipelines?.map(pl => <option key={pl.id} value={pl.id}>{pl.nombre} ({db.deals?.filter(d => d.pipeline_id === pl.id).length})</option>)}
          </Sel>
        </div>

        <div style={{ background: T.bg1, border: `1px solid ${T.borderHi}`, borderRadius: 10, padding: "2px 6px", maxWidth: "100%", overflowX: "auto" }}>
          <ControlSegmentado
            value={filtroRapido}
            onChange={setFiltroRapido}
            options={[
              { value: "todos", label: "Todos", icon: "board" },
              { value: "mios", label: "Mis Leads", icon: "users" },
              { value: "frios", label: "Fríos", icon: "clock" },
              { value: "cierre", label: "Cierre Próximo", icon: "calendar" }
            ]}
          />
        </div>

        <div style={{ display: "flex", alignItems: "center", background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 6, padding: "0 10px", height: 34, gap: 8, flex: "1 1 180px", minWidth: 0 }}>
          <Ico k="search" size={14} style={{ color: T.whiteDim }} />
          <input
            type="text"
            placeholder="Buscar por título o contacto..."
            value={busqueda}
            onChange={e => setBusqueda(e.target.value)}
            style={{ border: "none", background: "transparent", color: T.white, fontSize: 12.5, outline: "none", width: "100%", fontFamily: "inherit" }}
          />
          <button type="button" onClick={() => setShowFiltros(!showFiltros)} style={{ background: "none", border: "none", borderLeft: `1px solid ${T.border}`, paddingLeft: 10, cursor: "pointer", display: "flex", alignItems: "center", color: showFiltros ? T.white : T.whiteDim }}>
            <Ico k="filter" size={13} />
          </button>
        </div>

        {canManageLeads && (
          <Btn variant="secundario" size="sm" onClick={() => {
              if(!checkPlanLimit(db, "pipelines")) return sileo.error(getPlanLimitError("pipelines"));
              setShowNuevoPL(true);
            }} style={{ height: 34, padding: "0 12px" }}><Ico k="plus" size={13} /> Nuevo Pipeline</Btn>
        )}
      </div>

      {showFiltros && (
        <div style={{ background: T.bg1, border: `1px solid ${T.borderHi}`, borderRadius: 12, padding: 16, marginBottom: 20, display: "flex", gap: 20, flexWrap: "wrap", alignItems: "flex-end", animation: "slide-down 0.2s ease-out" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase" }}>Responsable</span>
            <select value={fResp} onChange={e => setFResp(e.target.value)} style={{ background: T.bg2, color: T.white, border: `1px solid ${T.borderHi}`, borderRadius: 8, padding: "6px 12px", fontSize: 13, cursor: "pointer", outline: "none" }}>
              <option value="todos">Todos los responsables</option>
              {(db.usuariosApp || []).filter(u => !u.org_id || u.org_id === db.usuario?.org_id).map(u => <option key={u.id} value={u.name}>{u.name}</option>)}
            </select>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase" }}>Empresa</span>
            <select value={fEmpresa} onChange={e => setFEmpresa(e.target.value)} style={{ background: T.bg2, color: T.white, border: `1px solid ${T.borderHi}`, borderRadius: 8, padding: "6px 12px", fontSize: 13, cursor: "pointer", outline: "none" }}>
              <option value="todas">Todas las empresas</option>
              {db.empresas?.map(emp => <option key={emp.id} value={emp.id}>{emp.nombre}</option>)}
            </select>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase" }}>Fecha Creación</span>
            <select value={fFecha} onChange={e => setFFecha(e.target.value)} style={{ background: T.bg2, color: T.white, border: `1px solid ${T.borderHi}`, borderRadius: 8, padding: "6px 12px", fontSize: 13, cursor: "pointer", outline: "none" }}>
              <option value="todas">Cualquier fecha</option>
              <option value="hoy">Creados Hoy</option>
              <option value="semana">Últimos 7 días</option>
              <option value="mes">Este mes</option>
            </select>
          </div>
          <Btn variant="fantasma" size="sm" onClick={() => { setBusqueda(""); setFResp("todos"); setFFecha("todas"); setFEmpresa("todas"); }} style={{ color: T.red }}>Limpiar</Btn>
          <style>{`@keyframes slide-down { from { opacity:0; transform:translateY(-10px); } to { opacity:1; transform:translateY(0); } }`}</style>
        </div>
      )}

      {/* KANBAN CORPORATIVO MONOCROMÁTICO */}
      {tab === "kanban" && pipeline && (
        <div className="crm-scroll-x" style={{ display: "flex", gap: 12, overflowX: "auto", paddingBottom: 16, minHeight: "calc(100dvh - 230px)", alignItems: "stretch" }}>
          {pipeline.etapas?.map((etapa, etapaIdx) => {
            const etapaIdsValidas = new Set((pipeline.etapas || []).map(e => e.id));
            const etDeals = plDeals.filter(d => {
              if (d.etapa_id === etapa.id) return true;
              if (etapaIdx === 0 && !etapaIdsValidas.has(d.etapa_id)) return true;
              return false;
            });
            const isOver = dragSobre === etapa.id;
            const totalEtapa = etDeals.reduce((s, d) => s + (d.valor || 0), 0);
            const nombreLower = String(etapa.nombre || "").toLowerCase();
            const dotColor = nombreLower.includes("ganad") ? T.green : nombreLower.includes("perdid") ? T.red : T.teal;
            return (
              <div key={etapa.id}
                style={{ 
                  flex: "1 0 236px",
                  minWidth: 236,
                  maxWidth: 310,
                  display: "flex",
                  flexDirection: "column",
                  borderRadius: 8, 
                  background: isOver ? T.bg3 : T.bg2, 
                  border: `1px solid ${isOver ? T.teal : T.border}`, 
                  transition: "border-color .15s ease, background .15s ease", 
                  overflow: "hidden"
                }}
                onDragOver={e => { e.preventDefault(); setDragSobre(etapa.id); }}
                onDrop={async e => {
                  e.preventDefault();
                  if (dragDeal) {
                    await moverDealEtapa(dragDeal, etapa.id);
                  }
                  setDragDeal(null); setDragSobre(null);
                }}
                onDragLeave={() => setDragSobre(null)}>

                {/* CABECERA SOBRIA CORPORATIVA */}
                <div style={{ background: T.bg1, padding: "12px 14px", borderBottom: `1px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                      <span style={{ width: 7, height: 7, borderRadius: "50%", background: dotColor, flexShrink: 0 }} />
                      <div style={{ fontSize: 11.5, fontWeight: 600, color: T.white, textTransform: "uppercase", letterSpacing: ".05em", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{etapa.nombre}</div>
                    </div>
                    <span style={{ background: T.bg2, color: T.whiteOff, border: `1px solid ${T.border}`, borderRadius: 5, padding: "1px 7px", fontSize: 10.5, fontWeight: 600, flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>{etDeals.length}</span>
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: T.whiteDim, fontVariantNumeric: "tabular-nums" }}>{money(totalEtapa)}</div>
                </div>

                {/* BOTÓN AGREGAR */}
                <button onClick={() => { setEditDeal(null); setPreEtapa(etapa.id); setShowDealForm(true); }}
                  style={{ background: "transparent", border: "none", borderBottom: `1px solid ${T.border}`, padding: "8px 14px", color: T.whiteDim, cursor: "pointer", fontSize: 12, fontWeight: 500, display: "flex", alignItems: "center", gap: 6, fontFamily: "inherit", textAlign: "left", width: "100%", transition: "background .15s, color .15s" }}
                  onMouseEnter={e => { e.currentTarget.style.background = T.bg1; e.currentTarget.style.color = T.white; }}
                  onMouseLeave={e => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = T.whiteDim; }}>
                  <Ico k="plus" size={13} /> Agregar oportunidad
                </button>

                {/* LISTA DE TARJETAS */}
                <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "10px", flex: 1 }}>
                  {etDeals.map(deal => {
                    const contacto = db.contactos?.find(c => c.id === deal.contacto_id);
                    const fechaCreacion = deal.creado ? new Date(deal.creado).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "2-digit" }) : null;
                    const dealIdCorto = (deal.id || "").toString().slice(-5);
                    const avatarLetras = (deal.responsable || "?").trim().split(" ").map(w => w[0]).join("").slice(0, 2).toUpperCase();
                    const colAvatar = dotColor;

                    const isSelected = selectedIds.includes(deal.id);
                    const dStat = getDealStatus(deal);

                    return (
                      <div key={deal.id} draggable 
                        onDragStart={(e) => { 
                           setDragDeal(deal);
                           const target = e.currentTarget;
                           setTimeout(() => {
                             if (target) target.style.opacity = '0.45';
                           }, 0);
                        }}
                        onDragEnd={(e) => { 
                           setDragDeal(null); setDragSobre(null); 
                           const target = e.currentTarget;
                           if (target) target.style.opacity = '1';
                        }}
                        style={{
                          background: T.bg1,
                          border: `1px solid ${isSelected ? T.teal : T.border}`,
                          borderRadius: 8,
                          padding: "12px 14px",
                          cursor: "grab",
                          userSelect: "none",
                          transition: "border-color .15s ease, box-shadow .15s ease",
                          position: "relative",
                          boxShadow: isSelected ? "0 0 0 1px #111111" : "var(--shadow-sm)",
                          filter: dStat.cold ? "grayscale(0.5) opacity(0.75)" : "none"
                        }}
                        onClick={(e) => {
                          if (e.target.closest("button, select, input, a")) return;
                          setEditDeal(deal); setShowDealForm(true);
                        }}
                        onMouseEnter={e => {
                          if (isMobile) return;
                          e.currentTarget.style.borderColor = T.teal;
                          e.currentTarget.style.boxShadow = "var(--shadow-md)";
                          const actions = e.currentTarget.querySelector(".card-actions");
                          if (actions) actions.style.opacity = "1";
                        }}
                        onMouseLeave={e => {
                          if (isMobile) return;
                          e.currentTarget.style.borderColor = isSelected ? T.teal : T.border;
                          e.currentTarget.style.boxShadow = isSelected ? "0 0 0 1px #111111" : "var(--shadow-sm)";
                          const actions = e.currentTarget.querySelector(".card-actions");
                          if (actions) actions.style.opacity = "0";
                        }}>

                        <input type="checkbox" checked={isSelected}
                          onChange={(e) => {
                            e.stopPropagation();
                            setSelectedIds(prev => e.target.checked ? [...prev, deal.id] : prev.filter(id => id !== deal.id));
                          }}
                          style={{ position: "absolute", top: 12, right: 12, cursor: "pointer", zIndex: 10, opacity: isSelected ? 1 : 0.35 }}
                        />

                        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8, marginBottom: 8, paddingRight: 18 }}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                             <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
                               <div style={{ width: 6, height: 6, borderRadius: "50%", background: dStat.color, flexShrink: 0 }} />
                               <span style={{ fontSize: 10, fontWeight: 700, color: T.whiteFade, letterSpacing: ".05em", textTransform: "uppercase" }}>{dStat.label}</span>
                             </div>
                             <div style={{ fontSize: 13, fontWeight: 600, color: T.white, lineHeight: 1.35 }}>{deal.titulo}</div>
                          </div>
                          
                          {!isMobile && (
                            <div className="card-actions" style={{ display: "flex", gap: 4, opacity: 0, transition: "opacity .18s", flexShrink: 0 }}>
                               <button onClick={async e => {
                                 e.stopPropagation();
                                 const ets = pipeline?.etapas || [];
                                 const etGanada = ets.find(et => et.es_ganado) || ets[ets.length - 1];
                                 if (etGanada?.id) await moverDealEtapa(deal, etGanada.id);
                               }} style={{ background: T.bg2, border: `1px solid ${T.borderHi}`, borderRadius: 5, padding: "2px 7px", cursor: "pointer", color: T.green, fontSize: 11, fontWeight: 600 }}>Ganar</button>
                               <button onClick={e => { e.stopPropagation(); setEditDeal(deal); setShowDealForm(true); }} style={{ background: T.bg2, border: `1px solid ${T.borderHi}`, borderRadius: 5, padding: "2px 7px", cursor: "pointer", color: T.white, fontSize: 11, fontWeight: 600 }}>Editar</button>
                            </div>
                          )}
                        </div>

                        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginTop: 10 }}>
                           <div style={{ fontSize: 15, fontWeight: 700, color: T.white, fontVariantNumeric: "tabular-nums" }}>{money(deal.valor)}</div>
                           <div style={{ fontSize: 11, color: T.whiteFade, fontWeight: 500 }}>{fdate(deal.creado)}</div>
                        </div>

                        {/* INFO DENSITY: ALWAYS VISIBLE */}
                        <div style={{ display: "flex", flexDirection: "column", gap: 5, marginTop: 10, paddingTop: 9, borderTop: `1px solid ${T.border}` }}>
                           {contacto && (
                             <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                               <Ico k="user" size={11} style={{ color: T.whiteFade }} />
                               <span style={{ fontSize: 11.5, color: T.whiteOff, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{contacto.nombre}</span>
                             </div>
                           )}
                           <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                              <div style={{ width: 18, height: 18, borderRadius: "50%", background: T.bg2, border: `1px solid ${T.borderHi}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 9.5, fontWeight: 700, color: T.white }}>
                                {deal.responsable?.[0] || "?"}
                              </div>
                              <span style={{ fontSize: 11.5, color: T.whiteDim }}>{deal.responsable}</span>
                           </div>
                        </div>

                        {/* CONTROLES TÁCTILES DE CAMBIO DE ETAPA PARA MÓVIL */}
                        {isMobile && (pipeline.etapas?.length || 0) > 1 && (
                          <div
                            onClick={e => e.stopPropagation()}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 6,
                              marginTop: 10,
                              paddingTop: 9,
                              borderTop: `1px solid ${T.border}`
                            }}
                          >
                            <button
                              type="button"
                              disabled={etapaIdx <= 0}
                              onClick={e => {
                                e.stopPropagation();
                                const prevEt = pipeline.etapas[etapaIdx - 1];
                                if (prevEt) moverDealEtapa(deal, prevEt.id);
                              }}
                              title="Mover a etapa anterior"
                              aria-label="Mover a etapa anterior"
                              style={{
                                width: 34,
                                height: 32,
                                borderRadius: 6,
                                border: `1px solid ${T.borderHi}`,
                                background: T.bg0,
                                color: etapaIdx <= 0 ? T.whiteFade : T.white,
                                opacity: etapaIdx <= 0 ? 0.35 : 1,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                cursor: etapaIdx <= 0 ? "not-allowed" : "pointer",
                                flexShrink: 0,
                                fontSize: 14,
                                fontWeight: 700
                              }}
                            >
                              ←
                            </button>
                            <select
                              aria-label="Cambiar etapa del lead"
                              value={deal.etapa_id || etapa.id}
                              onClick={e => e.stopPropagation()}
                              onChange={e => {
                                e.stopPropagation();
                                moverDealEtapa(deal, e.target.value);
                              }}
                              style={{
                                flex: 1,
                                minWidth: 0,
                                height: 32,
                                borderRadius: 6,
                                border: `1px solid ${T.borderHi}`,
                                background: T.bg0,
                                color: T.white,
                                fontWeight: 600,
                                padding: "0 8px",
                                outline: "none",
                                fontFamily: "inherit"
                              }}
                            >
                              {(pipeline.etapas || []).map(et => (
                                <option key={et.id} value={et.id}>{et.nombre}</option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={etapaIdx >= (pipeline.etapas?.length || 1) - 1}
                              onClick={e => {
                                e.stopPropagation();
                                const nextEt = pipeline.etapas[etapaIdx + 1];
                                if (nextEt) moverDealEtapa(deal, nextEt.id);
                              }}
                              title="Mover a siguiente etapa"
                              aria-label="Mover a siguiente etapa"
                              style={{
                                width: 34,
                                height: 32,
                                borderRadius: 6,
                                border: `1px solid ${T.borderHi}`,
                                background: T.bg0,
                                color: etapaIdx >= (pipeline.etapas?.length || 1) - 1 ? T.whiteFade : T.white,
                                opacity: etapaIdx >= (pipeline.etapas?.length || 1) - 1 ? 0.35 : 1,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                cursor: etapaIdx >= (pipeline.etapas?.length || 1) - 1 ? "not-allowed" : "pointer",
                                flexShrink: 0,
                                fontSize: 14,
                                fontWeight: 700
                              }}
                            >
                              →
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

        </div>
      )}

      {/* VISTA DE LISTA — TABULAR */}
      {tab === "lista" && pipeline && (
        <div style={{ background: T.bg1, border: `1px solid ${T.borderHi}`, borderRadius: 16, overflow: "hidden" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ background: T.bg2, borderBottom: `1px solid ${T.borderHi}` }}>
                <th style={{ padding: "12px 16px", textAlign: "left", width: 40 }}>
                  <input type="checkbox"
                    checked={selectedIds.length === plDeals.length && plDeals.length > 0}
                    onChange={e => setSelectedIds(e.target.checked ? plDeals.map(d => d.id) : [])}
                    style={{ cursor: "pointer" }}
                  />
                </th>
                <th style={{ padding: "12px 16px", textAlign: "left", color: T.whiteDim, fontWeight: 700, fontSize: 11, textTransform: "uppercase" }}>Estado</th>
                <th style={{ padding: "12px 16px", textAlign: "left", color: T.whiteDim, fontWeight: 700, fontSize: 11, textTransform: "uppercase" }}>Negocio</th>
                <th style={{ padding: "12px 16px", textAlign: "left", color: T.whiteDim, fontWeight: 700, fontSize: 11, textTransform: "uppercase" }}>Contacto</th>
                <th style={{ padding: "12px 16px", textAlign: "left", color: T.whiteDim, fontWeight: 700, fontSize: 11, textTransform: "uppercase" }}>Monto</th>
                <th style={{ padding: "12px 16px", textAlign: "left", color: T.whiteDim, fontWeight: 700, fontSize: 11, textTransform: "uppercase" }}>Etapa</th>
                <th style={{ padding: "12px 16px", textAlign: "left", color: T.whiteDim, fontWeight: 700, fontSize: 11, textTransform: "uppercase" }}>Responsable</th>
                <th style={{ padding: "12px 16px", textAlign: "left", color: T.whiteDim, fontWeight: 700, fontSize: 11, textTransform: "uppercase" }}>Fecha</th>
              </tr>
            </thead>
            <tbody>
              {plDeals.map(deal => {
                const etapa = pipeline?.etapas?.find(e => e.id === deal.etapa_id) || {};
                const etapaColorSafe = etapa.color || T.whiteDim;
                const contacto = db.contactos?.find(c => c.id === deal.contacto_id);
                const dStat = getDealStatus(deal);
                const isSelected = selectedIds.includes(deal.id);

                return (
                  <tr key={deal.id}
                    onClick={() => { setEditDeal(deal); setShowDealForm(true); }}
                    style={{ borderBottom: `1px solid ${T.borderHi}`, cursor: "pointer", transition: "background 0.2s", background: isSelected ? T.tealGlow : "transparent" }}
                    onMouseEnter={e => e.currentTarget.style.background = "rgba(255,255,255,0.03)"}
                    onMouseLeave={e => e.currentTarget.style.background = isSelected ? T.tealGlow : "transparent"}>

                    <td style={{ padding: "12px 16px" }} onClick={e => e.stopPropagation()}>
                      <input type="checkbox"
                        checked={isSelected}
                        onChange={e => setSelectedIds(prev => e.target.checked ? [...prev, deal.id] : prev.filter(id => id !== deal.id))}
                        style={{ cursor: "pointer" }}
                      />
                    </td>
                    <td style={{ padding: "12px 16px" }}>
                      <div title={dStat.desc} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <div style={{ width: 8, height: 8, borderRadius: "50%", background: dStat.color }} />
                        <span style={{ fontSize: 16 }}>{dStat.icon}</span>
                      </div>
                    </td>
                    <td style={{ padding: "12px 16px", fontWeight: 700, color: T.white }}>{deal.titulo}</td>
                    <td style={{ padding: "12px 16px", color: T.whiteOff }}>{contacto?.nombre || "—"}</td>
                    <td style={{ padding: "12px 16px", fontWeight: 800, color: T.green }}>{money(deal.valor)}</td>
                    <td style={{ padding: "12px 16px" }}>
                      <div style={{ display: "inline-block", background: etapaColorSafe.startsWith("#") ? etapaColorSafe + "20" : etapaColorSafe, color: etapaColorSafe, border: `1px solid ${etapaColorSafe}`, padding: "2px 8px", borderRadius: 12, fontSize: 10, fontWeight: 800, textTransform: "uppercase" }}>
                        {etapa.nombre || "Sin etapa"}
                      </div>
                    </td>
                    <td style={{ padding: "12px 16px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <div style={{ width: 20, height: 20, borderRadius: "50%", background: etapaColorSafe, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 9, fontWeight: 900 }}>
                          {(deal.responsable || "?")[0].toUpperCase()}
                        </div>
                        <span style={{ fontSize: 12, color: T.whiteDim }}>{deal.responsable || "Sin asignar"}</span>
                      </div>
                    </td>
                    <td style={{ padding: "12px 16px", color: T.whiteDim, fontSize: 11 }}>{fdate(deal.creado)}</td>
                  </tr>
                );
              })}
              {plDeals.length === 0 && (
                <tr>
                  <td colSpan="8" style={{ padding: 40, textAlign: "center" }}>
                    <Vacio text="No hay deals en esta vista." />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* CONFIGURADOR */}
      {tab === "configurar" && (
        <div style={{ maxWidth: 800 }}>
          {db.pipelines.map(pl => (
            <Tarjeta key={pl.id} style={{ padding: 24, marginBottom: 20 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 20, flexWrap: "wrap" }}>
                <div style={{ width: 14, height: 14, borderRadius: "50%", background: pl.color, flexShrink: 0 }} />
                <span style={{ fontWeight: 800, fontSize: 16, color: T.white, flex: 1, minWidth: 140 }}>{pl.nombre}</span>
                {pl.es_principal && <Chip label="Principal" color={T.teal} />}
                <span style={{ fontSize: 13, color: T.whiteDim, fontWeight: 600 }}>{db.deals.filter(d => d.pipeline_id === pl.id).length} deals</span>
                {(db.pipelines?.length || 0) > 1 && (
                  <Btn variant="peligro" size="sm" onClick={() => setPlAEliminar(pl)}>
                    <Ico k="trash" size={12} />Eliminar
                  </Btn>
                )}
              </div>
              <div style={{ display: "flex", flexDirection: isMobile ? "column" : "row", gap: isMobile ? 8 : 10, flexWrap: isMobile ? "nowrap" : "wrap", marginBottom: 16 }}>
                {pl.etapas.map((et, idx) => (
                  <div key={et.id}
                    draggable={!isMobile}
                    onDragStart={() => setDragEtapa({ et, plId: pl.id })}
                    onDragEnd={() => setDragEtapa(null)}
                    onDragOver={e => e.preventDefault()}
                    onDrop={() => {
                      if (!dragEtapa || dragEtapa.plId !== pl.id || dragEtapa.et.id === et.id) return;
                      const etapas = [...pl.etapas];
                      const fromIdx = etapas.findIndex(e => e.id === dragEtapa.et.id);
                      const toIdx = etapas.findIndex(e => e.id === et.id);
                      const [moved] = etapas.splice(fromIdx, 1);
                      etapas.splice(toIdx, 0, moved);
                      actPipeline({ ...pl, etapas: etapas.map((e, i) => ({ ...e, orden: i })) }, true);
                      setDragEtapa(null);
                    }}
                    style={{ cursor: isMobile ? "default" : "grab", width: isMobile ? "100%" : "auto" }}>
                    {etEditando === et.id ? (
                      <div style={{ background: T.bg2, border: `1px solid ${T.borderHi}`, borderRadius: 10, padding: 16, minWidth: isMobile ? 0 : 220, width: isMobile ? "100%" : "auto", boxShadow: "0 4px 15px rgba(0,0,0,0.05)" }}>
                        <Inp value={et.nombre} onChange={e => actPipeline({ ...pl, etapas: pl.etapas.map(s => s.id === et.id ? { ...s, nombre: e.target.value } : s) })} style={{ marginBottom: 12 }} />
                        <div style={{ marginBottom: 12 }}><SelColor value={et.color} onChange={c => actPipeline({ ...pl, etapas: pl.etapas.map(s => s.id === et.id ? { ...s, color: c } : s) }, true)} /></div>
                        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
                          <span style={{ fontSize: 11, color: T.whiteDim, fontWeight: 700 }}>Prob %</span>
                          <Inp type="number" value={et.probabilidad} onChange={e => actPipeline({ ...pl, etapas: pl.etapas.map(s => s.id === et.id ? { ...s, probabilidad: +e.target.value } : s) })} style={{ flex: 1 }} />
                        </div>
                        <div style={{ display: "flex", gap: 8 }}>
                          <Btn variant="exito" size="sm" onClick={async () => { await guardarEnSupa("pipelines", pl); setEtEditando(null); sileo.success("Etapa guardada."); }}>Guardar</Btn>
                          {!et.es_ganado && !et.es_perdido && <Btn variant="peligro" size="sm" onClick={() => { actPipeline({ ...pl, etapas: pl.etapas.filter(s => s.id !== et.id) }, true); setEtEditando(null); }}>Eliminar</Btn>}
                        </div>
                      </div>
                    ) : (
                      <div style={{
                        display: "flex",
                        gap: 8,
                        alignItems: "center",
                        justifyContent: "space-between",
                        background: T.bg1,
                        border: `1px solid ${T.borderHi}`,
                        borderLeft: `3px solid ${et.color}`,
                        borderRadius: 8,
                        padding: isMobile ? "9px 10px" : "7px 10px",
                        cursor: "pointer",
                        transition: "all .2s",
                        boxShadow: "0 1px 3px rgba(0,0,0,0.02)",
                        width: isMobile ? "100%" : "auto"
                      }}
                        onClick={() => setEtEditando(etEditando === et.id ? null : et.id)}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flex: 1 }}>
                          <span style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteFade, background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 4, padding: "1px 5px", flexShrink: 0 }}>
                            {idx + 1}
                          </span>
                          <span style={{ fontSize: 13, fontWeight: 700, color: T.white, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{et.nombre}</span>
                          <span style={{ fontSize: 11, color: T.whiteDim, fontWeight: 600, flexShrink: 0 }}>{et.probabilidad}%</span>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }} onClick={e => e.stopPropagation()}>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moverOrdenEtapa(pl, idx, -1)}
                            title={isMobile ? "Subir etapa" : "Mover a la izquierda"}
                            aria-label="Mover etapa hacia atrás"
                            style={{
                              width: isMobile ? 30 : 24,
                              height: isMobile ? 30 : 24,
                              borderRadius: 6,
                              border: `1px solid ${T.border}`,
                              background: T.bg0,
                              color: idx === 0 ? T.whiteFade : T.white,
                              opacity: idx === 0 ? 0.35 : 1,
                              cursor: idx === 0 ? "not-allowed" : "pointer",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              fontSize: 12,
                              fontWeight: 700
                            }}
                          >
                            {isMobile ? "↑" : "←"}
                          </button>
                          <button
                            type="button"
                            disabled={idx === pl.etapas.length - 1}
                            onClick={() => moverOrdenEtapa(pl, idx, 1)}
                            title={isMobile ? "Bajar etapa" : "Mover a la derecha"}
                            aria-label="Mover etapa hacia adelante"
                            style={{
                              width: isMobile ? 30 : 24,
                              height: isMobile ? 30 : 24,
                              borderRadius: 6,
                              border: `1px solid ${T.border}`,
                              background: T.bg0,
                              color: idx === pl.etapas.length - 1 ? T.whiteFade : T.white,
                              opacity: idx === pl.etapas.length - 1 ? 0.35 : 1,
                              cursor: idx === pl.etapas.length - 1 ? "not-allowed" : "pointer",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              fontSize: 12,
                              fontWeight: 700
                            }}
                          >
                            {isMobile ? "↓" : "→"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEtEditando(et.id)}
                            title="Editar etapa"
                            style={{
                              width: isMobile ? 30 : 24,
                              height: isMobile ? 30 : 24,
                              borderRadius: 6,
                              border: `1px solid ${T.border}`,
                              background: "transparent",
                              color: T.whiteDim,
                              cursor: "pointer",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center"
                            }}
                          >
                            <Ico k="edit" size={12} />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
                {showNuevaEt === pl.id ? (
                  <div style={{ background: T.bg2, border: `1px solid ${T.borderHi}`, borderRadius: 10, padding: 16, minWidth: isMobile ? 0 : 220, width: isMobile ? "100%" : "auto", boxShadow: "0 4px 15px rgba(0,0,0,0.05)" }}>
                    <Inp value={nuevaEt.nombre} onChange={e => setNuevaEt(p => ({ ...p, nombre: e.target.value }))} placeholder="Nombre etapa" style={{ marginBottom: 12 }} />
                    <div style={{ marginBottom: 12 }}><SelColor value={nuevaEt.color} onChange={c => setNuevaEt(p => ({ ...p, color: c }))} /></div>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
                      <span style={{ fontSize: 11, color: T.whiteDim, fontWeight: 700 }}>Prob %</span>
                      <Inp type="number" value={nuevaEt.probabilidad} onChange={e => setNuevaEt(p => ({ ...p, probabilidad: e.target.value }))} style={{ flex: 1 }} />
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <Btn onClick={() => agregarEtapa(pl)} disabled={!nuevaEt.nombre.trim()} size="sm">Agregar</Btn>
                      <Btn variant="secundario" size="sm" onClick={() => setShowNuevaEt(null)}>Cancelar</Btn>
                    </div>
                  </div>
                ) : (
                  <button onClick={() => setShowNuevaEt(pl.id)} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, background: "transparent", border: `1.5px dashed ${T.borderHi}`, borderRadius: 8, padding: "9px 14px", color: T.whiteDim, cursor: "pointer", fontSize: 13, fontWeight: 600, fontFamily: "inherit", width: isMobile ? "100%" : "auto" }}>
                    <Ico k="plus" size={14} /> Nueva Etapa
                  </button>
                )}
              </div>
              <div style={{ fontSize: 11.5, color: T.whiteDim, fontWeight: 500, background: T.bg0, border: `1px solid ${T.border}`, padding: "8px 12px", borderRadius: 6, display: "inline-block" }}>
                {isMobile
                  ? "Toca una etapa para editarla · Usa las flechas ↑ ↓ para reordenar las etapas."
                  : "Haz clic en una etapa para editarla · Arrastra o usa las flechas ← → para reordenarlas."}
              </div>
            </Tarjeta>
          ))}
        </div>
      )}

      {/* CONFIGURACIÓN DE CAMPOS PERSONALIZADOS (Solo Admin y Manager) */}
      {renderConfigCamposModal()}

      {/* BARRA DE ACCIONES MASIVAS */}
      {selectedIds.length > 0 && (
        <div style={isMobile ? {
          position: "fixed",
          bottom: "calc(10px + env(safe-area-inset-bottom, 0px))",
          left: 10,
          right: 10,
          background: T.bg1,
          border: `1px solid ${T.borderHi}`,
          borderRadius: 12,
          padding: "11px 12px",
          display: "flex",
          flexDirection: "column",
          gap: 10,
          boxShadow: "0 12px 32px rgba(0,0,0,0.22)",
          zIndex: 10000
        } : {
          position: "fixed",
          bottom: 24,
          left: "50%",
          transform: "translateX(-50%)",
          maxWidth: "calc(100vw - 32px)",
          background: T.bg1,
          border: `1px solid ${T.borderHi}`,
          borderRadius: 12,
          padding: "10px 18px",
          display: "flex",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 14,
          boxShadow: "0 14px 36px rgba(0,0,0,0.18)",
          zIndex: 10000
        }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, width: isMobile ? "100%" : "auto" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: T.btnText, background: T.teal, padding: "3px 9px", borderRadius: 6, whiteSpace: "nowrap" }}>
                {selectedIds.length} {selectedIds.length === 1 ? "seleccionado" : "seleccionados"}
              </span>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                style={{ background: "transparent", border: "none", color: T.whiteDim, fontSize: 12, fontWeight: 600, cursor: "pointer", padding: "4px 6px", whiteSpace: "nowrap" }}
              >
                Cancelar
              </button>
            </div>
            {isMobile && (
              <Btn variant="peligro" size="sm" onClick={handleBulkDelete} style={{ height: 34, borderRadius: 7, padding: "0 12px", flexShrink: 0 }}>
                <Ico k="trash" size={13} /> Eliminar
              </Btn>
            )}
          </div>

          {!isMobile && <div style={{ height: 24, width: 1, background: T.border }} />}

          <div style={isMobile ? {
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: 8,
            width: "100%"
          } : {
            display: "flex",
            gap: 10,
            alignItems: "center"
          }}>
            {!isMobile && <span style={{ fontSize: 10.5, color: T.whiteDim, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase" }}>Acciones</span>}

            <Sel value="" onChange={e => handleBulkStage(e.target.value)} style={{ width: isMobile ? "100%" : 165, fontSize: 12.5, height: 36, background: T.bg2, border: `1px solid ${T.border}`, borderRadius: 7, color: T.white }}>
              <option value="">{isMobile ? "Etapa..." : "Cambiar Etapa..."}</option>
              {pipeline?.etapas?.map(et => <option key={et.id} value={et.id}>{et.nombre}</option>)}
            </Sel>

            <Sel value="" onChange={e => handleBulkResp(e.target.value)} style={{ width: isMobile ? "100%" : 175, fontSize: 12.5, height: 36, background: T.bg2, border: `1px solid ${T.border}`, borderRadius: 7, color: T.white }}>
              <option value="">{isMobile ? "Responsable..." : "Cambiar Responsable..."}</option>
              {(db.usuariosApp || []).filter(u => !u.org_id || u.org_id === db.usuario?.org_id).map(u => <option key={u.id} value={u.name}>{u.name}</option>)}
            </Sel>

            {!isMobile && (
              <Btn variant="peligro" size="sm" onClick={handleBulkDelete} style={{ height: 36, borderRadius: 7, padding: "0 14px" }}>
                <Ico k="trash" size={13} /> Eliminar
              </Btn>
            )}
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmBulkDelete}
        onClose={() => !eliminandoBulk && setConfirmBulkDelete(false)}
        onConfirm={ejecutarBulkDelete}
        title={selectedIds.length === 1 ? "¿Eliminar lead seleccionado?" : `¿Eliminar ${selectedIds.length} leads seleccionados?`}
        description="Esta acción eliminará permanentemente los negocios seleccionados del pipeline y no se puede deshacer."
        confirmText={eliminandoBulk ? "Eliminando..." : "Eliminar"}
        variant="danger"
      />

      <BulkImport open={showImport} onClose={() => setShowImport(false)} onImport={handleBulkImport} type="deals" />

      {/* MODAL MOTIVO DE PÉRDIDA */}
      <Modal open={!!lossModal} onClose={() => setLossModal(null)} title={`Motivo de Pérdida · ${lossModal?.deal?.titulo || ""}`} width={480}>
        {lossModal && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ fontSize: 12.5, color: T.whiteDim }}>
              Registra por qué se perdió esta oportunidad para medirlo en tus <strong>Reportes Analíticos</strong>.
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
              {LOSS_REASONS.map(r => {
                const act = lossModal.motivo === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setLossModal(p => ({ ...p, motivo: r }))}
                    style={{
                      padding: "7px 12px", borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
                      background: act ? T.red : T.bg0,
                      color: act ? "#FFFFFF" : T.whiteOff,
                      border: `1px solid ${act ? T.red : T.border}`
                    }}
                  >
                    {r}
                  </button>
                );
              })}
            </div>
            <Campo label="Detalle adicional (opcional)">
              <Inp
                rows={2}
                value={lossModal.nota}
                onChange={e => setLossModal(p => ({ ...p, nota: e.target.value }))}
                placeholder="Ej. Comentó que retomará el próximo trimestre..."
              />
            </Campo>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
              <Btn variant="secundario" size="sm" onClick={() => setLossModal(null)}>Cancelar</Btn>
              <Btn
                variant="peligro"
                size="sm"
                onClick={async () => {
                  const lm = lossModal;
                  setLossModal(null);
                  await moverDealEtapa(lm.deal, lm.targetEtapaId, {
                    skipLossModal: true,
                    motivo_perdida: lm.motivo,
                    nota_perdida: lm.nota
                  });
                }}
              >
                Confirmar como Perdido
              </Btn>
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL CREAR PROYECTO POST-VENTA AL GANAR UN DEAL */}
      <Modal open={!!wonPromptDeal} onClose={() => setWonPromptDeal(null)} title="¡Venta Ganada! ¿Iniciar Entrega?" width={450}>
        {wonPromptDeal && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ fontSize: 13, color: T.whiteOff, lineHeight: 1.5 }}>
              Felicidades por cerrar <strong>{wonPromptDeal.titulo}</strong> ({money(wonPromptDeal.valor || 0)}). ¿Quieres crear ahora su <strong>Proyecto de Entrega con checklist y Portal del Cliente</strong>?
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
              <Btn variant="secundario" size="sm" onClick={() => setWonPromptDeal(null)} disabled={creatingProj}>Ahora no</Btn>
              <Btn size="sm" onClick={() => crearProyectoDesdeDealGanado(wonPromptDeal)} disabled={creatingProj}>
                <Ico k="check" size={13} /> {creatingProj ? "Creando..." : "Crear Proyecto + Portal"}
              </Btn>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={!!plAEliminar}
        onClose={() => !eliminandoPL && setPlAEliminar(null)}
        onConfirm={() => confirmarEliminarPipeline(plAEliminar)}
        title={`¿Eliminar pipeline "${plAEliminar?.nombre || ""}"?`}
        description={(() => {
          if (!plAEliminar) return "";
          const nDeals = (db.deals || []).filter(d => d.pipeline_id === plAEliminar.id).length;
          const destino = (db.pipelines || []).filter(p => p.id !== plAEliminar.id).find(p => p.es_principal)
            || (db.pipelines || []).find(p => p.id !== plAEliminar.id);
          if (nDeals > 0 && destino) {
            return `Se eliminará definitivamente de la base de datos. Sus ${nDeals} oportunidad(es) se moverán automáticamente a "${destino.nombre}" para no perder datos.`;
          }
          return "El pipeline se eliminará de forma permanente de la base de datos y no volverá a aparecer al recargar.";
        })()}
        confirmText={eliminandoPL ? "Eliminando..." : "Eliminar Pipeline"}
        variant="danger"
      />
    </div>
  );
};





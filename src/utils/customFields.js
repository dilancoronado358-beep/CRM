const CFG_PREFIX = "__cfg__:";

/**
 * Campos integrados (estándar) del Lead que pueden configurarse con aparición progresiva por etapa.
 * El Título del negocio siempre permanece visible para identificar el lead.
 */
export const STANDARD_LEAD_FIELDS = [
  { key: "valor", label: "Valor proyectado ($)", seccion: "detalles", seccionLabel: "Información Central", tipo: "dinero" },
  { key: "prob", label: "Probabilidad de cierre (%)", seccion: "detalles", seccionLabel: "Información Central", tipo: "numero" },
  { key: "creado", label: "Fecha de creación", seccion: "detalles", seccionLabel: "Información Central", tipo: "fecha" },
  { key: "fecha_cierre", label: "Cierre estimado", seccion: "detalles", seccionLabel: "Información Central", tipo: "fecha" },
  { key: "etiquetas", label: "Etiquetas", seccion: "detalles", seccionLabel: "Información Central", tipo: "cadena" },
  { key: "contacto_id", label: "Contacto principal", seccion: "relaciones", seccionLabel: "Relaciones & Responsable", tipo: "relacion" },
  { key: "empresa_id", label: "Empresa asociada", seccion: "relaciones", seccionLabel: "Relaciones & Responsable", tipo: "relacion" },
  { key: "responsable", label: "Responsable asignado", seccion: "relaciones", seccionLabel: "Relaciones & Responsable", tipo: "relacion" },
  { key: "notas", label: "Notas estratégicas", seccion: "notas", seccionLabel: "Notas Estratégicas", tipo: "texto" },
  { key: "archivos", label: "Documentos adjuntos", seccion: "documentos", seccionLabel: "Documentos Adjuntos", tipo: "archivo" }
];

/**
 * Solo Administradores y Managers pueden configurar campos de leads, etapas/pipelines y automatizaciones.
 * Los usuarios con rol 'ventas' / 'user' pueden llenar los campos conforme aparecen en cada etapa, pero no configurarlos.
 */
export function canConfigureLeadSettings(usuario) {
  const role = String(usuario?.role || "").toLowerCase().trim();
  return ["admin", "administrador", "manager", "gerente", "superadmin"].includes(role);
}

/**
 * ID único por organización para guardar reglas de visibilidad de un campo estándar
 * dentro de la tabla existente `campos_personalizados` (sin requerir SQL).
 */
export function getStandardFieldRowId(orgId, key) {
  const cleanOrg = String(orgId || "default").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 12) || "default";
  return `std_${cleanOrg}_${key}`;
}

/**
 * Filtra únicamente los campos personalizados creados por el usuario (excluye filas de configuración de campos estándar).
 */
export function getCustomOnlyFields(allFields = []) {
  return (allFields || []).filter(cf => cf && cf.entidad !== "deal_std");
}

/**
 * Encuentra la fila de configuración de visibilidad de un campo estándar del lead.
 */
export function findStandardFieldRow(allFields = [], key) {
  if (!Array.isArray(allFields) || !key) return null;
  return allFields.find(cf => {
    if (!cf || cf.entidad !== "deal_std") return false;
    const cfg = getFieldStageConfig(cf);
    if (cfg?.std_key === key) return true;
    return typeof cf.id === "string" && cf.id.endsWith(`_${key}`);
  }) || null;
}

/**
 * Extrae únicamente las opciones visibles del campo (excluyendo metadatos internos __cfg__:).
 */
export function getFieldOptions(cf) {
  const raw = Array.isArray(cf?.opciones)
    ? cf.opciones
    : (typeof cf?.opciones === "string"
        ? cf.opciones.split(",").map(s => s.trim()).filter(Boolean)
        : []);
  return raw.filter(item => typeof item === "string" && !item.startsWith(CFG_PREFIX));
}

/**
 * Extrae la configuración de visibilidad progresiva por etapa guardada sin requerir columnas extra en SQL.
 */
export function getFieldStageConfig(cf) {
  const defaults = {
    modo: "siempre", // 'siempre' | 'desde_etapa' | 'solo_etapas'
    pipeline_id: "",
    etapa_id: "",
    etapa_ids: [],
    requerido: false,
    std_key: ""
  };
  if (!cf) return defaults;

  if (cf.visibilidad && typeof cf.visibilidad === "object") {
    return { ...defaults, ...cf.visibilidad };
  }

  if (Array.isArray(cf.opciones)) {
    const metaEntry = cf.opciones.find(item => typeof item === "string" && item.startsWith(CFG_PREFIX));
    if (metaEntry) {
      try {
        const parsed = JSON.parse(metaEntry.slice(CFG_PREFIX.length));
        if (parsed && typeof parsed === "object") {
          return {
            ...defaults,
            ...parsed,
            etapa_ids: Array.isArray(parsed.etapa_ids) ? parsed.etapa_ids : []
          };
        }
      } catch (_) {}
    }
  }
  return defaults;
}

/**
 * Empaqueta las opciones visibles + la configuración de visibilidad por etapa dentro de `opciones`
 * (compatible con columnas text[] y jsonb sin migraciones SQL).
 */
export function packFieldOptions(cleanOptions, stageConfig) {
  const clean = (Array.isArray(cleanOptions)
    ? cleanOptions
    : (typeof cleanOptions === "string"
        ? cleanOptions.split(",").map(s => s.trim()).filter(Boolean)
        : [])
  ).filter(item => typeof item === "string" && item.trim() && !item.startsWith(CFG_PREFIX));

  const cfg = {
    modo: stageConfig?.modo || "siempre",
    pipeline_id: stageConfig?.pipeline_id || "",
    etapa_id: stageConfig?.etapa_id || "",
    etapa_ids: Array.isArray(stageConfig?.etapa_ids) ? stageConfig.etapa_ids.filter(Boolean) : [],
    requerido: Boolean(stageConfig?.requerido),
    ...(stageConfig?.std_key ? { std_key: stageConfig.std_key } : {})
  };

  if (cfg.modo === "siempre" && !cfg.requerido && !cfg.std_key) {
    return clean;
  }
  return [...clean, CFG_PREFIX + JSON.stringify(cfg)];
}

/**
 * Determina si un campo debe mostrarse en el lead dada su etapa y pipeline actuales.
 */
export function isFieldVisibleInStage(cf, pipeline, etapaId) {
  const cfg = getFieldStageConfig(cf);
  if (!cfg || cfg.modo === "siempre") return true;

  const etapas = pipeline?.etapas || [];
  if (cfg.pipeline_id && pipeline?.id && String(cfg.pipeline_id) !== String(pipeline.id)) {
    return false;
  }

  if (cfg.modo === "desde_etapa") {
    if (!cfg.etapa_id) return true;
    const startIdx = etapas.findIndex(e => String(e.id) === String(cfg.etapa_id));
    if (startIdx === -1) return false;
    const currIdx = etapas.findIndex(e => String(e.id) === String(etapaId));
    if (currIdx === -1) return false;
    return currIdx >= startIdx;
  }

  if (cfg.modo === "solo_etapas") {
    const allowed = Array.isArray(cfg.etapa_ids) ? cfg.etapa_ids : [];
    if (allowed.length === 0) return true;
    return allowed.some(id => String(id) === String(etapaId));
  }

  return true;
}

export function isStandardFieldVisibleInStage(allFields, key, pipeline, etapaId) {
  const row = findStandardFieldRow(allFields, key);
  if (!row) return true;
  return isFieldVisibleInStage(row, pipeline, etapaId);
}

export function getStandardFieldStageConfig(allFields, key) {
  const row = findStandardFieldRow(allFields, key);
  return getFieldStageConfig(row);
}

/**
 * Etiqueta corporativa corta que resume cuándo aparece el campo.
 */
export function getFieldVisibilityLabel(cf, pipelines = []) {
  const cfg = getFieldStageConfig(cf);
  if (cfg.modo === "siempre") return "Todas las etapas";

  const pl = (pipelines || []).find(p => String(p.id) === String(cfg.pipeline_id)) || (pipelines || [])[0];
  const etapas = pl?.etapas || [];

  if (cfg.modo === "desde_etapa") {
    const st = etapas.find(e => String(e.id) === String(cfg.etapa_id));
    return st ? `Desde: ${st.nombre}` : "Desde etapa";
  }

  if (cfg.modo === "solo_etapas") {
    const names = (cfg.etapa_ids || [])
      .map(id => etapas.find(e => String(e.id) === String(id))?.nombre)
      .filter(Boolean);
    if (names.length === 0) return "Etapas específicas";
    if (names.length <= 2) return `Solo: ${names.join(", ")}`;
    return `Solo: ${names.slice(0, 2).join(", ")} +${names.length - 2}`;
  }

  return "Todas las etapas";
}

export function getStandardFieldVisibilityLabel(allFields, key, pipelines = []) {
  const row = findStandardFieldRow(allFields, key);
  if (!row) return "Todas las etapas";
  return getFieldVisibilityLabel(row, pipelines);
}

export function isFieldValueFilled(val) {
  if (val === undefined || val === null) return false;
  if (Array.isArray(val)) return val.length > 0;
  if (typeof val === "boolean") return true;
  return String(val).trim() !== "";
}

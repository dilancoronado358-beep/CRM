// Aislamiento Multi-Tenant estricto para Ensing CRM
// Funciona con doble capa:
//  1) Columna nativa `org_id` en Supabase (cuando existe en la tabla)
//  2) Etiquetado determinista (__org_id en JSONB + tag `o_<32hex>_` en `id`) para tablas
//     que aún no tengan columna `org_id` en Postgres.
// Principio FAIL-CLOSED: ningún registro sin etiqueta de otra organización puede aparecer
// fuera de OWNER_ORG_ID.

export const OWNER_ORG_ID = "00000000-0000-0000-0000-000000000001";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ORG_TAG_RE = /o_([0-9a-f]{32})_/i;

export function isUUID(v) {
  return typeof v === "string" && UUID_RE.test(v.trim());
}

export function normalizeOrgId(v) {
  return isUUID(v) ? v.trim().toLowerCase() : null;
}

export function orgTagFromUuid(orgId) {
  const norm = normalizeOrgId(orgId);
  if (!norm) return "";
  return `o_${norm.replace(/-/g, "")}_`;
}

export function uuidFromOrgTag(str) {
  if (!str || typeof str !== "string") return null;
  const m = str.match(ORG_TAG_RE);
  if (!m) return null;
  const h = m[1].toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

export function getActiveOrgIdFromStorage() {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem("crm_usuario_activo");
    if (!raw) return null;
    const u = JSON.parse(raw);
    return normalizeOrgId(u?.org_id);
  } catch (_) {
    return null;
  }
}

// Tablas que tienen columna JSONB de metadatos donde se puede respaldar __org_id
export const JSONB_ORG_FIELD = {
  contactos: "custom_fields",
  deals: "custom_fields",
  empresas: "custom_fields",
  landing_pages: "config",
  formularios_publicos: "config",
  automatizaciones: "config",
  finanzas_gastos: "config",
  whatsapp_plantillas: "config",
  cotizaciones: "config",
  scheduled_messages: "config",
  booking_links: "config",
  client_portals: "config",
  cobros_recurrentes: "config",
  wa_bot_config: "config",
  wa_campanas: "config",
  encuestas_nps: "config",
  proyectos_entrega: "config",
  enlaces_cobro: "config",
  web_widgets: "config",
  planes_pago: "config",
  tickets_soporte: "config",
  contratos_legales: "config",
  activos_clientes: "config",
  auditoria: "detalles",
  whatsapp_automations: "trigger_conditions",
};

// Tablas cuyo PK `id` es TEXT (no UUID estricto) y donde podemos prefijar el ID con orgTag si hace falta
const TEXT_ID_NON_NATIVE_TABLES = new Set([
  "pipelines", "contactos", "deals", "empresas", "tareas", "productos",
  "facturas", "actividades", "notas", "plantillasEmail", "plantillasemail",
  "campos_personalizados", "whatsapp_automations", "finanzas_comisiones",
  "notificaciones", "auditoria", "documentos", "sales_playbook",
  "cotizaciones", "custom_reports", "email_sequences"
]);

/**
 * Extrae el org_id dueño de cualquier registro.
 * Los registros heredados sin ninguna marca pertenecen exclusivamente a OWNER_ORG_ID.
 */
export function extractRowOrgId(row, table = "") {
  if (!row || typeof row !== "object") return OWNER_ORG_ID;

  if (table === "organizacion") {
    return normalizeOrgId(row.id) || OWNER_ORG_ID;
  }

  // 1. Columna nativa org_id
  if (isUUID(row.org_id)) return row.org_id.trim().toLowerCase();

  // 2. Respaldo en columnas JSONB
  const jsonCandidates = [
    row.custom_fields?.__org_id,
    row.config?.__org_id,
    row.detalles?.__org_id,
    row.trigger_conditions?.__org_id,
  ];
  for (const c of jsonCandidates) {
    if (isUUID(c)) return c.trim().toLowerCase();
  }

  // 3. Tag determinista en `id`, `slug` o referencias vinculadas
  const idCandidates = [
    row.id,
    row.slug,
    row.pipeline_id,
    row.deal_id,
    row.contacto_id,
    row.empresa_id,
  ];
  for (const cand of idCandidates) {
    const parsed = uuidFromOrgTag(cand);
    if (parsed) return parsed;
  }

  // 4. Fail-closed: cualquier fila legacy sin marca pertenece SOLO a la org principal
  return OWNER_ORG_ID;
}

/**
 * Valida estrictamente si un registro pertenece a `orgId`.
 */
export function belongsToOrg(row, orgId, table = "") {
  const target = normalizeOrgId(orgId);
  if (!target) return false;
  if (table === "organizacion") {
    return normalizeOrgId(row?.id) === target;
  }
  return extractRowOrgId(row, table) === target;
}

/**
 * Etiqueta un registro con su `org_id` antes de guardarlo en Supabase
 * (tanto en la columna nativa `org_id` como en JSONB / ID tag si aplica).
 */
export function stampRowForOrg(table, record, orgId) {
  if (!record || typeof record !== "object") return record;
  if (table === "organizacion") return { ...record };

  const target = normalizeOrgId(record.org_id) || normalizeOrgId(orgId) || OWNER_ORG_ID;
  const out = { ...record, org_id: target };

  const jsonCol = JSONB_ORG_FIELD[table];
  if (jsonCol) {
    const prevObj = (out[jsonCol] && typeof out[jsonCol] === "object" && !Array.isArray(out[jsonCol]))
      ? out[jsonCol]
      : {};
    out[jsonCol] = { ...prevObj, __org_id: target };
  }

  // Si es una org distinta a la principal y la tabla no tiene JSONB ni tag aún en su ID de texto,
  // aseguramos el tag en el `id` (ej. si algún módulo usó Date.now() en lugar de uid()).
  if (
    target !== OWNER_ORG_ID &&
    !jsonCol &&
    TEXT_ID_NON_NATIVE_TABLES.has(table) &&
    typeof out.id === "string" &&
    out.id &&
    !ORG_TAG_RE.test(out.id)
  ) {
    out.id = `${orgTagFromUuid(target)}${out.id}`;
  }

  return out;
}

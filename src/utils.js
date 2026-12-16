import { T } from "./theme";
import { OWNER_ORG_ID, getActiveOrgIdFromStorage, orgTagFromUuid } from "./utils/tenant";

// Generador de ID aleatorio persistente (incluye etiqueta de organización para aislamiento multi-tenant)
export const uid = () => {
  const rand = Math.random().toString(36).substr(2, 9);
  const activeOrg = getActiveOrgIdFromStorage();
  if (activeOrg && activeOrg !== OWNER_ORG_ID) {
    return `${orgTagFromUuid(activeOrg)}${rand}`;
  }
  return rand;
};

// Generador de UUID para base de datos
export const uuid = () => (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
  const r = Math.random() * 16 | 0, v = c == 'x' ? r : (r & 0x3 | 0x8);
  return v.toString(16);
});

export const money = v => new Intl.NumberFormat("es-MX", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(v || 0);

export const fdate = d => {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" });
};

export const fdtm = d => {
  if (!d) return "—";
  const dt = new Date(d);
  return dt.toLocaleDateString("es-MX", { month: "short", day: "2-digit" }) + " " + dt.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
};

export const ESTADO_CFG = {
  cliente: { label: "Cliente", color: T.green, bg: T.greenS },
  lead: { label: "Lead", color: T.teal, bg: T.tealSoft },
  prospecto: { label: "Prospecto", color: T.amber, bg: T.amberS },
  inactivo: { label: "Inactivo", color: T.whiteDim, bg: "rgba(107,130,153,0.12)" },
};

export const PRIO_CFG = {
  alta: { label: "Alta", color: T.red, bg: T.redS },
  media: { label: "Media", color: T.amber, bg: T.amberS },
  baja: { label: "Baja", color: T.green, bg: T.greenS },
};

export const ACT_CFG = {
  llamada: { label: "Llamada", color: T.teal, icon: "📞" },
  reunion: { label: "Reunión", color: "#A78BFA", icon: "📅" },
  email: { label: "Email", color: T.amber, icon: "✉️" },
  tarea: { label: "Tarea", color: T.green, icon: "✅" },
};

export const TPL_CATS = {
  prospectacion: { label: "Prospección", color: T.teal },
  seguimiento: { label: "Seguimiento", color: "#60A5FA" },
  propuesta: { label: "Propuesta", color: T.amber },
  reactivacion: { label: "Reactivación", color: "#A78BFA" },
  cierre: { label: "Cierre", color: T.green },
};

/**
 * Centrally calculates the backend API/Socket URL based on organization context.
 */
export const getApiUrl = (db) => {
  const VPS_URL = "https://103-89-13-146.us-mi-cloud-xip.com";
  const isValidUrl = (u) => u && !String(u).includes("ngrok");

  // 1. Current Org URL (Primary source)
  const orgActual = db?.organizacion?.find(o => o.id === db.usuario?.org_id);
  const orgUrl = orgActual?.config?.wa_server_url || orgActual?.wa_server_url;
  if (isValidUrl(orgUrl)) return orgUrl;

  // 2. Master Org (ENSING) - Global Fallback
  const masterOrg = db?.organizacion?.find(o => o.id === '00000000-0000-0000-0000-000000000001');
  const masterUrl = masterOrg?.config?.wa_server_url || masterOrg?.wa_server_url;
  if (isValidUrl(masterUrl)) return masterUrl;

  // 3. Admin user waServerUrl (Legacy backward compatibility)
  const adminWithUrl = db?.usuariosApp?.find(u => u.role === 'admin' && u.waServerUrl);
  if (isValidUrl(adminWithUrl?.waServerUrl)) return adminWithUrl.waServerUrl;

  // 4. Default Fallback - Production Kamatera VPS (HTTPS)
  return VPS_URL;
};

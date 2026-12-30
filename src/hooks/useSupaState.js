import { useState, useEffect, useCallback, useRef } from "react";
import { createClient } from "@supabase/supabase-js";
import { SEMILLA } from "../data/seed";
import { applyTheme } from "../theme";
import { sileo as toast } from "../utils/sileo";
import { OWNER_ORG_ID, isUUID, belongsToOrg, stampRowForOrg } from "../utils/tenant";

/* ═══════════════════════════════════════════
   SUPABASE
═══════════════════════════════════════════ */
const SUPA_URL = "https://wzjotqragegymyejudnm.supabase.co";
const SUPA_KEY = "sb_publishable_c93g3MVcUxODgTKUG3PrFQ_8YZA6bun";
// Instancia única para evitar bloqueos por HMR en Vite
let sbInstance;
if (typeof window !== 'undefined' && window.__SUPABASE_CLIENT__) {
  sbInstance = window.__SUPABASE_CLIENT__;
} else {
  sbInstance = createClient(SUPA_URL, SUPA_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      lock: async (_name, _acquireTimeout, fn) => await fn()
    },
    realtime: {
      params: { eventsPerSecond: 10 }
    }
  });
  if (typeof window !== 'undefined') {
    window.__SUPABASE_CLIENT__ = sbInstance;
  }
}

export const sb = sbInstance;

// Helper para hidratar filas de organizacion (empaquetando plan/slug/suscripcion dentro de config JSONB)
const hydrateOrg = (row) => {
  if (!row || typeof row !== "object") return row;
  const cfg = (row.config && typeof row.config === "object") ? row.config : {};
  const fallbackSlug = String(row.nombre || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return {
    ...row,
    plan: row.plan || cfg.plan || "estandar",
    slug: row.slug || cfg.slug || fallbackSlug || "org",
    config: cfg
  };
};

// Tablas que se sincronizan con Supabase
// Tablas críticas para el arranque inmediato
const TABLAS_CRITICAS = [
  "organizacion", "pipelines", "contactos", "deals", "tareas", "empresaConfigs", "usuariosApp", "empresas", "whatsapp_accounts", "productos", "facturas"
];

// Tablas que pueden cargarse en segundo plano (histórico/pesadas)
const TABLAS_FONDO = [
  "actividades", "emails", "email_accounts", "notas",
  "plantillasEmail", "campos_personalizados", "automatizaciones",
  "whatsapp_automations", "whatsapp_messages", "finanzas_gastos", "finanzas_comisiones",
  "notificaciones", "auditoria", "api_settings", "webhook_subscriptions",
  "landing_pages", "formularios_publicos", "documentos",
  "team_chat_rooms", "team_chat_messages"
];


const TABLAS_SUPA = [...TABLAS_CRITICAS, ...TABLAS_FONDO];
const ALL_SYNC_TABLES = new Set([
  ...TABLAS_SUPA,
  "whatsapp_plantillas", "cotizaciones", "scheduled_messages",
  "booking_links", "client_portals", "cobros_recurrentes",
  "wa_bot_config", "wa_campanas", "encuestas_nps",
  "proyectos_entrega", "enlaces_cobro", "web_widgets",
  "planes_pago", "tickets_soporte", "contratos_legales", "activos_clientes",
  "team_chat_rooms", "team_chat_messages"
]);

// Desempaquetar filas polimórficas almacenadas en landing_pages hacia su tabla lógica del CRM
const unpackLandingRow = (row) => {
  if (!row || typeof row !== "object") return { table: "landing_pages", record: row };
  const cfg = (row.config && typeof row.config === "object") ? row.config : {};
  const cnt = (row.contenido && typeof row.contenido === "object") ? row.contenido : {};
  if (cfg.__type === "form") {
    return {
      table: "formularios_publicos",
      record: {
        ...cfg,
        id: row.id,
        org_id: row.org_id || cfg.org_id || cfg.__org_id,
        nombre: row.nombre || cfg.nombre || "Formulario",
        campos: Array.isArray(cfg.campos) ? cfg.campos : (Array.isArray(cnt.campos) ? cnt.campos : []),
        apariencia: cfg.apariencia || {}
      }
    };
  }
  if (cfg.__type === "automation") {
    return {
      table: "automatizaciones",
      record: {
        ...cfg,
        id: row.id,
        org_id: row.org_id || cfg.org_id || cfg.__org_id,
        nombre: row.nombre || cfg.nombre || "Regla",
        activo: row.activa ?? cfg.activo ?? true
      }
    };
  }
  if (cfg.__type === "gasto") {
    return {
      table: "finanzas_gastos",
      record: { ...cfg, id: row.id, org_id: row.org_id || cfg.org_id || cfg.__org_id }
    };
  }
  if (cfg.__type === "wa_template") {
    return {
      table: "whatsapp_plantillas",
      record: {
        ...cfg,
        id: row.id,
        org_id: row.org_id || cfg.org_id || cfg.__org_id,
        titulo: row.nombre || cfg.titulo || "Plantilla",
        mensaje: cfg.mensaje ?? cnt.mensaje ?? "",
        activo: row.activa ?? cfg.activo ?? true
      }
    };
  }
  if (cfg.__type === "quote") {
    return {
      table: "cotizaciones",
      record: {
        ...cfg,
        id: row.id,
        org_id: row.org_id || cfg.org_id || cfg.__org_id,
        numero: cfg.numero || row.nombre || "COT",
        items: Array.isArray(cfg.items) ? cfg.items : (Array.isArray(cnt.items) ? cnt.items : [])
      }
    };
  }
  if (cfg.__type === "sched_msg") {
    return {
      table: "scheduled_messages",
      record: {
        ...cfg,
        id: row.id,
        org_id: row.org_id || cfg.org_id || cfg.__org_id,
        mensaje: cfg.mensaje ?? cnt.mensaje ?? ""
      }
    };
  }
  if (cfg.__type === "booking_link") {
    return {
      table: "booking_links",
      record: {
        ...cfg,
        id: row.id,
        org_id: row.org_id || cfg.org_id || cfg.__org_id,
        titulo: cfg.titulo || row.nombre || "Agenda de Citas",
        activo: row.activa ?? cfg.activo ?? true
      }
    };
  }
  if (cfg.__type === "client_portal") {
    return {
      table: "client_portals",
      record: {
        ...cfg,
        id: row.id,
        org_id: row.org_id || cfg.org_id || cfg.__org_id,
        activo: row.activa ?? cfg.activo ?? true
      }
    };
  }
  if (cfg.__type === "recurring_billing") {
    return {
      table: "cobros_recurrentes",
      record: {
        ...cfg,
        id: row.id,
        org_id: row.org_id || cfg.org_id || cfg.__org_id,
        historial_pagos: Array.isArray(cfg.historial_pagos) ? cfg.historial_pagos : []
      }
    };
  }
  if (cfg.__type === "wa_bot_cfg") {
    return {
      table: "wa_bot_config",
      record: {
        ...cfg,
        id: row.id,
        org_id: row.org_id || cfg.org_id || cfg.__org_id,
        activo: row.activa ?? cfg.activo ?? false
      }
    };
  }
  if (cfg.__type === "wa_campaign") {
    return {
      table: "wa_campanas",
      record: {
        ...cfg,
        id: row.id,
        org_id: row.org_id || cfg.org_id || cfg.__org_id
      }
    };
  }
  if (cfg.__type === "nps_survey") {
    return {
      table: "encuestas_nps",
      record: {
        ...cfg,
        id: row.id,
        org_id: row.org_id || cfg.org_id || cfg.__org_id
      }
    };
  }
  if (cfg.__type === "delivery_project") {
    return {
      table: "proyectos_entrega",
      record: {
        ...cfg,
        id: row.id,
        org_id: row.org_id || cfg.org_id || cfg.__org_id,
        tareas: Array.isArray(cfg.tareas) ? cfg.tareas : []
      }
    };
  }
  if (cfg.__type === "payment_link") {
    return {
      table: "enlaces_cobro",
      record: {
        ...cfg,
        id: row.id,
        org_id: row.org_id || cfg.org_id || cfg.__org_id
      }
    };
  }
  if (cfg.__type === "web_widget") {
    return {
      table: "web_widgets",
      record: {
        ...cfg,
        id: row.id,
        org_id: row.org_id || cfg.org_id || cfg.__org_id,
        activo: row.activa ?? cfg.activo ?? true
      }
    };
  }
  if (cfg.__type === "payment_plan") {
    return {
      table: "planes_pago",
      record: {
        ...cfg,
        id: row.id,
        org_id: row.org_id || cfg.org_id || cfg.__org_id,
        cuotas: Array.isArray(cfg.cuotas) ? cfg.cuotas : []
      }
    };
  }
  if (cfg.__type === "support_ticket") {
    return {
      table: "tickets_soporte",
      record: {
        ...cfg,
        id: row.id,
        org_id: row.org_id || cfg.org_id || cfg.__org_id,
        mensajes: Array.isArray(cfg.mensajes) ? cfg.mensajes : []
      }
    };
  }
  if (cfg.__type === "legal_contract") {
    return {
      table: "contratos_legales",
      record: {
        ...cfg,
        id: row.id,
        org_id: row.org_id || cfg.org_id || cfg.__org_id
      }
    };
  }
  if (cfg.__type === "client_asset") {
    return {
      table: "activos_clientes",
      record: {
        ...cfg,
        id: row.id,
        org_id: row.org_id || cfg.org_id || cfg.__org_id
      }
    };
  }
  if (cfg.__type === "team_room") {
    return {
      table: "team_chat_rooms",
      record: {
        ...cfg,
        id: row.id,
        org_id: row.org_id || cfg.org_id || cfg.__org_id,
        nombre: row.nombre || cfg.nombre || "Grupo",
        miembros: Array.isArray(cfg.miembros) ? cfg.miembros : []
      }
    };
  }
  if (cfg.__type === "team_msg") {
    return {
      table: "team_chat_messages",
      record: {
        ...cfg,
        id: row.id,
        org_id: row.org_id || cfg.org_id || cfg.__org_id,
        texto: cfg.texto ?? cnt.texto ?? ""
      }
    };
  }
  return {
    table: "landing_pages",
    record: {
      ...cnt,
      ...cfg,
      id: row.id,
      org_id: row.org_id || cfg.org_id || cfg.__org_id,
      slug: row.slug || cfg.slug || row.id,
      titulo: row.nombre || cfg.titulo || "Landing Page",
      activo: row.activa ?? cfg.activo ?? true
    }
  };
};

// Todas las tablas de negocio están estrictamente aisladas por organización (excepto 'organizacion' que usa `id`)
const TABLAS_CON_ORG = new Set(TABLAS_SUPA.filter(t => t !== "organizacion"));

// Helper para limpiar completamente todas las credenciales locales al cerrar sesión
export function clearLocalAuthStorage() {
  try {
    localStorage.removeItem("crm_usuario_activo");
    localStorage.removeItem("crm_owner_id");
    localStorage.removeItem("crm_theme");
    localStorage.removeItem("keep_logged_in");
    Object.keys(localStorage).forEach(key => {
      if (key.startsWith("sb-") && key.endsWith("-auth-token")) {
        localStorage.removeItem(key);
      }
    });
    sessionStorage.clear();
  } catch (_) {}
}

// Verifica contra Supabase Auth (/auth/v1/user) si la sesión sigue activa (detecta cierre global remoto)
async function verifySessionWithServer(accessToken) {
  if (!accessToken) return "unknown";
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3500);
  try {
    const resp = await fetch(`${SUPA_URL}/auth/v1/user`, {
      headers: {
        "apikey": SUPA_KEY,
        "Authorization": `Bearer ${accessToken}`
      },
      signal: ctrl.signal
    });
    if (resp.status === 401 || resp.status === 403) return "revoked";
    if (resp.ok) return "valid";
    return "unknown";
  } catch (_) {
    return "unknown"; // Error de red/timeout: no cerrar sesión por desconexión temporal
  } finally {
    clearTimeout(timer);
  }
}

// Revoca la sesión directamente en Supabase Auth REST (scope: 'global' | 'local')
export async function revokeSupabaseSession(scope = "local") {
  const storageKey = "sb-wzjotqragegymyejudnm-auth-token";
  let token = null;
  try {
    const raw = localStorage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : null;
    token = parsed?.access_token || null;
  } catch (_) {}

  const tasks = [];
  if (token) {
    tasks.push(
      fetch(`${SUPA_URL}/auth/v1/logout?scope=${encodeURIComponent(scope)}`, {
        method: "POST",
        headers: {
          "apikey": SUPA_KEY,
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json"
        }
      }).catch(() => {})
    );
  }
  tasks.push(sb.auth.signOut({ scope }).catch(() => {}));

  await Promise.race([
    Promise.allSettled(tasks),
    new Promise(r => setTimeout(r, 3500))
  ]);
}

// Helper a nivel de módulo (inmune al Web Lock de Supabase JS v2 y sin alterar el orden de hooks en HMR)
async function getValidToken(forceRefresh = false) {
  const storageKey = "sb-wzjotqragegymyejudnm-auth-token";
  try {
    const raw = localStorage.getItem(storageKey);
    const sbStorage = raw ? JSON.parse(raw) : null;
    const exp = sbStorage?.expires_at ? Number(sbStorage.expires_at) : 0;
    const nowSec = Math.floor(Date.now() / 1000);

    if (!forceRefresh && sbStorage?.access_token && (!exp || exp - nowSec > 60)) {
      return sbStorage.access_token;
    }

    if (sbStorage?.refresh_token) {
      const resp = await fetch(`${SUPA_URL}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST",
        headers: { "apikey": SUPA_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: sbStorage.refresh_token })
      });
      if (resp.ok) {
        const fresh = await resp.json();
        if (fresh?.access_token) {
          const updated = {
            ...sbStorage,
            ...fresh,
            expires_at: fresh.expires_at || (Math.floor(Date.now() / 1000) + (fresh.expires_in || 3600))
          };
          localStorage.setItem(storageKey, JSON.stringify(updated));
          sb.auth.setSession({ access_token: fresh.access_token, refresh_token: fresh.refresh_token }).catch(() => { });
          return fresh.access_token;
        }
      } else if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
        // Refresh token revocado (ej. "Cerrar sesión en todos los dispositivos")
        return "__REVOKED__";
      }
    }
    return sbStorage?.access_token || undefined;
  } catch (e) {
    return undefined;
  }
}

// Límites para evitar sobrecarga de datos históricos
const LIMITS = {
  auditoria: 50,
  actividades: 100,
  whatsapp_messages: 1000,
  notificaciones: 50,
  emails: 100,
  team_chat_messages: 2000
};

/* ═══════════════════════════════════════════
   HOOK: ESTADO EXCLUSIVAMENTE SUPABASE
═══════════════════════════════════════════ */
export function useSupaState() {
  // Estado local inicializado con SEMILLA como fallback temporal mientras carga Supabase
  const [db, setDbRaw] = useState(() => {
    // 1. Estado Base (Semilla expandida con todas las tablas como arrays para evitar crashes)
    const base = { ...SEMILLA };
    TABLAS_SUPA.forEach(t => { if (!base[t]) base[t] = []; });

    try {
      const savedTheme = localStorage.getItem("crm_theme") || "light";
      applyTheme(savedTheme);

      // Restaurar usuario de localStorage
      const raw = localStorage.getItem("crm_usuario_activo");
      const usuario = raw ? JSON.parse(raw) : null;

      // Restaurar datos de tablas desde sessionStorage SOLO si pertenecen exactamente al mismo usuario y organización
      const cachedData = sessionStorage.getItem("crm_db_cache");
      if (cachedData && usuario?.org_id) {
        const parsed = JSON.parse(cachedData);
        const sameOrg = parsed._org_id && String(parsed._org_id).toLowerCase() === String(usuario.org_id).toLowerCase();
        const sameUser = !parsed._user_id || !usuario.id || String(parsed._user_id) === String(usuario.id);
        if (sameOrg && sameUser) {
          return { ...base, ...parsed, usuario };
        } else {
          sessionStorage.removeItem("crm_db_cache");
        }
      }

      if (usuario) return { ...base, usuario };
    } catch (e) { }
    return base;
  });

  const [estadoSupa, setEstadoSupa] = useState("conectando");
  const [cargando, setCargando] = useState(true);
  const [cargandoFondo, setCargandoFondo] = useState(true);
  const [isAppReady, setIsAppReady] = useState(false);
  const [session, setSession] = useState(null);
  const [isRecoveryMode, setIsRecoveryMode] = useState(false);
  const channelRef = useRef(null);
  const orgChannelRef = useRef(null);
  const clientSessionIdRef = useRef(`tab_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`);
  const silentSyncInFlightRef = useRef(false);
  const lastSilentSyncRef = useRef(0);
  const userLoadedRef = useRef(null); // tracks which userId has been fully loaded
  const [intentoCarga, setIntentoCarga] = useState(0);

  // Aplicar cambios en tiempo real recibidos desde otros usuarios/dispositivos de la misma organización
  const applyRemoteDbChange = useCallback((payload) => {
    if (!payload || !payload.table || !payload.action) return;
    if (payload._senderId && payload._senderId === clientSessionIdRef.current) return;
    const normTable = payload.table === "plantillasemail" ? "plantillasEmail" : payload.table;
    if (!ALL_SYNC_TABLES.has(normTable)) return;

    setDbRaw(prev => {
      const activeOrg = prev.usuario?.org_id;
      if (!activeOrg) return prev;
      const isOwnerRt = String(activeOrg).toLowerCase() === OWNER_ORG_ID || Boolean(prev.usuario?.id && localStorage.getItem("crm_owner_id") === prev.usuario.id);

      // Guard 1 (FAIL-CLOSED): Aislamiento estricto por organización
      if (normTable !== "organizacion") {
        if (payload.org_id && String(payload.org_id).toLowerCase() !== String(activeOrg).toLowerCase()) {
          return prev;
        }
      }

      // Guard 2: Correos y cuentas de correo son privados por usuario
      if (["emails", "email_accounts"].includes(normTable)) {
        if (payload.user_id && prev.usuario?.id && String(payload.user_id) !== String(prev.usuario.id)) {
          return prev;
        }
      }

      const lista = Array.isArray(prev[normTable]) ? prev[normTable] : [];

      if (payload.action === "upsert") {
        const rawRecs = Array.isArray(payload.records)
          ? payload.records
          : (payload.record ? [payload.record] : []);
        if (rawRecs.length === 0) return prev;

        const validRecs = rawRecs.filter(rec => {
          if (!rec || !rec.id) return false;
          if (normTable === "organizacion") {
            return isOwnerRt || String(rec.id).toLowerCase() === String(activeOrg).toLowerCase();
          }
          if (["emails", "email_accounts"].includes(normTable)) {
            if (rec.user_id && prev.usuario?.id && String(rec.user_id) !== String(prev.usuario.id)) return false;
          }
          return belongsToOrg(rec, activeOrg, normTable);
        });
        if (validRecs.length === 0) return prev;

        let changed = false;
        let nextLista = [...lista];
        let userUpdate = {};

        for (const rec of validRecs) {
          const finalRec = normTable === "organizacion" ? hydrateOrg(rec) : rec;
          const idx = nextLista.findIndex(r => r.id === finalRec.id);
          if (idx >= 0) {
            const merged = { ...nextLista[idx], ...finalRec };
            if (JSON.stringify(nextLista[idx]) !== JSON.stringify(merged)) {
              nextLista[idx] = merged;
              changed = true;
            }
          } else {
            nextLista = [finalRec, ...nextLista];
            changed = true;
          }

          if (normTable === "usuariosApp" && prev.usuario && (
            finalRec.id === prev.usuario.id ||
            (finalRec.email && prev.usuario.email && finalRec.email.toLowerCase() === prev.usuario.email.toLowerCase())
          )) {
            const nextUser = { ...prev.usuario, ...finalRec };
            if (JSON.stringify(prev.usuario) !== JSON.stringify(nextUser)) {
              userUpdate = { usuario: nextUser };
              changed = true;
              try { localStorage.setItem("crm_usuario_activo", JSON.stringify(nextUser)); } catch (_) {}
            }
          }
        }

        if (!changed) return prev;
        try {
          const cache = JSON.parse(sessionStorage.getItem("crm_db_cache") || "{}");
          if (!cache._org_id || String(cache._org_id).toLowerCase() === String(activeOrg).toLowerCase()) {
            cache[normTable] = nextLista;
            sessionStorage.setItem("crm_db_cache", JSON.stringify(cache));
          }
        } catch (_) {}
        return { ...prev, [normTable]: nextLista, ...userUpdate };
      }

      if (payload.action === "delete" && payload.id !== undefined && payload.id !== null) {
        if (!lista.some(r => r.id === payload.id)) return prev;
        const filtrada = lista.filter(r => r.id !== payload.id);
        try {
          const cache = JSON.parse(sessionStorage.getItem("crm_db_cache") || "{}");
          if (!cache._org_id || String(cache._org_id).toLowerCase() === String(activeOrg).toLowerCase()) {
            cache[normTable] = filtrada;
            sessionStorage.setItem("crm_db_cache", JSON.stringify(cache));
          }
        } catch (_) {}
        return { ...prev, [normTable]: filtrada };
      }

      return prev;
    });
  }, []);

  const broadcastDbChange = useCallback((payload) => {
    if (!payload || !payload.table || !payload.action) return;
    const stamped = { ...payload, _senderId: clientSessionIdRef.current };
    try { window.emitCrmSync?.("crm_db_change", stamped); } catch (_) {}
    try {
      orgChannelRef.current?.send({
        type: "broadcast",
        event: "crm_db_change",
        payload: stamped
      });
    } catch (_) {}
  }, []);

  const setDb = useCallback((next) => {
    setDbRaw((prev) => {
      const v = typeof next === "function" ? next(prev) : next;

      // Persistir sesión de usuario activo en localStorage
      if (v?.usuario) {
        try {
          localStorage.setItem("crm_usuario_activo", JSON.stringify(v.usuario));
          // Guardar tema por separado para que persista
          if (v.usuario.tema) {
            localStorage.setItem("crm_theme", v.usuario.tema);
          }
        } catch (e) { }
      }

      // Auto-sync is disabled for safety. Use guardarEnSupa for modifications to Supabase.
      return v;
    });
  }, []);


  // ── Cargar datos desde Supabase con prioridad ─────────────────────────────
  const cargarDeSupa = useCallback(async (orgIdForzado, userIdForzado, opts = {}) => {
    const silent = Boolean(opts && opts.silent);
    if (silent && silentSyncInFlightRef.current) return;
    if (silent) silentSyncInFlightRef.current = true;
    try {
      if (!silent) setCargando(true);
      const orgIdDefecto = "00000000-0000-0000-0000-000000000001";
      const esUUID = (id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

      let savedUser = null;
      try { savedUser = JSON.parse(localStorage.getItem("crm_usuario_activo") || "null"); } catch (_) {}

      let oi = orgIdForzado || savedUser?.org_id;
      if (!esUUID(oi)) oi = orgIdDefecto;

      const userId = userIdForzado || savedUser?.id;
      const esDuenoGlobal = String(oi).toLowerCase() === OWNER_ORG_ID || Boolean(userId && localStorage.getItem("crm_owner_id") === userId);

      // Si cambió la organización o el usuario respecto a la caché, limpiar TODAS las tablas en memoria inmediatamente
      try {
        const prevCache = JSON.parse(sessionStorage.getItem("crm_db_cache") || "{}");
        if (prevCache._org_id && String(prevCache._org_id).toLowerCase() !== String(oi).toLowerCase()) {
          sessionStorage.removeItem("crm_db_cache");
          setDbRaw(prev => {
            const limpio = { ...SEMILLA, usuario: prev.usuario };
            TABLAS_SUPA.forEach(t => { if (!limpio[t]) limpio[t] = []; });
            return limpio;
          });
        }
      } catch (_) {}

      let token = await getValidToken(false);
      if (token) {
        try { sb.realtime.setAuth(token); } catch (_) {}
      }

      if (!silent) console.log(`[SUPA] Cargando datos aislados para Org: ${oi}`);

      const fetchTableRest = async (tabla, authToken) => {
        const realTable = tabla === "plantillasEmail" ? "plantillasemail" : tabla;
        const buildParams = (useOrg) => {
          const params = new URLSearchParams();
          params.set("select", "*");
          if (tabla === "organizacion") {
            // Solo el dueño global puede ver el catálogo completo de organizaciones
            if (!esDuenoGlobal) params.set("id", `eq.${oi}`);
          } else if (useOrg && oi && TABLAS_CON_ORG.has(tabla)) {
            params.set("org_id", `eq.${oi}`);
          }
          if (["emails", "email_accounts"].includes(tabla)) {
            if (userId) params.set("user_id", `eq.${userId}`);
            else return null;
          }
          if (tabla === "emails") {
            params.set("order", "fecha.desc");
          } else if (tabla === "team_chat_rooms") {
            params.set("order", "ultima_actividad.desc");
          } else if (tabla === "team_chat_messages") {
            params.set("order", "creado.desc");
          }
          if (LIMITS[tabla]) {
            params.set("limit", String(LIMITS[tabla]));
          }
          return params;
        };

        const params = buildParams(true);
        if (!params) return { data: [], error: null };

        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 8000);
        try {
          const runReq = (p, tk) => fetch(`${SUPA_URL}/rest/v1/${realTable}?${p.toString()}`, {
            headers: {
              "apikey": SUPA_KEY,
              ...(tk ? { "Authorization": `Bearer ${tk}` } : {})
            },
            signal: ctrl.signal
          });

          let r = await runReq(params, authToken);
          if (r.status === 401) {
            const refreshed = await getValidToken(true);
            if (refreshed) {
              token = refreshed;
              r = await runReq(params, refreshed);
            }
          }
          // Si la tabla aún no tiene columna org_id en Postgres (400 / 42703),
          // recuperamos y filtramos ESTRICTAMENTE (fail-closed) por aislamiento de tenant.
          let usedFallbackFilter = false;
          if (r.status === 400 && params.has("org_id")) {
            usedFallbackFilter = true;
            const pNoOrg = buildParams(false);
            if (pNoOrg) r = await runReq(pNoOrg, token);
          }
          if (!r.ok) {
            const errBody = await r.json().catch(() => ({}));
            return { data: null, error: new Error(errBody.message || `HTTP ${r.status}`) };
          }
          const rows = await r.json();
          const list = Array.isArray(rows) ? rows : [];
          if (tabla === "organizacion") {
            const filteredOrgs = esDuenoGlobal ? list : list.filter(o => String(o.id).toLowerCase() === String(oi).toLowerCase());
            return { data: filteredOrgs, error: null };
          }
          // Defensa en profundidad: SIEMPRE validar aislamiento de tenant (en modo nativo y en fallback)
          const isolated = list.filter(row => belongsToOrg(row, oi, tabla));
          if (usedFallbackFilter && list.length !== isolated.length) {
            console.log(`🔒 [Tenant] ${tabla}: filtradas ${list.length - isolated.length} filas de otra organización.`);
          }
          return { data: isolated, error: null };
        } catch (err) {
          console.error(`[fetchData] Error o timeout en tabla ${tabla}:`, err.message);
          return { data: null, error: err };
        } finally {
          clearTimeout(timer);
        }
      };

      const fetchData = async (tablas) => {
        return await Promise.allSettled(tablas.map(t => fetchTableRest(t, token)));
      };

      // 1. Cargar CRÍTICAS primero
      const resCriticos = await fetchData(TABLAS_CRITICAS);
      const estadoInicial = {};
      TABLAS_CRITICAS.forEach((tabla, i) => {
        if (resCriticos[i].status === 'fulfilled' && !resCriticos[i].value.error && Array.isArray(resCriticos[i].value.data)) {
          const rows = resCriticos[i].value.data;
          estadoInicial[tabla] = tabla === "organizacion" ? rows.map(hydrateOrg) : rows;
        }
      });
      setDb(d => {
        let usuarioActualizado = d.usuario;
        if (Array.isArray(estadoInicial.usuariosApp) && d.usuario) {
          const fresh = estadoInicial.usuariosApp.find(
            u => (d.usuario.id && u.id === d.usuario.id) || (d.usuario.email && u.email && u.email.toLowerCase() === d.usuario.email.toLowerCase())
          );
          if (fresh) {
            usuarioActualizado = { ...d.usuario, ...fresh };
          }
        }
        let changed = false;
        const nextSlice = {};
        for (const [k, v] of Object.entries(estadoInicial)) {
          if (!silent || JSON.stringify(d[k]) !== JSON.stringify(v)) {
            nextSlice[k] = v;
            changed = true;
          }
        }
        if (usuarioActualizado && JSON.stringify(d.usuario) !== JSON.stringify(usuarioActualizado)) {
          nextSlice.usuario = usuarioActualizado;
          changed = true;
        }
        if (silent && !changed) return d;
        const nuevoEstado = { ...d, ...nextSlice };
        try {
          const prevCache = JSON.parse(sessionStorage.getItem("crm_db_cache") || "{}");
          const cacheData = (prevCache._org_id && String(prevCache._org_id).toLowerCase() === String(oi).toLowerCase()) ? { ...prevCache } : {};
          cacheData._org_id = oi;
          cacheData._user_id = userId || usuarioActualizado?.id || null;
          TABLAS_CRITICAS.forEach(t => { if (estadoInicial[t]) cacheData[t] = estadoInicial[t]; });
          sessionStorage.setItem("crm_db_cache", JSON.stringify(cacheData));
        } catch (e) { }
        return nuevoEstado;
      });
      if (!silent) {
        setEstadoSupa("conectado");
        setIsAppReady(true);
      }

      // 2. Cargar FONDO después (sin bloquear la UI)
      setTimeout(async () => {
        try {
        const resFondo = await fetchData(TABLAS_FONDO);
        const estadoFondo = {};
        TABLAS_FONDO.forEach((tabla, i) => {
          if (resFondo[i].status === 'fulfilled' && !resFondo[i].value.error && Array.isArray(resFondo[i].value.data)) {
            estadoFondo[tabla] = resFondo[i].value.data;
          }
        });
        // Desempaquetar entidades polimórficas almacenadas en landing_pages
        if (Array.isArray(estadoFondo.landing_pages)) {
          const lps = [];
          const fms = Array.isArray(estadoFondo.formularios_publicos) ? [...estadoFondo.formularios_publicos] : [];
          const auts = Array.isArray(estadoFondo.automatizaciones) ? [...estadoFondo.automatizaciones] : [];
          const gsts = Array.isArray(estadoFondo.finanzas_gastos) ? [...estadoFondo.finanzas_gastos] : [];
          const watpls = [];
          const cots = [];
          const schedMsgs = [];
          const bookingLinks = [];
          const clientPortals = [];
          const cobrosRec = [];
          const waBotCfg = [];
          const waCamps = [];
          const npsSurveys = [];
          const deliveryProjects = [];
          const paymentLinks = [];
          const webWidgets = [];
          const paymentPlans = [];
          const supportTickets = [];
          const legalContracts = [];
          const clientAssets = [];
          const tRooms = Array.isArray(estadoFondo.team_chat_rooms) ? [...estadoFondo.team_chat_rooms] : [];
          const tMsgs = Array.isArray(estadoFondo.team_chat_messages) ? [...estadoFondo.team_chat_messages] : [];
          estadoFondo.landing_pages.forEach(row => {
            const { table: targetT, record: unpacked } = unpackLandingRow(row);
            if (targetT === "formularios_publicos") {
              if (!fms.find(f => f.id === unpacked.id)) fms.push(unpacked);
            } else if (targetT === "automatizaciones") {
              if (!auts.find(a => a.id === unpacked.id)) auts.push(unpacked);
            } else if (targetT === "finanzas_gastos") {
              if (!gsts.find(g => g.id === unpacked.id)) gsts.push(unpacked);
            } else if (targetT === "whatsapp_plantillas") {
              if (!watpls.find(w => w.id === unpacked.id)) watpls.push(unpacked);
            } else if (targetT === "cotizaciones") {
              if (!cots.find(c => c.id === unpacked.id)) cots.push(unpacked);
            } else if (targetT === "scheduled_messages") {
              if (!schedMsgs.find(s => s.id === unpacked.id)) schedMsgs.push(unpacked);
            } else if (targetT === "booking_links") {
              if (!bookingLinks.find(b => b.id === unpacked.id)) bookingLinks.push(unpacked);
            } else if (targetT === "client_portals") {
              if (!clientPortals.find(cp => cp.id === unpacked.id)) clientPortals.push(unpacked);
            } else if (targetT === "cobros_recurrentes") {
              if (!cobrosRec.find(cr => cr.id === unpacked.id)) cobrosRec.push(unpacked);
            } else if (targetT === "wa_bot_config") {
              if (!waBotCfg.find(wb => wb.id === unpacked.id)) waBotCfg.push(unpacked);
            } else if (targetT === "wa_campanas") {
              if (!waCamps.find(wc => wc.id === unpacked.id)) waCamps.push(unpacked);
            } else if (targetT === "encuestas_nps") {
              if (!npsSurveys.find(ns => ns.id === unpacked.id)) npsSurveys.push(unpacked);
            } else if (targetT === "proyectos_entrega") {
              if (!deliveryProjects.find(dp => dp.id === unpacked.id)) deliveryProjects.push(unpacked);
            } else if (targetT === "enlaces_cobro") {
              if (!paymentLinks.find(pl => pl.id === unpacked.id)) paymentLinks.push(unpacked);
            } else if (targetT === "web_widgets") {
              if (!webWidgets.find(ww => ww.id === unpacked.id)) webWidgets.push(unpacked);
            } else if (targetT === "planes_pago") {
              if (!paymentPlans.find(pp => pp.id === unpacked.id)) paymentPlans.push(unpacked);
            } else if (targetT === "tickets_soporte") {
              if (!supportTickets.find(tk => tk.id === unpacked.id)) supportTickets.push(unpacked);
            } else if (targetT === "contratos_legales") {
              if (!legalContracts.find(ct => ct.id === unpacked.id)) legalContracts.push(unpacked);
            } else if (targetT === "activos_clientes") {
              if (!clientAssets.find(as => as.id === unpacked.id)) clientAssets.push(unpacked);
            } else if (targetT === "team_chat_rooms") {
              if (!tRooms.find(r => r.id === unpacked.id)) tRooms.push(unpacked);
            } else if (targetT === "team_chat_messages") {
              if (!tMsgs.find(m => m.id === unpacked.id)) tMsgs.push(unpacked);
            } else {
              lps.push(unpacked);
            }
          });
          estadoFondo.landing_pages = lps;
          estadoFondo.formularios_publicos = fms;
          estadoFondo.automatizaciones = auts;
          estadoFondo.finanzas_gastos = gsts;
          estadoFondo.whatsapp_plantillas = watpls;
          estadoFondo.cotizaciones = cots;
          estadoFondo.scheduled_messages = schedMsgs;
          estadoFondo.booking_links = bookingLinks;
          estadoFondo.client_portals = clientPortals;
          estadoFondo.cobros_recurrentes = cobrosRec;
          estadoFondo.wa_bot_config = waBotCfg;
          estadoFondo.wa_campanas = waCamps;
          estadoFondo.encuestas_nps = npsSurveys;
          estadoFondo.proyectos_entrega = deliveryProjects;
          estadoFondo.enlaces_cobro = paymentLinks;
          estadoFondo.web_widgets = webWidgets;
          estadoFondo.planes_pago = paymentPlans;
          estadoFondo.tickets_soporte = supportTickets;
          estadoFondo.contratos_legales = legalContracts;
          estadoFondo.activos_clientes = clientAssets;
          estadoFondo.team_chat_rooms = tRooms;
          estadoFondo.team_chat_messages = tMsgs;
        }
        setDb(d => {
          let changed = false;
          const nextSlice = {};
          for (const [k, v] of Object.entries(estadoFondo)) {
            if (!silent || JSON.stringify(d[k]) !== JSON.stringify(v)) {
              nextSlice[k] = v;
              changed = true;
            }
          }
          if (silent && !changed) return d;
          const nuevoEstado = { ...d, ...nextSlice };
          try {
            const prevCache = JSON.parse(sessionStorage.getItem("crm_db_cache") || "{}");
            const cacheData = (prevCache._org_id && String(prevCache._org_id).toLowerCase() === String(oi).toLowerCase()) ? { ...prevCache } : {};
            cacheData._org_id = oi;
            cacheData._user_id = userId || nuevoEstado.usuario?.id || null;
            [...TABLAS_CRITICAS, ...TABLAS_FONDO, "whatsapp_plantillas", "cotizaciones", "scheduled_messages", "booking_links", "client_portals", "cobros_recurrentes", "wa_bot_config", "wa_campanas", "encuestas_nps", "proyectos_entrega", "enlaces_cobro", "web_widgets", "planes_pago", "tickets_soporte", "contratos_legales", "activos_clientes", "team_chat_rooms", "team_chat_messages"].forEach(t => { if (nuevoEstado[t]) cacheData[t] = nuevoEstado[t]; });
            sessionStorage.setItem("crm_db_cache", JSON.stringify(cacheData));
          } catch (e) { }
          return nuevoEstado;
        });
        if (!silent) {
          setCargandoFondo(false);
          console.log("✅ Carga de fondo completada.");
        }
        } finally {
          if (silent) {
            silentSyncInFlightRef.current = false;
            lastSilentSyncRef.current = Date.now();
          }
        }
      }, silent ? 80 : 300);

    } catch (e) {
      if (!silent) {
        console.error("Error en cargarDeSupa:", e.message);
        setEstadoSupa("error");
      }
      if (silent) silentSyncInFlightRef.current = false;
    } finally {
      if (!silent) setCargando(false);
    }
  }, [setDb]);

  // ── Sembrar datos iniciales de seed.js en Supabase ────────────────────────
  const sembrarDatos = async () => {
    const operaciones = [
      sb.from("contactos").upsert(SEMILLA.contactos || []),
      sb.from("empresas").upsert(SEMILLA.empresas || []),
      sb.from("deals").upsert(SEMILLA.deals || []),
      sb.from("actividades").upsert(SEMILLA.actividades || []),
      sb.from("tareas").upsert(SEMILLA.tareas || []),
      sb.from("emails").upsert(SEMILLA.emails || []),
      sb.from("notas").upsert(SEMILLA.notas || []),
      sb.from("productos").upsert(SEMILLA.productos || []),
      sb.from("pipelines").upsert(SEMILLA.pipelines || []),
      sb.from("usuariosApp").upsert(SEMILLA.usuariosApp || []),
      sb.from("documentos").upsert(SEMILLA.documentos || []),
    ];
    const resultados = await Promise.all(operaciones);
    resultados.forEach((r, i) => {
      if (r.error) console.warn(`Error sembrando tabla ${i}:`, r.error.message);
    });
    console.log("✅ Datos iniciales sembrados en Supabase correctamente.");
  };

  // ── Auth + Carga inicial ───────────────────────────────────────────────────
  useEffect(() => {
    let montado = true;

    const iniciarApp = async () => {
      // Temporizador estricto de seguridad: máximo 2.5 segundos de pantalla de carga
      const timeoutFallback = setTimeout(() => {
        if (montado) {
          console.warn("⚠️ Tiempo de carga excedido (10s). Forzando isAppReady a true.");
          setCargando(false);
          setIsAppReady(true);
        }
      }, 10000);

      try {
        let uLocal = null;
        try {
          const raw = localStorage.getItem("crm_usuario_activo");
          if (raw) uLocal = JSON.parse(raw);
        } catch (e) { console.warn("Error leyendo user local", e); }

        // 1. Obtener sesión actual y verificar que NO haya sido revocada globalmente
        let session = null;
        let sessionError = null;
        try {
          const rawTok = localStorage.getItem("sb-wzjotqragegymyejudnm-auth-token");
          const parsedTok = rawTok ? JSON.parse(rawTok) : null;
          if (parsedTok?.user) {
            const freshToken = await getValidToken(false);
            if (freshToken === "__REVOKED__") {
              sessionError = new Error("Sesión revocada en otro dispositivo");
            } else {
              const candidateToken = freshToken || parsedTok.access_token;
              const status = await verifySessionWithServer(candidateToken);
              if (status === "revoked") {
                sessionError = new Error("Sesión cerrada en todos los dispositivos");
              } else {
                session = { ...parsedTok, access_token: candidateToken };
              }
            }
          } else {
            const resSess = await Promise.race([
              sb.auth.getSession(),
              new Promise((_, reject) => setTimeout(() => reject(new Error("getSession timeout")), 2500))
            ]);
            session = resSess?.data?.session || null;
            sessionError = resSess?.error || null;
          }
        } catch (lockErr) {
          console.warn("⚠️ getSession fallback:", lockErr.message);
        }

        // ── CRITICAL: If the session was revoked globally or refresh token is invalid, sign out immediately ──
        if (sessionError) {
          console.warn("Supabase auth error:", sessionError.message);
          console.warn("🔑 Sesión inválida o cerrada en otro dispositivo. Limpiando datos para ir al login...");
          clearLocalAuthStorage();
          sb.auth.signOut({ scope: "local" }).catch(() => {});
          if (montado) {
            setDb((d) => ({ ...d, usuario: null }));
            setSession(null);
            setCargando(false);
            setIsAppReady(true);
          }
          clearTimeout(timeoutFallback);
          return;
        }

        if (!montado) return;
        setSession(session);

        // If no session at all, check if we have a valid fallback user
        if (!session) {
          if (uLocal && uLocal.isFallback && montado) {
            // Es un usuario de respaldo local, confiamos en él y cargamos sus datos
            setDb((d) => ({ ...d, usuario: uLocal }));
            await cargarDeSupa(uLocal.org_id, uLocal.id);
            setIsAppReady(true);
            setCargando(false);
            clearTimeout(timeoutFallback);
            return;
          }

          // Otherwise, clear stale user from localStorage so Login renders
          localStorage.removeItem("crm_usuario_activo");
          setDb((d) => ({ ...d, usuario: null }));
          setCargando(false);
          setIsAppReady(true);
          clearTimeout(timeoutFallback);
          return;
        }

        if (session) {
          // Mostrar nombre provisional (evita usuario vacío temporalmente)
          setDb((d) => {
            const tempName = d.usuario?.name || session.user.user_metadata?.name || session.user.email;
            const tempAvatar = tempName.split(" ").map(w => w[0]).join("").slice(0, 2).toUpperCase() || "U";
            return {
              ...d,
              usuario: {
                ...d.usuario,
                name: tempName,
                email: session.user.email,
                avatar: d.usuario?.avatar || tempAvatar,
                role: d.usuario?.role || session.user.user_metadata?.role || "user",
                activo: d.usuario?.activo !== false,
              }
            };
          });

          // Consultar directamente vía REST para evitar bloqueos de Supabase JS
          let userRow = null;
          try {
            const tk = session.access_token || await getValidToken(false);
            const rUser = await fetch(`${SUPA_URL}/rest/v1/usuariosApp?select=*&email=eq.${encodeURIComponent(session.user.email)}&limit=1`, {
              headers: { "apikey": SUPA_KEY, ...(tk ? { "Authorization": `Bearer ${tk}` } : {}) }
            });
            if (rUser.ok) {
              const rows = await rUser.json();
              userRow = rows?.[0] || null;
            }
          } catch (fetchError) {
            console.warn("Supabase user fetch error:", fetchError);
          }
          uLocal = userRow || uLocal;

          // AUTO-CREAR FILA SI NO EXISTE EN public.usuariosApp (Ej: Creado desde Supabase UI)
          if (!uLocal && session?.user) {
            console.log("⚠️ Usuario no existe en public.usuariosApp. Creando automáticamente...");
            const tempName = session.user.user_metadata?.name || session.user.email.split("@")[0];
            const tempAvatar = tempName.split(" ").map(w => w[0]).join("").slice(0, 2).toUpperCase() || "U";
            const newDbUser = {
              id: session.user.id,
              name: tempName,
              email: session.user.email,
              role: session.user.user_metadata?.role || "user",
              avatar: tempAvatar,
              activo: true,
              org_id: session.user.user_metadata?.org_id || OWNER_ORG_ID
            };
            try {
              const tk = session.access_token || await getValidToken(false);
              const rIns = await fetch(`${SUPA_URL}/rest/v1/usuariosApp`, {
                method: "POST",
                headers: { "apikey": SUPA_KEY, ...(tk ? { "Authorization": `Bearer ${tk}` } : {}), "Content-Type": "application/json", "Prefer": "return=representation" },
                body: JSON.stringify(newDbUser)
              });
              if (rIns.ok) {
                const inserted = await rIns.json();
                uLocal = inserted?.[0] || newDbUser;
                console.log("✅ Fila creada en public.usuariosApp exitosamente.");
              }
            } catch (insertError) {
              console.error("❌ Error creando usuario en public.usuariosApp:", insertError);
            }
          }

          if (uLocal && montado) {
            if (uLocal.tema) {
              applyTheme(uLocal.tema);
              localStorage.setItem("crm_theme", uLocal.tema);
            }
            setDb((d) => {
              const mapped = {
                name: uLocal.name || session.user.user_metadata?.name || "Usuario",
                email: session.user.email,
                role: uLocal.role || "user",
                avatar: uLocal.avatar || "U",
                whatsappAccess: uLocal.whatsappAccess || false,
                profilePic: uLocal.profilePic || null,
                tema: uLocal.tema || null,
                waServerUrl: uLocal.waServerUrl || null,
                activo: uLocal.activo !== false,
                id: uLocal.id,
                org_id: uLocal.org_id || null,
              };
              return { ...d, usuario: { ...d.usuario, ...mapped } };
            });
          } else if (!uLocal && montado) {
            // ── NUEVO USUARIO: perfil aún no existe en usuariosApp ──
            // Usar user_metadata del token de sesión como fallback para no quedarse en pantalla azul
            const meta = session.user.user_metadata || {};
            const metaName = meta.name || session.user.email?.split("@")[0] || "Usuario";
            const metaInitials = metaName.split(" ").map(w => w[0]).join("").slice(0, 2).toUpperCase() || "U";
            const metaOrgId = meta.org_id || null;
            const metaRole = meta.role || "ventas";
            console.warn("⚠️ Perfil no encontrado en usuariosApp. Usando user_metadata como fallback:", { metaName, metaOrgId, metaRole });
            setDb((d) => {
              const nuevoUsuario = {
                ...d.usuario,
                name: metaName,
                email: session.user.email,
                role: metaRole,
                avatar: metaInitials,
                id: session.user.id,
                org_id: metaOrgId,
                activo: true,
              };
              // Persistir en localStorage para que no se quede sin sesión
              try { localStorage.setItem("crm_usuario_activo", JSON.stringify(nuevoUsuario)); } catch (e) { }
              return { ...d, usuario: nuevoUsuario };
            });
            // Asignar para que cargarDeSupa use el org_id correcto
            uLocal = { org_id: metaOrgId };
          }
        }

        // 2. Cargar datos desde Supabase
        if (montado) {
          const targetOrg = uLocal?.org_id || session?.user?.user_metadata?.org_id;
          const targetUserId = uLocal?.id || session?.user?.id;
          await cargarDeSupa(targetOrg, targetUserId);
          // Marcar que este usuario ya fue cargado correctamente
          userLoadedRef.current = session?.user?.id || null;
        }
      } catch (err) {
        console.error("❌ Error en iniciarApp:", err);
      } finally {
        if (montado) {
          setIsAppReady(true);
          clearTimeout(timeoutFallback);
        }
      }
    };

    iniciarApp();

    const { data: { subscription } } = sb.auth.onAuthStateChange(async (event, session) => {
      if (!montado) return;

      if (event === "PASSWORD_RECOVERY") {
        console.log("🔑 PASSWORD_RECOVERY event received");
        setIsRecoveryMode(true);
      }

      // Handle token refresh failures gracefully
      if (event === "TOKEN_REFRESH_FAILED" || event === "SIGNED_OUT") {
        if (event === "TOKEN_REFRESH_FAILED") {
          console.warn("🔑 TOKEN_REFRESH_FAILED: limpiando sesión...");
          localStorage.removeItem("crm_usuario_activo");
          sb.auth.signOut();
        }
        userLoadedRef.current = null;
        sessionStorage.removeItem("crm_db_cache");
        setSession(null);
        setDb(() => {
          const limpio = { ...SEMILLA, usuario: null };
          TABLAS_SUPA.forEach(t => { if (!limpio[t]) limpio[t] = []; });
          return limpio;
        });
        setCargando(false);
        setIsAppReady(true);
        return;
      }

      setSession(session);

      if (!session) {
        userLoadedRef.current = null;
        setDb((d) => {
          if (d.usuario && !localStorage.getItem("crm_usuario_activo")) return { ...d, usuario: null };
          return d;
        });
        setCargando(false);
        setIsAppReady(true);
        return;
      }

      // ── MÓVILES: SIGNED_IN llega después del montaje inicial ──
      // Solo actuar si este usuario específico NO fue cargado aún por iniciarApp
      if (event === "SIGNED_IN" && userLoadedRef.current !== session.user.id) {
        // Mostrar pantalla de carga mientras se obtiene el perfil
        // Esto evita el render con session=truthy pero db.usuario=null (pantalla negra)
        setCargando(true);
        try {
          const meta = session.user.user_metadata || {};
          const metaName = meta.name || session.user.email?.split("@")[0] || "Usuario";
          const metaInitials = metaName.split(" ").map(w => w[0]).join("").slice(0, 2).toUpperCase() || "U";

          const { data: userRow } = await sb.from("usuariosApp").select("*").eq("email", session.user.email).maybeSingle();
          if (!montado) return;

          let orgId = null;
          if (userRow) {
            orgId = userRow.org_id;
            if (userRow.tema) {
              applyTheme(userRow.tema);
              localStorage.setItem("crm_theme", userRow.tema);
            }
            const mappedUser = {
              name: userRow.name || metaName,
              email: session.user.email,
              role: userRow.role || "ventas",
              avatar: userRow.avatar || metaInitials,
              whatsappAccess: userRow.whatsappAccess || false,
              profilePic: userRow.profilePic || null,
              tema: userRow.tema || null,
              waServerUrl: userRow.waServerUrl || null,
              activo: userRow.activo !== false,
              id: userRow.id,
              org_id: userRow.org_id || null,
            };
            try {
              sessionStorage.removeItem("crm_db_cache");
              localStorage.setItem("crm_usuario_activo", JSON.stringify(mappedUser));
            } catch (e) { }
            if (montado) setDb(d => {
              const cambioOrg = d.usuario?.org_id && String(d.usuario.org_id) !== String(mappedUser.org_id);
              if (cambioOrg) {
                const limpio = { ...SEMILLA, usuario: mappedUser };
                TABLAS_SUPA.forEach(t => { if (!limpio[t]) limpio[t] = []; });
                return limpio;
              }
              return { ...d, usuario: { ...d.usuario, ...mappedUser } };
            });
          } else {
            // Usuario nuevo: usar metadata del token
            orgId = meta.org_id || null;
            const nuevoUsuario = {
              name: metaName,
              email: session.user.email,
              role: meta.role || "ventas",
              avatar: metaInitials,
              id: session.user.id,
              org_id: orgId,
              activo: true,
            };
            try { localStorage.setItem("crm_usuario_activo", JSON.stringify(nuevoUsuario)); } catch (e) { }
            if (montado) setDb(d => ({ ...d, usuario: { ...d.usuario, ...nuevoUsuario } }));
          }

          if (montado) {
            await cargarDeSupa(orgId || meta.org_id, session.user.id);
            userLoadedRef.current = session.user.id;
          }
        } catch (err) {
          console.error("❌ [SIGNED_IN] Error cargando perfil en móvil:", err);
          if (montado) { setCargando(false); setIsAppReady(true); }
        }
      }
    });

    // ── SUPABASE REALTIME SINC (Escuchar cambios en vivo desde Postgres) ────
    channelRef.current = sb
      .channel('schema-db-changes')
      .on('postgres_changes', { event: '*', schema: 'public' }, (payload) => {
        const { eventType, table: rawTable, new: record, old } = payload;
        const table = rawTable === "plantillasemail" ? "plantillasEmail" : rawTable;
        if (!TABLAS_SUPA.includes(table)) return;

        if ((eventType === 'INSERT' || eventType === 'UPDATE') && record) {
          if (table === "landing_pages") {
            const unpacked = unpackLandingRow(record);
            applyRemoteDbChange({
              action: "upsert",
              table: unpacked.table,
              org_id: unpacked.record?.org_id || record.org_id,
              record: unpacked.record
            });
            return;
          }
          applyRemoteDbChange({
            action: "upsert",
            table,
            org_id: record.org_id,
            user_id: record.user_id,
            record
          });
          return;
        }

        if (eventType === 'DELETE' && old?.id) {
          if (table === "landing_pages") {
            ["landing_pages", "formularios_publicos", "automatizaciones", "finanzas_gastos", "whatsapp_plantillas", "cotizaciones", "scheduled_messages", "booking_links", "client_portals", "cobros_recurrentes", "wa_bot_config", "wa_campanas", "encuestas_nps", "proyectos_entrega", "enlaces_cobro", "web_widgets", "planes_pago", "tickets_soporte", "contratos_legales", "activos_clientes", "team_chat_rooms", "team_chat_messages"].forEach(vt => {
              applyRemoteDbChange({ action: "delete", table: vt, id: old.id });
            });
            return;
          }
          applyRemoteDbChange({ action: "delete", table, id: old.id });
        }
      })
      .on('broadcast', { event: 'force_logout' }, (data) => {
        const payload = data?.payload || data;
        if (!payload) return;
        if (payload._senderId && payload._senderId === clientSessionIdRef.current) return;
        let me = null;
        try { me = JSON.parse(localStorage.getItem("crm_usuario_activo") || "null"); } catch (_) {}
        const sameEmail = payload.email && me?.email && String(payload.email).toLowerCase() === String(me.email).toLowerCase();
        const sameId = payload.user_id && me?.id && String(payload.user_id) === String(me.id);
        if (sameEmail || sameId) {
          console.warn("🔒 Cerrando sesión por comando global remoto (broadcast)...");
          clearLocalAuthStorage();
          sb.auth.signOut({ scope: "local" }).catch(() => {});
          window.location.href = window.location.origin + window.location.pathname;
        }
      })
      .subscribe();

    return () => {
      montado = false;
      subscription.unsubscribe();
      if (channelRef.current) sb.removeChannel(channelRef.current);
    };
  }, [cargarDeSupa, setDb, applyRemoteDbChange]);

  // ── SINCRONIZACIÓN INSTANTÁNEA MULTIUSUARIO POR ORGANIZACIÓN (Socket.IO + Supabase Broadcast + Respaldo silencioso) ──
  useEffect(() => {
    const activeOrg = db.usuario?.org_id;
    const activeUserId = db.usuario?.id;
    if (!activeOrg) return;

    // 1. Canal Supabase Broadcast dedicado exclusivamente a esta organización
    const ch = sb
      .channel(`crm-org-sync-${activeOrg}`, { config: { broadcast: { self: false } } })
      .on("broadcast", { event: "crm_db_change" }, (msg) => {
        const p = msg?.payload || msg;
        if (p) applyRemoteDbChange(p);
      })
      .on("broadcast", { event: "team_typing" }, (msg) => {
        const p = msg?.payload || msg;
        if (!p || (p._senderId && p._senderId === clientSessionIdRef.current)) return;
        window.dispatchEvent(new CustomEvent("crm-team-typing", { detail: p }));
      })
      .on("broadcast", { event: "force_logout" }, (msg) => {
        const payload = msg?.payload || msg;
        if (!payload) return;
        if (payload._senderId && payload._senderId === clientSessionIdRef.current) return;
        let me = null;
        try { me = JSON.parse(localStorage.getItem("crm_usuario_activo") || "null"); } catch (_) {}
        const sameEmail = payload.email && me?.email && String(payload.email).toLowerCase() === String(me.email).toLowerCase();
        const sameId = payload.user_id && me?.id && String(payload.user_id) === String(me.id);
        if (sameEmail || sameId) {
          console.warn("🔒 Cerrando sesión por comando global remoto (org broadcast)...");
          clearLocalAuthStorage();
          sb.auth.signOut({ scope: "local" }).catch(() => {});
          window.location.href = window.location.origin + window.location.pathname;
        }
      })
      .subscribe();
    orgChannelRef.current = ch;

    // 2. Listener de eventos instantáneos recibidos por Socket.IO desde App.jsx
    const onRemoteSync = (e) => {
      if (e?.detail) applyRemoteDbChange(e.detail);
    };
    window.addEventListener("crm-remote-sync", onRemoteSync);

    // 3. Respaldo silencioso sin parpadeo al volver a la pestaña/app, al reconectar socket o cada 25s
    //    + verificación rápida de revocación de sesión global
    const triggerSilentSync = async (force = false) => {
      if (typeof document !== "undefined" && document.hidden) return;
      const now = Date.now();
      if (!force && now - lastSilentSyncRef.current < 12000) return;
      lastSilentSyncRef.current = now;
      const tk = await getValidToken(false);
      if (tk === "__REVOKED__") {
        clearLocalAuthStorage();
        sb.auth.signOut({ scope: "local" }).catch(() => {});
        window.location.href = window.location.origin + window.location.pathname;
        return;
      }
      if (tk) {
        const st = await verifySessionWithServer(tk);
        if (st === "revoked") {
          clearLocalAuthStorage();
          sb.auth.signOut({ scope: "local" }).catch(() => {});
          window.location.href = window.location.origin + window.location.pathname;
          return;
        }
      }
      cargarDeSupa(activeOrg, activeUserId, { silent: true });
    };

    const onVisibility = () => {
      if (typeof document !== "undefined" && !document.hidden) triggerSilentSync(false);
    };
    const onFocus = () => triggerSilentSync(false);
    const onReconnect = () => triggerSilentSync(true);

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    window.addEventListener("crm-socket-reconnected", onReconnect);
    const pollTimer = setInterval(() => triggerSilentSync(false), 25000);

    return () => {
      window.removeEventListener("crm-remote-sync", onRemoteSync);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("crm-socket-reconnected", onReconnect);
      clearInterval(pollTimer);
      if (orgChannelRef.current === ch) orgChannelRef.current = null;
      sb.removeChannel(ch);
    };
  }, [db.usuario?.org_id, db.usuario?.id, applyRemoteDbChange, cargarDeSupa]);

  // ── CRUD helper: guardar en Supabase y actualizar estado local ────────────
  const guardarEnSupa = async (tabla, registro) => {
    try {
      console.log(`[SUPA] Intentando guardar en ${tabla}:`, registro);

      const orgIdDefecto = OWNER_ORG_ID;
      const esUUID = isUUID;
      const uOrg = db.usuario?.org_id;
      const activeOrgId = esUUID(uOrg) ? uOrg : orgIdDefecto;

      // Soportar tanto objeto individual como arreglo (ej. importación masiva)
      const isBatch = Array.isArray(registro);
      const stampOne = (item) => {
        if (tabla === "organizacion") return { ...item };
        return stampRowForOrg(tabla, item, item?.org_id && esUUID(item.org_id) ? item.org_id : activeOrgId);
      };
      const payload = isBatch ? registro.map(stampOne) : stampOne(registro);
      if (!isBatch && tabla === "tareas" && !payload.creado) {
        payload.creado = new Date().toISOString();
      }

      // Empaquetar formularios_publicos y landing_pages al esquema real de landing_pages (id, nombre, slug, activa, contenido, config)
      let targetTable = tabla;
      let dbPayload = payload;
      let stateRecord = isBatch ? payload : { ...payload };

      if (tabla === "plantillasEmail") {
        targetTable = "plantillasemail";
      } else if (tabla === "organizacion") {
        const prevCfg = (payload.config && typeof payload.config === "object") ? payload.config : {};
        const mergedCfg = {
          ...prevCfg,
          ...(payload.plan ? { plan: payload.plan } : {}),
          ...(payload.slug ? { slug: payload.slug } : {}),
          ...(payload.wa_server_url ? { wa_server_url: payload.wa_server_url } : {})
        };
        dbPayload = {
          id: payload.id,
          nombre: payload.nombre || "Organización",
          config: mergedCfg,
          ...(payload.wa_server_url ? { wa_server_url: payload.wa_server_url } : {})
        };
        stateRecord = hydrateOrg({
          ...dbPayload,
          plan: mergedCfg.plan || payload.plan || "estandar",
          slug: mergedCfg.slug || payload.slug || ""
        });
      } else if (tabla === "formularios_publicos") {
        targetTable = "landing_pages";
        dbPayload = {
          id: payload.id,
          org_id: payload.org_id || activeOrgId,
          slug: `form-${payload.id}`,
          nombre: payload.nombre || "Formulario",
          activa: true,
          contenido: { campos: payload.campos || [] },
          config: { __type: "form", __org_id: payload.org_id || activeOrgId, ...payload }
        };
      } else if (tabla === "automatizaciones") {
        targetTable = "landing_pages";
        dbPayload = {
          id: payload.id,
          org_id: payload.org_id || activeOrgId,
          slug: `auto-${payload.id}`,
          nombre: payload.nombre || "Regla",
          activa: payload.activo !== false,
          contenido: { tipo: payload.tipo || "" },
          config: { __type: "automation", __org_id: payload.org_id || activeOrgId, ...payload }
        };
      } else if (tabla === "finanzas_gastos") {
        targetTable = "landing_pages";
        dbPayload = {
          id: payload.id,
          org_id: payload.org_id || activeOrgId,
          slug: `gasto-${payload.id}`,
          nombre: payload.descripcion || payload.categoria || "Gasto",
          activa: true,
          contenido: { monto: payload.monto || 0 },
          config: { __type: "gasto", __org_id: payload.org_id || activeOrgId, ...payload }
        };
      } else if (tabla === "whatsapp_plantillas") {
        targetTable = "landing_pages";
        const packTpl = (p) => ({
          id: p.id,
          org_id: p.org_id || activeOrgId,
          slug: `watpl-${p.id}`,
          nombre: p.titulo || p.nombre || "Plantilla WhatsApp",
          activa: p.activo !== false,
          contenido: { mensaje: p.mensaje || "" },
          config: { __type: "wa_template", __org_id: p.org_id || activeOrgId, ...p }
        });
        dbPayload = isBatch ? payload.map(packTpl) : packTpl(payload);
      } else if (tabla === "cotizaciones") {
        targetTable = "landing_pages";
        const packQuote = (p) => ({
          id: p.id,
          org_id: p.org_id || activeOrgId,
          slug: `prop-${p.token || p.id}`,
          nombre: p.numero || "Cotización",
          activa: true,
          contenido: { items: p.items || [], total: p.total || 0 },
          config: { __type: "quote", __org_id: p.org_id || activeOrgId, ...p }
        });
        dbPayload = isBatch ? payload.map(packQuote) : packQuote(payload);
      } else if (tabla === "scheduled_messages") {
        targetTable = "landing_pages";
        const packSched = (p) => ({
          id: p.id,
          org_id: p.org_id || activeOrgId,
          slug: `sched-${p.id}`,
          nombre: p.canal === "email" ? (p.asunto || "Email programado") : (p.destino_nombre || "WhatsApp programado"),
          activa: p.estado === "pendiente",
          contenido: { mensaje: p.mensaje || "", programado_para: p.programado_para || "" },
          config: { __type: "sched_msg", __org_id: p.org_id || activeOrgId, ...p }
        });
        dbPayload = isBatch ? payload.map(packSched) : packSched(payload);
      } else if (tabla === "booking_links") {
        targetTable = "landing_pages";
        const packBooking = (p) => ({
          id: p.id,
          org_id: p.org_id || activeOrgId,
          slug: `bk-${p.slug || p.id}`,
          nombre: p.titulo || "Agenda de Citas",
          activa: p.activo !== false,
          contenido: { duracion_min: p.duracion_min || 30, ubicacion: p.ubicacion || "" },
          config: { __type: "booking_link", __org_id: p.org_id || activeOrgId, ...p }
        });
        dbPayload = isBatch ? payload.map(packBooking) : packBooking(payload);
      } else if (tabla === "client_portals") {
        targetTable = "landing_pages";
        const packPortal = (p) => ({
          id: p.id,
          org_id: p.org_id || activeOrgId,
          slug: `portal-${p.token || p.id}`,
          nombre: p.cliente_nombre || "Portal del Cliente",
          activa: p.activo !== false,
          contenido: { proyecto_titulo: p.proyecto_titulo || "" },
          config: { __type: "client_portal", __org_id: p.org_id || activeOrgId, ...p }
        });
        dbPayload = isBatch ? payload.map(packPortal) : packPortal(payload);
      } else if (tabla === "cobros_recurrentes") {
        targetTable = "landing_pages";
        const packBilling = (p) => ({
          id: p.id,
          org_id: p.org_id || activeOrgId,
          slug: `rec-${p.id}`,
          nombre: p.concepto || p.cliente_nombre || "Cobro Recurrente",
          activa: p.estado !== "cancelado",
          contenido: { monto: p.monto || 0, proximo_cobro: p.proximo_cobro || "" },
          config: { __type: "recurring_billing", __org_id: p.org_id || activeOrgId, ...p }
        });
        dbPayload = isBatch ? payload.map(packBilling) : packBilling(payload);
      } else if (tabla === "wa_bot_config") {
        targetTable = "landing_pages";
        const packBot = (p) => ({
          id: p.id,
          org_id: p.org_id || activeOrgId,
          slug: `wabot-${p.id}`,
          nombre: p.nombre || "Bot WhatsApp",
          activa: Boolean(p.activo),
          contenido: { horario: p.horario || {} },
          config: { __type: "wa_bot_cfg", __org_id: p.org_id || activeOrgId, ...p }
        });
        dbPayload = isBatch ? payload.map(packBot) : packBot(payload);
      } else if (tabla === "wa_campanas") {
        targetTable = "landing_pages";
        const packCamp = (p) => ({
          id: p.id,
          org_id: p.org_id || activeOrgId,
          slug: `wacamp-${p.id}`,
          nombre: p.nombre || "Campaña WhatsApp",
          activa: true,
          contenido: { enviados: p.enviados || 0, fallidos: p.fallidos || 0 },
          config: { __type: "wa_campaign", __org_id: p.org_id || activeOrgId, ...p }
        });
        dbPayload = isBatch ? payload.map(packCamp) : packCamp(payload);
      } else if (tabla === "encuestas_nps") {
        targetTable = "landing_pages";
        const packNps = (p) => ({
          id: p.id,
          org_id: p.org_id || activeOrgId,
          slug: `nps-${p.token || p.id}`,
          nombre: p.cliente_nombre || "Encuesta de Satisfacción",
          activa: true,
          contenido: { rating: p.rating || 0, respondida: Boolean(p.respondida) },
          config: { __type: "nps_survey", __org_id: p.org_id || activeOrgId, ...p }
        });
        dbPayload = isBatch ? payload.map(packNps) : packNps(payload);
      } else if (tabla === "proyectos_entrega") {
        targetTable = "landing_pages";
        const packProj = (p) => ({
          id: p.id,
          org_id: p.org_id || activeOrgId,
          slug: `proj-${p.id}`,
          nombre: p.titulo || p.cliente_nombre || "Proyecto de Entrega",
          activa: p.estado !== "cancelado",
          contenido: { estado: p.estado || "en_curso", total_tareas: Array.isArray(p.tareas) ? p.tareas.length : 0 },
          config: { __type: "delivery_project", __org_id: p.org_id || activeOrgId, ...p }
        });
        dbPayload = isBatch ? payload.map(packProj) : packProj(payload);
      } else if (tabla === "enlaces_cobro") {
        targetTable = "landing_pages";
        const packPay = (p) => ({
          id: p.id,
          org_id: p.org_id || activeOrgId,
          slug: `cobro-${p.token || p.id}`,
          nombre: p.concepto || p.cliente_nombre || "Enlace de Cobro",
          activa: p.estado !== "cancelado",
          contenido: { monto: Number(p.monto) || 0, estado: p.estado || "pendiente" },
          config: { __type: "payment_link", __org_id: p.org_id || activeOrgId, ...p }
        });
        dbPayload = isBatch ? payload.map(packPay) : packPay(payload);
      } else if (tabla === "web_widgets") {
        targetTable = "landing_pages";
        const packWidget = (p) => ({
          id: p.id,
          org_id: p.org_id || activeOrgId,
          slug: `widget-${p.token || p.id}`,
          nombre: p.nombre || "Widget Web",
          activa: p.activo !== false,
          contenido: { capturas: Number(p.capturas) || 0 },
          config: { __type: "web_widget", __org_id: p.org_id || activeOrgId, ...p }
        });
        dbPayload = isBatch ? payload.map(packWidget) : packWidget(payload);
      } else if (tabla === "planes_pago") {
        targetTable = "landing_pages";
        const packPlan = (p) => ({
          id: p.id,
          org_id: p.org_id || activeOrgId,
          slug: `plan-${p.id}`,
          nombre: p.concepto || p.cliente_nombre || "Plan de Pagos",
          activa: true,
          contenido: { monto_total: Number(p.monto_total) || 0, cuotas: Array.isArray(p.cuotas) ? p.cuotas.length : 0 },
          config: { __type: "payment_plan", __org_id: p.org_id || activeOrgId, ...p }
        });
        dbPayload = isBatch ? payload.map(packPlan) : packPlan(payload);
      } else if (tabla === "tickets_soporte") {
        targetTable = "landing_pages";
        const packTicket = (p) => ({
          id: p.id,
          org_id: p.org_id || activeOrgId,
          slug: `tkt-${p.id}`,
          nombre: p.asunto || p.numero || "Ticket Soporte",
          activa: p.estado !== "cerrado",
          contenido: { estado: p.estado || "abierto", prioridad: p.prioridad || "media" },
          config: { __type: "support_ticket", __org_id: p.org_id || activeOrgId, ...p }
        });
        dbPayload = isBatch ? payload.map(packTicket) : packTicket(payload);
      } else if (tabla === "contratos_legales") {
        targetTable = "landing_pages";
        const packContract = (p) => ({
          id: p.id,
          org_id: p.org_id || activeOrgId,
          slug: `contrato-${p.token || p.id}`,
          nombre: p.titulo || p.numero || "Contrato Corporativo",
          activa: true,
          contenido: { estado: p.estado || "borrador", numero: p.numero || "" },
          config: { __type: "legal_contract", __org_id: p.org_id || activeOrgId, ...p }
        });
        dbPayload = isBatch ? payload.map(packContract) : packContract(payload);
      } else if (tabla === "activos_clientes") {
        targetTable = "landing_pages";
        const packAsset = (p) => ({
          id: p.id,
          org_id: p.org_id || activeOrgId,
          slug: `asset-${p.id}`,
          nombre: p.nombre || p.cliente_nombre || "Activo Cliente",
          activa: true,
          contenido: { tipo: p.tipo || "dominio", fecha_vencimiento: p.fecha_vencimiento || "" },
          config: { __type: "client_asset", __org_id: p.org_id || activeOrgId, ...p }
        });
        dbPayload = isBatch ? payload.map(packAsset) : packAsset(payload);
      } else if (tabla === "team_chat_rooms") {
        targetTable = "team_chat_rooms";
        const cleanRoom = (p) => ({
          id: p.id,
          org_id: p.org_id || activeOrgId,
          tipo: p.tipo || "group",
          es_general: Boolean(p.es_general),
          nombre: p.nombre || "Grupo",
          descripcion: p.descripcion || "",
          icono: p.icono || "💬",
          color: p.color || "#111111",
          miembros: Array.isArray(p.miembros) ? p.miembros : [],
          admins: Array.isArray(p.admins) ? p.admins : [],
          peer_meta: (p.peer_meta && typeof p.peer_meta === "object") ? p.peer_meta : {},
          creado_por: p.creado_por || null,
          creado_por_nombre: p.creado_por_nombre || null,
          ultimo_mensaje: p.ultimo_mensaje || "",
          ultimo_mensaje_por: p.ultimo_mensaje_por || "",
          ultima_actividad: p.ultima_actividad || new Date().toISOString(),
          creado: p.creado || new Date().toISOString()
        });
        dbPayload = isBatch ? payload.map(cleanRoom) : cleanRoom(payload);
      } else if (tabla === "team_chat_messages") {
        targetTable = "team_chat_messages";
        const cleanMsg = (p) => ({
          id: p.id,
          org_id: p.org_id || activeOrgId,
          room_id: p.room_id || "",
          sender_id: String(p.sender_id || ""),
          sender_name: p.sender_name || "Usuario",
          sender_avatar: p.sender_avatar || "?",
          sender_pic: p.sender_pic || null,
          sender_role: p.sender_role || "ventas",
          texto: p.texto || "",
          reply_to: p.reply_to || null,
          adjunto: p.adjunto || null,
          deal_ref: p.deal_ref || null,
          reacciones: (p.reacciones && typeof p.reacciones === "object") ? p.reacciones : {},
          editado: Boolean(p.editado),
          eliminado: Boolean(p.eliminado),
          creado: p.creado || new Date().toISOString()
        });
        dbPayload = isBatch ? payload.map(cleanMsg) : cleanMsg(payload);
      } else if (tabla === "landing_pages") {
        dbPayload = {
          id: payload.id,
          org_id: payload.org_id || activeOrgId,
          slug: payload.slug || `lp-${payload.id}`,
          nombre: payload.titulo || payload.nombre || "Landing Page",
          activa: payload.activo !== undefined ? !!payload.activo : (payload.activa !== undefined ? !!payload.activa : true),
          contenido: { blocks: payload.blocks || [] },
          config: { __type: "landing", __org_id: payload.org_id || activeOrgId, ...payload }
        };
      }

      let token = await getValidToken(false);

      // Para Chat de Equipo, difundir en vivo inmediatamente (<100ms) mientras se guarda en Supabase en paralelo
      if (tabla === "team_chat_messages" || tabla === "team_chat_rooms") {
        broadcastDbChange({
          action: "upsert",
          table: tabla,
          org_id: activeOrgId,
          user_id: db.usuario?.id || null,
          records: Array.isArray(stateRecord) ? stateRecord : [stateRecord]
        });
      }

      const doUpsert = async (bodyObj, authToken) => fetch(`${SUPA_URL}/rest/v1/${targetTable}`, {
        method: "POST",
        headers: {
          "apikey": SUPA_KEY,
          ...(authToken ? { "Authorization": `Bearer ${authToken}` } : {}),
          "Content-Type": "application/json",
          "Prefer": "return=representation, resolution=merge-duplicates"
        },
        body: JSON.stringify(bodyObj)
      });

      let res = await doUpsert(dbPayload, token);

      // Respaldo automático a landing_pages si las tablas dedicadas de team_chat aún no se ejecutan en SQL
      if (!res.ok && res.status === 404 && (tabla === "team_chat_rooms" || tabla === "team_chat_messages")) {
        const packFallback = (p) => (tabla === "team_chat_rooms" ? {
          id: p.id,
          org_id: p.org_id || activeOrgId,
          slug: `troom-${p.id}`,
          nombre: p.nombre || "Grupo",
          activa: true,
          contenido: { tipo: p.tipo || "group", ultimo_mensaje: p.ultimo_mensaje || "" },
          config: { __type: "team_room", __org_id: p.org_id || activeOrgId, ...p }
        } : {
          id: p.id,
          org_id: p.org_id || activeOrgId,
          slug: `tmsg-${p.id}`,
          nombre: p.sender_name || "Mensaje",
          activa: !p.eliminado,
          contenido: { texto: p.texto || "", room_id: p.room_id || "" },
          config: { __type: "team_msg", __org_id: p.org_id || activeOrgId, ...p }
        });
        targetTable = "landing_pages";
        dbPayload = isBatch ? payload.map(packFallback) : packFallback(payload);
        res = await doUpsert(dbPayload, token);
      }

      if (!res.ok) {
        let errData = await res.json().catch(() => ({}));
        let errorMsg = errData.message || errData.error || errData.details || "Error en base de datos";

        // Reintento automático si el JWT expiró
        if (res.status === 401 || /jwt expired/i.test(String(errorMsg))) {
          token = await getValidToken(true);
          if (token) {
            res = await doUpsert(dbPayload, token);
            if (!res.ok) {
              errData = await res.json().catch(() => ({}));
              errorMsg = errData.message || errData.error || errData.details || "Error en base de datos";
            }
          }
        }

        // Reintento automático (hasta 5 columnas) si alguna columna no existe en el schema cache de Supabase
        for (let intento = 0; intento < 5 && !res.ok; intento++) {
          const colMatch = String(errorMsg).match(/Could not find the '([^']+)' column/i);
          if (colMatch && colMatch[1]) {
            const badCol = colMatch[1];
            let stripped = false;
            if (Array.isArray(dbPayload)) {
              dbPayload = dbPayload.map(item => {
                if (item && badCol in item) {
                  stripped = true;
                  const copy = { ...item };
                  delete copy[badCol];
                  return copy;
                }
                return item;
              });
            } else if (dbPayload && badCol in dbPayload) {
              stripped = true;
              delete dbPayload[badCol];
            }
            if (stripped) {
              res = await doUpsert(dbPayload, token);
              if (!res.ok) {
                errData = await res.json().catch(() => ({}));
                errorMsg = errData.message || errData.error || errData.details || "Error en base de datos";
              }
              continue;
            }
          }
          break;
        }

        if (!res.ok) {
          console.error(`🔴 Error en ${tabla}:`, errorMsg);
          toast.error(`No se pudo guardar en ${tabla}: ${errorMsg}`);
          return { data: null, error: new Error(errorMsg) };
        }
      }

      const data = await res.json();

      console.log(`🟢 Éxito en ${tabla}`);
      const confirmado = isBatch ? (Array.isArray(data) ? data : payload) : data?.[0];

      if (!isBatch && confirmado && tabla === 'deals') {
        // 🚀 DISPARAR WORKFLOW (Fallback Socket.IO via App.jsx)
        window.dispatchEvent(new CustomEvent('supa-deal-updated', {
          detail: { dealId: confirmado.id, etapaId: confirmado.etapa_id }
        }));
      }

      const registroParaEstado = isBatch
        ? ((tabla === "whatsapp_plantillas" || tabla === "cotizaciones" || tabla === "scheduled_messages" || tabla === "booking_links" || tabla === "client_portals" || tabla === "cobros_recurrentes" || tabla === "wa_bot_config" || tabla === "wa_campanas" || tabla === "encuestas_nps" || tabla === "proyectos_entrega" || tabla === "enlaces_cobro" || tabla === "web_widgets" || tabla === "planes_pago" || tabla === "tickets_soporte" || tabla === "contratos_legales" || tabla === "activos_clientes" || tabla === "team_chat_rooms" || tabla === "team_chat_messages") ? stateRecord : (Array.isArray(confirmado) ? confirmado : payload))
        : tabla === "organizacion"
          ? hydrateOrg(confirmado || stateRecord)
          : (tabla === "formularios_publicos" || tabla === "landing_pages" || tabla === "automatizaciones" || tabla === "finanzas_gastos" || tabla === "whatsapp_plantillas" || tabla === "cotizaciones" || tabla === "scheduled_messages" || tabla === "booking_links" || tabla === "client_portals" || tabla === "cobros_recurrentes" || tabla === "wa_bot_config" || tabla === "wa_campanas" || tabla === "encuestas_nps" || tabla === "proyectos_entrega" || tabla === "enlaces_cobro" || tabla === "web_widgets" || tabla === "planes_pago" || tabla === "tickets_soporte" || tabla === "contratos_legales" || tabla === "activos_clientes" || tabla === "team_chat_rooms" || tabla === "team_chat_messages")
            ? stateRecord
            : (confirmado || payload);

      setDb((d) => {
        const lista = Array.isArray(d[tabla]) ? d[tabla] : [];
        let nueva;
        if (Array.isArray(registroParaEstado)) {
          const map = new Map(lista.map(r => [r.id, r]));
          registroParaEstado.forEach(item => { if (item?.id) map.set(item.id, { ...(map.get(item.id) || {}), ...item }); });
          nueva = Array.from(map.values());
        } else {
          const idx = lista.findIndex((r) => r.id === registroParaEstado.id);
          nueva = idx >= 0
            ? lista.map((r) => (r.id === registroParaEstado.id ? { ...r, ...registroParaEstado } : r))
            : [registroParaEstado, ...lista];
        }
        try {
          const cache = JSON.parse(sessionStorage.getItem("crm_db_cache") || "{}");
          cache._org_id = activeOrgId;
          cache._user_id = d.usuario?.id || null;
          cache[tabla] = nueva;
          sessionStorage.setItem("crm_db_cache", JSON.stringify(cache));
        } catch (e) { }
        return { ...d, [tabla]: nueva };
      });
      // Difundir instantáneamente a los demás usuarios conectados de la misma organización
      broadcastDbChange({
        action: "upsert",
        table: tabla,
        org_id: activeOrgId,
        user_id: db.usuario?.id || null,
        records: Array.isArray(registroParaEstado) ? registroParaEstado : [registroParaEstado]
      });
      return { data: confirmado, error: null };
    } catch (e) {
      console.error(`❌ Fallo crítico guardarEnSupa (${tabla}):`, e);
      toast.error("Error de conexión con el servidor. Por favor, revisa tu internet.");
      return { data: null, error: e };
    }
  };

  const eliminarDeSupa = async (tabla, id) => {
    try {
      let token = await getValidToken(false);
      let targetTable = tabla === "plantillasEmail"
        ? "plantillasemail"
        : (tabla === "formularios_publicos" || tabla === "automatizaciones" || tabla === "finanzas_gastos" || tabla === "whatsapp_plantillas" || tabla === "cotizaciones" || tabla === "scheduled_messages" || tabla === "booking_links" || tabla === "client_portals" || tabla === "cobros_recurrentes" || tabla === "wa_bot_config" || tabla === "wa_campanas" || tabla === "encuestas_nps" || tabla === "proyectos_entrega" || tabla === "enlaces_cobro" || tabla === "web_widgets" || tabla === "planes_pago" || tabla === "tickets_soporte" || tabla === "contratos_legales" || tabla === "activos_clientes")
          ? "landing_pages"
          : tabla;
      const encodedId = encodeURIComponent(String(id));

      const doDelete = (authToken, tbl = targetTable) => fetch(`${SUPA_URL}/rest/v1/${tbl}?id=eq.${encodedId}`, {
        method: "DELETE",
        headers: {
          "apikey": SUPA_KEY,
          ...(authToken ? { "Authorization": `Bearer ${authToken}` } : {}),
          "Prefer": "return=representation"
        }
      });

      let res = await doDelete(token);
      if (res.status === 404 && (tabla === "team_chat_rooms" || tabla === "team_chat_messages")) {
        targetTable = "landing_pages";
        res = await doDelete(token, "landing_pages");
      }
      if (res.status === 401) {
        const refreshedToken = await getValidToken(true);
        if (refreshedToken) {
          token = refreshedToken;
          res = await doDelete(refreshedToken);
        }
      }

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        const errorMsg = errData.message || errData.error || errData.details || "Error al eliminar";
        console.warn(`Error eliminando de ${tabla}:`, errorMsg);
        toast.error(`No se pudo eliminar en ${tabla}: ${errorMsg}`);
        return { error: new Error(errorMsg) };
      }

      // Verificar si RLS bloqueó silenciosamente el DELETE (HTTP 200 con [] mientras la fila sigue existiendo)
      let deletedRows = null;
      try { deletedRows = await res.json(); } catch (_) {}
      if (Array.isArray(deletedRows) && deletedRows.length === 0) {
        try {
          const checkRes = await fetch(`${SUPA_URL}/rest/v1/${targetTable}?id=eq.${encodedId}&select=id`, {
            headers: {
              "apikey": SUPA_KEY,
              ...(token ? { "Authorization": `Bearer ${token}` } : {})
            }
          });
          if (checkRes.ok) {
            const stillThere = await checkRes.json().catch(() => []);
            if (Array.isArray(stillThere) && stillThere.length > 0) {
              const errMsg = `Supabase bloqueó la eliminación en ${tabla} (política RLS).`;
              console.error(`🔴 ${errMsg}`);
              toast.error(errMsg);
              return { error: new Error(errMsg) };
            }
          }
        } catch (_) {}
      }

      setDb((d) => {
        const lista = Array.isArray(d[tabla]) ? d[tabla] : [];
        const nuevaLista = lista.filter((r) => r.id !== id);
        // Actualizar el sessionStorage para que F5 no muestre el elemento borrado
        try {
          const cache = JSON.parse(sessionStorage.getItem("crm_db_cache") || "{}");
          cache[tabla] = (cache[tabla] || []).filter(r => r.id !== id);
          sessionStorage.setItem("crm_db_cache", JSON.stringify(cache));
        } catch (e) { }
        return { ...d, [tabla]: nuevaLista };
      });
      // Difundir eliminación instantáneamente a los demás usuarios conectados de la misma organización
      const activeOrgId = isUUID(db.usuario?.org_id) ? db.usuario.org_id : OWNER_ORG_ID;
      broadcastDbChange({
        action: "delete",
        table: tabla,
        org_id: activeOrgId,
        user_id: db.usuario?.id || null,
        id
      });
      return { error: null };
    } catch (e) {
      console.warn("Supabase no disponible:", e.message);
      toast.error("Error de conexión al eliminar el registro.");
      return { error: e };
    }
  };

  const sendBroadcast = async (event, payload) => {
    const stamped = { ...(payload || {}), _senderId: clientSessionIdRef.current };
    const tasks = [];
    if (channelRef.current) {
      tasks.push(channelRef.current.send({ type: 'broadcast', event, payload: stamped }).catch(() => {}));
    }
    if (orgChannelRef.current) {
      tasks.push(orgChannelRef.current.send({ type: 'broadcast', event, payload: stamped }).catch(() => {}));
    }
    if (tasks.length > 0) {
      await Promise.race([
        Promise.allSettled(tasks),
        new Promise(r => setTimeout(r, 1200))
      ]);
    }
  };

  return { db, setDb, session, estadoSupa, cargando, cargandoFondo, isAppReady, guardarEnSupa, eliminarDeSupa, sendBroadcast, recargar: cargarDeSupa, isRecoveryMode, setIsRecoveryMode };
}

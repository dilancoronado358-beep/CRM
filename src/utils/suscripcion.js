import { PLAN_META } from "./planes.js";

export const OWNER_ORG_ID = "00000000-0000-0000-0000-000000000001";
export const DEFAULT_RENEWAL_WHATSAPP = "593990430890";

export const PLANTILLAS_MENSAJE = {
  prueba: {
    id: "prueba",
    label: "Días de prueba",
    texto: "Tienes {dias} día(s) restantes de prueba gratuita en Ensing CRM (vence el {fecha}). Al finalizar, tu acceso se bloqueará automáticamente."
  },
  manana: {
    id: "manana",
    label: "Mañana vence",
    texto: "No olvides que mañana se termina tu suscripción ({plan}). Renueva ahora para evitar la suspensión de tu cuenta."
  },
  recordatorio: {
    id: "recordatorio",
    label: "Recordatorio renovación",
    texto: "Tu suscripción {plan} vence en {dias} día(s) ({fecha}). Renueva a tiempo para mantener tu operación activa sin interrupciones."
  },
  personalizado: {
    id: "personalizado",
    label: "Mensaje libre",
    texto: ""
  }
};

export const DEFAULT_SUSCRIPCION = {
  activo: true,
  modo: "ilimitada", // "prueba" | "suscripcion" | "ilimitada"
  fecha_vencimiento: "", // YYYY-MM-DD
  bloquear_al_vencer: true,
  mostrar_banner: false,
  banner_version: 1,
  dias_aviso: 5,
  plantilla: "prueba",
  mensaje_banner: "",
  mensaje_bloqueo: "Tu período de prueba o suscripción ha finalizado. Renueva tu plan para reactivar el acceso inmediato a tu CRM; todos tus datos permanecen seguros.",
  permitir_renovacion: true,
  url_renovacion: "",
  solicitud_renovacion: null
};

export function toLocalISODate(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDaysISO(days, baseDateStr = "") {
  let base;
  if (baseDateStr && /^\d{4}-\d{2}-\d{2}$/.test(baseDateStr)) {
    const [y, m, d] = baseDateStr.split("-").map(Number);
    base = new Date(y, m - 1, d);
  } else {
    const now = new Date();
    base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }
  base.setDate(base.getDate() + Number(days || 0));
  return toLocalISODate(base);
}

export function diffDaysFromToday(dateStr, nowDate = new Date()) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split("-").map(Number);
  const target = new Date(y, m - 1, d);
  const today = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
  const msPerDay = 24 * 60 * 60 * 1000;
  return Math.round((target.getTime() - today.getTime()) / msPerDay);
}

export function formatFechaES(dateStr) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return "Sin fecha";
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString("es-EC", { day: "2-digit", month: "short", year: "numeric" });
}

export function getOrgSubscription(org) {
  const raw = org?.config?.suscripcion;
  if (!raw || typeof raw !== "object") return { ...DEFAULT_SUSCRIPCION };
  return {
    ...DEFAULT_SUSCRIPCION,
    ...raw,
    activo: raw.activo !== false,
    bloquear_al_vencer: raw.bloquear_al_vencer !== false,
    mostrar_banner: Boolean(raw.mostrar_banner),
    permitir_renovacion: raw.permitir_renovacion !== false,
    dias_aviso: raw.dias_aviso !== undefined && raw.dias_aviso !== "" ? Number(raw.dias_aviso) : 5
  };
}

export function interpolateSubscriptionText(template, ctx) {
  if (!template) return "";
  const diasNum = typeof ctx.diasRestantes === "number" ? Math.max(0, ctx.diasRestantes) : 0;
  return String(template)
    .replace(/\{dias\}/gi, String(diasNum))
    .replace(/\{fecha\}/gi, ctx.fechaTexto || "")
    .replace(/\{plan\}/gi, ctx.planNombre || "Estándar")
    .replace(/\{empresa\}/gi, ctx.orgNombre || "tu organización");
}

export function evaluateOrgAccess(org, nowDate = new Date()) {
  const isOwnerOrg = org?.id === OWNER_ORG_ID;
  const sub = getOrgSubscription(org);
  const planId = org?.plan || org?.config?.plan || "estandar";
  const planNombre = (PLAN_META[planId]?.nombre || planId || "Estándar");
  const orgNombre = org?.nombre || "tu organización";
  const fechaTexto = formatFechaES(sub.fecha_vencimiento);
  const diasRestantes = sub.modo === "ilimitada" ? null : diffDaysFromToday(sub.fecha_vencimiento, nowDate);
  const estaVencida = sub.modo !== "ilimitada" && diasRestantes !== null && diasRestantes < 0;

  let motivoBloqueo = null;
  if (!isOwnerOrg) {
    if (sub.activo === false) {
      motivoBloqueo = "desactivada";
    } else if (sub.bloquear_al_vencer && estaVencida) {
      motivoBloqueo = sub.modo === "prueba" ? "prueba_vencida" : "suscripcion_vencida";
    }
  }
  const bloqueada = Boolean(motivoBloqueo);

  const dentroVentanaAviso =
    sub.modo !== "ilimitada" &&
    diasRestantes !== null &&
    diasRestantes >= 0 &&
    diasRestantes <= Number(sub.dias_aviso || 0);

  // El interruptor `mostrar_banner` del administrador controla estrictamente si el aviso se muestra.
  // En modo "prueba" se activa por defecto al crear/configurar la prueba; en "suscripcion" queda apagado
  // por defecto (solo aparece si el administrador lo enciende explícitamente, ej. aviso de vencimiento).
  const mostrarBanner =
    !isOwnerOrg &&
    !bloqueada &&
    Boolean(sub.mostrar_banner);

  let urgencia = "normal";
  if (diasRestantes !== null && diasRestantes <= 1) urgencia = "critica";
  else if (diasRestantes !== null && diasRestantes <= 3) urgencia = "alta";

  // Elegir texto del banner
  let rawBanner = (sub.mensaje_banner || "").trim();
  if (!rawBanner) {
    if (diasRestantes === 1) {
      rawBanner = PLANTILLAS_MENSAJE.manana.texto;
    } else if (diasRestantes === 0) {
      rawBanner = sub.modo === "prueba"
        ? "Hoy finaliza tu período de prueba en Ensing CRM. Renueva ahora para evitar el bloqueo automático."
        : "Hoy vence tu suscripción ({plan}). Renueva ahora para evitar la suspensión del servicio.";
    } else if (sub.modo === "prueba" && diasRestantes !== null) {
      rawBanner = PLANTILLAS_MENSAJE.prueba.texto;
    } else if (diasRestantes !== null) {
      rawBanner = PLANTILLAS_MENSAJE.recordatorio.texto;
    } else {
      rawBanner = "Tienes un aviso importante sobre tu cuenta de Ensing CRM.";
    }
  }

  const ctx = { diasRestantes, fechaTexto, planNombre, orgNombre };
  const textoBanner = interpolateSubscriptionText(rawBanner, ctx);

  let rawBloqueo = (sub.mensaje_bloqueo || "").trim();
  if (!rawBloqueo) {
    rawBloqueo = motivoBloqueo === "desactivada"
      ? "El acceso para {empresa} ha sido desactivado temporalmente por el administrador. Contacta a soporte para reactivar tu cuenta."
      : DEFAULT_SUSCRIPCION.mensaje_bloqueo;
  }
  const textoBloqueo = interpolateSubscriptionText(rawBloqueo, ctx);

  // Etiqueta corta para badge
  let badgeTexto = "Activa";
  if (isOwnerOrg) badgeTexto = "Principal (Dueño)";
  else if (motivoBloqueo === "desactivada") badgeTexto = "Desactivada";
  else if (bloqueada) badgeTexto = sub.modo === "prueba" ? "Prueba vencida" : "Suscripción vencida";
  else if (sub.modo === "ilimitada") badgeTexto = "Ilimitada";
  else if (diasRestantes === 0) badgeTexto = "Vence hoy";
  else if (diasRestantes === 1) badgeTexto = "Vence mañana";
  else if (diasRestantes !== null && diasRestantes > 1) {
    badgeTexto = sub.modo === "prueba" ? `Prueba · ${diasRestantes}d` : `Activa · ${diasRestantes}d`;
  } else if (sub.modo === "prueba") {
    badgeTexto = "En prueba";
  }

  return {
    isOwnerOrg,
    sub,
    planId,
    planNombre,
    diasRestantes,
    fechaTexto,
    estaVencida,
    bloqueada,
    motivoBloqueo,
    mostrarBanner,
    urgencia,
    textoBanner,
    textoBloqueo,
    badgeTexto
  };
}

export function buildRenewalWhatsappUrl(org, planNombre = "Premium", periodo = "Mensual") {
  const sub = getOrgSubscription(org);
  if (sub.url_renovacion && /^https?:\/\//i.test(sub.url_renovacion.trim())) {
    return sub.url_renovacion.trim();
  }
  const phone = (sub.url_renovacion || "").replace(/\D/g, "") || DEFAULT_RENEWAL_WHATSAPP;
  const msg = encodeURIComponent(
    `Hola, deseo renovar la suscripción de Ensing CRM para la organización "${org?.nombre || "Mi Empresa"}" (Plan ${planNombre} - ${periodo}).`
  );
  return `https://wa.me/${phone}?text=${msg}`;
}

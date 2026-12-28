/**
 * Motor de Notificaciones de Recordatorios (Navegador PC, Android Chrome y iPhone PWA)
 * Incluye sintetizador Web Audio de tonos agradables (sin archivos externos) y
 * envío de notificaciones nativas vía Service Worker (compatible con celular y escritorio).
 */

export const CHIME_PRESETS = [
  {
    id: "cristal",
    label: "Cristal",
    desc: "Campanilla armónica suave (estilo moderno)"
  },
  {
    id: "brisa",
    label: "Brisa suave",
    desc: "Acorde cálido ascendente tipo marimba"
  },
  {
    id: "pulso",
    label: "Pulso ejecutivo",
    desc: "Doble tono limpio y discreto"
  }
];

export const DEFAULT_REMINDER_PREFS = {
  pushNotif: true,
  soundEnabled: true,
  soundTone: "cristal",
  soundVolume: 0.78,
  minutosAntes: 15,
  alertaActividades: true,
  alertaTareaVencida: true,
  alertaDealsCierre: true,
  dealCierraCercanoDias: 3,
  dealSinActividadDias: 7,
  alertaNuevasNotif: true,
  alertaWhatsApp: true,
  emailDigestHora: "09:00",
  emailDigest: true
};

const FIRED_STORAGE_KEY = "crm_fired_reminders_v1";
let sharedAudioCtx = null;
let audioUnlockWired = false;

function getPrefsKey(usuario) {
  if (usuario?.id) return `crm_reminder_prefs_${usuario.org_id || "org"}_${usuario.id}`;
  return "crm_reminder_prefs_global";
}

export function getReminderPrefs(usuario) {
  if (typeof window === "undefined") return { ...DEFAULT_REMINDER_PREFS };
  try {
    const raw =
      localStorage.getItem(getPrefsKey(usuario)) ||
      localStorage.getItem("crm_reminder_prefs_global");
    if (!raw) return { ...DEFAULT_REMINDER_PREFS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_REMINDER_PREFS, ...(parsed && typeof parsed === "object" ? parsed : {}) };
  } catch (_) {
    return { ...DEFAULT_REMINDER_PREFS };
  }
}

export function saveReminderPrefs(usuario, partialOrFull) {
  const next = { ...getReminderPrefs(usuario), ...(partialOrFull || {}) };
  if (typeof window !== "undefined") {
    try {
      const serialized = JSON.stringify(next);
      localStorage.setItem(getPrefsKey(usuario), serialized);
      localStorage.setItem("crm_reminder_prefs_global", serialized);
      window.dispatchEvent(new CustomEvent("crm-reminder-prefs-changed", { detail: next }));
    } catch (_) {}
  }
  return next;
}

// ─── AUDIO CONTEXT & SONIDOS BONITOS (WEB AUDIO API) ─────────────────────────

function ensureAudioContext() {
  if (typeof window === "undefined") return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === "suspended") {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

/**
 * Desbloquea el motor de audio en el primer clic/toque del usuario (requisito de Chrome, Safari y móviles).
 */
export function initAudioUnlock() {
  if (typeof window === "undefined" || audioUnlockWired) return;
  audioUnlockWired = true;
  const unlock = () => {
    try {
      const ctx = ensureAudioContext();
      if (ctx && ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      if (ctx && ctx.state === "running") {
        window.removeEventListener("pointerdown", unlock);
        window.removeEventListener("touchstart", unlock);
        window.removeEventListener("keydown", unlock);
      }
    } catch (_) {}
  };
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("touchstart", unlock, { passive: true });
  window.addEventListener("keydown", unlock, { passive: true });
}

function scheduleBellNote(ctx, masterGain, { freq, start, duration, peak = 0.35, type = "sine", harmonic = true }) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);

  // Ataque suave + caída exponencial cristalina (sin clics ni pitidos bruscos)
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(peak, start + 0.016);
  gain.gain.exponentialRampToValueAtTime(peak * 0.32, start + duration * 0.38);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(gain);
  gain.connect(masterGain);
  osc.start(start);
  osc.stop(start + duration + 0.03);

  // Armónico cálido suave (octava superior a bajo volumen para brillo tipo campanilla)
  if (harmonic) {
    const over = ctx.createOscillator();
    const overGain = ctx.createGain();
    over.type = "triangle";
    over.frequency.setValueAtTime(freq * 2, start);
    overGain.gain.setValueAtTime(0.0001, start);
    overGain.gain.linearRampToValueAtTime(peak * 0.14, start + 0.012);
    overGain.gain.exponentialRampToValueAtTime(0.0001, start + duration * 0.52);
    over.connect(overGain);
    overGain.connect(masterGain);
    over.start(start);
    over.stop(start + duration * 0.56);
  }
}

/**
 * Reproduce un sonido de notificación agradable y moderno.
 */
export function playNotificationChime(tone = "cristal", volume = 0.78) {
  try {
    const ctx = ensureAudioContext();
    if (!ctx) return false;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    const master = ctx.createGain();
    const vol = Math.max(0.05, Math.min(1, Number(volume) || 0.78));
    master.gain.setValueAtTime(vol, ctx.currentTime);
    master.connect(ctx.destination);

    const now = ctx.currentTime + 0.02;

    if (tone === "brisa") {
      // Acorde cálido tipo marimba (C5 -> E5 -> G5 -> C6)
      scheduleBellNote(ctx, master, { freq: 523.25, start: now, duration: 0.42, peak: 0.28, type: "sine", harmonic: true });
      scheduleBellNote(ctx, master, { freq: 659.25, start: now + 0.09, duration: 0.46, peak: 0.30, type: "sine", harmonic: true });
      scheduleBellNote(ctx, master, { freq: 783.99, start: now + 0.18, duration: 0.54, peak: 0.30, type: "sine", harmonic: true });
      scheduleBellNote(ctx, master, { freq: 1046.5, start: now + 0.28, duration: 0.72, peak: 0.24, type: "sine", harmonic: false });
    } else if (tone === "pulso") {
      // Doble ping minimalista ejecutivo (A5 -> C#6)
      scheduleBellNote(ctx, master, { freq: 880.0, start: now, duration: 0.34, peak: 0.28, type: "sine", harmonic: true });
      scheduleBellNote(ctx, master, { freq: 1108.73, start: now + 0.15, duration: 0.58, peak: 0.32, type: "sine", harmonic: true });
    } else {
      // "cristal" (predeterminado): Campanilla luminosa E5 -> B5 -> E6
      scheduleBellNote(ctx, master, { freq: 659.25, start: now, duration: 0.48, peak: 0.26, type: "sine", harmonic: true });
      scheduleBellNote(ctx, master, { freq: 987.77, start: now + 0.11, duration: 0.58, peak: 0.30, type: "sine", harmonic: true });
      scheduleBellNote(ctx, master, { freq: 1318.51, start: now + 0.23, duration: 0.78, peak: 0.24, type: "sine", harmonic: false });
    }
    return true;
  } catch (_) {
    return false;
  }
}

// ─── PERMISOS Y NOTIFICACIONES NATIVAS (PC, ANDROID Y IPHONE PWA) ────────────

export function isIOSDevice() {
  if (typeof navigator === "undefined") return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent || "") ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function isStandalonePwa() {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(display-mode: standalone)")?.matches || window.navigator?.standalone === true;
}

export function getNotificationSupportInfo() {
  if (typeof window === "undefined") {
    return { supported: false, permission: "unsupported", needsIOSInstall: false };
  }
  const iosNeedsInstall = isIOSDevice() && !isStandalonePwa() && !("Notification" in window);
  if (!("Notification" in window)) {
    return { supported: false, permission: "unsupported", needsIOSInstall: iosNeedsInstall };
  }
  return {
    supported: true,
    permission: Notification.permission, // 'default' | 'granted' | 'denied'
    needsIOSInstall: false
  };
}

export async function requestBrowserNotificationPermission() {
  initAudioUnlock();
  ensureAudioContext();
  if (typeof window === "undefined" || !("Notification" in window)) {
    return { ok: false, permission: "unsupported", needsIOSInstall: isIOSDevice() && !isStandalonePwa() };
  }
  if (Notification.permission === "granted") {
    return { ok: true, permission: "granted", needsIOSInstall: false };
  }
  if (Notification.permission === "denied") {
    return { ok: false, permission: "denied", needsIOSInstall: false };
  }
  try {
    const res = await Notification.requestPermission();
    return { ok: res === "granted", permission: res, needsIOSInstall: false };
  } catch (_) {
    return { ok: false, permission: Notification.permission || "denied", needsIOSInstall: false };
  }
}

/**
 * Envía una notificación nativa del navegador / celular (usa ServiceWorker en móvil y PC)
 * y reproduce el sonido agradable configurado.
 */
export async function showDeviceNotification({
  title,
  body,
  tag,
  url = "tareas",
  prefs = null,
  usuario = null,
  forceSound = false,
  onNavigate = null
}) {
  const activePrefs = prefs || getReminderPrefs(usuario);
  const shouldPlaySound = forceSound || activePrefs.soundEnabled !== false;

  if (shouldPlaySound) {
    playNotificationChime(activePrefs.soundTone || "cristal", activePrefs.soundVolume ?? 0.78);
  }

  // Vibración suave en celular Android
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate([110, 50, 140]);
    }
  } catch (_) {}

  if (!activePrefs.pushNotif) {
    return { nativeShown: false, reason: "disabled" };
  }

  if (typeof window === "undefined" || !("Notification" in window) || Notification.permission !== "granted") {
    return { nativeShown: false, reason: "no_permission" };
  }

  const options = {
    body: body || "",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    tag: tag || `crm-rem-${Date.now()}`,
    renotify: true,
    silent: false,
    vibrate: [120, 60, 120],
    data: { url: url || "tareas" }
  };

  // Preferir ServiceWorkerRegistration.showNotification (obligatorio en Android Chrome / iPhone PWA)
  try {
    if ("serviceWorker" in navigator) {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise(resolve => setTimeout(() => resolve(null), 1200))
      ]);
      if (reg && typeof reg.showNotification === "function") {
        await reg.showNotification(title || "Ensing CRM", options);
        return { nativeShown: true, via: "sw" };
      }
    }
  } catch (_) {}

  // Fallback directo de escritorio
  try {
    const n = new Notification(title || "Ensing CRM", options);
    n.onclick = () => {
      try {
        window.focus();
        if (typeof onNavigate === "function" && url) onNavigate(url);
        n.close();
      } catch (_) {}
    };
    return { nativeShown: true, via: "window" };
  } catch (_) {
    return { nativeShown: false, reason: "error" };
  }
}

// ─── DEDUPLICACIÓN Y MOTOR DE RECORDATORIOS PENDIENTES ───────────────────────

function loadFiredMap() {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(FIRED_STORAGE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    const cutoff = Date.now() - 48 * 60 * 60 * 1000;
    const cleaned = {};
    for (const [k, ts] of Object.entries(map || {})) {
      if (typeof ts === "number" && ts >= cutoff) cleaned[k] = ts;
    }
    return cleaned;
  } catch (_) {
    return {};
  }
}

function saveFiredMap(map) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(FIRED_STORAGE_KEY, JSON.stringify(map));
  } catch (_) {}
}

export function markReminderFired(key, mapRef = null) {
  const map = mapRef || loadFiredMap();
  map[key] = Date.now();
  saveFiredMap(map);
  return map;
}

export function isReminderFired(key, mapRef = null) {
  const map = mapRef || loadFiredMap();
  return Boolean(map[key]);
}

function formatLocalDateKey(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseLocalDateTime(str) {
  if (!str) return null;
  const s = String(str).trim();
  if (!s) return null;
  // Fecha con hora (YYYY-MM-DDTHH:mm o ISO)
  if (s.includes("T") || /\d{2}:\d{2}/.test(s)) {
    const dt = new Date(s);
    if (!Number.isNaN(dt.getTime())) return { date: dt, hasTime: true };
  }
  // Solo fecha YYYY-MM-DD (interpretar en hora local, no UTC, para evitar desfase de día)
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 9, 0, 0, 0);
    return { date: dt, hasTime: false };
  }
  const fallback = new Date(s);
  if (!Number.isNaN(fallback.getTime())) return { date: fallback, hasTime: true };
  return null;
}

function formatShortTime(d) {
  try {
    return d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  } catch (_) {
    return "";
  }
}

/**
 * Evalúa todos los recordatorios pendientes (actividades/citas con hora, tareas con hora,
 * tareas del día/vencidas, cierres próximos y deals sin actividad) y devuelve los que
 * deben notificarse en este instante (sin repetir los ya disparados).
 */
export function evaluateDueReminders({ db, prefs, now = new Date(), firedMap = null }) {
  if (!db?.usuario) return [];
  const p = { ...DEFAULT_REMINDER_PREFS, ...(prefs || {}) };
  const map = firedMap || loadFiredMap();
  const userName = String(db.usuario.name || "").trim().toLowerCase();
  const isAdmin = String(db.usuario.role || "").toLowerCase() === "admin";
  const nowMs = now.getTime();
  const todayKey = formatLocalDateKey(now);
  const leadMin = Math.max(0, Number(p.minutosAntes ?? 15));
  const leadMs = leadMin * 60 * 1000;
  const catchupWindowMs = 20 * 60 * 1000; // Si el usuario abre el CRM hasta 20 min tarde, igual avisa

  const due = [];

  const belongsToUser = (assignedName) => {
    if (!assignedName) return true;
    const norm = String(assignedName).trim().toLowerCase();
    if (!norm) return true;
    if (norm === userName) return true;
    return isAdmin && false; // Cada usuario recibe sus propios recordatorios (evita duplicar los de otros)
  };

  // 1. ACTIVIDADES / CITAS PROGRAMADAS (con fecha y hora)
  if (p.alertaActividades !== false) {
    for (const act of db.actividades || []) {
      if (!act || act.hecho || !act.fecha) continue;
      if (!belongsToUser(act.responsable)) continue;
      const parsed = parseLocalDateTime(act.fecha);
      if (!parsed || !parsed.hasTime) continue;

      const targetMs = parsed.date.getTime();
      const diffMs = targetMs - nowMs;
      const contacto = (db.contactos || []).find(c => c.id === (act.contacto_id || act.contactoId));
      const contactoTxt = contacto?.nombre ? ` · ${contacto.nombre}` : "";
      const horaTxt = formatShortTime(parsed.date);

      // Aviso anticipado (ej. 15 min antes)
      if (leadMin > 0 && diffMs <= leadMs && diffMs > 60 * 1000) {
        const key = `act_pre_${act.id}_${act.fecha}_${leadMin}`;
        if (!map[key]) {
          const minsLeft = Math.max(1, Math.round(diffMs / 60000));
          due.push({
            key,
            kind: "actividad",
            title: `En ${minsLeft} min: ${act.titulo || "Actividad programada"}`,
            body: `${horaTxt}${contactoTxt}${act.notas ? ` — ${act.notas.slice(0, 70)}` : ""}`,
            url: "actividades",
            persistNotif: true
          });
        }
      }

      // Aviso a la hora exacta (o hasta 20 min después si acaba de abrir la app)
      if (diffMs <= 60 * 1000 && diffMs >= -catchupWindowMs) {
        const key = `act_due_${act.id}_${act.fecha}`;
        if (!map[key]) {
          due.push({
            key,
            kind: "actividad",
            title: `Recordatorio ahora: ${act.titulo || "Actividad"}`,
            body: `Programado a las ${horaTxt}${contactoTxt}`,
            url: "actividades",
            persistNotif: true
          });
        }
      }
    }
  }

  // 2. TAREAS CON HORA EXACTA + RESUMEN DIARIO DE TAREAS SIN HORA / VENCIDAS
  if (p.alertaTareaVencida !== false) {
    const tareasSinHoraHoy = [];
    const tareasVencidas = [];

    for (const t of db.tareas || []) {
      if (!t || t.estado === "completado" || t.estado === "completada" || !t.vencimiento) continue;
      if (!belongsToUser(t.asignado)) continue;
      const parsed = parseLocalDateTime(t.vencimiento);
      if (!parsed) continue;

      if (parsed.hasTime) {
        const targetMs = parsed.date.getTime();
        const diffMs = targetMs - nowMs;
        const horaTxt = formatShortTime(parsed.date);

        if (leadMin > 0 && diffMs <= leadMs && diffMs > 60 * 1000) {
          const key = `task_pre_${t.id}_${t.vencimiento}_${leadMin}`;
          if (!map[key]) {
            const minsLeft = Math.max(1, Math.round(diffMs / 60000));
            due.push({
              key,
              kind: "tarea",
              title: `Tarea en ${minsLeft} min: ${t.titulo}`,
              body: `Programada a las ${horaTxt}${t.descripcion ? ` · ${t.descripcion.slice(0, 65)}` : ""}`,
              url: "tareas",
              persistNotif: true
            });
          }
        }

        if (diffMs <= 60 * 1000 && diffMs >= -catchupWindowMs) {
          const key = `task_due_${t.id}_${t.vencimiento}`;
          if (!map[key]) {
            due.push({
              key,
              kind: "tarea",
              title: `Recordatorio de tarea: ${t.titulo}`,
              body: `Vence ahora (${horaTxt})${t.descripcion ? ` · ${t.descripcion.slice(0, 65)}` : ""}`,
              url: "tareas",
              persistNotif: true
            });
          }
        }
      } else {
        const taskDayKey = formatLocalDateKey(parsed.date);
        if (taskDayKey === todayKey) tareasSinHoraHoy.push(t);
        else if (taskDayKey < todayKey) tareasVencidas.push(t);
      }
    }

    // Disparar resumen diario de tareas a partir de la hora configurada (default 09:00)
    const [digH, digM] = String(p.emailDigestHora || "09:00").split(":").map(Number);
    const digestTimeToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), digH || 9, digM || 0, 0, 0);
    if (nowMs >= digestTimeToday.getTime() && (tareasSinHoraHoy.length > 0 || tareasVencidas.length > 0)) {
      const key = `daily_tasks_${todayKey}`;
      if (!map[key]) {
        const parts = [];
        if (tareasSinHoraHoy.length > 0) {
          parts.push(`${tareasSinHoraHoy.length} ${tareasSinHoraHoy.length === 1 ? "tarea para hoy" : "tareas para hoy"}`);
        }
        if (tareasVencidas.length > 0) {
          parts.push(`${tareasVencidas.length} ${tareasVencidas.length === 1 ? "vencida" : "vencidas"}`);
        }
        const firstTitle = (tareasSinHoraHoy[0] || tareasVencidas[0])?.titulo || "";
        due.push({
          key,
          kind: "tarea_diaria",
          title: `Recordatorio de tareas (${parts.join(" · ")})`,
          body: firstTitle ? `Pendiente: "${firstTitle}"` : "Revisa tu lista de tareas pendientes.",
          url: "tareas",
          persistNotif: false
        });
      }
    }
  }

  // 3. DEALS CON CIERRE PRÓXIMO
  if (p.alertaDealsCierre !== false) {
    const diasAntes = Math.max(1, Number(p.dealCierraCercanoDias ?? 3));
    const [digH, digM] = String(p.emailDigestHora || "09:00").split(":").map(Number);
    const digestTimeToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), digH || 9, digM || 0, 0, 0);

    if (nowMs >= digestTimeToday.getTime()) {
      const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      for (const deal of db.deals || []) {
        const cierreRaw = deal.fecha_cierre || deal.fechaCierre;
        if (!cierreRaw || !belongsToUser(deal.responsable)) continue;
        // Omitir deals ya ganados/perdidos
        const pl = (db.pipelines || []).find(x => x.id === deal.pipeline_id);
        const et = pl?.etapas?.find(x => x.id === deal.etapa_id);
        if (et?.es_ganado || et?.es_perdido) continue;

        const parsed = parseLocalDateTime(cierreRaw);
        if (!parsed) continue;
        const cierreDay = new Date(parsed.date.getFullYear(), parsed.date.getMonth(), parsed.date.getDate()).getTime();
        const diffDays = Math.round((cierreDay - startToday) / 86400000);

        if (diffDays >= 0 && diffDays <= diasAntes) {
          const key = `deal_close_${deal.id}_${todayKey}`;
          if (!map[key]) {
            const cuando = diffDays === 0 ? "vence hoy" : diffDays === 1 ? "vence mañana" : `vence en ${diffDays} días`;
            due.push({
              key,
              kind: "deal_cierre",
              title: `Cierre próximo: ${deal.titulo}`,
              body: `Este negocio ${cuando}. Haz seguimiento para cerrarlo.`,
              url: "pipeline",
              persistNotif: false
            });
          }
        }
      }
    }
  }

  // 4. COBROS RECURRENTES / RENOVACIONES PRÓXIMAS O VENCIDAS
  const startTodayCobro = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  for (const cb of db.cobros_recurrentes || []) {
    if (!cb || cb.estado !== "activo" || !cb.proximo_cobro) continue;
    const parsed = parseLocalDateTime(cb.proximo_cobro);
    if (!parsed) continue;
    const cobroDay = new Date(parsed.date.getFullYear(), parsed.date.getMonth(), parsed.date.getDate()).getTime();
    const diffDays = Math.round((cobroDay - startTodayCobro) / 86400000);
    if (diffDays <= 0 || diffDays === 1 || diffDays === 7) {
      const key = `cobro_rec_${cb.id}_${todayKey}`;
      if (!map[key]) {
        const cuando = diffDays < 0
          ? `venció hace ${Math.abs(diffDays)} días`
          : diffDays === 0
            ? "vence hoy"
            : diffDays === 1
              ? "vence mañana"
              : "vence en 7 días";
        due.push({
          key,
          kind: "cobro_recurrente",
          title: `Cobro recurrente: ${cb.cliente_nombre}`,
          body: `${cb.concepto} ($${cb.monto}) ${cuando}.`,
          url: "portal_clientes",
          persistNotif: diffDays <= 0
        });
      }
    }
  }

  return due;
}

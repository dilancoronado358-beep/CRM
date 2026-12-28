// Generador de enlaces y archivo .ics para Google Calendar, Microsoft Teams, Outlook y Zoom / Apple Calendar

export const DEFAULT_MEETING_PLATFORMS = [
  { id: "meet", label: "Google Meet", short: "Meet", placeholder: "https://meet.google.com/xxx-yyyy-zzz", color: "#0F9D58", enabled: true, url: "" },
  { id: "teams", label: "Microsoft Teams", short: "Teams", placeholder: "https://teams.microsoft.com/l/meetup-join/...", color: "#464EB8", enabled: true, url: "" },
  { id: "zoom", label: "Zoom", short: "Zoom", placeholder: "https://us05web.zoom.us/j/...", color: "#2D8CFF", enabled: true, url: "" },
  { id: "llamada", label: "Llamada / WhatsApp", short: "Llamada", placeholder: "Ej: Te llamaremos a tu celular o WhatsApp", color: "#16A34A", enabled: true, url: "" },
  { id: "presencial", label: "Presencial / Oficina", short: "Presencial", placeholder: "Dirección de la oficina o punto de encuentro", color: "#52525B", enabled: false, url: "" }
];

export function mergePlatformsWithDefaults(savedPlatforms, legacyLink = "") {
  const byId = new Map();
  if (Array.isArray(savedPlatforms)) {
    savedPlatforms.forEach(p => { if (p?.id) byId.set(p.id, p); });
  } else if (savedPlatforms && typeof savedPlatforms === "object") {
    Object.entries(savedPlatforms).forEach(([k, v]) => {
      if (v && typeof v === "object") byId.set(k, { id: k, ...v });
    });
  }

  return DEFAULT_MEETING_PLATFORMS.map(def => {
    const saved = byId.get(def.id);
    if (saved) {
      return {
        ...def,
        enabled: saved.enabled !== false,
        url: String(saved.url || "").trim()
      };
    }
    // Compatibilidad con agendas creadas antes de multi-plataforma
    let fallbackUrl = "";
    if (legacyLink) {
      const low = String(legacyLink).toLowerCase();
      if (def.id === "meet" && low.includes("meet.google")) fallbackUrl = legacyLink;
      else if (def.id === "teams" && low.includes("teams.microsoft")) fallbackUrl = legacyLink;
      else if (def.id === "zoom" && low.includes("zoom.us")) fallbackUrl = legacyLink;
    }
    return { ...def, url: fallbackUrl };
  });
}

export function getEnabledMeetingPlatforms(cfg) {
  const merged = mergePlatformsWithDefaults(cfg?.plataformas, cfg?.link_reunion || "");
  const enabled = merged.filter(p => p.enabled);
  return enabled.length > 0 ? enabled : [merged[0]];
}

const toUtcCompact = (d) => d.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";

const escapeIcs = (str) =>
  String(str || "")
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");

function resolveDates(startIso, durationMin = 30) {
  const normalized = String(startIso || "").length === 16 ? `${startIso}:00` : String(startIso || "");
  const startDt = new Date(normalized);
  if (isNaN(startDt.getTime())) return null;
  const endDt = new Date(startDt.getTime() + (Number(durationMin) || 30) * 60000);
  return { startDt, endDt };
}

export function buildGoogleCalendarUrl({ title, startIso, durationMin = 30, description = "", location = "" }) {
  const range = resolveDates(startIso, durationMin);
  if (!range) return "#";
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title || "Reunión",
    dates: `${toUtcCompact(range.startDt)}/${toUtcCompact(range.endDt)}`,
    details: description || "",
    location: location || ""
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function buildTeamsCalendarUrl({ title, startIso, durationMin = 30, description = "", location = "" }) {
  const range = resolveDates(startIso, durationMin);
  if (!range) return "#";
  const content = [description, location ? `Ubicación / Enlace: ${location}` : ""].filter(Boolean).join("\n\n");
  const params = new URLSearchParams({
    subject: title || "Reunión",
    startTime: range.startDt.toISOString(),
    endTime: range.endDt.toISOString(),
    content
  });
  return `https://teams.microsoft.com/l/meeting/new?${params.toString()}`;
}

export function buildOutlookCalendarUrl({ title, startIso, durationMin = 30, description = "", location = "" }) {
  const range = resolveDates(startIso, durationMin);
  if (!range) return "#";
  const params = new URLSearchParams({
    path: "/calendar/action/compose",
    rru: "addevent",
    subject: title || "Reunión",
    startdt: range.startDt.toISOString(),
    enddt: range.endDt.toISOString(),
    body: description || "",
    location: location || ""
  });
  return `https://outlook.office.com/calendar/0/deeplink/compose?${params.toString()}`;
}

/**
 * Descarga un archivo universal .ics compatible con Zoom Calendar, Apple Calendar (iPhone/Mac) y Outlook.
 */
export function downloadIcsCalendarFile({ title, startIso, durationMin = 30, description = "", location = "", filename = "cita.ics" }) {
  const range = resolveDates(startIso, durationMin);
  if (!range) return;

  const uidStr = `crm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@ensing.lat`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Ensing CRM//Agenda Online//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uidStr}`,
    `DTSTAMP:${toUtcCompact(new Date())}`,
    `DTSTART:${toUtcCompact(range.startDt)}`,
    `DTEND:${toUtcCompact(range.endDt)}`,
    `SUMMARY:${escapeIcs(title || "Reunión")}`,
    `DESCRIPTION:${escapeIcs(description || "")}`,
    `LOCATION:${escapeIcs(location || "")}`,
    "BEGIN:VALARM",
    "TRIGGER:-PT15M",
    "ACTION:DISPLAY",
    `DESCRIPTION:Recordatorio: ${escapeIcs(title || "Reunión")}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR"
  ];

  const blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

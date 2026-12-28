import { useState, useEffect, useMemo } from "react";
import { uid, uuid, getApiUrl } from "../utils";
import { Ico } from "../components/ui";
import { sb } from "../hooks/useSupaState";
import { Toaster } from "sileo";
import { sileo as toast } from "../utils/sileo";
import {
  buildGoogleCalendarUrl,
  buildTeamsCalendarUrl,
  buildOutlookCalendarUrl,
  downloadIcsCalendarFile,
  getEnabledMeetingPlatforms
} from "../utils/calendarLinks";

const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const DIAS_CORTO = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

const pad2 = (n) => String(n).padStart(2, "0");
const toYmd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

const parseHHMM = (str) => {
  const [h, m] = String(str || "09:00").split(":").map(Number);
  return (isNaN(h) ? 9 : h) * 60 + (isNaN(m) ? 0 : m);
};

const formatHHMM = (mins) => `${pad2(Math.floor(mins / 60))}:${pad2(mins % 60)}`;

/**
 * Vista Pública de Agenda de Citas Online (#/agendar/{slug})
 * El cliente elige día y hora disponible (bloqueando automáticamente citas ocupadas del Calendario CRM)
 * y al confirmar crea Contacto + Lead + Reunión + Notificación instantánea.
 */
export function AgendaPublica({ slug }) {
  const [row, setRow] = useState(null);
  const [cfg, setCfg] = useState(null);
  const [busyEvents, setBusyEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedDay, setSelectedDay] = useState("");
  const [selectedSlot, setSelectedSlot] = useState("");
  const [selectedPlatformId, setSelectedPlatformId] = useState("");
  const [step, setStep] = useState("pick"); // "pick" | "form" | "done"
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ nombre: "", telefono: "", email: "", notas: "" });
  const [confirmed, setConfirmed] = useState(null);

  const enabledPlatforms = useMemo(() => (cfg ? getEnabledMeetingPlatforms(cfg) : []), [cfg]);

  useEffect(() => {
    if (enabledPlatforms.length > 0 && !enabledPlatforms.some(p => p.id === selectedPlatformId)) {
      setSelectedPlatformId(enabledPlatforms[0].id);
    }
  }, [enabledPlatforms, selectedPlatformId]);

  const selectedPlatform = enabledPlatforms.find(p => p.id === selectedPlatformId) || enabledPlatforms[0] || {
    id: "meet", label: "Videollamada", short: "Meet", url: cfg?.link_reunion || ""
  };

  useEffect(() => {
    const cargar = async () => {
      if (!slug) { setLoading(false); return; }
      setLoading(true);
      try {
        const cleanSlug = decodeURIComponent(slug).split("?")[0];
        const { data } = await sb
          .from("landing_pages")
          .select("*")
          .eq("slug", `bk-${cleanSlug}`)
          .limit(1);

        let found = data?.[0];
        if (!found) {
          const { data: byId } = await sb.from("landing_pages").select("*").eq("id", cleanSlug).limit(1);
          found = byId?.[0];
        }
        if (found) {
          const configObj = { ...(found.config || {}), id: found.id, org_id: found.org_id || found.config?.org_id || found.config?.__org_id };
          setRow(found);
          setCfg(configObj);

          // Cargar citas existentes en actividades para bloquear horarios ocupados
          if (configObj.org_id) {
            const { data: acts } = await sb
              .from("actividades")
              .select("id, fecha, duracion, responsable, tipo")
              .eq("org_id", configObj.org_id)
              .limit(400);
            if (Array.isArray(acts)) setBusyEvents(acts);
          }
        }
      } catch (e) {
        console.error("Error cargando agenda:", e);
      } finally {
        setLoading(false);
      }
    };
    cargar();
  }, [slug]);

  // Generar próximos 21 días habilitados
  const availableDays = useMemo(() => {
    if (!cfg) return [];
    const enabled = Array.isArray(cfg.dias_activos) && cfg.dias_activos.length > 0 ? cfg.dias_activos : [1, 2, 3, 4, 5];
    const list = [];
    const base = new Date();
    base.setHours(0, 0, 0, 0);
    for (let i = 0; i < 28 && list.length < 18; i++) {
      const d = new Date(base.getTime() + i * 86400000);
      if (enabled.includes(d.getDay())) {
        list.push({
          ymd: toYmd(d),
          dayNum: d.getDate(),
          dow: DIAS_CORTO[d.getDay()],
          month: MESES[d.getMonth()].slice(0, 3),
          fullLabel: `${DIAS_CORTO[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`
        });
      }
    }
    return list;
  }, [cfg]);

  useEffect(() => {
    if (!selectedDay && availableDays.length > 0) {
      setSelectedDay(availableDays[0].ymd);
    }
  }, [availableDays, selectedDay]);

  // Calcular horarios libres del día seleccionado
  const slotsForDay = useMemo(() => {
    if (!cfg || !selectedDay) return [];
    const startMin = parseHHMM(cfg.hora_inicio || "09:00");
    const endMin = parseHHMM(cfg.hora_fin || "18:00");
    const dur = Math.max(15, Number(cfg.duracion_min) || 30);
    const buffer = Math.max(0, Number(cfg.buffer_min) || 0);
    const stepMin = dur;

    const now = new Date();
    const isToday = selectedDay === toYmd(now);
    const minTodayMin = now.getHours() * 60 + now.getMinutes() + 30; // mínimo 30 min de anticipación

    // Eventos que caen en el día seleccionado
    const dayBusy = busyEvents
      .filter(ev => ev.fecha && String(ev.fecha).slice(0, 10) === selectedDay)
      .filter(ev => !cfg.vendedor_nombre || !ev.responsable || String(ev.responsable).toLowerCase() === String(cfg.vendedor_nombre).toLowerCase())
      .map(ev => {
        const dt = new Date(ev.fecha);
        if (isNaN(dt.getTime())) return null;
        const s = dt.getHours() * 60 + dt.getMinutes();
        const e = s + (Number(ev.duracion) || 30) + buffer;
        return { s: s - buffer, e };
      })
      .filter(Boolean);

    const out = [];
    for (let m = startMin; m + dur <= endMin; m += stepMin) {
      if (isToday && m < minTodayMin) continue;
      const conflict = dayBusy.some(b => m < b.e && (m + dur) > b.s);
      if (!conflict) out.push(formatHHMM(m));
    }
    return out;
  }, [cfg, selectedDay, busyEvents]);

  const confirmarCita = async (e) => {
    e.preventDefault();
    if (!form.nombre.trim()) return toast.error("Por favor escribe tu nombre completo.");
    if (!form.telefono.trim()) return toast.error("Por favor escribe tu número de WhatsApp / teléfono.");
    if (!selectedDay || !selectedSlot || !cfg) return toast.error("Selecciona un día y una hora.");

    setSaving(true);
    try {
      const orgId = cfg.org_id || row?.org_id;
      const nowIso = new Date().toISOString();
      const fechaHoraIso = `${selectedDay}T${selectedSlot}`;
      const dur = Number(cfg.duracion_min) || 30;

      // 1. Buscar o crear Contacto
      let contactoId = null;
      const cleanPhone = form.telefono.trim();
      const cleanEmail = form.email.trim();
      try {
        let existingContact = null;
        if (cleanEmail) {
          const { data: byEmail } = await sb.from("contactos").select("id").eq("org_id", orgId).eq("email", cleanEmail).limit(1);
          existingContact = byEmail?.[0] || null;
        }
        if (existingContact?.id) {
          contactoId = existingContact.id;
        } else {
          const newContactId = "c" + uid();
          const { error: cErr } = await sb.from("contactos").insert({
            id: newContactId,
            org_id: orgId,
            nombre: form.nombre.trim(),
            email: cleanEmail,
            telefono: cleanPhone,
            estado: "lead",
            origen: "Agenda Online",
            creado: nowIso
          });
          if (!cErr) contactoId = newContactId;
        }
      } catch (_) {}

      // 1b. Generar enlace real automático de la plataforma elegida (Teams vía Microsoft 365 / Meet vía Google / Zoom)
      const platLabel = selectedPlatform?.label || "Videollamada";
      const platShort = selectedPlatform?.short || platLabel;
      let platUrl = String(selectedPlatform?.url || "").trim();
      let liveCreated = false;
      let calendarInvited = false;
      const resolvedApiUrl = String(cfg.api_url || getApiUrl({}) || "").replace(/\/$/, "");

      if (resolvedApiUrl && ["teams", "meet", "zoom"].includes(selectedPlatform?.id)) {
        try {
          const ctrlM = new AbortController();
          const tM = setTimeout(() => ctrlM.abort(), 6500);
          const mRes = await fetch(`${resolvedApiUrl}/api/meetings/create`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              org_id: orgId,
              user_id: cfg.vendedor_id || null,
              platform: selectedPlatform.id,
              title: `${cfg.titulo} — ${form.nombre.trim()}`,
              startIso: fechaHoraIso,
              durationMin: dur,
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Guayaquil",
              clientName: form.nombre.trim(),
              clientEmail: cleanEmail,
              description: cfg.descripcion || "",
              fallbackUrl: platUrl
            }),
            signal: ctrlM.signal
          });
          clearTimeout(tM);
          const mJson = await mRes.json().catch(() => ({}));
          if (mRes.ok && mJson.joinUrl) {
            platUrl = String(mJson.joinUrl).trim();
            liveCreated = Boolean(mJson.createdLive);
            calendarInvited = Boolean(mJson.calendarInvited);
          }
        } catch (_) {}
      }

      // 2. Crear Lead / Deal en el Pipeline configurado
      let dealId = null;
      try {
        let plId = cfg.pipeline_id;
        let etId = cfg.etapa_id;
        if (!plId) {
          const { data: pls } = await sb.from("pipelines").select("id, etapas").eq("org_id", orgId).limit(1);
          if (pls?.[0]) {
            plId = pls[0].id;
            etId = pls[0].etapas?.[0]?.id || "";
          }
        }
        if (plId) {
          const newDealId = "d" + uid();
          const { error: dErr } = await sb.from("deals").insert({
            id: newDealId,
            org_id: orgId,
            titulo: `Cita (${platShort}): ${form.nombre.trim()} — ${cfg.titulo}`,
            valor: 0,
            pipeline_id: plId,
            etapa_id: etId || null,
            prob: 20,
            contacto_id: contactoId,
            responsable: cfg.vendedor_nombre || "",
            creado: nowIso
          });
          if (!dErr) dealId = newDealId;
        }
      } catch (_) {}

      // 3. Crear Actividad / Reunión en el Calendario CRM
      const actId = "a" + uid();
      const notasFull = `Reserva Online (${cfg.titulo}) · Plataforma: ${platLabel}${platUrl ? ` · Enlace: ${platUrl}` : ""} · Cliente: ${form.nombre.trim()} · Tel: ${cleanPhone}${cleanEmail ? ` · Email: ${cleanEmail}` : ""}${form.notas.trim() ? ` · Notas: ${form.notas.trim()}` : ""}`;
      const { error: actErr } = await sb.from("actividades").insert({
        id: actId,
        org_id: orgId,
        tipo: "reunion",
        titulo: `${cfg.titulo} (${platShort}) — ${form.nombre.trim()}`,
        fecha: fechaHoraIso,
        duracion: dur,
        contacto_id: contactoId,
        deal_id: dealId,
        responsable: cfg.vendedor_nombre || "",
        notas: notasFull,
        hecho: false,
        creado: nowIso
      });
      if (actErr) throw actErr;

      // 4. Incrementar contador de reservas en la agenda
      if (row?.id) {
        sb.from("landing_pages").update({
          config: { ...(row.config || {}), reservas_count: (Number(cfg.reservas_count) || 0) + 1 }
        }).eq("id", row.id).then(() => {}).catch(() => {});
      }

      // 5. Notificación instantánea al asesor
      try {
        await sb.from("notificaciones").insert({
          id: uuid(),
          org_id: orgId,
          usuario_id: cfg.vendedor_id || null,
          titulo: `📅 Nueva cita (${platShort}): ${form.nombre.trim()}`,
          mensaje: `${cfg.titulo} por ${platLabel} el ${selectedDay} a las ${selectedSlot} (${dur} min). Tel: ${cleanPhone}`,
          tipo: "success",
          url: "agenda_citas",
          leida: false,
          creado: nowIso
        });
      } catch (_) {}

      // 6. Envío automático de confirmación + link de la plataforma al WhatsApp del cliente (si está habilitado)
      let waSent = false;
      if (cfg.auto_whatsapp_confirm !== false && resolvedApiUrl && cleanPhone) {
        try {
          const dayLbl = availableDays.find(d => d.ymd === selectedDay)?.fullLabel || selectedDay;
          const isHttpLink = /^https?:\/\//i.test(platUrl);
          const waMsg = [
            `¡Hola ${form.nombre.trim()}! ✅ Tu cita *${cfg.titulo}* quedó confirmada.`,
            "",
            `📅 *Fecha:* ${dayLbl}`,
            `🕒 *Hora:* ${selectedSlot} (${dur} min)`,
            `📍 *Plataforma:* ${platLabel}`,
            platUrl ? (isHttpLink ? `🔗 *Enlace de reunión:* ${platUrl}` : `📌 *Detalle:* ${platUrl}`) : "",
            "",
            `Te atenderá *${cfg.vendedor_nombre || "nuestro equipo"}* (${cfg.empresa_emisora || "Ensing"}). ¡Te esperamos!`
          ].filter((line, idx, arr) => !(line === "" && arr[idx - 1] === "")).join("\n");

          const ctrl = new AbortController();
          const tOut = setTimeout(() => ctrl.abort(), 5000);
          const waRes = await fetch(`${resolvedApiUrl}/api/whatsapp/send`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              accountId: cfg.wa_account_id || undefined,
              phone: cleanPhone,
              text: waMsg,
              dealId,
              org_id: orgId
            }),
            signal: ctrl.signal
          });
          clearTimeout(tOut);
          const waJson = await waRes.json().catch(() => ({}));
          if (waRes.ok && waJson.ok) waSent = true;
        } catch (_) {}
      }

      setConfirmed({
        dayObj: availableDays.find(d => d.ymd === selectedDay),
        day: selectedDay,
        slot: selectedSlot,
        dur,
        nombre: form.nombre.trim(),
        telefono: cleanPhone,
        platform: { ...selectedPlatform, url: platUrl },
        liveCreated,
        calendarInvited,
        waSent
      });
      setStep("done");
      toast.success("¡Tu cita quedó confirmada!");
    } catch (err) {
      toast.error("No se pudo confirmar la cita: " + (err?.message || "Error de conexión"));
    } finally {
      setSaving(false);
    }
  };

  const confirmedLink = String(confirmed?.platform?.url || cfg?.link_reunion || "").trim();
  const confirmedPlatLabel = confirmed?.platform?.label || cfg?.ubicacion || "Videollamada";

  const calendarEventPayload = confirmed && cfg ? {
    title: `${cfg.titulo} (${confirmedPlatLabel})`,
    startIso: `${confirmed.day}T${confirmed.slot}:00`,
    durationMin: confirmed.dur,
    description: [
      cfg.descripcion,
      `Plataforma elegida: ${confirmedPlatLabel}`,
      cfg.vendedor_nombre ? `Asesor: ${cfg.vendedor_nombre}` : "",
      confirmedLink ? `Acceso / Detalle: ${confirmedLink}` : ""
    ].filter(Boolean).join("\n"),
    location: confirmedLink || confirmedPlatLabel
  } : null;

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#FAFAFA", color: "#111", fontFamily: "Inter, system-ui, sans-serif" }}>
        Cargando horarios disponibles...
      </div>
    );
  }

  if (!cfg || cfg.activo === false) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "#FAFAFA", color: "#111", padding: 24, textAlign: "center", fontFamily: "Inter, system-ui, sans-serif" }}>
        <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 6 }}>Agenda no disponible</div>
        <div style={{ fontSize: 13.5, color: "#6B7280" }}>Este enlace de citas no existe o se encuentra pausado temporalmente.</div>
      </div>
    );
  }

  const selDayObj = availableDays.find(d => d.ymd === selectedDay);

  return (
    <div style={{ height: "100dvh", overflowY: "auto", WebkitOverflowScrolling: "touch", background: "#F4F4F5", padding: "24px 14px 56px", fontFamily: "Inter, system-ui, -apple-system, sans-serif", color: "#09090B" }}>
      <Toaster position="top-center" theme="dark" />
      <div style={{ maxWidth: 880, margin: "0 auto", background: "#FFFFFF", borderRadius: 16, border: "1px solid #E4E4E7", boxShadow: "0 14px 36px rgba(15,23,42,0.08)", overflow: "hidden", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))" }}>

        {/* COLUMNA IZQUIERDA: INFO DE LA REUNIÓN */}
        <div style={{ background: "#111111", color: "#FFFFFF", padding: "28px 24px", display: "flex", flexDirection: "column", gap: 16 }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", opacity: 0.65 }}>
              {cfg.empresa_emisora || "Ensing"}
            </div>
            <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: "-0.02em", marginTop: 6 }}>
              {cfg.titulo}
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13, color: "#E4E4E7" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
              <Ico k="user" size={15} style={{ opacity: 0.8 }} />
              <span><strong>{cfg.vendedor_nombre || "Ejecutivo"}</strong></span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
              <Ico k="clock" size={15} style={{ opacity: 0.8 }} />
              <span>{cfg.duracion_min || 30} minutos</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
              <Ico k="calendar" size={15} style={{ opacity: 0.8 }} />
              <span>{step === "pick" ? (cfg.ubicacion || "Videollamada") : (confirmed?.platform?.label || selectedPlatform?.label || cfg.ubicacion || "Videollamada")}</span>
            </div>
          </div>

          {cfg.descripcion && (
            <div style={{ fontSize: 13, lineHeight: 1.55, color: "#A1A1AA", paddingTop: 12, borderTop: "1px solid rgba(255,255,255,0.12)" }}>
              {cfg.descripcion}
            </div>
          )}

          {selectedDay && selectedSlot && step !== "done" && (
            <div style={{ marginTop: "auto", padding: "12px 14px", borderRadius: 10, background: "rgba(255,255,255,0.08)", border: "1px solid rgba(255,255,255,0.15)" }}>
              <div style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: ".06em", opacity: 0.7 }}>Horario seleccionado</div>
              <div style={{ fontSize: 14, fontWeight: 700, marginTop: 3 }}>
                {selDayObj?.fullLabel} · {selectedSlot}
              </div>
            </div>
          )}
        </div>

        {/* COLUMNA DERECHA: SELECTOR / FORMULARIO / CONFIRMACIÓN */}
        <div style={{ padding: "26px 24px", display: "flex", flexDirection: "column", gap: 16 }}>
          {step === "done" && confirmed ? (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 12, padding: "18px 8px" }}>
              <div style={{ width: 52, height: 52, borderRadius: "50%", background: "#16A34A", color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <Ico k="check" size={28} />
              </div>
              <div style={{ fontSize: 20, fontWeight: 800, color: "#111111" }}>¡Cita Confirmada!</div>
              <div style={{ fontSize: 13.5, color: "#52525B", lineHeight: 1.5 }}>
                Gracias <strong>{confirmed.nombre}</strong>. Te esperamos el <strong>{confirmed.dayObj?.fullLabel || confirmed.day}</strong> a las <strong>{confirmed.slot}</strong> ({confirmed.dur} min) por <strong>{confirmedPlatLabel}</strong>.
              </div>

              {confirmed.waSent && (
                <div style={{ padding: "7px 12px", borderRadius: 99, background: "#F0FDF4", border: "1px solid #86EFAC", color: "#166534", fontSize: 12, fontWeight: 700 }}>
                  ✓ También enviamos tu confirmación y enlace a tu WhatsApp
                </div>
              )}

              {confirmed.calendarInvited && (
                <div style={{ padding: "6px 12px", borderRadius: 99, background: "#EFF6FF", border: "1px solid #BFDBFE", color: "#1D4ED8", fontSize: 12, fontWeight: 700 }}>
                  ✓ Invitación de calendario enviada a tu correo electrónico
                </div>
              )}

              {confirmedLink ? (
                <div style={{ width: "100%", padding: "14px 16px", borderRadius: 12, background: "#F8FAFC", border: "1.5px solid #111111", display: "flex", flexDirection: "column", gap: 10, textAlign: "left" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 11, fontWeight: 800, color: "#111111", textTransform: "uppercase", letterSpacing: ".06em" }}>
                      {/https?:\/\//i.test(confirmedLink) ? `Tu enlace de ${confirmedPlatLabel}` : `Detalle de ${confirmedPlatLabel}`}
                    </span>
                    <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 99, background: "#DCFCE7", color: "#166534" }}>
                      Listo para entrar
                    </span>
                  </div>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: "#3F3F46", wordBreak: "break-all", background: "#FFFFFF", padding: "8px 10px", borderRadius: 8, border: "1px solid #E4E4E7" }}>
                    {confirmedLink}
                  </div>
                  {/https?:\/\//i.test(confirmedLink) && (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <a
                        href={confirmedLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ flex: 1, minWidth: 160, padding: "10px 14px", borderRadius: 8, background: confirmed.platform?.color || "#111111", color: "#FFFFFF", fontSize: 13, fontWeight: 800, textDecoration: "none", textAlign: "center" }}
                      >
                        Unirse por {confirmedPlatLabel}
                      </a>
                      <button
                        type="button"
                        onClick={async () => {
                          try { await navigator.clipboard.writeText(confirmedLink); toast.success("Enlace copiado"); } catch (_) {}
                        }}
                        style={{ padding: "10px 14px", borderRadius: 8, border: "1px solid #D4D4D8", background: "#FFFFFF", color: "#111111", fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}
                      >
                        Copiar link
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div style={{ width: "100%", padding: "12px 14px", borderRadius: 10, background: "#FAFAFA", border: "1px solid #E4E4E7", fontSize: 12.5, color: "#52525B", lineHeight: 1.5 }}>
                  Tu asesor <strong>{cfg.vendedor_nombre || "comercial"}</strong> ya recibió tu reserva por <strong>{confirmedPlatLabel}</strong> y te enviará el enlace de conexión antes de la cita.
                </div>
              )}

              {/* UN SOLO BOTÓN DE RECORDATORIO EN CALENDARIO (claro: guarda recordatorio, el enlace ya viene arriba) */}
              {calendarEventPayload && (() => {
                const pId = confirmed.platform?.id || "meet";
                const icsFile = `cita_${confirmed.day}_${confirmed.slot.replace(":", "")}.ics`;
                const hasRealUrl = /^https?:\/\//i.test(confirmedLink);
                return (
                  <div style={{ width: "100%", display: "flex", flexDirection: "column", alignItems: "center", gap: 8, marginTop: 4 }}>
                    {pId === "teams" && hasRealUrl ? (
                      <a
                        href={buildOutlookCalendarUrl(calendarEventPayload)}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ width: "100%", padding: "11px 16px", borderRadius: 9, background: "#F4F4F5", color: "#111111", border: "1px solid #D4D4D8", fontSize: 13, fontWeight: 700, textDecoration: "none", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 7, boxSizing: "border-box" }}
                      >
                        <Ico k="calendar" size={14} /> Guardar recordatorio en Outlook / Teams
                      </a>
                    ) : pId === "zoom" ? (
                      <button
                        type="button"
                        onClick={() => {
                          downloadIcsCalendarFile({ ...calendarEventPayload, filename: icsFile });
                          toast.success("Recordatorio descargado (.ics) listo para Zoom / Apple / Outlook");
                        }}
                        style={{ width: "100%", padding: "11px 16px", borderRadius: 9, background: "#F4F4F5", color: "#111111", border: "1px solid #D4D4D8", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 7 }}
                      >
                        <Ico k="calendar" size={14} /> Descargar recordatorio de calendario (.ics)
                      </button>
                    ) : (
                      <a
                        href={buildGoogleCalendarUrl(calendarEventPayload)}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ width: "100%", padding: "11px 16px", borderRadius: 9, background: "#F4F4F5", color: "#111111", border: "1px solid #D4D4D8", fontSize: 13, fontWeight: 700, textDecoration: "none", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 7, boxSizing: "border-box" }}
                      >
                        <Ico k="calendar" size={14} /> Guardar recordatorio en Google Calendar
                      </a>
                    )}

                    <div style={{ fontSize: 11.5, color: "#71717A", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
                      <span>Guardar recordatorio en otro calendario:</span>
                      <a href={buildGoogleCalendarUrl(calendarEventPayload)} target="_blank" rel="noopener noreferrer" style={{ color: "#111111", fontWeight: 600, textDecoration: "underline" }}>Google</a>
                      <a href={buildOutlookCalendarUrl(calendarEventPayload)} target="_blank" rel="noopener noreferrer" style={{ color: "#111111", fontWeight: 600, textDecoration: "underline" }}>Outlook</a>
                      <button type="button" onClick={() => downloadIcsCalendarFile({ ...calendarEventPayload, filename: icsFile })} style={{ background: "none", border: "none", padding: 0, color: "#111111", fontWeight: 600, textDecoration: "underline", cursor: "pointer", fontFamily: "inherit", fontSize: 11.5 }}>Apple / Zoom (.ics)</button>
                    </div>
                  </div>
                );
              })()}

              {cfg.vendedor_telefono && (
                <a
                  href={`https://wa.me/${String(cfg.vendedor_telefono).replace(/\D/g, "")}?text=${encodeURIComponent(`Hola ${cfg.vendedor_nombre || ""}, acabo de agendar "${cfg.titulo}" para el ${confirmed.day} a las ${confirmed.slot}.`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ marginTop: 4, padding: "10px 18px", borderRadius: 8, background: "#16A34A", color: "#FFFFFF", fontSize: 13, fontWeight: 700, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  <Ico k="phone" size={14} /> Confirmar por WhatsApp
                </a>
              )}
            </div>
          ) : step === "form" ? (
            <form onSubmit={confirmarCita} style={{ display: "flex", flexDirection: "column", gap: 13 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div style={{ fontSize: 16, fontWeight: 800 }}>Completa tus datos</div>
                <button type="button" onClick={() => setStep("pick")} style={{ background: "none", border: "none", color: "#52525B", fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
                  ← Cambiar hora
                </button>
              </div>

              {enabledPlatforms.length > 1 && (
                <div>
                  <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#52525B", textTransform: "uppercase", marginBottom: 6 }}>
                    ¿Por qué plataforma prefieres la reunión? *
                  </label>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(125px, 1fr))", gap: 7 }}>
                    {enabledPlatforms.map(pl => {
                      const act = selectedPlatformId === pl.id;
                      return (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => setSelectedPlatformId(pl.id)}
                          style={{
                            padding: "9px 10px",
                            borderRadius: 8,
                            border: act ? "1.5px solid #111111" : "1px solid #D4D4D8",
                            background: act ? "#111111" : "#FFFFFF",
                            color: act ? "#FFFFFF" : "#111111",
                            fontSize: 12.5,
                            fontWeight: 700,
                            cursor: "pointer",
                            fontFamily: "inherit",
                            textAlign: "center"
                          }}
                        >
                          {pl.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#52525B", textTransform: "uppercase", marginBottom: 4 }}>Nombre completo *</label>
                <input
                  required
                  value={form.nombre}
                  onChange={e => setForm(p => ({ ...p, nombre: e.target.value }))}
                  placeholder="Tu nombre y apellido"
                  style={{ width: "100%", height: 42, borderRadius: 8, border: "1px solid #D4D4D8", padding: "0 12px", fontSize: 15, fontFamily: "inherit", boxSizing: "border-box" }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#52525B", textTransform: "uppercase", marginBottom: 4 }}>WhatsApp / Teléfono *</label>
                <input
                  required
                  value={form.telefono}
                  onChange={e => setForm(p => ({ ...p, telefono: e.target.value }))}
                  placeholder="+593 99 123 4567"
                  style={{ width: "100%", height: 42, borderRadius: 8, border: "1px solid #D4D4D8", padding: "0 12px", fontSize: 15, fontFamily: "inherit", boxSizing: "border-box" }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#52525B", textTransform: "uppercase", marginBottom: 4 }}>Correo electrónico</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={e => setForm(p => ({ ...p, email: e.target.value }))}
                  placeholder="tu@correo.com"
                  style={{ width: "100%", height: 42, borderRadius: 8, border: "1px solid #D4D4D8", padding: "0 12px", fontSize: 15, fontFamily: "inherit", boxSizing: "border-box" }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#52525B", textTransform: "uppercase", marginBottom: 4 }}>¿Sobre qué te gustaría conversar?</label>
                <textarea
                  rows={2}
                  value={form.notas}
                  onChange={e => setForm(p => ({ ...p, notas: e.target.value }))}
                  placeholder="Opcional..."
                  style={{ width: "100%", borderRadius: 8, border: "1px solid #D4D4D8", padding: "10px 12px", fontSize: 14, fontFamily: "inherit", boxSizing: "border-box", resize: "vertical" }}
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                style={{
                  marginTop: 4, width: "100%", height: 46, borderRadius: 10, border: "none",
                  background: "#111111", color: "#FFFFFF", fontSize: 14.5, fontWeight: 800,
                  cursor: saving ? "not-allowed" : "pointer", opacity: saving ? 0.65 : 1, fontFamily: "inherit"
                }}
              >
                {saving ? "Confirmando reserva..." : "Confirmar Cita"}
              </button>
            </form>
          ) : (
            <>
              <div>
                <div style={{ fontSize: 15, fontWeight: 800 }}>1. Elige un día</div>
                <div style={{ display: "flex", gap: 7, overflowX: "auto", padding: "10px 0 4px" }}>
                  {availableDays.map(d => {
                    const active = selectedDay === d.ymd;
                    return (
                      <button
                        key={d.ymd}
                        type="button"
                        onClick={() => { setSelectedDay(d.ymd); setSelectedSlot(""); }}
                        style={{
                          minWidth: 64, padding: "10px 8px", borderRadius: 10, cursor: "pointer", fontFamily: "inherit", flexShrink: 0,
                          border: active ? "1.5px solid #111111" : "1px solid #E4E4E7",
                          background: active ? "#111111" : "#FAFAFA",
                          color: active ? "#FFFFFF" : "#09090B",
                          display: "flex", flexDirection: "column", alignItems: "center", gap: 2
                        }}
                      >
                        <span style={{ fontSize: 10.5, fontWeight: 600, opacity: 0.75 }}>{d.dow}</span>
                        <span style={{ fontSize: 17, fontWeight: 800 }}>{d.dayNum}</span>
                        <span style={{ fontSize: 10, opacity: 0.7 }}>{d.month}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 8 }}>
                  2. Horarios disponibles {selDayObj ? `(${selDayObj.fullLabel})` : ""}
                </div>
                {slotsForDay.length === 0 ? (
                  <div style={{ padding: 18, borderRadius: 10, background: "#FAFAFA", border: "1px solid #E4E4E7", fontSize: 13, color: "#71717A", textAlign: "center" }}>
                    No quedan horarios libres para este día. Prueba seleccionando otra fecha.
                  </div>
                ) : (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(84px, 1fr))", gap: 8, maxHeight: 230, overflowY: "auto", paddingRight: 4 }}>
                    {slotsForDay.map(slot => {
                      const active = selectedSlot === slot;
                      return (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => setSelectedSlot(slot)}
                          style={{
                            padding: "10px 6px", borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
                            border: active ? "1.5px solid #111111" : "1px solid #D4D4D8",
                            background: active ? "#111111" : "#FFFFFF",
                            color: active ? "#FFFFFF" : "#111111",
                            fontVariantNumeric: "tabular-nums"
                          }}
                        >
                          {slot}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={!selectedSlot}
                onClick={() => setStep("form")}
                style={{
                  marginTop: "auto", width: "100%", height: 46, borderRadius: 10, border: "none",
                  background: "#111111", color: "#FFFFFF", fontSize: 14.5, fontWeight: 800,
                  cursor: selectedSlot ? "pointer" : "not-allowed", opacity: selectedSlot ? 1 : 0.45, fontFamily: "inherit"
                }}
              >
                Continuar con {selectedSlot || "horario"} →
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

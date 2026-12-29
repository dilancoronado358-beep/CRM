import { useState, useMemo } from "react";
import { format, addMonths, subMonths, startOfMonth, endOfMonth, startOfWeek, endOfWeek, isSameMonth, isSameDay, addDays } from "date-fns";
import { es } from "date-fns/locale";
import { T } from "../theme";
import { money, uid, fdate, getApiUrl } from "../utils";
import { Btn, Inp, Sel, Campo, Modal, Tarjeta, EncabezadoSeccion, Ico } from "../components/ui";
import { sileo as toast } from "../utils/sileo";
import { getNotificationSupportInfo, requestBrowserNotificationPermission, saveReminderPrefs } from "../utils/reminderNotifications";
import { getAccessibleWhatsAppAccounts } from "../utils/whatsappAccess";
import {
  DEFAULT_MEETING_PLATFORMS,
  mergePlatformsWithDefaults,
  buildGoogleCalendarUrl,
  buildTeamsCalendarUrl,
  downloadIcsCalendarFile
} from "../utils/calendarLinks";

const pad2 = (n) => String(n).padStart(2, "0");
const defaultDateTimeLocal = () => {
  const d = new Date(Date.now() + 3600 * 1000);
  d.setMinutes(0, 0, 0);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:00`;
};

export const Calendario = ({ db, setDb, guardarEnSupa, eliminarDeSupa, setModulo }) => {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [showNuevaCita, setShowNuevaCita] = useState(false);
  const [savingCita, setSavingCita] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [cancellingEv, setCancellingEv] = useState(false);

  const waAccs = useMemo(
    () => getAccessibleWhatsAppAccounts(db.whatsapp_accounts, db.usuario),
    [db.whatsapp_accounts, db.usuario]
  );
  const hasAzureAccount = useMemo(() => (db.email_accounts || []).some(a => a && a.provider === "azure"), [db.email_accounts]);
  const hasGoogleAccount = useMemo(() => (db.email_accounts || []).some(a => a && a.provider === "google"), [db.email_accounts]);
  const orgActual = (db.organizacion || []).find(o => o.id === db.usuario?.org_id);
  const orgName = orgActual?.nombre || db.empresaConfigs?.nombre || "Ensing";

  // Buscar enlaces fijos guardados en la primera Agenda de Citas para autocompletar por plataforma
  const savedPlatformUrls = useMemo(() => {
    const firstBk = (db.booking_links || [])[0];
    const merged = mergePlatformsWithDefaults(firstBk?.plataformas, firstBk?.link_reunion || "");
    const map = {};
    merged.forEach(p => { map[p.id] = p.url || ""; });
    return map;
  }, [db.booking_links]);

  const makeDefaultCita = (prefillDate = "") => {
    const activeWa = waAccs.find(a => a.estado === "conectado" || a.ready) || waAccs[0];
    return {
      tipo: "reunion",
      titulo: "",
      fecha: prefillDate || defaultDateTimeLocal(),
      duracion: 30,
      plataforma: hasAzureAccount ? "teams" : "meet",
      enlace: savedPlatformUrls[hasAzureAccount ? "teams" : "meet"] || "",
      contactoId: "",
      dealId: "",
      clienteNombre: "",
      clienteTelefono: "",
      clienteEmail: "",
      enviarWhatsApp: true,
      waAccountId: activeWa?.id || "",
      notas: ""
    };
  };

  const [fCita, setFCita] = useState(() => makeDefaultCita());

  const abrirNuevaCita = (prefillDate = "") => {
    setFCita(makeDefaultCita(prefillDate));
    setShowNuevaCita(true);
  };

  const onChangePlataforma = (platId) => {
    setFCita(p => ({
      ...p,
      plataforma: platId,
      tipo: platId === "llamada" ? "llamada" : "reunion",
      enlace: savedPlatformUrls[platId] || ""
    }));
  };

  const onSelectContacto = (contactoId) => {
    const c = (db.contactos || []).find(x => x.id === contactoId);
    setFCita(p => ({
      ...p,
      contactoId,
      clienteNombre: c?.nombre || p.clienteNombre,
      clienteTelefono: c?.telefono || p.clienteTelefono,
      clienteEmail: c?.email || p.clienteEmail
    }));
  };

  const onSelectDeal = (dealId) => {
    const d = (db.deals || []).find(x => x.id === dealId);
    const c = d ? (db.contactos || []).find(x => x.id === d.contacto_id) : null;
    setFCita(p => ({
      ...p,
      dealId,
      titulo: p.titulo.trim() ? p.titulo : (d?.titulo ? `Reunión: ${d.titulo}` : p.titulo),
      contactoId: c?.id || p.contactoId,
      clienteNombre: c?.nombre || p.clienteNombre,
      clienteTelefono: c?.telefono || p.clienteTelefono,
      clienteEmail: c?.email || p.clienteEmail
    }));
  };

  const guardarCita = async () => {
    if (!fCita.titulo.trim() || !fCita.fecha) return;
    setSavingCita(true);
    try {
      const platObj = DEFAULT_MEETING_PLATFORMS.find(p => p.id === fCita.plataforma) || DEFAULT_MEETING_PLATFORMS[0];
      const platLabel = platObj.label;
      const platShort = platObj.short;
      let meetingUrl = String(fCita.enlace || "").trim();
      let liveCreated = false;
      const apiUrl = String(getApiUrl(db) || "").replace(/\/$/, "");

      // 1. Generar enlace real automático si es Teams / Meet / Zoom y el servidor está disponible
      if (apiUrl && ["teams", "meet", "zoom"].includes(fCita.plataforma) && !meetingUrl) {
        try {
          const ctrl = new AbortController();
          const tOut = setTimeout(() => ctrl.abort(), 6500);
          const mRes = await fetch(`${apiUrl}/api/meetings/create`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              org_id: db.usuario?.org_id,
              user_id: db.usuario?.id,
              platform: fCita.plataforma,
              title: fCita.titulo.trim(),
              startIso: fCita.fecha,
              durationMin: Number(fCita.duracion) || 30,
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Guayaquil",
              clientName: fCita.clienteNombre || "",
              clientEmail: fCita.clienteEmail || "",
              description: fCita.notas || "",
              fallbackUrl: meetingUrl
            }),
            signal: ctrl.signal
          });
          clearTimeout(tOut);
          const mJson = await mRes.json().catch(() => ({}));
          if (mRes.ok && mJson.joinUrl) {
            meetingUrl = String(mJson.joinUrl).trim();
            liveCreated = Boolean(mJson.createdLive);
          }
        } catch (_) {}
      }

      const notasParts = [
        `Plataforma: ${platLabel}`,
        meetingUrl ? `Enlace: ${meetingUrl}` : "",
        fCita.clienteNombre ? `Cliente: ${fCita.clienteNombre}` : "",
        fCita.clienteTelefono ? `Tel: ${fCita.clienteTelefono}` : "",
        fCita.clienteEmail ? `Email: ${fCita.clienteEmail}` : "",
        fCita.notas.trim() ? `Notas: ${fCita.notas.trim()}` : ""
      ].filter(Boolean);

      const nueva = {
        id: "a" + uid(),
        tipo: fCita.plataforma === "llamada" ? "llamada" : "reunion",
        titulo: `${fCita.titulo.trim()} (${platShort})`,
        fecha: fCita.fecha,
        duracion: Number(fCita.duracion) || 30,
        contacto_id: fCita.contactoId || null,
        deal_id: fCita.dealId || null,
        responsable: db.usuario?.name || "",
        notas: notasParts.join(" · "),
        hecho: false,
        creado: new Date().toISOString()
      };

      if (setDb) setDb(d => ({ ...d, actividades: [nueva, ...(d.actividades || [])] }));
      if (guardarEnSupa) await guardarEnSupa("actividades", nueva);

      // 2. Enviar invitación por WhatsApp al cliente si está marcado y hay teléfono
      let waSent = false;
      const cleanPhone = String(fCita.clienteTelefono || "").trim();
      if (fCita.enviarWhatsApp && cleanPhone) {
        const fechaTxt = `${fdate(fCita.fecha)} a las ${String(fCita.fecha).slice(11, 16)}`;
        const isHttp = /^https?:\/\//i.test(meetingUrl);
        const waMsg = [
          `¡Hola${fCita.clienteNombre ? ` ${fCita.clienteNombre}` : ""}! ✅ Te confirmo nuestra reunión *${fCita.titulo.trim()}*.`,
          "",
          `📅 *Fecha y hora:* ${fechaTxt} (${Number(fCita.duracion) || 30} min)`,
          `📍 *Plataforma:* ${platLabel}`,
          meetingUrl ? (isHttp ? `🔗 *Enlace de reunión:* ${meetingUrl}` : `📌 *Detalle:* ${meetingUrl}`) : "",
          "",
          `Te atenderá *${db.usuario?.name || "nuestro equipo"}* (${orgName}). ¡Nos vemos!`
        ].filter((line, idx, arr) => !(line === "" && arr[idx - 1] === "")).join("\n");

        const chosenAcc = waAccs.find(a => String(a.id) === String(fCita.waAccountId)) || waAccs[0];
        if (chosenAcc && apiUrl) {
          try {
            const r = await fetch(`${apiUrl}/api/whatsapp/send`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                accountId: chosenAcc.id,
                phone: cleanPhone,
                text: waMsg,
                dealId: fCita.dealId || null,
                org_id: db.usuario?.org_id
              })
            });
            const j = await r.json().catch(() => ({}));
            if (r.ok && j.ok) waSent = true;
          } catch (_) {}
        }
        if (!waSent) {
          const digits = cleanPhone.replace(/\D/g, "");
          if (digits) window.open(`https://wa.me/${digits}?text=${encodeURIComponent(waMsg)}`, "_blank", "noopener,noreferrer");
        }
      }

      const info = getNotificationSupportInfo();
      if (info.supported && info.permission === "default") {
        const perm = await requestBrowserNotificationPermission();
        if (perm.ok) saveReminderPrefs(db.usuario, { pushNotif: true, soundEnabled: true });
      }

      const extraMsg = [
        liveCreated ? `Enlace ${platShort} creado` : "",
        waSent ? "WhatsApp enviado" : ""
      ].filter(Boolean).join(" · ");

      toast.success(extraMsg ? `Cita programada (${extraMsg})` : "Cita y recordatorio programados");
      setShowNuevaCita(false);
      setFCita(makeDefaultCita());
    } finally {
      setSavingCita(false);
    }
  };

  const cancelarActividad = async (act) => {
    if (!act || !eliminarDeSupa) return;
    setCancellingEv(true);
    try {
      const res = await eliminarDeSupa("actividades", act.id);
      if (!res?.error) {
        toast.success("Cita cancelada y horario liberado");
        setSelectedEvent(null);
      }
    } finally {
      setCancellingEv(false);
    }
  };

  const nextMonth = () => setCurrentDate(addMonths(currentDate, 1));
  const prevMonth = () => setCurrentDate(subMonths(currentDate, 1));
  const today = () => setCurrentDate(new Date());

  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(monthStart);
  const startDate = startOfWeek(monthStart, { weekStartsOn: 1 });
  const endDate = endOfWeek(monthEnd, { weekStartsOn: 1 });

  const dateFormat = "MMMM yyyy";
  const days = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

  const getEventosDelDia = (dia) => {
    const evts = [];
    db.tareas?.forEach(t => {
      if (t.vencimiento && isSameDay(new Date(t.vencimiento), dia)) {
        evts.push({ id: t.id, tipo: "tarea", titulo: t.titulo, color: T.amber, icono: "check", raw: t });
      }
    });
    db.actividades?.forEach(a => {
      if (a.fecha && isSameDay(new Date(a.fecha), dia)) {
        evts.push({ id: a.id, tipo: "act", titulo: a.titulo, color: T.teal, icono: "calendar", raw: a });
      }
    });
    db.deals?.forEach(d => {
      const cierre = d.fecha_cierre || d.fechaCierre;
      if (cierre && isSameDay(new Date(cierre), dia)) {
        evts.push({ id: d.id, tipo: "deal", titulo: `Cierre: ${d.titulo}`, color: T.green, icono: "dollar", extra: money(d.valor), raw: d });
      }
    });
    return evts;
  };

  const dayRows = [];
  let rowDays = [];
  let day = startDate;

  while (day <= endDate) {
    for (let i = 0; i < 7; i++) {
      const formatedDate = format(day, "d");
      const cloneDay = day;
      const esHoy = isSameDay(day, new Date());
      const esMesAct = isSameMonth(day, monthStart);
      const evts = getEventosDelDia(day);
      const dayYmd = `${cloneDay.getFullYear()}-${pad2(cloneDay.getMonth() + 1)}-${pad2(cloneDay.getDate())}T10:00`;

      rowDays.push(
        <div key={cloneDay.toISOString()} style={{
          minHeight: 120,
          background: esMesAct ? T.bg1 : T.bg2,
          borderRight: `1px solid ${T.borderHi}`,
          borderBottom: `1px solid ${T.borderHi}`,
          padding: 8,
          opacity: esMesAct ? 1 : 0.45
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <span style={{
              fontWeight: esHoy ? 800 : 700,
              color: esHoy ? T.btnText : T.whiteOff,
              background: esHoy ? T.teal : "transparent",
              width: 24, height: 24, borderRadius: "50%",
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: 13
            }}>{formatedDate}</span>
            {esMesAct && (
              <button
                type="button"
                title="Agendar cita este día"
                onClick={() => abrirNuevaCita(dayYmd)}
                style={{ width: 20, height: 20, borderRadius: 5, border: "none", background: "transparent", color: T.whiteFade, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 700 }}
                onMouseEnter={e => { e.currentTarget.style.background = T.bg2; e.currentTarget.style.color = T.white; }}
                onMouseLeave={e => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = T.whiteFade; }}
              >
                +
              </button>
            )}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 88, overflowY: "auto" }}>
            {evts.slice(0, 4).map((ev, idx) => (
              <div
                key={idx}
                onClick={() => { if (ev.tipo === "act") setSelectedEvent(ev.raw); }}
                style={{
                  background: ev.color.startsWith("#") ? ev.color + "18" : T.bg2,
                  borderLeft: `3px solid ${ev.color}`,
                  padding: "4px 8px",
                  borderRadius: 4,
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 11,
                  color: T.white,
                  cursor: ev.tipo === "act" ? "pointer" : "default"
                }}
              >
                <Ico k={ev.icono} size={10} style={{ color: ev.color, flexShrink: 0 }} />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1, fontWeight: 600 }}>{ev.titulo}</span>
              </div>
            ))}
            {evts.length > 4 && <div style={{ fontSize: 10, color: T.whiteDim, textAlign: "center", fontWeight: 700 }}>+{evts.length - 4} más</div>}
          </div>
        </div>
      );
      day = addDays(day, 1);
    }
    dayRows.push(<div key={day.toISOString()} style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)" }}>{rowDays}</div>);
    rowDays = [];
  }

  const selectedPlatDef = DEFAULT_MEETING_PLATFORMS.find(p => p.id === fCita.plataforma) || DEFAULT_MEETING_PLATFORMS[0];
  const autoMeetHint = fCita.plataforma === "teams" && hasAzureAccount
    ? "Si lo dejas vacío, crearemos el link de Teams automáticamente con tu Microsoft 365."
    : fCita.plataforma === "meet" && hasGoogleAccount
      ? "Si lo dejas vacío, crearemos el link de Google Meet automáticamente con tu Gmail."
      : "";

  // Extraer metadatos del evento seleccionado
  const selNotes = String(selectedEvent?.notas || "");
  const selPlat = (selNotes.match(/Plataforma:\s*([^·\n]+)/i)?.[1] || "").trim();
  const selLink = (selNotes.match(/Enlace:\s*([^·\n]+)/i)?.[1] || "").trim();
  const selEvPayload = selectedEvent ? {
    title: selectedEvent.titulo,
    startIso: selectedEvent.fecha,
    durationMin: selectedEvent.duracion || 30,
    description: selNotes,
    location: selLink || selPlat
  } : null;

  return (
    <div>
      <EncabezadoSeccion title="Calendario Global" sub="Actividades, reuniones con enlace y cierres de deals proyectados"
        actions={
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: 15, fontWeight: 800, color: T.teal, textTransform: "capitalize", marginRight: 6 }}>
              {format(currentDate, dateFormat, { locale: es })}
            </span>
            <div style={{ display: "flex", background: T.bg1, border: `1px solid ${T.borderHi}`, borderRadius: 8, overflow: "hidden" }}>
              <button onClick={today} style={{ padding: "6px 14px", border: "none", background: "transparent", cursor: "pointer", fontWeight: 700, fontSize: 12.5, borderRight: `1px solid ${T.borderHi}`, color: T.whiteDim, fontFamily: "inherit" }}>Hoy</button>
              <button onClick={prevMonth} title="Mes anterior" style={{ padding: "6px 12px", border: "none", background: "transparent", cursor: "pointer", borderRight: `1px solid ${T.borderHi}`, color: T.whiteOff, fontSize: 14, fontWeight: 700, fontFamily: "inherit" }}>‹</button>
              <button onClick={nextMonth} title="Mes siguiente" style={{ padding: "6px 12px", border: "none", background: "transparent", cursor: "pointer", color: T.whiteOff, fontSize: 14, fontWeight: 700, fontFamily: "inherit" }}>›</button>
            </div>
            {setModulo && (
              <Btn variant="secundario" onClick={() => setModulo("agenda_citas")}>
                <Ico k="link" size={14} /> Agenda Online
              </Btn>
            )}
            <Btn variant="secundario" onClick={async () => {
              const acc = db.email_accounts?.find(a => a.active);
              if (!acc) return toast.error("Conecta tu cuenta en Configuración primero.");
              try {
                const { sb: supabase } = await import("../hooks/useSupaState");
                await supabase.from("email_accounts").update({ last_sync: new Date().toISOString() }).eq("id", acc.id);
                toast.success("Solicitud de sincronización enviada.");
              } catch (e) { toast.error("Error al sincronizar: " + e.message); }
            }}><Ico k="refresh" size={14} /> Sincronizar</Btn>
            <Btn onClick={() => abrirNuevaCita()}><Ico k="plus" size={14} /> Nueva Cita</Btn>
          </div>
        }
      />

      {/* MODAL NUEVA CITA MULTI-PLATAFORMA (IGUAL DE COMPLETO QUE AGENDA DE CITAS) */}
      <Modal open={showNuevaCita} onClose={() => { if (!savingCita) setShowNuevaCita(false); }} title="Programar Nueva Cita" width={560}>
        <div style={{ display: "flex", flexDirection: "column", gap: 13 }}>
          <Campo label="Título de la reunión *">
            <Inp value={fCita.titulo} onChange={e => setFCita(p => ({ ...p, titulo: e.target.value }))} placeholder="Ej: Sesión de Asesoría / Demo de Sistema..." />
          </Campo>

          {/* SELECTOR DE PLATAFORMA */}
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", marginBottom: 6 }}>
              Plataforma de la reunión *
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(115px, 1fr))", gap: 6 }}>
              {DEFAULT_MEETING_PLATFORMS.map(pl => {
                const active = fCita.plataforma === pl.id;
                return (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => onChangePlataforma(pl.id)}
                    style={{
                      padding: "8px 8px",
                      borderRadius: 7,
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: "pointer",
                      fontFamily: "inherit",
                      background: active ? T.teal : T.bg0,
                      color: active ? T.btnText : T.whiteOff,
                      border: `1px solid ${active ? T.teal : T.borderHi}`
                    }}
                  >
                    {pl.label}
                  </button>
                );
              })}
            </div>
          </div>

          <Campo label={`Enlace o ubicación (${selectedPlatDef.label})`}>
            <Inp
              value={fCita.enlace}
              onChange={e => setFCita(p => ({ ...p, enlace: e.target.value }))}
              placeholder={selectedPlatDef.placeholder}
            />
            {autoMeetHint && (
              <div style={{ fontSize: 11, color: T.green, marginTop: 4, fontWeight: 600 }}>
                ⚡ {autoMeetHint}
              </div>
            )}
          </Campo>

          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 10 }}>
            <Campo label="Fecha y hora *">
              <Inp type="datetime-local" value={fCita.fecha} onChange={e => setFCita(p => ({ ...p, fecha: e.target.value }))} />
            </Campo>
            <Campo label="Duración">
              <Sel value={fCita.duracion} onChange={e => setFCita(p => ({ ...p, duracion: Number(e.target.value) }))}>
                <option value={15}>15 minutos</option>
                <option value={30}>30 minutos</option>
                <option value={45}>45 minutos</option>
                <option value={60}>60 minutos</option>
                <option value={90}>90 minutos</option>
              </Sel>
            </Campo>
          </div>

          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Contacto">
              <Sel value={fCita.contactoId} onChange={e => onSelectContacto(e.target.value)}>
                <option value="">— Seleccionar contacto —</option>
                {(db.contactos || []).map(c => <option key={c.id} value={c.id}>{c.nombre} {c.telefono ? `(${c.telefono})` : ""}</option>)}
              </Sel>
            </Campo>
            <Campo label="Negocio / Deal">
              <Sel value={fCita.dealId} onChange={e => onSelectDeal(e.target.value)}>
                <option value="">— Ninguno —</option>
                {(db.deals || []).map(d => <option key={d.id} value={d.id}>{d.titulo}</option>)}
              </Sel>
            </Campo>
          </div>

          {/* ENVÍO DE INVITACIÓN POR WHATSAPP */}
          <div style={{ padding: 12, borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 10 }}>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, fontWeight: 700, color: T.white, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={Boolean(fCita.enviarWhatsApp)}
                onChange={e => setFCita(p => ({ ...p, enviarWhatsApp: e.target.checked }))}
              />
              Enviar confirmación y enlace de reunión por WhatsApp al cliente
            </label>
            {fCita.enviarWhatsApp && (
              <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: waAccs.length > 0 ? "1fr 1fr" : "1fr", gap: 8 }}>
                <Campo label="WhatsApp del cliente">
                  <Inp value={fCita.clienteTelefono} onChange={e => setFCita(p => ({ ...p, clienteTelefono: e.target.value }))} placeholder="+593 99 123 4567" />
                </Campo>
                {waAccs.length > 0 && (
                  <Campo label="Enviar desde línea">
                    <Sel value={fCita.waAccountId} onChange={e => setFCita(p => ({ ...p, waAccountId: e.target.value }))}>
                      {waAccs.map(acc => <option key={acc.id} value={acc.id}>{acc.nombre || acc.phone || acc.id}</option>)}
                    </Sel>
                  </Campo>
                )}
              </div>
            )}
          </div>

          <Campo label="Notas">
            <Inp rows={2} value={fCita.notas} onChange={e => setFCita(p => ({ ...p, notas: e.target.value }))} placeholder="Temas a tratar o detalles..." />
          </Campo>

          <div style={{ fontSize: 11.5, color: T.whiteDim, display: "flex", alignItems: "center", gap: 6 }}>
            <Ico k="bell" size={12} /> Te avisaremos con notificación y sonido antes y a la hora de la cita.
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" onClick={() => setShowNuevaCita(false)} disabled={savingCita}>Cancelar</Btn>
            <Btn onClick={guardarCita} disabled={savingCita || !fCita.titulo.trim() || !fCita.fecha}>
              {savingCita ? "Creando cita..." : "Programar Cita"}
            </Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL DETALLE Y CANCELACIÓN DE CITA AL HACER CLIC EN EL CALENDARIO */}
      <Modal open={Boolean(selectedEvent)} onClose={() => { if (!cancellingEv) setSelectedEvent(null); }} title="Detalle de la Cita" width={460}>
        {selectedEvent && (
          <div style={{ display: "flex", flexDirection: "column", gap: 13 }}>
            <div style={{ padding: "12px 14px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}` }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: T.white }}>{selectedEvent.titulo}</div>
              <div style={{ fontSize: 12.5, color: T.whiteDim, marginTop: 4 }}>
                {fdate(selectedEvent.fecha)} {String(selectedEvent.fecha || "").includes("T") ? `· ${String(selectedEvent.fecha).slice(11, 16)}` : ""} · {selectedEvent.duracion || 30} min
              </div>
              {selPlat && (
                <div style={{ fontSize: 12, color: T.whiteOff, marginTop: 4 }}>
                  <strong>Plataforma:</strong> {selPlat}
                </div>
              )}
              {selLink && (
                <div style={{ marginTop: 8, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  {/^https?:\/\//i.test(selLink) ? (
                    <a href={selLink} target="_blank" rel="noopener noreferrer" style={{ padding: "6px 12px", borderRadius: 6, background: T.teal, color: T.btnText, fontSize: 12, fontWeight: 700, textDecoration: "none" }}>
                      Unirse a la reunión
                    </a>
                  ) : (
                    <span style={{ fontSize: 12, color: T.white }}>{selLink}</span>
                  )}
                </div>
              )}
            </div>

            {selectedEvent.notas && (
              <div style={{ fontSize: 12, color: T.whiteDim, lineHeight: 1.5 }}>{selectedEvent.notas}</div>
            )}

            {selEvPayload && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <a href={buildGoogleCalendarUrl(selEvPayload)} target="_blank" rel="noopener noreferrer" style={{ padding: "6px 10px", borderRadius: 6, border: `1px solid ${T.borderHi}`, background: T.bg0, color: T.white, fontSize: 11.5, fontWeight: 600, textDecoration: "none" }}>Google Calendar</a>
                <a href={buildTeamsCalendarUrl(selEvPayload)} target="_blank" rel="noopener noreferrer" style={{ padding: "6px 10px", borderRadius: 6, border: `1px solid ${T.borderHi}`, background: T.bg0, color: T.white, fontSize: 11.5, fontWeight: 600, textDecoration: "none" }}>Microsoft Teams</a>
                <button type="button" onClick={() => { downloadIcsCalendarFile({ ...selEvPayload, filename: `cita_${String(selectedEvent.fecha).slice(0, 10)}.ics` }); toast.success("Archivo .ics descargado"); }} style={{ padding: "6px 10px", borderRadius: 6, border: `1px solid ${T.borderHi}`, background: T.bg0, color: T.white, fontSize: 11.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Zoom (.ics)</button>
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
              {eliminarDeSupa ? (
                <Btn variant="peligro" size="sm" onClick={() => cancelarActividad(selectedEvent)} disabled={cancellingEv}>
                  <Ico k="x" size={12} /> {cancellingEv ? "Cancelando..." : "Cancelar Cita"}
                </Btn>
              ) : <div />}
              <Btn variant="secundario" size="sm" onClick={() => setSelectedEvent(null)}>Cerrar</Btn>
            </div>
          </div>
        )}
      </Modal>

      <Tarjeta className="crm-scroll-x" style={{ padding: 0 }}>
        <div style={{ minWidth: 640 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", background: T.bg2, borderBottom: `1px solid ${T.border}` }}>
            {days.map(d => (
              <div key={d} style={{ padding: "12px 0", textAlign: "center", fontSize: 12, fontWeight: 800, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em", borderRight: `1px solid ${T.borderHi}` }}>
                {d}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            {dayRows}
          </div>
        </div>
      </Tarjeta>
    </div>
  );
};

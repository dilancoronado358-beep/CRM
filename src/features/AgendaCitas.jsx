import { useState, useMemo } from "react";
import { T } from "../theme";
import { uid, fdate, getApiUrl } from "../utils";
import { Btn, Inp, Sel, Campo, Modal, Tarjeta, EncabezadoSeccion, Ico, Vacio } from "../components/ui";
import { sileo } from "../utils/sileo";
import { getAccessibleWhatsAppAccounts } from "../utils/whatsappAccess";
import { useIsMobile } from "../hooks/useIsMobile";
import {
  buildGoogleCalendarUrl,
  buildTeamsCalendarUrl,
  downloadIcsCalendarFile,
  mergePlatformsWithDefaults,
  getEnabledMeetingPlatforms
} from "../utils/calendarLinks";

const DIAS_SEMANA = [
  { id: 1, short: "Lun", label: "Lunes" },
  { id: 2, short: "Mar", label: "Martes" },
  { id: 3, short: "Mié", label: "Miércoles" },
  { id: 4, short: "Jue", label: "Jueves" },
  { id: 5, short: "Vie", label: "Viernes" },
  { id: 6, short: "Sáb", label: "Sábado" },
  { id: 0, short: "Dom", label: "Domingo" }
];

const slugify = (txt) =>
  String(txt || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 42);

export const buildBookingLink = (slug) => {
  if (typeof window === "undefined") return `#/agendar/${slug}`;
  return `${window.location.origin}${window.location.pathname}#/agendar/${slug}`;
};

export const AgendaCitas = ({ db, guardarEnSupa, eliminarDeSupa, setModulo }) => {
  const isMobile = useIsMobile(820);
  const [showModal, setShowModal] = useState(false);
  const [editId, setEditId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [waModal, setWaModal] = useState(null);
  const [sendingWa, setSendingWa] = useState(false);
  const [cancelModal, setCancelModal] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  const pipelines = db.pipelines || [];
  const defaultPl = pipelines[0] || null;
  const orgActual = (db.organizacion || []).find(o => o.id === db.usuario?.org_id);
  const orgName = orgActual?.nombre || db.empresaConfigs?.nombre || "Ensing CRM";

  const waAccs = useMemo(
    () => getAccessibleWhatsAppAccounts(db.whatsapp_accounts, db.usuario),
    [db.whatsapp_accounts, db.usuario]
  );
  const hasAzureAccount = useMemo(() => (db.email_accounts || []).some(a => a && a.provider === "azure"), [db.email_accounts]);
  const hasGoogleAccount = useMemo(() => (db.email_accounts || []).some(a => a && a.provider === "google"), [db.email_accounts]);

  const makeDefaultForm = () => {
    const firstName = slugify((db.usuario?.name || "asesoria").split(" ")[0]);
    const activeWa = waAccs.find(a => a.estado === "conectado" || a.ready) || waAccs[0];
    return {
      titulo: "Sesión de Asesoría Comercial",
      slug: `${firstName || "cita"}-${Math.floor(100 + Math.random() * 899)}`,
      descripcion: "Agenda una reunión breve para conocer tus necesidades y prepararte una propuesta a medida.",
      duracion_min: 30,
      buffer_min: 15,
      dias_activos: [1, 2, 3, 4, 5],
      hora_inicio: "09:00",
      hora_fin: "18:00",
      ubicacion: "Videollamada (Meet / Teams / Zoom)",
      link_reunion: "",
      plataformas: mergePlatformsWithDefaults(null, ""),
      auto_whatsapp_confirm: true,
      wa_account_id: activeWa?.id || "",
      pipeline_id: defaultPl?.id || "",
      etapa_id: defaultPl?.etapas?.[0]?.id || "",
      vendedor_id: db.usuario?.id || "",
      vendedor_nombre: db.usuario?.name || "Ejecutivo",
      vendedor_telefono: db.usuario?.telefono || "",
      activo: true
    };
  };

  const [form, setForm] = useState(makeDefaultForm);

  const bookingLinks = useMemo(
    () => (db.booking_links || []).slice().sort((a, b) => new Date(b.creado || 0) - new Date(a.creado || 0)),
    [db.booking_links]
  );

  const onlineBookings = useMemo(() => {
    const now = Date.now() - 86400000;
    return (db.actividades || [])
      .filter(a => a && /Agenda Online|Reserva Online/i.test(String(a.notas || "") + " " + String(a.titulo || "")))
      .filter(a => !a.fecha || new Date(a.fecha).getTime() >= now)
      .sort((a, b) => new Date(a.fecha || 0) - new Date(b.fecha || 0));
  }, [db.actividades]);

  const selectedPipeline = pipelines.find(p => p.id === form.pipeline_id) || defaultPl;

  const abrirCrear = () => {
    setEditId(null);
    setForm(makeDefaultForm());
    setShowModal(true);
  };

  const abrirEditar = (bk) => {
    setEditId(bk.id);
    const activeWa = waAccs.find(a => a.estado === "conectado" || a.ready) || waAccs[0];
    setForm({
      titulo: bk.titulo || "",
      slug: bk.slug || "",
      descripcion: bk.descripcion || "",
      duracion_min: Number(bk.duracion_min) || 30,
      buffer_min: Number(bk.buffer_min) || 15,
      dias_activos: Array.isArray(bk.dias_activos) ? bk.dias_activos : [1, 2, 3, 4, 5],
      hora_inicio: bk.hora_inicio || "09:00",
      hora_fin: bk.hora_fin || "18:00",
      ubicacion: bk.ubicacion || "Videollamada",
      link_reunion: bk.link_reunion || "",
      plataformas: mergePlatformsWithDefaults(bk.plataformas, bk.link_reunion || ""),
      auto_whatsapp_confirm: bk.auto_whatsapp_confirm !== false,
      wa_account_id: bk.wa_account_id || activeWa?.id || "",
      pipeline_id: bk.pipeline_id || defaultPl?.id || "",
      etapa_id: bk.etapa_id || defaultPl?.etapas?.[0]?.id || "",
      vendedor_id: bk.vendedor_id || db.usuario?.id || "",
      vendedor_nombre: bk.vendedor_nombre || db.usuario?.name || "Ejecutivo",
      vendedor_telefono: bk.vendedor_telefono || "",
      activo: bk.activo !== false
    });
    setShowModal(true);
  };

  const updatePlataforma = (platId, patch) => {
    setForm(p => {
      const next = (p.plataformas || []).map(pl => pl.id === platId ? { ...pl, ...patch } : pl);
      // Asegurar al menos una plataforma habilitada
      if (!next.some(pl => pl.enabled)) return p;
      return { ...p, plataformas: next };
    });
  };

  const toggleDia = (dayId) => {
    setForm(p => {
      const has = p.dias_activos.includes(dayId);
      const next = has ? p.dias_activos.filter(d => d !== dayId) : [...p.dias_activos, dayId];
      return { ...p, dias_activos: next.length > 0 ? next : p.dias_activos };
    });
  };

  const guardarAgenda = async () => {
    if (!form.titulo.trim()) return sileo.error("Escribe un título para tu agenda.");
    const cleanSlug = slugify(form.slug || form.titulo);
    if (!cleanSlug) return sileo.error("Escribe un enlace corto válido.");
    if (form.hora_inicio >= form.hora_fin) return sileo.error("La hora de fin debe ser mayor a la hora de inicio.");

    const dup = bookingLinks.find(b => b.slug === cleanSlug && b.id !== editId);
    if (dup) return sileo.error("Ya tienes otra agenda con ese enlace. Usa otro nombre corto.");

    setSaving(true);
    try {
      const existing = bookingLinks.find(b => b.id === editId);
      const vendedorObj = (db.usuariosApp || []).find(u => String(u.id) === String(form.vendedor_id));
      const enabledPlats = (form.plataformas || []).filter(pl => pl.enabled);
      const resumenUbicacion = enabledPlats.length > 0
        ? enabledPlats.map(pl => pl.short).join(" / ")
        : (form.ubicacion.trim() || "Videollamada");
      const firstUrl = enabledPlats.find(pl => pl.url)?.url || form.link_reunion.trim();

      const record = {
        ...(existing || {}),
        id: editId || ("bk" + uid()),
        slug: cleanSlug,
        titulo: form.titulo.trim(),
        descripcion: form.descripcion.trim(),
        duracion_min: Number(form.duracion_min) || 30,
        buffer_min: Number(form.buffer_min) || 0,
        dias_activos: form.dias_activos,
        hora_inicio: form.hora_inicio,
        hora_fin: form.hora_fin,
        ubicacion: resumenUbicacion,
        link_reunion: firstUrl,
        plataformas: form.plataformas || [],
        auto_whatsapp_confirm: form.auto_whatsapp_confirm !== false,
        wa_account_id: form.wa_account_id || "",
        api_url: getApiUrl(db),
        pipeline_id: form.pipeline_id || defaultPl?.id || "",
        etapa_id: form.etapa_id || selectedPipeline?.etapas?.[0]?.id || "",
        vendedor_id: form.vendedor_id || db.usuario?.id || "",
        vendedor_nombre: vendedorObj?.name || form.vendedor_nombre || db.usuario?.name || "Ejecutivo",
        vendedor_telefono: form.vendedor_telefono.trim(),
        empresa_emisora: orgName,
        activo: form.activo !== false,
        reservas_count: existing?.reservas_count || 0,
        creado: existing?.creado || new Date().toISOString()
      };
      const { error } = await guardarEnSupa("booking_links", record);
      if (!error) {
        sileo.success(editId ? "Agenda actualizada" : "Agenda de citas creada y lista para compartir");
        setShowModal(false);
      }
    } finally {
      setSaving(false);
    }
  };

  const copiarUrl = async (bk) => {
    const url = buildBookingLink(bk.slug);
    try {
      await navigator.clipboard.writeText(url);
      sileo.success("Enlace de agenda copiado");
    } catch (_) {
      window.prompt("Copia tu enlace de agenda:", url);
    }
  };

  const abrirWhatsAppModal = (bk) => {
    const url = buildBookingLink(bk.slug);
    const activeWa = waAccs.find(a => a.estado === "conectado" || a.ready) || waAccs[0];
    setWaModal({
      title: "Enviar enlace de agenda por WhatsApp",
      bk,
      phone: "",
      contactoId: "",
      accountId: activeWa?.id || "",
      texto: `Hola 👋 Te comparto mi calendario para que elijas el día, la hora y la plataforma (Meet, Teams o Zoom) para nuestra reunión (*${bk.titulo}* - ${bk.duracion_min} min):\n\n${url}`
    });
  };

  const abrirReenviarLinkCita = (act) => {
    const notasStr = String(act.notas || "");
    const telMatch = notasStr.match(/Tel:\s*([^·\n]+)/i);
    const platMatch = notasStr.match(/Plataforma:\s*([^·\n]+)/i);
    const linkMatch = notasStr.match(/Enlace:\s*([^·\n]+)/i);
    const cliMatch = notasStr.match(/Cliente:\s*([^·\n]+)/i);
    const contact = (db.contactos || []).find(c => c.id === act.contacto_id);
    const phone = contact?.telefono || (telMatch?.[1] || "").trim();
    const cliente = contact?.nombre || (cliMatch?.[1] || "Cliente").trim();
    const plat = (platMatch?.[1] || "Videollamada").trim();
    const link = (linkMatch?.[1] || "").trim();
    const fechaTxt = act.fecha ? `${fdate(act.fecha)} ${String(act.fecha).includes("T") ? String(act.fecha).slice(11, 16) : ""}` : "";
    const activeWa = waAccs.find(a => a.estado === "conectado" || a.ready) || waAccs[0];

    setWaModal({
      title: `Enviar enlace de reunión a ${cliente}`,
      phone,
      contactoId: contact?.id || "",
      dealId: act.deal_id || null,
      accountId: activeWa?.id || "",
      texto: `Hola ${cliente} 👋 Te comparto el recordatorio y acceso para nuestra reunión *${act.titulo}*.\n\n📅 ${fechaTxt}\n📍 Plataforma: ${plat}${link ? `\n🔗 Enlace de acceso: ${link}` : "\n🔗 (Pega aquí el enlace de la reunión)"}\n\n¡Nos vemos pronto!`
    });
  };

  const abrirCancelarCita = (act) => {
    const notasStr = String(act.notas || "");
    const telMatch = notasStr.match(/Tel:\s*([^·\n]+)/i);
    const cliMatch = notasStr.match(/Cliente:\s*([^·\n]+)/i);
    const contact = (db.contactos || []).find(c => c.id === act.contacto_id);
    const phone = contact?.telefono || (telMatch?.[1] || "").trim();
    const cliente = contact?.nombre || (cliMatch?.[1] || "Cliente").trim();
    const fechaTxt = act.fecha ? `${fdate(act.fecha)} ${String(act.fecha).includes("T") ? String(act.fecha).slice(11, 16) : ""}` : "";
    const activeWa = waAccs.find(a => a.estado === "conectado" || a.ready) || waAccs[0];
    const firstActiveBk = bookingLinks.find(b => b.activo !== false) || bookingLinks[0];
    const rescheduleLink = firstActiveBk ? buildBookingLink(firstActiveBk.slug) : "";

    setCancelModal({
      act,
      cliente,
      fechaTxt,
      phone,
      notifyWa: false,
      accountId: activeWa?.id || "",
      texto: `Hola ${cliente}, lamentamos informarte que debemos cancelar nuestra reunión *${act.titulo}* programada para el *${fechaTxt}*.${rescheduleLink ? `\n\nSi deseas reagendar en otro horario disponible, puedes hacerlo aquí:\n${rescheduleLink}` : "\n\nCon gusto coordinamos un nuevo horario."}`
    });
  };

  const confirmarCancelarCita = async () => {
    if (!cancelModal?.act) return;
    const { act, phone, notifyWa, accountId, texto } = cancelModal;
    setCancelling(true);
    try {
      if (eliminarDeSupa) {
        const res = await eliminarDeSupa("actividades", act.id);
        if (res?.error) {
          sileo.error("No se pudo cancelar la reunión: " + res.error.message);
          return;
        }
      }

      if (notifyWa && String(texto || "").trim()) {
        const cleanPhone = String(phone || "").trim();
        const chosenAcc = waAccs.find(a => String(a.id) === String(accountId)) || waAccs[0];
        let sentViaCrm = false;
        if (chosenAcc && cleanPhone) {
          try {
            const r = await fetch(`${getApiUrl(db)}/api/whatsapp/send`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                accountId: chosenAcc.id,
                phone: cleanPhone,
                text: texto.trim(),
                dealId: act.deal_id || null,
                org_id: db.usuario?.org_id
              })
            });
            const j = await r.json().catch(() => ({}));
            if (r.ok && j.ok) sentViaCrm = true;
          } catch (_) {}
        }
        if (!sentViaCrm) {
          const digits = cleanPhone.replace(/\D/g, "");
          const waUrl = digits
            ? `https://wa.me/${digits}?text=${encodeURIComponent(texto.trim())}`
            : `https://wa.me/?text=${encodeURIComponent(texto.trim())}`;
          window.open(waUrl, "_blank", "noopener,noreferrer");
        }
      }

      sileo.success("Reunión cancelada y horario liberado");
      setCancelModal(null);
    } finally {
      setCancelling(false);
    }
  };

  const enviarAgendaWhatsApp = async () => {
    if (!waModal) return;
    const cleanPhone = String(waModal.phone || "").trim();
    const cleanText = String(waModal.texto || "").trim();
    if (!cleanText) return sileo.error("Escribe un mensaje.");

    const chosenAcc = waAccs.find(a => String(a.id) === String(waModal.accountId)) || waAccs[0];
    if (chosenAcc && cleanPhone) {
      setSendingWa(true);
      try {
        const r = await fetch(`${getApiUrl(db)}/api/whatsapp/send`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            accountId: chosenAcc.id,
            phone: cleanPhone,
            text: cleanText,
            org_id: db.usuario?.org_id
          })
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) {
          sileo.success("Enlace de agenda enviado por WhatsApp");
          setWaModal(null);
          return;
        }
      } catch (_) {}
      finally {
        setSendingWa(false);
      }
    }

    const digits = cleanPhone.replace(/\D/g, "");
    const waUrl = digits
      ? `https://wa.me/${digits}?text=${encodeURIComponent(cleanText)}`
      : `https://wa.me/?text=${encodeURIComponent(cleanText)}`;
    window.open(waUrl, "_blank", "noopener,noreferrer");
    setWaModal(null);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <EncabezadoSeccion
        title="Agenda de Citas Online"
        sub="Comparte tu enlace tipo Calendly: bloquea horas ocupadas y crea Contacto + Lead + Cita automáticamente"
        actions={
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {setModulo && (
              <Btn variant="secundario" onClick={() => setModulo("calendario")}>
                <Ico k="calendar" size={14} /> Ver Calendario
              </Btn>
            )}
            <Btn onClick={abrirCrear}>
              <Ico k="plus" size={14} /> Nueva Agenda
            </Btn>
          </div>
        }
      />

      {/* LISTA DE AGENDAS */}
      {bookingLinks.length === 0 ? (
        <Tarjeta style={{ padding: 36, textAlign: "center" }}>
          <Vacio text="Aún no tienes enlaces de citas configurados. Crea tu primera agenda para recibir reservas 24/7." />
          <div style={{ marginTop: 14 }}>
            <Btn onClick={abrirCrear}><Ico k="plus" size={14} /> Crear mi primera Agenda Online</Btn>
          </div>
        </Tarjeta>
      ) : (
        <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))", gap: 14 }}>
          {bookingLinks.map(bk => {
            const diasLabel = DIAS_SEMANA.filter(d => (bk.dias_activos || []).includes(d.id)).map(d => d.short).join(", ");
            const plName = pipelines.find(p => p.id === bk.pipeline_id)?.nombre || "Pipeline principal";
            const activo = bk.activo !== false;
            return (
              <Tarjeta key={bk.id} style={{ padding: 18, display: "flex", flexDirection: "column", gap: 12, background: T.bg1 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ fontSize: 15, fontWeight: 700, color: T.white }}>{bk.titulo}</span>
                      <span style={{
                        fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 99, textTransform: "uppercase",
                        background: activo ? T.greenS : T.bg2,
                        color: activo ? T.green : T.whiteDim,
                        border: `1px solid ${activo ? T.green : T.border}`
                      }}>
                        {activo ? "Activa" : "Pausada"}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: T.whiteDim, marginTop: 4 }}>
                      {bk.duracion_min} min · {bk.ubicacion} · {bk.vendedor_nombre}
                    </div>
                  </div>
                  <div style={{ textAlign: "right", flexShrink: 0 }}>
                    <div style={{ fontSize: 18, fontWeight: 800, color: T.white, fontVariantNumeric: "tabular-nums" }}>{bk.reservas_count || 0}</div>
                    <div style={{ fontSize: 10, color: T.whiteDim, textTransform: "uppercase", fontWeight: 600 }}>Reservas</div>
                  </div>
                </div>

                {bk.descripcion && (
                  <div style={{ fontSize: 12.5, color: T.whiteOff, lineHeight: 1.45 }}>{bk.descripcion}</div>
                )}

                <div style={{ padding: "10px 12px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 6, fontSize: 11.5, color: T.whiteDim }}>
                  <div><strong style={{ color: T.white }}>Horario:</strong> {diasLabel || "Lun - Vie"} · {bk.hora_inicio} a {bk.hora_fin}</div>
                  <div><strong style={{ color: T.white }}>Crea lead en:</strong> {plName}</div>
                  <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
                    {getEnabledMeetingPlatforms(bk).map(pl => (
                      <span key={pl.id} style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 99, background: T.bg2, border: `1px solid ${pl.url ? T.green + "70" : T.border}`, color: T.whiteOff }}>
                        {pl.short}{pl.url ? " ✓" : ""}
                      </span>
                    ))}
                    {bk.auto_whatsapp_confirm !== false && (
                      <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 99, background: T.greenS, color: T.green }}>
                        Auto-WhatsApp
                      </span>
                    )}
                  </div>
                  <div style={{ fontFamily: "monospace", fontSize: 11, color: T.whiteOff, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    #/agendar/{bk.slug}
                  </div>
                </div>

                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginTop: "auto" }}>
                  <Btn size="sm" onClick={() => copiarUrl(bk)} style={{ height: 29, fontSize: 11.5 }}>
                    <Ico k="copy" size={12} /> Copiar Link
                  </Btn>
                  <Btn variant="secundario" size="sm" onClick={() => abrirWhatsAppModal(bk)} style={{ height: 29, fontSize: 11.5 }}>
                    <Ico k="phone" size={12} /> WhatsApp
                  </Btn>
                  <Btn variant="secundario" size="sm" onClick={() => window.open(buildBookingLink(bk.slug), "_blank")} style={{ height: 29, fontSize: 11.5 }}>
                    <Ico k="eye" size={12} /> Probar
                  </Btn>
                  <Btn variant="secundario" size="sm" onClick={() => abrirEditar(bk)} style={{ height: 29, fontSize: 11.5 }}>
                    <Ico k="edit" size={12} />
                  </Btn>
                  <Btn
                    variant="fantasma"
                    size="sm"
                    onClick={() => guardarEnSupa("booking_links", { ...bk, activo: !activo })}
                    style={{ height: 29, fontSize: 11.5 }}
                  >
                    {activo ? "Pausar" : "Activar"}
                  </Btn>
                  {eliminarDeSupa && (
                    <Btn
                      variant="fantasma"
                      size="sm"
                      onClick={() => { if (confirm(`¿Eliminar la agenda "${bk.titulo}"?`)) eliminarDeSupa("booking_links", bk.id); }}
                      style={{ height: 29, color: T.red, marginLeft: "auto" }}
                    >
                      <Ico k="trash" size={12} />
                    </Btn>
                  )}
                </div>
              </Tarjeta>
            );
          })}
        </div>
      )}

      {/* PRÓXIMAS CITAS RESERVADAS DESDE EL ENLACE PÚBLICO */}
      <Tarjeta style={{ padding: 18, background: T.bg1 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white }}>Próximas Citas Reservadas Online</div>
            <div style={{ fontSize: 11.5, color: T.whiteDim }}>Sincronizadas automáticamente con tu Calendario Global y Pipeline</div>
          </div>
          <span style={{ fontSize: 11.5, fontWeight: 700, padding: "3px 9px", borderRadius: 99, background: T.bg0, border: `1px solid ${T.border}`, color: T.whiteOff }}>
            {onlineBookings.length} citas
          </span>
        </div>

        {onlineBookings.length === 0 ? (
          <div style={{ fontSize: 12.5, color: T.whiteDim, padding: "12px 0" }}>
            Todavía no hay citas agendadas desde tus enlaces públicos. Comparte tu link para recibir la primera.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {onlineBookings.slice(0, 50).map(a => {
              const notasStr = String(a.notas || "");
              const platMatch = notasStr.match(/Plataforma:\s*([^·\n]+)/i);
              const linkMatch = notasStr.match(/Enlace:\s*([^·\n]+)/i);
              const platLabel = (platMatch?.[1] || "").trim();
              const linkUrl = (linkMatch?.[1] || "").trim();
              const evPayload = { title: a.titulo, startIso: a.fecha, durationMin: a.duracion || 30, description: a.notas || "", location: linkUrl || platLabel };
              return (
                <div key={a.id} style={{ padding: "10px 12px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
                      <span style={{ fontSize: 13, fontWeight: 700, color: T.white }}>{a.titulo}</span>
                      {platLabel && (
                        <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 99, background: T.bg2, border: `1px solid ${T.borderHi}`, color: T.whiteOff }}>
                          {platLabel}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 2 }}>
                      {a.responsable ? `Asesor: ${a.responsable} · ` : ""}{a.duracion || 30} min · {(a.notas || "").slice(0, 110)}
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: T.white, background: T.bg2, padding: "5px 10px", borderRadius: 6, border: `1px solid ${T.borderHi}` }}>
                      {a.fecha ? `${fdate(a.fecha)} ${String(a.fecha).includes("T") ? String(a.fecha).slice(11, 16) : ""}` : "Sin fecha"}
                    </div>
                    <Btn size="sm" onClick={() => abrirReenviarLinkCita(a)} style={{ height: 27, fontSize: 11 }}>
                      <Ico k="phone" size={11} /> Enviar Link WA
                    </Btn>
                    {a.fecha && (
                      <>
                        <a href={buildGoogleCalendarUrl(evPayload)} target="_blank" rel="noopener noreferrer" title="Agregar a Google Calendar" style={{ padding: "5px 8px", borderRadius: 6, border: `1px solid ${T.borderHi}`, background: T.bg1, color: T.white, fontSize: 11, fontWeight: 600, textDecoration: "none" }}>Google</a>
                        <a href={buildTeamsCalendarUrl(evPayload)} target="_blank" rel="noopener noreferrer" title="Agregar a Microsoft Teams" style={{ padding: "5px 8px", borderRadius: 6, border: `1px solid ${T.borderHi}`, background: T.bg1, color: T.white, fontSize: 11, fontWeight: 600, textDecoration: "none" }}>Teams</a>
                        <button type="button" onClick={() => { downloadIcsCalendarFile({ ...evPayload, filename: `cita_${String(a.fecha).slice(0, 10)}.ics` }); sileo.success("Archivo .ics descargado para Zoom / Apple / Outlook"); }} title="Descargar .ics para Zoom / Apple Calendar" style={{ padding: "5px 8px", borderRadius: 6, border: `1px solid ${T.borderHi}`, background: T.bg1, color: T.white, fontSize: 11, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Zoom (.ics)</button>
                      </>
                    )}
                    {eliminarDeSupa && (
                      <Btn variant="peligro" size="sm" onClick={() => abrirCancelarCita(a)} style={{ height: 27, fontSize: 11 }}>
                        <Ico k="x" size={11} /> Cancelar
                      </Btn>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Tarjeta>

      {/* MODAL CREAR / EDITAR AGENDA */}
      <Modal open={showModal} onClose={() => setShowModal(false)} title={editId ? "Editar Agenda de Citas" : "Nueva Agenda de Citas Online"} width={580}>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: 10 }}>
            <Campo label="Nombre de la reunión *">
              <Inp value={form.titulo} onChange={e => setForm(p => ({ ...p, titulo: e.target.value }))} placeholder="Ej: Demo 30 min / Asesoría" />
            </Campo>
            <Campo label="Enlace corto (slug) *">
              <Inp value={form.slug} onChange={e => setForm(p => ({ ...p, slug: e.target.value }))} placeholder="asesoria-comercial" />
            </Campo>
          </div>

          <Campo label="Descripción para el cliente">
            <Inp rows={2} value={form.descripcion} onChange={e => setForm(p => ({ ...p, descripcion: e.target.value }))} />
          </Campo>

          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
            <Campo label="Duración">
              <Sel value={form.duracion_min} onChange={e => setForm(p => ({ ...p, duracion_min: Number(e.target.value) }))}>
                <option value={15}>15 minutos</option>
                <option value={30}>30 minutos</option>
                <option value={45}>45 minutos</option>
                <option value={60}>60 minutos</option>
              </Sel>
            </Campo>
            <Campo label="Hora inicio">
              <Inp type="time" value={form.hora_inicio} onChange={e => setForm(p => ({ ...p, hora_inicio: e.target.value }))} />
            </Campo>
            <Campo label="Hora fin">
              <Inp type="time" value={form.hora_fin} onChange={e => setForm(p => ({ ...p, hora_fin: e.target.value }))} />
            </Campo>
          </div>

          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", marginBottom: 6 }}>Días disponibles</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {DIAS_SEMANA.map(d => {
                const active = form.dias_activos.includes(d.id);
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => toggleDia(d.id)}
                    style={{
                      padding: "6px 11px", borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
                      background: active ? T.teal : T.bg0,
                      color: active ? T.btnText : T.whiteDim,
                      border: `1px solid ${active ? T.teal : T.borderHi}`
                    }}
                  >
                    {d.short}
                  </button>
                );
              })}
            </div>
          </div>

          {/* PLATAFORMAS DE REUNIÓN Y SUS ENLACES */}
          <div style={{ padding: 12, borderRadius: 9, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 10 }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: T.white, textTransform: "uppercase", letterSpacing: ".05em" }}>
                Plataformas y enlaces de reunión
              </div>
              <div style={{ fontSize: 11, color: T.whiteDim, marginTop: 2 }}>
                El cliente elegirá su plataforma preferida y recibirá automáticamente el enlace correspondiente.
              </div>
            </div>
            {(form.plataformas || []).map(pl => {
              const autoBadge = pl.id === "teams" && hasAzureAccount
                ? "⚡ Crea link Teams automático (o usa tu link fijo abajo)"
                : pl.id === "meet" && hasGoogleAccount
                  ? "⚡ Crea link Meet automático (o usa tu link fijo abajo)"
                  : null;
              return (
                <div key={pl.id} style={{ display: "flex", flexDirection: "column", gap: 5, paddingBottom: 8, borderBottom: `1px solid ${T.border}` }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, fontWeight: 700, color: pl.enabled ? T.white : T.whiteDim, cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={Boolean(pl.enabled)}
                        onChange={e => updatePlataforma(pl.id, { enabled: e.target.checked })}
                      />
                      <span>{pl.label}</span>
                    </label>
                    {pl.enabled && autoBadge && (
                      <span style={{ fontSize: 10, fontWeight: 700, color: T.green, background: T.greenS, padding: "2px 7px", borderRadius: 99 }}>
                        {autoBadge}
                      </span>
                    )}
                  </div>
                  {pl.enabled && (
                    <Inp
                      value={pl.url || ""}
                      onChange={e => updatePlataforma(pl.id, { url: e.target.value })}
                      placeholder={pl.placeholder}
                      style={{ fontSize: 12 }}
                    />
                  )}
                </div>
              );
            })}

            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontWeight: 600, color: T.white, cursor: "pointer", paddingTop: 2 }}>
              <input
                type="checkbox"
                checked={form.auto_whatsapp_confirm !== false}
                onChange={e => setForm(p => ({ ...p, auto_whatsapp_confirm: e.target.checked }))}
              />
              Enviar automáticamente confirmación y link de reunión al WhatsApp del cliente al agendar
            </label>

            {form.auto_whatsapp_confirm !== false && waAccs.length > 0 && (
              <Sel value={form.wa_account_id} onChange={e => setForm(p => ({ ...p, wa_account_id: e.target.value }))}>
                {waAccs.map(acc => (
                  <option key={acc.id} value={acc.id}>
                    Línea WhatsApp: {acc.nombre || acc.phone || acc.id} {acc.estado === "conectado" || acc.ready ? "(Conectada)" : ""}
                  </option>
                ))}
              </Sel>
            )}
          </div>

          <Campo label="WhatsApp del asesor (para que el cliente te escriba si necesita)">
            <Inp value={form.vendedor_telefono} onChange={e => setForm(p => ({ ...p, vendedor_telefono: e.target.value }))} placeholder="+593 99 123 4567" />
          </Campo>

          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Crear Lead en Pipeline">
              <Sel value={form.pipeline_id} onChange={e => {
                const pl = pipelines.find(x => x.id === e.target.value);
                setForm(p => ({ ...p, pipeline_id: e.target.value, etapa_id: pl?.etapas?.[0]?.id || "" }));
              }}>
                {pipelines.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </Sel>
            </Campo>
            <Campo label="Etapa inicial del Lead">
              <Sel value={form.etapa_id} onChange={e => setForm(p => ({ ...p, etapa_id: e.target.value }))}>
                {(selectedPipeline?.etapas || []).map(st => <option key={st.id} value={st.id}>{st.nombre}</option>)}
              </Sel>
            </Campo>
          </div>

          {(db.usuariosApp || []).length > 0 && (
            <Campo label="Ejecutivo asignado">
              <Sel value={form.vendedor_id} onChange={e => setForm(p => ({ ...p, vendedor_id: e.target.value }))}>
                {(db.usuariosApp || []).map(u => <option key={u.id} value={u.id}>{u.name} ({u.role})</option>)}
              </Sel>
            </Campo>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" onClick={() => setShowModal(false)}>Cancelar</Btn>
            <Btn onClick={guardarAgenda} disabled={saving}>{saving ? "Guardando..." : (editId ? "Guardar Cambios" : "Crear Agenda")}</Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL ENVIAR ENLACE DE AGENDA O CITA POR WHATSAPP */}
      <Modal open={Boolean(waModal)} onClose={() => { if (!sendingWa) setWaModal(null); }} title={waModal?.title || "Enviar por WhatsApp"} width={470}>
        {waModal && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {(db.contactos || []).length > 0 && (
              <Campo label="Elegir contacto (opcional)">
                <Sel value={waModal.contactoId} onChange={e => {
                  const c = (db.contactos || []).find(x => x.id === e.target.value);
                  setWaModal(p => ({ ...p, contactoId: e.target.value, phone: c?.telefono || p.phone }));
                }}>
                  <option value="">— Escribir número manualmente —</option>
                  {(db.contactos || []).filter(c => c.telefono).map(c => (
                    <option key={c.id} value={c.id}>{c.nombre} ({c.telefono})</option>
                  ))}
                </Sel>
              </Campo>
            )}
            <Campo label="Número de WhatsApp">
              <Inp value={waModal.phone} onChange={e => setWaModal(p => ({ ...p, phone: e.target.value }))} placeholder="+593 99 123 4567" />
            </Campo>
            <Campo label="Mensaje">
              <Inp rows={4} value={waModal.texto} onChange={e => setWaModal(p => ({ ...p, texto: e.target.value }))} />
            </Campo>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 6, borderTop: `1px solid ${T.border}` }}>
              <Btn variant="secundario" onClick={() => setWaModal(null)}>Cancelar</Btn>
              <Btn onClick={enviarAgendaWhatsApp} disabled={sendingWa}>
                <Ico k="send" size={13} /> {sendingWa ? "Enviando..." : "Confirmar y Enviar"}
              </Btn>
            </div>
          </div>
        )}
      </Modal>
      {/* MODAL CANCELAR REUNIÓN */}
      <Modal open={Boolean(cancelModal)} onClose={() => { if (!cancelling) setCancelModal(null); }} title="Cancelar reunión" width={470}>
        {cancelModal && (
          <div style={{ display: "flex", flexDirection: "column", gap: 13 }}>
            <div style={{ padding: "12px 14px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.red}40` }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white }}>{cancelModal.act.titulo}</div>
              <div style={{ fontSize: 12, color: T.whiteDim, marginTop: 3 }}>
                Cliente: <strong>{cancelModal.cliente}</strong> · Fecha: <strong>{cancelModal.fechaTxt || "Sin fecha"}</strong>
              </div>
              <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 6 }}>
                Al cancelar se eliminará del Calendario Global y el horario volverá a quedar disponible para nuevas reservas.
              </div>
            </div>

            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, fontWeight: 600, color: T.white, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={Boolean(cancelModal.notifyWa)}
                onChange={e => setCancelModal(p => ({ ...p, notifyWa: e.target.checked }))}
              />
              Avisar al cliente por WhatsApp sobre la cancelación
            </label>

            {cancelModal.notifyWa && (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {waAccs.length > 0 && (
                  <Campo label="Enviar desde línea de WhatsApp">
                    <Sel value={cancelModal.accountId} onChange={e => setCancelModal(p => ({ ...p, accountId: e.target.value }))}>
                      {waAccs.map(acc => (
                        <option key={acc.id} value={acc.id}>{acc.nombre || acc.phone || acc.id}</option>
                      ))}
                    </Sel>
                  </Campo>
                )}
                <Campo label="Número de WhatsApp del cliente">
                  <Inp value={cancelModal.phone} onChange={e => setCancelModal(p => ({ ...p, phone: e.target.value }))} placeholder="+593 99 123 4567" />
                </Campo>
                <Campo label="Mensaje de cancelación (puedes editarlo)">
                  <Inp rows={4} value={cancelModal.texto} onChange={e => setCancelModal(p => ({ ...p, texto: e.target.value }))} />
                </Campo>
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
              <Btn variant="secundario" onClick={() => setCancelModal(null)} disabled={cancelling}>Volver</Btn>
              <Btn variant="peligro" onClick={confirmarCancelarCita} disabled={cancelling}>
                <Ico k="x" size={13} /> {cancelling ? "Cancelando..." : "Confirmar Cancelación"}
              </Btn>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

import { useState, useEffect, useRef, memo } from "react";
import { T } from "../theme";
import { uid, uuid, fdtm, fdate, getApiUrl } from "../utils";
import { Av, Chip, Btn, Inp, Sel, Campo, Modal, Tarjeta, Vacio, Ico } from "../components/ui";
import axios from "axios";
import { sileo as toast } from "../utils/sileo";
import { sb } from "../hooks/useSupaState";
import { useIsMobile } from "../hooks/useIsMobile";
import { sendCrmEmail } from "../utils/emailSender";

const VisualEditor = ({ html, onChange, style, onSelectionChange }) => {
  const ref = useRef(null);
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (ref.current && !isFocused && ref.current.innerHTML !== html) {
      ref.current.innerHTML = html || "";
    }
  }, [html, isFocused]);

  const handleSelection = () => {
    if (onSelectionChange) onSelectionChange();
  };

  return (
    <div
      ref={ref}
      contentEditable
      onFocus={() => setIsFocused(true)}
      onBlur={(e) => {
        setIsFocused(false);
        if (onChange) onChange(e.target.innerHTML);
      }}
      onKeyUp={handleSelection}
      onMouseUp={handleSelection}
      style={{
        outline: "none",
        minHeight: "100%",
        padding: "32px",
        background: "#fff",
        color: "#1e293b",
        fontSize: 14,
        lineHeight: 1.6,
        cursor: "text",
        ...style
      }}
    />
  );
};

const HtmlEmail = memo(({ html, cuerpo }) => {
  const content = html || (cuerpo ? cuerpo.replace(/\n/g, '<br>') : "");

  return (
    <iframe
      title="Email Content"
      srcDoc={`
        <!DOCTYPE html>
        <html>
          <head>
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <style>
              body { font-family: 'Inter', -apple-system, sans-serif; color: #1e293b; margin: 0; padding: 16px; overflow-x: hidden; line-height: 1.6; background: #fff; font-size: 14px; zoom: 0.75; }
              .email-wrapper { max-width: 650px; margin: 0 auto; }
              img { max-width: 100% !important; height: auto !important; }
              table { max-width: 100% !important; }
              td, div, p, section { max-width: 100% !important; box-sizing: border-box !important; }
              a { color: #06B6D4; text-decoration: none; }
              * { word-wrap: break-word; }
            </style>
          </head>
          <body><div class="email-wrapper">${content}</div></body>
        </html>
      `}
      style={{ width: "100%", height: "100%", border: "none", background: "#FFFFFF", borderRadius: 16, overflow: "auto", minHeight: 0 }}
    />
  );
});

export const ModuloEmail = ({ db, setDb, guardarEnSupa, eliminarDeSupa, t, cargandoFondo, setModulo, focusEmailId, setFocusEmailId, recargar }) => {
  const isMobile = useIsMobile(820);
  const [carpeta, setCarpeta] = useState("entrada");

  const getAvClr = (s) => {
    if (!s) return T.teal;
    let h = 0; for (let i = 0; i < s.length; i++) h = s.charCodeAt(i) + ((h << 5) - h);
    return `hsl(${Math.abs(h) % 360}, 65%, 65%)`;
  };

  const [showRedactar, setShowRedactar] = useState(false);
  const [emailFocus, setEmailFocus] = useState(null);
  const [f, setF] = useState({ para: "", cc: "", bcc: "", asunto: "", cuerpo: "", plantillaId: "", tipo: "texto" });
  const [activeStyles, setActiveStyles] = useState({});

  const checkStyles = () => {
    if (f.tipo !== "texto") return;
    setActiveStyles({
      bold: document.queryCommandState("bold"),
      italic: document.queryCommandState("italic"),
      underline: document.queryCommandState("underline"),
      "align-left": document.queryCommandState("justifyLeft"),
      "align-center": document.queryCommandState("justifyCenter"),
      "align-right": document.queryCommandState("justifyRight"),
    });
  };
  const [showCC, setShowCC] = useState(false);
  const [showBCC, setShowBCC] = useState(false);
  const [respuestaRapida, setRespuestaRapida] = useState("");
  const [replyCC, setReplyCC] = useState("");
  const [replyBCC, setReplyBCC] = useState("");
  const [showCCReply, setShowCCReply] = useState(false);
  const [showBCCReply, setShowBCCReply] = useState(false);
  const [simulandoEnvio, setSimulandoEnvio] = useState(false);
  const [logEnvio, setLogEnvio] = useState([]);
  const [adjuntosSubiendo, setAdjuntosSubiendo] = useState(false);
  const [adjuntosLocal, setAdjuntosLocal] = useState([]);
  const [selectedAccountId, setSelectedAccountId] = useState(db.email_accounts?.[0]?.id || null);
  const [selectedIds, setSelectedIds] = useState([]);
  const [reconnectNeeded, setReconnectNeeded] = useState(null); // { provider, email, reason }
  const [syncing, setSyncing] = useState(false);
  const [showConv, setShowConv] = useState(false);
  const [showPreviewCompose, setShowPreviewCompose] = useState(false);
  const [cf, setCf] = useState({ titulo: "", pipeline_id: "", etapa_id: "" });

  useEffect(() => {
    if (showConv && emailFocus) {
      const plId = db.pipelines[0]?.id || "";
      const pl = db.pipelines.find(p => p.id === plId);
      setCf({
        titulo: emailFocus.asunto,
        pipeline_id: plId,
        etapa_id: pl?.etapas?.[0]?.id || ""
      });
    }
  }, [showConv, emailFocus, db.pipelines]);

  // Manejar foco externo (desde Timeline)
  useEffect(() => {
    if (focusEmailId) {
      const target = (db.emails || []).find(e => e.id === focusEmailId);
      if (target) {
        setEmailFocus(target);
        // Marcamos como leído si corresponde
        if (!target.leido) marcarLeido(target.id);
      }
      setFocusEmailId(null); // Consumimos el foco
    }
  }, [focusEmailId, db.emails]);

  useEffect(() => {
    if (db.email_accounts?.length > 0) {
      const stillExists = db.email_accounts.find(a => a.id === selectedAccountId);
      if (!stillExists) setSelectedAccountId(db.email_accounts[0].id);
    } else {
      setSelectedAccountId(null);
    }
  }, [db.email_accounts, selectedAccountId]);

  const s = k => e => setF(p => ({ ...p, [k]: e.target.value }));

  const aplicarTpl = e => {
    const id = e.target.value;
    const tpl = db.plantillasEmail.find(p => p.id === id);
    if (tpl) setF({ ...f, asunto: tpl.asunto, cuerpo: tpl.cuerpo, plantillaId: id, tipo: tpl.vars?.tipo || "texto" });
    else setF({ ...f, plantillaId: "", tipo: "texto" });
  };

  const redactarIA = () => {
    setF({ ...f, cuerpo: "Redactando con IA...\n\n" });
    setTimeout(() => {
      setF({ ...f, cuerpo: `Hola ${f.para.split("@")[0] || "cliente"},\n\nGracias por tu mensaje. He revisado la propuesta y me parece excelente.\n\nMe gustaría agendar una reunión rápida para definir los siguientes pasos.\n\nEspero tus noticias.\n\nSaludos,\n${db.usuario?.name}` });
    }, 1200);
  };

  const enviarRealista = async () => {
    if (!f.para.trim() || !f.cuerpo.trim()) return;
    const acc = db.email_accounts?.find(a => a.id === selectedAccountId) || db.email_accounts?.[0];
    if (!acc) { toast.error("Por favor, configura tu cuenta de correo."); return; }

    setSimulandoEnvio(true);
    setLogEnvio([acc.provider === "azure" ? "[Outlook] Conectando directamente..." : "[SMTP] Handshake..."]);
    try {
      const res = await sendCrmEmail({
        db,
        account: acc,
        to: f.para,
        cc: f.cc,
        bcc: f.bcc,
        subject: f.asunto || "Sin asunto",
        body: f.cuerpo,
        attachments: adjuntosLocal
      });

      setLogEnvio(p => [...p, "[250] OK: Transmitido."]);
      setTimeout(async () => {
        setShowRedactar(false);
        setSimulandoEnvio(false);
        setLogEnvio([]);
        const nuevo = {
          id: res.data?.id || uuid(),
          de: acc.email,
          para: f.para,
          asunto: f.asunto || "Sin asunto",
          cuerpo: f.cuerpo,
          fecha: new Date().toISOString(),
          creado: new Date().toISOString(),
          creado_at: new Date().toISOString(),
          created_at: new Date().toISOString(),
          carpeta: 'enviados',
          leido: true,
          adjuntos: adjuntosLocal,
          account_id: acc.id,
          user_id: db.usuario?.id,
          mensaje_id: res.data?.messageId || null
        };
        setDb(prev => ({
          ...prev,
          emails: [nuevo, ...(prev.emails || []).filter(e => e.id !== nuevo.id)]
        }));
        if (!res.data?.id) {
          const resSupa = await guardarEnSupa("emails", nuevo);
          if (resSupa.error) toast.error("Error al guardar: " + resSupa.error.message);
        }

        setF({ para: "", asunto: "", cuerpo: "", cc: "", bcc: "", plantillaId: "" });
        setAdjuntosLocal([]);
      }, 600);
    } catch (e) {
      toast.error("Error al enviar: " + (e.response?.data?.error || e.message));
      setSimulandoEnvio(false);
    }
  };

  const marcarLeido = async (id) => {
    const item = db.emails.find(e => e.id === id);
    if (!item || item.leido) return;
    const n = { ...item, leido: true };
    setDb(d => ({ ...d, emails: d.emails.map(e => e.id === id ? n : e) }));
    try {
      await guardarEnSupa("emails", n);
    } catch (e) {
      console.error("Error guardando estado leido", e);
    }
    if (emailFocus?.id === id) setEmailFocus(n);
  };

  const toggleSeleccion = (id) => {
    setSelectedIds(p => p.includes(id) ? p.filter(x => x !== id) : [...p, id]);
  };

  const seleccionarTodo = () => {
    if (selectedIds.length === msgs.length && msgs.length > 0) setSelectedIds([]);
    else setSelectedIds(msgs.map(m => m.id));
  };

  const eliminarSeleccionados = async () => {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`¿Seguro que quieres eliminar ${selectedIds.length} correos?`)) return;
    const ids = [...selectedIds];
    setSelectedIds([]);
    setDb(d => ({ ...d, emails: d.emails.filter(e => !ids.includes(e.id)) }));
    try {
      for (const id of ids) {
        await eliminarDeSupa("emails", id);
      }
      toast.success(`${ids.length} correos eliminados.`);
    } catch (e) {
      toast.error("Error al eliminar algunos correos.");
    }
    if (ids.includes(emailFocus?.id)) setEmailFocus(null);
  };

  const marcarSeleccionadosLeidos = async (leido = true) => {
    const ids = [...selectedIds];
    const nuevosEmails = db.emails.map(e => ids.includes(e.id) ? { ...e, leido } : e);
    setDb(d => ({ ...d, emails: nuevosEmails }));
    setSelectedIds([]);
    for (const id of ids) {
      const item = nuevosEmails.find(e => e.id === id);
      await guardarEnSupa("emails", item);
    }
    toast.success(`${ids.length} correos marcados.`);
  };

  const handleConvert = async () => {
    if (!emailFocus) return;
    const emailStr = emailFocus.de;
    let con = db.contactos.find(c => c.email === emailStr);

    if (!con) {
      con = { id: "c" + uid(), nombre: emailStr.split("@")[0], email: emailStr, creado: new Date().toISOString() };
      setDb(d => ({ ...d, contactos: [...(db.contactos || []), con] }));
      await guardarEnSupa("contactos", con);
    }

    const nd = {
      id: "d" + uid(),
      titulo: cf.titulo || emailFocus.asunto,
      contacto_id: con.id,
      pipeline_id: cf.pipeline_id,
      etapa_id: cf.etapa_id,
      valor: 0,
      responsable: db.usuario?.name || "Admin",
      creado: new Date().toISOString().slice(0, 10),
      custom_fields: {}
    };

    setDb(d => ({ ...d, deals: [nd, ...(db.deals || [])] }));
    await guardarEnSupa("deals", nd);

    // Vincular email al deal
    const updatedEmail = {
      ...emailFocus,
      deal_id: nd.id,
      user_id: db.usuario?.id,
      account_id: emailFocus.account_id || selectedAccountId || (db.email_accounts?.[0]?.id),
      creado_at: emailFocus.creado_at || new Date().toISOString(),
      created_at: emailFocus.created_at || new Date().toISOString(),
      creado: emailFocus.creado || new Date().toISOString()
    };
    setDb(d => ({ ...d, emails: (d.emails || []).map(e => e.id === emailFocus.id ? updatedEmail : e) }));
    const rEmail = await guardarEnSupa("emails", updatedEmail);
    if (rEmail.error) toast.error("Error vinculando email: " + rEmail.error.message);

    // Log actividad
    const act = { id: "act" + uid(), deal_id: nd.id, tipo: "email", nota: `Convertido desde email: ${emailFocus.asunto}`, fecha: new Date().toISOString(), usuario_id: db.usuario?.id };
    await guardarEnSupa("actividades", act);

    toast.success("🛰️ ¡Convertido a Negociación con éxito!");
    setShowConv(false);
  };

  useEffect(() => {
    const onOAuthMsg = async (ev) => {
      if (ev.data === "oauth_success") {
        setReconnectNeeded(null);
        toast.success("Cuenta reconectada correctamente. Sincronizando bandeja...");
        if (recargar) await recargar();
      }
    };
    window.addEventListener("message", onOAuthMsg);
    return () => window.removeEventListener("message", onOAuthMsg);
  }, [recargar]);

  const handleReconnectOAuth = (providerOverride = null) => {
    const acc = db.email_accounts?.find(a => a.id === selectedAccountId) || db.email_accounts?.[0];
    const provider = providerOverride || acc?.provider || "azure";
    if (!["azure", "google"].includes(provider)) {
      toast.info("Actualiza las credenciales SMTP/IMAP en Configuración.");
      return;
    }
    const API_URL = getApiUrl(db);
    const userId = db.usuario?.id;
    const orgId = db.usuario?.org_id || "";
    if (!userId) return toast.error("No se detectó sesión de usuario.");
    const url = `${API_URL}/api/auth/${provider}?userId=${encodeURIComponent(userId)}&orgId=${encodeURIComponent(orgId)}&reconnect=1`;
    const win = window.open(url, "Reconectar Correo", "width=600,height=700");
    if (!win) {
      toast.error("Permite las ventanas emergentes (pop-ups) en tu navegador para reconectar tu correo.");
    }
  };

  const handleSync = async () => {
    const acc = db.email_accounts?.find(a => a.id === selectedAccountId) || db.email_accounts?.[0];
    if (!acc) {
      toast.info("Conecta primero una cuenta de correo en Configuración.");
      return;
    }
    if (syncing) return;
    setSyncing(true);
    toast.info(`Sincronizando ${acc.email}...`);
    try {
      const API_URL = getApiUrl(db);
      const res = await fetch(`${API_URL}/api/email/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId: acc.id })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) {
        const errMsg = data.error || `HTTP ${res.status}`;
        const isAuthErr = Boolean(data.needsReconnect) || /expired token|authentication failed|invalid_grant|sesi[oó]n.*venci|401|revoked/i.test(errMsg);
        if (isAuthErr && (acc.provider === "azure" || acc.provider === "google")) {
          setReconnectNeeded({ provider: acc.provider, email: acc.email, reason: errMsg });
        }
        throw new Error(errMsg);
      }
      setReconnectNeeded(null);
      if (recargar) await recargar();
      toast.success("Bandeja sincronizada correctamente.");
    } catch (e) {
      toast.error("Error al sincronizar: " + e.message);
    } finally {
      setSyncing(false);
    }
  };

  const hasConnectedEmail = Boolean((db.email_accounts || []).length > 0 && selectedAccountId);
  const unreadInboxCount = hasConnectedEmail
    ? (db.emails || []).filter(e => e.carpeta === "entrada" && !e.leido && e.account_id === selectedAccountId).length
    : 0;

  const msgs = hasConnectedEmail
    ? (db.emails || [])
      .filter(e => e.carpeta === carpeta && e.account_id === selectedAccountId)
      .sort((a, b) => new Date(b.fecha) - new Date(a.fecha))
    : [];

  const sidebarItems = [
    { id: "entrada", label: "Bandeja entrada", icon: "inbox" },
    { id: "enviados", label: "Enviados", icon: "send" },
    { id: "borradores", label: "Borradores", icon: "note" },
  ];

  const handleFileChange = async (e) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setAdjuntosSubiendo(true);
    const nuevosAdjuntos = [...adjuntosLocal];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const safeName = `att_${Date.now()}_${file.name.replace(/[^a-z0-9.]/gi, '_')}`;
      try {
        const { data, error } = await sb.storage.from('email-attachments').upload(safeName, file, {
          upsert: true,
          contentType: file.type || 'application/octet-stream'
        });
        if (error) {
          // Si el bucket no existe, intentar crear y reintentar
          if (error.message?.includes('not found') || error.statusCode === 404 || error.message?.includes('Bucket')) {
            console.error('Bucket email-attachments no existe. Creando...');
            await sb.storage.createBucket('email-attachments', { public: true, allowedMimeTypes: null, fileSizeLimit: 52428800 });
            const { data: d2, error: e2 } = await sb.storage.from('email-attachments').upload(safeName, file, { upsert: true, contentType: file.type || 'application/octet-stream' });
            if (e2) throw e2;
          } else {
            throw error;
          }
        }
        const { data: { publicUrl } } = sb.storage.from('email-attachments').getPublicUrl(safeName);
        nuevosAdjuntos.push({ name: file.name, url: publicUrl, type: file.type, size: file.size });
      } catch (err) {
        console.error('Error subiendo archivo:', err);
        toast.error(`Error Subiendo ${file.name}: ${err.message || err.error || 'Error desconocido'}`);
      }
    }
    setAdjuntosLocal(nuevosAdjuntos);
    setAdjuntosSubiendo(false);
    e.target.value = "";
  };

  const enviarRespuesta = async () => {
    if (!respuestaRapida.trim() || !emailFocus) return;
    const acc = db.email_accounts?.find(a => a.id === selectedAccountId) || db.email_accounts?.[0];
    if (!acc) return;
    try {
      const res = await sendCrmEmail({
        db,
        account: acc,
        to: emailFocus.de,
        cc: replyCC,
        bcc: replyBCC,
        subject: `Re: ${emailFocus.asunto}`,
        body: respuestaRapida,
        parentMessageId: emailFocus.mensaje_id,
        threadId: emailFocus.thread_id,
        attachments: adjuntosLocal
      });
      toast.success("✅ Respuesta enviada.");
      const nuevaRpta = {
        id: res.data?.id || ("em_reply_" + Date.now()),
        de: acc.email,
        para: emailFocus.de,
        asunto: `Re: ${emailFocus.asunto}`,
        cuerpo: respuestaRapida,
        fecha: new Date().toISOString(),
        carpeta: 'enviados',
        leido: true,
        adjuntos: adjuntosLocal,
        deal_id: emailFocus.deal_id,
        account_id: acc.id,
        user_id: db.usuario?.id,
        creado_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
        creado: new Date().toISOString(),
        thread_id: emailFocus.thread_id,
        mensaje_id: res.data?.messageId || null
      };
      setDb(prev => ({
        ...prev,
        emails: [nuevaRpta, ...(prev.emails || []).filter(e => e.id !== nuevaRpta.id)]
      }));
      if (!res.data?.id) {
        const rs = await guardarEnSupa("emails", nuevaRpta);
        if (rs.error) toast.error("Error guardando respuesta: " + rs.error.message);
      }

      setRespuestaRapida("");
      setReplyCC(""); setReplyBCC("");
      setShowCCReply(false); setShowBCCReply(false);
      setAdjuntosLocal([]);
    } catch (e) { toast.error("Error enviando respuesta: " + (e.response?.data?.error || e.message)); }
  };

  return (
    <div style={{ display: "flex", flexDirection: isMobile ? "column" : "row", height: isMobile ? "calc(var(--app-height, 100dvh) - 68px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))" : "calc(100vh - 96px)", background: T.bg1, borderRadius: isMobile ? 8 : 10, overflow: "hidden", border: `1px solid ${T.border}`, boxShadow: "var(--shadow-sm)", position: "relative" }}>
      {/* 1. SIDEBAR CORREOS (Barra superior compacta en móvil, lateral en escritorio) */}
      {isMobile ? (
        <div style={{ background: T.bg0, borderBottom: `1px solid ${T.border}`, padding: "10px 10px 8px", display: "flex", flexDirection: "column", gap: 8, flexShrink: 0 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button onClick={() => setShowRedactar(true)}
              style={{ height: 34, padding: "0 12px", background: T.teal, border: "none", borderRadius: 6, color: T.btnText, fontWeight: 600, fontSize: 12, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, cursor: "pointer", flexShrink: 0 }}
            >
              <Ico k="edit" size={13} /> Redactar
            </button>
            {db.email_accounts && db.email_accounts.length > 0 && (
              <div style={{ flex: 1, minWidth: 0 }}>
                <Sel value={selectedAccountId} onChange={e => { setSelectedAccountId(e.target.value); setEmailFocus(null); }} style={{ width: "100%", height: 34, borderRadius: 6, fontSize: 12, background: T.bg1 }}>
                  {db.email_accounts.map(acc => (
                    <option key={acc.id} value={acc.id}>{acc.email}</option>
                  ))}
                </Sel>
              </div>
            )}
          </div>
          <div className="crm-no-scrollbar" style={{ display: "flex", gap: 6, overflowX: "auto" }}>
            {sidebarItems.map(item => {
              const act = carpeta === item.id;
              const count = item.id === "entrada" ? unreadInboxCount : 0;
              return (
                <button key={item.id} type="button" onClick={() => { setCarpeta(item.id); setEmailFocus(null); }}
                  style={{ padding: "5px 10px", borderRadius: 6, display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer", background: act ? T.teal : T.bg1, border: `1px solid ${act ? T.teal : T.border}`, color: act ? T.btnText : T.whiteOff, fontSize: 12, fontWeight: 600, whiteSpace: "nowrap", flexShrink: 0 }}
                >
                  <Ico k={item.icon} size={13} />
                  <span>{t(item.label)}</span>
                  {count > 0 && <span style={{ background: act ? "rgba(255,255,255,0.2)" : T.teal, color: act ? T.btnText : T.btnText, borderRadius: 99, padding: "0 6px", fontSize: 10 }}>{count}</span>}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div style={{ width: 224, background: T.bg0, borderRight: `1px solid ${T.border}`, display: "flex", flexDirection: "column", padding: "16px 12px", flexShrink: 0 }}>
          <button onClick={() => setShowRedactar(true)}
            style={{ width: "100%", height: 36, background: T.teal, border: "none", borderRadius: 6, color: T.btnText, fontWeight: 600, fontSize: 12.5, display: "flex", alignItems: "center", justifyContent: "center", gap: 7, cursor: "pointer", transition: "opacity 0.15s ease", marginBottom: 16 }}
            onMouseEnter={e => { e.currentTarget.style.opacity = "0.9"; }}
            onMouseLeave={e => { e.currentTarget.style.opacity = "1"; }}
          >
            <Ico k="edit" size={14} /> Redactar correo
          </button>

          {db.email_accounts && db.email_accounts.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 10, fontWeight: 600, color: T.whiteDim, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6, paddingLeft: 2 }}>Cuenta Activa</div>
              <Sel value={selectedAccountId} onChange={e => { setSelectedAccountId(e.target.value); setEmailFocus(null); }} style={{ width: "100%", height: 34, borderRadius: 6, fontSize: 12, background: T.bg1 }}>
                {db.email_accounts.map(acc => (
                  <option key={acc.id} value={acc.id}>{acc.email}</option>
                ))}
              </Sel>
            </div>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            {sidebarItems.map(item => {
              const act = carpeta === item.id;
              const count = item.id === "entrada" ? unreadInboxCount : 0;
              return (
                <div key={item.id} onClick={() => { setCarpeta(item.id); setEmailFocus(null); }}
                  style={{ height: 34, padding: "0 10px", borderRadius: 6, display: "flex", alignItems: "center", gap: 9, cursor: "pointer", background: act ? T.bg1 : "transparent", border: act ? `1px solid ${T.border}` : "1px solid transparent", color: act ? T.white : T.whiteOff, transition: "all 0.15s" }}
                  onMouseEnter={e => { if (!act) e.currentTarget.style.background = T.bg2; }}
                  onMouseLeave={e => { if (!act) e.currentTarget.style.background = "transparent"; }}
                >
                  <Ico k={item.icon} size={14} style={{ color: act ? T.white : T.whiteDim }} />
                  <span style={{ fontSize: 12.5, fontWeight: act ? 600 : 500, flex: 1 }}>{t(item.label)}</span>
                  {count > 0 && <span style={{ background: T.teal, color: T.btnText, borderRadius: 99, padding: "1px 7px", fontSize: 10, fontWeight: 600 }}>{count}</span>}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 2. LISTA DE MENSAJES */}
      <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column", background: T.bg1 }}>
        <div style={{ height: 48, borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 18px", gap: 8 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: T.white, letterSpacing: "-0.01em" }}>
            {carpeta === "entrada" ? "Bandeja de Entrada" : carpeta === "enviados" ? "Enviados" : "Borradores"}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {reconnectNeeded && (
              <button
                type="button"
                onClick={() => handleReconnectOAuth(reconnectNeeded.provider)}
                style={{ background: T.teal, border: "none", borderRadius: 6, padding: "5px 11px", color: T.btnText, cursor: "pointer", display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 700 }}
              >
                <Ico k="key" size={13} /> Reconectar {reconnectNeeded.provider === "azure" ? "Outlook" : "Gmail"}
              </button>
            )}
            <button type="button" onClick={handleSync} disabled={syncing} style={{ background: "transparent", border: `1px solid ${T.border}`, borderRadius: 6, padding: "5px 9px", color: T.whiteOff, cursor: syncing ? "wait" : "pointer", display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 500, opacity: syncing ? 0.65 : 1 }}>
              <Ico k="refresh" size={13} /> {syncing ? "Sincronizando..." : "Sincronizar"}
            </button>
          </div>
        </div>

        {reconnectNeeded && (
          <div style={{ padding: "10px 18px", background: "rgba(217,119,6,0.10)", borderBottom: `1px solid rgba(217,119,6,0.28)`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <div style={{ fontSize: 12, color: T.whiteOff }}>
              <strong>Token expirado en {reconnectNeeded.email}:</strong> la autorización de {reconnectNeeded.provider === "azure" ? "Microsoft 365 / Outlook" : "Google"} caducó o requiere renovar permisos.
            </div>
            <button
              type="button"
              onClick={() => handleReconnectOAuth(reconnectNeeded.provider)}
              style={{ background: "#0F172A", color: "#FFFFFF", border: "none", borderRadius: 6, padding: "6px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
            >
              Reconectar ahora
            </button>
          </div>
        )}

        {/* 2.1 TOOLBAR DE ACCIONES MASIVAS */}
        <div style={{ height: 38, borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", padding: "0 18px", background: selectedIds.length > 0 ? T.bg2 : T.bg0, transition: "background 0.15s" }}>
          <div onClick={seleccionarTodo} style={{ width: 15, height: 15, border: `1.5px solid ${selectedIds.length === msgs.length && msgs.length > 0 ? T.teal : T.borderHi}`, borderRadius: 4, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", marginRight: 14, background: selectedIds.length === msgs.length && msgs.length > 0 ? T.teal : T.bg1 }}>
            {selectedIds.length === msgs.length && msgs.length > 0 && <Ico k="check_plain" size={10} style={{ color: T.btnText }} />}
          </div>

          {selectedIds.length > 0 ? (
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: T.white }}>{selectedIds.length} seleccionados</span>
              <button onClick={eliminarSeleccionados} style={{ background: "none", border: "none", color: T.red, cursor: "pointer", display: "flex", alignItems: "center", gap: 5, fontSize: 12, fontWeight: 500 }}><Ico k="trash" size={13} /> Eliminar</button>
              <button onClick={() => marcarSeleccionadosLeidos(true)} style={{ background: "none", border: "none", color: T.white, cursor: "pointer", display: "flex", alignItems: "center", gap: 5, fontSize: 12, fontWeight: 500 }}><Ico k="eye" size={13} /> Marcar leído</button>
              <button onClick={() => setSelectedIds([])} style={{ background: "none", border: "none", color: T.whiteDim, cursor: "pointer", fontSize: 12, fontWeight: 500 }}>Cancelar</button>
            </div>
          ) : (
            <div style={{ fontSize: 11.5, color: T.whiteDim }}>{msgs.length} mensajes</div>
          )}
        </div>

        <div style={{ flex: 1, overflowY: "auto" }}>
          {cargandoFondo && msgs.length === 0 ? (
            <div style={{ display: "flex", flexDirection: "column" }}>
              {[1, 2, 3, 4, 5, 6, 7, 8].map(i => <div key={i} style={{ height: 40, borderBottom: `1px solid ${T.border}`, animation: "pulse 1.5s infinite" }} />)}
            </div>
          ) : msgs.length === 0 ? <div style={{ padding: 20 }}><Vacio text="No hay mensajes en esta carpeta." /></div> : msgs.map(e => {
            const isSel = emailFocus?.id === e.id;
            const isChecked = selectedIds.includes(e.id);
            const deStr = (carpeta === "entrada" ? e.de : e.para) || "Sin remitente";

            return (
              <div key={e.id} onClick={() => { setEmailFocus(e); marcarLeido(e.id); }}
                style={{
                  display: "flex",
                  alignItems: isMobile ? "flex-start" : "center",
                  padding: isMobile ? "10px 12px" : "0 18px",
                  minHeight: isMobile ? 56 : 40,
                  height: isMobile ? "auto" : 40,
                  cursor: "pointer",
                  background: isChecked ? T.bg2 : isSel ? T.bg2 : !e.leido ? T.bg1 : T.bg0,
                  borderBottom: `1px solid ${T.border}`,
                  transition: "background 0.1s",
                  fontSize: 12.5,
                  position: "relative",
                  color: !e.leido ? T.white : T.whiteOff
                }}
                onMouseEnter={ev => { if (!isSel && !isChecked) ev.currentTarget.style.background = T.bg2; }}
                onMouseLeave={ev => { if (!isSel && !isChecked) ev.currentTarget.style.background = !e.leido ? T.bg1 : T.bg0; }}
              >
                {/* CHECKBOX & UNREAD DOT */}
                <div style={{ display: "flex", gap: 8, marginRight: isMobile ? 10 : 14, marginTop: isMobile ? 3 : 0, color: T.whiteFade, alignItems: "center", flexShrink: 0 }}>
                  <div onClick={(ev) => { ev.stopPropagation(); toggleSeleccion(e.id); }}
                    style={{ width: 15, height: 15, border: `1.5px solid ${isChecked ? T.teal : T.borderHi}`, borderRadius: 4, display: "flex", alignItems: "center", justifyContent: "center", background: isChecked ? T.teal : T.bg1, transition: "all 0.15s" }}>
                    {isChecked && <Ico k="check_plain" size={10} style={{ color: T.btnText }} />}
                  </div>
                  <div style={{ width: 6, height: 6, borderRadius: "50%", background: !e.leido ? T.teal : "transparent" }} />
                </div>

                {isMobile ? (
                  <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                      <span style={{ fontWeight: !e.leido ? 700 : 500, color: !e.leido ? T.white : T.whiteOff, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {deStr.split("@")[0]}
                      </span>
                      <span style={{ fontSize: 10.5, color: T.whiteDim, flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>{fdate(e.fecha)}</span>
                    </div>
                    <div style={{ fontWeight: !e.leido ? 600 : 500, color: T.white, fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {e.asunto || "(Sin asunto)"}
                    </div>
                    {e.cuerpo && (
                      <div style={{ fontSize: 11.5, color: T.whiteDim, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {e.cuerpo}
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    {/* SENDER */}
                    <div style={{ width: 156, fontWeight: !e.leido ? 600 : 400, color: !e.leido ? T.white : T.whiteOff, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flexShrink: 0, marginRight: 14 }}>
                      {deStr.split("@")[0]}
                    </div>

                    {/* CONTENT (Subject - Snippet) */}
                    <div style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", paddingRight: 16 }}>
                      <span style={{ fontWeight: !e.leido ? 600 : 500, color: !e.leido ? T.white : T.whiteOff }}>{e.asunto}</span>
                      <span style={{ color: T.whiteDim, marginLeft: 8, fontWeight: 400 }}>— {e.cuerpo}</span>
                    </div>

                    {/* DATE */}
                    <div style={{ width: 76, textAlign: "right", fontSize: 11, fontWeight: !e.leido ? 600 : 400, color: T.whiteDim, flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>
                      {fdate(e.fecha)}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. LECTOR DE MENSAJES (MODAL) */}
      <Modal open={!!emailFocus} onClose={() => setEmailFocus(null)} title="" width="70vw">
        {emailFocus && (
          <div style={{ display: "flex", flexDirection: "column", height: isMobile ? "82dvh" : "90vh", background: "transparent" }}>
            <div style={{ padding: isMobile ? "0 8px 12px" : "0 24px 16px", borderBottom: `1px solid ${T.whiteFade}05`, background: "transparent" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 10, marginBottom: isMobile ? 12 : 20 }}>
                <h2 style={{ margin: 0, fontSize: isMobile ? 17 : 22, fontWeight: 700, color: T.white, letterSpacing: "-0.02em", lineHeight: 1.25, flex: "1 1 200px" }}>{emailFocus.asunto}</h2>
                <div style={{ display: "flex", gap: 8, paddingLeft: isMobile ? 0 : 24, flexWrap: "wrap" }}>
                  <button onClick={() => setShowConv(true)}
                    style={{ height: 32, padding: "0 12px", borderRadius: 8, background: T.tealSoft, border: `1px solid ${T.teal}40`, color: T.teal, cursor: "pointer", fontSize: 11, fontWeight: 800, display: "flex", alignItems: "center", gap: 6, transition: "all 0.2s" }}
                    onMouseEnter={e => { e.currentTarget.style.background = T.tealSoft.replace('0.1', '0.15'); e.currentTarget.style.transform = "scale(1.02)"; }}
                    onMouseLeave={e => { e.currentTarget.style.background = T.tealSoft; e.currentTarget.style.transform = "none"; }}>
                    <Ico k="lightning" size={14} /> CONVERTIR A LEAD
                  </button>
                  <button onClick={() => setEmailFocus(null)}
                    style={{ width: 32, height: 32, borderRadius: 8, background: "rgba(255,255,255,0.05)", border: "none", color: T.whiteDim, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", transition: "all 0.2s" }}
                    onMouseEnter={e => { e.currentTarget.style.background = "rgba(255,255,255,0.1)"; e.currentTarget.style.color = T.white; }}
                    onMouseLeave={e => { e.currentTarget.style.background = "rgba(255,255,255,0.05)"; e.currentTarget.style.color = T.whiteDim; }}>
                    <Ico k="x" size={16} />
                  </button>
                  <button onClick={() => { eliminarDeSupa("emails", emailFocus.id); setEmailFocus(null); }}
                    style={{ width: 32, height: 32, borderRadius: 8, background: T.redS, border: "none", color: T.red, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", transition: "all 0.2s" }}
                    onMouseEnter={e => { e.currentTarget.style.background = T.redS.replace('0.12', '0.18'); e.currentTarget.style.transform = "scale(1.05)"; }}
                    onMouseLeave={e => { e.currentTarget.style.background = T.redS; e.currentTarget.style.transform = "none"; }}>
                    <Ico k="trash" size={16} />
                  </button>
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                <Av text={carpeta === "entrada" ? emailFocus.de : emailFocus.para} color={T.teal} size={48} fs={16} />
                <div style={{ flex: 1 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontSize: 16, fontWeight: 800, color: T.white }}>{carpeta === "entrada" ? emailFocus.de : "Tú"}</span>
                    <span style={{ fontSize: 12, color: T.whiteDim }}>{fdtm(emailFocus.fecha)}</span>
                  </div>
                  <div style={{ fontSize: 13, color: T.whiteDim }}>Para: <span style={{ color: T.whiteFade }}>{carpeta === "entrada" ? "Mí" : emailFocus.para}</span></div>
                </div>
              </div>
            </div>

            <div style={{ flex: 1, padding: "0 24px 12px", minHeight: 0, overflow: "hidden" }}>
              <div style={{ background: "rgba(255,255,255,0.02)", borderRadius: 20, padding: 6, border: `1px solid ${T.whiteFade}08`, height: "100%" }}>
                <HtmlEmail html={emailFocus.html} cuerpo={emailFocus.cuerpo} />

                {/* Adjuntos en el lector */}
                {emailFocus.adjuntos && (
                  <div style={{ marginTop: 24, padding: "16px 0", borderTop: `1px solid ${T.whiteFade}05`, display: "flex", gap: 12 }}>
                    {emailFocus.adjuntos.map((at, i) => (
                      <a key={i} href={at.url} target="_blank" rel="noreferrer" style={{ display: "flex", alignItems: "center", gap: 8, background: "rgba(255,255,255,0.05)", padding: "8px 12px", borderRadius: 10, color: T.white, textDecoration: "none", fontSize: 12, fontWeight: 700 }}>
                        <Ico k="paperclip" size={14} /> {at.name}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* FOOTER: RESPUESTA RÁPIDA (PREMIUM) */}
            <div style={{ padding: "20px 24px", borderTop: `1px solid ${T.whiteFade}08`, background: "rgba(255,255,255,0.01)" }}>
              <div
                onClick={() => {
                  setF({
                    para: emailFocus.de.includes('<') ? emailFocus.de.match(/<([^>]+)>/)?.[1] || emailFocus.de : emailFocus.de,
                    cc: "",
                    bcc: "",
                    asunto: (emailFocus.asunto || "").startsWith("Re:") ? emailFocus.asunto : "Re: " + (emailFocus.asunto || "(Sin asunto)"),
                    cuerpo: "",
                    tipo: "texto",
                    plantillaId: ""
                  });
                  setShowRedactar(true);
                }}
                style={{ background: "rgba(0,0,0,0.2)", border: `1px solid ${T.whiteFade}10`, borderRadius: 16, padding: "16px 24px", cursor: "text", color: T.whiteDim, fontSize: 14, display: "flex", alignItems: "center", gap: 12, transition: "all 0.2s" }}
                onMouseEnter={e => { e.currentTarget.style.background = "rgba(0,0,0,0.3)"; e.currentTarget.style.border = `1px solid ${T.whiteFade}20`; }}
                onMouseLeave={e => { e.currentTarget.style.background = "rgba(0,0,0,0.2)"; e.currentTarget.style.border = `1px solid ${T.whiteFade}10`; }}
              >
                <Ico k="reply" size={18} style={{ color: T.teal }} />
                <span>Haz clic aquí para responder usando el <strong>Editor Completo (Plantillas, IA, Adjuntos)...</strong></span>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* 4. MODAL REDACCIÓN (SUPER CLEAN) */}
      <Modal open={showRedactar} onClose={() => setShowRedactar(false)} title="Nuevo Mensaje" width="95vw">
        <div style={{ padding: "0 12px 20px" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 20 }}>
            <div style={{ display: "flex", gap: 12, alignItems: "flex-end" }}>
              <div style={{ flex: 1 }}><Campo label="Para"><Inp value={f.para} onChange={s("para")} placeholder="ej@ejemplo.com" style={{ background: "rgba(255,255,255,0.02)", border: `1px solid ${T.whiteFade}10` }} /></Campo></div>
              <div style={{ display: "flex", gap: 6, paddingBottom: 6 }}>
                <button onClick={() => setShowCC(!showCC)} style={{ background: showCC ? T.tealSoft : "transparent", border: `1px solid ${showCC ? T.teal : 'rgba(255,255,255,0.1)'}`, borderRadius: 8, padding: "4px 10px", color: showCC ? T.teal : T.whiteDim, fontSize: 11, fontWeight: 700, cursor: "pointer", transition: "all 0.2s" }}>CC</button>
                <button onClick={() => setShowBCC(!showBCC)} style={{ background: showBCC ? T.tealSoft : "transparent", border: `1px solid ${showBCC ? T.teal : 'rgba(255,255,255,0.1)'}`, borderRadius: 8, padding: "4px 10px", color: showBCC ? T.teal : T.whiteDim, fontSize: 11, fontWeight: 700, cursor: "pointer", transition: "all 0.2s" }}>BCC</button>
              </div>
            </div>
            {showCC && <div style={{ animation: "fadeIn 0.2s" }}><Campo label="CC (Copia)"><Inp value={f.cc} onChange={s("cc")} placeholder="cc@ejemplo.com" style={{ background: "rgba(255,255,255,0.02)", border: `1px solid ${T.whiteFade}10` }} /></Campo></div>}
            {showBCC && <div style={{ animation: "fadeIn 0.2s" }}><Campo label="BCC (Copia Oculta)"><Inp value={f.bcc} onChange={s("bcc")} placeholder="bcc@ejemplo.com" style={{ background: "rgba(255,255,255,0.02)", border: `1px solid ${T.whiteFade}10` }} /></Campo></div>}
            <Campo label="Asunto"><Inp value={f.asunto} onChange={s("asunto")} placeholder="Propuesta comercial..." style={{ background: "rgba(255,255,255,0.02)", border: `1px solid ${T.whiteFade}10` }} /></Campo>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <div style={{ display: "flex", gap: 12, alignItems: "center", flex: 1 }}>
              <div style={{ width: 140 }}>
                <Sel value={f.plantillaId} onChange={aplicarTpl} style={{ height: 32, fontSize: 11, background: "rgba(255,255,255,0.05)", border: `1px solid ${T.whiteFade}10` }}>
                  <option value="">— Plantillas —</option>
                  {(db.plantillasEmail || []).filter(p => p).map(p => <option key={p.id} value={p.id}>{p.nombre || p.titulo || p.asunto}</option>)}
                </Sel>
              </div>
              <button
                onClick={() => document.getElementById('compose-attach').click()}
                style={{ background: "rgba(255,255,255,0.05)", border: "none", borderRadius: 8, padding: "6px 12px", color: T.white, fontSize: 11, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}
              >
                <Ico k="paperclip" size={14} /> Adjuntar
              </button>
              <input type="file" id="compose-attach" multiple style={{ display: "none" }} onChange={handleFileChange} />
            </div>
            <button onClick={redactarIA} style={{ background: `linear-gradient(135deg, #7C3AED, ${T.teal})`, border: "none", borderRadius: 8, padding: "6px 14px", color: "#fff", fontSize: 11, fontWeight: 800, cursor: "pointer", boxShadow: "0 4px 12px rgba(124,58,237,0.25)", transition: "all 0.2s" }} onMouseEnter={e => e.currentTarget.style.transform = "scale(1.05)"} onMouseLeave={e => e.currentTarget.style.transform = "scale(1)"}>
              ✨ Redactar con IA
            </button>
            {f.cuerpo.trim() && (
              <button onClick={() => setShowPreviewCompose(true)} style={{ background: "rgba(255,255,255,0.05)", border: `1px solid ${T.teal}40`, borderRadius: 8, padding: "6px 14px", color: T.teal, fontSize: 11, fontWeight: 800, cursor: "pointer", transition: "all 0.2s", marginLeft: 8 }} onMouseEnter={e => e.currentTarget.style.transform = "scale(1.05)"} onMouseLeave={e => e.currentTarget.style.transform = "scale(1)"}>
                <Ico k="eye" size={14} style={{ marginRight: 4 }} /> Vista Previa
              </button>
            )}
          </div>

          <div style={{ borderRadius: 16, overflow: "hidden", border: `1px solid ${T.whiteFade}10`, position: "relative" }}>
            {/* TOOLBAR MODERNA */}
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 16px", background: "rgba(255,255,255,0.03)", borderBottom: `1.5px solid ${T.whiteFade}08`, backdropFilter: "blur(10px)", flexWrap: "wrap" }}>
              <div style={{ display: "flex", background: "rgba(0,0,0,0.2)", borderRadius: 8, padding: 2, gap: 1 }}>
                <button onMouseDown={e => e.preventDefault()} onClick={() => setF({ ...f, tipo: "texto" })} style={{ padding: "4px 8px", borderRadius: 6, border: "none", background: f.tipo === "texto" ? T.teal : "transparent", color: f.tipo === "texto" ? T.btnText : T.whiteDim, fontSize: 10, fontWeight: 800, cursor: "pointer" }}>VISUAL</button>
                <button onMouseDown={e => e.preventDefault()} onClick={() => setF({ ...f, tipo: "html" })} style={{ padding: "4px 8px", borderRadius: 6, border: "none", background: f.tipo === "html" ? T.teal : "transparent", color: f.tipo === "html" ? T.btnText : T.whiteDim, fontSize: 10, fontWeight: 800, cursor: "pointer" }}>CODE</button>
              </div>

              <div style={{ width: 1, height: 16, background: T.whiteFade }} />

              <div style={{ display: "flex", gap: 2 }}>
                {[
                  { k: "bold", cmd: "bold" },
                  { k: "italic", cmd: "italic" },
                  { k: "underline", cmd: "underline" },
                ].map(b => (
                  <button key={b.k} onMouseDown={e => e.preventDefault()} onClick={() => { if (f.tipo === "texto") { document.execCommand(b.cmd, false, null); checkStyles(); } }} style={{ width: 28, height: 28, borderRadius: 6, border: "none", background: activeStyles[b.k] ? T.teal : "transparent", color: activeStyles[b.k] ? T.btnText : T.whiteOff, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }} onMouseEnter={e => { if (!activeStyles[b.k]) e.currentTarget.style.background = "rgba(255,255,255,0.05)"; }} onMouseLeave={e => { if (!activeStyles[b.k]) e.currentTarget.style.background = "transparent"; }}><Ico k={b.k} size={13} /></button>
                ))}
              </div>

              <div style={{ width: 1, height: 16, background: T.whiteFade }} />

              <div style={{ display: "flex", gap: 2 }}>
                {[
                  { k: "align-left", cmd: "justifyLeft" },
                  { k: "align-center", cmd: "justifyCenter" },
                  { k: "align-right", cmd: "justifyRight" },
                ].map(b => (
                  <button key={b.k} onMouseDown={e => e.preventDefault()} onClick={() => { if (f.tipo === "texto") { document.execCommand(b.cmd, false, null); checkStyles(); } }} style={{ width: 28, height: 28, borderRadius: 6, border: "none", background: activeStyles[b.k] ? T.teal : "transparent", color: activeStyles[b.k] ? T.btnText : T.whiteOff, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }} onMouseEnter={e => { if (!activeStyles[b.k]) e.currentTarget.style.background = "rgba(255,255,255,0.05)"; }} onMouseLeave={e => { if (!activeStyles[b.k]) e.currentTarget.style.background = "transparent"; }}><Ico k={b.k} size={13} /></button>
                ))}
              </div>

              <div style={{ marginLeft: "auto", display: "flex", gap: 4 }}>
                {[
                  { k: "link", cmd: "createLink", prompt: "URL:" },
                  { k: "image", cmd: "insertImage", prompt: "URL (Imagen):" },
                  { k: "table", cmd: "insertHTML", val: `<table style="width:100%; border-collapse: collapse; margin: 12px 0; border: 1px solid #e2e8f0;"><tr><td style="border: 1px solid #e2e8f0; padding: 8px;">Col 1</td><td style="border: 1px solid #e2e8f0; padding: 8px;">Col 2</td></tr></table><p><br></p>` },
                  { k: "code", cmd: "insertHTML", val: `<pre style="background: #1e293b; color: #f8fafc; padding: 12px; border-radius: 6px; font-size: 12px; margin: 12px 0;"><code>// Código</code></pre><p><br></p>` },
                  { k: "quote", cmd: "insertHTML", val: `<blockquote style="border-left: 3px solid #06b6d4; padding-left: 12px; margin: 12px 0; color: #64748b; font-style: italic;">"Cita"</blockquote><p><br></p>` },
                ].map(b => (
                  <button key={b.k} onMouseDown={e => e.preventDefault()} onClick={() => { if (f.tipo === "texto") { let v = b.val || null; if (b.prompt) v = prompt(b.prompt); if (v || !b.prompt) { document.execCommand(b.cmd, false, v); checkStyles(); } } }} style={{ width: 28, height: 28, borderRadius: 6, border: "none", background: "transparent", color: T.whiteOff, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }} onMouseEnter={e => e.currentTarget.style.background = "rgba(255,255,255,0.05)"} onMouseLeave={e => e.currentTarget.style.background = "transparent"}><Ico k={b.k} size={13} /></button>
                ))}
                <div style={{ width: 1, height: 16, background: T.whiteFade, margin: "0 4px" }} />
                <button onMouseDown={e => e.preventDefault()} onClick={redactarIA} style={{ background: T.tealSoft, color: T.teal, border: "none", borderRadius: 6, height: 28, padding: "0 10px", fontSize: 10, fontWeight: 800, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}><Ico k="lightning" size={12} /> IA</button>
              </div>
            </div>

            <div style={{ position: "relative" }}>
              {f.tipo === "html" ? (
                <textarea value={f.cuerpo} onChange={s("cuerpo")}
                  style={{ width: "100%", height: "60vh", background: "rgba(0,0,0,0.2)", border: "none", color: T.whiteOff, padding: 20, fontSize: 13, outline: "none", resize: "none", lineHeight: 1.6, fontFamily: "monospace" }}
                  placeholder="Código HTML del mensaje..."
                />
              ) : (
                <div style={{ width: "100%", height: "60vh", background: "#fff", overflowY: "auto" }}>
                  <VisualEditor html={f.cuerpo} onChange={(html) => setF({ ...f, cuerpo: html })} onSelectionChange={checkStyles} style={{ fontSize: 14 }} />
                </div>
              )}
              {adjuntosSubiendo && <div style={{ position: "absolute", bottom: 12, right: 12, fontSize: 10, color: T.teal, fontWeight: 700 }}>Subiendo archivos...</div>}
            </div>
          </div>

          {adjuntosLocal.length > 0 && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
              {adjuntosLocal.map((at, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 6, background: "rgba(255,255,255,0.05)", padding: "4px 10px", borderRadius: 8, border: `1px solid ${T.whiteFade}10` }}>
                  <Ico k="paperclip" size={12} style={{ color: T.teal }} />
                  <span style={{ fontSize: 11, color: T.whiteOff }}>{at.name}</span>
                  <button onClick={() => setAdjuntosLocal(p => p.filter((_, idx) => idx !== i))} style={{ background: "none", border: "none", color: T.red, cursor: "pointer", padding: 0, marginLeft: 4, display: "flex" }}><Ico k="x" size={12} /></button>
                </div>
              ))}
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 24, gap: 12 }}>
            <Btn variant="secundario" onClick={() => setShowRedactar(false)}>Descartar</Btn>
            <Btn onClick={enviarRealista} disabled={simulandoEnvio || adjuntosSubiendo} style={{ padding: "0 32px", height: 44, borderRadius: 12 }}>
              {simulandoEnvio ? "Enviando..." : <><Ico k="send" size={16} style={{ marginRight: 8 }} /> Enviar Ahora</>}
            </Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL CONVERSION A LEAD */}
      <Modal open={showConv} onClose={() => setShowConv(false)} title="Convertir Email en Negociación (Lead)" width={500}>
        <div style={{ padding: 24, display: "flex", flexDirection: "column", gap: 20 }}>
          <Campo label="Título de la Negociación">
            <Inp value={cf.titulo} onChange={e => setCf({ ...cf, titulo: e.target.value })} placeholder="Ej. Propuesta Software Acme" />
          </Campo>

          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            <Campo label="Pipeline">
              <Sel value={cf.pipeline_id} onChange={e => {
                const pid = e.target.value;
                const pl = db.pipelines.find(p => p.id === pid);
                setCf({ ...cf, pipeline_id: pid, etapa_id: pl?.etapas?.[0]?.id || "" });
              }}>
                {db.pipelines.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </Sel>
            </Campo>

            <Campo label="Etapa Inicial">
              <Sel value={cf.etapa_id} onChange={e => setCf({ ...cf, etapa_id: e.target.value })}>
                {db.pipelines.find(p => p.id === cf.pipeline_id)?.etapas.map(et => (
                  <option key={et.id} value={et.id}>{et.nombre}</option>
                ))}
              </Sel>
            </Campo>
          </div>

          <div style={{ background: "rgba(20,184,166,0.05)", padding: 16, borderRadius: 12, border: `1px solid ${T.teal}20`, display: "flex", gap: 12, alignItems: "center" }}>
            <Av text={emailFocus?.de} size={32} color={T.teal} />
            <div style={{ fontSize: 12, color: T.whiteDim }}>
              Se asignará automáticamente al contacto: <strong style={{ color: T.white }}>{emailFocus?.de}</strong>
            </div>
          </div>

          <div style={{ display: "flex", gap: 12, marginTop: 12 }}>
            <Btn variant="secundario" onClick={() => setShowConv(false)} full>Cancelar</Btn>
            <Btn onClick={handleConvert} full style={{ background: T.teal, color: T.btnText }}>Crear Lead ahora</Btn>
          </div>
        </div>
      </Modal>
      {/* MODAL VISTA PREVIA REDACCIÓN */}
      <Modal open={showPreviewCompose} onClose={() => setShowPreviewCompose(false)} title="Vista Previa del Mensaje" width={800}>
        <div style={{ background: "#fff", borderRadius: 12, padding: 0, overflow: "hidden", border: `1px solid ${T.border}` }}>
          {f.tipo === "html" ? (
            <iframe
              title="Preview Compose"
              srcDoc={f.cuerpo}
              style={{ width: "100%", height: "500px", border: "none" }}
            />
          ) : (
            <div style={{ padding: 40, color: "#1e293b", whiteSpace: "pre-wrap", minHeight: 300, fontFamily: "sans-serif" }}>
              {f.cuerpo}
            </div>
          )}
        </div>
        <Btn onClick={() => setShowPreviewCompose(false)} style={{ marginTop: 20 }} full>Continuar Editando</Btn>
      </Modal>
    </div>
  );
};

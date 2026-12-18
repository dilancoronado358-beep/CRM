import { useState, useEffect, useRef } from "react";
import { T } from "../theme";
import { Btn, Inp, Sel, Campo, Modal, Ico } from "../components/ui";
import { getApiUrl, uid } from "../utils";
import { sileo as toast } from "../utils/sileo";
import { io } from "socket.io-client";
import { useIsMobile } from "../hooks/useIsMobile";

function ChannelIcon({ channel, size = 16 }) {
  if (channel === "instagram") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
        <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
        <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
    </svg>
  );
}

const CHANNEL_META = {
  instagram: {
    label: "Instagram Direct",
    shortLabel: "Instagram",
    sourceTag: "Instagram",
    dealTag: "instagram",
    connectTitle: "Conectar Instagram Direct",
    connectSubtitle: "Recibe y responde mensajes directos reales de tu cuenta Profesional de Instagram en tiempo real",
    tokenLabel: "Access Token (Instagram Login o Page Access Token)",
    tokenPlaceholder: "IGA... o EAA...",
    idLabel: "Instagram Account ID (opcional — se detecta automáticamente)",
    idPlaceholder: "Ej. 17841400000000000 (puedes dejarlo vacío)",
    steps: [
      "Convierte tu cuenta de Instagram a Profesional (Empresa o Creador) y vincúlala a tu Fanpage de Facebook si usarás Page Token.",
      "En Meta for Developers (developers.facebook.com), abre tu App → agrega Instagram (o Messenger) y genera un Access Token con permiso instagram_manage_messages.",
      "Pega el token aquí al lado (puedes dejar el ID vacío: el CRM detectará tu cuenta @usuario automáticamente)."
    ]
  },
  facebook: {
    label: "Facebook Messenger",
    shortLabel: "Facebook",
    sourceTag: "Facebook Messenger",
    dealTag: "facebook",
    connectTitle: "Conectar Facebook Messenger",
    connectSubtitle: "Recibe y responde los mensajes reales de tu Fanpage de Facebook en tiempo real desde tu VPS",
    tokenLabel: "Page Access Token (o User Token con pages_messaging)",
    tokenPlaceholder: "EAA...",
    idLabel: "Page ID (opcional — se detecta automáticamente)",
    idPlaceholder: "Ej. 108374321234567 (puedes dejarlo vacío)",
    steps: [
      "Asegúrate de ser administrador de la Fanpage de Facebook que deseas vincular.",
      "En Meta for Developers (developers.facebook.com), crea o abre tu App → añade Messenger → genera un Page Access Token para tu Página (permisos pages_messaging y pages_show_list).",
      "Pega el token aquí al lado. Si tu Fanpage tiene un Instagram Business vinculado, también quedará listo automáticamente."
    ]
  }
};

export function MetaChatView({ channel = "instagram", db, setDb, guardarEnSupa }) {
  const isMobile = useIsMobile(820);
  const cfg = CHANNEL_META[channel] || CHANNEL_META.instagram;
  const API_URL = getApiUrl(db);
  const orgId = db.usuario?.org_id || "default";

  // Estado de conexión y configuración
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [account, setAccount] = useState(null);
  const [hasOAuth, setHasOAuth] = useState(false);
  const [savedAppId, setSavedAppId] = useState("");
  const [webhookUrl, setWebhookUrl] = useState(`${API_URL}/api/meta/webhook`);
  const [oauthCallbackUrl, setOauthCallbackUrl] = useState(`${API_URL}/api/meta/oauth/callback`);
  const [verifyToken, setVerifyToken] = useState("ensing_meta_webhook_2026");

  // Setup UI
  const [setupMode, setSetupMode] = useState("token"); // "token" | "oauth"
  const [accessToken, setAccessToken] = useState("");
  const [accountIdInput, setAccountIdInput] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState("");

  // OAuth Config UI
  const [editingOAuth, setEditingOAuth] = useState(false);
  const [appIdInput, setAppIdInput] = useState("");
  const [appSecretInput, setAppSecretInput] = useState("");
  const [verifyTokenInput, setVerifyTokenInput] = useState("ensing_meta_webhook_2026");
  const [savingOAuth, setSavingOAuth] = useState(false);

  // Selector de Fanpage (si OAuth o Token detecta varias páginas)
  const [pageSelection, setPageSelection] = useState(null); // { selectionId, pages }
  const [selectingPage, setSelectingPage] = useState(false);

  // Modal Webhook info
  const [showWebhookModal, setShowWebhookModal] = useState(false);

  // Chats y mensajes en vivo
  const [chats, setChats] = useState([]);
  const [chatWarning, setChatWarning] = useState("");
  const [search, setSearch] = useState("");
  const [activeChatId, setActiveChatId] = useState(null);
  const [messages, setMessages] = useState({});
  const [loadingChats, setLoadingChats] = useState(false);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [inputMsg, setInputMsg] = useState("");
  const [sending, setSending] = useState(false);

  // Modal Enviar a Pipeline
  const [showLink, setShowLink] = useState(false);
  const [linkSaving, setLinkSaving] = useState(false);
  const [linkForm, setLinkForm] = useState({ nombre: "", telefono: "", titulo: "", pipeline_id: "", etapa_id: "", valor: "" });

  const fileInputRef = useRef(null);
  const activeChatRef = useRef(null);
  const endRef = useRef(null);

  useEffect(() => { activeChatRef.current = activeChatId; }, [activeChatId]);

  const copyText = (val, label) => {
    navigator.clipboard?.writeText(val).then(() => toast.success(`${label} copiado.`)).catch(() => {});
  };

  const fetchChats = async () => {
    setLoadingChats(true);
    setChatWarning("");
    try {
      const res = await fetch(`${API_URL}/api/meta/${channel}/chats?orgId=${encodeURIComponent(orgId)}`);
      const data = await res.json();
      if (data.ok && Array.isArray(data.chats)) {
        setChats(data.chats);
        if (data.warning) setChatWarning(data.warning);
      } else if (data.error) {
        setChatWarning(data.error);
      }
    } catch (e) {
      setChatWarning("No se pudo sincronizar con el servidor Meta en el VPS.");
    } finally {
      setLoadingChats(false);
    }
  };

  const fetchStatus = async () => {
    setLoadingStatus(true);
    try {
      const res = await fetch(`${API_URL}/api/meta/status?orgId=${encodeURIComponent(orgId)}`);
      const data = await res.json();
      if (data.ok) {
        setHasOAuth(Boolean(data.hasOAuth));
        setSavedAppId(data.appId || "");
        setAppIdInput(data.appId || "");
        if (data.verifyToken) {
          setVerifyToken(data.verifyToken);
          setVerifyTokenInput(data.verifyToken);
        }
        if (data.webhookUrl) setWebhookUrl(data.webhookUrl);
        if (data.oauthCallbackUrl) setOauthCallbackUrl(data.oauthCallbackUrl);
        const acc = data[channel] || null;
        setAccount(acc);
        if (acc) fetchChats();
      }
    } catch (_) {
      setConnectError("No se pudo contactar con el servidor en el VPS.");
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    fetchStatus();

    const socket = io(API_URL, { query: { org_id: orgId }, transports: ["websocket", "polling"] });
    const onConnect = () => socket.emit("join_org", orgId);
    socket.on("connect", onConnect);
    if (socket.connected) onConnect();

    socket.on("meta_status_updated", (payload) => {
      const acc = payload?.[channel] || null;
      setAccount(acc);
      if (acc) fetchChats();
      else {
        setChats([]);
        setMessages({});
        setActiveChatId(null);
      }
    });

    socket.on("meta_message", (msg) => {
      if (!msg || msg.channel !== channel || !msg.recipientId) return;
      const cid = String(msg.recipientId);
      setMessages(prev => {
        const list = prev[cid] || [];
        if (list.some(m => String(m.id) === String(msg.id))) return prev;
        return { ...prev, [cid]: [...list, msg] };
      });
      const preview = msg.body || (msg.attachments?.[0]?.type === "image" ? "Imagen adjunta" : msg.attachments?.[0] ? "Archivo adjunto" : "");
      setChats(prev => {
        const exists = prev.find(c => String(c.id) === cid);
        const updated = exists
          ? {
              ...exists,
              name: msg.chatName || exists.name,
              username: msg.username || exists.username,
              picture: msg.picture || exists.picture,
              timestamp: msg.timestamp,
              lastMessage: { body: preview, fromMe: msg.fromMe },
              unreadCount: activeChatRef.current === cid || msg.fromMe ? 0 : (exists.unreadCount || 0) + 1
            }
          : {
              id: cid,
              conversationId: msg.conversationId || "",
              recipientId: cid,
              name: msg.chatName || (channel === "instagram" ? `Usuario IG ${cid.slice(-5)}` : `Usuario FB ${cid.slice(-5)}`),
              username: msg.username || "",
              picture: msg.picture || "",
              unreadCount: msg.fromMe ? 0 : 1,
              timestamp: msg.timestamp,
              lastMessage: { body: preview, fromMe: msg.fromMe }
            };
        const rest = prev.filter(c => String(c.id) !== cid);
        return [updated, ...rest].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      });
      if (activeChatRef.current === cid) {
        setTimeout(() => endRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
      }
    });

    const onWindowMessage = (event) => {
      const data = event.data;
      if (!data || data.type !== "meta_oauth_result") return;
      if (!data.ok) {
        setConnectError(data.error || "No se completó la autenticación con Meta.");
        toast.error(data.error || "Error conectando con Meta");
        return;
      }
      if (data.needsPageSelection && Array.isArray(data.pages)) {
        setPageSelection({ selectionId: data.selectionId, pages: data.pages });
        return;
      }
      toast.success(data.message || `${cfg.label} conectado correctamente.`);
      fetchStatus();
    };
    window.addEventListener("message", onWindowMessage);

    return () => {
      socket.disconnect();
      window.removeEventListener("message", onWindowMessage);
    };
  }, [API_URL, orgId, channel]);

  const handleSaveOAuthConfig = async () => {
    if (!appIdInput.trim() || (!appSecretInput.trim() && !hasOAuth)) {
      toast.error("Ingresa tu Meta App ID y App Secret.");
      return;
    }
    setSavingOAuth(true);
    setConnectError("");
    try {
      const res = await fetch(`${API_URL}/api/meta/config`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appId: appIdInput.trim(),
          appSecret: appSecretInput.trim(),
          verifyToken: verifyTokenInput.trim() || "ensing_meta_webhook_2026"
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Error guardando configuración");
      setHasOAuth(Boolean(data.hasOAuth));
      setSavedAppId(data.appId || "");
      setVerifyToken(data.verifyToken || verifyToken);
      setEditingOAuth(false);
      setAppSecretInput("");
      toast.success("Credenciales de Meta App guardadas en el VPS.");
    } catch (e) {
      setConnectError(e.message);
      toast.error(e.message);
    } finally {
      setSavingOAuth(false);
    }
  };

  const handleStartOAuth = () => {
    setConnectError("");
    const url = `${API_URL}/api/meta/oauth/start?orgId=${encodeURIComponent(orgId)}&channel=${channel}`;
    const w = 640, h = 720;
    const left = window.screenX + (window.outerWidth - w) / 2;
    const top = window.screenY + (window.outerHeight - h) / 2;
    window.open(url, "meta_oauth_popup", `width=${w},height=${h},left=${left},top=${top},resizable=yes,scrollbars=yes`);
  };

  const handleConnectToken = async () => {
    if (!accessToken.trim()) {
      toast.error("Pega tu Access Token de Meta.");
      return;
    }
    setConnecting(true);
    setConnectError("");
    try {
      const payload = channel === "instagram"
        ? { orgId, accessToken: accessToken.trim(), igAccountId: accountIdInput.trim() }
        : { orgId, accessToken: accessToken.trim(), pageId: accountIdInput.trim(), autoConnectInstagram: true };
      const res = await fetch(`${API_URL}/api/meta/${channel}/connect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "No se pudo validar el token en Meta.");

      if (data.needsPageSelection && Array.isArray(data.pages)) {
        setPageSelection({ selectionId: data.selectionId, pages: data.pages });
        return;
      }

      const acc = data[channel] || null;
      setAccount(acc);
      setAccessToken("");
      setAccountIdInput("");
      toast.success(`${cfg.label} conectado correctamente.`);
      fetchChats();
    } catch (e) {
      setConnectError(e.message);
      toast.error(e.message);
    } finally {
      setConnecting(false);
    }
  };

  const handleSelectPage = async (pageId) => {
    if (!pageSelection?.selectionId) return;
    setSelectingPage(true);
    try {
      const res = await fetch(`${API_URL}/api/meta/select-page`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ selectionId: pageSelection.selectionId, pageId, orgId })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Error vinculando Fanpage");
      setPageSelection(null);
      setAccount(data[channel] || null);
      toast.success("Página vinculada correctamente.");
      if (data[channel]) fetchChats();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSelectingPage(false);
    }
  };

  const handleDisconnect = async () => {
    if (!confirm(`¿Desconectar ${cfg.label} del CRM?`)) return;
    try {
      await fetch(`${API_URL}/api/meta/disconnect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, channel })
      });
      setAccount(null);
      setChats([]);
      setMessages({});
      setActiveChatId(null);
      toast.success(`${cfg.label} desconectado.`);
    } catch (e) {
      toast.error(e.message);
    }
  };

  const selectChat = async (chat) => {
    const cid = String(chat.id);
    setActiveChatId(cid);
    setChats(prev => prev.map(c => String(c.id) === cid ? { ...c, unreadCount: 0 } : c));
    setLoadingMsgs(true);
    try {
      const q = new URLSearchParams({
        orgId,
        conversationId: chat.conversationId || "",
        recipientId: chat.recipientId || cid
      });
      const res = await fetch(`${API_URL}/api/meta/${channel}/messages?${q.toString()}`);
      const data = await res.json();
      if (data.ok && Array.isArray(data.messages)) {
        setMessages(prev => ({ ...prev, [cid]: data.messages }));
      }
    } catch (_) {}
    finally {
      setLoadingMsgs(false);
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: "auto" }), 60);
    }
  };

  const activeChat = chats.find(c => String(c.id) === String(activeChatId)) || null;

  const handleSend = async () => {
    if (!inputMsg.trim() || !activeChat || sending) return;
    const text = inputMsg.trim();
    setInputMsg("");
    setSending(true);
    try {
      const res = await fetch(`${API_URL}/api/meta/${channel}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orgId,
          recipientId: activeChat.recipientId || activeChat.id,
          conversationId: activeChat.conversationId || "",
          text
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Error enviando mensaje");
    } catch (e) {
      toast.error(e.message);
      setInputMsg(text);
    } finally {
      setSending(false);
    }
  };

  const handleFilePick = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !activeChat) return;
    if (file.size > 15 * 1024 * 1024) {
      toast.error("El archivo supera el límite de 15 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      setSending(true);
      try {
        const res = await fetch(`${API_URL}/api/meta/${channel}/send`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            orgId,
            recipientId: activeChat.recipientId || activeChat.id,
            conversationId: activeChat.conversationId || "",
            mediaBase64: reader.result,
            fileName: file.name,
            mimeType: file.type || "application/octet-stream"
          })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || "No se pudo enviar el archivo");
        toast.success("Archivo enviado.");
      } catch (err) {
        toast.error(err.message);
      } finally {
        setSending(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const openLinkModal = () => {
    if (!activeChat) return;
    const defaultPl = db.pipelines?.[0];
    setLinkForm({
      nombre: activeChat.name || "",
      telefono: activeChat.username ? `@${activeChat.username}` : "",
      titulo: activeChat.name || `Lead ${cfg.shortLabel}`,
      pipeline_id: defaultPl?.id || "",
      etapa_id: defaultPl?.etapas?.[0]?.id || "",
      valor: ""
    });
    setShowLink(true);
  };

  const handleVincularPipeline = async () => {
    if (!linkForm.pipeline_id) return toast.error("Selecciona un pipeline.");
    setLinkSaving(true);
    try {
      const hoy = new Date().toISOString().slice(0, 10);
      const plSel = (db.pipelines || []).find(p => p.id === linkForm.pipeline_id);
      const etapaId = linkForm.etapa_id || plSel?.etapas?.[0]?.id || "";
      const nombre = (linkForm.nombre || "").trim() || activeChat?.name || `Contacto ${cfg.shortLabel}`;
      const valor = Number(linkForm.valor) || 0;

      const contacto = {
        id: "c" + uid(),
        nombre,
        telefono: (linkForm.telefono || "").trim(),
        email: "",
        estado: "lead",
        fuente: cfg.sourceTag,
        score: 60,
        responsable: db.usuario?.name || "",
        notas: activeChat?.username ? `${cfg.label}: @${activeChat.username}` : `Vinculado desde ${cfg.label} (ID: ${activeChat?.recipientId || ""})`,
        creado: hoy
      };
      const deal = {
        id: "d" + uid(),
        titulo: (linkForm.titulo || nombre).trim(),
        contacto_id: contacto.id,
        pipeline_id: linkForm.pipeline_id,
        etapa_id: etapaId,
        valor,
        prob: 20,
        responsable: db.usuario?.name || "",
        etiquetas: [cfg.dealTag],
        notas: `Creado desde ${cfg.label}`,
        creado: hoy
      };
      setDb(d => ({ ...d, contactos: [contacto, ...(d.contactos || [])], deals: [deal, ...(d.deals || [])] }));
      await guardarEnSupa("contactos", contacto);
      await guardarEnSupa("deals", deal);
      setShowLink(false);
      toast.success(`Lead "${deal.titulo}" creado en ${plSel?.nombre || "Pipeline"}.`);
    } catch (e) {
      toast.error("Error al vincular: " + e.message);
    } finally {
      setLinkSaving(false);
    }
  };

  // ── MODAL SELECTOR DE FANPAGE (COMPARTIDO) ─────────────────────────────────
  const renderPageSelectionModal = () => (
    <Modal open={Boolean(pageSelection)} onClose={() => setPageSelection(null)} title="Seleccionar Fanpage de Meta" width={520}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ fontSize: 12.5, color: T.whiteDim }}>
          Se encontraron varias Fanpages en tu cuenta. Selecciona la que deseas conectar a Ensing CRM:
        </div>
        {(pageSelection?.pages || []).map(p => (
          <div key={p.pageId} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "10px 12px", border: `1px solid ${T.border}`, borderRadius: 8, background: T.bg0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
              {p.picture ? (
                <img src={p.picture} alt="" style={{ width: 36, height: 36, borderRadius: "50%", objectFit: "cover", border: `1px solid ${T.border}` }} />
              ) : (
                <div style={{ width: 36, height: 36, borderRadius: "50%", background: T.teal, color: T.btnText, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 13 }}>
                  {(p.pageName || "P").charAt(0).toUpperCase()}
                </div>
              )}
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: T.white, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.pageName}</div>
                <div style={{ fontSize: 11, color: T.whiteDim }}>
                  Page ID: {p.pageId}{p.instagram ? ` · Instagram: @${p.instagram.username}` : " · Sin Instagram vinculado"}
                </div>
              </div>
            </div>
            <Btn variant="primario" size="sm" disabled={selectingPage} onClick={() => handleSelectPage(p.pageId)}>
              Conectar
            </Btn>
          </div>
        ))}
      </div>
    </Modal>
  );

  // ── MODAL INFO WEBHOOK ─────────────────────────────────────────────────────
  const renderWebhookModal = () => (
    <Modal open={showWebhookModal} onClose={() => setShowWebhookModal(false)} title={`Webhook en Tiempo Real (${cfg.shortLabel})`} width={540}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ fontSize: 12.5, color: T.whiteDim, lineHeight: 1.55 }}>
          Para que los mensajes nuevos lleguen al instante sin presionar «Sincronizar», registra estos datos en <strong>Meta for Developers → Webhooks</strong> (suscribiendo los campos <code>messages</code> y <code>messaging_postbacks</code>):
        </div>
        <Campo label="URL de devolución de llamada (Callback URL)">
          <div style={{ display: "flex", gap: 8 }}>
            <Inp value={webhookUrl} readOnly style={{ fontFamily: "monospace", fontSize: 12, flex: 1 }} />
            <Btn variant="secundario" size="sm" onClick={() => copyText(webhookUrl, "URL Webhook")}>Copiar</Btn>
          </div>
        </Campo>
        <Campo label="Token de verificación (Verify Token)">
          <div style={{ display: "flex", gap: 8 }}>
            <Inp value={verifyToken} readOnly style={{ fontFamily: "monospace", fontSize: 12, flex: 1 }} />
            <Btn variant="secundario" size="sm" onClick={() => copyText(verifyToken, "Verify Token")}>Copiar</Btn>
          </div>
        </Campo>
        <Campo label="OAuth Redirect URI (para inicio de sesión 1-Click)">
          <div style={{ display: "flex", gap: 8 }}>
            <Inp value={oauthCallbackUrl} readOnly style={{ fontFamily: "monospace", fontSize: 12, flex: 1 }} />
            <Btn variant="secundario" size="sm" onClick={() => copyText(oauthCallbackUrl, "OAuth URI")}>Copiar</Btn>
          </div>
        </Campo>
      </div>
    </Modal>
  );

  // ── PANTALLA DE CONEXIÓN (NO CONECTADO) ────────────────────────────────────
  if (!account) {
    return (
      <div style={{ maxWidth: 920, margin: "0 auto", display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, padding: "22px 24px" }}>
          {/* ENCABEZADO */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, paddingBottom: 16, borderBottom: `1px solid ${T.border}`, marginBottom: 18 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ width: 36, height: 36, borderRadius: 8, background: T.teal, color: T.btnText, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <ChannelIcon channel={channel} size={18} />
              </div>
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: T.white, letterSpacing: "-0.01em" }}>{cfg.connectTitle}</div>
                <div style={{ fontSize: 12, color: T.whiteDim }}>{cfg.connectSubtitle}</div>
              </div>
            </div>
            <Btn variant="secundario" size="sm" onClick={() => setShowWebhookModal(true)}>
              <Ico k="cog" size={13} /> URLs Webhook / OAuth
            </Btn>
          </div>

          {loadingStatus ? (
            <div style={{ padding: 48, textAlign: "center", color: T.whiteDim, fontSize: 13 }}>Verificando conexión en el servidor VPS...</div>
          ) : (
            <>
              {/* PESTAÑAS DE MÉTODO */}
              <div style={{ display: "inline-flex", background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6, padding: 3, marginBottom: 18 }}>
                {[
                  { id: "token", label: "Token Directo (Rápido)" },
                  { id: "oauth", label: "Inicio de Sesión con Meta (OAuth)" }
                ].map(tab => (
                  <button
                    key={tab.id}
                    onClick={() => { setSetupMode(tab.id); setConnectError(""); }}
                    style={{
                      padding: "6px 14px", fontSize: 12, fontWeight: 600, borderRadius: 4, border: "none", cursor: "pointer",
                      background: setupMode === tab.id ? T.teal : "transparent",
                      color: setupMode === tab.id ? T.btnText : T.whiteDim
                    }}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {setupMode === "token" ? (
                <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.05fr 1fr", gap: 20, alignItems: "start" }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: T.white, textTransform: "uppercase", letterSpacing: ".04em" }}>
                      Pasos de conexión real (Meta Graph API)
                    </div>
                    <div style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6, padding: "13px 14px", display: "flex", flexDirection: "column", gap: 9, fontSize: 12, color: T.whiteOff, lineHeight: 1.5 }}>
                      {cfg.steps.map((s, idx) => (
                        <div key={idx}><strong>{idx + 1}.</strong> {s}</div>
                      ))}
                      <div style={{ paddingTop: 6, borderTop: `1px solid ${T.border}` }}>
                        <a href="https://developers.facebook.com/apps/" target="_blank" rel="noreferrer" style={{ color: T.white, fontWeight: 700, textDecoration: "underline" }}>
                          Abrir Meta for Developers →
                        </a>
                      </div>
                    </div>
                  </div>

                  <div style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8, padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
                    <Campo label={cfg.tokenLabel}>
                      <Inp
                        value={accessToken}
                        onChange={e => setAccessToken(e.target.value)}
                        placeholder={cfg.tokenPlaceholder}
                        style={{ fontFamily: "monospace", fontSize: 12 }}
                      />
                    </Campo>
                    <Campo label={cfg.idLabel}>
                      <Inp
                        value={accountIdInput}
                        onChange={e => setAccountIdInput(e.target.value)}
                        placeholder={cfg.idPlaceholder}
                        style={{ fontFamily: "monospace", fontSize: 12 }}
                      />
                    </Campo>
                    <Btn
                      variant="primario"
                      size="sm"
                      onClick={handleConnectToken}
                      disabled={connecting || !accessToken.trim()}
                      style={{ justifyContent: "center", height: 36 }}
                    >
                      {connecting ? "Verificando con Meta..." : `Verificar y Conectar ${cfg.shortLabel}`}
                    </Btn>
                  </div>
                </div>
              ) : (
                <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.05fr 1fr", gap: 20, alignItems: "start" }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: T.white, textTransform: "uppercase", letterSpacing: ".04em" }}>
                      Conexión OAuth (vincula Facebook e Instagram a la vez)
                    </div>
                    <div style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6, padding: "13px 14px", display: "flex", flexDirection: "column", gap: 8, fontSize: 12, color: T.whiteOff, lineHeight: 1.5 }}>
                      <div><strong>1.</strong> Crea una App tipo <strong>Business</strong> en <a href="https://developers.facebook.com/apps/" target="_blank" rel="noreferrer" style={{ color: T.white, fontWeight: 700 }}>developers.facebook.com</a>.</div>
                      <div><strong>2.</strong> Agrega los productos <strong>Facebook Login for Business</strong>, <strong>Messenger</strong> e <strong>Instagram</strong>.</div>
                      <div><strong>3.</strong> En <em>Valid OAuth Redirect URIs</em> agrega esta URL:</div>
                      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                        <code style={{ flex: 1, fontSize: 11, background: T.bg1, border: `1px solid ${T.border}`, padding: "5px 8px", borderRadius: 4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {oauthCallbackUrl}
                        </code>
                        <Btn variant="secundario" size="sm" onClick={() => copyText(oauthCallbackUrl, "Redirect URI")}>Copiar</Btn>
                      </div>
                      <div><strong>4.</strong> Guarda tu <strong>App ID</strong> y <strong>App Secret</strong> aquí al lado (una sola vez) y haz clic en conectar.</div>
                    </div>
                  </div>

                  <div style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8, padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
                    {hasOAuth && !editingOAuth ? (
                      <>
                        <div style={{ fontSize: 12.5, color: T.white, fontWeight: 600 }}>Meta App configurada (App ID: <code>{savedAppId}</code>)</div>
                        <div style={{ fontSize: 12, color: T.whiteDim, lineHeight: 1.5 }}>
                          Se abrirá la ventana oficial de Meta para elegir tu Fanpage y cuenta de Instagram Business con tokens permanentes.
                        </div>
                        <Btn variant="primario" size="sm" onClick={handleStartOAuth} style={{ justifyContent: "center", height: 38 }}>
                          <ChannelIcon channel={channel} size={15} /> Iniciar sesión con Facebook / Meta
                        </Btn>
                        <Btn variant="secundario" size="sm" onClick={() => setEditingOAuth(true)} style={{ justifyContent: "center" }}>
                          Cambiar App ID / Secret
                        </Btn>
                      </>
                    ) : (
                      <>
                        <Campo label="Meta App ID">
                          <Inp value={appIdInput} onChange={e => setAppIdInput(e.target.value)} placeholder="Ej. 112233445566778" style={{ fontFamily: "monospace", fontSize: 12 }} />
                        </Campo>
                        <Campo label="Meta App Secret">
                          <Inp type="password" value={appSecretInput} onChange={e => setAppSecretInput(e.target.value)} placeholder={hasOAuth ? "Dejar vacío para conservar el actual" : "Ej. a1b2c3d4e5f6..."} style={{ fontFamily: "monospace", fontSize: 12 }} />
                        </Campo>
                        <Campo label="Webhook Verify Token">
                          <Inp value={verifyTokenInput} onChange={e => setVerifyTokenInput(e.target.value)} style={{ fontFamily: "monospace", fontSize: 12 }} />
                        </Campo>
                        <div style={{ display: "flex", gap: 8 }}>
                          {hasOAuth && <Btn variant="secundario" size="sm" onClick={() => setEditingOAuth(false)}>Cancelar</Btn>}
                          <Btn variant="primario" size="sm" onClick={handleSaveOAuthConfig} disabled={savingOAuth || !appIdInput.trim()} style={{ flex: 1, justifyContent: "center" }}>
                            {savingOAuth ? "Guardando..." : "Guardar Credenciales Meta"}
                          </Btn>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              {connectError && (
                <div style={{ marginTop: 14, fontSize: 12, color: T.red, background: T.redS, border: `1px solid ${T.red}40`, borderRadius: 6, padding: "9px 12px", lineHeight: 1.45 }}>
                  {connectError}
                </div>
              )}
            </>
          )}
        </div>

        {/* BARRA COMPACTA DE WEBHOOK */}
        <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, padding: "12px 18px", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <div style={{ fontSize: 12, color: T.whiteDim }}>
            <strong style={{ color: T.white }}>Webhook HTTPS listo en tu VPS:</strong>{" "}
            <code style={{ color: T.white, fontSize: 11.5 }}>{webhookUrl}</code>{" · "}
            Token: <code style={{ color: T.white, fontSize: 11.5 }}>{verifyToken}</code>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <Btn variant="secundario" size="sm" onClick={() => copyText(webhookUrl, "URL Webhook")}>Copiar URL</Btn>
            <Btn variant="secundario" size="sm" onClick={() => copyText(verifyToken, "Verify Token")}>Copiar Token</Btn>
          </div>
        </div>

        {renderPageSelectionModal()}
        {renderWebhookModal()}
      </div>
    );
  }

  // ── BANDEJA EN VIVO (CONECTADO) ────────────────────────────────────────────
  const filteredChats = chats.filter(c => {
    if (!search.trim()) return true;
    const s = search.toLowerCase();
    return (c.name || "").toLowerCase().includes(s) || (c.username || "").toLowerCase().includes(s) || String(c.recipientId || "").includes(s);
  });

  const activeMsgs = activeChatId ? (messages[String(activeChatId)] || []) : [];

  return (
    <div style={{ display: "flex", flexDirection: "column", height: isMobile ? "calc(var(--app-height, 100dvh) - 68px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))" : "calc(100vh - 96px)", background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, overflow: "hidden" }}>
      {/* HEADER */}
      <div style={{ minHeight: 52, padding: isMobile ? "8px 12px" : "0 18px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, flexShrink: 0, background: T.bg1 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          <div style={{ width: 30, height: 30, borderRadius: 6, background: T.teal, color: T.btnText, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <ChannelIcon channel={channel} size={15} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {channel === "instagram" ? (account.username ? `@${account.username}` : account.name) : account.pageName}
            </div>
            <div style={{ fontSize: 11, color: T.whiteDim, display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#10B981", flexShrink: 0 }} />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {cfg.label} conectado
                {!isMobile && channel === "instagram" && account.igAccountId ? ` · ID ${account.igAccountId}` : ""}
                {!isMobile && channel === "facebook" && account.pageId ? ` · Page ${account.pageId}` : ""}
              </span>
            </div>
          </div>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <Btn variant="secundario" size="sm" onClick={() => setShowWebhookModal(true)} style={{ padding: isMobile ? "5px 8px" : undefined }}>
            Webhook
          </Btn>
          <Btn variant="secundario" size="sm" onClick={fetchChats} disabled={loadingChats} style={{ padding: isMobile ? "5px 7px" : undefined }}>
            <Ico k="refresh" size={13} />{!isMobile && (loadingChats ? " Sincronizando..." : " Sincronizar")}
          </Btn>
          <Btn variant="secundario" size="sm" onClick={handleDisconnect} style={{ color: T.red, padding: isMobile ? "5px 8px" : undefined }}>
            {isMobile ? "Salir" : "Desconectar"}
          </Btn>
        </div>
      </div>

      {chatWarning && (
        <div style={{ padding: "7px 14px", background: T.bg0, borderBottom: `1px solid ${T.border}`, fontSize: 11.5, color: T.whiteDim, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <span><strong>Aviso Meta API:</strong> {chatWarning}</span>
          <button onClick={() => setChatWarning("")} style={{ background: "none", border: "none", cursor: "pointer", color: T.whiteDim, fontSize: 13 }}>×</button>
        </div>
      )}

      {/* CUERPO 2 COLUMNAS */}
      <div style={{ flex: 1, display: "flex", minHeight: 0, overflow: "hidden" }}>
        {/* LISTA DE CONVERSACIONES */}
        <div style={{ width: isMobile ? "100%" : 296, borderRight: isMobile ? "none" : `1px solid ${T.border}`, display: isMobile && activeChat ? "none" : "flex", flexDirection: "column", background: T.bg0, flexShrink: 0 }}>
          <div style={{ padding: 10, borderBottom: `1px solid ${T.border}`, background: T.bg1 }}>
            <div style={{ position: "relative" }}>
              <Ico k="search" size={13} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: T.whiteDim }} />
              <Inp value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar conversación..." style={{ paddingLeft: 30, height: 32, fontSize: 12 }} />
            </div>
          </div>
          <div style={{ flex: 1, overflowY: "auto" }}>
            {filteredChats.length === 0 ? (
              <div style={{ padding: 28, textAlign: "center", fontSize: 12, color: T.whiteDim, lineHeight: 1.5 }}>
                {loadingChats ? "Cargando conversaciones reales..." : "Sin conversaciones todavía. Cuando te escriban por " + cfg.shortLabel + " aparecerán aquí automáticamente."}
              </div>
            ) : filteredChats.map(c => {
              const isAct = String(c.id) === String(activeChatId);
              return (
                <div
                  key={c.id}
                  onClick={() => selectChat(c)}
                  style={{
                    padding: "11px 14px", borderBottom: `1px solid ${T.border}`, cursor: "pointer",
                    background: isAct ? T.bg1 : "transparent",
                    borderLeft: `2.5px solid ${isAct ? T.teal : "transparent"}`,
                    display: "flex", alignItems: "center", gap: 10
                  }}
                >
                  {c.picture ? (
                    <img src={c.picture} alt="" style={{ width: 34, height: 34, borderRadius: "50%", objectFit: "cover", flexShrink: 0, border: `1px solid ${T.border}` }} />
                  ) : (
                    <div style={{ width: 34, height: 34, borderRadius: "50%", background: isAct ? T.teal : T.bg2, color: isAct ? T.btnText : T.white, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 12.5, flexShrink: 0, border: `1px solid ${T.border}` }}>
                      {(c.name || "?").charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 6 }}>
                      <span style={{ fontSize: 12.5, fontWeight: 600, color: T.white, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {channel === "instagram" && c.username ? `@${c.username}` : c.name}
                      </span>
                      {c.timestamp > 0 && (
                        <span style={{ fontSize: 10, color: T.whiteDim, flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>
                          {new Date(c.timestamp * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </span>
                      )}
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginTop: 2 }}>
                      <span style={{ fontSize: 11.5, color: T.whiteDim, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {c.lastMessage?.body || "Sin mensajes"}
                      </span>
                      {c.unreadCount > 0 && (
                        <span style={{ background: T.teal, color: T.btnText, borderRadius: 99, padding: "1px 6px", fontSize: 10, fontWeight: 700, flexShrink: 0 }}>{c.unreadCount}</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* ÁREA DE MENSAJES */}
        <div style={{ flex: 1, display: isMobile && !activeChat ? "none" : "flex", flexDirection: "column", minWidth: 0, background: T.bg0 }}>
          {activeChat ? (
            <>
              <div style={{ height: 52, padding: isMobile ? "0 10px" : "0 18px", borderBottom: `1px solid ${T.border}`, background: T.bg1, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexShrink: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                  {isMobile && (
                    <button
                      type="button"
                      onClick={() => setActiveChatId(null)}
                      aria-label="Volver a conversaciones"
                      style={{ width: 32, height: 32, borderRadius: 6, border: `1px solid ${T.border}`, background: T.bg0, color: T.white, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}
                    >
                      <Ico k="arrow" size={14} style={{ transform: "rotate(180deg)" }} />
                    </button>
                  )}
                  <div style={{ width: 32, height: 32, borderRadius: "50%", background: T.teal, color: T.btnText, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 12, flexShrink: 0 }}>
                    {(activeChat.name || "?").charAt(0).toUpperCase()}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 600, color: T.white, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{activeChat.name}</div>
                    <div style={{ fontSize: 11, color: T.whiteDim, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {[activeChat.username ? `@${activeChat.username}` : "", cfg.label].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                </div>
                <Btn variant="secundario" size="sm" onClick={openLinkModal} style={{ flexShrink: 0 }}>
                  <Ico k="plus" size={12} /> {isMobile ? "Lead" : "Enviar a Pipeline"}
                </Btn>
              </div>

              <div style={{ flex: 1, overflowY: "auto", padding: isMobile ? "12px 10px" : "16px 20px", display: "flex", flexDirection: "column", gap: 8 }}>
                {loadingMsgs ? (
                  <div style={{ textAlign: "center", padding: 30, color: T.whiteDim, fontSize: 12 }}>Cargando historial real...</div>
                ) : activeMsgs.length === 0 ? (
                  <div style={{ textAlign: "center", padding: 30, color: T.whiteDim, fontSize: 12 }}>No hay mensajes recientes en esta conversación.</div>
                ) : activeMsgs.map((m, i) => (
                  <div key={m.id || i} style={{ display: "flex", justifyContent: m.fromMe ? "flex-end" : "flex-start" }}>
                    <div style={{
                      maxWidth: "70%",
                      background: m.fromMe ? T.teal : T.bg1,
                      color: m.fromMe ? T.btnText : T.white,
                      border: m.fromMe ? "none" : `1px solid ${T.border}`,
                      padding: "9px 13px",
                      borderRadius: 8,
                      fontSize: 13,
                      lineHeight: 1.45,
                      whiteSpace: "pre-wrap",
                      display: "flex",
                      flexDirection: "column",
                      gap: 6
                    }}>
                      {Array.isArray(m.attachments) && m.attachments.map((att, ai) => (
                        <div key={ai}>
                          {att.type === "image" ? (
                            <a href={att.url} target="_blank" rel="noreferrer">
                              <img src={att.url} alt={att.name || "imagen"} style={{ maxWidth: 240, maxHeight: 240, borderRadius: 6, display: "block", objectFit: "cover" }} />
                            </a>
                          ) : att.type === "audio" ? (
                            <audio controls src={att.url} style={{ maxWidth: 240, height: 34 }} />
                          ) : att.type === "video" ? (
                            <video controls src={att.url} style={{ maxWidth: 260, maxHeight: 220, borderRadius: 6 }} />
                          ) : (
                            <a href={att.url} target="_blank" rel="noreferrer" download={att.name} style={{ color: "inherit", textDecoration: "underline", fontSize: 12, display: "inline-flex", alignItems: "center", gap: 5 }}>
                              <Ico k="paperclip" size={12} /> {att.name || "Descargar archivo"}
                            </a>
                          )}
                        </div>
                      ))}
                      {m.body && <div>{m.body}</div>}
                      <div style={{ fontSize: 10, opacity: 0.65, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                        {m.timestamp ? new Date(m.timestamp * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""}
                      </div>
                    </div>
                  </div>
                ))}
                <div ref={endRef} />
              </div>

              <div style={{ padding: "10px 16px", background: T.bg1, borderTop: `1px solid ${T.border}`, display: "flex", gap: 8, alignItems: "center", flexShrink: 0 }}>
                <input ref={fileInputRef} type="file" onChange={handleFilePick} style={{ display: "none" }} accept="image/*,audio/*,video/*,.pdf,.doc,.docx,.xls,.xlsx" />
                <Btn variant="secundario" size="sm" onClick={() => fileInputRef.current?.click()} disabled={sending} style={{ height: 36, padding: "0 11px" }} title="Adjuntar imagen, audio o documento">
                  <Ico k="paperclip" size={14} />
                </Btn>
                <Inp
                  value={inputMsg}
                  onChange={e => setInputMsg(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && handleSend()}
                  placeholder={`Escribe un mensaje por ${cfg.label}...`}
                  style={{ flex: 1, height: 36 }}
                />
                <Btn variant="primario" size="sm" onClick={handleSend} disabled={sending || !inputMsg.trim()} style={{ height: 36, padding: "0 16px" }}>
                  <Ico k="send" size={13} /> Enviar
                </Btn>
              </div>
            </>
          ) : (
            <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, color: T.whiteDim }}>
              <ChannelIcon channel={channel} size={28} />
              <div style={{ fontSize: 13 }}>Selecciona una conversación de {cfg.label}</div>
            </div>
          )}
        </div>
      </div>

      {/* MODAL ENVIAR A PIPELINE */}
      <Modal open={showLink} onClose={() => setShowLink(false)} title={`Enviar Contacto de ${cfg.shortLabel} a Pipeline`} width={500}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Pipeline destino">
              <Sel value={linkForm.pipeline_id} onChange={e => {
                const pl = (db.pipelines || []).find(p => p.id === e.target.value);
                setLinkForm(p => ({ ...p, pipeline_id: e.target.value, etapa_id: pl?.etapas?.[0]?.id || "" }));
              }}>
                {(db.pipelines || []).map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </Sel>
            </Campo>
            <Campo label="Etapa inicial">
              <Sel value={linkForm.etapa_id} onChange={e => setLinkForm(p => ({ ...p, etapa_id: e.target.value }))}>
                {((db.pipelines || []).find(p => p.id === linkForm.pipeline_id)?.etapas || []).map(et => (
                  <option key={et.id} value={et.id}>{et.nombre}</option>
                ))}
              </Sel>
            </Campo>
          </div>
          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Nombre del contacto"><Inp value={linkForm.nombre} onChange={e => setLinkForm(p => ({ ...p, nombre: e.target.value }))} /></Campo>
            <Campo label="Teléfono / Usuario"><Inp value={linkForm.telefono} onChange={e => setLinkForm(p => ({ ...p, telefono: e.target.value }))} /></Campo>
          </div>
          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 10 }}>
            <Campo label="Título de la oportunidad"><Inp value={linkForm.titulo} onChange={e => setLinkForm(p => ({ ...p, titulo: e.target.value }))} /></Campo>
            <Campo label="Valor ($)"><Inp type="number" value={linkForm.valor} onChange={e => setLinkForm(p => ({ ...p, valor: e.target.value }))} /></Campo>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" size="sm" onClick={() => setShowLink(false)}>Cancelar</Btn>
            <Btn variant="primario" size="sm" onClick={handleVincularPipeline} disabled={linkSaving || !linkForm.pipeline_id}>
              {linkSaving ? "Creando..." : "Crear Contacto y Lead"}
            </Btn>
          </div>
        </div>
      </Modal>

      {renderPageSelectionModal()}
      {renderWebhookModal()}
    </div>
  );
}

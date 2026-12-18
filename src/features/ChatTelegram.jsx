import { useState, useEffect, useRef } from "react";
import { T } from "../theme";
import { Btn, Inp, Sel, Campo, Modal, Ico } from "../components/ui";
import { getApiUrl, uid } from "../utils";
import { sileo as toast } from "../utils/sileo";
import { io } from "socket.io-client";
import { useIsMobile } from "../hooks/useIsMobile";

export function ChatTelegram({ db, setDb, guardarEnSupa, esAdminGlobal = false }) {
  const isMobile = useIsMobile(820);
  const API_URL = getApiUrl(db);
  const orgId = db.usuario?.org_id || "default";
  const userId = db.usuario?.id || "";
  const userRole = db.usuario?.role || "";

  const [statusLoading, setStatusLoading] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [showConfigEdit, setShowConfigEdit] = useState(false);
  const [apiId, setApiId] = useState("");
  const [apiHash, setApiHash] = useState("");
  const [savingCfg, setSavingCfg] = useState(false);

  const [ready, setReady] = useState(false);
  const [restricted, setRestricted] = useState(false);
  const [acceso, setAcceso] = useState("personal"); // "personal" | "todos"
  const [canManage, setCanManage] = useState(true);
  const [updatingAccess, setUpdatingAccess] = useState(false);
  const [user, setUser] = useState(null);
  const [qr, setQr] = useState("");
  const [qrLoading, setQrLoading] = useState(false);
  const [qrError, setQrError] = useState("");

  // 2FA (verificación en 2 pasos de Telegram)
  const [needs2FA, setNeeds2FA] = useState(false);
  const [hint2FA, setHint2FA] = useState("");
  const [pass2FA, setPass2FA] = useState("");
  const [sending2FA, setSending2FA] = useState(false);

  // Chats y mensajes en vivo
  const [chats, setChats] = useState([]);
  const [search, setSearch] = useState("");
  const [activeChatId, setActiveChatId] = useState(null);
  const [messages, setMessages] = useState({});
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [inputMsg, setInputMsg] = useState("");
  const [sending, setSending] = useState(false);

  // Modal Vincular a Pipeline
  const [showLink, setShowLink] = useState(false);
  const [linkSaving, setLinkSaving] = useState(false);
  const [linkForm, setLinkForm] = useState({ nombre: "", telefono: "", titulo: "", pipeline_id: "", etapa_id: "", valor: "" });

  const socketRef = useRef(null);
  const activeChatRef = useRef(null);
  const endRef = useRef(null);

  useEffect(() => { activeChatRef.current = activeChatId; }, [activeChatId]);

  const sortTgChats = (list) => [...list].sort((a, b) => {
    if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
    if (a.pinned && b.pinned) return (a.tgOrder ?? 0) - (b.tgOrder ?? 0);
    return (b.timestamp || 0) - (a.timestamp || 0);
  });

  const userCanSee = (accMode, ownerId) => {
    if (userRole === "admin") return true;
    if (accMode === "todos") return true;
    return Boolean(userId && ownerId && String(ownerId) === String(userId));
  };

  const fetchChats = async () => {
    try {
      const q = new URLSearchParams({ orgId, userId, userRole });
      const res = await fetch(`${API_URL}/api/telegram/chats?${q.toString()}`);
      const data = await res.json();
      if (data.restricted) {
        setRestricted(true);
        setReady(false);
        setChats([]);
        return;
      }
      if (data.ok && Array.isArray(data.chats)) {
        setChats(sortTgChats(data.chats));
      }
    } catch (_) {}
  };

  const fetchStatusAndInit = async () => {
    setStatusLoading(true);
    try {
      const q = new URLSearchParams({ orgId, userId, userRole });
      const res = await fetch(`${API_URL}/api/telegram/status?${q.toString()}`);
      const data = await res.json();
      if (data.ok) {
        setConfigured(Boolean(data.configured));
        setRestricted(Boolean(data.restricted));
        setAcceso(data.acceso === "todos" ? "todos" : "personal");
        setCanManage(Boolean(data.canManage));
        setReady(Boolean(data.ready) && !data.restricted);
        setUser(data.user || null);
        if (data.qr && !data.restricted) setQr(data.qr);
        if (data.ready && !data.restricted) {
          fetchChats();
        } else if (data.configured && !data.qr && !data.restricted && userRole === "admin") {
          requestQr(false);
        }
      }
    } catch (e) {
      setQrError("No se pudo conectar con el servicio de Telegram.");
    } finally {
      setStatusLoading(false);
    }
  };

  const requestQr = async (force = true) => {
    setQrLoading(true);
    setQrError("");
    setNeeds2FA(false);
    try {
      const res = await fetch(`${API_URL}/api/telegram/start-qr`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, force, userId, acceso })
      });
      const data = await res.json();
      if (data.needsConfig) {
        setConfigured(false);
      } else if (data.ready) {
        if (userCanSee(data.acceso || "personal", data.ownerUserId)) {
          setReady(true);
          setRestricted(false);
          setAcceso(data.acceso === "todos" ? "todos" : "personal");
          setUser(data.user || null);
          fetchChats();
        } else {
          setReady(false);
          setRestricted(true);
        }
      }
    } catch (e) {
      setQrError(e.message || "Error generando código QR");
    } finally {
      setQrLoading(false);
    }
  };

  const handleToggleAccess = async () => {
    const nextAcceso = acceso === "todos" ? "personal" : "todos";
    setUpdatingAccess(true);
    try {
      const res = await fetch(`${API_URL}/api/telegram/access`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, acceso: nextAcceso, userId, userRole })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "No se pudo cambiar la visibilidad");
      setAcceso(nextAcceso);
      toast.success(nextAcceso === "todos" ? "Telegram ahora es Público (Todos pueden verlo)" : "Telegram ahora es Personal (Solo tú y admins)");
    } catch (e) {
      toast.error(e.message);
    } finally {
      setUpdatingAccess(false);
    }
  };

  useEffect(() => {
    fetchStatusAndInit();

    const socket = io(API_URL, { query: { org_id: orgId }, transports: ["websocket", "polling"] });
    socketRef.current = socket;

    const onConnect = () => {
      socket.emit("join_org", orgId);
    };
    socket.on("connect", onConnect);
    if (socket.connected) onConnect();

    socket.on("telegram_config_needed", () => {
      setConfigured(false);
      setQrLoading(false);
    });

    socket.on("telegram_qr", ({ qr: qrData }) => {
      if (qrData) {
        setQr(qrData);
        setQrLoading(false);
        setQrError("");
      }
    });

    socket.on("telegram_2fa_required", ({ hint }) => {
      setNeeds2FA(true);
      setHint2FA(hint || "");
      setQrLoading(false);
    });

    socket.on("telegram_ready", ({ user: u, acceso: accMode = "personal", ownerUserId = "" }) => {
      const allowed = userCanSee(accMode, ownerUserId);
      setAcceso(accMode === "todos" ? "todos" : "personal");
      setCanManage(userRole === "admin" || (Boolean(userId) && String(ownerUserId) === String(userId)));
      if (!allowed) {
        setReady(false);
        setRestricted(true);
        setChats([]);
        setMessages({});
        setActiveChatId(null);
        return;
      }
      setRestricted(false);
      setReady(true);
      setUser(u || null);
      setQr("");
      setNeeds2FA(false);
      setPass2FA("");
      setQrError("");
      toast.success("Telegram conectado correctamente.");
      fetchChats();
    });

    socket.on("telegram_access_updated", ({ acceso: accMode, ownerUserId }) => {
      setAcceso(accMode === "todos" ? "todos" : "personal");
      const allowed = userCanSee(accMode, ownerUserId);
      if (!allowed) {
        setRestricted(true);
        setReady(false);
        setChats([]);
        setMessages({});
        setActiveChatId(null);
      } else {
        setRestricted(false);
        fetchStatusAndInit();
      }
    });

    socket.on("telegram_disconnected", () => {
      setReady(false);
      setRestricted(false);
      setUser(null);
      setChats([]);
      setMessages({});
      setActiveChatId(null);
    });

    socket.on("telegram_error", ({ error }) => {
      setQrLoading(false);
      if (error) setQrError(error);
    });

    socket.on("telegram_message", (msg) => {
      if (!msg?.chatId) return;
      if (!userCanSee(msg.acceso || "personal", msg.ownerUserId || "")) return;
      const cid = String(msg.chatId);
      setMessages(prev => {
        const list = prev[cid] || [];
        if (list.some(m => String(m.id) === String(msg.id))) return prev;
        return { ...prev, [cid]: [...list, msg] };
      });
      setChats(prev => {
        const exists = prev.find(c => String(c.id) === cid);
        const updatedChat = exists
          ? {
              ...exists,
              timestamp: msg.timestamp,
              lastMessage: { body: msg.body, fromMe: msg.fromMe },
              unreadCount: activeChatRef.current === cid || msg.fromMe ? 0 : (exists.unreadCount || 0) + 1
            }
          : {
              id: cid,
              name: msg.chatName || cid,
              username: msg.username || "",
              phone: msg.phone || "",
              isGroup: cid.startsWith("-"),
              pinned: false,
              unreadCount: msg.fromMe ? 0 : 1,
              timestamp: msg.timestamp,
              lastMessage: { body: msg.body, fromMe: msg.fromMe }
            };
        const rest = prev.filter(c => String(c.id) !== cid);
        return sortTgChats([updatedChat, ...rest]);
      });
      if (activeChatRef.current === cid) {
        setTimeout(() => endRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [API_URL, orgId, userId, userRole]);

  const handleSaveConfig = async () => {
    if (!apiId.trim() || !apiHash.trim()) {
      toast.error("Ingresa tu API ID y API Hash de my.telegram.org");
      return;
    }
    setSavingCfg(true);
    setQrError("");
    try {
      const res = await fetch(`${API_URL}/api/telegram/config`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiId: Number(apiId.trim()), apiHash: apiHash.trim(), orgId, userId, acceso })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Error guardando credenciales");
      setConfigured(true);
      setShowConfigEdit(false);
      setQrLoading(true);
      toast.success("Credenciales guardadas. Generando código QR...");
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSavingCfg(false);
    }
  };

  const handleSubmit2FA = async () => {
    if (!pass2FA) return;
    setSending2FA(true);
    try {
      const res = await fetch(`${API_URL}/api/telegram/2fa`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, password: pass2FA })
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || "Contraseña incorrecta");
      toast.info("Verificando acceso...");
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSending2FA(false);
    }
  };

  const handleDisconnect = async () => {
    if (!confirm("¿Desconectar tu cuenta de Telegram del CRM?")) return;
    try {
      await fetch(`${API_URL}/api/telegram/disconnect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, userId, userRole })
      });
      setReady(false);
      setUser(null);
      setChats([]);
      setMessages({});
      setActiveChatId(null);
      setQr("");
      toast.success("Telegram desconectado.");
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
      const q = new URLSearchParams({ orgId, chatId: cid, userId, userRole });
      const res = await fetch(`${API_URL}/api/telegram/messages?${q.toString()}`);
      const data = await res.json();
      if (data.restricted) {
        setRestricted(true);
        setReady(false);
        return;
      }
      if (data.ok && Array.isArray(data.messages)) {
        setMessages(prev => ({ ...prev, [cid]: data.messages }));
      }
    } catch (_) {}
    finally {
      setLoadingMsgs(false);
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: "auto" }), 60);
    }
  };

  const handleSend = async () => {
    if (!inputMsg.trim() || !activeChatId || sending) return;
    const text = inputMsg.trim();
    setInputMsg("");
    setSending(true);
    try {
      const res = await fetch(`${API_URL}/api/telegram/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, chatId: activeChatId, text, userId, userRole })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "No se pudo enviar");
    } catch (e) {
      toast.error("Error enviando mensaje: " + e.message);
      setInputMsg(text);
    } finally {
      setSending(false);
    }
  };

  const activeChat = chats.find(c => String(c.id) === String(activeChatId)) || null;

  const openLinkModal = () => {
    if (!activeChat) return;
    const defaultPl = db.pipelines?.[0];
    setLinkForm({
      nombre: activeChat.name || "",
      telefono: activeChat.phone || (activeChat.username ? `@${activeChat.username}` : ""),
      titulo: activeChat.name || "Lead Telegram",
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
      const nombre = (linkForm.nombre || "").trim() || activeChat?.name || "Contacto Telegram";
      const telefono = (linkForm.telefono || "").trim();
      const valor = Number(linkForm.valor) || 0;

      const contacto = {
        id: "c" + uid(),
        nombre,
        telefono,
        email: "",
        estado: "lead",
        fuente: "Telegram",
        score: 55,
        responsable: db.usuario?.name || "",
        notas: activeChat?.username ? `Telegram: @${activeChat.username}` : "Vinculado desde Telegram",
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
        etiquetas: ["telegram"],
        notas: "Creado desde Telegram",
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

  // ── PANTALLA DE ACCESO RESTRINGIDO (TELEGRAM PRIVADO PARA MANAGER/VENTAS) ──
  if (restricted) {
    return (
      <div style={{ maxWidth: 640, margin: "40px auto", background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, padding: "32px 28px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
        <div style={{ width: 44, height: 44, borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, color: T.white, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Ico k="lock" size={20} />
        </div>
        <div style={{ fontSize: 16, fontWeight: 700, color: T.white }}>Canal de Telegram Privado</div>
        <div style={{ fontSize: 13, color: T.whiteDim, lineHeight: 1.55, maxWidth: 460 }}>
          La cuenta de Telegram conectada en esta organización está configurada como <strong>Personal (Solo tú y admins)</strong>. Un administrador debe cambiar su visibilidad a <strong>Público (Todos)</strong> para que los roles de Manager o Ventas puedan ver las conversaciones.
        </div>
        <Btn variant="secundario" size="sm" onClick={fetchStatusAndInit} style={{ marginTop: 6 }}>
          <Ico k="refresh" size={13} /> Verificar nuevamente
        </Btn>
      </div>
    );
  }

  // ── PANTALLA DE CONEXIÓN POR CÓDIGO QR ─────────────────────────────────────
  if (!ready) {
    return (
      <div style={{ maxWidth: 880, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, padding: "22px 24px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingBottom: 16, borderBottom: `1px solid ${T.border}`, marginBottom: 20 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ width: 36, height: 36, borderRadius: 8, background: T.teal, color: T.btnText, display: "flex", alignItems: "center", justifyContent: "center" }}>
                <Ico k="paper-plane" size={17} />
              </div>
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: T.white, letterSpacing: "-0.01em" }}>Vincular Telegram por Código QR</div>
                <div style={{ fontSize: 12, color: T.whiteDim }}>Conecta tu cuenta de Telegram y gestiona tus conversaciones en tiempo real</div>
              </div>
            </div>
            {esAdminGlobal && configured && !showConfigEdit && (
              <Btn variant="secundario" size="sm" onClick={() => setShowConfigEdit(true)}>
                <Ico k="cog" size={13} /> Credenciales API
              </Btn>
            )}
          </div>

          {statusLoading ? (
            <div style={{ padding: 48, textAlign: "center", color: T.whiteDim, fontSize: 13 }}>Verificando estado de conexión de Telegram...</div>
          ) : (!configured || (esAdminGlobal && showConfigEdit)) ? (
            esAdminGlobal ? (
              <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.1fr 1fr", gap: 20, alignItems: "start" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: T.white, textTransform: "uppercase", letterSpacing: ".04em" }}>
                    Configuración inicial de plataforma (solo administrador principal)
                  </div>
                  <div style={{ fontSize: 12.5, color: T.whiteDim, lineHeight: 1.55 }}>
                    Ingresa una única vez el <strong>API ID</strong> y <strong>API Hash</strong> de Telegram para habilitar el inicio de sesión por código QR en toda la plataforma. Esta pantalla no es visible para otros usuarios.
                  </div>
                  <div style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 8, fontSize: 12, color: T.whiteOff }}>
                    <div><strong>1.</strong> Entra a <a href="https://my.telegram.org/apps" target="_blank" rel="noreferrer" style={{ color: T.white, fontWeight: 700 }}>my.telegram.org/apps</a> e inicia sesión con tu cuenta de Telegram.</div>
                    <div><strong>2.</strong> Abre <strong>API development tools</strong> y crea una app (Nombre: <code>EnsingCRM</code>, Short name: <code>ensingcrm</code>, Plataforma: <code>Web</code>).</div>
                    <div><strong>3.</strong> Copia <strong>App api_id</strong> y <strong>App api_hash</strong> y guárdalos aquí.</div>
                  </div>
                </div>

                <div style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8, padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
                  <Campo label="App api_id (solo números)">
                    <Inp value={apiId} onChange={e => setApiId(e.target.value)} placeholder="Ej. 24819203" />
                  </Campo>
                  <Campo label="App api_hash">
                    <Inp value={apiHash} onChange={e => setApiHash(e.target.value)} placeholder="Ej. 0123456789abcdef0123456789abcdef" style={{ fontFamily: "monospace", fontSize: 12 }} />
                  </Campo>
                  <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                    {configured && (
                      <Btn variant="secundario" size="sm" onClick={() => setShowConfigEdit(false)}>Cancelar</Btn>
                    )}
                    <Btn variant="primario" size="sm" onClick={handleSaveConfig} disabled={savingCfg || !apiId.trim() || !apiHash.trim()} style={{ flex: 1, justifyContent: "center" }}>
                      {savingCfg ? "Guardando..." : "Guardar y Generar Código QR"}
                    </Btn>
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ padding: "36px 20px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
                <div style={{ width: 42, height: 42, borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, color: T.white, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <Ico k="paper-plane" size={18} />
                </div>
                <div style={{ fontSize: 15, fontWeight: 700, color: T.white }}>Canal de Telegram aún no habilitado</div>
                <div style={{ fontSize: 12.5, color: T.whiteDim, maxWidth: 420, lineHeight: 1.55 }}>
                  El servicio de mensajería de Telegram está pendiente de activación. Contacta al administrador de tu cuenta para habilitarlo.
                </div>
              </div>
            )
          ) : (
            <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "290px 1fr", gap: 24, alignItems: "center" }}>
              {/* CUADRO QR */}
              <div style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8, padding: 20, display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
                {qr ? (
                  <img src={qr} alt="Telegram QR" style={{ width: 224, height: 224, borderRadius: 6, background: "#FFFFFF", padding: 6, border: `1px solid ${T.border}` }} />
                ) : (
                  <div style={{ width: 224, height: 224, borderRadius: 6, background: T.bg1, border: `1px dashed ${T.borderHi}`, display: "flex", alignItems: "center", justifyContent: "center", color: T.whiteDim, fontSize: 12, textAlign: "center", padding: 16 }}>
                    {qrLoading ? "Generando código QR..." : "Pulsa «Generar QR» para comenzar"}
                  </div>
                )}
                <Btn variant="secundario" size="sm" onClick={() => requestQr(true)} disabled={qrLoading} style={{ width: "100%", justifyContent: "center" }}>
                  <Ico k="refresh" size={13} /> {qrLoading ? "Generando..." : "Generar nuevo QR"}
                </Btn>
              </div>

              {/* INSTRUCCIONES + 2FA */}
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: T.white }}>Escanea con tu aplicación de Telegram</div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 11.5, fontWeight: 600, color: T.whiteDim }}>Visibilidad al conectar:</span>
                  {[
                    { id: "personal", label: "Personal (Solo tú y admins)" },
                    { id: "todos", label: "Público (Todos)" }
                  ].map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAcceso(opt.id)}
                      style={{
                        padding: "4px 10px", fontSize: 11.5, fontWeight: 600, borderRadius: 5, cursor: "pointer",
                        border: `1px solid ${acceso === opt.id ? T.teal : T.border}`,
                        background: acceso === opt.id ? T.teal : T.bg0,
                        color: acceso === opt.id ? T.btnText : T.white
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13, color: T.whiteOff }}>
                  <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                    <span style={{ width: 22, height: 22, borderRadius: 5, background: T.teal, color: T.btnText, fontSize: 11, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>1</span>
                    <span>Abre <strong>Telegram</strong> en tu teléfono móvil.</span>
                  </div>
                  <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                    <span style={{ width: 22, height: 22, borderRadius: 5, background: T.teal, color: T.btnText, fontSize: 11, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>2</span>
                    <span>Ve a <strong>Ajustes → Dispositivos → Vincular dispositivo de escritorio</strong>.</span>
                  </div>
                  <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                    <span style={{ width: 22, height: 22, borderRadius: 5, background: T.teal, color: T.btnText, fontSize: 11, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>3</span>
                    <span>Apunta la cámara al código QR; el código se renueva automáticamente cada pocos segundos.</span>
                  </div>
                </div>

                {needs2FA && (
                  <div style={{ background: T.bg0, border: `1px solid ${T.teal}`, borderRadius: 8, padding: 14, display: "flex", flexDirection: "column", gap: 8 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: T.white }}>Verificación en 2 pasos requerida</div>
                    {hint2FA && <div style={{ fontSize: 11.5, color: T.whiteDim }}>Pista: {hint2FA}</div>}
                    <div style={{ display: "flex", gap: 8 }}>
                      <Inp type="password" value={pass2FA} onChange={e => setPass2FA(e.target.value)} placeholder="Contraseña en la nube de Telegram" onKeyDown={e => e.key === "Enter" && handleSubmit2FA()} />
                      <Btn variant="primario" size="sm" onClick={handleSubmit2FA} disabled={sending2FA || !pass2FA}>Confirmar</Btn>
                    </div>
                  </div>
                )}

                {qrError && (
                  <div style={{ fontSize: 12, color: T.red, background: T.redS, border: `1px solid ${T.red}40`, borderRadius: 6, padding: "8px 12px" }}>
                    {qrError}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── CHAT EN VIVO DE TELEGRAM ───────────────────────────────────────────────
  const filteredChats = chats.filter(c => {
    if (!search.trim()) return true;
    const s = search.toLowerCase();
    return (c.name || "").toLowerCase().includes(s) || (c.username || "").toLowerCase().includes(s) || (c.phone || "").includes(s);
  });

  const activeMsgs = activeChatId ? (messages[String(activeChatId)] || []) : [];

  return (
    <div style={{ display: "flex", flexDirection: "column", height: isMobile ? "calc(var(--app-height, 100dvh) - 68px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))" : "calc(100vh - 96px)", background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, overflow: "hidden" }}>
      {/* HEADER */}
      <div style={{ minHeight: 52, padding: isMobile ? "8px 12px" : "0 18px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, flexShrink: 0, background: T.bg1 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          <div style={{ width: 30, height: 30, borderRadius: 6, background: T.teal, color: T.btnText, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <Ico k="paper-plane" size={14} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{user?.name || "Telegram Conectado"}</div>
            <div style={{ fontSize: 11, color: T.whiteDim, display: "flex", alignItems: "center", gap: 5 }}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#10B981", flexShrink: 0 }} />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>En línea {!isMobile && user?.username ? `· @${user.username}` : ""}{!isMobile && user?.phone ? ` · ${user.phone}` : ""}</span>
            </div>
          </div>
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <button
            type="button"
            disabled={!canManage || updatingAccess}
            onClick={canManage ? handleToggleAccess : undefined}
            title={canManage ? "Clic para cambiar entre Público y Personal (Solo tú y admins)" : "Visibilidad controlada por administradores"}
            style={{
              height: 28,
              padding: "0 8px",
              borderRadius: 6,
              fontSize: 11,
              fontWeight: 600,
              cursor: canManage ? "pointer" : "default",
              border: `1px solid ${acceso === "todos" ? T.border : "#FDE68A"}`,
              background: acceso === "todos" ? T.bg0 : "#FFFBEB",
              color: acceso === "todos" ? T.white : "#92400E"
            }}
          >
            {acceso === "todos" ? (isMobile ? "Público" : "Público (Todos)") : (isMobile ? "Personal" : "Personal (Solo tú y admins)")}
          </button>
          <Btn variant="secundario" size="sm" onClick={fetchChats} style={{ padding: isMobile ? "5px 7px" : undefined }}>
            <Ico k="refresh" size={13} />{!isMobile && " Sincronizar"}
          </Btn>
          {canManage && (
            <Btn variant="secundario" size="sm" onClick={handleDisconnect} style={{ color: T.red, padding: isMobile ? "5px 8px" : undefined }}>
              {isMobile ? "Salir" : "Desconectar"}
            </Btn>
          )}
        </div>
      </div>

      {/* CUERPO 2 COLUMNAS */}
      <div style={{ flex: 1, display: "flex", minHeight: 0, overflow: "hidden" }}>
        {/* LISTA DE CHATS */}
        <div style={{ width: isMobile ? "100%" : 292, borderRight: isMobile ? "none" : `1px solid ${T.border}`, display: isMobile && activeChat ? "none" : "flex", flexDirection: "column", background: T.bg0, flexShrink: 0 }}>
          <div style={{ padding: 10, borderBottom: `1px solid ${T.border}`, background: T.bg1 }}>
            <div style={{ position: "relative" }}>
              <Ico k="search" size={13} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: T.whiteDim }} />
              <Inp value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar conversación..." style={{ paddingLeft: 30, height: 32, fontSize: 12 }} />
            </div>
          </div>
          <div style={{ flex: 1, overflowY: "auto" }}>
            {filteredChats.length === 0 ? (
              <div style={{ padding: 28, textAlign: "center", fontSize: 12, color: T.whiteDim }}>Sin conversaciones disponibles.</div>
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
                  <div style={{ width: 34, height: 34, borderRadius: "50%", background: isAct ? T.teal : T.bg2, color: isAct ? T.btnText : T.white, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 12.5, flexShrink: 0, border: `1px solid ${T.border}` }}>
                    {(c.name || "?").charAt(0).toUpperCase()}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 6 }}>
                      <span style={{ fontSize: 12.5, fontWeight: 600, color: T.white, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.name}</span>
                      <span style={{ fontSize: 10, color: T.whiteDim, flexShrink: 0, fontVariantNumeric: "tabular-nums", display: "flex", alignItems: "center", gap: 4 }}>
                        {c.pinned && <span style={{ fontSize: 9.5, fontWeight: 700, padding: "1px 5px", borderRadius: 4, background: T.bg2, border: `1px solid ${T.border}`, color: T.white }}>Fijado</span>}
                        {(() => {
                          if (!c.timestamp) return "";
                          const d = new Date(c.timestamp * 1000);
                          const now = new Date();
                          if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
                          const yest = new Date(now); yest.setDate(now.getDate() - 1);
                          if (d.toDateString() === yest.toDateString()) return "Ayer";
                          return d.toLocaleDateString("es-EC", { day: "2-digit", month: "2-digit" });
                        })()}
                      </span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginTop: 2 }}>
                      <span style={{ fontSize: 11.5, color: T.whiteDim, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {c.lastMessage?.body || (c.username ? `@${c.username}` : "Sin mensajes")}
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
                      {[activeChat.phone, activeChat.username ? `@${activeChat.username}` : "", activeChat.isGroup ? "Grupo" : "Chat privado"].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                </div>
                <Btn variant="secundario" size="sm" onClick={openLinkModal} style={{ flexShrink: 0 }}>
                  <Ico k="plus" size={12} /> {isMobile ? "Lead" : "Enviar a Pipeline"}
                </Btn>
              </div>

              <div style={{ flex: 1, overflowY: "auto", padding: isMobile ? "12px 10px" : "16px 20px", display: "flex", flexDirection: "column", gap: 8 }}>
                {loadingMsgs ? (
                  <div style={{ textAlign: "center", padding: 30, color: T.whiteDim, fontSize: 12 }}>Cargando historial...</div>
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
                      whiteSpace: "pre-wrap"
                    }}>
                      <div>{m.body}</div>
                      <div style={{ fontSize: 10, opacity: 0.65, textAlign: "right", marginTop: 3, fontVariantNumeric: "tabular-nums" }}>
                        {m.timestamp ? new Date(m.timestamp * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""}
                      </div>
                    </div>
                  </div>
                ))}
                <div ref={endRef} />
              </div>

              <div style={{ padding: "10px 16px", background: T.bg1, borderTop: `1px solid ${T.border}`, display: "flex", gap: 8, flexShrink: 0 }}>
                <Inp
                  value={inputMsg}
                  onChange={e => setInputMsg(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && handleSend()}
                  placeholder="Escribe un mensaje de Telegram..."
                  style={{ flex: 1, height: 36 }}
                />
                <Btn variant="primario" size="sm" onClick={handleSend} disabled={sending || !inputMsg.trim()} style={{ height: 36, padding: "0 16px" }}>
                  <Ico k="send" size={13} /> Enviar
                </Btn>
              </div>
            </>
          ) : (
            <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, color: T.whiteDim }}>
              <Ico k="paper-plane" size={28} style={{ opacity: 0.35 }} />
              <div style={{ fontSize: 13 }}>Selecciona una conversación de Telegram</div>
            </div>
          )}
        </div>
      </div>

      {/* MODAL ENVIAR A PIPELINE */}
      <Modal open={showLink} onClose={() => setShowLink(false)} title="Enviar Contacto de Telegram a Pipeline" width={500}>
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
    </div>
  );
}

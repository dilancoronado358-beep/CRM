import { useState, useEffect, useRef, useMemo } from "react";
import { T } from "../theme";
import { Ico, Btn, Modal } from "../components/ui";
import { io } from "socket.io-client";
import { sb } from "../hooks/useSupaState";
import { getApiUrl } from "../utils";
import { sileo as toast } from "../utils/sileo";
import { getAccessibleWhatsAppAccounts } from "../utils/whatsappAccess";
import { WhatsAppTemplatePickerModal, WhatsAppSlashBar } from "../components/WhatsAppTemplatesUI";
import { renderClickableText } from "../utils/linkifyText";

export function WhatsAppHistoryLead({ telefono, nombre, dealId, db, setModulo }) {
  const WA_SERVER_URL = getApiUrl(db);
  const socketRef = useRef(null);
  const chatBottomRef = useRef(null);
  const fileInputRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const recordTimerRef = useRef(null);
  const cancelRecordingRef = useRef(false);

  const cleanPhone = useMemo(() => {
    return telefono ? String(telefono).replace(/\D/g, "") : "";
  }, [telefono]);

  const misCuentas = useMemo(() => {
    return getAccessibleWhatsAppAccounts(db?.whatsapp_accounts, db?.usuario);
  }, [db?.whatsapp_accounts, db?.usuario]);

  const [selectedAccountId, setSelectedAccountId] = useState(misCuentas[0]?.id || null);
  const selectedAccountIdRef = useRef(selectedAccountId);
  useEffect(() => { selectedAccountIdRef.current = selectedAccountId; }, [selectedAccountId]);
  const [resolvedChatId, setResolvedChatId] = useState(cleanPhone ? `${cleanPhone}@c.us` : "");
  const resolvedChatIdRef = useRef(resolvedChatId);
  useEffect(() => { resolvedChatIdRef.current = resolvedChatId; }, [resolvedChatId]);

  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [waReady, setWaReady] = useState(false);
  const [showTplPicker, setShowTplPicker] = useState(false);

  const waPlantillas = db?.whatsapp_plantillas || [];
  const leadTplContext = useMemo(() => {
    const dealObj = (db?.deals || []).find(d => d.id === dealId);
    const contactObj = (db?.contactos || []).find(c =>
      (dealObj?.contacto_id && c.id === dealObj.contacto_id) ||
      (cleanPhone && String(c.telefono || "").replace(/\D/g, "").endsWith(cleanPhone.slice(-9)))
    );
    const empObj = (db?.empresas || []).find(e => dealObj?.empresa_id && e.id === dealObj.empresa_id);
    return {
      nombre: contactObj?.nombre || nombre || "",
      empresa: empObj?.nombre || contactObj?.empresa || "",
      vendedor: db?.usuario?.name || "",
      telefono: telefono || contactObj?.telefono || ""
    };
  }, [db?.deals, db?.contactos, db?.empresas, db?.usuario?.name, dealId, cleanPhone, nombre, telefono]);
  const [inputMsg, setInputMsg] = useState("");
  const [stagedMedia, setStagedMedia] = useState(null);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [lightboxImg, setLightboxImg] = useState(null);

  useEffect(() => {
    const valid = misCuentas.some(c => c.id === selectedAccountId);
    if (!valid) {
      setSelectedAccountId(misCuentas[0]?.id || null);
    }
  }, [misCuentas, selectedAccountId]);

  const misCuentasIdsKey = misCuentas.map(c => c.id).join(",");

  // Resolver el chat_id exacto (@c.us vs @lid) desde Supabase aislado estrictamente al canal seleccionado
  useEffect(() => {
    const isAllowed = selectedAccountId && misCuentas.some(c => String(c.id) === String(selectedAccountId));
    if (!cleanPhone || !isAllowed) {
      setResolvedChatId("");
      setMessages([]);
      return;
    }
    const reqAccountId = selectedAccountId;
    setMessages([]);
    let cancelled = false;
    const resolveFromDb = async () => {
      setLoading(true);
      try {
        let q = sb
          .from("whatsapp_messages")
          .select("*")
          .eq("account_id", reqAccountId)
          .or(`chat_id.ilike.%${cleanPhone}%,contact_number.ilike.%${cleanPhone}%`)
          .order("timestamp", { ascending: true })
          .limit(100);
        if (db?.usuario?.org_id) q = q.eq("org_id", db.usuario.org_id);
        const { data } = await q;
        if (cancelled || String(selectedAccountIdRef.current) !== String(reqAccountId)) return;

        if (data && data.length > 0) {
          const detectedId = data[data.length - 1].chat_id;
          if (detectedId && detectedId.includes("@")) {
            setResolvedChatId(detectedId);
          } else {
            setResolvedChatId(`${cleanPhone}@c.us`);
          }
          setMessages(normalizeMessages(data));
        } else {
          setResolvedChatId(`${cleanPhone}@c.us`);
          setMessages([]);
        }
      } catch (e) {
        if (!cancelled) setResolvedChatId(`${cleanPhone}@c.us`);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    resolveFromDb();
    return () => { cancelled = true; };
  }, [cleanPhone, selectedAccountId, misCuentasIdsKey, db?.usuario?.org_id]);

  const normalizeMessages = (arr) => {
    return (arr || [])
      .filter(m => !String(m.id || "").startsWith("stub_"))
      .map(m => ({
        id: m.id,
        clientId: m.clientId || null,
        body: m.body || "",
        fromMe: m.fromMe !== undefined ? !!m.fromMe : !!m.from_me,
        timestamp: Number(m.timestamp) || Math.floor(Date.now() / 1000),
        ack: m.ack !== undefined ? m.ack : 1,
        hasMedia: !!(m.hasMedia || m.has_media || m.mediaData),
        mediaData: m.mediaData || null,
        mimeType: m.mimeType || m.mime_type || null,
        type: m.type || "chat",
        fileName: m.fileName || m.file_name || null
      }));
  };

  const mergeMessages = (prev, incoming) => {
    const map = new Map();
    [...prev, ...incoming].forEach(m => {
      let dupKey = null;
      for (const [k, ex] of map.entries()) {
        if (ex.id && m.id && ex.id === m.id) { dupKey = k; break; }
        if (ex.clientId && m.clientId && ex.clientId === m.clientId) { dupKey = k; break; }
        if (
          ex.fromMe === m.fromMe &&
          (ex.body || "") === (m.body || "") &&
          Math.abs((ex.timestamp || 0) - (m.timestamp || 0)) < 10 &&
          !!ex.hasMedia === !!m.hasMedia
        ) {
          dupKey = k;
          break;
        }
      }
      if (dupKey) {
        const ex = map.get(dupKey);
        const keepNew = String(m.id || "").length >= String(ex.id || "").length && !String(m.id || "").startsWith("local_");
        const base = keepNew ? { ...ex, ...m } : { ...m, ...ex };
        base.mediaData = m.mediaData || ex.mediaData || null;
        base.mimeType = m.mimeType || ex.mimeType || null;
        base.fileName = m.fileName || ex.fileName || null;
        base.hasMedia = !!(m.hasMedia || ex.hasMedia || base.mediaData);
        base.ack = Math.max(Number(ex.ack) || 0, Number(m.ack) || 0);
        map.delete(dupKey);
        map.set(base.id || dupKey, base);
      } else {
        map.set(m.id || `m_${m.timestamp}_${Math.random()}`, m);
      }
    });
    return Array.from(map.values()).sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
  };

  // Conexión Socket.IO en vivo filtrada exclusivamente para este cliente
  useEffect(() => {
    if (!cleanPhone || !selectedAccountId) return;
    if (socketRef.current) socketRef.current.disconnect();

    const socket = io(WA_SERVER_URL, {
      query: { org_id: db?.usuario?.org_id },
      transports: ["websocket", "polling"],
      autoConnect: true
    });
    socketRef.current = socket;

    const requestLiveChat = (cid) => {
      if (!cid || !selectedAccountId) return;
      socket.emit("whatsapp_get_chat", {
        accountId: selectedAccountId,
        userId: db?.usuario?.id,
        chatId: cid,
        org_id: db?.usuario?.org_id
      });
    };

    const onConnect = () => {
      if (db?.usuario?.org_id) socket.emit("join_org", db.usuario.org_id);
      socket.emit("get_whatsapp_status", { accountId: selectedAccountId });
      // Pedir lista de chats para detectar si el número usa @lid o @c.us
      socket.emit("get_whatsapp_chats", { accountId: selectedAccountId, userId: db?.usuario?.id });
      if (resolvedChatIdRef.current) {
        requestLiveChat(resolvedChatIdRef.current);
      }
    };

    socket.on("connect", onConnect);
    if (socket.connected) onConnect();

    socket.on("whatsapp_status", ({ accountId, ready }) => {
      if (accountId === selectedAccountId) {
        setWaReady(!!ready);
        if (ready && resolvedChatIdRef.current) {
          requestLiveChat(resolvedChatIdRef.current);
        }
      }
    });

    socket.on("whatsapp_ready", ({ accountId }) => {
      if (accountId === selectedAccountId) {
        setWaReady(true);
        socket.emit("get_whatsapp_chats", { accountId: selectedAccountId, userId: db?.usuario?.id });
      }
    });

    socket.on("whatsapp_chats_list", ({ accountId, chats }) => {
      if (accountId !== selectedAccountId || !Array.isArray(chats)) return;
      const last9 = cleanPhone.slice(-9);
      const match = chats.find(c => {
        const ser = String(c.id?._serialized || "");
        const usr = String(c.id?.user || ser.split("@")[0]).replace(/\D/g, "");
        const ph = String(c.phone || "").replace(/\D/g, "");
        const samePhone = (ph && (ph === cleanPhone || (last9.length === 9 && ph.endsWith(last9))))
          || usr === cleanPhone
          || (last9.length === 9 && usr.endsWith(last9))
          || ser.startsWith(cleanPhone + "@");
        const sameName = nombre && c.name && String(c.name).trim().toLowerCase() === String(nombre).trim().toLowerCase();
        return samePhone || sameName;
      });
      if (match?.id?._serialized) {
        const exactId = match.id._serialized;
        if (exactId !== resolvedChatIdRef.current) {
          setResolvedChatId(exactId);
          resolvedChatIdRef.current = exactId;
        }
        requestLiveChat(exactId);
      }
    });

    socket.on("whatsapp_chat_history", ({ accountId, chatId, messages: hist }) => {
      if (!accountId || String(accountId) !== String(selectedAccountId)) return;
      const cidNum = String(chatId || "").split("@")[0].replace(/\D/g, "");
      if (cidNum !== cleanPhone && chatId !== resolvedChatIdRef.current) return;
      if (Array.isArray(hist)) {
        setMessages(prev => mergeMessages(prev, normalizeMessages(hist)));
      }
      setLoading(false);
    });

    socket.on("whatsapp_message", (msg) => {
      const msgAccId = msg.accountId || msg.account_id;
      if (!msgAccId || String(msgAccId) !== String(selectedAccountId)) return;
      const rawCid = msg.chat_id || msg.chatId || (msg.fromMe ? msg.to : msg.from) || "";
      const cidNum = String(rawCid).split("@")[0].replace(/\D/g, "");
      const contactNum = String(msg.contact_number || "").replace(/\D/g, "");
      const last9 = cleanPhone.slice(-9);
      const matchesPhone =
        cidNum === cleanPhone ||
        rawCid === resolvedChatIdRef.current ||
        (contactNum && (contactNum === cleanPhone || (last9.length === 9 && contactNum.endsWith(last9)))) ||
        (last9.length === 9 && cidNum.endsWith(last9));
      if (!matchesPhone) return;

      if (rawCid.includes("@") && rawCid !== resolvedChatIdRef.current) {
        setResolvedChatId(rawCid);
        resolvedChatIdRef.current = rawCid;
      }
      setMessages(prev => mergeMessages(prev, normalizeMessages([msg])));
    });

    socket.on("whatsapp_message_ack", ({ id, oldId, clientId, ack, accountId }) => {
      if (accountId && String(accountId) !== String(selectedAccountId)) return;
      setMessages(prev =>
        prev.map(m =>
          (id && m.id === id) || (oldId && m.id === oldId) || (clientId && (m.clientId === clientId || m.id === clientId))
            ? { ...m, id: id || m.id, ack }
            : m
        )
      );
    });

    socket.on("whatsapp_send_error", ({ accountId, clientId, id, error }) => {
      if (!accountId || String(accountId) !== String(selectedAccountId)) return;
      toast.error(error || "No se pudo enviar el mensaje de WhatsApp.");
      setMessages(prev =>
        prev.map(m =>
          (id && m.id === id) || (clientId && (m.clientId === clientId || m.id === clientId))
            ? { ...m, ack: -1, errorMsg: error || "Error al enviar" }
            : m
        )
      );
    });

    // Respaldo instantáneo vía Supabase Realtime (cero carga a Puppeteer)
    const rtLead = sb
      .channel(`wa_lead_${selectedAccountId}_${cleanPhone}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "whatsapp_messages", filter: `account_id=eq.${selectedAccountId}` },
        (payload) => {
          const msg = payload?.new;
          if (!msg) return;
          const rawCid = msg.chat_id || "";
          const cidNum = String(rawCid).split("@")[0].replace(/\D/g, "");
          const contactNum = String(msg.contact_number || "").replace(/\D/g, "");
          const last9 = cleanPhone.slice(-9);
          const matchesPhone =
            cidNum === cleanPhone ||
            rawCid === resolvedChatIdRef.current ||
            (contactNum && (contactNum === cleanPhone || (last9.length === 9 && contactNum.endsWith(last9)))) ||
            (last9.length === 9 && cidNum.endsWith(last9));
          if (matchesPhone) {
            setMessages(prev => mergeMessages(prev, normalizeMessages([msg])));
          }
        }
      )
      .subscribe();

    return () => {
      sb.removeChannel(rtLead);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [cleanPhone, nombre, selectedAccountId, WA_SERVER_URL, db?.usuario?.org_id, db?.usuario?.id]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  const handleRefresh = () => {
    if (!socketRef.current || !selectedAccountId || !resolvedChatIdRef.current) return;
    setLoading(true);
    socketRef.current.emit("whatsapp_get_chat", {
      accountId: selectedAccountId,
      userId: db?.usuario?.id,
      chatId: resolvedChatIdRef.current,
      org_id: db?.usuario?.org_id
    });
    setTimeout(() => setLoading(false), 2500);
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setStagedMedia({
        data: reader.result,
        mimeType: file.type || "application/octet-stream",
        fileName: file.name
      });
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleAttachPick = (kind) => {
    if (fileInputRef.current) {
      fileInputRef.current.accept = kind === "image" ? "image/*,video/*" : "*";
      fileInputRef.current.click();
    }
    setShowAttachMenu(false);
  };

  const handleSend = () => {
    if ((!inputMsg.trim() && !stagedMedia) || !resolvedChatIdRef.current || !selectedAccountId) return;
    if (!socketRef.current) {
      toast.error("Servidor de WhatsApp no conectado.");
      return;
    }

    const clientId = "local_" + Date.now();
    const targetChat = resolvedChatIdRef.current;

    if (stagedMedia) {
      const mType = stagedMedia.mimeType?.startsWith("image/")
        ? "image"
        : stagedMedia.mimeType?.startsWith("video/")
        ? "video"
        : stagedMedia.mimeType?.startsWith("audio/")
        ? "audio"
        : "document";

      const tempMsg = {
        id: clientId,
        clientId,
        body: inputMsg.trim() || "",
        fromMe: true,
        timestamp: Math.floor(Date.now() / 1000),
        ack: 0,
        hasMedia: true,
        mediaData: stagedMedia.data,
        mimeType: stagedMedia.mimeType,
        fileName: stagedMedia.fileName,
        type: mType
      };
      setMessages(prev => mergeMessages(prev, [tempMsg]));
      socketRef.current.emit("whatsapp_send_media", {
        accountId: selectedAccountId,
        userId: db?.usuario?.id,
        to: targetChat,
        mediaData: stagedMedia.data,
        mimeType: stagedMedia.mimeType,
        fileName: stagedMedia.fileName,
        caption: inputMsg.trim(),
        clientId,
        dealId,
        org_id: db?.usuario?.org_id
      });
      setStagedMedia(null);
      setInputMsg("");
    } else {
      const text = inputMsg.trim();
      const tempMsg = {
        id: clientId,
        clientId,
        body: text,
        fromMe: true,
        timestamp: Math.floor(Date.now() / 1000),
        ack: 0,
        hasMedia: false,
        type: "chat"
      };
      setMessages(prev => mergeMessages(prev, [tempMsg]));
      socketRef.current.emit("whatsapp_send_message", {
        accountId: selectedAccountId,
        userId: db?.usuario?.id,
        to: targetChat,
        text,
        clientId,
        dealId,
        org_id: db?.usuario?.org_id
      });
      setInputMsg("");
    }
  };

  const startVoiceRecording = async () => {
    if (!resolvedChatIdRef.current || !selectedAccountId) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredTypes = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/webm"];
      const mimeType = preferredTypes.find(tp => MediaRecorder.isTypeSupported(tp)) || "";
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      audioChunksRef.current = [];
      cancelRecordingRef.current = false;
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach(tr => tr.stop());
        clearInterval(recordTimerRef.current);
        setIsRecording(false);
        setRecordSeconds(0);
        if (cancelRecordingRef.current || audioChunksRef.current.length === 0) return;

        const finalMime = recorder.mimeType || mimeType || "audio/webm";
        const blob = new Blob(audioChunksRef.current, { type: finalMime });
        const reader = new FileReader();
        reader.onloadend = () => {
          const base64Data = reader.result;
          const ext = finalMime.includes("ogg") ? "ogg" : "webm";
          const fileName = `nota_voz_${Date.now()}.${ext}`;
          const clientId = "local_" + Date.now();
          const tempMsg = {
            id: clientId,
            clientId,
            body: "",
            fromMe: true,
            timestamp: Math.floor(Date.now() / 1000),
            ack: 0,
            hasMedia: true,
            mediaData: base64Data,
            mimeType: finalMime,
            type: "ptt",
            fileName
          };
          setMessages(prev => mergeMessages(prev, [tempMsg]));
          socketRef.current?.emit("whatsapp_send_media", {
            accountId: selectedAccountId,
            userId: db?.usuario?.id,
            to: resolvedChatIdRef.current,
            mediaData: base64Data,
            mimeType: finalMime,
            fileName,
            caption: "",
            isVoice: true,
            clientId,
            dealId,
            org_id: db?.usuario?.org_id
          });
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
      setIsRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = setInterval(() => setRecordSeconds(s => s + 1), 1000);
    } catch (err) {
      toast.error("No se pudo acceder al micrófono.");
    }
  };

  const stopVoiceRecording = (cancel = false) => {
    cancelRecordingRef.current = cancel;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    } else {
      clearInterval(recordTimerRef.current);
      setIsRecording(false);
      setRecordSeconds(0);
    }
  };

  const renderAck = (ack) => {
    if (ack === -1) return <span style={{ color: "#EF4444", marginLeft: 4, fontSize: 10, fontWeight: 700 }}>⚠</span>;
    if (ack === undefined || ack === null || ack === 0) return <span style={{ color: "rgba(255,255,255,0.5)", marginLeft: 4, fontSize: 10 }}>🕐</span>;
    if (ack === 1) return <span style={{ color: "rgba(255,255,255,0.65)", marginLeft: 4, fontSize: 10 }}>✓</span>;
    if (ack === 2) return <span style={{ color: "rgba(255,255,255,0.65)", marginLeft: 4, fontSize: 10 }}>✓✓</span>;
    return <span style={{ color: "#38BDF8", marginLeft: 4, fontSize: 10 }}>✓✓</span>;
  };

  if (!cleanPhone) {
    return (
      <div style={{ padding: 36, textAlign: "center", color: T.whiteDim, fontSize: 12.5 }}>
        <div style={{ marginBottom: 6, fontWeight: 600, color: T.white }}>Sin número de WhatsApp asignado</div>
        Asocia un contacto con teléfono a esta oportunidad para chatear en vivo desde aquí.
      </div>
    );
  }

  if (misCuentas.length === 0) {
    return (
      <div style={{ padding: 36, textAlign: "center", color: T.whiteDim, fontSize: 12.5 }}>
        <div style={{ marginBottom: 10, fontWeight: 600, color: T.white }}>No hay canales de WhatsApp configurados</div>
        {setModulo && (
          <Btn variant="secundario" size="sm" onClick={() => { localStorage.setItem("config_active_tab", "wa_channels"); setModulo("config"); }}>
            Configurar WhatsApp
          </Btn>
        )}
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, background: T.bg0 }}>
      {/* CABECERA COMPACTA DEL CLIENTE */}
      <div style={{ padding: "10px 14px", background: T.bg1, borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
          <div style={{ width: 28, height: 28, borderRadius: "50%", background: T.teal, color: T.btnText, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, flexShrink: 0 }}>
            {(nombre || cleanPhone).charAt(0).toUpperCase()}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: T.white, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {nombre || cleanPhone}
            </div>
            <div style={{ fontSize: 10.5, color: T.whiteDim, display: "flex", alignItems: "center", gap: 5 }}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: waReady ? "#10B981" : T.whiteFade }} />
              {cleanPhone}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
          {misCuentas.length > 1 && (
            <select
              value={selectedAccountId || ""}
              onChange={e => setSelectedAccountId(e.target.value)}
              style={{ height: 26, padding: "0 8px", borderRadius: 5, border: `1px solid ${T.border}`, background: T.bg0, color: T.white, fontSize: 11, fontWeight: 500, outline: "none" }}
            >
              {misCuentas.map(acc => <option key={acc.id} value={acc.id}>{acc.nombre}</option>)}
            </select>
          )}
          <button
            onClick={handleRefresh}
            title="Sincronizar mensajes"
            style={{ height: 26, padding: "0 8px", borderRadius: 5, border: `1px solid ${T.border}`, background: T.bg1, color: T.whiteDim, cursor: "pointer", display: "flex", alignItems: "center", gap: 4, fontSize: 11 }}
          >
            <Ico k="refresh" size={11} />
          </button>
        </div>
      </div>

      {/* ÁREA DE MENSAJES */}
      <div style={{ flex: 1, overflowY: "auto", padding: "14px 16px", display: "flex", flexDirection: "column", gap: 8, minHeight: 0 }}>
        {loading && messages.length === 0 && (
          <div style={{ textAlign: "center", color: T.whiteDim, fontSize: 12, padding: 24 }}>Cargando conversación...</div>
        )}
        {!loading && messages.length === 0 && (
          <div style={{ textAlign: "center", color: T.whiteDim, fontSize: 12, padding: 28 }}>
            Sin mensajes aún con este contacto. Envía el primer mensaje abajo.
          </div>
        )}

        {messages.map((m, i) => {
          const isMe = !!m.fromMe;
          const mime = m.mimeType || "";
          const isImg = m.mediaData && (mime.startsWith("image/") || m.type === "image" || m.type === "sticker");
          const isVid = m.mediaData && (mime.startsWith("video/") || m.type === "video");
          const isAud = m.mediaData && (mime.startsWith("audio/") || m.type === "ptt" || m.type === "audio");
          const isDoc = m.mediaData && !isImg && !isVid && !isAud;

          return (
            <div key={m.id || i} style={{ display: "flex", justifyContent: isMe ? "flex-end" : "flex-start" }}>
              <div
                style={{
                  maxWidth: "82%",
                  padding: isImg || isVid ? "5px" : "8px 11px",
                  borderRadius: isMe ? "10px 10px 3px 10px" : "10px 10px 10px 3px",
                  background: isMe ? T.teal : T.bg1,
                  color: isMe ? T.btnText : T.white,
                  border: isMe ? "none" : `1px solid ${T.border}`,
                  fontSize: 12.5,
                  lineHeight: 1.45,
                  wordBreak: "break-word"
                }}
              >
                {isImg && (
                  <img
                    src={m.mediaData}
                    alt={m.fileName || "Imagen"}
                    onClick={() => setLightboxImg(m.mediaData)}
                    style={{ maxWidth: 230, maxHeight: 240, borderRadius: 7, display: "block", cursor: "pointer", objectFit: "cover" }}
                  />
                )}
                {isVid && (
                  <video src={m.mediaData} controls style={{ maxWidth: 240, maxHeight: 220, borderRadius: 7, display: "block" }} />
                )}
                {isAud && (
                  <audio controls src={m.mediaData} style={{ width: 220, height: 34, display: "block" }} />
                )}
                {isDoc && (
                  <a
                    href={m.mediaData}
                    download={m.fileName || "documento"}
                    style={{
                      display: "flex", alignItems: "center", gap: 8, padding: "7px 10px", borderRadius: 6,
                      background: isMe ? "rgba(255,255,255,0.12)" : T.bg2,
                      color: isMe ? T.btnText : T.white, textDecoration: "none", fontSize: 12, fontWeight: 500
                    }}
                  >
                    <Ico k="file" size={14} />
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 170 }}>
                      {m.fileName || "Documento"}
                    </span>
                    <Ico k="download" size={13} />
                  </a>
                )}

                {m.body && !(isDoc && m.body === m.fileName) && (
                  <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", padding: isImg || isVid ? "5px 6px 2px" : 0 }}>
                    {renderClickableText(m.body, { isMe, formatWhatsApp: true })}
                  </div>
                )}
                {!m.body && !m.mediaData && m.hasMedia && (
                  <div style={{ fontSize: 11.5, opacity: 0.75 }}>📎 Archivo multimedia</div>
                )}

                <div style={{ fontSize: 9.5, opacity: 0.6, marginTop: 3, textAlign: "right", paddingRight: isImg || isVid ? 4 : 0, fontVariantNumeric: "tabular-nums" }}>
                  {new Date((m.timestamp || 0) * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  {isMe && renderAck(m.ack)}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={chatBottomRef} />
      </div>

      {/* PREVIEW DE ADJUNTO PREPARADO */}
      {stagedMedia && (
        <div style={{ padding: "8px 14px", background: T.bg2, borderTop: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            {stagedMedia.mimeType?.startsWith("image/") ? (
              <img src={stagedMedia.data} alt="preview" style={{ width: 32, height: 32, borderRadius: 5, objectFit: "cover" }} />
            ) : (
              <Ico k="file" size={15} style={{ color: T.white }} />
            )}
            <span style={{ fontSize: 12, color: T.white, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {stagedMedia.fileName}
            </span>
          </div>
          <button onClick={() => setStagedMedia(null)} style={{ background: "none", border: "none", color: T.whiteDim, cursor: "pointer", padding: 4 }}>
            <Ico k="x" size={13} />
          </button>
        </div>
      )}

      {/* BARRA DE ENVÍO (TEXTO + PLANTILLAS + ARCHIVOS + IMÁGENES + AUDIO) */}
      <div style={{ padding: "8px 12px 10px", background: T.bg1, borderTop: `1px solid ${T.border}`, display: "flex", flexDirection: "column", position: "relative", flexShrink: 0 }}>
        <WhatsAppSlashBar
          inputValue={inputMsg}
          templates={waPlantillas}
          context={leadTplContext}
          onPick={(rendered) => setInputMsg(rendered)}
        />
        <div style={{ display: "flex", alignItems: "center", gap: 6, position: "relative" }}>
        <input type="file" ref={fileInputRef} hidden onChange={handleFileChange} />

        {showAttachMenu && (
          <div style={{ position: "absolute", bottom: 42, left: 0, background: T.bg1, border: `1px solid ${T.borderHi}`, borderRadius: 8, padding: 5, boxShadow: "0 8px 24px rgba(0,0,0,0.12)", display: "flex", flexDirection: "column", gap: 2, zIndex: 20, minWidth: 165 }}>
            <button onClick={() => handleAttachPick("image")} style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 10px", background: "transparent", border: "none", borderRadius: 5, color: T.white, fontSize: 12, fontWeight: 500, cursor: "pointer", textAlign: "left" }} onMouseEnter={e => e.currentTarget.style.background = T.bg2} onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
              <Ico k="image" size={13} /> Imagen o Video
            </button>
            <button onClick={() => handleAttachPick("doc")} style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 10px", background: "transparent", border: "none", borderRadius: 5, color: T.white, fontSize: 12, fontWeight: 500, cursor: "pointer", textAlign: "left" }} onMouseEnter={e => e.currentTarget.style.background = T.bg2} onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
              <Ico k="file" size={13} /> Documento / PDF
            </button>
          </div>
        )}

        {isRecording ? (
          <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "space-between", background: T.bg0, border: `1px solid ${T.borderHi}`, borderRadius: 6, padding: "6px 10px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#DC2626", fontWeight: 600 }}>
              <span style={{ width: 7, height: 7, borderRadius: "50%", background: "#DC2626" }} />
              Grabando audio · {Math.floor(recordSeconds / 60)}:{String(recordSeconds % 60).padStart(2, "0")}
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <button onClick={() => stopVoiceRecording(true)} style={{ padding: "4px 9px", borderRadius: 5, border: `1px solid ${T.border}`, background: T.bg1, color: T.whiteDim, fontSize: 11.5, cursor: "pointer" }}>
                Cancelar
              </button>
              <button onClick={() => stopVoiceRecording(false)} style={{ padding: "4px 10px", borderRadius: 5, border: "none", background: T.teal, color: T.btnText, fontSize: 11.5, fontWeight: 600, cursor: "pointer" }}>
                Enviar
              </button>
            </div>
          </div>
        ) : (
          <>
            <button
              onClick={() => setShowAttachMenu(v => !v)}
              title="Adjuntar imagen o documento"
              style={{ width: 32, height: 32, borderRadius: 6, border: `1px solid ${T.border}`, background: T.bg0, color: T.whiteDim, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}
            >
              <Ico k="plus" size={14} />
            </button>

            <button
              type="button"
              onClick={() => setShowTplPicker(true)}
              title="Insertar plantilla de mensaje (o escribe /)"
              style={{ width: 32, height: 32, borderRadius: 6, border: `1px solid ${T.border}`, background: T.bg0, color: T.whiteDim, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}
            >
              <Ico k="template" size={13} />
            </button>

            <input
              value={inputMsg}
              onChange={e => setInputMsg(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !inputMsg.startsWith("/")) { e.preventDefault(); handleSend(); } }}
              placeholder={stagedMedia ? "Agregar comentario (opcional)..." : "Escribe un mensaje o /atajo..."}
              style={{ flex: 1, height: 32, padding: "0 10px", borderRadius: 6, border: `1px solid ${T.border}`, background: T.bg0, color: T.white, fontSize: 12.5, outline: "none" }}
            />

            {inputMsg.trim() || stagedMedia ? (
              <button
                onClick={handleSend}
                title="Enviar"
                style={{ width: 32, height: 32, borderRadius: 6, border: "none", background: T.teal, color: T.btnText, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}
              >
                <Ico k="send" size={13} />
              </button>
            ) : (
              <button
                onClick={startVoiceRecording}
                title="Grabar nota de voz"
                style={{ width: 32, height: 32, borderRadius: 6, border: `1px solid ${T.border}`, background: T.bg0, color: T.white, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}
              >
                <Ico k="mic" size={14} />
              </button>
            )}
          </>
        )}
        </div>
      </div>

      <WhatsAppTemplatePickerModal
        open={showTplPicker}
        onClose={() => setShowTplPicker(false)}
        templates={waPlantillas}
        context={leadTplContext}
        onPick={(rendered) => setInputMsg(rendered)}
        onManage={setModulo ? () => setModulo("whatsapp") : undefined}
      />

      {/* LIGHTBOX PARA IMÁGENES */}
      <Modal open={!!lightboxImg} onClose={() => setLightboxImg(null)} title="Vista previa" width={740}>
        {lightboxImg && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
            <img src={lightboxImg} alt="Vista previa" style={{ maxWidth: "100%", maxHeight: "70vh", borderRadius: 8, objectFit: "contain" }} />
            <div style={{ display: "flex", gap: 8 }}>
              <a href={lightboxImg} download={`imagen_${Date.now()}.jpg`} style={{ textDecoration: "none" }}>
                <Btn variant="primario" size="sm"><Ico k="download" size={13} /> Descargar</Btn>
              </a>
              <Btn variant="secundario" size="sm" onClick={() => setLightboxImg(null)}>Cerrar</Btn>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

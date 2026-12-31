import { useState, useEffect, useRef } from "react";
import { T } from "../theme";
import { Btn, Inp, Tarjeta, Celda, Chip, Ico, Modal, Sel, Campo } from "../components/ui";
import { io } from "socket.io-client";
import { useSupaState, sb } from "../hooks/useSupaState";
import { sileo as toast } from "../utils/sileo";
import { getApiUrl, uid } from "../utils";
import { getAccessibleWhatsAppAccounts } from "../utils/whatsappAccess";
import { useIsMobile } from "../hooks/useIsMobile";
import { DEFAULT_WA_TEMPLATES, renderWaTemplate } from "../utils/waTemplates";
import { WhatsAppTemplatesManager, WhatsAppTemplatePickerModal, WhatsAppSlashBar } from "../components/WhatsAppTemplatesUI";
import { WA_CHAT_TAGS, WhatsAppMenuBotPanel, WhatsAppCampaignsPanel } from "./BotCampanasWA";
import { renderClickableText } from "../utils/linkifyText";

export function ChatWhatsApp({ db, setDb, guardarEnSupa, eliminarDeSupa, t, setModulo, recargar, cargandoFondo }) {
  const isMobile = useIsMobile(820);
  const [waConnected, setWaConnected] = useState(false);
  const [waQR, setWaQR] = useState("");
  const socketRef = useRef(null);

  const WA_SERVER_URL = getApiUrl(db);

  const [chats, setChats] = useState([]);
  const chatsRef = useRef([]);
  useEffect(() => { chatsRef.current = chats; }, [chats]);
  const [activeChatId, setActiveChatId] = useState(null);
  const activeChatIdRef = useRef(null);
  useEffect(() => { activeChatIdRef.current = activeChatId; }, [activeChatId]);
  const [messages, setMessages] = useState({});
  const [logs, setLogs] = useState([]);
  const addLog = (tag, data) => {
    setLogs(prev => [{ t: new Date().toLocaleTimeString(), tag, d: JSON.stringify(data).substring(0, 150) }, ...prev].slice(0, 30));
  };
  const [searchQuery, setSearchQuery] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [showTagMenu, setShowTagMenu] = useState(false);
  const [inputMsg, setInputMsg] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [lightboxImg, setLightboxImg] = useState(null);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const recordTimerRef = useRef(null);
  const cancelRecordingRef = useRef(false);
  const [tab, setTab] = useState("chats"); // 'chats' | 'plantillas' | 'automatizacion'
  const [showTplPicker, setShowTplPicker] = useState(false);
  const [subTab, setSubTab] = useState("simple"); // 'simple' o 'ia'
  const [showVincularModal, setShowVincularModal] = useState(false);
  const [vincularModo, setVincularModo] = useState("pipeline"); // 'pipeline' | 'existente'
  const [vincularSaving, setVincularSaving] = useState(false);
  const [linkForm, setLinkForm] = useState({ nombre: "", telefono: "", titulo: "", pipeline_id: "", etapa_id: "", valor: "" });
  const [searchLink, setSearchLink] = useState("");
  const [syncError, setSyncError] = useState("");

  const [reglas, setReglas] = useState([]);
  const [nuevaRegla, setNuevaRegla] = useState({
    keyword: "",
    reply: "",
    start_time: "00:00",
    end_time: "23:59",
    media_url: "",
    delay: 2,
    ai_prompt: "",
    account_id: "" // "" significa Global
  });


  const [avatars, setAvatars] = useState({});

  const fileInputRef = useRef(null);
  const dummyRef = useRef(null);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [stagedMedia, setStagedMedia] = useState(null);

  const handleAttachMenu = (type) => {
    if (fileInputRef.current) {
      if (type === 'image') fileInputRef.current.accept = "image/*";
      else fileInputRef.current.accept = "*";
      fileInputRef.current.click();
    }
    setShowAttachMenu(false);
  };

  const [selectedAccountId, setSelectedAccountId] = useState(null);
  const selectedAccountIdRef = useRef(null);
  useEffect(() => { selectedAccountIdRef.current = selectedAccountId; }, [selectedAccountId]);
  const [waStatuses, setWaStatuses] = useState({}); // { [accId]: { ready, qr } }

  // Filtrar cuentas a las que el usuario tiene acceso (Privado = solo dueño)
  const misCuentas = getAccessibleWhatsAppAccounts(db.whatsapp_accounts, db.usuario);
  const misCuentasIdsKey = misCuentas.map(c => c.id).join(",");

  useEffect(() => {
    const valid = misCuentas.some(c => c.id === selectedAccountId);
    if (!valid) {
      setSelectedAccountId(misCuentas[0]?.id || null);
      setChats([]);
      setActiveChatId(null);
      setMessages({});
    }
  }, [misCuentasIdsKey, selectedAccountId]);

  useEffect(() => {
    if (socketRef.current) socketRef.current.disconnect();

    const socket = io(WA_SERVER_URL, { query: { org_id: db.usuario?.org_id }, transports: ['websocket', 'polling'], autoConnect: true });
    socketRef.current = socket;

    socket.onAny((event, ...args) => {
      if (['whatsapp_chats_list', 'whatsapp_message', 'whatsapp_chat_history', 'whatsapp_chat_messages'].includes(event)) return; // Ignorar los que ya logueamos
      addLog('ANY_EVENT: ' + event, args);
    });

    const joinAndSync = () => {
      if (db.usuario?.org_id) {
        addLog('EMIT_JOIN_ORG', { org_id: db.usuario.org_id });
        socket.emit('join_org', db.usuario.org_id);
      }
      misCuentas.forEach(acc => {
        socket.emit('get_whatsapp_status', { accountId: acc.id });
      });
      if (selectedAccountId && misCuentas.some(c => c.id === selectedAccountId)) {
        socket.emit('get_whatsapp_chats', { accountId: selectedAccountId, userId: db.usuario?.id });
        if (activeChatIdRef.current) {
          socket.emit('whatsapp_get_chat', {
            accountId: selectedAccountId,
            userId: db.usuario?.id,
            chatId: activeChatIdRef.current,
            org_id: db.usuario?.org_id
          });
        }
      }
    };

    // Pedir estado y unirse a la sala al conectarse (y al reconectarse)
    socket.on('connect', joinAndSync);

    // Si ya está conectado, hacerlo de inmediato
    if (socket.connected) {
      joinAndSync();
    }

    socket.on('whatsapp_qr', ({ accountId, qr }) => {
      setWaStatuses(prev => ({ ...prev, [accountId]: { ...prev[accountId], qr, ready: false, reconnecting: false, disconnected: true, error: "" } }));
    });

    socket.on('whatsapp_ready', ({ accountId, numero, provider }) => {
      setWaStatuses(prev => ({ ...prev, [accountId]: { ...prev[accountId], qr: "", ready: true, reconnecting: false, disconnected: false, error: "", numero, provider } }));
      if (String(accountId) === String(selectedAccountId) && misCuentas.some(c => String(c.id) === String(accountId))) {
        socket.emit('get_whatsapp_chats', { accountId, userId: db.usuario?.id });
        if (activeChatIdRef.current) {
          socket.emit('whatsapp_get_chat', { accountId, userId: db.usuario?.id, chatId: activeChatIdRef.current, org_id: db.usuario?.org_id });
        }
      }
    });

    socket.on('whatsapp_status', ({ accountId, ready, reconnecting, disconnected, error, provider, numero }) => {
      setWaStatuses(prev => {
        const wasReady = Boolean(prev[accountId]?.ready);
        const nextReady = Boolean(ready);
        if (nextReady && !wasReady && String(accountId) === String(selectedAccountId) && misCuentas.some(c => String(c.id) === String(accountId))) {
          socket.emit('get_whatsapp_chats', { accountId, userId: db.usuario?.id });
          if (activeChatIdRef.current) {
            socket.emit('whatsapp_get_chat', { accountId, userId: db.usuario?.id, chatId: activeChatIdRef.current, org_id: db.usuario?.org_id });
          }
        }
        return {
          ...prev,
          [accountId]: {
            ...prev[accountId],
            ready: nextReady,
            reconnecting: Boolean(reconnecting),
            disconnected: Boolean(disconnected),
            error: error || "",
            provider,
            numero
          }
        };
      });
    });

    socket.on('whatsapp_disconnected', ({ accountId, error }) => {
      setWaStatuses(prev => ({ ...prev, [accountId]: { ...prev[accountId], qr: "", ready: false, reconnecting: false, disconnected: true, error: error || "" } }));
    });

    const normTs = (t) => {
      const n = Number(t) || 0;
      if (!n || isNaN(n)) return 0;
      return n > 1e12 ? Math.floor(n / 1000) : Math.floor(n);
    };

    const sortWaChats = (arr) => [...arr].sort((a, b) => {
      const aPin = Number(a.pinTime) || (a.pinned ? 1 : 0);
      const bPin = Number(b.pinTime) || (b.pinned ? 1 : 0);
      if (Boolean(bPin) !== Boolean(aPin)) return bPin ? 1 : -1;
      if (aPin && bPin && aPin !== bPin) return bPin - aPin;
      const tDiff = normTs(b.timestamp) - normTs(a.timestamp);
      if (tDiff !== 0) return tDiff;
      return (a.waOrder ?? 9999) - (b.waOrder ?? 9999);
    });

    socket.on('whatsapp_access_denied', ({ accountId }) => {
      if (String(accountId) === String(selectedAccountId)) {
        setChats([]);
        setActiveChatId(null);
        setMessages({});
      }
    });

    const cleanId = (id) => String(id || '').replace(/\D/g, '');

    socket.on('whatsapp_chats_list', ({ accountId, chats: list }) => {
      addLog('CHATS_LIST_REC', { accountId, receivedCount: list?.length, activeAcc: selectedAccountId });
      if (String(accountId) === String(selectedAccountId) && misCuentas.some(c => String(c.id) === String(accountId))) {
        setChats(prev => {
          // Usar el listado vivo del VPS como fuente autoritativa exacta (mismo orden que WhatsApp principal)
          const prevMap = new Map(prev.map(c => [cleanId(c.id?._serialized), c]));
          const reconciled = (list || []).map((inc, idx) => {
            const old = prevMap.get(cleanId(inc.id?._serialized));
            const incTs = normTs(inc.timestamp);
            return {
              ...inc,
              name: (inc.name && inc.name !== inc.id?.user) ? inc.name : (old?.name || inc.name),
              phone: inc.phone || old?.phone || '',
              pinned: Boolean(inc.pinned),
              pinTime: Number(inc.pinTime) || (inc.pinned ? 1 : 0),
              waOrder: inc.waOrder ?? idx,
              timestamp: incTs,
              lastMessage: inc.lastMessage || old?.lastMessage
            };
          });
          return sortWaChats(reconciled);
        });
        setSyncError("");
        (list || []).slice(0, 40).forEach(c => socket.emit('whatsapp_get_avatar', { accountId, chatId: c.id._serialized }));
      }
    });

    // Cuando WA termina de sincronizar el historial completo, recargamos los chats automáticamente
    socket.on('whatsapp_chats_ready', ({ accountId }) => {
      if (accountId === selectedAccountId && misCuentas.some(c => c.id === accountId)) {
        socket.emit('get_whatsapp_chats', { accountId, userId: db.usuario?.id });
      }
    });

    // Actualización individual de un chat (preservando fijado y nombre real del contacto)
    socket.on('whatsapp_chat_update', ({ accountId: accId, chat }) => {
      if (String(accId) !== String(selectedAccountId) || !misCuentas.some(c => String(c.id) === String(accId))) return;
      const cid = chat?.id?._serialized || '';
      if (!cid || cid === 'status@broadcast' || cid.endsWith('@newsletter') || cid.endsWith('@broadcast')) return;
      const chatPhone = cleanId(chat.phone || cid.split('@')[0]);
      setChats(prev => {
        const exists = prev.find(c =>
          cleanId(c.id._serialized) === cleanId(cid) ||
          c.id._serialized === cid ||
          (chatPhone.length >= 8 && cleanId(c.phone) === chatPhone)
        );
        if (exists) {
          return sortWaChats(prev.map(c => (c === exists)
            ? { ...c, phone: c.phone || chat.phone || '', lastMessage: chat.lastMessage || c.lastMessage, timestamp: Math.max(normTs(c.timestamp), normTs(chat.timestamp)), pinned: chat.pinned !== undefined ? Boolean(chat.pinned) : Boolean(c.pinned) }
            : c));
        }
        return sortWaChats([{ ...chat, timestamp: normTs(chat.timestamp) }, ...prev]);
      });
    });

    socket.on('whatsapp_avatar_res', ({ accountId, id, url }) => {
      if (String(accountId) === String(selectedAccountId) && url) {
        setAvatars(prev => ({ ...prev, [id]: url }));
      }
    });

    const findMatchingChat = (rawChatId, contactNumber = "") => {
      const cid = cleanId(rawChatId);
      const num = cleanId(contactNumber);
      const tailCid = cid.length >= 9 ? cid.slice(-9) : "";
      const tailNum = num.length >= 9 ? num.slice(-9) : "";
      return (chatsRef.current || []).find(c => {
        const cSer = c.id?._serialized || '';
        const cClean = cleanId(cSer);
        const cPhone = cleanId(c.phone);
        if (rawChatId && cSer === rawChatId) return true;
        if (cid && cClean === cid) return true;
        if (cid && cPhone && cPhone === cid) return true;
        if (num && (cClean === num || cPhone === num)) return true;
        if (tailNum && ((cPhone && cPhone.endsWith(tailNum)) || (!cSer.endsWith('@lid') && cClean.endsWith(tailNum)))) return true;
        if (tailCid && !String(rawChatId || '').endsWith('@lid') && cPhone && cPhone.endsWith(tailCid)) return true;
        return false;
      });
    };

    const handleBatchMessages = (data) => {
      const msgs = data.messages || data.msgs || data.data || [];
      const dataAccId = data.accountId || data.account_id || data.accId;
      addLog('BATCH_MSGS_REC', { dataAccId, count: msgs?.length, activeAcc: selectedAccountId });

      if (msgs && msgs.length > 0) {
        addLog('RAW_MSG_SAMPLE', msgs[0]);
      }

      const rawId = data.chatId || data.chat_id || data.id || data.from;
      const cid = cleanId(rawId);

      if (!selectedAccountId || !dataAccId) return;
      if (!misCuentas.some(c => String(c.id) === String(dataAccId))) return;
      if (String(dataAccId) !== String(selectedAccountId) || String(dataAccId) !== String(selectedAccountIdRef.current)) {
        addLog('BATCH_REJECTED_ACC_MISMATCH', { rec: dataAccId, active: selectedAccountId });
        return;
      }
      if (!cid || !msgs || msgs.length === 0) return;

      let addedNew = false;
      setMessages(prev => {
        const existing = (prev[cid] || []).filter(m => !String(m?.id || '').startsWith('snippet-'));
        const prevLastId = existing[existing.length - 1]?.id || null;
        const prevCount = existing.length;
        const map = new Map(existing.map(m => [m.id, m]));
        msgs.forEach(m => {
          const itemAcc = m.account_id || m.accountId;
          if (itemAcc && String(itemAcc) !== String(selectedAccountId)) return;
          const id = m.id?._serialized || m.id || m._serialized || Math.random().toString(36);
          const prevMsg = map.get(id) || {};
          const norm = {
            ...prevMsg,
            id,
            fromMe: m.fromMe === true || m.from_me === true || m.key?.fromMe === true,
            body: m.body || m.text || m.content || m.message?.conversation || m.msg?.body || prevMsg.body || "",
            timestamp: Number(m.timestamp || m.t || m.messageTimestamp || prevMsg.timestamp || Math.floor(Date.now() / 1000)),
            ack: Math.max(Number(m.ack ?? 0), Number(prevMsg.ack ?? 0)),
            hasMedia: Boolean(m.hasMedia || m.has_media || m.mediaData || prevMsg.hasMedia || prevMsg.mediaData),
            type: m.type || prevMsg.type || 'chat',
            mediaData: m.mediaData || m.mediadata || prevMsg.mediaData || null,
            mimeType: m.mimeType || m.mimetype || m.mime_type || prevMsg.mimeType || null,
            fileName: m.fileName || m.file_name || prevMsg.fileName || null
          };
          map.set(id, norm);
        });
        const combined = Array.from(map.values()).sort((a, b) => a.timestamp - b.timestamp);
        const newLastId = combined[combined.length - 1]?.id || null;
        if (combined.length > prevCount || (newLastId && newLastId !== prevLastId)) {
          addedNew = true;
        }
        return { ...prev, [cid]: combined };
      });
      if (addedNew && activeChatIdRef.current && (cid === cleanId(activeChatIdRef.current) || rawId === activeChatIdRef.current)) {
        setTimeout(() => dummyRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
      }
    };

    socket.on('whatsapp_chat_history', handleBatchMessages);
    socket.on('whatsapp_messages', handleBatchMessages);
    socket.on('whatsapp_chat_messages', handleBatchMessages);
    socket.on('whatsapp_receive_messages', handleBatchMessages);

    const ingestIncomingMessage = (msg) => {
      if (!msg) return;
      const msgAccId = msg.account_id || msg.accountId;
      if (!selectedAccountId || !msgAccId) return;
      if (!misCuentas.some(c => String(c.id) === String(selectedAccountId))) return;
      if (!misCuentas.some(c => String(c.id) === String(msgAccId))) return;
      if (String(msgAccId) !== String(selectedAccountId) || String(msgAccId) !== String(selectedAccountIdRef.current)) return;

      const rawIdStr = String(msg.id?._serialized || msg.id || '');
      if (rawIdStr.startsWith('stub_')) return;

      const isFromMe = msg.fromMe === true || msg.from_me === true || msg.key?.fromMe === true;
      let rawChatId = msg.chat_id || msg.chatId;
      if (!rawChatId) {
        rawChatId = isFromMe ? msg.to : msg.from;
      }

      const cid = cleanId(rawChatId);
      const contactNum = cleanId(msg.contact_number);
      if (!cid && !contactNum) return;

      const matchedChat = findMatchingChat(rawChatId, contactNum);
      const matchedSer = matchedChat?.id?._serialized || null;
      const matchedClean = matchedSer ? cleanId(matchedSer) : null;

      const normalizedMsg = {
        id: rawIdStr || msg.clientId || Math.random().toString(36),
        fromMe: isFromMe,
        body: msg.body || msg.text || msg.content || msg.message?.conversation || msg.msg?.body || "",
        timestamp: Number(msg.timestamp || msg.t || msg.messageTimestamp || Math.floor(Date.now() / 1000)),
        ack: msg.ack ?? 0,
        hasMedia: Boolean(msg.hasMedia || msg.has_media || msg.mediaData || msg.mediadata),
        type: msg.type || 'chat',
        mediaData: msg.mediaData || msg.mediadata || null,
        fileName: msg.fileName || msg.file_name || null,
        mimeType: msg.mimeType || msg.mimetype || msg.mime_type || null,
        clientId: msg.clientId
      };

      setMessages(prev => {
        const keys = Array.from(new Set([cid, rawChatId, contactNum, matchedSer, matchedClean].filter(Boolean)));
        const next = { ...prev };
        keys.forEach(k => {
          const chatMsgs = next[k] || [];
          const newMsgs = [...chatMsgs];

          const existsById = newMsgs.findIndex(m => m.id && m.id === normalizedMsg.id);
          const existsByClient = normalizedMsg.clientId ? newMsgs.findIndex(m => m.clientId === normalizedMsg.clientId) : -1;

          const mergePair = (oldM, incM) => ({
            ...oldM,
            ...incM,
            body: incM.body || oldM.body || "",
            mediaData: incM.mediaData || oldM.mediaData || null,
            mimeType: incM.mimeType || oldM.mimeType || null,
            fileName: incM.fileName || oldM.fileName || null,
            hasMedia: Boolean(incM.hasMedia || oldM.hasMedia || incM.mediaData || oldM.mediaData),
            ack: Math.max(Number(oldM.ack) || 0, Number(incM.ack) || 0)
          });

          if (existsByClient !== -1) {
            newMsgs[existsByClient] = mergePair(newMsgs[existsByClient], normalizedMsg);
            if (existsById !== -1 && existsById !== existsByClient) {
              newMsgs.splice(existsById, 1);
            }
          } else if (existsById !== -1) {
            newMsgs[existsById] = mergePair(newMsgs[existsById], normalizedMsg);
          } else {
            newMsgs.push(normalizedMsg);
          }
          next[k] = newMsgs.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
        });
        return next;
      });

      setChats(prevChats => {
        if (!rawChatId || rawChatId === 'status@broadcast' || rawChatId.endsWith('@newsletter') || rawChatId.endsWith('@broadcast')) return prevChats;
        const matchChat = (c) => {
          const cSer = c.id?._serialized || '';
          const cClean = cleanId(cSer);
          const cPhone = cleanId(c.phone);
          return cSer === rawChatId
            || (cid && cClean === cid)
            || (matchedSer && cSer === matchedSer)
            || (contactNum.length >= 8 && (cPhone === contactNum || cClean === contactNum));
        };
        const exists = prevChats.find(matchChat);
        const msgTs = normTs(normalizedMsg.timestamp);
        const previewBody = normalizedMsg.body || (normalizedMsg.hasMedia ? '📎 Archivo multimedia' : '');
        if (exists) {
          return sortWaChats(prevChats.map(c => {
            if (matchChat(c)) {
              return { ...c, phone: c.phone || contactNum || '', lastMessage: { body: previewBody, timestamp: msgTs }, timestamp: Math.max(normTs(c.timestamp), msgTs) };
            }
            return c;
          }));
        } else {
          const phoneNum = contactNum || rawChatId.split('@')[0];
          const newChat = {
            id: { _serialized: rawChatId, user: phoneNum },
            phone: contactNum || '',
            name: msg.contact_name || phoneNum,
            pinned: false,
            timestamp: msgTs,
            lastMessage: { body: previewBody, timestamp: msgTs }
          };
          return sortWaChats([newChat, ...prevChats]);
        }
      });

      const currentActive = activeChatIdRef.current;
      const activeClean = cleanId(currentActive);
      const isForActive = Boolean(
        currentActive && (
          rawChatId === currentActive ||
          (cid && cid === activeClean) ||
          (matchedSer && matchedSer === currentActive) ||
          (contactNum && contactNum === activeClean)
        )
      );
      if (isForActive) {
        setTimeout(() => dummyRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
      }
    };

    socket.on('whatsapp_message', (msg) => {
      addLog('NEW_MSG', msg);
      ingestIncomingMessage(msg);
    });

    // Respaldo instantáneo vía Supabase Realtime (por si Socket.IO tuvo microcorte móvil o webhook Meta guardó directo en DB)
    let rtChannel = null;
    if (selectedAccountId && misCuentas.some(c => String(c.id) === String(selectedAccountId))) {
      rtChannel = sb
        .channel(`wa_live_${selectedAccountId}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'whatsapp_messages', filter: `account_id=eq.${selectedAccountId}` },
          (payload) => {
            if (payload?.new) ingestIncomingMessage(payload.new);
          }
        )
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'whatsapp_messages', filter: `account_id=eq.${selectedAccountId}` },
          (payload) => {
            if (payload?.new) ingestIncomingMessage(payload.new);
          }
        )
        .subscribe();
    }

    // Re-sincronización ligera y segura al volver a la pestaña/app (con cooldown de 15s para nunca saturar el VPS)
    let lastFocusSyncAt = 0;
    const onVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const now = Date.now();
      if (now - lastFocusSyncAt < 15000) return;
      lastFocusSyncAt = now;
      if (!socket.connected) socket.connect();
      else joinAndSync();
    };

    // Solo consultar estado ligero (sin llamar Puppeteer) cada 5s mientras esté reconectando
    const statusWatchTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (!selectedAccountId || !socket.connected) return;
      setWaStatuses(curr => {
        if (!curr[selectedAccountId]?.ready) {
          socket.emit('get_whatsapp_status', { accountId: selectedAccountId });
        }
        return curr;
      });
    }, 5000);

    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);

    socket.on('whatsapp_message_ack', ({ id, oldId, clientId, chat_id, ack, accountId }) => {
      if (!accountId || String(accountId) !== String(selectedAccountId)) return;

      setMessages(prev => {
        const cid = cleanId(chat_id);
        const keys = Array.from(new Set([cid, chat_id].filter(Boolean)));
        let changed = false;
        const next = { ...prev };
        keys.forEach(k => {
          const chatMsgs = next[k];
          if (!chatMsgs) return;
          const index = chatMsgs.findIndex(m =>
            (id && m.id === id) ||
            (oldId && m.id === oldId) ||
            (clientId && (m.clientId === clientId || m.id === clientId))
          );
          if (index !== -1) {
            const newMsgs = [...chatMsgs];
            newMsgs[index] = { ...newMsgs[index], id: id || newMsgs[index].id, ack };
            next[k] = newMsgs;
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    });

    socket.on('whatsapp_send_error', ({ accountId, chatId, clientId, id, error }) => {
      if (!accountId || String(accountId) !== String(selectedAccountId)) return;
      toast.error(error || "No se pudo enviar el mensaje de WhatsApp.");
      setMessages(prev => {
        const cid = cleanId(chatId);
        const keys = Array.from(new Set([cid, chatId].filter(Boolean)));
        let changed = false;
        const next = { ...prev };
        keys.forEach(k => {
          const chatMsgs = next[k];
          if (!chatMsgs) return;
          const index = chatMsgs.findIndex(m =>
            (id && m.id === id) ||
            (clientId && (m.clientId === clientId || m.id === clientId))
          );
          if (index !== -1) {
            const newMsgs = [...chatMsgs];
            newMsgs[index] = { ...newMsgs[index], ack: -1, errorMsg: error || "Error al enviar" };
            next[k] = newMsgs;
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    });

    socket.on('whatsapp_phone_resolved', ({ accountId, chatId, phone }) => {
      if (accountId && String(accountId) !== String(selectedAccountId)) return;
      if (!chatId || !phone) return;
      const cleanP = String(phone).replace(/\D/g, '');
      const rawLid = String(chatId).split('@')[0].replace(/\D/g, '');
      if (String(chatId).endsWith('@lid') && cleanP === rawLid) return;
      const formatted = cleanP ? `+${cleanP}` : phone;
      setChats(prev => prev.map(c => c.id?._serialized === chatId ? { ...c, phone: cleanP } : c));
      if (activeChatIdRef.current === chatId) {
        setLinkForm(prev => ({ ...prev, telefono: formatted }));
      }
    });

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
      clearInterval(statusWatchTimer);
      if (rtChannel) sb.removeChannel(rtChannel);
      if (socketRef.current) socketRef.current.disconnect();
    };
  }, [WA_SERVER_URL, selectedAccountId, db.usuario?.org_id, db.usuario?.id, db.usuario?.role, misCuentasIdsKey]);

  // Limpiar estado al cambiar de cuenta
  useEffect(() => {
    setChats([]);
    setActiveChatId(null);
    setMessages({});
    setAvatars({});
    setSyncError("");
    // Si ya sabemos que está lista, pedimos chats de inmediato
    if (selectedAccountId && waStatuses[selectedAccountId]?.ready && misCuentas.some(c => c.id === selectedAccountId)) {
      socketRef.current?.emit('get_whatsapp_chats', { accountId: selectedAccountId, userId: db.usuario?.id });
    }
  }, [selectedAccountId, misCuentasIdsKey]);

  useEffect(() => {
    if (activeChatId) {
      setTimeout(() => dummyRef.current?.scrollIntoView({ behavior: 'auto' }), 50);
      setTimeout(() => dummyRef.current?.scrollIntoView({ behavior: 'auto' }), 300);
    }
  }, [activeChatId]);

  const misReglas = (db.whatsapp_automations || []).filter(r => {
    if (!r.account_id) return true; // Global
    return r.account_id === selectedAccountId;
  });

  const agregarRegla = async () => {
    if (!nuevaRegla.keyword) return toast.error("Keyword requerida");
    const id = crypto.randomUUID();
    const g = {
      id,
      org_id: db.usuario?.org_id,
      account_id: nuevaRegla.account_id || null, // Nulo es global
      keyword: nuevaRegla.keyword.toLowerCase(),
      reply_text: nuevaRegla.reply,
      ai_prompt: nuevaRegla.ai_prompt,
      media_url: nuevaRegla.media_url,
      delay: nuevaRegla.delay,
      start_time: nuevaRegla.start_time,
      end_time: nuevaRegla.end_time,
      active: true
    };
    await guardarEnSupa("whatsapp_automations", g);
    setDb(d => ({ ...d, whatsapp_automations: [...(d.whatsapp_automations || []), g] }));
    setNuevaRegla({ keyword: "", reply: "", start_time: "00:00", end_time: "23:59", media_url: "", delay: 2, ai_prompt: "", account_id: "" });
    // Sincronizar servidor
    socketRef.current?.emit('whatsapp_update_rules', { rules: [...(db.whatsapp_automations || []), g], org_id: db.usuario?.org_id });
    toast.success("Regla guardada ✅");
  };

  const eliminarRegla = async (id) => {
    if (!confirm("¿Eliminar regla?")) return;
    await eliminarDeSupa("whatsapp_automations", id);
    const filter = db.whatsapp_automations.filter(r => r.id !== id);
    setDb(d => ({ ...d, whatsapp_automations: filter }));
    socketRef.current?.emit('whatsapp_update_rules', { rules: filter, org_id: db.usuario?.org_id });
  };

  const handleSend = () => {
    if (!inputMsg.trim() && !stagedMedia) return;
    if (!activeChatId) return;

    const clientId = "local_" + Date.now();

    if (stagedMedia) {
      socketRef.current.emit('whatsapp_send_media', {
        accountId: selectedAccountId,
        userId: db.usuario?.id,
        to: activeChatId,
        mediaData: stagedMedia.mediaData,
        fileName: stagedMedia.fileName,
        caption: inputMsg,
        clientId,
        org_id: db.usuario?.org_id
      });

      // Optimistic UI Feedback
      const fMsg = {
        id: clientId,
        clientId: clientId,
        chatId: activeChatId,
        fromMe: true,
        body: inputMsg,
        timestamp: Math.floor(Date.now() / 1000),
        ack: 0,
        hasMedia: true,
        mediaData: stagedMedia.mediaData,
        fileName: stagedMedia.fileName,
        mimeType: stagedMedia.mimeType,
        isUploading: true
      };
      setMessages(prev => {
        const cid = String(activeChatId || '').replace(/\D/g, '');
        const chatMsgs = prev[cid] || [];
        return { ...prev, [cid]: [...chatMsgs, fMsg] };
      });
      setStagedMedia(null);
    } else {
      if (socketRef.current && selectedAccountId) {
        const clientId = Date.now().toString();
        socketRef.current.emit('whatsapp_send_message', {
          accountId: selectedAccountId,
          userId: db.usuario?.id,
          to: activeChatId,
          text: inputMsg,
          clientId,
          org_id: db.usuario?.org_id
        });

        // Optimistic UI Feedback for text
        const fMsg = {
          id: clientId,
          clientId: clientId,
          chatId: activeChatId,
          fromMe: true,
          body: inputMsg,
          timestamp: Math.floor(Date.now() / 1000),
          ack: 0
        };
        setMessages(prev => {
          const cid = String(activeChatId || '').replace(/\D/g, '');
          const chatMsgs = prev[cid] || [];
          return { ...prev, [cid]: [...chatMsgs, fMsg] };
        });
      }
    }

    setInputMsg("");
    // Forzar scroll al enviar
    setTimeout(() => dummyRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
  };

  const cancelUpload = (clientId) => {
    setMessages(prev => {
      if (!activeChatId || !prev[activeChatId]) return prev;
      return {
        ...prev,
        [activeChatId]: prev[activeChatId].filter(m => m.id !== clientId)
      };
    });
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file || !activeChatId) return;

    if (file.size > 16 * 1024 * 1024) {
      toast.error("El archivo excede el límite de 16MB.");
      return;
    }

    const reader = new FileReader();
    reader.onload = (ev) => {
      const base64Data = ev.target.result;
      const isImage = file.type.startsWith('image/');

      setStagedMedia({
        mediaData: base64Data,
        fileName: file.name,
        mimeType: file.type,
        isImage
      });
    };
    reader.readAsDataURL(file);
    e.target.value = null;
  };

  const startVoiceRecording = async () => {
    if (!activeChatId) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')
        ? 'audio/ogg;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : 'audio/webm';

      const recorder = new MediaRecorder(stream, { mimeType: preferredMime });
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      cancelRecordingRef.current = false;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        clearInterval(recordTimerRef.current);
        setIsRecording(false);
        setRecordSeconds(0);

        if (cancelRecordingRef.current || audioChunksRef.current.length === 0) return;

        const blob = new Blob(audioChunksRef.current, { type: preferredMime });
        const reader = new FileReader();
        reader.onloadend = () => {
          const base64Data = reader.result;
          const clientId = `voice_${Date.now()}`;
          const ext = preferredMime.includes('ogg') ? 'ogg' : 'webm';

          socketRef.current?.emit('whatsapp_send_media', {
            accountId: selectedAccountId,
            userId: db.usuario?.id,
            to: activeChatId,
            mediaData: base64Data,
            fileName: `nota_de_voz.${ext}`,
            caption: "",
            clientId,
            org_id: db.usuario?.org_id,
            isVoice: true
          });

          const optimistic = {
            id: clientId,
            clientId,
            chatId: activeChatId,
            fromMe: true,
            body: "",
            type: 'ptt',
            hasMedia: true,
            mediaData: base64Data,
            mimeType: preferredMime,
            fileName: `nota_de_voz.${ext}`,
            timestamp: Math.floor(Date.now() / 1000),
            ack: 0
          };
          setMessages(prev => {
            const cid = String(activeChatId || '').replace(/\D/g, '');
            const chatMsgs = prev[cid] || [];
            return { ...prev, [cid]: [...chatMsgs, optimistic] };
          });
          setTimeout(() => dummyRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
      setIsRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = setInterval(() => setRecordSeconds(s => s + 1), 1000);
    } catch (err) {
      toast.error("No se pudo acceder al micrófono. Verifica los permisos del navegador.");
    }
  };

  const stopVoiceRecording = (cancel = false) => {
    cancelRecordingRef.current = cancel;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      clearInterval(recordTimerRef.current);
      setIsRecording(false);
      setRecordSeconds(0);
    }
  };

  const renderAck = (ack, errorMsg = "") => {
    if (ack === -1) return <span title={errorMsg || "Error al enviar"} style={{ color: "#EF4444", marginLeft: 5, fontSize: 11, fontWeight: 700 }}>⚠</span>;
    if (ack === undefined || ack === null || ack === 0) return <span style={{ color: "rgba(255,255,255,0.55)", marginLeft: 5, fontSize: 11 }}>🕐</span>;
    if (ack === 1) return <span style={{ color: "rgba(255,255,255,0.65)", marginLeft: 5, fontSize: 11 }}>✓</span>;
    if (ack === 2) return <span style={{ color: "rgba(255,255,255,0.65)", marginLeft: 5, fontSize: 11 }}>✓✓</span>;
    return <span style={{ color: "#38BDF8", marginLeft: 5, fontSize: 11 }}>✓✓</span>;
  };

  const getChatPhone = (chatId) => {
    const cid = String(chatId || '');
    const rawId = cid.split('@')[0].replace(/\D/g, '');
    const chatObj = chats?.find(c => c.id?._serialized === cid);
    const resolved = String(chatObj?.phone || '').replace(/\D/g, '');
    if (cid.endsWith('@lid')) {
      return (resolved && resolved !== rawId) ? `+${resolved}` : '';
    }
    const digits = resolved || rawId;
    return digits ? `+${digits}` : '';
  };

  const findContactoByChat = (chatId) => {
    const realPhone = getChatPhone(chatId).replace(/\D/g, '');
    const tail = realPhone.slice(-9);
    const cid = String(chatId || '');
    const rawId = cid.split('@')[0].replace(/\D/g, '');
    return (db.contactos || []).find(c => {
      const ct = String(c.telefono || '').replace(/\D/g, '');
      if (!ct) return false;
      if (realPhone && (ct === realPhone || (tail.length >= 8 && ct.endsWith(tail)))) return true;
      if (!cid.endsWith('@lid') && rawId && ct === rawId) return true;
      return false;
    });
  };

  const openVincularModal = () => {
    const realPhone = getChatPhone(activeChatId);
    const chatObj = chats?.find(c => c.id?._serialized === activeChatId);
    const cExistente = findContactoByChat(activeChatId);
    const nombreBase = cExistente?.nombre || chatObj?.name || realPhone;
    const defaultPl = db.pipelines?.[0];

    if (String(activeChatId || '').endsWith('@lid') && socketRef.current && selectedAccountId) {
      socketRef.current.emit('whatsapp_resolve_phone', { accountId: selectedAccountId, chatId: activeChatId });
    }

    setLinkForm({
      nombre: String(nombreBase || realPhone || ""),
      telefono: cExistente?.telefono || realPhone || "",
      titulo: String(nombreBase || realPhone || ""),
      pipeline_id: defaultPl?.id || "",
      etapa_id: defaultPl?.etapas?.[0]?.id || "",
      valor: ""
    });
    setVincularModo("pipeline");
    setSearchLink("");
    setShowVincularModal(true);
  };

  const vincularChatAContacto = async (contactoID) => {
    const phone = getChatPhone(activeChatId);
    const target = (db.contactos || []).find(c => c.id === contactoID);
    if (!target) return;
    const actualizado = { ...target, telefono: phone };
    setDb(prev => ({
      ...prev,
      contactos: prev.contactos.map(c => c.id === contactoID ? actualizado : c)
    }));
    await guardarEnSupa("contactos", actualizado);
    setShowVincularModal(false);
    toast.success("Contacto vinculado correctamente.");
  };

  const vincularAPipeline = async () => {
    if (!linkForm.pipeline_id) {
      toast.error("Selecciona un pipeline para vincular el lead.");
      return;
    }
    setVincularSaving(true);
    try {
      const phone = String(linkForm.telefono || getChatPhone(activeChatId)).trim();
      const cleanPhoneDigits = phone.replace(/\D/g, '');
      const nombreLimpio = (linkForm.nombre || "").trim() || phone;
      const tituloLimpio = (linkForm.titulo || "").trim() || nombreLimpio;
      const valorNum = Number(linkForm.valor) || 0;
      const hoy = new Date().toISOString().slice(0, 10);

      const plSel = (db.pipelines || []).find(p => p.id === linkForm.pipeline_id);
      const etapaId = linkForm.etapa_id || plSel?.etapas?.[0]?.id || "";

      // 1. Buscar o crear automáticamente el contacto con el número real
      let contacto = (db.contactos || []).find(c => {
        const ct = String(c.telefono || '').replace(/\D/g, '');
        return ct && ct === cleanPhoneDigits;
      });
      let nuevoContacto = null;
      if (!contacto) {
        const iniciales = nombreLimpio.split(" ").filter(Boolean).map(w => w[0]).join("").slice(0, 2).toUpperCase() || "WA";
        nuevoContacto = {
          id: "c" + uid(),
          nombre: nombreLimpio,
          email: "",
          telefono: phone,
          empresa: "",
          cargo: "",
          estado: "lead",
          fuente: "WhatsApp",
          valor: valorNum,
          score: 60,
          etiquetas: ["whatsapp"],
          notas: "Creado automáticamente al vincular desde WhatsApp",
          avatar: iniciales,
          color: "#111111",
          creado: hoy,
          ultimo_contacto: hoy
        };
        contacto = nuevoContacto;
      }

      // 2. Crear el Deal en el pipeline seleccionado
      const nuevoDeal = {
        id: "d" + uid(),
        titulo: tituloLimpio,
        contacto_id: contacto.id,
        pipeline_id: linkForm.pipeline_id,
        etapa_id: etapaId,
        valor: valorNum,
        prob: 20,
        responsable: db.usuario?.name || "",
        fecha_cierre: "",
        etiquetas: ["whatsapp"],
        notas: "Vinculado desde WhatsApp",
        creado: hoy
      };

      setDb(prev => ({
        ...prev,
        contactos: nuevoContacto ? [nuevoContacto, ...(prev.contactos || [])] : prev.contactos,
        deals: [nuevoDeal, ...(prev.deals || [])]
      }));

      if (nuevoContacto) {
        await guardarEnSupa("contactos", nuevoContacto);
      }
      await guardarEnSupa("deals", nuevoDeal);

      setShowVincularModal(false);
      toast.success(
        nuevoContacto
          ? `Contacto "${nombreLimpio}" creado y vinculado a ${plSel?.nombre || "Pipeline"}.`
          : `Lead vinculado a ${plSel?.nombre || "Pipeline"}.`
      );
    } catch (e) {
      console.error("Error vinculando a pipeline:", e);
      toast.error("No se pudo vincular el lead. Intenta nuevamente.");
    } finally {
      setVincularSaving(false);
    }
  };

  const selectChat = async (chatId) => {
    const reqAccountId = selectedAccountId;
    if (!reqAccountId || !chatId) return;
    addLog('SELECT_CHAT', { chatId, accountId: reqAccountId });
    setActiveChatId(chatId);

    if (socketRef.current) {
      const payload = { accountId: reqAccountId, userId: db.usuario?.id, chatId, chatId_serialized: chatId, org_id: db.usuario?.org_id };
      addLog('FORCE_SYNC_EMIT', payload);
      socketRef.current.emit('whatsapp_get_chat', payload);
      socketRef.current.emit('whatsapp_get_messages', payload);
      if (String(chatId || '').endsWith('@lid')) {
        socketRef.current.emit('whatsapp_resolve_phone', { accountId: reqAccountId, chatId });
      }
    }

    // Consulta estrictamente aislada por canal (account_id) y organización (org_id)
    let q = sb.from("whatsapp_messages")
      .select("*")
      .eq('chat_id', chatId)
      .eq('account_id', reqAccountId)
      .order('timestamp', { ascending: false })
      .limit(60);
    if (db.usuario?.org_id) {
      q = q.eq('org_id', db.usuario.org_id);
    }
    const { data } = await q;

    // Evitar fuga de historial si el usuario cambió de canal mientras respondía la DB
    if (String(selectedAccountIdRef.current) !== String(reqAccountId)) return;

    let msgs = [];
    if (data && data.length > 0) {
      msgs = data.map(m => ({
        id: m.id,
        fromMe: m.from_me,
        body: m.body || m.text || "",
        timestamp: Number(m.timestamp) || Math.floor(new Date(m.created_at).getTime() / 1000),
        ack: m.ack,
        hasMedia: m.has_media,
        mediaData: m.mediadata,
        fileName: m.file_name,
        mimeType: m.mimetype
      }));
    }

    // Rescate de snippet si la DB falla
    if (msgs.length === 0) {
      const chatInfo = chats.find(c => c.id._serialized === chatId);
      if (chatInfo?.lastMessage) {
        msgs = [{
          id: 'snippet-' + chatId,
          fromMe: chatInfo.lastMessage.fromMe,
          body: chatInfo.lastMessage.body,
          timestamp: chatInfo.lastMessage.timestamp,
          ack: 1
        }];
      }
    }

    const keyClean = String(chatId || '').replace(/\D/g, '');
    setMessages(prev => {
      const existing = prev[keyClean] || [];
      const map = new Map(existing.map(m => [m.id, m]));
      msgs.forEach(m => {
        if (!m?.id || String(m.id).startsWith('stub_')) return;
        const old = map.get(m.id) || {};
        map.set(m.id, {
          ...old,
          ...m,
          mediaData: m.mediaData || old.mediaData || null,
          mimeType: m.mimeType || old.mimeType || null,
          fileName: m.fileName || old.fileName || null,
          hasMedia: Boolean(m.hasMedia || old.hasMedia || m.mediaData || old.mediaData),
          ack: Math.max(Number(old.ack) || 0, Number(m.ack) || 0)
        });
      });
      const merged = Array.from(map.values()).sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
      return { ...prev, [keyClean]: merged };
    });
    setTimeout(() => dummyRef.current?.scrollIntoView({ behavior: 'auto' }), 50);
    setTimeout(() => dummyRef.current?.scrollIntoView({ behavior: 'auto' }), 300);
  };

  const forceSyncRecent = () => {
    if (!activeChatId) return;
    addLog('MANUAL_SYNC_TRIGGERED', { activeChatId });
    if (socketRef.current) {
      const payload = {
        accountId: selectedAccountId,
        userId: db.usuario?.id,
        chatId: activeChatId,
        id: activeChatId,
        chat_id: activeChatId,
        chatId_serialized: activeChatId,
        org_id: db.usuario?.org_id
      };

      addLog('FORCE_SYNC_FULL_BURST', payload);

      // Intentamos todas las combinaciones posibles de eventos de carga
      socketRef.current.emit('whatsapp_get_messages', payload);
      socketRef.current.emit('whatsapp_get_chat', payload);
      socketRef.current.emit('whatsapp_get_history', payload);
      socketRef.current.emit('get_messages', payload);
      socketRef.current.emit('get_chat_messages', payload);
      socketRef.current.emit('fetch_messages', payload);
      socketRef.current.emit('load_chat', payload);
      socketRef.current.emit('sync_chat', payload);
      socketRef.current.emit('get_chat_history', payload);
    }
    selectChat(activeChatId);
    toast.success("Sincronización masiva enviada...");
  };

  const waPlantillas = db.whatsapp_plantillas || [];

  // Etiquetas de colores por conversación (guardadas en organizacion.config.wa_chat_tags para sincronizarse)
  const orgActualWa = (db.organizacion || []).find(o => o.id === db.usuario?.org_id) || (db.organizacion || [])[0] || null;
  const chatTagsMap = orgActualWa?.config?.wa_chat_tags || {};
  const getChatTagKey = (cid) => String(cid || "").split("@")[0].replace(/\D/g, "") || String(cid || "");
  const getTagsForChat = (cid) => {
    const k = getChatTagKey(cid);
    return Array.isArray(chatTagsMap[k]) ? chatTagsMap[k] : [];
  };
  const toggleChatTag = async (cid, tagId) => {
    if (!cid || !orgActualWa || !guardarEnSupa) return;
    const k = getChatTagKey(cid);
    const curr = Array.isArray(chatTagsMap[k]) ? chatTagsMap[k] : [];
    const nextTags = curr.includes(tagId) ? curr.filter(t => t !== tagId) : [...curr, tagId];
    const nextMap = { ...chatTagsMap, [k]: nextTags };
    if (nextTags.length === 0) delete nextMap[k];
    await guardarEnSupa("organizacion", {
      ...orgActualWa,
      config: { ...(orgActualWa.config || {}), wa_chat_tags: nextMap }
    });
  };

  // Atajos dinámicos de slash "/" integrados (/agenda, /propuesta, /portal, /encuesta) + plantillas guardadas
  const dynamicSlashTemplates = (() => {
    const baseUrl = typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : "";
    const activeBk = (db.booking_links || []).find(b => b && b.activo !== false) || (db.booking_links || [])[0];
    const contact = activeChatId ? findContactoByChat(activeChatId) : null;
    const lastQuote = contact
      ? (db.cotizaciones || []).find(q => q && (q.contacto_id === contact.id || String(q.cliente_nombre || "").toLowerCase() === String(contact.nombre || "").toLowerCase()))
      : (db.cotizaciones || [])[0];
    const clientPortal = contact
      ? (db.client_portals || []).find(p => p && (p.contacto_id === contact.id || String(p.cliente_nombre || "").toLowerCase() === String(contact.nombre || "").toLowerCase()))
      : (db.client_portals || [])[0];
    const lastSurvey = (db.encuestas_nps || []).find(s => s && !s.respondida);
    const pendingPayLink = contact
      ? (db.enlaces_cobro || []).find(p => p && p.estado !== "aprobado" && (p.contacto_id === contact.id || String(p.cliente_nombre || "").toLowerCase() === String(contact.nombre || "").toLowerCase()))
      : (db.enlaces_cobro || []).find(p => p && p.estado !== "aprobado");
    const pendingContract = contact
      ? (db.contratos_legales || []).find(c => c && c.estado !== "firmado" && (c.contacto_id === contact.id || String(c.cliente_nombre || "").toLowerCase() === String(contact.nombre || "").toLowerCase()))
      : (db.contratos_legales || []).find(c => c && c.estado !== "firmado");

    const dyn = [];
    if (activeBk) {
      dyn.push({
        id: "__dyn_agenda",
        titulo: `Enlace Agenda de Citas (${activeBk.titulo})`,
        atajo: "/agenda",
        categoria: "Accesos CRM",
        mensaje: `Hola {nombre} 👋 Elige el día, hora y plataforma (Meet, Teams o Zoom) para nuestra reunión aquí:\n${baseUrl}#/agendar/${activeBk.slug}`
      });
    }
    if (lastQuote) {
      dyn.push({
        id: "__dyn_propuesta",
        titulo: `Propuesta ${lastQuote.numero}`,
        atajo: "/propuesta",
        categoria: "Accesos CRM",
        mensaje: `Hola {nombre}, aquí tienes el enlace de tu propuesta *${lastQuote.numero}* para revisarla y firmarla en 1 clic:\n${baseUrl}#/propuesta/${lastQuote.token || lastQuote.id}`
      });
    }
    if (pendingPayLink) {
      dyn.push({
        id: "__dyn_cobro",
        titulo: `Enlace de Cobro (${pendingPayLink.concepto})`,
        atajo: "/cobro",
        categoria: "Accesos CRM",
        mensaje: `Hola {nombre}, aquí tienes tu enlace de pago por *${pendingPayLink.concepto}* ($${pendingPayLink.monto}). Dentro encuentras los datos bancarios y el botón para subir tu comprobante:\n${baseUrl}#/cobro/${pendingPayLink.token || pendingPayLink.id}`
      });
    }
    if (pendingContract) {
      dyn.push({
        id: "__dyn_contrato",
        titulo: `Contrato ${pendingContract.numero || ""} (${pendingContract.cliente_nombre || "Pendiente"})`.trim(),
        atajo: "/contrato",
        categoria: "Accesos CRM",
        mensaje: `Estimado/a {nombre},\n\nAdjuntamos el enlace seguro para revisar y firmar electrónicamente el contrato *${pendingContract.numero || ""}* correspondiente a *${pendingContract.proyecto || pendingContract.titulo || "nuestros servicios"}*:\n${baseUrl}#/contrato/${pendingContract.token || pendingContract.id}\n\nAl finalizar la firma podrás descargar tu copia oficial en PDF.`
      });
    }
    if (clientPortal) {
      dyn.push({
        id: "__dyn_portal",
        titulo: `Portal del Cliente (${clientPortal.cliente_nombre})`,
        atajo: "/portal",
        categoria: "Accesos CRM",
        mensaje: `Hola {nombre}, aquí tienes tu *Portal de Cliente* para ver el avance y tus documentos:\n${baseUrl}#/portal/${clientPortal.token || clientPortal.id}`
      });
    }
    if (lastSurvey) {
      dyn.push({
        id: "__dyn_encuesta",
        titulo: "Encuesta de Satisfacción",
        atajo: "/encuesta",
        categoria: "Accesos CRM",
        mensaje: `Hola {nombre} 😊 ¿Nos ayudas calificándonos en 10 segundos aquí?\n${baseUrl}#/encuesta/${lastSurvey.token || lastSurvey.id}`
      });
    }
    return [...dyn, ...waPlantillas];
  })();

  // Sembrar las 10 plantillas base comerciales una sola vez por organización (100% editables y eliminables)
  useEffect(() => {
    const orgId = db?.usuario?.org_id;
    if (!orgId || cargandoFondo) return;
    const seedKey = `wa_tpl_seeded_${orgId}`;
    if (waPlantillas.length > 0) {
      try { localStorage.setItem(seedKey, "1"); } catch (_) {}
      return;
    }
    try {
      if (localStorage.getItem(seedKey)) return;
      localStorage.setItem(seedKey, "1");
    } catch (_) {}
    const starters = DEFAULT_WA_TEMPLATES.map(d => ({
      id: "wtpl_" + uid(),
      org_id: orgId,
      titulo: d.titulo,
      atajo: d.atajo,
      categoria: d.categoria,
      mensaje: d.mensaje,
      creado_por: db?.usuario?.name || "Sistema",
      creado: new Date().toISOString()
    }));
    guardarEnSupa("whatsapp_plantillas", starters);
  }, [db?.usuario?.org_id, cargandoFondo, waPlantillas.length]);

  const getActiveTemplateContext = () => {
    const cExistente = activeChatId ? findContactoByChat(activeChatId) : null;
    const chatObj = chats?.find(c => c.id?._serialized === activeChatId);
    const phoneStr = activeChatId ? getChatPhone(activeChatId) : "";
    return {
      nombre: cExistente?.nombre || chatObj?.name || "",
      empresa: cExistente?.empresa || "",
      vendedor: db?.usuario?.name || "",
      telefono: cExistente?.telefono || phoneStr || ""
    };
  };

  const handleUseTemplateFromManager = (tpl) => {
    const rendered = renderWaTemplate(tpl.mensaje, getActiveTemplateContext());
    setInputMsg(rendered);
    setTab("chats");
    if (!activeChatId) {
      toast.info("Plantilla lista. Selecciona un chat para enviarla.");
    }
  };

  const handleUpdateReglas = () => {
    if (socketRef.current) {
      socketRef.current.emit('whatsapp_update_rules', { rules: db.whatsapp_automations || [], org_id: db.usuario?.org_id });
      toast.success("¡Configuración enviada! El bot se ha actualizado.");
    } else {
      toast.error("❌ No hay conexión con el servidor de WhatsApp.");
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: isMobile ? "calc(var(--app-height, 100dvh) - 68px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))" : "calc(100vh - 96px)", overflow: "hidden", background: T.bg1, border: `1px solid ${T.border}`, borderRadius: isMobile ? 8 : 10, boxShadow: "var(--shadow-sm)" }}>
      <style>{`@keyframes spin { 100% { transform: rotate(360deg); } }`}</style>

      {/* HEADER TABS EN WHATSAPP */}
      <div style={{ display: "flex", gap: isMobile ? 14 : 24, borderBottom: `1px solid ${T.border}`, padding: isMobile ? "0 12px" : "0 18px", height: 46, alignItems: "center", flexShrink: 0, background: T.bg1, overflowX: "auto" }}>
        <button onClick={() => setTab("chats")} style={{ background: "none", border: "none", color: tab === "chats" ? T.white : T.whiteDim, fontSize: isMobile ? 12.5 : 13, fontWeight: tab === "chats" ? 600 : 500, cursor: "pointer", position: "relative", height: "100%", padding: 0, whiteSpace: "nowrap" }}>
          Conversaciones
          {tab === "chats" && <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: 2, background: T.teal }} />}
        </button>
        <button onClick={() => setTab("plantillas")} style={{ background: "none", border: "none", color: tab === "plantillas" ? T.white : T.whiteDim, fontSize: isMobile ? 12.5 : 13, fontWeight: tab === "plantillas" ? 600 : 500, cursor: "pointer", position: "relative", height: "100%", padding: 0, whiteSpace: "nowrap", display: "inline-flex", alignItems: "center", gap: 6 }}>
          Plantillas
          {waPlantillas.length > 0 && (
            <span style={{ fontSize: 10, fontWeight: 700, padding: "1px 6px", borderRadius: 99, background: T.bg2, color: T.whiteDim, border: `1px solid ${T.border}` }}>
              {waPlantillas.length}
            </span>
          )}
          {tab === "plantillas" && <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: 2, background: T.teal }} />}
        </button>
        <button onClick={() => setTab("automatizacion")} style={{ background: "none", border: "none", color: tab === "automatizacion" ? T.white : T.whiteDim, fontSize: isMobile ? 12.5 : 13, fontWeight: tab === "automatizacion" ? 600 : 500, cursor: "pointer", position: "relative", height: "100%", padding: 0, whiteSpace: "nowrap" }}>
          {isMobile ? "Bot" : "Bot & Horario"}
          {tab === "automatizacion" && <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: 2, background: T.teal }} />}
        </button>
        <button onClick={() => setTab("campanas")} style={{ background: "none", border: "none", color: tab === "campanas" ? T.white : T.whiteDim, fontSize: isMobile ? 12.5 : 13, fontWeight: tab === "campanas" ? 600 : 500, cursor: "pointer", position: "relative", height: "100%", padding: 0, whiteSpace: "nowrap" }}>
          Campañas
          {tab === "campanas" && <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: 2, background: T.teal }} />}
        </button>
        <div style={{ marginLeft: "auto", display: "flex", gap: isMobile ? 6 : 10, alignItems: "center", flexShrink: 0 }}>
          {misCuentas.length > 0 && (
            <>
              <span
                title={waStatuses[selectedAccountId]?.error || ""}
                style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, fontWeight: 500, color: waStatuses[selectedAccountId]?.error ? T.red : T.whiteOff, background: T.bg0, border: `1px solid ${waStatuses[selectedAccountId]?.error ? T.red : T.border}`, borderRadius: 6, padding: isMobile ? "3px 7px" : "4px 10px", whiteSpace: "nowrap" }}
              >
                <span style={{ width: 6, height: 6, borderRadius: "50%", background: waStatuses[selectedAccountId]?.ready ? T.green : waStatuses[selectedAccountId]?.error ? T.red : T.amber }} />
                {waStatuses[selectedAccountId]?.ready ? "En línea" : waStatuses[selectedAccountId]?.error ? "Error" : "Conectando..."}
              </span>
              <Btn variant="secundario" size="sm" onClick={() => { setSyncError("Re-sincronizando..."); socketRef.current?.emit('get_whatsapp_chats', { accountId: selectedAccountId, userId: db.usuario?.id }); }} style={{ padding: isMobile ? "5px 7px" : undefined }}>
                <Ico k="refresh" size={13} />{!isMobile && " Sincronizar"}
              </Btn>
            </>
          )}
        </div>
      </div>

      <div style={{ flex: 1, display: "flex", overflow: "hidden", minHeight: 0 }}>
        {tab === "plantillas" ? (
          <WhatsAppTemplatesManager
            templates={waPlantillas}
            db={db}
            setDb={setDb}
            guardarEnSupa={guardarEnSupa}
            eliminarDeSupa={eliminarDeSupa}
            onUseTemplate={handleUseTemplateFromManager}
            isMobile={isMobile}
          />
        ) : misCuentas.length === 0 ? (() => {
          const hayCanalesPrivados = (db.whatsapp_accounts || []).some(a => !a.org_id || !db.usuario?.org_id || String(a.org_id) === String(db.usuario.org_id));
          return (
            <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: 24, background: T.bg0 }}>
              <div style={{ maxWidth: 560, width: "100%", background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, padding: "32px 28px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
                <div style={{ width: 44, height: 44, borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, color: T.white, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <Ico k={hayCanalesPrivados ? "lock" : "phone"} size={20} />
                </div>
                <div style={{ fontSize: 16, fontWeight: 700, color: T.white }}>
                  {hayCanalesPrivados ? "Canal de WhatsApp Privado" : "Sin canales de WhatsApp vinculados"}
                </div>
                <div style={{ fontSize: 13, color: T.whiteDim, lineHeight: 1.55, maxWidth: 460 }}>
                  {hayCanalesPrivados ? (
                    <>
                      El canal de WhatsApp conectado en esta organización está configurado como <strong>Personal (Solo tú y admins)</strong>. No puedes ver esas conversaciones con tu rol actual; puedes <strong>vincular otro número de WhatsApp</strong> o pedir a un administrador que lo cambie a <strong>Público (Todos)</strong>.
                    </>
                  ) : (
                    <>Aún no tienes un número de WhatsApp vinculado a tu cuenta. Registra un canal para empezar a gestionar tus conversaciones desde el CRM.</>
                  )}
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap", justifyContent: "center" }}>
                  <Btn
                    variant="primario"
                    size="sm"
                    onClick={() => {
                      localStorage.setItem("config_active_tab", "wa_channels");
                      localStorage.setItem("config_open_new_wa", "1");
                      setModulo("config");
                    }}
                  >
                    <Ico k="plus" size={13} /> {hayCanalesPrivados ? "Vincular otro WhatsApp" : "Vincular mi WhatsApp"}
                  </Btn>
                  <Btn variant="secundario" size="sm" onClick={() => recargar && recargar()}>
                    <Ico k="refresh" size={13} /> Verificar nuevamente
                  </Btn>
                </div>
              </div>
            </div>
          );
        })() : (
          <>
            {tab === "chats" && (
              <div style={{ display: "flex", gap: 0, flex: 1, minHeight: 0, minWidth: 0 }}>
                <div style={{ width: isMobile ? "100%" : 300, minWidth: isMobile ? 0 : 300, display: isMobile && activeChatId ? "none" : "flex", flexDirection: "column", borderRight: isMobile ? "none" : `1px solid ${T.border}`, background: T.bg0, flexShrink: 0, position: "relative" }}>
                  <div style={{ padding: "12px 14px", borderBottom: `1px solid ${T.border}`, background: T.bg0 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                      <div style={{ fontSize: 10.5, color: T.whiteDim, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".06em" }}>Canal Activo</div>
                      <button
                        onClick={() => {
                          const num = window.prompt("Ingresa el número de WhatsApp con código de país (ej. 593969930639):");
                          if (num) {
                            const cleanNum = num.replace(/\D/g, '');
                            const cid = `${cleanNum}@c.us`;
                            setChats(prev => {
                              if (prev.find(c => c.id._serialized === cid)) return prev;
                              return [{
                                id: { _serialized: cid, user: cleanNum },
                                name: cleanNum,
                                timestamp: Math.floor(Date.now() / 1000),
                                lastMessage: { body: '' }
                              }, ...prev];
                            });
                            setActiveChatId(cid);
                          }
                        }}
                        style={{ background: T.teal, color: T.btnText, border: "none", borderRadius: 5, padding: "4px 8px", fontSize: 11, fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}
                      >
                        <Ico k="plus" size={12} /> Nuevo
                      </button>
                    </div>
                    <select
                      value={selectedAccountId || ""}
                      onChange={e => setSelectedAccountId(e.target.value)}
                      style={{ width: "100%", padding: "7px 10px", borderRadius: 6, background: T.bg1, color: T.white, border: `1px solid ${T.border}`, fontSize: 12.5, fontWeight: 600, outline: "none", cursor: "pointer", marginBottom: 8 }}
                    >
                      {misCuentas.map(acc => (
                        <option key={acc.id} value={acc.id}>
                          {acc.nombre}
                        </option>
                      ))}
                    </select>
                    <div style={{ position: "relative" }}>
                      <Ico k="search" size={13} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: T.whiteDim }} />
                      <input
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
                        placeholder="Buscar conversación..."
                        style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 6, padding: "7px 10px 7px 30px", color: T.white, width: "100%", outline: "none", fontSize: 12 }}
                      />
                    </div>
                    {/* FILTRO RÁPIDO POR ETIQUETAS DE COLORES */}
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 8 }}>
                      <button
                        type="button"
                        onClick={() => setTagFilter("")}
                        style={{
                          padding: "2.5px 8px", borderRadius: 99, fontSize: 10, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap", fontFamily: "inherit",
                          background: !tagFilter ? T.teal : T.bg1, color: !tagFilter ? T.btnText : T.whiteDim, border: `1px solid ${!tagFilter ? T.teal : T.border}`
                        }}
                      >
                        Todos
                      </button>
                      {WA_CHAT_TAGS.map(tg => {
                        const act = tagFilter === tg.id;
                        return (
                          <button
                            key={tg.id}
                            type="button"
                            onClick={() => setTagFilter(act ? "" : tg.id)}
                            style={{
                              padding: "2.5px 8px", borderRadius: 99, fontSize: 10, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap", fontFamily: "inherit",
                              background: act ? tg.color : tg.bg,
                              color: act ? "#FFFFFF" : tg.color,
                              border: `1px solid ${tg.color}55`
                            }}
                          >
                            {tg.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div style={{ flex: 1, overflowY: "auto" }}>
                    {chats
                      .filter(c => {
                        if (tagFilter && !getTagsForChat(c.id?._serialized).includes(tagFilter)) return false;
                        if (!searchQuery.trim()) return true;
                        const q = searchQuery.toLowerCase();
                        const rec = !String(c.id?._serialized || '').includes('g.us') ? findContactoByChat(c.id?._serialized) : null;
                        return String(rec?.nombre || '').toLowerCase().includes(q) || String(c.name || '').toLowerCase().includes(q) || String(c.id?.user || '').includes(q) || String(c.lastMessage?.body || '').toLowerCase().includes(q);
                      })
                      .map(c => {
                        const isAct = activeChatId === c.id._serialized;
                        const rec = !String(c.id?._serialized || '').includes('g.us') ? findContactoByChat(c.id?._serialized) : null;
                        const chatDisplayName = rec?.nombre ? String(rec.nombre) : String(c.name || c.id?.user || String(c.id?._serialized || '').split('@')[0]);
                        return (
                          <div key={c.id._serialized} onClick={() => selectChat(c.id._serialized)}
                            style={{ padding: "10px 14px", borderBottom: `1px solid ${T.border}`, cursor: "pointer", background: isAct ? T.bg1 : "transparent", borderLeft: isAct ? `2.5px solid ${T.teal}` : "2.5px solid transparent", transition: "background .12s", display: "flex", gap: 10, alignItems: "center" }}
                            onMouseEnter={e => { if (!isAct) e.currentTarget.style.background = T.bg2; }}
                            onMouseLeave={e => { if (!isAct) e.currentTarget.style.background = "transparent"; }}
                          >
                            {avatars[c.id._serialized] ? (
                              <img src={avatars[c.id._serialized]} alt="avatar" style={{ width: 36, height: 36, borderRadius: "50%", objectFit: "cover", flexShrink: 0, border: `1px solid ${T.border}` }} />
                            ) : (
                              <div style={{ width: 36, height: 36, borderRadius: "50%", background: isAct ? T.teal : T.bg2, color: isAct ? T.btnText : T.whiteOff, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 600, fontSize: 13, flexShrink: 0, border: `1px solid ${T.border}` }}>
                                {chatDisplayName ? chatDisplayName.charAt(0).toUpperCase() : <Ico k="users" size={15} />}
                              </div>
                            )}

                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 2, gap: 6 }}>
                                <div style={{ fontWeight: 600, color: T.white, fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={chatDisplayName}>
                                  {chatDisplayName}
                                </div>
                                <div style={{ fontSize: 10.5, color: T.whiteDim, flexShrink: 0, fontVariantNumeric: "tabular-nums", display: "flex", alignItems: "center", gap: 4 }}>
                                  {c.pinned && <span title="Chat fijado" style={{ fontSize: 9.5, fontWeight: 700, padding: "1px 5px", borderRadius: 4, background: T.bg2, border: `1px solid ${T.border}`, color: T.white }}>Fijado</span>}
                                  {(() => {
                                    try {
                                      const raw = Number(c.timestamp);
                                      if (!raw || isNaN(raw)) return '';
                                      const ts = raw > 1e12 ? Math.floor(raw / 1000) : raw;
                                      const d = new Date(ts * 1000);
                                      if (isNaN(d.getTime())) return '';
                                      const now = new Date();
                                      const isToday = d.toDateString() === now.toDateString();
                                      if (isToday) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                                      const yest = new Date(now); yest.setDate(now.getDate() - 1);
                                      if (d.toDateString() === yest.toDateString()) return 'Ayer';
                                      return d.toLocaleDateString('es-EC', { day: '2-digit', month: '2-digit' });
                                    } catch (e) { return ''; }
                                  })()}
                                </div>
                              </div>
                              {c.lastMessage && <div style={{ fontSize: 11.5, color: T.whiteDim, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{typeof c.lastMessage.body === 'object' ? JSON.stringify(c.lastMessage.body) : String(c.lastMessage.body || "")}</div>}
                              {(() => {
                                const cTags = getTagsForChat(c.id?._serialized);
                                if (cTags.length === 0) return null;
                                return (
                                  <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }}>
                                    {cTags.map(tid => {
                                      const def = WA_CHAT_TAGS.find(x => x.id === tid);
                                      if (!def) return null;
                                      return (
                                        <span key={tid} style={{ fontSize: 9.5, fontWeight: 700, padding: "1px 6px", borderRadius: 99, background: def.bg, color: def.color, border: `1px solid ${def.color}40` }}>
                                          {def.label}
                                        </span>
                                      );
                                    })}
                                  </div>
                                );
                              })()}
                            </div>
                          </div>
                        );
                      })}
                    {chats.length === 0 && !syncError && (
                      <div style={{ padding: 40, textAlign: "center", color: T.whiteDim, fontSize: 13, opacity: 0.5 }}>
                        {waStatuses[selectedAccountId]?.ready ? "No hay conversaciones activas." : "Esperando conexión..."}
                      </div>
                    )}
                  </div>

                  {/* OVERLAY DESCONECTADO (solo si realmente requiere QR o está desvinculado; si está reconectando muestra aviso limpio) */}
                  {(() => {
                    const activeAcc = misCuentas.find(a => a.id === selectedAccountId);
                    const st = waStatuses[selectedAccountId] || {};
                    if (!selectedAccountId || st.ready || activeAcc?.provider === 'meta') return null;
                    const needsRelink = Boolean(st.qr || st.disconnected || activeAcc?.estado === 'desconectado');
                    if (!needsRelink) {
                      return (
                        <div style={{ padding: "8px 12px", background: T.bg2, borderTop: `1px solid ${T.border}`, display: "flex", alignItems: "center", gap: 8, fontSize: 11.5, color: T.whiteDim, flexShrink: 0 }}>
                          <span style={{ width: 7, height: 7, borderRadius: "50%", background: T.amber, flexShrink: 0 }} />
                          <span>Reconectando sesión con el servidor...</span>
                        </div>
                      );
                    }
                    return (
                      <div style={{ position: "absolute", top: 100, bottom: 0, left: 0, right: 0, background: "rgba(0,0,0,0.85)", backdropFilter: "blur(4px)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 32, textAlign: "center", zIndex: 10 }}>
                        <div style={{ width: 60, height: 60, borderRadius: "50%", background: T.redS, color: T.red, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 20 }}>
                          <Ico k="slash" size={30} />
                        </div>
                        <div style={{ fontWeight: 800, color: T.white, fontSize: 18, marginBottom: 12 }}>No estás conectado</div>
                        <p style={{ color: T.whiteDim, fontSize: 13, lineHeight: 1.6, marginBottom: 24 }}>Este canal requiere vinculación para poder ver los chats y enviar mensajes.</p>
                        <Btn variant="primario" onClick={() => { localStorage.setItem("config_active_tab", "wa_channels"); setModulo("config"); }} style={{ background: T.red, color: T.white }}>Ir a Vincular Canal</Btn>
                      </div>
                    );
                  })()}
                </div>

                {/* VENTANA DE MENSAJES */}
                <div style={{ flex: 1, background: T.bg1, display: isMobile && !activeChatId ? "none" : "flex", flexDirection: "column", overflow: "hidden", position: "relative", minWidth: 0 }}>
                  {activeChatId ? (
                    <>
                      {(() => {
                        const isGroup = activeChatId.includes('g.us');
                        const cExistente = !isGroup ? findContactoByChat(activeChatId) : null;
                        const activeChatObj = chats?.find(c => c.id?._serialized === activeChatId);
                        const phoneStr = !isGroup ? getChatPhone(activeChatId) : "";
                        const fallbackId = String(activeChatId || '').split('@')[0];
                        const headerName = cExistente?.nombre
                          ? String(cExistente.nombre)
                          : String(activeChatObj?.name || phoneStr || fallbackId);
                        const subPhone = cExistente?.telefono || phoneStr;
                        return (
                          <div style={{ minHeight: 56, padding: isMobile ? "6px 10px" : "6px 18px", borderBottom: `1px solid ${T.border}`, background: T.bg1, display: "flex", alignItems: "center", gap: isMobile ? 8 : 12, flexShrink: 0 }}>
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
                            {avatars[activeChatId] ? (
                              <img src={avatars[activeChatId]} alt="avatar" style={{ width: 34, height: 34, borderRadius: "50%", objectFit: "cover", flexShrink: 0, border: `1px solid ${T.border}` }} />
                            ) : (
                              <div style={{ width: 34, height: 34, borderRadius: "50%", background: T.teal, color: T.btnText, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 13, flexShrink: 0 }}>
                                {headerName ? headerName.charAt(0).toUpperCase() : <Ico k="user" size={14} />}
                              </div>
                            )}
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div title={headerName} style={{ fontWeight: 600, color: T.white, fontSize: 13.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", lineHeight: 1.25 }}>
                                {headerName}
                              </div>
                              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: T.whiteDim, marginTop: 2, overflow: "hidden", whiteSpace: "nowrap" }}>
                                {isGroup ? (
                                  <span>Grupo</span>
                                ) : cExistente ? (
                                  <>
                                    <span style={{ fontSize: 9.5, fontWeight: 700, padding: "1px 6px", borderRadius: 4, background: T.tealSoft, color: T.teal, border: `1px solid ${T.border}`, flexShrink: 0 }}>
                                      Lead
                                    </span>
                                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                      {[subPhone, cExistente.empresa].filter(Boolean).join(" · ") || "Cliente registrado"}
                                    </span>
                                  </>
                                ) : (
                                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                    {phoneStr && phoneStr !== headerName ? `Contacto directo · ${phoneStr}` : "Contacto directo"}
                                  </span>
                                )}
                              </div>
                            </div>

                            {!isGroup && (
                              <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 6, flexShrink: 0, position: "relative" }}>
                                {/* SELECTOR RÁPIDO DE ETIQUETAS DE COLOR */}
                                <Btn variant="secundario" size="sm" onClick={() => setShowTagMenu(v => !v)} title="Etiquetar conversación" style={{ padding: isMobile ? "5px 7px" : undefined }}>
                                  <Ico k="star" size={12} />{!isMobile && (getTagsForChat(activeChatId).length > 0 ? `Etiquetas (${getTagsForChat(activeChatId).length})` : "Etiquetar")}
                                </Btn>
                                {showTagMenu && (
                                  <div style={{ position: "absolute", top: "calc(100% + 6px)", right: 0, width: 205, background: T.bg1, border: `1px solid ${T.borderHi}`, borderRadius: 9, boxShadow: "0 12px 28px rgba(0,0,0,0.22)", padding: 8, zIndex: 60, display: "flex", flexDirection: "column", gap: 4 }}>
                                    <div style={{ fontSize: 10, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", padding: "2px 6px" }}>Etiquetas de chat</div>
                                    {WA_CHAT_TAGS.map(tg => {
                                      const active = getTagsForChat(activeChatId).includes(tg.id);
                                      return (
                                        <button
                                          key={tg.id}
                                          type="button"
                                          onClick={() => toggleChatTag(activeChatId, tg.id)}
                                          style={{
                                            display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 8px", borderRadius: 6, border: "none", cursor: "pointer", fontFamily: "inherit",
                                            background: active ? tg.bg : "transparent", color: active ? tg.color : T.white, fontSize: 12, fontWeight: active ? 700 : 500
                                          }}
                                        >
                                          <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                                            <span style={{ width: 8, height: 8, borderRadius: "50%", background: tg.color }} />
                                            {tg.label}
                                          </span>
                                          {active && <span>✓</span>}
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                                {cExistente ? (
                                  <Btn variant="secundario" size="sm" onClick={openVincularModal} style={{ padding: isMobile ? "5px 8px" : undefined }}>
                                    <Ico k="plus" size={12} /> {isMobile ? "Lead" : "A Pipeline"}
                                  </Btn>
                                ) : (
                                  <Btn variant="secundario" size="sm" onClick={openVincularModal} style={{ padding: isMobile ? "5px 8px" : undefined }}>
                                    <Ico k="user" size={13} /> {isMobile ? "Lead" : "Vincular a Lead"}
                                  </Btn>
                                )}
                              </div>
                            )}
                            <Btn variant="secundario" size="sm" onClick={forceSyncRecent} title="Actualizar mensajes" style={{ padding: isMobile ? "5px 7px" : undefined, flexShrink: 0 }}>
                              <Ico k="refresh" size={13} />{!isMobile && " Actualizar"}
                            </Btn>
                          </div>
                        );
                      })()}

                      <div style={{ flex: 1, overflowY: "auto", padding: isMobile ? "12px 10px" : "18px 22px", display: "flex", flexDirection: "column", gap: 10, background: T.bg0 }}>
                        {(() => {
                          const num = String(activeChatId || '').replace(/\D/g, '');
                          const cid = String(activeChatId || '').split('@')[0];
                          const activeChatObj = chats?.find(c => c.id?._serialized === activeChatId);
                          const phoneKey = String(activeChatObj?.phone || '').replace(/\D/g, '');
                          const allMsgs = [
                            ...(messages[activeChatId] || []),
                            ...(messages[cid] || []),
                            ...(messages[num] || []),
                            ...(phoneKey && phoneKey !== num ? (messages[phoneKey] || []) : [])
                          ];
                          const uniqueMsgsMap = new Map();

                          allMsgs.forEach(m => {
                            // El problema es que el mensaje optimista tiene id="1234" (clientId)
                            // Y el real tiene id="true_1234@c.us" (diferente ID)
                            // Pero AMBOS tienen el mismo 'body' y un 'timestamp' casi idéntico.

                            // Primero intentamos buscar si ya hay un mensaje casi idéntico
                            let foundDuplicateKey = null;
                            for (let [key, existing] of uniqueMsgsMap.entries()) {
                              if (existing.id === m.id) {
                                foundDuplicateKey = key; break;
                              }
                              if (existing.clientId && m.clientId && existing.clientId === m.clientId) {
                                foundDuplicateKey = key; break;
                              }
                              // Si ambos son del mismo usuario, mismo texto, y enviados con menos de 10 segundos de diferencia
                              if (existing.fromMe === m.fromMe && existing.body === m.body && Math.abs(existing.timestamp - m.timestamp) < 10) {
                                foundDuplicateKey = key; break;
                              }
                            }

                            if (foundDuplicateKey) {
                              // Si encontramos duplicado, preferimos conservar el real (que tiene un ID más largo y 'ack' correcto)
                              const existing = uniqueMsgsMap.get(foundDuplicateKey);
                              const preferNew = String(m.id || '').length > String(existing.id || '').length || m.ack > existing.ack || (m.mediaData && !existing.mediaData);
                              if (preferNew) {
                                uniqueMsgsMap.set(foundDuplicateKey, {
                                  ...existing,
                                  ...m,
                                  mediaData: m.mediaData || existing.mediaData || null,
                                  mimeType: m.mimeType || existing.mimeType || null,
                                  fileName: m.fileName || existing.fileName || null,
                                  hasMedia: Boolean(m.hasMedia || existing.hasMedia || m.mediaData || existing.mediaData)
                                });
                              } else {
                                uniqueMsgsMap.set(foundDuplicateKey, { ...m, ...existing });
                              }
                            } else {
                              uniqueMsgsMap.set(m.id || Math.random().toString(), m);
                            }
                          });

                          const getTs = (msgObj) => Number(msgObj?.timestamp) || 0;
                          const msgs = Array.from(uniqueMsgsMap.values())
                            .filter(m => !String(m.id || '').startsWith('stub_') && (m.body || m.text || m.hasMedia || m.mediaData))
                            .sort((a, b) => getTs(a) - getTs(b));

                          return msgs.map((m, i) => {
                            const isMe = m.fromMe === true || m.from_me === true;
                            const hasMedia = m.hasMedia || m.has_media || m.mediaData;
                            const isAudio = hasMedia && (String(m.mimeType || '').startsWith('audio/') || m.type === 'ptt' || m.type === 'audio' || String(m.mediaData || '').startsWith('data:audio/'));
                            const isVideo = hasMedia && (String(m.mimeType || '').startsWith('video/') || m.type === 'video' || String(m.mediaData || '').startsWith('data:video/'));
                            const isImage = hasMedia && !isVideo && (String(m.mimeType || '').startsWith('image/') || m.type === 'image' || m.type === 'sticker' || String(m.mediaData || '').startsWith('data:image/'));
                            return (
                              <div key={i} style={{ display: "flex", justifyContent: isMe ? "flex-end" : "flex-start" }}>
                                <div style={{ maxWidth: "68%", background: isMe ? T.teal : T.bg1, color: isMe ? T.btnText : T.white, border: isMe ? "none" : `1px solid ${T.border}`, padding: "9px 13px", borderRadius: isMe ? "10px 10px 3px 10px" : "10px 10px 10px 3px", boxShadow: "0 1px 2px rgba(15,23,42,0.04)", fontSize: 13, lineHeight: 1.45, position: "relative" }}>
                                  {hasMedia && (
                                    <div style={{ marginBottom: m.body ? 6 : 0, position: "relative", overflow: "hidden", borderRadius: 6 }}>
                                      {isAudio ? (
                                        m.mediaData ? (
                                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                            <audio controls preload="metadata" src={m.mediaData} style={{ height: 34, width: 230, maxWidth: "100%", display: "block", filter: isMe ? "invert(1) hue-rotate(180deg)" : "none" }} />
                                          </div>
                                        ) : (
                                          <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12, opacity: 0.8 }}>
                                            <Ico k="mic" size={14} /> Nota de voz
                                          </div>
                                        )
                                      ) : isVideo ? (
                                        m.mediaData ? (
                                          <video controls preload="metadata" src={m.mediaData} style={{ maxWidth: "100%", maxHeight: 280, borderRadius: 6, display: "block", background: "#000" }} />
                                        ) : (
                                          <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12, opacity: 0.8 }}>
                                            <Ico k="camera" size={14} /> Video
                                          </div>
                                        )
                                      ) : isImage ? (
                                        m.mediaData ? (
                                          <img src={m.mediaData} alt="Imagen" style={{ maxWidth: "100%", maxHeight: m.type === 'sticker' ? 140 : 280, cursor: "pointer", display: "block", borderRadius: 6, objectFit: "contain" }} onClick={() => setLightboxImg(m.mediaData)} />
                                        ) : (
                                          <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12, opacity: 0.8 }}>
                                            <Ico k="image" size={14} /> Imagen
                                          </div>
                                        )
                                      ) : m.mediaData ? (
                                        <a href={m.mediaData} download={m.fileName || "documento"} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 11px", background: isMe ? "rgba(255,255,255,0.12)" : T.bg0, border: `1px solid ${isMe ? "rgba(255,255,255,0.18)" : T.border}`, borderRadius: 7, textDecoration: "none", color: "inherit", minWidth: 200 }}>
                                          <div style={{ width: 32, height: 32, borderRadius: 6, background: isMe ? "rgba(255,255,255,0.18)" : T.bg2, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                                            <Ico k="note" size={16} />
                                          </div>
                                          <div style={{ flex: 1, minWidth: 0 }}>
                                            <div style={{ fontWeight: 600, fontSize: 12, textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap" }}>{m.fileName || "Documento"}</div>
                                            <div style={{ fontSize: 10.5, opacity: 0.72, display: "flex", alignItems: "center", gap: 4 }}>
                                              <Ico k="download" size={11} /> Descargar archivo
                                            </div>
                                          </div>
                                        </a>
                                      ) : null}
                                    </div>
                                  )}
                                  <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                                    {renderClickableText(m.body || m.text || "", { isMe, formatWhatsApp: true })}
                                  </div>
                                  <div style={{ fontSize: 10, color: isMe ? "rgba(255,255,255,0.68)" : T.whiteDim, display: "flex", justifyContent: "flex-end", marginTop: 4, alignItems: "center", gap: 4 }}>
                                    {(() => {
                                      try {
                                        const ts = Number(m.timestamp);
                                        if (!ts || isNaN(ts)) return '';
                                        const d = new Date(ts * 1000);
                                        return isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                                      } catch (e) { return ''; }
                                    })()}
                                    {isMe && renderAck(m.ack, m.errorMsg)}
                                  </div>
                                </div>
                              </div>
                            );
                          });
                        })()}
                        <div ref={dummyRef} />
                      </div>



                      <div style={{ padding: isMobile ? "8px 10px" : "10px 68px 10px 16px", borderTop: `1px solid ${T.border}`, background: T.bg1 }}>
                        <WhatsAppSlashBar
                          inputValue={inputMsg}
                          templates={dynamicSlashTemplates}
                          context={getActiveTemplateContext()}
                          onPick={(rendered) => setInputMsg(rendered)}
                        />
                        {stagedMedia && (
                          <div style={{ padding: "8px 12px", background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6, display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                            <Ico k={stagedMedia.isImage ? "image" : "note"} size={16} style={{ color: T.white }} />
                            <span style={{ fontSize: 12, color: T.white, flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}>{stagedMedia.fileName}</span>
                            <Btn variant="fantasma" size="sm" onClick={() => setStagedMedia(null)} style={{ color: T.red }}><Ico k="trash" size={13} /></Btn>
                          </div>
                        )}
                        {isRecording ? (
                          <div style={{ display: "flex", gap: 10, alignItems: "center", background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6, padding: "4px 10px", height: 36 }}>
                            <span style={{ width: 8, height: 8, borderRadius: "50%", background: T.red, animation: "pulse 1s infinite" }} />
                            <span style={{ fontSize: 12.5, fontWeight: 600, color: T.white, fontVariantNumeric: "tabular-nums" }}>
                              Grabando nota de voz · {Math.floor(recordSeconds / 60)}:{String(recordSeconds % 60).padStart(2, '0')}
                            </span>
                            <div style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
                              <Btn variant="secundario" size="sm" onClick={() => stopVoiceRecording(true)}>
                                <Ico k="x" size={13} /> Cancelar
                              </Btn>
                              <Btn variant="primario" size="sm" onClick={() => stopVoiceRecording(false)}>
                                <Ico k="send" size={13} /> Enviar audio
                              </Btn>
                            </div>
                          </div>
                        ) : (
                          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                            <input type="file" ref={fileInputRef} onChange={handleFileUpload} style={{ display: 'none' }} />
                            <Btn variant="secundario" onClick={() => fileInputRef.current?.click()} title="Adjuntar imagen, video o documento" style={{ width: 36, height: 36, padding: 0, justifyContent: "center", borderRadius: 6, flexShrink: 0 }}>
                              <Ico k="paperclip" size={15} />
                            </Btn>
                            <Btn variant="secundario" onClick={() => setShowTplPicker(true)} title="Insertar plantilla de mensaje (o escribe /)" style={{ width: 36, height: 36, padding: 0, justifyContent: "center", borderRadius: 6, flexShrink: 0 }}>
                              <Ico k="template" size={15} />
                            </Btn>
                            <Inp
                              value={inputMsg}
                              onChange={e => setInputMsg(e.target.value)}
                              placeholder={isMobile ? "Mensaje o /atajo..." : "Escribe un mensaje o /atajo para usar plantilla..."}
                              style={{ flex: 1, height: 36 }}
                              onKeyDown={e => {
                                if (e.key === 'Enter' && !inputMsg.startsWith('/')) handleSend();
                              }}
                            />
                            {!inputMsg.trim() && !stagedMedia ? (
                              <Btn variant="secundario" onClick={startVoiceRecording} title="Grabar nota de voz" style={{ width: 36, height: 36, padding: 0, justifyContent: "center", borderRadius: 6, flexShrink: 0 }}>
                                <Ico k="mic" size={15} />
                              </Btn>
                            ) : (
                              <Btn variant="primario" onClick={handleSend} style={{ width: 36, height: 36, padding: 0, justifyContent: "center", borderRadius: 6, flexShrink: 0 }}>
                                <Ico k="send" size={15} />
                              </Btn>
                            )}
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 24, opacity: 0.6 }}>
                      <div style={{ width: 70, height: 70, borderRadius: "50%", border: `1px dashed ${T.borderHi}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <Ico k="message" size={28} />
                      </div>
                      <span style={{ color: T.whiteDim, fontWeight: 700 }}>Selecciona una conversación para leer los mensajes</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === "automatizacion" && (
              <WhatsAppMenuBotPanel
                db={db}
                guardarEnSupa={guardarEnSupa}
                misCuentas={misCuentas}
              />
            )}

            {tab === "campanas" && (
              <WhatsAppCampaignsPanel
                db={db}
                guardarEnSupa={guardarEnSupa}
                eliminarDeSupa={eliminarDeSupa}
                misCuentas={misCuentas}
              />
            )}
          </>
        )}
      </div>

      <WhatsAppTemplatePickerModal
        open={showTplPicker}
        onClose={() => setShowTplPicker(false)}
        templates={dynamicSlashTemplates}
        context={getActiveTemplateContext()}
        onPick={(rendered) => setInputMsg(rendered)}
        onManage={() => setTab("plantillas")}
      />

      <Modal open={showVincularModal} onClose={() => setShowVincularModal(false)} title="Vincular a Pipeline" width={520}>
        <div style={{ display: "flex", gap: 6, marginBottom: 18, padding: 3, background: T.bg2, borderRadius: 8, border: `1px solid ${T.border}` }}>
          <button
            onClick={() => setVincularModo("pipeline")}
            style={{
              flex: 1, padding: "7px 12px", borderRadius: 6, border: "none", cursor: "pointer", fontSize: 12, fontWeight: 600,
              background: vincularModo === "pipeline" ? T.bg1 : "transparent",
              color: vincularModo === "pipeline" ? T.white : T.whiteDim,
              boxShadow: vincularModo === "pipeline" ? "0 1px 2px rgba(0,0,0,0.06)" : "none"
            }}
          >
            Enviar a Pipeline
          </button>
          <button
            onClick={() => setVincularModo("existente")}
            style={{
              flex: 1, padding: "7px 12px", borderRadius: 6, border: "none", cursor: "pointer", fontSize: 12, fontWeight: 600,
              background: vincularModo === "existente" ? T.bg1 : "transparent",
              color: vincularModo === "existente" ? T.white : T.whiteDim,
              boxShadow: vincularModo === "existente" ? "0 1px 2px rgba(0,0,0,0.06)" : "none"
            }}
          >
            Asociar a Contacto Existente
          </button>
        </div>

        {vincularModo === "pipeline" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ padding: "10px 12px", background: T.bg2, borderRadius: 8, border: `1px solid ${T.border}`, fontSize: 12, color: T.whiteDim }}>
              Se creará automáticamente el contacto <strong style={{ color: T.white }}>{linkForm.telefono || getChatPhone(activeChatId)}</strong> en el CRM y se agregará como lead en el pipeline elegido.
            </div>

            {(!db.pipelines || db.pipelines.length === 0) ? (
              <div style={{ padding: 20, textAlign: "center", color: T.whiteDim, fontSize: 13, border: `1px dashed ${T.borderHi}`, borderRadius: 8 }}>
                No tienes pipelines creados todavía. Crea uno primero en el módulo Pipeline.
              </div>
            ) : (
              <>
                <Campo label="Pipeline destino *">
                  <Sel
                    value={linkForm.pipeline_id}
                    onChange={e => {
                      const pid = e.target.value;
                      const pl = (db.pipelines || []).find(p => p.id === pid);
                      setLinkForm(prev => ({ ...prev, pipeline_id: pid, etapa_id: pl?.etapas?.[0]?.id || "" }));
                    }}
                  >
                    {(db.pipelines || []).map(p => (
                      <option key={p.id} value={p.id}>{p.nombre}</option>
                    ))}
                  </Sel>
                </Campo>

                {(() => {
                  const plSel = (db.pipelines || []).find(p => p.id === linkForm.pipeline_id);
                  const etapas = plSel?.etapas || [];
                  if (etapas.length === 0) return null;
                  return (
                    <Campo label="Etapa inicial">
                      <Sel value={linkForm.etapa_id} onChange={e => setLinkForm(prev => ({ ...prev, etapa_id: e.target.value }))}>
                        {etapas.map(et => (
                          <option key={et.id} value={et.id}>{et.nombre}</option>
                        ))}
                      </Sel>
                    </Campo>
                  );
                })()}

                <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <Campo label="Nombre del contacto">
                    <Inp
                      value={linkForm.nombre}
                      onChange={e => setLinkForm(prev => ({ ...prev, nombre: e.target.value }))}
                      placeholder="Nombre del contacto"
                    />
                  </Campo>
                  <Campo label="Teléfono real">
                    <Inp
                      value={linkForm.telefono}
                      onChange={e => setLinkForm(prev => ({ ...prev, telefono: e.target.value }))}
                      placeholder="Ej. 593991795802"
                    />
                  </Campo>
                </div>

                <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.5fr 1fr", gap: 12 }}>
                  <Campo label="Título del lead / oportunidad">
                    <Inp
                      value={linkForm.titulo}
                      onChange={e => setLinkForm(prev => ({ ...prev, titulo: e.target.value }))}
                      placeholder="Ej. Cotización servicio..."
                    />
                  </Campo>
                  <Campo label="Valor estimado ($)">
                    <Inp
                      type="number"
                      value={linkForm.valor}
                      onChange={e => setLinkForm(prev => ({ ...prev, valor: e.target.value }))}
                      placeholder="0"
                    />
                  </Campo>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
                  <Btn variant="secundario" onClick={() => setShowVincularModal(false)}>Cancelar</Btn>
                  <Btn variant="primario" onClick={vincularAPipeline} disabled={vincularSaving || !linkForm.pipeline_id}>
                    {vincularSaving ? "Vinculando..." : "Vincular y Crear Lead"}
                  </Btn>
                </div>
              </>
            )}
          </div>
        ) : (
          <div>
            <div style={{ marginBottom: 14 }}>
              <p style={{ color: T.whiteDim, fontSize: 12.5, marginBottom: 10 }}>Selecciona un contacto existente en el CRM para asociarle el número {activeChatId?.split('@')[0]}.</p>
              <Inp placeholder="Buscar por nombre o empresa..." value={searchLink} onChange={e => setSearchLink(e.target.value)} />
            </div>
            <div style={{ maxHeight: 320, overflowY: "auto", display: "flex", flexDirection: "column", gap: 6 }}>
              {(db.contactos || []).filter(c => c.nombre?.toLowerCase().includes(searchLink.toLowerCase()) || c.empresa?.toLowerCase().includes(searchLink.toLowerCase())).map(c => (
                <div key={c.id} onClick={() => vincularChatAContacto(c.id)} style={{ padding: "10px 14px", background: T.bg1, borderRadius: 8, border: `1px solid ${T.border}`, cursor: "pointer", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13, color: T.white }}>{c.nombre}</div>
                    <div style={{ fontSize: 11.5, color: T.whiteDim }}>{c.empresa || "Sin empresa"}</div>
                  </div>
                  <Ico k="plus" size={15} style={{ color: T.teal }} />
                </div>
              ))}
              {(db.contactos || []).length === 0 && (
                <div style={{ padding: 20, textAlign: "center", color: T.whiteDim, fontSize: 12.5 }}>No hay contactos registrados aún.</div>
              )}
            </div>
          </div>
        )}
      </Modal>


      <Modal open={!!lightboxImg} onClose={() => setLightboxImg(null)} title="Vista previa" width={780}>
        {lightboxImg && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
            <img src={lightboxImg} alt="Vista previa" style={{ maxWidth: "100%", maxHeight: "72vh", borderRadius: 8, objectFit: "contain" }} />
            <div style={{ display: "flex", gap: 10 }}>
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

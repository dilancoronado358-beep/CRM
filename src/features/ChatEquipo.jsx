import { useState, useEffect, useMemo, useRef } from "react";
import { T } from "../theme";
import { uid, money } from "../utils";
import { Btn, Inp, Modal, Ico } from "../components/ui";
import { sileo } from "../utils/sileo";
import { sb } from "../hooks/useSupaState";
import { useIsMobile } from "../hooks/useIsMobile";
import { renderClickableText } from "../utils/linkifyText";
import {
  GROUP_COLORS,
  GROUP_ICONS,
  QUICK_REACTIONS,
  QUICK_EMOJIS,
  getGeneralRoomId,
  getDirectRoomId,
  getOrgTeammates,
  getAccessibleTeamRooms,
  getRoomDisplayInfo,
  loadReadMap,
  markRoomAsRead,
  countUnreadForRoom,
  formatChatTime,
  formatChatListTime,
  formatChatDayDivider
} from "../utils/teamChat";

const AvatarCircle = ({ name = "?", pic = null, size = 36, color = "#111111", icon = null, rounded = "50%" }) => {
  const initials = String(name || "?").trim().split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase() || "?";
  if (icon) {
    return (
      <div style={{
        width: size, height: size, borderRadius: 10, background: color || "#111111",
        color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center",
        fontSize: Math.round(size * 0.48), flexShrink: 0, userSelect: "none",
        boxShadow: "0 2px 6px rgba(0,0,0,0.12)"
      }}>
        {icon}
      </div>
    );
  }
  if (pic) {
    return (
      <img
        src={pic}
        alt={name}
        style={{ width: size, height: size, borderRadius: rounded, objectFit: "cover", flexShrink: 0, border: `1px solid ${T.border}` }}
      />
    );
  }
  return (
    <div style={{
      width: size, height: size, borderRadius: rounded, background: T.bg2,
      border: `1px solid ${T.borderHi}`, color: T.white, fontWeight: 700,
      fontSize: Math.round(size * 0.36), display: "flex", alignItems: "center",
      justifyContent: "center", flexShrink: 0, userSelect: "none"
    }}>
      {initials}
    </div>
  );
};

export const ChatEquipo = ({
  db,
  setDb,
  guardarEnSupa,
  eliminarDeSupa,
  sendBroadcast,
  setModulo,
  setFocusDealId
}) => {
  const isMobile = useIsMobile(860);
  const usuario = db.usuario;
  const myId = String(usuario?.id || "");
  const myOrgId = usuario?.org_id || "";
  const isAdmin = String(usuario?.role || "").toLowerCase() === "admin";

  const teammates = useMemo(() => getOrgTeammates(db.usuariosApp, usuario), [db.usuariosApp, usuario]);
  const allOrgUsers = useMemo(() => {
    const map = new Map();
    if (usuario?.id) map.set(String(usuario.id), usuario);
    teammates.forEach(u => map.set(String(u.id), u));
    return Array.from(map.values());
  }, [usuario, teammates]);

  const accessibleRooms = useMemo(
    () => getAccessibleTeamRooms(db.team_chat_rooms, usuario),
    [db.team_chat_rooms, usuario]
  );

  const allMessages = useMemo(
    () => (db.team_chat_messages || []).filter(m => m && !m.eliminado),
    [db.team_chat_messages]
  );

  const [selectedRoomId, setSelectedRoomId] = useState(() => {
    if (typeof window !== "undefined" && window.innerWidth <= 860) return null;
    return getGeneralRoomId(usuario?.org_id);
  });
  const [filterTab, setFilterTab] = useState("todos"); // todos | grupos | directos
  const [searchTerm, setSearchTerm] = useState("");
  const [msgSearchOpen, setMsgSearchOpen] = useState(false);
  const [msgSearch, setMsgSearch] = useState("");
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showDealPicker, setShowDealPicker] = useState(false);
  const [dealSearch, setDealSearch] = useState("");
  const [uploadingFile, setUploadingFile] = useState(false);
  const [sending, setSending] = useState(false);
  const [activeMsgActions, setActiveMsgActions] = useState(null);
  const [previewImage, setPreviewImage] = useState(null);
  const [readMap, setReadMap] = useState(() => loadReadMap(myId));

  // Modales: Crear Grupo / Info y gestión del Grupo
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [newGroup, setNewGroup] = useState({
    nombre: "",
    descripcion: "",
    icono: "🚀",
    color: "#111111",
    miembros: []
  });
  const [groupMemberSearch, setGroupMemberSearch] = useState("");
  const [showRoomInfo, setShowRoomInfo] = useState(false);
  const [editGroupData, setEditGroupData] = useState(null);

  // Indicador en tiempo real "está escribiendo..." + notas de voz + menciones @
  const [typingByRoom, setTypingByRoom] = useState({});
  const [isRecording, setIsRecording] = useState(false);
  const [recordSecs, setRecordSecs] = useState(0);
  const [mentionQuery, setMentionQuery] = useState(null); // null o texto tras '@'
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const recordTimerRef = useRef(null);
  const recordSecsRef = useRef(0);
  const recordCancelRef = useRef(false);
  const lastTypingEmitRef = useRef(0);
  const lastReadReceiptRef = useRef({});
  const lastActiveRoomRef = useRef(null);
  const bottomRef = useRef(null);
  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);

  // Mantener sala activa válida (en escritorio abrir #General por defecto)
  useEffect(() => {
    if (!isMobile && !selectedRoomId && accessibleRooms.length > 0) {
      setSelectedRoomId(getGeneralRoomId(myOrgId));
    }
  }, [isMobile, selectedRoomId, accessibleRooms.length, myOrgId]);

  // Avisar a App.jsx qué sala está abierta ahora (para no sonar en el chat que ya estás mirando)
  useEffect(() => {
    window.__CRM_ACTIVE_TEAM_ROOM__ = selectedRoomId || null;
    return () => { window.__CRM_ACTIVE_TEAM_ROOM__ = null; };
  }, [selectedRoomId]);

  // Escuchar eventos en vivo de escritura (typing) y lecturas
  useEffect(() => {
    const onTyping = (e) => {
      const p = e?.detail;
      if (!p || !p.room_id || String(p.user_id) === myId) return;
      setTypingByRoom(prev => ({
        ...prev,
        [p.room_id]: { ...(prev[p.room_id] || {}), [p.user_id]: { name: p.user_name || "Compañero", ts: Date.now() } }
      }));
    };
    const onReadUpdate = () => setReadMap(loadReadMap(myId));
    window.addEventListener("crm-team-typing", onTyping);
    window.addEventListener("crm-team-chat-read-updated", onReadUpdate);

    const cleaner = setInterval(() => {
      const now = Date.now();
      setTypingByRoom(prev => {
        let changed = false;
        const next = {};
        for (const [rId, users] of Object.entries(prev)) {
          const alive = {};
          for (const [uId, info] of Object.entries(users || {})) {
            if (now - info.ts < 3500) alive[uId] = info;
            else changed = true;
          }
          if (Object.keys(alive).length > 0) next[rId] = alive;
        }
        return changed ? next : prev;
      });
    }, 1500);

    return () => {
      window.removeEventListener("crm-team-typing", onTyping);
      window.removeEventListener("crm-team-chat-read-updated", onReadUpdate);
      clearInterval(cleaner);
    };
  }, [myId]);

  // Último mensaje por sala + orden cronológico
  const lastMsgByRoom = useMemo(() => {
    const map = new Map();
    for (const m of allMessages) {
      const prev = map.get(m.room_id);
      if (!prev || new Date(m.creado).getTime() >= new Date(prev.creado).getTime()) {
        map.set(m.room_id, m);
      }
    }
    return map;
  }, [allMessages]);

  const sortedRooms = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return [...accessibleRooms]
      .filter(r => {
        if (filterTab === "grupos" && r.tipo !== "group") return false;
        if (filterTab === "directos" && r.tipo !== "direct") return false;
        if (!q) return true;
        const info = getRoomDisplayInfo(r, usuario, db.usuariosApp);
        return (
          info.title.toLowerCase().includes(q) ||
          info.subtitle.toLowerCase().includes(q) ||
          String(r.ultimo_mensaje || "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        // #General fijado arriba si aún no hay actividad más reciente, o por última actividad
        const tsA = new Date(lastMsgByRoom.get(a.id)?.creado || a.ultima_actividad || a.creado || 0).getTime();
        const tsB = new Date(lastMsgByRoom.get(b.id)?.creado || b.ultima_actividad || b.creado || 0).getTime();
        if (a.es_general && tsA === tsB) return -1;
        if (b.es_general && tsA === tsB) return 1;
        return tsB - tsA;
      });
  }, [accessibleRooms, filterTab, searchTerm, lastMsgByRoom, usuario, db.usuariosApp]);

  // Compañeros disponibles para iniciar chat directo (1 a 1)
  const teammatesForDirectory = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return teammates.filter(u => {
      if (!q) return true;
      return String(u.name || "").toLowerCase().includes(q) || String(u.email || "").toLowerCase().includes(q);
    });
  }, [teammates, searchTerm]);

  const activeRoom = useMemo(() => {
    if (!selectedRoomId) return null;
    const found = accessibleRooms.find(r => r.id === selectedRoomId);
    if (found) {
      lastActiveRoomRef.current = found;
      return found;
    }
    // Blindaje anti-desaparición: nunca dejar activeRoom en null si la sala ya estaba abierta
    if (lastActiveRoomRef.current && lastActiveRoomRef.current.id === selectedRoomId) {
      return lastActiveRoomRef.current;
    }
    if (String(selectedRoomId).startsWith("tdm_") && myId) {
      const peer = teammates.find(u => getDirectRoomId(myOrgId, myId, u.id) === selectedRoomId);
      if (peer) {
        return {
          id: selectedRoomId,
          tipo: "direct",
          nombre: peer.name || "Compañero",
          miembros: [myId, String(peer.id)],
          org_id: myOrgId,
          creado: new Date().toISOString()
        };
      }
    }
    return null;
  }, [accessibleRooms, selectedRoomId, myId, myOrgId, teammates]);

  const activeRoomInfo = useMemo(
    () => getRoomDisplayInfo(activeRoom, usuario, db.usuariosApp),
    [activeRoom, usuario, db.usuariosApp]
  );

  const roomMessages = useMemo(() => {
    if (!activeRoom) return [];
    const q = msgSearch.trim().toLowerCase();
    return allMessages
      .filter(m => m.room_id === activeRoom.id)
      .filter(m => !q || String(m.texto || "").toLowerCase().includes(q) || String(m.sender_name || "").toLowerCase().includes(q))
      .sort((a, b) => new Date(a.creado || 0).getTime() - new Date(b.creado || 0).getTime());
  }, [allMessages, activeRoom, msgSearch]);

  // Marcar sala activa como leída localmente + sincronizar visto (✓✓) en peer_meta.__read_by
  useEffect(() => {
    if (!activeRoom || !myId) return;
    const latest = roomMessages[roomMessages.length - 1];
    const latestTs = latest ? new Date(latest.creado).getTime() : 0;
    const ts = latest ? Math.max(Date.now(), latestTs) : Date.now();
    const updated = markRoomAsRead(myId, activeRoom.id, ts);
    setReadMap({ ...updated });

    // Si hay mensajes de compañeros más recientes que nuestro último visto sincronizado, actualizar __read_by
    if (latest && String(latest.sender_id) !== myId) {
      const existingReadTs = Number(activeRoom.peer_meta?.__read_by?.[myId]?.ts || 0);
      const localReported = Number(lastReadReceiptRef.current[activeRoom.id] || 0);
      if (latestTs > existingReadTs && latestTs > localReported) {
        lastReadReceiptRef.current[activeRoom.id] = ts;
        const nextPeerMeta = {
          ...(activeRoom.peer_meta && typeof activeRoom.peer_meta === "object" ? activeRoom.peer_meta : {}),
          __read_by: {
            ...(activeRoom.peer_meta?.__read_by || {}),
            [myId]: { name: usuario?.name || "Usuario", ts }
          }
        };
        const roomWithRead = { ...activeRoom, peer_meta: nextPeerMeta };
        setDb(d => ({
          ...d,
          team_chat_rooms: (d.team_chat_rooms || []).some(r => r.id === roomWithRead.id)
            ? (d.team_chat_rooms || []).map(r => r.id === roomWithRead.id ? { ...r, peer_meta: nextPeerMeta } : r)
            : [roomWithRead, ...(d.team_chat_rooms || [])]
        }));
        guardarEnSupa("team_chat_rooms", roomWithRead).catch(() => {});
      }
    }
  }, [activeRoom?.id, roomMessages.length, myId]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      try { mediaRecorderRef.current?.stream?.getTracks?.().forEach(t => t.stop()); } catch (_) {}
    };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [activeRoom?.id, roomMessages.length]);

  const totalGroupUnread = useMemo(
    () => accessibleRooms.filter(r => r.tipo === "group").reduce((s, r) => s + countUnreadForRoom(r.id, allMessages, usuario, readMap), 0),
    [accessibleRooms, allMessages, usuario, readMap]
  );
  const totalDirectUnread = useMemo(
    () => accessibleRooms.filter(r => r.tipo === "direct").reduce((s, r) => s + countUnreadForRoom(r.id, allMessages, usuario, readMap), 0),
    [accessibleRooms, allMessages, usuario, readMap]
  );

  // Abrir o crear chat individual (1 a 1) con un compañero (0ms optimista)
  const openDirectChat = (teammate) => {
    if (!teammate?.id || !usuario?.id) return;
    const dmId = getDirectRoomId(myOrgId, usuario.id, teammate.id);
    const existing = accessibleRooms.find(r => r.id === dmId);
    setSelectedRoomId(dmId);
    setReplyTo(null);
    setMsgSearch("");
    setMsgSearchOpen(false);
    setShowEmojiPicker(false);
    setShowDealPicker(false);

    if (!existing) {
      const nowIso = new Date().toISOString();
      const newRoom = {
        id: dmId,
        tipo: "direct",
        nombre: teammate.name || "Compañero",
        miembros: [String(usuario.id), String(teammate.id)],
        peer_meta: {
          [String(usuario.id)]: { name: usuario.name, avatar: usuario.avatar, role: usuario.role, email: usuario.email, profilePic: usuario.profilePic || null },
          [String(teammate.id)]: { name: teammate.name, avatar: teammate.avatar, role: teammate.role, email: teammate.email, profilePic: teammate.profilePic || null }
        },
        creado_por: String(usuario.id),
        creado_por_nombre: usuario.name || "",
        creado: nowIso,
        ultima_actividad: nowIso,
        org_id: myOrgId
      };
      setDb(d => ({ ...d, team_chat_rooms: [newRoom, ...(d.team_chat_rooms || []).filter(r => r.id !== dmId)] }));
      guardarEnSupa("team_chat_rooms", newRoom).catch(() => {});
    }
  };

  // Crear un nuevo grupo (0ms optimista)
  const handleCreateGroup = () => {
    if (!newGroup.nombre.trim()) return sileo.error("Escribe un nombre para el grupo.");
    const members = Array.from(new Set([myId, ...(newGroup.miembros || []).map(String)]));
    if (members.length < 2 && teammates.length > 0) {
      return sileo.error("Selecciona al menos un compañero para el grupo.");
    }
    const nowIso = new Date().toISOString();
    const room = {
      id: "tgrp_" + uid(),
      tipo: "group",
      nombre: newGroup.nombre.trim(),
      descripcion: newGroup.descripcion.trim(),
      icono: newGroup.icono || "🚀",
      color: newGroup.color || "#111111",
      miembros: members,
      admins: [myId],
      creado_por: myId,
      creado_por_nombre: usuario?.name || "Usuario",
      creado: nowIso,
      ultima_actividad: nowIso,
      ultimo_mensaje: `${usuario?.name?.split(" ")[0] || "Usuario"} creó el grupo`,
      org_id: myOrgId
    };
    setDb(d => ({ ...d, team_chat_rooms: [room, ...(d.team_chat_rooms || [])] }));
    setSelectedRoomId(room.id);
    setShowCreateGroup(false);
    setNewGroup({ nombre: "", descripcion: "", icono: "🚀", color: "#111111", miembros: [] });
    setGroupMemberSearch("");
    sileo.success(`Grupo "${room.nombre}" creado`);
    guardarEnSupa("team_chat_rooms", room).catch(() => {});
  };

  // Emitir evento "escribiendo..." con throttle de 2s
  const emitTyping = () => {
    if (!activeRoom || !sendBroadcast) return;
    const now = Date.now();
    if (now - lastTypingEmitRef.current < 2000) return;
    lastTypingEmitRef.current = now;
    sendBroadcast("team_typing", {
      room_id: activeRoom.id,
      user_id: myId,
      user_name: (usuario?.name || "Compañero").split(" ")[0]
    }).catch(() => {});
  };

  // Detectar menciones @Compañero o @Todos en el texto
  const extractMentionsFromText = (txt) => {
    if (!txt || !txt.includes("@")) return [];
    const lower = txt.toLowerCase();
    const found = new Set();
    if (/@todos\b/i.test(txt)) found.add("*");
    for (const u of teammates) {
      const full = String(u.name || "").trim().toLowerCase();
      const first = full.split(/\s+/)[0];
      if ((full && lower.includes(`@${full}`)) || (first && first.length >= 2 && lower.includes(`@${first}`))) {
        found.add(String(u.id));
      }
    }
    return Array.from(found);
  };

  // Candidatos para autocompletado de menciones (@)
  const mentionCandidates = useMemo(() => {
    if (mentionQuery === null || !activeRoom) return [];
    const q = mentionQuery.toLowerCase();
    const list = [];
    if (activeRoom.tipo === "group" && ("todos".includes(q) || !q)) {
      list.push({ id: "*", name: "Todos", role: "Notificar a todo el grupo", isAll: true });
    }
    const pool = activeRoom.tipo === "group" && !activeRoom.es_general && Array.isArray(activeRoom.miembros)
      ? teammates.filter(u => activeRoom.miembros.map(String).includes(String(u.id)))
      : teammates;
    for (const u of pool) {
      if (!q || String(u.name || "").toLowerCase().includes(q)) {
        list.push({ id: String(u.id), name: u.name, pic: u.profilePic, role: u.role === "admin" ? "Admin" : u.role === "manager" ? "Manager" : "Ventas" });
      }
    }
    return list.slice(0, 6);
  }, [mentionQuery, activeRoom, teammates]);

  const insertMention = (candidate) => {
    const label = candidate.isAll ? "Todos" : candidate.name;
    const nextDraft = draft.replace(/@([^\s@]*)$/, `@${label} `);
    setDraft(nextDraft);
    setMentionQuery(null);
    textareaRef.current?.focus();
  };

  // Fijar o desfijar mensaje importante arriba del chat (0ms optimista, guardado en peer_meta.__pinned)
  const handleTogglePin = (msg) => {
    if (!activeRoom || !msg) return;
    const prevPinnedId = activeRoom.peer_meta?.__pinned?.id;
    const nextPinned = prevPinnedId === msg.id ? null : {
      id: msg.id,
      sender_name: msg.sender_name || "Usuario",
      texto: msg.texto || (msg.adjunto?.tipo === "audio" ? "🎙 Nota de voz" : msg.adjunto ? `📎 ${msg.adjunto.nombre}` : msg.deal_ref ? `💼 ${msg.deal_ref.titulo}` : "Mensaje fijado"),
      creado: msg.creado
    };
    const nextPeerMeta = {
      ...(activeRoom.peer_meta && typeof activeRoom.peer_meta === "object" ? activeRoom.peer_meta : {}),
      __pinned: nextPinned
    };
    const roomUpdated = { ...activeRoom, peer_meta: nextPeerMeta };
    setActiveMsgActions(null);
    setDb(d => ({
      ...d,
      team_chat_rooms: (d.team_chat_rooms || []).some(r => r.id === roomUpdated.id)
        ? (d.team_chat_rooms || []).map(r => r.id === roomUpdated.id ? { ...r, peer_meta: nextPeerMeta } : r)
        : [roomUpdated, ...(d.team_chat_rooms || [])]
    }));
    sileo.success(nextPinned ? "Mensaje fijado arriba del chat" : "Mensaje desfijado");
    guardarEnSupa("team_chat_rooms", roomUpdated).catch(() => {});
  };

  // Grabación de Notas de Voz (MediaRecorder compatible con Chrome, Edge, Android y iPhone Safari)
  const formatSecs = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

  const startVoiceRecording = async () => {
    if (!activeRoom || isRecording) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      return sileo.error("Tu navegador no soporta grabación de audio.");
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
      const chosenMime = mimeTypes.find(t => { try { return MediaRecorder.isTypeSupported(t); } catch (_) { return false; } }) || "";
      const recorder = chosenMime ? new MediaRecorder(stream, { mimeType: chosenMime }) : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recordCancelRef.current = false;
      recordSecsRef.current = 0;
      setRecordSecs(0);
      setIsRecording(true);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach(tr => tr.stop());
        if (recordTimerRef.current) clearInterval(recordTimerRef.current);
        setIsRecording(false);
        if (recordCancelRef.current || audioChunksRef.current.length === 0) return;

        const mime = recorder.mimeType || chosenMime || "audio/webm";
        const blob = new Blob(audioChunksRef.current, { type: mime });
        const ext = mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm";
        const durLabel = formatSecs(Math.max(1, recordSecsRef.current));

        setUploadingFile(true);
        try {
          let audioUrl = null;
          if (typeof navigator === "undefined" || navigator.onLine !== false) {
            try {
              const path = `${myOrgId || "general"}/team_chat/voice_${uid()}.${ext}`;
              const upRes = await Promise.race([
                sb.storage.from("crm-documentos").upload(path, blob, { contentType: mime }),
                new Promise((resolve) => setTimeout(() => resolve({ error: new Error("storage_timeout") }), 8000))
              ]);
              if (upRes && !upRes.error) {
                const { data: pub } = sb.storage.from("crm-documentos").getPublicUrl(path);
                audioUrl = pub?.publicUrl || null;
              }
            } catch (_) {}
          }

          if (!audioUrl && blob.size <= 2 * 1024 * 1024) {
            audioUrl = await new Promise(resolve => {
              const r = new FileReader();
              r.onload = () => resolve(r.result);
              r.onerror = () => resolve(null);
              r.readAsDataURL(blob);
            });
          }

          if (!audioUrl) {
            sileo.error("No se pudo guardar la nota de voz.");
            return;
          }

          handleSendMessage({
            adjunto: {
              tipo: "audio",
              nombre: "Nota de voz",
              duracion: durLabel,
              size: `${Math.max(1, Math.round(blob.size / 1024))} KB`,
              url: audioUrl
            }
          });
        } finally {
          setUploadingFile(false);
        }
      };

      recorder.start(250);
      recordTimerRef.current = setInterval(() => {
        recordSecsRef.current += 1;
        setRecordSecs(recordSecsRef.current);
        if (recordSecsRef.current >= 120) {
          stopVoiceRecording(false);
        }
      }, 1000);
    } catch (err) {
      sileo.error("Permite el acceso al micrófono para grabar notas de voz.");
    }
  };

  const stopVoiceRecording = (cancel = false) => {
    recordCancelRef.current = cancel;
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      } else {
        setIsRecording(false);
      }
    } catch (_) {
      setIsRecording(false);
    }
  };

  // Enviar mensaje (0ms optimista en pantalla + guardado paralelo en Supabase)
  const handleSendMessage = ({ customText = null, adjunto = null, dealRef = null } = {}) => {
    if (!activeRoom || !usuario) return;
    const text = (customText !== null ? customText : draft).trim();
    if (!text && !adjunto && !dealRef) return;

    const nowIso = new Date().toISOString();
    const mentions = extractMentionsFromText(text);
    const msg = {
      id: "tm_" + uid(),
      room_id: activeRoom.id,
      sender_id: myId,
      sender_name: usuario.name || "Usuario",
      sender_avatar: usuario.avatar || (usuario.name || "U").slice(0, 2).toUpperCase(),
      sender_pic: usuario.profilePic || null,
      sender_role: usuario.role || "ventas",
      texto: text,
      reply_to: replyTo ? { id: replyTo.id, sender_name: replyTo.sender_name, texto: replyTo.texto || (replyTo.adjunto?.tipo === "audio" ? "🎙 Nota de voz" : replyTo.adjunto ? `📎 ${replyTo.adjunto.nombre}` : replyTo.deal_ref ? `💼 ${replyTo.deal_ref.titulo}` : "") } : null,
      adjunto: adjunto || null,
      deal_ref: dealRef || null,
      reacciones: mentions.length > 0 ? { __mentions: mentions } : {},
      creado: nowIso,
      org_id: myOrgId
    };

    const previewTxt = text
      || (dealRef ? `💼 Lead: ${dealRef.titulo}` : "")
      || (adjunto ? (adjunto.tipo === "audio" ? `🎙 Nota de voz (${adjunto.duracion || "0:01"})` : adjunto.tipo === "img" ? "📷 Imagen" : `📎 ${adjunto.nombre}`) : "");

    const roomUpdated = {
      ...activeRoom,
      ultima_actividad: nowIso,
      ultimo_mensaje: previewTxt.slice(0, 80),
      ultimo_mensaje_por: (usuario.name || "").split(" ")[0]
    };

    // 1. Actualización instantánea (0ms) en UI
    if (customText === null) setDraft("");
    setMentionQuery(null);
    setReplyTo(null);
    setShowEmojiPicker(false);
    setShowDealPicker(false);
    setDb(d => {
      const prevMsgs = Array.isArray(d.team_chat_messages) ? d.team_chat_messages : [];
      const prevRooms = Array.isArray(d.team_chat_rooms) ? d.team_chat_rooms : [];
      const roomExists = prevRooms.some(r => r.id === roomUpdated.id);
      return {
        ...d,
        team_chat_messages: [msg, ...prevMsgs],
        team_chat_rooms: roomExists
          ? prevRooms.map(r => r.id === roomUpdated.id ? { ...r, ...roomUpdated } : r)
          : [roomUpdated, ...prevRooms]
      };
    });
    markRoomAsRead(myId, activeRoom.id, Date.now() + 500);
    textareaRef.current?.focus();

    // 2. Persistencia paralela en Supabase (sin bloquear al usuario)
    Promise.allSettled([
      guardarEnSupa("team_chat_messages", msg),
      guardarEnSupa("team_chat_rooms", roomUpdated)
    ]).catch(() => {});
  };

  // Subir archivo o imagen al chat (con timeout estricto de 8s para no bloquear jamás el botón de envío)
  const handleUploadAttachment = async (file) => {
    if (!file || !activeRoom) return;
    if (file.size > 10 * 1024 * 1024) {
      return sileo.error("El archivo no debe superar los 10 MB.");
    }
    setUploadingFile(true);
    try {
      let fileUrl = null;
      const isImg = file.type.startsWith("image/");
      if (typeof navigator === "undefined" || navigator.onLine !== false) {
        try {
          const ext = file.name.split(".").pop()?.toLowerCase() || (isImg ? "png" : "bin");
          const path = `${myOrgId || "general"}/team_chat/${uid()}.${ext}`;
          const upRes = await Promise.race([
            sb.storage.from("crm-documentos").upload(path, file),
            new Promise((resolve) => setTimeout(() => resolve({ error: new Error("storage_timeout") }), 8000))
          ]);
          if (upRes && !upRes.error) {
            const { data: pub } = sb.storage.from("crm-documentos").getPublicUrl(path);
            fileUrl = pub?.publicUrl || null;
          }
        } catch (_) {}
      }

      if (!fileUrl && isImg) {
        // Comprimir imágenes antes del respaldo base64 para que el historial de chat cargue rápido sin timeouts
        fileUrl = await new Promise(resolve => {
          const r = new FileReader();
          r.onload = (ev) => {
            const img = new Image();
            img.onload = () => {
              try {
                const MAX = 1100;
                let w = img.width, h = img.height;
                if (w > MAX || h > MAX) {
                  if (w > h) { h = Math.round((h * MAX) / w); w = MAX; }
                  else { w = Math.round((w * MAX) / h); h = MAX; }
                }
                const c = document.createElement("canvas");
                c.width = w; c.height = h;
                const ctx = c.getContext("2d");
                ctx.fillStyle = "#FFFFFF";
                ctx.fillRect(0, 0, w, h);
                ctx.drawImage(img, 0, 0, w, h);
                resolve(c.toDataURL("image/jpeg", 0.78));
              } catch (_) {
                resolve(file.size <= 2 * 1024 * 1024 ? ev.target.result : null);
              }
            };
            img.onerror = () => resolve(file.size <= 2 * 1024 * 1024 ? ev.target.result : null);
            img.src = ev.target.result;
          };
          r.onerror = () => resolve(null);
          r.readAsDataURL(file);
        });
      } else if (!fileUrl && file.size <= 2 * 1024 * 1024) {
        fileUrl = await new Promise(resolve => {
          const r = new FileReader();
          r.onload = () => resolve(r.result);
          r.onerror = () => resolve(null);
          r.readAsDataURL(file);
        });
      }

      if (!fileUrl) {
        sileo.error("No se pudo subir el archivo. Intenta con uno menor a 2 MB.");
        return;
      }

      const adjunto = {
        nombre: file.name,
        size: file.size > 1048576 ? (file.size / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(file.size / 1024)) + " KB",
        tipo: isImg ? "img" : "doc",
        url: fileUrl
      };
      await handleSendMessage({ adjunto });
    } finally {
      setUploadingFile(false);
    }
  };

  // Reaccionar con emoji a cualquier mensaje (0ms instantáneo)
  const handleToggleReaction = (msg, emoji) => {
    if (!msg || !myId) return;
    const latestMsg = (db.team_chat_messages || []).find(m => m.id === msg.id) || msg;
    const prevReacts = latestMsg.reacciones && typeof latestMsg.reacciones === "object" ? { ...latestMsg.reacciones } : {};
    const users = Array.isArray(prevReacts[emoji]) ? [...prevReacts[emoji]] : [];
    const hasIt = users.includes(myId);
    const nextUsers = hasIt ? users.filter(id => id !== myId) : [...users, myId];
    if (nextUsers.length === 0) delete prevReacts[emoji];
    else prevReacts[emoji] = nextUsers;

    const updated = { ...latestMsg, reacciones: prevReacts };
    setActiveMsgActions(null);
    // 1. Mostrar inmediatamente en pantalla (0ms)
    setDb(d => ({
      ...d,
      team_chat_messages: (d.team_chat_messages || []).map(m => m.id === updated.id ? updated : m)
    }));
    // 2. Guardar y sincronizar en segundo plano
    guardarEnSupa("team_chat_messages", updated).catch(() => {});
  };

  // Eliminar un mensaje propio (0ms instantáneo)
  const handleDeleteMessage = (msg) => {
    if (!msg) return;
    setActiveMsgActions(null);
    setDb(d => ({
      ...d,
      team_chat_messages: (d.team_chat_messages || []).filter(m => m.id !== msg.id)
    }));
    sileo.success("Mensaje eliminado");
    eliminarDeSupa("team_chat_messages", msg.id).catch(() => {});
  };

  // Guardar cambios del grupo (0ms instantáneo)
  const handleSaveGroupEdit = () => {
    if (!editGroupData || !activeRoom) return;
    if (!editGroupData.nombre.trim()) return sileo.error("El nombre del grupo es obligatorio.");
    const updated = {
      ...activeRoom,
      nombre: editGroupData.nombre.trim(),
      descripcion: editGroupData.descripcion.trim(),
      icono: editGroupData.icono || activeRoom.icono || "💬",
      color: editGroupData.color || activeRoom.color || "#111111",
      miembros: activeRoom.es_general ? ["*"] : Array.from(new Set([myId, ...(editGroupData.miembros || []).map(String)]))
    };
    setDb(d => ({
      ...d,
      team_chat_rooms: (d.team_chat_rooms || []).map(r => r.id === updated.id ? updated : r)
    }));
    setShowRoomInfo(false);
    setEditGroupData(null);
    sileo.success("Grupo actualizado");
    guardarEnSupa("team_chat_rooms", updated).catch(() => {});
  };

  // Salir o eliminar grupo
  const handleLeaveOrDeleteGroup = async (mode = "leave") => {
    if (!activeRoom || activeRoom.es_general) return;
    if (mode === "delete") {
      if (!confirm(`¿Eliminar permanentemente el grupo "${activeRoom.nombre}"?`)) return;
      await eliminarDeSupa("team_chat_rooms", activeRoom.id);
      setShowRoomInfo(false);
      setSelectedRoomId(isMobile ? null : getGeneralRoomId(myOrgId));
      sileo.success("Grupo eliminado");
      return;
    }
    const nextMembers = (activeRoom.miembros || []).filter(id => String(id) !== myId);
    if (nextMembers.length === 0) {
      await eliminarDeSupa("team_chat_rooms", activeRoom.id);
    } else {
      await guardarEnSupa("team_chat_rooms", { ...activeRoom, miembros: nextMembers });
    }
    setShowRoomInfo(false);
    setSelectedRoomId(isMobile ? null : getGeneralRoomId(myOrgId));
    sileo.info(`Saliste de "${activeRoom.nombre}"`);
  };

  const typingNames = activeRoom
    ? Object.values(typingByRoom[activeRoom.id] || {}).map(u => u.name)
    : [];

  const dealsForPicker = useMemo(() => {
    const q = dealSearch.trim().toLowerCase();
    return (db.deals || [])
      .filter(d => !q || String(d.titulo || "").toLowerCase().includes(q))
      .slice(0, 12);
  }, [db.deals, dealSearch]);

  const showSidebarPanel = !isMobile || !selectedRoomId;
  const showChatPanel = !isMobile || Boolean(selectedRoomId);

  const canManageActiveGroup = Boolean(
    activeRoom &&
    activeRoom.tipo === "group" &&
    !activeRoom.es_general &&
    (isAdmin || String(activeRoom.creado_por) === myId || (activeRoom.admins || []).map(String).includes(myId))
  );

  return (
    <div style={{
      display: "flex",
      height: isMobile ? "calc(var(--app-height, 100dvh) - 68px)" : "calc(100vh - 88px)",
      minHeight: 480,
      background: T.bg1,
      border: `1px solid ${T.border}`,
      borderRadius: isMobile ? 10 : 12,
      overflow: "hidden",
      boxShadow: "var(--shadow-sm)"
    }}>
      {/* ─── PANEL IZQUIERDO: SALAS, GRUPOS Y COMPAÑEROS ─── */}
      {showSidebarPanel && (
        <div style={{
          width: isMobile ? "100%" : 320,
          flexShrink: 0,
          borderRight: isMobile ? "none" : `1px solid ${T.border}`,
          display: "flex",
          flexDirection: "column",
          background: T.bg1,
          minHeight: 0
        }}>
          {/* CABECERA */}
          <div style={{ padding: "14px 14px 12px", borderBottom: `1px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <div>
                <div style={{ fontSize: 15.5, fontWeight: 700, color: T.white, letterSpacing: "-0.02em", display: "flex", alignItems: "center", gap: 7 }}>
                  <span>Chat de Equipo</span>
                  <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 7px", borderRadius: 99, background: T.bg0, border: `1px solid ${T.border}`, color: T.whiteDim }}>
                    {allOrgUsers.length}
                  </span>
                </div>
                <div style={{ fontSize: 11, color: T.whiteDim, marginTop: 1 }}>
                  Mensajes 1 a 1 y grupos internos en vivo
                </div>
              </div>
              <Btn
                size="sm"
                onClick={() => {
                  setNewGroup({ nombre: "", descripcion: "", icono: "🚀", color: "#111111", miembros: [] });
                  setShowCreateGroup(true);
                }}
                style={{ height: 32, padding: "0 11px", fontSize: 11.5, flexShrink: 0 }}
              >
                <Ico k="plus" size={12} /> Grupo
              </Btn>
            </div>

            {/* BUSCADOR */}
            <div style={{ display: "flex", alignItems: "center", gap: 8, background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8, padding: "0 10px", height: 34 }}>
              <Ico k="search" size={13} style={{ color: T.whiteDim, flexShrink: 0 }} />
              <input
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder="Buscar grupo o compañero..."
                style={{ border: "none", background: "transparent", color: T.white, fontSize: 12.5, width: "100%", outline: "none", fontFamily: "inherit" }}
              />
              {searchTerm && (
                <button type="button" onClick={() => setSearchTerm("")} style={{ background: "none", border: "none", color: T.whiteDim, cursor: "pointer", padding: 0, display: "flex" }}>
                  <Ico k="x" size={12} />
                </button>
              )}
            </div>

            {/* PESTAÑAS DE FILTRO */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 3, background: T.bg0, padding: 3, borderRadius: 7, border: `1px solid ${T.border}` }}>
              {[
                { id: "todos", label: "Todos", badge: totalGroupUnread + totalDirectUnread },
                { id: "grupos", label: "Grupos", badge: totalGroupUnread },
                { id: "directos", label: "Directos", badge: totalDirectUnread }
              ].map(t => {
                const act = filterTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setFilterTab(t.id)}
                    style={{
                      padding: "6px 6px",
                      borderRadius: 5,
                      border: "none",
                      cursor: "pointer",
                      fontFamily: "inherit",
                      fontSize: 11.5,
                      fontWeight: 600,
                      background: act ? T.teal : "transparent",
                      color: act ? T.btnText : T.whiteDim,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 5,
                      transition: "all .15s"
                    }}
                  >
                    <span>{t.label}</span>
                    {t.badge > 0 && (
                      <span style={{
                        fontSize: 9.5,
                        fontWeight: 800,
                        padding: "0 5px",
                        minWidth: 16,
                        height: 16,
                        borderRadius: 99,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        background: act ? "rgba(255,255,255,0.22)" : T.red,
                        color: "#FFFFFF"
                      }}>
                        {t.badge > 99 ? "99+" : t.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* LISTA DE CONVERSACIONES Y COMPAÑEROS */}
          <div style={{ flex: 1, overflowY: "auto", padding: "8px 8px 16px", display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: T.whiteFade, textTransform: "uppercase", letterSpacing: ".07em", padding: "6px 8px 4px" }}>
              Conversaciones ({sortedRooms.length})
            </div>

            {sortedRooms.map(room => {
              const info = getRoomDisplayInfo(room, usuario, db.usuariosApp);
              const lastMsg = lastMsgByRoom.get(room.id);
              const unread = countUnreadForRoom(room.id, allMessages, usuario, readMap);
              const isSelected = selectedRoomId === room.id;
              const isTypingHere = Object.keys(typingByRoom[room.id] || {}).length > 0;
              const previewText = isTypingHere
                ? "Escribiendo..."
                : lastMsg
                  ? `${room.tipo === "group" ? `${(lastMsg.sender_name || "").split(" ")[0]}: ` : ""}${lastMsg.texto || (lastMsg.deal_ref ? `💼 ${lastMsg.deal_ref.titulo}` : lastMsg.adjunto ? `📎 ${lastMsg.adjunto.nombre}` : "")}`
                  : (room.ultimo_mensaje || info.subtitle);

              return (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => {
                    setSelectedRoomId(room.id);
                    setReplyTo(null);
                    setMsgSearch("");
                    setMsgSearchOpen(false);
                  }}
                  style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "9px 10px",
                    borderRadius: 9,
                    border: `1px solid ${isSelected ? T.borderHi : "transparent"}`,
                    background: isSelected ? T.bg2 : "transparent",
                    cursor: "pointer",
                    textAlign: "left",
                    fontFamily: "inherit",
                    transition: "background .12s ease"
                  }}
                  onMouseEnter={e => { if (!isSelected) e.currentTarget.style.background = T.bg0; }}
                  onMouseLeave={e => { if (!isSelected) e.currentTarget.style.background = "transparent"; }}
                >
                  <AvatarCircle
                    name={info.title}
                    pic={info.pic}
                    icon={info.icon}
                    color={info.color}
                    size={38}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                      <div style={{ fontSize: 13, fontWeight: unread > 0 ? 700 : 600, color: T.white, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", display: "flex", alignItems: "center", gap: 5 }}>
                        <span>{room.es_general ? `# ${info.title}` : info.title}</span>
                      </div>
                      <span style={{ fontSize: 10.5, color: unread > 0 ? T.teal : T.whiteFade, fontWeight: unread > 0 ? 700 : 500, flexShrink: 0 }}>
                        {formatChatListTime(lastMsg?.creado || room.ultima_actividad)}
                      </span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginTop: 2 }}>
                      <span style={{
                        fontSize: 11.5,
                        color: isTypingHere ? T.green : (unread > 0 ? T.white : T.whiteDim),
                        fontWeight: (unread > 0 || isTypingHere) ? 600 : 400,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap"
                      }}>
                        {previewText}
                      </span>
                      {unread > 0 && (
                        <span style={{
                          minWidth: 18,
                          height: 18,
                          padding: "0 5px",
                          borderRadius: 99,
                          background: T.teal,
                          color: T.btnText,
                          fontSize: 10,
                          fontWeight: 800,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0
                        }}>
                          {unread > 99 ? "99+" : unread}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}

            {/* DIRECTORIO DE COMPAÑEROS PARA CHAT DIRECTO 1 A 1 */}
            {filterTab !== "grupos" && (
              <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
                <div style={{ fontSize: 10, fontWeight: 700, color: T.whiteFade, textTransform: "uppercase", letterSpacing: ".07em", padding: "2px 8px 6px" }}>
                  Compañeros ({teammatesForDirectory.length}) · Chat 1 a 1
                </div>
                {teammatesForDirectory.length === 0 ? (
                  <div style={{ padding: "12px 10px", fontSize: 12, color: T.whiteDim, textAlign: "center" }}>
                    {teammates.length === 0
                      ? "Crea más usuarios en Configuración → Equipo para chatear con ellos."
                      : "No se encontraron compañeros."}
                  </div>
                ) : (
                  teammatesForDirectory.map(u => {
                    const roleTxt = u.role === "admin" ? "Admin" : u.role === "manager" ? "Manager" : "Ventas";
                    const dmId = getDirectRoomId(myOrgId, myId, u.id);
                    const isActive = selectedRoomId === dmId;
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => openDirectChat(u)}
                        style={{
                          width: "100%",
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          padding: "7px 10px",
                          borderRadius: 8,
                          border: "none",
                          background: isActive ? T.bg2 : "transparent",
                          cursor: "pointer",
                          textAlign: "left",
                          fontFamily: "inherit",
                          transition: "background .12s"
                        }}
                        onMouseEnter={e => { if (!isActive) e.currentTarget.style.background = T.bg0; }}
                        onMouseLeave={e => { if (!isActive) e.currentTarget.style.background = "transparent"; }}
                      >
                        <div style={{ position: "relative" }}>
                          <AvatarCircle name={u.name} pic={u.profilePic} size={32} />
                          <span style={{ position: "absolute", right: -1, bottom: -1, width: 9, height: 9, borderRadius: "50%", background: T.green, border: `2px solid ${T.bg1}` }} />
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 12.5, fontWeight: 600, color: T.white, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {u.name}
                          </div>
                          <div style={{ fontSize: 10.5, color: T.whiteDim }}>{roleTxt}</div>
                        </div>
                        <span style={{ fontSize: 10.5, fontWeight: 600, color: T.whiteDim, background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 5, padding: "2px 7px" }}>
                          Chat
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ─── PANEL DERECHO: CONVERSACIÓN EN VIVO ─── */}
      {showChatPanel && (
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", background: T.bg0, position: "relative" }}>
          {!activeRoom ? (
            <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 32, textAlign: "center", gap: 12 }}>
              <div style={{ width: 56, height: 56, borderRadius: 14, background: T.bg1, border: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 26 }}>
                💬
              </div>
              <div style={{ fontSize: 16, fontWeight: 700, color: T.white }}>Chat de Equipo Interno</div>
              <div style={{ fontSize: 13, color: T.whiteDim, maxWidth: 340, lineHeight: 1.5 }}>
                Elige un compañero para iniciar un chat privado 1 a 1 o crea un grupo para coordinar ventas, entregas y seguimiento en tiempo real.
              </div>
              <Btn onClick={() => setShowCreateGroup(true)}>
                <Ico k="plus" size={14} /> Crear primer grupo
              </Btn>
            </div>
          ) : (
            <>
              {/* HEADER DE CONVERSACIÓN */}
              <div style={{
                padding: isMobile ? "10px 12px" : "12px 18px",
                background: T.bg1,
                borderBottom: `1px solid ${T.border}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                flexShrink: 0
              }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                  {isMobile && (
                    <button
                      type="button"
                      onClick={() => setSelectedRoomId(null)}
                      aria-label="Volver a conversaciones"
                      style={{ width: 32, height: 32, borderRadius: 7, border: `1px solid ${T.border}`, background: T.bg0, color: T.white, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}
                    >
                      <Ico k="arrow" size={14} style={{ transform: "rotate(180deg)" }} />
                    </button>
                  )}
                  <AvatarCircle
                    name={activeRoomInfo.title}
                    pic={activeRoomInfo.pic}
                    icon={activeRoomInfo.icon}
                    color={activeRoomInfo.color}
                    size={38}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 700, color: T.white, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", display: "flex", alignItems: "center", gap: 6 }}>
                      <span>{activeRoom.es_general ? `# ${activeRoomInfo.title}` : activeRoomInfo.title}</span>
                      {activeRoom.tipo === "group" && (
                        <span style={{ fontSize: 10, fontWeight: 600, padding: "1px 6px", borderRadius: 4, background: T.bg0, border: `1px solid ${T.border}`, color: T.whiteDim }}>
                          {activeRoomInfo.memberCount} {activeRoomInfo.memberCount === 1 ? "miembro" : "miembros"}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 11.5, color: typingNames.length > 0 ? T.green : T.whiteDim, fontWeight: typingNames.length > 0 ? 600 : 400, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {typingNames.length > 0
                        ? `${typingNames.join(", ")} ${typingNames.length === 1 ? "está escribiendo..." : "están escribiendo..."}`
                        : activeRoomInfo.subtitle}
                    </div>
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    onClick={() => { setMsgSearchOpen(v => !v); setMsgSearch(""); }}
                    title="Buscar en esta conversación"
                    style={{ width: 32, height: 32, borderRadius: 7, border: `1px solid ${msgSearchOpen ? T.teal : T.border}`, background: msgSearchOpen ? T.bg2 : T.bg0, color: T.white, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}
                  >
                    <Ico k="search" size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditGroupData(activeRoom.tipo === "group" ? {
                        nombre: activeRoom.nombre || "",
                        descripcion: activeRoom.descripcion || "",
                        icono: activeRoom.icono || "💬",
                        color: activeRoom.color || "#111111",
                        miembros: activeRoom.es_general ? ["*"] : (activeRoom.miembros || []).map(String)
                      } : null);
                      setShowRoomInfo(true);
                    }}
                    title="Información y miembros"
                    style={{ height: 32, padding: "0 10px", borderRadius: 7, border: `1px solid ${T.border}`, background: T.bg0, color: T.white, fontSize: 11.5, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer", fontFamily: "inherit" }}
                  >
                    <Ico k="users" size={13} />
                    {!isMobile && <span>{activeRoom.tipo === "group" ? "Miembros" : "Info"}</span>}
                  </button>
                </div>
              </div>

              {/* MENSAJE FIJADO (PINNED) */}
              {activeRoom.peer_meta?.__pinned && (
                <div
                  onClick={() => {
                    const el = document.getElementById(`team-msg-${activeRoom.peer_meta.__pinned.id}`);
                    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
                  }}
                  style={{
                    padding: "8px 14px",
                    background: T.bg1,
                    borderBottom: `1px solid ${T.border}`,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    cursor: "pointer"
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                    <span style={{ fontSize: 13, flexShrink: 0 }}>📌</span>
                    <div style={{ minWidth: 0 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: T.white }}>Fijado · {activeRoom.peer_meta.__pinned.sender_name}: </span>
                      <span style={{ fontSize: 11.5, color: T.whiteDim, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {activeRoom.peer_meta.__pinned.texto}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    title="Desfijar mensaje"
                    onClick={e => {
                      e.stopPropagation();
                      handleTogglePin({ id: activeRoom.peer_meta.__pinned.id });
                    }}
                    style={{ background: "none", border: "none", color: T.whiteDim, cursor: "pointer", padding: 3, flexShrink: 0 }}
                  >
                    <Ico k="x" size={13} />
                  </button>
                </div>
              )}

              {/* BARRA DE BÚSQUEDA DENTRO DEL CHAT */}
              {msgSearchOpen && (
                <div style={{ padding: "8px 14px", background: T.bg1, borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", gap: 8 }}>
                  <Ico k="search" size={13} style={{ color: T.whiteDim }} />
                  <input
                    autoFocus
                    value={msgSearch}
                    onChange={e => setMsgSearch(e.target.value)}
                    placeholder="Buscar mensajes en este chat..."
                    style={{ flex: 1, border: "none", background: "transparent", color: T.white, fontSize: 12.5, outline: "none", fontFamily: "inherit" }}
                  />
                  {msgSearch && (
                    <span style={{ fontSize: 11, color: T.whiteDim }}>{roomMessages.length} resultados</span>
                  )}
                  <button type="button" onClick={() => { setMsgSearchOpen(false); setMsgSearch(""); }} style={{ background: "none", border: "none", color: T.whiteDim, cursor: "pointer" }}>
                    <Ico k="x" size={14} />
                  </button>
                </div>
              )}

              {/* FEED DE MENSAJES */}
              <div
                onClick={() => { setActiveMsgActions(null); setShowEmojiPicker(false); setShowDealPicker(false); }}
                style={{ flex: 1, overflowY: "auto", padding: isMobile ? "14px 12px" : "18px 22px", display: "flex", flexDirection: "column", gap: 4 }}
              >
                {roomMessages.length === 0 ? (
                  <div style={{ margin: "auto", textAlign: "center", maxWidth: 380, padding: 20, display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
                    <AvatarCircle
                      name={activeRoomInfo.title}
                      pic={activeRoomInfo.pic}
                      icon={activeRoomInfo.icon}
                      color={activeRoomInfo.color}
                      size={56}
                    />
                    <div style={{ fontSize: 16, fontWeight: 700, color: T.white }}>
                      {activeRoom.es_general ? "Bienvenido al canal # General" : activeRoomInfo.title}
                    </div>
                    <div style={{ fontSize: 12.5, color: T.whiteDim, lineHeight: 1.5 }}>
                      {activeRoom.tipo === "group"
                        ? "Todos los mensajes, archivos y leads que compartas aquí llegarán en vivo a los miembros del grupo."
                        : `Conversación privada 1 a 1 con ${activeRoomInfo.title}. Solo ustedes dos pueden ver estos mensajes.`}
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 6, marginTop: 4 }}>
                      {[
                        "👋 ¡Hola! ¿Cómo vas hoy?",
                        "📊 ¿Revisamos los leads pendientes?",
                        "🚀 Listo para coordinar"
                      ].map(quick => (
                        <button
                          key={quick}
                          type="button"
                          onClick={() => handleSendMessage({ customText: quick })}
                          style={{
                            padding: "6px 12px",
                            borderRadius: 99,
                            border: `1px solid ${T.borderHi}`,
                            background: T.bg1,
                            color: T.white,
                            fontSize: 12,
                            fontWeight: 500,
                            cursor: "pointer",
                            fontFamily: "inherit"
                          }}
                        >
                          {quick}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  roomMessages.map((msg, idx) => {
                    const prev = roomMessages[idx - 1];
                    const isMine = String(msg.sender_id) === myId;
                    const dayStr = formatChatDayDivider(msg.creado);
                    const prevDayStr = prev ? formatChatDayDivider(prev.creado) : null;
                    const showDay = dayStr !== prevDayStr;

                    const sameSenderAsPrev = !showDay && prev && String(prev.sender_id) === String(msg.sender_id)
                      && (new Date(msg.creado).getTime() - new Date(prev.creado).getTime()) < 180000;

                    const reactions = msg.reacciones && typeof msg.reacciones === "object"
                      ? Object.entries(msg.reacciones).filter(([k, list]) => k !== "__mentions" && Array.isArray(list) && list.length > 0)
                      : [];
                    const showActions = activeMsgActions === msg.id;
                    const isPinned = activeRoom.peer_meta?.__pinned?.id === msg.id;
                    const msgTs = new Date(msg.creado || 0).getTime();
                    const readByOthers = isMine
                      ? Object.entries(activeRoom.peer_meta?.__read_by || {})
                          .filter(([uidKey, info]) => String(uidKey) !== myId && Number(info?.ts || 0) >= msgTs)
                          .map(([, info]) => info?.name || "Compañero")
                      : [];

                    return (
                      <div key={msg.id} id={`team-msg-${msg.id}`}>
                        {showDay && (
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", margin: "14px 0 10px" }}>
                            <span style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, background: T.bg1, border: `1px solid ${T.border}`, padding: "3px 12px", borderRadius: 99, textTransform: "capitalize" }}>
                              {dayStr}
                            </span>
                          </div>
                        )}

                        <div
                          onMouseEnter={() => { if (!isMobile) setActiveMsgActions(msg.id); }}
                          onMouseLeave={() => { if (!isMobile && activeMsgActions === msg.id) setActiveMsgActions(null); }}
                          onClick={e => {
                            if (isMobile) {
                              e.stopPropagation();
                              setActiveMsgActions(prevId => prevId === msg.id ? null : msg.id);
                            }
                          }}
                          style={{
                            display: "flex",
                            flexDirection: isMine ? "row-reverse" : "row",
                            alignItems: "flex-end",
                            gap: 8,
                            marginTop: sameSenderAsPrev ? 2 : 10,
                            position: "relative"
                          }}
                        >
                          {/* Avatar de compañero */}
                          {!isMine && (
                            <div style={{ width: 28, flexShrink: 0 }}>
                              {!sameSenderAsPrev && (
                                <AvatarCircle name={msg.sender_name} pic={msg.sender_pic} size={28} />
                              )}
                            </div>
                          )}

                          <div style={{ maxWidth: isMobile ? "82%" : "68%", display: "flex", flexDirection: "column", alignItems: isMine ? "flex-end" : "flex-start", position: "relative" }}>
                            {/* BARRA FLOTANTE DE ACCIONES SIN MOVER EL LAYOUT Y SIN HUECO DE HOVER */}
                            {showActions && (
                              <div
                                onClick={e => e.stopPropagation()}
                                style={{
                                  position: "absolute",
                                  bottom: "100%",
                                  ...(isMine ? { right: 0 } : { left: 0 }),
                                  paddingBottom: 6,
                                  zIndex: 25
                                }}
                              >
                                <div
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 2,
                                    padding: "3px 6px",
                                    borderRadius: 99,
                                    background: T.bg1,
                                    border: `1px solid ${T.borderHi}`,
                                    boxShadow: "var(--shadow-md)",
                                    whiteSpace: "nowrap"
                                  }}
                                >
                                  {QUICK_REACTIONS.map(em => (
                                    <button
                                      key={em}
                                      type="button"
                                      onClick={() => handleToggleReaction(msg, em)}
                                      style={{ background: "none", border: "none", cursor: "pointer", fontSize: 15, padding: "2px 4px", borderRadius: 6, transition: "transform .1s" }}
                                      onMouseEnter={e => e.currentTarget.style.transform = "scale(1.22)"}
                                      onMouseLeave={e => e.currentTarget.style.transform = "scale(1)"}
                                      title={`Reaccionar ${em}`}
                                    >
                                      {em}
                                    </button>
                                  ))}
                                  <span style={{ width: 1, height: 14, background: T.border, margin: "0 3px" }} />
                                  <button
                                    type="button"
                                    onClick={() => { setReplyTo(msg); setActiveMsgActions(null); textareaRef.current?.focus(); }}
                                    title="Responder"
                                    style={{ background: "none", border: "none", cursor: "pointer", color: T.whiteDim, padding: "3px 5px", display: "flex" }}
                                  >
                                    <Ico k="reply" size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleTogglePin(msg)}
                                    title={isPinned ? "Desfijar mensaje" : "Fijar mensaje arriba"}
                                    style={{ background: "none", border: "none", cursor: "pointer", fontSize: 12.5, padding: "2px 4px", opacity: isPinned ? 1 : 0.7 }}
                                  >
                                    📌
                                  </button>
                                  {(isMine || isAdmin) && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteMessage(msg)}
                                      title="Eliminar mensaje"
                                      style={{ background: "none", border: "none", cursor: "pointer", color: T.red, padding: "3px 5px", display: "flex" }}
                                    >
                                      <Ico k="trash" size={13} />
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                            {!isMine && !sameSenderAsPrev && activeRoom.tipo === "group" && (
                              <div style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, marginBottom: 3, paddingLeft: 4, display: "flex", alignItems: "center", gap: 6 }}>
                                <span style={{ color: T.white }}>{msg.sender_name}</span>
                                {msg.sender_role && (
                                  <span style={{ fontSize: 9.5, fontWeight: 600, color: T.whiteFade, textTransform: "uppercase" }}>
                                    {msg.sender_role === "admin" ? "Admin" : msg.sender_role === "manager" ? "Manager" : "Ventas"}
                                  </span>
                                )}
                              </div>
                            )}

                            {/* BURBUJA DEL MENSAJE */}
                            <div style={{
                              background: isMine ? T.teal : T.bg1,
                              color: isMine ? T.btnText : T.white,
                              border: isMine ? `1px solid ${T.teal}` : `1px solid ${T.border}`,
                              borderRadius: isMine ? "14px 14px 4px 14px" : "14px 14px 14px 4px",
                              padding: "9px 12px",
                              boxShadow: "var(--shadow-sm)",
                              wordBreak: "break-word",
                              minWidth: 64
                            }}>
                              {/* CITA / RESPUESTA */}
                              {msg.reply_to && (
                                <div style={{
                                  padding: "5px 8px",
                                  marginBottom: 6,
                                  borderRadius: 6,
                                  borderLeft: `2.5px solid ${isMine ? "rgba(255,255,255,0.65)" : T.teal}`,
                                  background: isMine ? "rgba(255,255,255,0.12)" : T.bg0,
                                  fontSize: 11,
                                  lineHeight: 1.35
                                }}>
                                  <div style={{ fontWeight: 700, opacity: 0.9 }}>{msg.reply_to.sender_name}</div>
                                  <div style={{ opacity: 0.8, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 240 }}>
                                    {msg.reply_to.texto}
                                  </div>
                                </div>
                              )}

                              {/* TARJETA INTERACTIVA DE LEAD COMPARTIDO */}
                              {msg.deal_ref && (
                                <div
                                  onClick={e => {
                                    e.stopPropagation();
                                    if (setFocusDealId && setModulo) {
                                      setFocusDealId(msg.deal_ref.id);
                                      setModulo("pipeline");
                                    }
                                  }}
                                  style={{
                                    padding: "9px 11px",
                                    marginBottom: msg.texto ? 7 : 2,
                                    borderRadius: 8,
                                    background: isMine ? "rgba(255,255,255,0.14)" : T.bg0,
                                    border: `1px solid ${isMine ? "rgba(255,255,255,0.22)" : T.borderHi}`,
                                    cursor: "pointer",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    gap: 12
                                  }}
                                >
                                  <div style={{ minWidth: 0 }}>
                                    <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".05em", opacity: 0.75 }}>
                                      💼 Lead compartido
                                    </div>
                                    <div style={{ fontSize: 12.5, fontWeight: 700, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                      {msg.deal_ref.titulo}
                                    </div>
                                    <div style={{ fontSize: 11.5, fontWeight: 600, opacity: 0.85, marginTop: 1 }}>
                                      {money(msg.deal_ref.valor || 0)}
                                    </div>
                                  </div>
                                  <span style={{ fontSize: 11, fontWeight: 700, whiteSpace: "nowrap", padding: "4px 8px", borderRadius: 6, background: isMine ? "rgba(255,255,255,0.2)" : T.bg1, border: isMine ? "none" : `1px solid ${T.border}` }}>
                                    Abrir →
                                  </span>
                                </div>
                              )}

                              {/* IMAGEN / AUDIO (NOTA DE VOZ) / ARCHIVO ADJUNTO */}
                              {msg.adjunto && (
                                msg.adjunto.tipo === "audio" ? (
                                  <div
                                    onClick={e => e.stopPropagation()}
                                    style={{
                                      display: "flex",
                                      flexDirection: "column",
                                      gap: 5,
                                      marginBottom: msg.texto ? 6 : 2,
                                      minWidth: isMobile ? 210 : 240
                                    }}
                                  >
                                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 11, fontWeight: 700, opacity: 0.9 }}>
                                      <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                                        <Ico k="mic" size={12} /> Nota de voz
                                      </span>
                                      {msg.adjunto.duracion && <span>{msg.adjunto.duracion}</span>}
                                    </div>
                                    <audio controls preload="metadata" src={msg.adjunto.url} style={{ width: "100%", height: 32, borderRadius: 6 }} />
                                  </div>
                                ) : msg.adjunto.tipo === "img" ? (
                                  <div style={{ marginBottom: msg.texto ? 6 : 2 }}>
                                    <img
                                      src={msg.adjunto.url}
                                      alt={msg.adjunto.nombre}
                                      onClick={e => { e.stopPropagation(); setPreviewImage(msg.adjunto); }}
                                      style={{ maxWidth: "100%", maxHeight: 240, borderRadius: 8, cursor: "zoom-in", display: "block", objectFit: "cover" }}
                                    />
                                  </div>
                                ) : (
                                  <a
                                    href={msg.adjunto.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    download={msg.adjunto.nombre}
                                    onClick={e => e.stopPropagation()}
                                    style={{
                                      display: "flex",
                                      alignItems: "center",
                                      gap: 8,
                                      padding: "7px 10px",
                                      marginBottom: msg.texto ? 6 : 2,
                                      borderRadius: 7,
                                      background: isMine ? "rgba(255,255,255,0.14)" : T.bg0,
                                      color: "inherit",
                                      textDecoration: "none",
                                      fontSize: 12,
                                      fontWeight: 600
                                    }}
                                  >
                                    <Ico k="paperclip" size={13} />
                                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 200 }}>{msg.adjunto.nombre}</span>
                                    <span style={{ fontSize: 10.5, opacity: 0.75, flexShrink: 0 }}>{msg.adjunto.size}</span>
                                  </a>
                                )
                              )}

                              {/* TEXTO (con resaltado de @menciones) + HORA + VISTO (✓ / ✓✓) */}
                              <div style={{ display: "flex", alignItems: "flex-end", gap: 8, flexWrap: "wrap" }}>
                                {msg.texto && (
                                  <div style={{ fontSize: 13.5, lineHeight: 1.45, whiteSpace: "pre-wrap" }}>
                                    {msg.texto.split(/(@[A-Za-zÁÉÍÓÚáéíóúÑñ0-9_]+(?:\s+[A-Za-zÁÉÍÓÚáéíóúÑñ0-9_]+)?)/g).map((part, pIdx) => {
                                      if (part.startsWith("@")) {
                                        const isValidMention = /^@todos\b/i.test(part) || teammates.some(u => part.toLowerCase().startsWith(`@${String(u.name || "").split(" ")[0].toLowerCase()}`)) || (usuario?.name && part.toLowerCase().startsWith(`@${String(usuario.name).split(" ")[0].toLowerCase()}`));
                                        if (isValidMention) {
                                          return (
                                            <span key={pIdx} style={{ fontWeight: 700, padding: "0 4px", borderRadius: 4, background: isMine ? "rgba(255,255,255,0.22)" : T.bg2 }}>
                                              {part}
                                            </span>
                                          );
                                        }
                                      }
                                      return renderClickableText(part, { isMe: isMine, formatWhatsApp: false });
                                    })}
                                  </div>
                                )}
                                <span
                                  title={isMine ? (readByOthers.length > 0 ? `Visto por ${readByOthers.join(", ")}` : "Enviado") : undefined}
                                  style={{ fontSize: 10, opacity: 0.75, marginLeft: "auto", flexShrink: 0, display: "inline-flex", alignItems: "center", gap: 3 }}
                                >
                                  <span>{formatChatTime(msg.creado)}</span>
                                  {isMine && (
                                    <Ico
                                      k={readByOthers.length > 0 ? "checks" : "check_plain"}
                                      size={12}
                                      style={{ color: readByOthers.length > 0 ? "#38BDF8" : "currentColor", opacity: readByOthers.length > 0 ? 1 : 0.65 }}
                                    />
                                  )}
                                </span>
                              </div>
                            </div>

                            {/* REACCIONES EXISTENTES */}
                            {reactions.length > 0 && (
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4 }}>
                                {reactions.map(([emoji, list]) => {
                                  const mineReacted = list.includes(myId);
                                  return (
                                    <button
                                      key={emoji}
                                      type="button"
                                      onClick={e => { e.stopPropagation(); handleToggleReaction(msg, emoji); }}
                                      style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: 4,
                                        padding: "2px 7px",
                                        borderRadius: 99,
                                        fontSize: 11.5,
                                        cursor: "pointer",
                                        border: `1px solid ${mineReacted ? T.teal : T.border}`,
                                        background: mineReacted ? T.bg2 : T.bg1,
                                        color: T.white,
                                        fontFamily: "inherit",
                                        fontWeight: 600
                                      }}
                                    >
                                      <span>{emoji}</span>
                                      <span style={{ fontSize: 10.5, color: T.whiteDim }}>{list.length}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} style={{ height: 4 }} />
              </div>

              {/* BARRA DE RESPUESTA ACTIVA */}
              {replyTo && (
                <div style={{ padding: "8px 14px", background: T.bg1, borderTop: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                  <div style={{ borderLeft: `3px solid ${T.teal}`, paddingLeft: 10, minWidth: 0 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: T.white }}>Respondiendo a {replyTo.sender_name}</div>
                    <div style={{ fontSize: 11.5, color: T.whiteDim, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {replyTo.texto || (replyTo.deal_ref ? `💼 ${replyTo.deal_ref.titulo}` : "📎 Archivo adjunto")}
                    </div>
                  </div>
                  <button type="button" onClick={() => setReplyTo(null)} style={{ background: "none", border: "none", color: T.whiteDim, cursor: "pointer", padding: 4 }}>
                    <Ico k="x" size={14} />
                  </button>
                </div>
              )}

              {/* POPOVER: COMPARTIR LEAD DEL PIPELINE */}
              {showDealPicker && (
                <div style={{
                  position: "absolute",
                  bottom: 66,
                  left: isMobile ? 10 : 18,
                  width: isMobile ? "calc(100% - 20px)" : 320,
                  maxHeight: 300,
                  background: T.bg1,
                  border: `1px solid ${T.borderHi}`,
                  borderRadius: 10,
                  boxShadow: "var(--shadow-lg)",
                  display: "flex",
                  flexDirection: "column",
                  overflow: "hidden",
                  zIndex: 30
                }}>
                  <div style={{ padding: "10px 12px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: T.white }}>Compartir Lead / Deal</span>
                    <button type="button" onClick={() => setShowDealPicker(false)} style={{ background: "none", border: "none", color: T.whiteDim, cursor: "pointer" }}><Ico k="x" size={13} /></button>
                  </div>
                  <div style={{ padding: "8px 10px", borderBottom: `1px solid ${T.border}` }}>
                    <input
                      autoFocus
                      value={dealSearch}
                      onChange={e => setDealSearch(e.target.value)}
                      placeholder="Buscar negocio..."
                      style={{ width: "100%", height: 30, background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6, padding: "0 8px", color: T.white, fontSize: 12, outline: "none", fontFamily: "inherit" }}
                    />
                  </div>
                  <div style={{ overflowY: "auto", padding: 6, display: "flex", flexDirection: "column", gap: 3 }}>
                    {dealsForPicker.length === 0 ? (
                      <div style={{ padding: 16, textAlign: "center", fontSize: 12, color: T.whiteDim }}>Sin negocios disponibles</div>
                    ) : dealsForPicker.map(d => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => handleSendMessage({ dealRef: { id: d.id, titulo: d.titulo, valor: d.valor || 0 } })}
                        style={{
                          width: "100%",
                          padding: "8px 10px",
                          borderRadius: 6,
                          border: "none",
                          background: "transparent",
                          color: T.white,
                          cursor: "pointer",
                          textAlign: "left",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 8,
                          fontFamily: "inherit"
                        }}
                        onMouseEnter={e => e.currentTarget.style.background = T.bg2}
                        onMouseLeave={e => e.currentTarget.style.background = "transparent"}
                      >
                        <span style={{ fontSize: 12.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{d.titulo}</span>
                        <span style={{ fontSize: 11.5, fontWeight: 700, color: T.green, flexShrink: 0 }}>{money(d.valor || 0)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* POPOVER: EMOJIS RÁPIDOS */}
              {showEmojiPicker && (
                <div style={{
                  position: "absolute",
                  bottom: 66,
                  left: isMobile ? 10 : 18,
                  width: isMobile ? "calc(100% - 20px)" : 276,
                  background: T.bg1,
                  border: `1px solid ${T.borderHi}`,
                  borderRadius: 10,
                  boxShadow: "var(--shadow-lg)",
                  padding: 10,
                  display: "grid",
                  gridTemplateColumns: "repeat(5, 1fr)",
                  gap: 4,
                  zIndex: 30
                }}>
                  {QUICK_EMOJIS.map(em => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => { setDraft(d => d + em); setShowEmojiPicker(false); textareaRef.current?.focus(); }}
                      style={{ height: 36, fontSize: 19, background: "transparent", border: "none", borderRadius: 6, cursor: "pointer" }}
                      onMouseEnter={e => e.currentTarget.style.background = T.bg2}
                      onMouseLeave={e => e.currentTarget.style.background = "transparent"}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              )}

              {/* POPOVER: AUTOCOMPLETADO DE MENCIONES (@) */}
              {mentionCandidates.length > 0 && (
                <div style={{
                  position: "absolute",
                  bottom: 66,
                  left: isMobile ? 10 : 18,
                  width: isMobile ? "calc(100% - 20px)" : 280,
                  background: T.bg1,
                  border: `1px solid ${T.borderHi}`,
                  borderRadius: 10,
                  boxShadow: "var(--shadow-lg)",
                  padding: 5,
                  display: "flex",
                  flexDirection: "column",
                  gap: 2,
                  zIndex: 35
                }}>
                  <div style={{ fontSize: 10, fontWeight: 700, color: T.whiteFade, textTransform: "uppercase", padding: "4px 8px" }}>
                    Mencionar compañero
                  </div>
                  {mentionCandidates.map(cand => (
                    <button
                      key={cand.id}
                      type="button"
                      onClick={() => insertMention(cand)}
                      style={{
                        width: "100%",
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        padding: "7px 8px",
                        borderRadius: 7,
                        border: "none",
                        background: "transparent",
                        color: T.white,
                        cursor: "pointer",
                        textAlign: "left",
                        fontFamily: "inherit"
                      }}
                      onMouseEnter={e => e.currentTarget.style.background = T.bg2}
                      onMouseLeave={e => e.currentTarget.style.background = "transparent"}
                    >
                      {cand.isAll ? (
                        <AvatarCircle icon="📣" color="#111111" size={26} />
                      ) : (
                        <AvatarCircle name={cand.name} pic={cand.pic} size={26} />
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: T.white }}>@{cand.name}</div>
                        <div style={{ fontSize: 10.5, color: T.whiteDim }}>{cand.role}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {/* COMPOSITOR DE MENSAJES (CON GRABADORA DE AUDIO Y @MENCIONES) */}
              <div style={{
                padding: isMobile ? "8px 10px" : "11px 16px",
                background: T.bg1,
                borderTop: `1px solid ${T.border}`,
                display: "flex",
                alignItems: "flex-end",
                gap: 7,
                flexShrink: 0
              }}>
                {isRecording ? (
                  <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "4px 10px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.red}` }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ width: 9, height: 9, borderRadius: "50%", background: T.red, animation: "pulse 1s infinite" }} />
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: T.white }}>Grabando audio</span>
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: T.red, fontVariantNumeric: "tabular-nums" }}>{formatSecs(recordSecs)}</span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <Btn variant="secundario" size="sm" onClick={() => stopVoiceRecording(true)} style={{ height: 30 }}>
                        Cancelar
                      </Btn>
                      <Btn size="sm" onClick={() => stopVoiceRecording(false)} style={{ height: 30 }}>
                        <Ico k="send" size={12} /> Enviar audio
                      </Btn>
                    </div>
                  </div>
                ) : (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      hidden
                      accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt"
                      onChange={e => {
                        const f = e.target.files?.[0];
                        if (f) handleUploadAttachment(f);
                        e.target.value = "";
                      }}
                    />
                    <button
                      type="button"
                      disabled={uploadingFile}
                      onClick={() => fileInputRef.current?.click()}
                      title="Adjuntar imagen o documento"
                      style={{ width: 34, height: 36, borderRadius: 8, border: `1px solid ${T.border}`, background: T.bg0, color: T.whiteDim, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}
                    >
                      <Ico k="paperclip" size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => { setShowDealPicker(v => !v); setShowEmojiPicker(false); }}
                      title="Compartir un Lead / Deal del Pipeline"
                      style={{ width: 34, height: 36, borderRadius: 8, border: `1px solid ${showDealPicker ? T.teal : T.border}`, background: showDealPicker ? T.bg2 : T.bg0, color: T.whiteDim, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}
                    >
                      <Ico k="dollar" size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => { setShowEmojiPicker(v => !v); setShowDealPicker(false); }}
                      title="Insertar emoji"
                      style={{ width: 34, height: 36, borderRadius: 8, border: `1px solid ${showEmojiPicker ? T.teal : T.border}`, background: showEmojiPicker ? T.bg2 : T.bg0, color: T.white, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0, fontSize: 15 }}
                    >
                      😊
                    </button>

                    <textarea
                      ref={textareaRef}
                      rows={1}
                      value={draft}
                      onChange={e => {
                        const val = e.target.value;
                        setDraft(val);
                        const mMatch = val.match(/(?:^|\s)@([^\s@]*)$/);
                        setMentionQuery(mMatch ? mMatch[1] : null);
                        emitTyping();
                      }}
                      onPaste={e => {
                        const items = e.clipboardData?.items || [];
                        for (const it of items) {
                          if (it.type.startsWith("image/")) {
                            const file = it.getAsFile();
                            if (file) {
                              e.preventDefault();
                              handleUploadAttachment(file);
                              break;
                            }
                          }
                        }
                      }}
                      onKeyDown={e => {
                        if (mentionCandidates.length > 0 && (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey))) {
                          e.preventDefault();
                          insertMention(mentionCandidates[0]);
                          return;
                        }
                        if (e.key === "Escape" && mentionQuery !== null) {
                          setMentionQuery(null);
                          return;
                        }
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          handleSendMessage();
                        }
                      }}
                      placeholder={uploadingFile ? "Subiendo..." : `Escribe en ${activeRoom.es_general ? "#General" : activeRoomInfo.title} (usa @ para mencionar)...`}
                      style={{
                        flex: 1,
                        minHeight: 36,
                        maxHeight: 110,
                        padding: "8px 12px",
                        borderRadius: 8,
                        border: `1px solid ${T.borderHi}`,
                        background: T.bg0,
                        color: T.white,
                        fontSize: isMobile ? 16 : 13.5,
                        fontFamily: "inherit",
                        resize: "none",
                        outline: "none",
                        lineHeight: 1.4
                      }}
                    />

                    {!draft.trim() ? (
                      <button
                        type="button"
                        disabled={uploadingFile}
                        onClick={startVoiceRecording}
                        title="Grabar nota de voz"
                        aria-label="Grabar nota de voz"
                        style={{ width: 38, height: 36, borderRadius: 8, border: `1px solid ${T.borderHi}`, background: T.bg0, color: T.white, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}
                      >
                        <Ico k="mic" size={16} />
                      </button>
                    ) : (
                      <Btn
                        onClick={() => handleSendMessage()}
                        disabled={uploadingFile}
                        style={{ height: 36, padding: "0 14px", borderRadius: 8, flexShrink: 0 }}
                      >
                        <Ico k="send" size={14} />
                        {!isMobile && <span>Enviar</span>}
                      </Btn>
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* ─── MODAL: CREAR NUEVO GRUPO ─── */}
      <Modal
        open={showCreateGroup}
        onClose={() => { setShowCreateGroup(false); setGroupMemberSearch(""); }}
        title="Crear Nuevo Grupo de Chat"
        width={500}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, padding: 12, background: T.bg0, borderRadius: 10, border: `1px solid ${T.border}` }}>
            <AvatarCircle icon={newGroup.icono} color={newGroup.color} size={48} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: T.white }}>{newGroup.nombre.trim() || "Nombre del grupo"}</div>
              <div style={{ fontSize: 11.5, color: T.whiteDim }}>{newGroup.miembros.length + 1} participantes (incluyéndote)</div>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", marginBottom: 5 }}>Nombre del grupo *</div>
              <Inp value={newGroup.nombre} onChange={e => setNewGroup(p => ({ ...p, nombre: e.target.value }))} placeholder="Ej: Ventas Ecuador, Cierres VIP, Soporte..." />
            </div>
            <div>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", marginBottom: 5 }}>Descripción (opcional)</div>
              <Inp value={newGroup.descripcion} onChange={e => setNewGroup(p => ({ ...p, descripcion: e.target.value }))} placeholder="Ej: Coordinación diaria de clientes y entregas" />
            </div>

            <div>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", marginBottom: 6 }}>Ícono y Color</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
                {GROUP_ICONS.map(ic => (
                  <button
                    key={ic}
                    type="button"
                    onClick={() => setNewGroup(p => ({ ...p, icono: ic }))}
                    style={{
                      width: 34, height: 34, borderRadius: 8, fontSize: 16, cursor: "pointer",
                      border: `1.5px solid ${newGroup.icono === ic ? T.teal : T.border}`,
                      background: newGroup.icono === ic ? T.bg2 : T.bg0
                    }}
                  >
                    {ic}
                  </button>
                ))}
              </div>
              <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
                {GROUP_COLORS.map(c => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setNewGroup(p => ({ ...p, color: c }))}
                    style={{
                      width: 24, height: 24, borderRadius: "50%", background: c, cursor: "pointer",
                      border: newGroup.color === c ? `2px solid ${T.white}` : "2px solid transparent",
                      boxShadow: newGroup.color === c ? "0 0 0 2px #111111" : "none"
                    }}
                  />
                ))}
              </div>
            </div>

            {/* SELECCIÓN DE MIEMBROS */}
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                <span style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase" }}>
                  Agregar compañeros ({newGroup.miembros.length}/{teammates.length})
                </span>
                {teammates.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const allSelected = newGroup.miembros.length === teammates.length;
                      setNewGroup(p => ({ ...p, miembros: allSelected ? [] : teammates.map(u => String(u.id)) }));
                    }}
                    style={{ background: "none", border: "none", color: T.teal, fontSize: 11, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}
                  >
                    {newGroup.miembros.length === teammates.length ? "Quitar todos" : "Seleccionar todos"}
                  </button>
                )}
              </div>
              {teammates.length > 4 && (
                <Inp
                  value={groupMemberSearch}
                  onChange={e => setGroupMemberSearch(e.target.value)}
                  placeholder="Filtrar compañero..."
                  style={{ marginBottom: 6 }}
                />
              )}
              <div style={{ maxHeight: 190, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4, border: `1px solid ${T.border}`, borderRadius: 8, padding: 6, background: T.bg0 }}>
                {teammates.length === 0 ? (
                  <div style={{ padding: 14, fontSize: 12, color: T.whiteDim, textAlign: "center" }}>
                    Aún no hay otros usuarios en tu organización. Puedes crear el grupo ahora y agregar compañeros después.
                  </div>
                ) : teammates
                  .filter(u => !groupMemberSearch.trim() || String(u.name || "").toLowerCase().includes(groupMemberSearch.toLowerCase()))
                  .map(u => {
                    const checked = newGroup.miembros.includes(String(u.id));
                    return (
                      <div
                        key={u.id}
                        onClick={() => {
                          setNewGroup(p => {
                            const id = String(u.id);
                            const next = p.miembros.includes(id) ? p.miembros.filter(x => x !== id) : [...p.miembros, id];
                            return { ...p, miembros: next };
                          });
                        }}
                        style={{
                          display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10,
                          padding: "7px 9px", borderRadius: 7, cursor: "pointer",
                          background: checked ? T.bg1 : "transparent",
                          border: `1px solid ${checked ? T.teal : "transparent"}`
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                          <AvatarCircle name={u.name} pic={u.profilePic} size={28} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 12.5, fontWeight: 600, color: T.white, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.name}</div>
                            <div style={{ fontSize: 10.5, color: T.whiteDim }}>{u.role === "admin" ? "Administrador" : u.role === "manager" ? "Manager" : "Ventas"}</div>
                          </div>
                        </div>
                        <input type="checkbox" readOnly checked={checked} style={{ accentColor: T.teal, width: 16, height: 16 }} />
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" onClick={() => setShowCreateGroup(false)}>Cancelar</Btn>
            <Btn onClick={handleCreateGroup} disabled={!newGroup.nombre.trim()}>Crear Grupo</Btn>
          </div>
        </div>
      </Modal>

      {/* ─── MODAL: INFO Y MIEMBROS DEL CHAT / GRUPO ─── */}
      <Modal
        open={showRoomInfo && Boolean(activeRoom)}
        onClose={() => { setShowRoomInfo(false); setEditGroupData(null); }}
        title={activeRoom?.tipo === "group" ? `Grupo: ${activeRoomInfo.title}` : "Información del chat"}
        width={480}
      >
        {activeRoom && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, padding: 12, background: T.bg0, borderRadius: 10, border: `1px solid ${T.border}` }}>
              <AvatarCircle
                name={activeRoomInfo.title}
                pic={activeRoomInfo.pic}
                icon={editGroupData?.icono || activeRoomInfo.icon}
                color={editGroupData?.color || activeRoomInfo.color}
                size={48}
              />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 700, color: T.white }}>{activeRoomInfo.title}</div>
                <div style={{ fontSize: 12, color: T.whiteDim }}>{activeRoomInfo.subtitle}</div>
              </div>
            </div>

            {activeRoom.tipo === "group" && editGroupData && (
              <>
                {canManageActiveGroup && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <div>
                      <div style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", marginBottom: 4 }}>Nombre del grupo</div>
                      <Inp value={editGroupData.nombre} onChange={e => setEditGroupData(p => ({ ...p, nombre: e.target.value }))} />
                    </div>
                    <div>
                      <div style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", marginBottom: 4 }}>Descripción</div>
                      <Inp value={editGroupData.descripcion} onChange={e => setEditGroupData(p => ({ ...p, descripcion: e.target.value }))} />
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {GROUP_ICONS.map(ic => (
                        <button
                          key={ic}
                          type="button"
                          onClick={() => setEditGroupData(p => ({ ...p, icono: ic }))}
                          style={{ width: 32, height: 32, borderRadius: 7, fontSize: 15, cursor: "pointer", border: `1.5px solid ${editGroupData.icono === ic ? T.teal : T.border}`, background: editGroupData.icono === ic ? T.bg2 : T.bg0 }}
                        >
                          {ic}
                        </button>
                      ))}
                    </div>
                    <div style={{ display: "flex", gap: 7 }}>
                      {GROUP_COLORS.map(c => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setEditGroupData(p => ({ ...p, color: c }))}
                          style={{ width: 22, height: 22, borderRadius: "50%", background: c, cursor: "pointer", border: editGroupData.color === c ? `2px solid ${T.white}` : "2px solid transparent", boxShadow: editGroupData.color === c ? "0 0 0 2px #111111" : "none" }}
                        />
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", marginBottom: 6 }}>
                    Miembros ({activeRoom.es_general ? allOrgUsers.length : (editGroupData.miembros || []).length})
                  </div>
                  <div style={{ maxHeight: 200, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4, border: `1px solid ${T.border}`, borderRadius: 8, padding: 6, background: T.bg0 }}>
                    {allOrgUsers.map(u => {
                      const uidStr = String(u.id);
                      const isMember = activeRoom.es_general || (editGroupData.miembros || []).includes(uidStr);
                      const isMe = uidStr === myId;
                      if (!canManageActiveGroup && !isMember) return null;
                      return (
                        <div key={u.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "6px 8px", borderRadius: 6, background: isMember ? T.bg1 : "transparent" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                            <AvatarCircle name={u.name} pic={u.profilePic} size={28} />
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: 12.5, fontWeight: 600, color: T.white }}>{u.name}{isMe ? " (Tú)" : ""}</div>
                              <div style={{ fontSize: 10.5, color: T.whiteDim }}>{u.role === "admin" ? "Administrador" : u.role === "manager" ? "Manager" : "Ventas"}</div>
                            </div>
                          </div>
                          {canManageActiveGroup && !isMe && (
                            <Btn
                              variant={isMember ? "secundario" : "primario"}
                              size="sm"
                              onClick={() => {
                                setEditGroupData(p => {
                                  const curr = p.miembros || [];
                                  const next = curr.includes(uidStr) ? curr.filter(x => x !== uidStr) : [...curr, uidStr];
                                  return { ...p, miembros: next };
                                });
                              }}
                              style={{ height: 26, fontSize: 11 }}
                            >
                              {isMember ? "Quitar" : "Agregar"}
                            </Btn>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
                  <div style={{ display: "flex", gap: 6 }}>
                    {!activeRoom.es_general && (
                      <Btn variant="secundario" size="sm" onClick={() => handleLeaveOrDeleteGroup("leave")}>
                        Salir del grupo
                      </Btn>
                    )}
                    {canManageActiveGroup && (
                      <Btn variant="peligro" size="sm" onClick={() => handleLeaveOrDeleteGroup("delete")}>
                        <Ico k="trash" size={12} /> Eliminar
                      </Btn>
                    )}
                  </div>
                  {canManageActiveGroup && (
                    <Btn size="sm" onClick={handleSaveGroupEdit}>Guardar cambios</Btn>
                  )}
                </div>
              </>
            )}

            {activeRoom.tipo === "direct" && (
              <div style={{ fontSize: 12.5, color: T.whiteDim, lineHeight: 1.5 }}>
                Chat privado 1 a 1 dentro de tu organización. Los mensajes, archivos y leads compartidos aquí se sincronizan en tiempo real únicamente entre tú y <strong style={{ color: T.white }}>{activeRoomInfo.title}</strong>.
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* ─── MODAL LIGHTBOX DE IMAGEN ─── */}
      {previewImage && (
        <div
          onClick={() => setPreviewImage(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.82)", zIndex: 99999, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 20, gap: 12 }}
        >
          <img src={previewImage.url} alt={previewImage.nombre} style={{ maxWidth: "92vw", maxHeight: "82vh", borderRadius: 10, boxShadow: "0 20px 60px rgba(0,0,0,0.5)" }} />
          <div style={{ display: "flex", gap: 10 }}>
            <a
              href={previewImage.url}
              download={previewImage.nombre}
              target="_blank"
              rel="noreferrer"
              onClick={e => e.stopPropagation()}
              style={{ padding: "8px 16px", borderRadius: 8, background: "#FFFFFF", color: "#111111", fontWeight: 700, fontSize: 12.5, textDecoration: "none" }}
            >
              Descargar imagen
            </a>
            <button type="button" onClick={() => setPreviewImage(null)} style={{ padding: "8px 16px", borderRadius: 8, background: "rgba(255,255,255,0.16)", color: "#FFFFFF", border: "none", fontWeight: 700, fontSize: 12.5, cursor: "pointer" }}>
              Cerrar
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

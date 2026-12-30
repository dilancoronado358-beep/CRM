/**
 * Utilidades del Chat de Equipo Interno (1 a 1 + Grupos por Organización)
 * Aislamiento multi-tenant estricto + chats directos privados + canal General.
 */

export const GROUP_COLORS = [
  "#111111",
  "#0EA5E9",
  "#10B981",
  "#8B5CF6",
  "#F59E0B",
  "#EF4444",
  "#EC4899",
  "#14B8A6"
];

export const GROUP_ICONS = ["🚀", "💼", "🎯", "⚡", "🔥", "💬", "📊", "🤝", "🏆", "📣"];

export const QUICK_REACTIONS = ["👍", "❤️", "🔥", "🎉", "😂", "👀"];

export const QUICK_EMOJIS = [
  "👍", "👏", "🔥", "🚀", "✅", "🎉", "❤️", "😊", "😂", "🙌",
  "💼", "📞", "📅", "💰", "🎯", "⚡", "👀", "🙏", "💡", "📌"
];

function orgShort(orgId) {
  return String(orgId || "default").replace(/[^a-zA-Z0-9]/g, "").slice(0, 12) || "default";
}

export function getGeneralRoomId(orgId) {
  return `tgrp_general_${orgShort(orgId)}`;
}

/**
 * ID determinista para chats 1 a 1 entre dos compañeros de la misma organización.
 * Evita duplicar hilos privados sin importar quién inició la conversación.
 */
export function getDirectRoomId(orgId, userIdA, userIdB) {
  const pair = [String(userIdA || "").trim(), String(userIdB || "").trim()].sort();
  return `tdm_${orgShort(orgId)}_${pair[0]}__${pair[1]}`;
}

export function buildGeneralRoom(orgId) {
  return {
    id: getGeneralRoomId(orgId),
    tipo: "group",
    es_general: true,
    nombre: "General",
    descripcion: "Canal general para todo el equipo de tu organización",
    color: "#111111",
    icono: "💬",
    miembros: ["*"],
    admins: [],
    creado_por: "sistema",
    creado_por_nombre: "Equipo",
    creado: "2026-01-01T00:00:00.000Z",
    org_id: orgId
  };
}

/**
 * Compañeros activos de la MISMA organización (excluyendo al usuario actual).
 */
export function getOrgTeammates(usuariosApp = [], usuario = null) {
  if (!usuario) return [];
  const myOrg = String(usuario.org_id || "").toLowerCase();
  const myId = String(usuario.id || "");
  const myEmail = String(usuario.email || "").toLowerCase();

  return (usuariosApp || [])
    .filter(u => {
      if (!u || u.activo === false) return false;
      if (myOrg && u.org_id && String(u.org_id).toLowerCase() !== myOrg) return false;
      if (myId && String(u.id) === myId) return false;
      if (myEmail && u.email && String(u.email).toLowerCase() === myEmail) return false;
      return true;
    })
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
}

/**
 * Determina si el usuario actual puede ver/acceder a una sala (estricto: chats 1 a 1 son privados).
 */
export function canAccessTeamRoom(room, usuario) {
  if (!room || !usuario) return false;
  const myOrg = String(usuario.org_id || "").toLowerCase();
  if (myOrg && room.org_id && String(room.org_id).toLowerCase() !== myOrg) return false;

  const myId = String(usuario.id || "");
  const members = Array.isArray(room.miembros) ? room.miembros.map(String) : [];
  if (room.es_general || members.includes("*")) return true;
  if (myId && members.includes(myId)) return true;
  if (myId && String(room.creado_por || "") === myId) return true;
  return false;
}

/**
 * Devuelve todas las salas accesibles para el usuario actual (incluyendo #General siempre disponible).
 */
export function getAccessibleTeamRooms(rawRooms = [], usuario = null) {
  if (!usuario) return [];
  const generalId = getGeneralRoomId(usuario.org_id);
  const byId = new Map();

  for (const r of rawRooms || []) {
    if (canAccessTeamRoom(r, usuario)) {
      byId.set(r.id, r);
    }
  }

  if (!byId.has(generalId)) {
    byId.set(generalId, buildGeneralRoom(usuario.org_id));
  } else {
    const existing = byId.get(generalId);
    byId.set(generalId, { ...buildGeneralRoom(usuario.org_id), ...existing, es_general: true, miembros: ["*"] });
  }

  return Array.from(byId.values());
}

/**
 * Resuelve el otro participante de un chat 1 a 1.
 */
export function getDirectPeer(room, usuario, usuariosApp = []) {
  if (!room || room.tipo !== "direct" || !usuario) return null;
  const myId = String(usuario.id || "");
  const members = Array.isArray(room.miembros) ? room.miembros.map(String) : [];
  const peerId = members.find(id => id !== myId) || "";
  const found = (usuariosApp || []).find(u => String(u.id) === peerId);
  if (found) return found;
  if (room.peer_meta?.[peerId]) return { id: peerId, ...room.peer_meta[peerId] };
  return { id: peerId, name: room.nombre || "Compañero", avatar: "?", role: "ventas" };
}

export function getRoomDisplayInfo(room, usuario, usuariosApp = []) {
  if (!room) return { title: "Chat", subtitle: "", avatar: "?", pic: null, icon: null, color: "#111111", peer: null };
  if (room.tipo === "direct") {
    const peer = getDirectPeer(room, usuario, usuariosApp);
    const name = peer?.name || room.nombre || "Compañero";
    const initials = peer?.avatar || name.split(" ").map(w => w[0]).join("").slice(0, 2).toUpperCase() || "?";
    const roleLabel = peer?.role === "admin" ? "Administrador" : peer?.role === "manager" ? "Manager" : "Ventas";
    return {
      title: name,
      subtitle: peer?.email ? `${roleLabel} · ${peer.email}` : roleLabel,
      avatar: initials,
      pic: peer?.profilePic || null,
      icon: null,
      color: "#111111",
      peer
    };
  }

  const allOrgUsers = (usuariosApp || []).filter(u =>
    u && u.activo !== false && (!usuario?.org_id || !u.org_id || String(u.org_id).toLowerCase() === String(usuario.org_id).toLowerCase())
  );
  const memberCount = room.es_general || (room.miembros || []).includes("*")
    ? Math.max(1, allOrgUsers.length)
    : (room.miembros || []).length;

  return {
    title: room.nombre || "Grupo",
    subtitle: room.descripcion || `${memberCount} ${memberCount === 1 ? "miembro" : "miembros"}`,
    memberCount,
    avatar: (room.nombre || "G").slice(0, 2).toUpperCase(),
    pic: null,
    icon: room.icono || "💬",
    color: room.color || "#111111",
    peer: null
  };
}

// ─── LECTURAS Y CONTADOR DE NO LEÍDOS (localStorage por usuario) ──────────────

function getReadMapKey(userId) {
  return `crm_team_chat_read_${userId || "anon"}`;
}

export function loadReadMap(userId) {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem(getReadMapKey(userId)) || "{}");
  } catch (_) {
    return {};
  }
}

export function markRoomAsRead(userId, roomId, timestamp = Date.now()) {
  if (typeof window === "undefined" || !userId || !roomId) return {};
  const map = loadReadMap(userId);
  const nextTs = typeof timestamp === "number" ? timestamp : new Date(timestamp).getTime();
  if (!map[roomId] || nextTs > map[roomId]) {
    map[roomId] = nextTs;
    try {
      localStorage.setItem(getReadMapKey(userId), JSON.stringify(map));
      window.dispatchEvent(new CustomEvent("crm-team-chat-read-updated", { detail: { roomId, ts: nextTs } }));
    } catch (_) {}
  }
  return map;
}

function getNotifiedMsgKey(userId) {
  return `crm_team_chat_notified_${userId || "anon"}`;
}

export function loadNotifiedTeamMsgIds(userId) {
  if (typeof window === "undefined") return new Set();
  try {
    const arr = JSON.parse(localStorage.getItem(getNotifiedMsgKey(userId)) || "[]");
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch (_) {
    return new Set();
  }
}

export function markTeamMsgsNotified(userId, ids = []) {
  if (typeof window === "undefined" || !userId || !Array.isArray(ids) || ids.length === 0) return;
  try {
    const existing = JSON.parse(localStorage.getItem(getNotifiedMsgKey(userId)) || "[]");
    const list = Array.isArray(existing) ? existing.map(String) : [];
    const seen = new Set(list);
    for (const id of ids) {
      const s = String(id || "");
      if (s && !seen.has(s)) {
        seen.add(s);
        list.push(s);
      }
    }
    localStorage.setItem(getNotifiedMsgKey(userId), JSON.stringify(list.slice(-300)));
  } catch (_) {}
}

export function countUnreadForRoom(roomId, messages = [], usuario = null, readMap = null) {
  if (!roomId || !usuario) return 0;
  const myId = String(usuario.id || "");
  const map = readMap || loadReadMap(myId);
  const lastRead = Number(map[roomId] || 0);
  let count = 0;
  for (const m of messages || []) {
    if (!m || m.eliminado || m.room_id !== roomId) continue;
    if (String(m.sender_id || "") === myId) continue;
    const ts = new Date(m.creado || 0).getTime();
    if (ts > lastRead) count++;
  }
  return count;
}

export function countTotalUnreadTeamMessages(rawRooms = [], rawMessages = [], usuario = null, readMap = null) {
  if (!usuario) return 0;
  const rooms = getAccessibleTeamRooms(rawRooms, usuario);
  const allowedIds = new Set(rooms.map(r => r.id));
  const myId = String(usuario.id || "");
  const map = readMap || loadReadMap(myId);

  let total = 0;
  for (const m of rawMessages || []) {
    if (!m || m.eliminado || !allowedIds.has(m.room_id)) continue;
    if (String(m.sender_id || "") === myId) continue;
    const ts = new Date(m.creado || 0).getTime();
    const lastRead = Number(map[m.room_id] || 0);
    if (ts > lastRead) total++;
  }
  return total;
}

export function formatChatTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
}

export function formatChatListTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return formatChatTime(iso);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "Ayer";
  return d.toLocaleDateString("es-ES", { day: "numeric", month: "short" });
}

export function formatChatDayDivider(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return "Hoy";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "Ayer";
  return d.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
}

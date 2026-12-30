const express = require('express');
const http = require('http');
const fs = require('fs');
const { Server } = require('socket.io');
const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const qrcode = require('qrcode');
const cors = require('cors');
const { createClient } = require('@supabase/supabase-js');
const axios = require('axios');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const nodemailer = require('nodemailer');
const imaps = require('imap-simple');
const { simpleParser } = require('mailparser');
const { execSync } = require('child_process');
const logFile = (msg) => {
  try {
    const t = new Date().toISOString();
    require('fs').appendFileSync('server_log.txt', `[${t}] ${msg}\n`);
  } catch (e) { }
  console.log(msg);
};

logFile("🚀 SERVER CRM INICIANDO...");

// Configuración Supabase (Copiada del frontend para conveniencia)
const SUPA_URL = process.env.SUPA_URL || "https://eoylgxwlhsmwqgadahvk.supabase.co";
const SUPA_KEY = process.env.SUPA_KEY || "sb_publishable_wKUbf7IFOoH4HIUayIAJdQ_Boj1jgZa";
const supabase = createClient(SUPA_URL, SUPA_KEY);

// Bloqueo global de sincronización por cuenta
const syncingAccounts = {};

// Status Global para /health y /qr (Nueva Multi-Cuenta)
let latestQRUrl = "";
let clientReady = false;

// Caché en memoria (LRU estricto por tamaño: máx. 25 MB y 35 archivos para evitar OOM en VPS de 1 GB)
const mediaCache = new Map();
let mediaCacheBytes = 0;
const MEDIA_CACHE_MAX_ITEMS = 35;
const MEDIA_CACHE_MAX_BYTES = 25 * 1024 * 1024;
const MEDIA_ITEM_MAX_BYTES = 6 * 1024 * 1024;

function cacheMedia(id, payload) {
  if (!id || !payload?.mediaData) return;
  const itemBytes = Buffer.byteLength(String(payload.mediaData), 'utf8');
  if (itemBytes > MEDIA_ITEM_MAX_BYTES) return; // No retener videos/archivos gigantes en RAM
  if (mediaCache.has(id)) {
    const prev = mediaCache.get(id);
    mediaCacheBytes = Math.max(0, mediaCacheBytes - (prev._bytes || 0));
    mediaCache.delete(id);
  }
  while (mediaCache.size >= MEDIA_CACHE_MAX_ITEMS || (mediaCacheBytes + itemBytes > MEDIA_CACHE_MAX_BYTES && mediaCache.size > 0)) {
    const oldestKey = mediaCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = mediaCache.get(oldestKey);
    mediaCacheBytes = Math.max(0, mediaCacheBytes - (oldest?._bytes || 0));
    mediaCache.delete(oldestKey);
  }
  mediaCache.set(id, { ...payload, _bytes: itemBytes });
  mediaCacheBytes += itemBytes;
}

// Limpiar procesos Chromium huérfanos y SingletonLock de una sesión antes de iniciar Puppeteer
function cleanupStaleSessionBrowser(accountId) {
  if (!accountId) return;
  const safeId = String(accountId).replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) return;
  if (process.platform === 'linux') {
    try {
      execSync(`pkill -9 -f "[s]ession-${safeId}" 2>/dev/null || true`, { stdio: 'ignore', timeout: 3000 });
    } catch (_) {}
  }
  const sessionDir = path.join(__dirname, '.wwebjs_auth', `session-${safeId}`);
  ['SingletonLock', 'SingletonCookie', 'SingletonSocket', 'DevToolsActivePort'].forEach(f => {
    try {
      const fp = path.join(sessionDir, f);
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
    } catch (_) {}
  });
}

// Deduplicación de consultas pesadas a Puppeteer para no saturar memoria ni CPU
const chatsCache = new Map(); // accountId -> { ts, list }
const chatsInFlight = new Map(); // accountId -> Promise
const chatHistoryInFlight = new Map(); // `${accountId}:${chatId}` -> Promise


// Configuración AI
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || "";

// Middleware para validar el Bearer Token contra api_settings de Supabase
const authenticateApi = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: "No autorizado. Se requiere 'Authorization: Bearer <token>'" });
  }

  const token = authHeader.split(' ')[1];
  try {
    const { data, error } = await supabase
      .from('api_settings')
      .select('api_token')
      .eq('api_token', token)
      .maybeSingle();

    if (error || !data) {
      return res.status(401).json({ error: "Token inválido o expirado." });
    }

    // Actualizar último uso
    await supabase.from('api_settings').update({ ultimo_uso: new Date().toISOString() }).eq('api_token', token);
    next();
  } catch (err) {
    res.status(500).json({ error: "Internal Server Error during auth" });
  }
};

// Despachador de Webhooks: Busca suscripciones y envía el payload
const triggerWebhooks = async (evento, payload) => {
  try {
    const { data: subs, error } = await supabase
      .from('webhook_subscriptions')
      .select('url')
      .eq('evento', evento)
      .eq('activo', true);

    if (error || !subs || subs.length === 0) return;

    console.log(`📡 Disparando ${subs.length} webhooks para evento: ${evento}`);

    subs.forEach(sub => {
      axios.post(sub.url, {
        event: evento,
        timestamp: new Date().toISOString(),
        data: payload
      }, { timeout: 5000 }).catch(e => console.error(`❌ Fallo al enviar webhook a ${sub.url}:`, e.message));
    });
  } catch (err) {
    console.error("Error en dispatcher de webhooks:", err.message);
  }
};

const app = express();
app.set('trust proxy', true);
app.use(cors());
app.use(express.json({ limit: '50mb' }));

app.get('/', (req, res) => res.send('CRM WhatsApp Multi-Account Server is Running! 🚀'));
app.post('/log-error', (req, res) => {
  try {
    const fs = require('fs');
    fs.appendFileSync('frontend_errors.log', JSON.stringify(req.body) + "\n");
    console.log("🔥 ERROR FRONTEND CAPTURADO:", JSON.stringify(req.body));
  } catch (e) { }
  res.send({ ok: true });
});
app.get('/health', (req, res) => {
  const activeInstances = Object.keys(whatsappInstances).map(id => ({ id, ready: whatsappInstances[id].ready }));
  res.json({ status: 'ok', instances: activeInstances, count: activeInstances.length });
});
app.get('/qr', (req, res) => {
  if (latestQRUrl) return res.json({ qr: latestQRUrl });
  res.status(404).json({ error: "No hay QR generado aún." });
});
app.get('/qr/:id', (req, res) => {
  const id = req.params.id;
  if (id && whatsappInstances[id]?.qr) return res.json({ qr: whatsappInstances[id].qr });
  res.status(404).json({ error: "ID de cuenta inválido o sin QR." });
});

/* ═══════════════════════════════════════════
   API V1: EXTERNAL ENDPOINTS (Phase 42)
   ═══════════════════════════════════════════ */

// Consultar Negocios (Deals) desde externo
app.get('/api/v1/deals', authenticateApi, async (req, res) => {
  try {
    const { data, error } = await supabase.from('deals').select('*, contactos(*)').order('creado', { ascending: false });
    if (error) throw error;
    res.json(data);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Crear Lead desde externo (ej: Formulario propio o Zapier)
app.post('/api/v1/leads', authenticateApi, async (req, res) => {
  const { nombre, email, telefono, titulo_deal, valor } = req.body;

  if (!nombre || !telefono) {
    return res.status(400).json({ error: "Nombre y teléfono son obligatorios." });
  }

  try {
    // 1. Crear Contacto
    const { data: contacto, error: errC } = await supabase.from('contactos').insert({
      id: "c_api_" + Date.now(),
      nombre,
      email,
      telefono,
      estado: 'lead',
      fuente: 'API Gate'
    }).select().single();
    if (errC) throw errC;

    // 2. Crear Deal
    const { data: deal, error: errD } = await supabase.from('deals').insert({
      id: "d_api_" + Date.now(),
      titulo: titulo_deal || `Nuevo Lead API - ${nombre}`,
      contacto_id: contacto.id,
      etapa_id: 'et1',
      valor: valor || 0
    }).select().single();
    if (errD) throw errD;

    // Disparar Webhook de nuevo lead
    triggerWebhooks('lead.nuevo', { contacto, deal });

    res.status(201).json({ success: true, contactoId: contacto.id, dealId: deal.id });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});


/* ═══════════════════════════════════════════
   API ADMIN: CREAR USUARIOS SIN CAMBIAR SESIÓN
   Usa service_role key del servidor para crear
   usuarios sin afectar la sesión del admin.
   ═══════════════════════════════════════════ */

// Cliente Supabase Admin (service_role / secret) — solo en servidor, nunca en frontend
const SUPA_SERVICE_KEY = process.env.SUPA_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const supabaseAdmin = createClient(
  SUPA_URL,
  SUPA_SERVICE_KEY || SUPA_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } }
);

// POST /api/admin/create-user
// Crea usuario en Auth + perfil en usuariosApp SIN tocar la sesión actual y SIN límite de correos
app.post('/api/admin/create-user', async (req, res) => {
  const { name, email, password, role, org_id } = req.body;
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanName = String(name || "").trim();
  if (!cleanName || !cleanEmail || !password || !org_id) {
    return res.status(400).json({ error: "Faltan campos obligatorios: name, email, password, org_id.", code: "VALIDATION" });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: "La contraseña debe tener al menos 6 caracteres.", code: "VALIDATION" });
  }
  if (!SUPA_SERVICE_KEY) {
    return res.status(503).json({
      error: "Falta configurar SUPA_SERVICE_ROLE_KEY en el servidor VPS.",
      code: "MISSING_SERVICE_KEY"
    });
  }
  try {
    // 1. Crear en Supabase Auth con Admin API (email_confirm: true -> sin límite de correos y acceso inmediato)
    let userId = null;
    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email: cleanEmail,
      password,
      email_confirm: true,
      user_metadata: { name: cleanName, role: role || "ventas", org_id }
    });
    if (authError) {
      const msgLower = String(authError.message || "").toLowerCase();
      if (msgLower.includes("already") || msgLower.includes("registered") || msgLower.includes("exists")) {
        // Verificar si ya existe en usuariosApp o si quedó huérfano en Auth tras un intento fallido previo
        const { data: existingProfile } = await supabaseAdmin
          .from('usuariosApp')
          .select('id, email')
          .ilike('email', cleanEmail)
          .maybeSingle();
        if (existingProfile) {
          return res.status(409).json({
            error: "Ya existe un usuario registrado con ese correo electrónico.",
            code: "USER_EXISTS"
          });
        }
        // Recuperar usuario huérfano en Auth, confirmar su email y actualizar contraseña
        const { data: listData } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
        const orphan = (listData?.users || []).find(u => String(u.email || "").toLowerCase() === cleanEmail);
        if (orphan) {
          const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(orphan.id, {
            password,
            email_confirm: true,
            user_metadata: { name: cleanName, role: role || "ventas", org_id }
          });
          if (updErr) {
            return res.status(400).json({ error: updErr.message, code: "AUTH_ERROR" });
          }
          userId = orphan.id;
          logFile("Usuario Auth huérfano recuperado y confirmado: " + cleanEmail + " (" + userId + ")");
        } else {
          return res.status(409).json({
            error: "Ya existe un usuario registrado con ese correo electrónico.",
            code: "USER_EXISTS"
          });
        }
      } else {
        logFile("Error creando Auth user: " + authError.message);
        return res.status(400).json({ error: authError.message, code: "AUTH_ERROR" });
      }
    } else {
      userId = authData.user?.id;
      logFile("Usuario Auth creado: " + cleanEmail + " (" + userId + ")");
    }

    // 2. Insertar perfil en usuariosApp
    const initials = cleanName.split(" ").filter(Boolean).map(function (w) { return w[0]; }).join("").slice(0, 2).toUpperCase() || "US";
    const newProfile = {
      id: userId,
      name: cleanName,
      email: cleanEmail,
      role: role || "ventas",
      avatar: initials,
      org_id: org_id,
      activo: true,
      created_at: new Date().toISOString()
    };
    const { error: profileError } = await supabaseAdmin.from('usuariosApp').upsert(newProfile);
    if (profileError) {
      logFile("Auth OK pero fallo en perfil: " + profileError.message);
      return res.status(500).json({ error: "Usuario creado pero falló al guardar perfil: " + profileError.message, code: "PROFILE_ERROR" });
    }
    logFile("Perfil guardado para " + cleanEmail);
    io.to(`org_${org_id}`).emit('crm_user_updated', newProfile);
    res.status(201).json({ success: true, user: newProfile });
  } catch (e) {
    logFile("Error critico create-user: " + e.message);
    res.status(500).json({ error: e.message, code: "SERVER_ERROR" });
  }
});
const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 50 * 1024 * 1024, // 50 MB para fotos, videos, audios y documentos
  cors: {
    origin: '*',
  }
});

// ═══════════════════════════════════════════
// PHASE 42: WHATSAPP MULTI-ACCOUNT ENGINE
// ═══════════════════════════════════════════

const whatsappInstances = {}; // { [accountId]: { client, ready, qr, orgId } }
let autoRules = [];

// Función para inicializar un cliente de WhatsApp específico
async function initWhatsAppAccount(acc, forceReload = false) {
  const accountId = acc.id;
  const orgId = acc.org_id;

  if (whatsappInstances[accountId]) {
    if (!forceReload && (whatsappInstances[accountId].ready || whatsappInstances[accountId].waReady || whatsappInstances[accountId].initializing)) {
      logFile(`⚠️ [WA] La cuenta ${accountId} ya está inicializada o iniciando.`);
      return whatsappInstances[accountId];
    } else if (whatsappInstances[accountId].provider === 'meta') {
      delete whatsappInstances[accountId];
    } else {
      logFile(`🔄 [WA] La cuenta ${accountId} está atascada. Forzando reinicio limpio...`);
      try { await whatsappInstances[accountId].client?.destroy?.(); } catch (e) { }
      cleanupStaleSessionBrowser(accountId);
      delete whatsappInstances[accountId];
    }
  }

  if (acc.provider === 'meta') {
    const cleanToken = String(acc.meta_token || '').trim();
    const cleanPhoneId = String(acc.meta_phone_id || '').trim();
    const cleanVerify = String(acc.meta_verify_token || '').trim();
    logFile(`🚀 [WA Meta] Inicializando cuenta Meta Cloud API ${accountId} (Org: ${orgId}, ID: ${cleanPhoneId})...`);

    const inst = {
      client: null,
      ready: false,
      waReady: false,
      qr: "",
      orgId,
      accountId,
      provider: 'meta',
      numero: acc.numero || null,
      verified_name: null,
      lastError: null,
      meta_token: cleanToken,
      meta_phone_id: cleanPhoneId,
      meta_verify_token: cleanVerify
    };
    whatsappInstances[accountId] = inst;

    if (!cleanToken || !cleanPhoneId) {
      inst.lastError = "Falta Access Token o Phone Number ID de Meta.";
      return inst;
    }

    try {
      const verified = await verifyMetaWhatsAppCredentials(cleanToken, cleanPhoneId);
      inst.meta_phone_id = verified.phoneId;
      inst.numero = verified.displayPhoneNumber || inst.numero;
      inst.verified_name = verified.verifiedName || null;
      inst.ready = true;
      inst.waReady = true;
      inst.lastError = null;

      // Persistir phone_id corregido (si pegaron WABA ID), número real y estado conectado
      const dbPatch = {};
      if (verified.phoneId && verified.phoneId !== acc.meta_phone_id) dbPatch.meta_phone_id = verified.phoneId;
      if (verified.displayPhoneNumber && verified.displayPhoneNumber !== acc.numero) dbPatch.numero = verified.displayPhoneNumber;
      if (acc.estado !== 'conectado') dbPatch.estado = 'conectado';
      if (Object.keys(dbPatch).length > 0) {
        const { data: updatedRow } = await supabase.from('whatsapp_accounts').update(dbPatch).eq('id', accountId).select().maybeSingle();
        if (updatedRow && orgId) {
          io.to(`org_${orgId}`).emit('crm_wa_account_updated', { action: 'upsert', org_id: orgId, account: updatedRow });
        }
      }

      logFile(`✅ [WA Meta] Conectado ${accountId} -> ${inst.numero || inst.meta_phone_id} (${inst.verified_name || 'Meta Cloud API'})${verified.autoResolvedFromWaba ? ' [auto-resuelto desde WABA ID]' : ''}`);
      if (orgId) {
        io.to(`org_${orgId}`).emit('whatsapp_ready', { accountId, numero: inst.numero, provider: 'meta', verifiedName: inst.verified_name });
      }
    } catch (metaErr) {
      inst.ready = false;
      inst.waReady = false;
      inst.lastError = metaErr.message;
      logFile(`❌ [WA Meta] Error verificando cuenta ${accountId}: ${metaErr.message}`);
      await supabase.from('whatsapp_accounts').update({ estado: 'desconectado' }).eq('id', accountId).then(() => { }).catch(() => { });
      if (orgId) {
        io.to(`org_${orgId}`).emit('whatsapp_disconnected', { accountId, error: inst.lastError });
      }
    }
    return inst;
  }

  logFile(`🚀 [WA] Inicializando cuenta ${accountId} (Org: ${orgId})...`);
  cleanupStaleSessionBrowser(accountId);

  // Cada cuenta usa su propia carpeta de sesión aislada
  const client = new Client({
    authStrategy: new LocalAuth({ clientId: accountId }),
    puppeteer: {
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-extensions',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--no-first-run',
        '--no-zygote'
      ]
    }
  });

  const instance = { client, ready: false, waReady: false, initializing: true, disconnected: false, qr: "", orgId, accountId, accSnapshot: acc };
  whatsappInstances[accountId] = instance;

  client.on('loading_screen', (percent, message) => {
    logFile(`⏳ [WA Loading] ${accountId}: ${percent}% - ${message}`);
  });

  client.on('qr', async (qr) => {
    try {
      const qrDataUrl = await qrcode.toDataURL(qr);
      instance.qr = qrDataUrl;
      instance.raw_qr = qr;
      instance.ready = false;
      instance.waReady = false;
      instance.initializing = false;
      instance.disconnected = true;
      logFile(`✨ [WA] QR generado para cuenta ${accountId} (Enviando a sala org_${orgId})`);

      // Imprimir el QR directamente en la terminal para que sea lo primero que se vea
      qrcode.toString(qr, { type: 'terminal', small: true }, function (err, url) {
        if (!err) console.log(`\n📱 Escanea este código QR con WhatsApp para la cuenta ${accountId}:\n` + url);
      });

      latestQRUrl = qrDataUrl; // Fallback global
      io.to(`org_${orgId}`).emit('whatsapp_qr', { accountId, qr: qrDataUrl, raw_qr: qr });
    } catch (err) {
      logFile(`❌ [WA QR Error] Account ${accountId}: ${err.message}`);
    }
  });

  client.on('authenticated', () => {
    const numero = client.info?.wid?.user || null;
    logFile(`🔓 [WA] Cuenta ${accountId} autenticada. ¡Lista para enviar mensajes!`);
    instance.qr = "";
    instance.raw_qr = "";
    instance.waReady = true;
    instance.ready = true;
    instance.initializing = false;
    instance.disconnected = false;
    io.to(`org_${orgId}`).emit('whatsapp_ready', { accountId, numero });
    io.to(`org_${orgId}`).emit('whatsapp_status', { accountId, ready: true, provider: 'wwebjs', numero });
    supabase.from('whatsapp_accounts').update({ estado: 'conectado', numero }).eq('id', accountId).then(({ error }) => { if (error) logFile(`❌ Error DB update auth: ${error.message}`); });
    // Notificar al frontend para que cargue chats desde Supabase YA
    io.to(`org_${orgId}`).emit('whatsapp_chats_ready', { accountId });
  });

  // El evento 'ready' llega cuando WA termina de cargar TODO el historial.
  // AQUI sí podemos usar getChats() de forma segura.
  client.on('ready', async () => {
    const numero = client.info?.wid?.user || null;
    logFile(`✅ [WA] Sincronización completa para ${accountId} (Número: ${numero})`);
    if (numero && !instance.numero) {
      instance.numero = numero;
    }
    // Siempre forzar 'conectado' en DB al estar ready por si falló en authenticated
    supabase.from('whatsapp_accounts')
      .update({ numero, estado: 'conectado' })
      .eq('id', accountId)
      .then(({ error }) => { if (error) logFile(`❌ Error DB update ready: ${error.message}`); });
    instance.waReady = true;
    instance.ready = true;
    instance.initializing = false;
    instance.disconnected = false;
    io.to(`org_${orgId}`).emit('whatsapp_ready', { accountId, numero });
    io.to(`org_${orgId}`).emit('whatsapp_status', { accountId, ready: true, provider: 'wwebjs', numero });

    // Ahora sí podemos obtener chats de WhatsApp y guardarlos en Supabase
    try {
      logFile(`📋 [WA] Sincronizando chats desde WhatsApp para ${accountId}...`);
      const rawChats = await client.getChats();
      const myWid = client.info?.wid?._serialized || '';
      const myUser = client.info?.wid?.user || '';
      const isValidChatId = (cid) => {
        if (!cid) return false;
        if (cid === 'status@broadcast') return false;
        if (cid.endsWith('@newsletter') || cid.endsWith('@broadcast')) return false;
        if (myWid && cid === myWid) return false;
        if (myUser && cid.split('@')[0] === myUser) return false;
        return true;
      };

      let inserted = 0;
      const toSec = (t) => {
        const n = Number(t) || 0;
        return n > 1e12 ? Math.floor(n / 1000) : Math.floor(n);
      };
      const sortedReadyChats = (rawChats || [])
        .filter(chat => !chat?.archived && isValidChatId(chat?.id?._serialized))
        .map(chat => ({
          chat,
          pinned: Boolean(chat.pinned),
          ts: Math.max(toSec(chat.timestamp), toSec(chat.lastMessage?.timestamp))
        }))
        .filter(item => item.ts > 0)
        .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.ts - a.ts)
        .slice(0, 50);

      for (const { chat, ts } of sortedReadyChats) {
        const chatId = chat.id?._serialized;
        const { data: existing } = await supabase
          .from('whatsapp_messages').select('id').eq('chat_id', chatId).eq('account_id', accountId).limit(1);
        if (!existing || existing.length === 0) {
          await supabase.from('whatsapp_messages').insert({
            id: `stub_${accountId}_${chatId}_${ts}`,
            chat_id: chatId,
            body: '',
            from_me: false,
            timestamp: ts,
            account_id: accountId,
            org_id: orgId,
            contact_name: chat.name,
            contact_number: chat.id.user
          });
          inserted++;
        }
      }
      logFile(`✅ [WA] ${inserted} chats nuevos guardados en Supabase para ${accountId}.`);
      io.to(`org_${orgId}`).emit('whatsapp_chats_ready', { accountId });
    } catch (e) {
      logFile(`⚠️ [WA] Error al sincronizar chats en ready: ${e.message}`);
    }
  });

  client.on('auth_failure', (msg) => {
    instance.ready = false;
    instance.waReady = false;
    instance.initializing = false;
    instance.disconnected = true;
    logFile(`❌ [WA] Fallo de autenticación en ${accountId}: ${msg}`);
    io.to(`org_${orgId}`).emit('whatsapp_disconnected', { accountId, error: 'Sesión expirada. Escanea el código QR nuevamente.' });
  });

  client.on('disconnected', async (reason) => {
    logFile(`⚠️ [WA Disconnected] ${accountId}: ${reason}`);
    instance.ready = false;
    instance.waReady = false;
    instance.initializing = false;
    const isLogout = String(reason || '').toUpperCase() === 'LOGOUT';
    instance.disconnected = isLogout;
    if (isLogout) {
      supabase.from('whatsapp_accounts').update({ estado: 'desconectado' }).eq('id', accountId).then(() => { }).catch(() => { });
      io.to(`org_${orgId}`).emit('whatsapp_disconnected', { accountId, error: 'Sesión cerrada desde el teléfono.' });
    } else {
      io.to(`org_${orgId}`).emit('whatsapp_status', { accountId, ready: false, reconnecting: true, provider: 'wwebjs' });
      // Auto-reconexión segura en 6s tras microcorte de red/navegador
      setTimeout(async () => {
        if (whatsappInstances[accountId] === instance && !instance.ready) {
          logFile(`🔄 [WA Auto-Reconnect] Reiniciando sesión ${accountId}...`);
          try { await client.destroy(); } catch (_) {}
          cleanupStaleSessionBrowser(accountId);
          delete whatsappInstances[accountId];
          initWhatsAppAccount(acc, true).catch(() => {});
        }
      }, 6000);
    }
  });

  client.on('message_create', async (msg) => {
    if (msg.isStatus || msg.from === 'status@broadcast' || msg.to === 'status@broadcast') return;
    // Ignorar mensajes internos/protocolo de WhatsApp (cifrado E2E, notificaciones de sistema, llamadas vacías)
    const SYSTEM_TYPES = new Set(['e2e_notification', 'notification_template', 'protocol', 'ciphertext', 'gp2', 'broadcast_notification', 'unknown', 'call_log', 'revoked', 'pinned_message']);
    if (SYSTEM_TYPES.has(String(msg.type || '').toLowerCase())) return;
    if (!msg.body && !msg.hasMedia) return;

    const finalChatId = msg.fromMe ? msg.to : msg.from;
    const myWid = client.info?.wid?._serialized || '';
    const myUser = client.info?.wid?.user || '';
    if (!finalChatId || finalChatId.endsWith('@newsletter') || finalChatId.endsWith('@broadcast')) return;
    if ((myWid && finalChatId === myWid) || (myUser && finalChatId.split('@')[0] === myUser)) return;

    logFile(`📩 [WA] ${msg.fromMe ? 'ENVIADO' : 'RECIBIDO'} en ${accountId} | OrgRoom: org_${orgId} | Chat: ${finalChatId} | "${(msg.body || '').substring(0, 50)}"`);

    const withTimeout = (promise, ms, fallback = null) =>
      Promise.race([promise, new Promise(resolve => setTimeout(() => resolve(fallback), ms))]).catch(() => fallback);

    const activeDealId = await withTimeout(getActiveDealId(finalChatId), 2000, null);

    // Extraer nombre e información del destinatario/chat sin bloquear la entrega en vivo
    let contactName = null;
    let contactNumber = finalChatId.split('@')[0];
    try {
      const chatObj = await withTimeout(msg.getChat(), 2000, null);
      if (chatObj?.name) contactName = chatObj.name;
      if (!msg.fromMe) {
        const contact = await withTimeout(msg.getContact(), 2000, null);
        contactName = contactName || contact?.name || contact?.pushname || contact?.shortName || null;
        if (contact?.number) contactNumber = contact.number;
      }
    } catch (err) { }

    let finalId = msg.id?._serialized;
    if (!finalId) {
      finalId = typeof msg.id === 'string' ? msg.id : `msg_${Date.now()}_${Math.random().toString(36).substring(7)}`;
    }

    const roomOrgId = orgId || instance.orgId || '00000000-0000-0000-0000-000000000001';
    const roomName = `org_${roomOrgId}`;
    const msgTs = msg.timestamp || msg.t || Math.floor(Date.now() / 1000);

    const baseMsgData = {
      id: finalId,
      chat_id: finalChatId,
      chatId: finalChatId,
      body: msg.body || '',
      from_me: msg.fromMe ? true : false,
      fromMe: msg.fromMe ? true : false,
      timestamp: msgTs,
      ack: msg.ack || 0,
      has_media: msg.hasMedia || false,
      hasMedia: msg.hasMedia || false,
      type: msg.type || 'chat',
      mediaData: null,
      mimeType: null,
      fileName: null,
      deal_id: activeDealId || null,
      account_id: accountId,
      accountId,
      contact_name: contactName,
      contact_number: contactNumber
    };

    // Emitir de inmediato al frontend ANTES de descargar multimedia pesada (cero latencia)
    const roomSockets = io.sockets.adapter.rooms.get(roomName);
    const roomSize = roomSockets ? roomSockets.size : 0;
    logFile(`📡 [WA] Emitiendo en vivo a sala ${roomName} (${roomSize} clientes conectados)`);
    io.to(roomName).emit('whatsapp_message', baseMsgData);

    // También emitir actualización del chat en la lista lateral
    io.to(roomName).emit('whatsapp_chat_update', {
      accountId,
      chat: {
        id: { _serialized: finalChatId, user: contactNumber || finalChatId.split('@')[0] },
        phone: String(contactNumber || '').replace(/\D/g, ''),
        name: contactName || contactNumber || finalChatId.split('@')[0],
        timestamp: msgTs,
        lastMessage: { body: msg.body || (msg.hasMedia ? '📎 Archivo multimedia' : '') }
      }
    });

    // Descargar multimedia (si aplica) y re-emitir el mismo ID ya hidratado con mediaData
    let mediaDataUrl = null;
    let mediaMime = null;
    let mediaFilename = null;
    if (msg.hasMedia && ['ptt', 'audio', 'image', 'video', 'sticker', 'document'].includes(msg.type)) {
      try {
        const media = await withTimeout(msg.downloadMedia(), 10000, null);
        if (media && media.data && media.data.length < 8 * 1024 * 1024) {
          mediaMime = media.mimetype || (msg.type === 'document' ? 'application/pdf' : msg.type === 'video' ? 'video/mp4' : msg.type === 'image' || msg.type === 'sticker' ? 'image/jpeg' : 'audio/ogg; codecs=opus');
          mediaDataUrl = `data:${mediaMime};base64,${media.data}`;
          mediaFilename = media.filename || (msg.type === 'document' ? (msg.body || 'documento.pdf') : msg.type === 'video' ? 'video.mp4' : msg.type === 'image' ? 'imagen.jpg' : 'nota_de_voz.ogg');
          cacheMedia(finalId, { mediaData: mediaDataUrl, mimeType: mediaMime, fileName: mediaFilename, type: msg.type });
          io.to(roomName).emit('whatsapp_message', {
            ...baseMsgData,
            mediaData: mediaDataUrl,
            mimeType: mediaMime,
            fileName: mediaFilename
          });
        }
      } catch (mErr) {
        logFile(`⚠️ [WA DownloadMedia Live] ${accountId}: ${mErr.message}`);
      }
    }

    // Persistencia en base de datos
    const persistData = {
      id: finalId,
      chat_id: finalChatId,
      body: msg.body || '',
      from_me: msg.fromMe ? true : false,
      timestamp: msgTs,
      ack: msg.ack || 0,
      has_media: msg.hasMedia || false,
      deal_id: activeDealId || null,
      account_id: accountId,
      contact_name: contactName,
      contact_number: contactNumber,
      org_id: roomOrgId
    };

    const { error: upsertErr } = await supabase.from('whatsapp_messages').upsert(persistData, { onConflict: 'id' });
    if (upsertErr) {
      logFile(`⚠️ [WA Message Persist Error]: ${upsertErr.message}`);
    } else {
      logFile(`✅ [WA] Mensaje guardado en DB: ${finalId}`);
    }

    // Procesar automatizaciones
    if (!msg.fromMe) {
      handleChatbotRules(accountId, orgId, msg);
    }
  });


  client.on('message_ack', async (msg, ack) => {
    io.to(`org_${orgId}`).emit('whatsapp_message_ack', {
      id: msg.id._serialized,
      chat_id: msg.from === client.info.wid._serialized ? msg.to : msg.from,
      ack,
      accountId
    });

    // Guardar el estado de lectura (ack) en la base de datos
    await supabase.from('whatsapp_messages')
      .update({ ack })
      .eq('id', msg.id._serialized);
  });

  client.initialize().catch(async (e) => {
    instance.initializing = false;
    logFile(`❌ [WA Init Fail] ${accountId}: ${e.message}`);
    // Auto-recuperación si quedó un proceso Chromium huérfano bloqueando el perfil
    if (/already running|Target closed|Protocol error|Navigation/i.test(String(e?.message || '')) && !instance._retriedOnce) {
      logFile(`🛠️ [WA Self-Heal] Limpiando Chromium huérfano y reintentando ${accountId} en 3s...`);
      try { await client.destroy(); } catch (_) {}
      cleanupStaleSessionBrowser(accountId);
      delete whatsappInstances[accountId];
      setTimeout(() => {
        initWhatsAppAccount(acc, true).then(newInst => { if (newInst) newInst._retriedOnce = true; }).catch(() => {});
      }, 3000);
    }
  });
  return instance;
}

// Cierre ordenado para no dejar procesos Chromium huérfanos al reiniciar PM2
async function gracefulShutdown(sig) {
  logFile(`🛑 [${sig}] Cerrando sesiones Chromium de WhatsApp ordenadamente...`);
  const entries = Object.values(whatsappInstances);
  await Promise.allSettled(entries.map(inst => inst?.client?.destroy?.()));
  process.exit(0);
}
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Cargar todas las cuentas al arrancar el servidor
async function bootWhatsAppAccounts() {
  logFile("📡 [WA] Cargando cuentas desde Supabase...");
  const { data: accounts, error } = await supabase.from('whatsapp_accounts').select('*').eq('activo', true);

  if (error) {
    logFile(`❌ [WA] Error al cargar cuentas: ${error.message}`);
    return;
  }

  logFile(`ℹ️ [WA] Se encontraron ${accounts.length} cuentas activas para inicializar.`);
  for (const acc of accounts) {
    await initWhatsAppAccount(acc);
  }
}

// Reemplazar la inicialización única
bootWhatsAppAccounts();

// ═══════════════════════════════════════════
// META WHATSAPP CLOUD API (Graph v21.0) - VERIFICACIÓN, WEBHOOKS Y ENVÍO
// ═══════════════════════════════════════════

const META_WA_GRAPH = 'https://graph.facebook.com/v21.0';

function formatMetaWaError(err) {
  const metaErr = err?.response?.data?.error || err?.metaError || null;
  const code = Number(metaErr?.code || 0);
  const rawMsg = metaErr?.error_user_msg || metaErr?.message || err?.message || 'Error desconocido de Meta WhatsApp API';

  if (code === 190) {
    return 'El Access Token de Meta expiró o es inválido. Genera un nuevo token en Meta Developers (o usa un Token Permanente de Usuario del Sistema).';
  }
  if (code === 131030) {
    return 'Número no autorizado en modo pruebas de Meta: agrega este destinatario en Meta Developers → WhatsApp → Configuración de la API → "Para" (Administrar lista de números de teléfono).';
  }
  if (code === 131047) {
    return 'Ventana de 24 horas cerrada: Meta solo permite responder con texto libre dentro de 24h desde el último mensaje del cliente. Envía primero una plantilla aprobada (ej. hello_world) o pide al cliente que te escriba.';
  }
  if (code === 131026) {
    return 'El número de destino no tiene WhatsApp o no puede recibir mensajes en este momento.';
  }
  if (code === 131031) {
    return 'Tu cuenta de WhatsApp Business está temporalmente bloqueada por Meta.';
  }
  if (code === 132000 || code === 132001) {
    return 'La plantilla solicitada no existe o no está aprobada en este idioma en tu cuenta de Meta.';
  }
  if (code === 100) {
    return `Credenciales o parámetro inválido en Meta (${rawMsg}). Verifica el Phone Number ID y permisos whatsapp_business_messaging.`;
  }
  return code ? `Meta Error (${code}): ${rawMsg}` : rawMsg;
}

async function verifyMetaWhatsAppCredentials(rawToken, rawId) {
  const token = String(rawToken || '').trim();
  const inputId = String(rawId || '').trim();
  if (!token) throw new Error('Ingresa el Access Token de Meta.');
  if (!inputId) throw new Error('Ingresa el Phone Number ID de Meta.');

  const headers = { Authorization: `Bearer ${token}` };

  // 1. Intentar directamente como Phone Number ID
  let firstErr = null;
  try {
    const { data } = await axios.get(
      `${META_WA_GRAPH}/${encodeURIComponent(inputId)}?fields=id,display_phone_number,verified_name,quality_rating`,
      { headers, timeout: 10000 }
    );
    if (data?.id && data?.display_phone_number) {
      return {
        ok: true,
        phoneId: String(data.id),
        displayPhoneNumber: String(data.display_phone_number),
        verifiedName: data.verified_name || '',
        qualityRating: data.quality_rating || '',
        autoResolvedFromWaba: false
      };
    }
  } catch (e) {
    firstErr = e;
  }

  // 2. Auto-resolver si el usuario pegó el WABA ID ("Identificador de la cuenta de WhatsApp Business")
  try {
    const { data } = await axios.get(
      `${META_WA_GRAPH}/${encodeURIComponent(inputId)}/phone_numbers?fields=id,display_phone_number,verified_name,quality_rating`,
      { headers, timeout: 10000 }
    );
    const firstPhone = Array.isArray(data?.data) ? data.data[0] : null;
    if (firstPhone?.id) {
      return {
        ok: true,
        phoneId: String(firstPhone.id),
        wabaId: inputId,
        displayPhoneNumber: String(firstPhone.display_phone_number || ''),
        verifiedName: firstPhone.verified_name || '',
        qualityRating: firstPhone.quality_rating || '',
        autoResolvedFromWaba: true
      };
    }
  } catch (e2) {
    throw new Error(formatMetaWaError(firstErr || e2));
  }

  throw new Error(formatMetaWaError(firstErr || new Error('No se encontró ningún número de teléfono de WhatsApp asociado a ese ID.')));
}

async function ensureWhatsAppInstance(accountId, forceReload = false) {
  if (!accountId) return null;
  if (!forceReload && whatsappInstances[accountId]) {
    return whatsappInstances[accountId];
  }
  const { data: acc } = await supabase.from('whatsapp_accounts').select('*').eq('id', accountId).maybeSingle();
  if (!acc || acc.activo === false) return null;
  if (acc.provider === 'meta' || forceReload) {
    return await initWhatsAppAccount(acc, forceReload);
  }
  return whatsappInstances[accountId] || null;
}

async function sendMetaMessage(instance, to, body) {
  try {
    const cleanTo = String(to || '').split('@')[0].replace(/\D/g, '');
    if (!cleanTo) throw new Error('Número destinatario inválido.');
    const url = `${META_WA_GRAPH}/${instance.meta_phone_id}/messages`;
    const payload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: cleanTo,
      type: "text",
      text: { preview_url: false, body: String(body || '') }
    };
    const { data } = await axios.post(url, payload, {
      headers: { 'Authorization': `Bearer ${instance.meta_token}`, 'Content-Type': 'application/json' },
      timeout: 15000
    });
    return data;
  } catch (err) {
    const friendly = formatMetaWaError(err);
    logFile(`❌ [Meta Send] ${instance.accountId} -> ${to}: ${friendly}`);
    throw new Error(friendly);
  }
}

async function sendMetaTemplate(instance, to, templateName = 'hello_world', languageCode = 'en_US') {
  try {
    const cleanTo = String(to || '').split('@')[0].replace(/\D/g, '');
    if (!cleanTo) throw new Error('Número destinatario inválido.');
    const url = `${META_WA_GRAPH}/${instance.meta_phone_id}/messages`;
    const payload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: cleanTo,
      type: "template",
      template: {
        name: templateName,
        language: { code: languageCode }
      }
    };
    const { data } = await axios.post(url, payload, {
      headers: { 'Authorization': `Bearer ${instance.meta_token}`, 'Content-Type': 'application/json' },
      timeout: 15000
    });
    return data;
  } catch (err) {
    const friendly = formatMetaWaError(err);
    logFile(`❌ [Meta Template] ${instance.accountId} -> ${to}: ${friendly}`);
    throw new Error(friendly);
  }
}

async function sendMetaMedia(instance, to, buffer, mimeType, fileName, caption = '', isVoice = false) {
  try {
    const cleanTo = String(to || '').split('@')[0].replace(/\D/g, '');
    if (!cleanTo) throw new Error('Número destinatario inválido.');
    const baseMime = String(mimeType || 'application/octet-stream').split(';')[0].trim();

    // 1. Subir archivo a Meta Graph /{phone_id}/media
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', baseMime);
    form.append('file', new Blob([buffer], { type: baseMime }), fileName || 'archivo');

    const upResp = await fetch(`${META_WA_GRAPH}/${instance.meta_phone_id}/media`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${instance.meta_token}` },
      body: form
    });
    const upJson = await upResp.json().catch(() => ({}));
    if (!upResp.ok || !upJson?.id) {
      throw { metaError: upJson?.error, message: upJson?.error?.message || `Error subiendo media a Meta (HTTP ${upResp.status})` };
    }

    // 2. Enviar mensaje referenciando el media_id
    const metaType = isVoice || baseMime.startsWith('audio/')
      ? 'audio'
      : baseMime.startsWith('image/')
        ? 'image'
        : baseMime.startsWith('video/')
          ? 'video'
          : 'document';

    const mediaObj = { id: upJson.id };
    if (caption && metaType !== 'audio') mediaObj.caption = caption;
    if (metaType === 'document' && fileName) mediaObj.filename = fileName;

    const { data } = await axios.post(
      `${META_WA_GRAPH}/${instance.meta_phone_id}/messages`,
      {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: cleanTo,
        type: metaType,
        [metaType]: mediaObj
      },
      {
        headers: { Authorization: `Bearer ${instance.meta_token}`, 'Content-Type': 'application/json' },
        timeout: 20000
      }
    );
    return data;
  } catch (err) {
    const friendly = formatMetaWaError(err);
    logFile(`❌ [Meta Media] ${instance.accountId} -> ${to}: ${friendly}`);
    throw new Error(friendly);
  }
}

async function downloadMetaMedia(instance, mediaId, fallbackMime = 'application/octet-stream') {
  try {
    const { data: metaInfo } = await axios.get(`${META_WA_GRAPH}/${mediaId}`, {
      headers: { Authorization: `Bearer ${instance.meta_token}` },
      timeout: 10000
    });
    if (!metaInfo?.url) return null;
    const binResp = await axios.get(metaInfo.url, {
      headers: { Authorization: `Bearer ${instance.meta_token}` },
      responseType: 'arraybuffer',
      timeout: 20000
    });
    const mime = metaInfo.mime_type || binResp.headers['content-type'] || fallbackMime;
    const b64 = Buffer.from(binResp.data).toString('base64');
    if (b64.length > 18 * 1024 * 1024) return null;
    return { mimeType: mime, mediaData: `data:${mime};base64,${b64}` };
  } catch (e) {
    logFile(`⚠️ [Meta Media Download] ${mediaId}: ${e.message}`);
    return null;
  }
}

// Endpoint REST: Verificar y conectar/actualizar cuenta WhatsApp Cloud API (Meta)
app.post('/api/whatsapp/meta/verify', async (req, res) => {
  const { meta_token, meta_phone_id, meta_verify_token, accountId } = req.body || {};
  try {
    const verified = await verifyMetaWhatsAppCredentials(meta_token, meta_phone_id);
    let updatedAccount = null;

    if (accountId) {
      const patch = {
        provider: 'meta',
        meta_token: String(meta_token || '').trim(),
        meta_phone_id: verified.phoneId,
        numero: verified.displayPhoneNumber || null,
        estado: 'conectado',
        activo: true
      };
      if (meta_verify_token !== undefined && String(meta_verify_token).trim()) {
        patch.meta_verify_token = String(meta_verify_token).trim();
      }
      const { data: row } = await supabase.from('whatsapp_accounts').update(patch).eq('id', accountId).select().maybeSingle();
      if (row) {
        updatedAccount = row;
        await initWhatsAppAccount(row, true);
      }
    }

    res.json({
      ok: true,
      ...verified,
      account: updatedAccount
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// Endpoint REST: Enviar plantilla de prueba (ej. hello_world) por Meta Cloud API
app.post('/api/whatsapp/meta/test-template', async (req, res) => {
  const { accountId, to, templateName = 'hello_world', languageCode = 'en_US' } = req.body || {};
  if (!accountId || !to) {
    return res.status(400).json({ ok: false, error: 'Ingresa el número destinatario con código de país (ej. 593969930639).' });
  }
  try {
    const instance = await ensureWhatsAppInstance(accountId, true);
    if (!instance || instance.provider !== 'meta') {
      return res.status(404).json({ ok: false, error: 'Canal Meta no encontrado.' });
    }
    if (!instance.ready) {
      return res.status(400).json({ ok: false, error: instance.lastError || 'El canal Meta no está conectado. Verifica tu token y Phone Number ID.' });
    }
    const cleanTo = String(to).replace(/\D/g, '');
    const metaRes = await sendMetaTemplate(instance, cleanTo, templateName, languageCode);
    const waMsgId = metaRes?.messages?.[0]?.id || `meta_tpl_${Date.now()}`;
    const chatId = `${cleanTo}@c.us`;
    const ts = Math.floor(Date.now() / 1000);
    const bodyText = `[Plantilla Meta: ${templateName}]`;

    const msgRow = {
      id: waMsgId,
      chat_id: chatId,
      body: bodyText,
      from_me: true,
      timestamp: ts,
      ack: 1,
      has_media: false,
      account_id: accountId,
      contact_name: cleanTo,
      contact_number: cleanTo,
      org_id: instance.orgId
    };
    await supabase.from('whatsapp_messages').upsert(msgRow, { onConflict: 'id' });
    if (instance.orgId) {
      io.to(`org_${instance.orgId}`).emit('whatsapp_message', { ...msgRow, accountId, chatId, fromMe: true });
      io.to(`org_${instance.orgId}`).emit('whatsapp_chat_update', {
        accountId,
        chat: {
          id: { _serialized: chatId, user: cleanTo },
          phone: cleanTo,
          name: cleanTo,
          timestamp: ts,
          lastMessage: { body: bodyText }
        }
      });
    }
    res.json({ ok: true, messageId: waMsgId, to: cleanTo, meta: metaRes });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/webhook/meta', async (req, res) => {
  const mode = req.query['hub.mode'];
  const token = String(req.query['hub.verify_token'] || '').trim();
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token) {
    let isTokenValid = Object.values(whatsappInstances).some(
      inst => inst.provider === 'meta' && String(inst.meta_verify_token || '').trim() === token
    );
    if (!isTokenValid) {
      const { data: matches } = await supabase
        .from('whatsapp_accounts')
        .select('*')
        .eq('provider', 'meta')
        .eq('meta_verify_token', token)
        .limit(1);
      if (matches && matches[0]) {
        isTokenValid = true;
        initWhatsAppAccount(matches[0], false).catch(() => { });
      }
    }
    if (isTokenValid) {
      logFile(`✅ [Meta Webhook] Verificado con éxito (token: ${token})`);
      return res.status(200).send(challenge);
    } else {
      logFile(`❌ [Meta Webhook] Token inválido: ${token}`);
      return res.sendStatus(403);
    }
  }
  return res.sendStatus(400);
});

app.post('/webhook/meta', async (req, res) => {
  const body = req.body;
  if (!body || !body.object) return res.sendStatus(404);

  // Responder 200 de inmediato a Meta para evitar reintentos por latencia
  res.sendStatus(200);

  try {
    const entries = Array.isArray(body.entry) ? body.entry : [];
    for (const entry of entries) {
      const changes = Array.isArray(entry.changes) ? entry.changes : [];
      for (const change of changes) {
        const value = change?.value;
        const phoneId = String(value?.metadata?.phone_number_id || '').trim();
        if (!phoneId) continue;

        let instance = Object.values(whatsappInstances).find(
          inst => inst.provider === 'meta' && String(inst.meta_phone_id || '').trim() === phoneId
        );
        if (!instance) {
          const { data: accRows } = await supabase
            .from('whatsapp_accounts')
            .select('*')
            .eq('provider', 'meta')
            .eq('meta_phone_id', phoneId)
            .limit(1);
          if (accRows && accRows[0]) {
            instance = await initWhatsAppAccount(accRows[0], false);
          }
        }
        if (!instance) {
          logFile(`⚠️ [Meta Webhook] Recibido evento para phone_number_id no registrado: ${phoneId}`);
          continue;
        }

        // 1. Estados de entrega / lectura / fallo (sent, delivered, read, failed)
        const statuses = Array.isArray(value.statuses) ? value.statuses : [];
        for (const st of statuses) {
          const msgId = st.id;
          const recipient = String(st.recipient_id || '').replace(/\D/g, '');
          const chatId = recipient ? `${recipient}@c.us` : '';
          if (st.status === 'failed') {
            const errObj = st.errors?.[0];
            const friendly = formatMetaWaError({ metaError: errObj });
            logFile(`❌ [Meta Status Failed] ${msgId}: ${friendly}`);
            if (instance.orgId) {
              io.to(`org_${instance.orgId}`).emit('whatsapp_send_error', {
                accountId: instance.accountId,
                chatId,
                id: msgId,
                error: friendly
              });
            }
            continue;
          }
          const ackMap = { sent: 1, delivered: 2, read: 3 };
          const ack = ackMap[st.status];
          if (ack !== undefined && msgId) {
            await supabase.from('whatsapp_messages').update({ ack }).eq('id', msgId);
            if (instance.orgId) {
              io.to(`org_${instance.orgId}`).emit('whatsapp_message_ack', {
                id: msgId,
                chat_id: chatId,
                ack,
                accountId: instance.accountId
              });
            }
          }
        }

        // 2. Mensajes entrantes
        const incomingMsgs = Array.isArray(value.messages) ? value.messages : [];
        const contactsArr = Array.isArray(value.contacts) ? value.contacts : [];
        for (const message of incomingMsgs) {
          const fromNumber = String(message.from || '').replace(/\D/g, '');
          if (!fromNumber) continue;
          const chatId = `${fromNumber}@c.us`;
          const contact = contactsArr.find(c => String(c.wa_id || '').replace(/\D/g, '') === fromNumber) || contactsArr[0] || null;
          const contactName = contact?.profile?.name || fromNumber;

          const mType = message.type || 'text';
          let bodyText = '';
          let hasMedia = false;
          let mediaObj = null;
          let fileName = null;
          let mimeType = null;
          let uiType = 'chat';

          if (mType === 'text') {
            bodyText = message.text?.body || '';
          } else if (mType === 'button') {
            bodyText = message.button?.text || message.button?.payload || '';
          } else if (mType === 'interactive') {
            bodyText = message.interactive?.button_reply?.title || message.interactive?.list_reply?.title || '';
          } else if (mType === 'location') {
            bodyText = `📍 Ubicación: ${message.location?.name || ''} (${message.location?.latitude}, ${message.location?.longitude})`;
          } else if (['image', 'video', 'audio', 'document', 'sticker'].includes(mType)) {
            hasMedia = true;
            uiType = mType === 'audio' ? 'ptt' : mType;
            const mediaMeta = message[mType] || {};
            bodyText = mediaMeta.caption || '';
            fileName = mediaMeta.filename || (mType === 'document' ? 'documento' : mType === 'image' ? 'imagen.jpg' : mType === 'video' ? 'video.mp4' : 'audio.ogg');
            mimeType = mediaMeta.mime_type || null;
            if (mediaMeta.id) {
              const dl = await downloadMetaMedia(instance, mediaMeta.id, mimeType || 'application/octet-stream');
              if (dl) {
                mimeType = dl.mimeType;
                mediaObj = { mediaData: dl.mediaData, mimeType: dl.mimeType, fileName, type: uiType };
                cacheMedia(message.id, mediaObj);
              }
            }
          } else {
            bodyText = `[${mType}]`;
          }

          const ts = Number(message.timestamp) || Math.floor(Date.now() / 1000);
          const activeDealId = await getActiveDealId(chatId);

          const normalizedMsg = {
            id: message.id,
            chat_id: chatId,
            body: bodyText,
            from_me: false,
            timestamp: ts,
            ack: 1,
            has_media: hasMedia,
            file_name: fileName,
            mime_type: mimeType,
            deal_id: activeDealId || null,
            account_id: instance.accountId,
            contact_name: contactName,
            contact_number: fromNumber,
            org_id: instance.orgId
          };

          const frontendMsg = {
            ...normalizedMsg,
            accountId: instance.accountId,
            chatId,
            from: chatId,
            to: `${String(value.metadata.display_phone_number || '').replace(/\D/g, '')}@c.us`,
            fromMe: false,
            hasMedia,
            type: uiType,
            mediaData: mediaObj?.mediaData || null,
            mimeType: mediaObj?.mimeType || mimeType || null,
            fileName: mediaObj?.fileName || fileName || null
          };

          const { error: upsertErr } = await supabase.from('whatsapp_messages').upsert(normalizedMsg, { onConflict: 'id' });
          if (upsertErr) logFile(`⚠️ [Meta Persist Error]: ${upsertErr.message}`);

          if (instance.orgId) {
            io.to(`org_${instance.orgId}`).emit('whatsapp_message', frontendMsg);
            io.to(`org_${instance.orgId}`).emit('whatsapp_chat_update', {
              accountId: instance.accountId,
              chat: {
                id: { _serialized: chatId, user: fromNumber },
                phone: fromNumber,
                name: contactName,
                timestamp: ts,
                lastMessage: { body: bodyText || (hasMedia ? '📎 Archivo multimedia' : '') }
              }
            });
          }

          handleChatbotRules(instance.accountId, instance.orgId, frontendMsg);
        }
      }
    }
  } catch (err) {
    logFile(`❌ [Meta Webhook Error]: ${err.message}`);
  }
});

// Cargar reglas desde Supabase al iniciar
// Endpoint interno para disparar webhooks desde el frontend (sin auth para simplicidad de puente local)
app.post('/api/internal/trigger-webhook', async (req, res) => {
  const { event, payload } = req.body;
  triggerWebhooks(event, payload);
  res.json({ ok: true });
});

// Endpoint proxy para ejecutar webhooks de automatizaciones sin bloqueo CORS
app.post('/api/internal/run-webhook', async (req, res) => {
  const { url, payload } = req.body || {};
  if (!url || !/^https?:\/\//i.test(url)) {
    return res.status(400).json({ ok: false, error: "URL de webhook inválida" });
  }
  try {
    const response = await axios.post(url, payload || {}, { timeout: 8000 });
    res.json({ ok: true, status: response.status });
  } catch (e) {
    res.status(502).json({ ok: false, error: e.message });
  }
});

// Endpoint HTTP para envío automático de WhatsApp desde Automatizaciones
app.post('/api/whatsapp/send', async (req, res) => {
  const { accountId, phone, text, dealId, org_id } = req.body || {};
  if (!phone || !text) {
    return res.status(400).json({ ok: false, error: "Faltan teléfono o mensaje" });
  }
  try {
    let accId = accountId;
    let instance = accId ? await ensureWhatsAppInstance(accId) : null;
    const isInstReady = (inst) => !!(inst && (inst.ready || inst.waReady));
    if (!isInstReady(instance)) {
      const readyEntry = Object.entries(whatsappInstances).find(([, inst]) => isInstReady(inst) && (!org_id || inst.orgId === org_id));
      if (readyEntry) {
        accId = readyEntry[0];
        instance = readyEntry[1];
      }
    }
    if (!isInstReady(instance)) {
      return res.status(503).json({ ok: false, error: "No hay canal de WhatsApp conectado" });
    }

    const rawStr = String(phone).trim();
    let cleanPhone = rawStr.replace(/\D/g, '');
    if (cleanPhone.length === 10 && cleanPhone.startsWith('0')) {
      cleanPhone = '593' + cleanPhone.slice(1);
    }
    const phoneTail = cleanPhone.slice(-9);

    let targetId = rawStr.includes('@') ? rawStr : `${cleanPhone}@c.us`;
    const candidateIds = [];

    if (instance.provider !== 'meta' && instance.client) {
      if (rawStr.includes('@')) candidateIds.push(rawStr);

      // 1. Buscar si ya existe un chat en vivo (@lid o @c.us) para este número
      try {
        const waChats = await instance.client.getChats();
        const lidIds = (waChats || []).map(c => c?.id?._serialized).filter(id => id && id.endsWith('@lid'));
        const lidToPhone = new Map();
        if (lidIds.length > 0 && typeof instance.client.getContactLidAndPhone === 'function') {
          try {
            const resolved = await instance.client.getContactLidAndPhone(lidIds);
            (resolved || []).forEach(r => {
              if (r?.lid && r?.pn) lidToPhone.set(r.lid, String(r.pn).split('@')[0].replace(/\D/g, ''));
            });
          } catch (_) { }
        }
        const matchedChat = (waChats || []).find(c => {
          const cid = c?.id?._serialized || '';
          if (!cid || cid.endsWith('@g.us') || cid.endsWith('@newsletter') || cid.endsWith('@broadcast')) return false;
          const userDigits = String(c?.id?.user || cid.split('@')[0]).replace(/\D/g, '');
          const resolvedPn = lidToPhone.get(cid) || userDigits;
          return (cleanPhone && (resolvedPn === cleanPhone || userDigits === cleanPhone)) ||
            (phoneTail.length >= 8 && (resolvedPn.endsWith(phoneTail) || userDigits.endsWith(phoneTail)));
        });
        if (matchedChat?.id?._serialized) {
          candidateIds.push(matchedChat.id._serialized);
        }
      } catch (_) { }

      // 2. Resolver LID directo desde el número (evita "No LID for user" en WA Web moderno)
      if (typeof instance.client.getContactLidAndPhone === 'function' && cleanPhone) {
        try {
          const resLid = await instance.client.getContactLidAndPhone([`${cleanPhone}@c.us`]);
          if (resLid?.[0]?.lid) candidateIds.push(resLid[0].lid);
          if (resLid?.[0]?.pn) {
            const pnStr = String(resLid[0].pn);
            candidateIds.push(pnStr.includes('@') ? pnStr : `${pnStr.replace(/\D/g, '')}@c.us`);
          }
        } catch (_) { }
      }

      // 3. Resolver via getNumberId
      if (cleanPhone) {
        try {
          const numId = await instance.client.getNumberId(cleanPhone);
          if (numId?._serialized) candidateIds.push(numId._serialized);
        } catch (_) { }
        candidateIds.push(`${cleanPhone}@c.us`);
      }
    }

    const uniqueTargets = [...new Set(candidateIds.filter(Boolean))];
    if (uniqueTargets.length === 0) uniqueTargets.push(targetId);

    let sentId = `auto_${Date.now()}`;
    if (instance.provider === 'meta') {
      const metaRes = await sendMetaMessage(instance, cleanPhone, text);
      if (metaRes?.messages?.[0]?.id) sentId = metaRes.messages[0].id;
    } else {
      let lastErr = null;
      let sentMsg = null;
      for (const tid of uniqueTargets) {
        try {
          sentMsg = await instance.client.sendMessage(tid, text);
          targetId = tid;
          break;
        } catch (err) {
          lastErr = err;
          logFile(`⚠️ [API WA Auto] Falló envío a ${tid}: ${err.message}`);
        }
      }
      if (!sentMsg) throw lastErr || new Error("No se pudo enviar el mensaje de WhatsApp al destinatario");
      if (sentMsg?.id?._serialized) sentId = sentMsg.id._serialized;
    }

    const msgRecord = {
      id: sentId,
      chat_id: targetId,
      body: text,
      from_me: true,
      timestamp: Math.floor(Date.now() / 1000),
      ack: 1,
      deal_id: dealId || null,
      account_id: accId,
      org_id: org_id || instance.org_id || null
    };
    await supabase.from('whatsapp_messages').upsert(msgRecord, { onConflict: 'id' });
    if (msgRecord.org_id) {
      io.to(`org_${msgRecord.org_id}`).emit('whatsapp_message', { ...msgRecord, accountId: accId, fromMe: true });
    }
    logFile(`✅ [API WA Auto] Enviado a ${targetId} vía ${accId}`);
    res.json({ ok: true, id: sentId, to: targetId, accountId: accId });
  } catch (e) {
    logFile(`❌ [API WA Auto] Error: ${e.message}`);
    res.status(500).json({ ok: false, error: e.message });
  }
});

async function loadAutoRules() {
  try {
    console.log("📡 Conectando a Supabase para cargar reglas...");
    const { data, error } = await supabase.from('whatsapp_automations').select('*');

    if (error) {
      console.error("❌ Error de Supabase al cargar reglas:", error.message, error.hint);
      return;
    }

    console.log(`📊 Consulta exitosa. Filas encontradas: ${data?.length || 0}`);

    if (!data || data.length === 0) {
      console.log("⚠️ No hay reglas en 'whatsapp_automations'. Intentando 'chatbotRules'...");
      const { data: altData } = await supabase.from('chatbotRules').select('*');
      if (altData && altData.length > 0) {
        autoRules = altData.map(r => ({ ...r, keyword: (r.trigger || r.keyword || "").toLowerCase() }));
        console.log(`✅ ${autoRules.length} reglas cargadas desde tabla alternativa.`);
        return;
      }
    }

    // Filtrar las no activas y normalizar keywords
    autoRules = (data || []).filter(r => r.active !== false).map(r => ({
      ...r,
      keyword: (r.keyword || "").toLowerCase()
    }));

    console.log(`🤖 Bot listo: ${autoRules.length} reglas activas cargadas.`);
    if (autoRules.length > 0) {
      console.log("Keywords detectados:", autoRules.map(r => r.keyword).join(", "));
    }
  } catch (err) {
    console.error("Error crítico inicializando reglas:", err.message);
  }
}

loadAutoRules();

io.on('connection', (socket) => {
  console.log('🔌 Nuevo cliente socket conectado:', socket.id);

  // Unirse automáticamente a la sala de la organización desde handshake.query para cero pérdida de mensajes
  const qOrgId = socket.handshake?.query?.org_id;
  if (qOrgId && qOrgId !== 'undefined' && qOrgId !== 'null') {
    socket.join(`org_${qOrgId}`);
    logFile(`👤 [Socket] Auto-unido a sala org_${qOrgId}`);
  }

  // Unirse a la sala de la organización para recibir eventos segmentados
  socket.on('join_org', (orgId) => {
    if (orgId && orgId !== 'undefined' && orgId !== 'null') {
      const cleanOrg = String(orgId).trim();
      if (socket.data?.orgId && socket.data.orgId !== cleanOrg) {
        socket.leave(`org_${socket.data.orgId}`);
      }
      socket.data = { ...(socket.data || {}), orgId: cleanOrg };
      socket.join(`org_${cleanOrg}`);
      logFile(`👤 [Socket] Cliente unido a sala org_${cleanOrg}`);
    }
  });

  // Sincronización instantánea multiusuario de cualquier tabla del CRM (estrictamente aislada a la misma organización)
  socket.on('crm_db_change', (payload) => {
    if (!payload || !payload.table || !payload.action) return;
    const targetOrg = String(payload.org_id || payload.orgId || socket.data?.orgId || '').trim();
    if (!targetOrg || targetOrg === 'undefined' || targetOrg === 'null') return;
    // Enviar al resto de usuarios/dispositivos conectados de la MISMA organización
    socket.to(`org_${targetOrg}`).emit('crm_db_change', {
      ...payload,
      org_id: targetOrg,
      _ts: Date.now()
    });
  });

  // Sincronización instantánea de roles, canales WhatsApp y estado de organizaciones en vivo (estrictamente por sala de org)
  socket.on('crm_user_updated', (payload) => {
    if (!payload) return;
    const targetOrg = payload.org_id || payload.orgId;
    if (targetOrg) io.to(`org_${targetOrg}`).emit('crm_user_updated', payload);
  });

  socket.on('crm_wa_account_updated', (payload) => {
    if (!payload) return;
    const targetOrg = payload.org_id || payload.orgId || payload.account?.org_id;
    if (targetOrg) io.to(`org_${targetOrg}`).emit('crm_wa_account_updated', payload);
  });

  socket.on('crm_org_updated', (payload) => {
    if (!payload?.org?.id) return;
    io.to(`org_${payload.org.id}`).emit('crm_org_updated', payload);
    io.to('org_00000000-0000-0000-0000-000000000001').emit('crm_org_updated', payload);
  });

  // Cierre de sesión global instantáneo en todos los dispositivos conectados del mismo usuario
  socket.on('crm_force_logout', (payload) => {
    if (!payload || (!payload.email && !payload.user_id)) return;
    socket.broadcast.emit('crm_force_logout', {
      email: payload.email || null,
      user_id: payload.user_id || null,
      org_id: payload.org_id || null,
      ts: Date.now()
    });
    logFile(`🔒 [Auth] Cierre de sesión global difundido para ${payload.email || payload.user_id}`);
  });

  // Escuchar actualizaciones de reglas de WhatsApp en tiempo real
  socket.on('whatsapp_update_rules', (data) => {
    if (data && data.rules) {
      autoRules = data.rules.filter(r => r.active !== false).map(r => ({
        ...r,
        keyword: (r.keyword || "").toLowerCase()
      }));
      logFile(`✅ [WhatsApp Bot] Reglas actualizadas en tiempo real: ${autoRules.length} reglas activas.`);
    } else {
      loadAutoRules(); // Fallback si no envían las reglas, recargar de DB
    }
  });

  // Fallback: Disparar workflow manualmente desde el frontend
  socket.on('workflow_trigger', async (data) => {

    const { dealId, etapaId } = data;
    logFile(`🔌 [Socket] Recibido workflow_trigger para deal ${dealId} -> Etapa ${etapaId}`);

    const { data: deal, error: dealErr } = await supabase.from('deals').select('*').eq('id', dealId).single();
    if (!dealErr && deal) {
      const { data: rules, error: rulesErr } = await supabase
        .from('automatizaciones')
        .select('*')
        .eq('etapa_id', etapaId || deal.etapa_id)
        .eq('activo', true);

      if (!rulesErr && rules && rules.length > 0) {
        logFile(`⚙️ [Socket Workflow] ${rules.length} reglas encontradas.`);
        for (const rule of rules) {
          if (evaluateConditions(rule.config || {}, deal)) {
            await executeRuleAction(rule, deal);
          }
        }
      }
    }
  });

  socket.on('get_whatsapp_status', async (data) => {
    const { accountId } = data || {};
    if (!accountId) return;
    const instance = await ensureWhatsAppInstance(accountId);
    if (instance) {
      if (instance.provider === 'meta') {
        if (instance.ready || instance.waReady) {
          socket.emit('whatsapp_ready', {
            accountId,
            numero: instance.numero || instance.meta_phone_id,
            provider: 'meta',
            verifiedName: instance.verified_name || ''
          });
          socket.emit('whatsapp_status', { accountId, ready: true, provider: 'meta', numero: instance.numero });
        } else {
          socket.emit('whatsapp_disconnected', { accountId, error: instance.lastError || 'Token o Phone ID de Meta inválido' });
          socket.emit('whatsapp_status', { accountId, ready: false, provider: 'meta', error: instance.lastError || '' });
        }
        return;
      }
      const numero = instance.client?.info?.wid?.user || null;
      if (instance.waReady || instance.ready) {
        socket.emit('whatsapp_ready', { accountId, numero, provider: 'wwebjs' });
        socket.emit('whatsapp_status', { accountId, ready: true, reconnecting: false, disconnected: false, provider: 'wwebjs', numero });
      } else if (instance.qr) {
        socket.emit('whatsapp_qr', { accountId, qr: instance.qr, raw_qr: instance.raw_qr });
        socket.emit('whatsapp_status', { accountId, ready: false, reconnecting: false, disconnected: true, provider: 'wwebjs' });
      } else {
        socket.emit('whatsapp_status', {
          accountId,
          ready: false,
          reconnecting: Boolean(instance.initializing || !instance.disconnected),
          disconnected: Boolean(instance.disconnected),
          provider: 'wwebjs'
        });
      }
    }
  });

  const canUserAccessWaAccount = async (accountId, userId) => {
    if (!accountId || !userId) return false;
    try {
      const [{ data: accRow }, { data: userRow }] = await Promise.all([
        supabase.from('whatsapp_accounts').select('acceso, user_id, org_id').eq('id', accountId).maybeSingle(),
        supabase.from('usuariosApp').select('role, org_id').eq('id', userId).maybeSingle()
      ]);
      if (!accRow || !userRow) return false;
      // AISLAMIENTO MULTI-TENANT ESTRICTO: nunca cruzar organizaciones
      if (accRow.org_id && userRow.org_id && String(accRow.org_id) !== String(userRow.org_id)) return false;
      if (userRow.role === 'admin') return true;
      if (accRow.acceso === 'todos') return true;
      return Boolean(accRow.user_id && String(accRow.user_id) === String(userId));
    } catch (_) {
      return false;
    }
  };

  socket.on('get_whatsapp_chats', async (data) => {
    const { accountId, userId } = data || {};
    const instance = await ensureWhatsAppInstance(accountId);
    if (!instance || (!instance.waReady && !instance.ready)) return;

    if (!(await canUserAccessWaAccount(accountId, userId))) {
      logFile(`🔒 [WA Privacy] Usuario ${userId} bloqueado de canal personal ${accountId}`);
      socket.emit('whatsapp_access_denied', { accountId });
      socket.emit('whatsapp_chats_list', { accountId, chats: [] });
      return;
    }

    const toUnixSec = (t) => {
      const n = Number(t) || 0;
      if (!n || isNaN(n)) return 0;
      return n > 1e12 ? Math.floor(n / 1000) : Math.floor(n);
    };

    const sortWaChats = (a, b) => {
      const aPin = Number(a.pinTime) || (a.pinned ? 1 : 0);
      const bPin = Number(b.pinTime) || (b.pinned ? 1 : 0);
      if (Boolean(bPin) !== Boolean(aPin)) return bPin ? 1 : -1;
      if (aPin && bPin && aPin !== bPin) return bPin - aPin;
      const tDiff = (toUnixSec(b.timestamp) || 0) - (toUnixSec(a.timestamp) || 0);
      if (tDiff !== 0) return tDiff;
      return (a.waOrder ?? 9999) - (b.waOrder ?? 9999);
    };

    try {
      const cachedList = chatsCache.get(accountId);
      if (cachedList && (Date.now() - cachedList.ts) < 6000) {
        socket.emit('whatsapp_chats_list', { accountId, chats: cachedList.list });
        return;
      }

      if (chatsInFlight.has(accountId)) {
        const list = await chatsInFlight.get(accountId);
        socket.emit('whatsapp_chats_list', { accountId, chats: list });
        return;
      }

      const loadPromise = (async () => {
      const dbChats = new Map();

      // 1. Cargar metadatos y respaldo desde Supabase (ignorando filas stub_ y mensajes vacíos de sistema)
      const { data: msgs } = await supabase
        .from('whatsapp_messages')
        .select('id, chat_id, body, timestamp, contact_name, contact_number, has_media')
        .eq('account_id', accountId)
        .order('timestamp', { ascending: false })
        .limit(400);

      const myWid = instance.client?.info?.wid?._serialized || '';
      const myUser = instance.client?.info?.wid?.user || '';
      const isAllowedChat = (cid) => {
        if (!cid) return false;
        if (cid === 'status@broadcast') return false;
        if (cid.endsWith('@newsletter') || cid.endsWith('@broadcast')) return false;
        if (myWid && cid === myWid) return false;
        if (myUser && cid.split('@')[0] === myUser) return false;
        return true;
      };

      if (msgs && msgs.length > 0) {
        msgs.forEach(m => {
          if (!isAllowedChat(m.chat_id)) return;
          const isStub = String(m.id || '').startsWith('stub_');
          const hasRealContent = Boolean((m.body && String(m.body).trim()) || m.has_media);
          const ts = (isStub || !hasRealContent) ? 0 : toUnixSec(m.timestamp);
          const rawCid = String(m.chat_id).split('@')[0].replace(/\D/g, '');
          const savedNum = String(m.contact_number || '').replace(/\D/g, '');
          const isRealSaved = m.chat_id.endsWith('@c.us')
            ? rawCid
            : (savedNum && savedNum !== rawCid ? savedNum : '');

          const prev = dbChats.get(m.chat_id);
          if (!prev) {
            dbChats.set(m.chat_id, {
              id: { _serialized: m.chat_id, user: rawCid },
              phone: isRealSaved,
              name: m.contact_name || isRealSaved || rawCid,
              timestamp: ts,
              pinned: false,
              pinTime: 0,
              lastMessage: { body: m.body || "" }
            });
          } else {
            if (!prev.phone && isRealSaved) prev.phone = isRealSaved;
            if (!prev.name && m.contact_name) prev.name = m.contact_name;
            if (ts > (prev.timestamp || 0)) {
              prev.timestamp = ts;
              if (m.body) prev.lastMessage = { body: m.body };
            }
          }
        });
      }

      // 2. Leer DIRECTAMENTE la colección nativa WAWebCollections.Chat de WhatsApp Web (orden idéntico al teléfono: pinTime + último mensaje REAL sin e2e_notification + sin archivados)
      let finalChats = null;
      if (instance.client?.pupPage) {
        try {
          const nativeChats = await instance.client.pupPage.evaluate(() => {
            try {
              const cols = window.require && window.require('WAWebCollections');
              const chatCol = cols && cols.Chat;
              if (!chatCol) return null;
              if (typeof chatCol.sort === 'function') {
                try { chatCol.sort(); } catch (_) { }
              }
              const models = chatCol.getModelsArray ? chatCol.getModelsArray() : [];
              const SKIP_TYPES = {
                e2e_notification: 1, notification_template: 1, protocol: 1,
                ciphertext: 1, gp2: 1, broadcast_notification: 1, unknown: 1, call_log: 1
              };

              const meWid = (window.Store?.User?.getMaybeMeUser?.()?._serialized) || '';
              const out = [];
              for (let idx = 0; idx < models.length; idx++) {
                const c = models[idx];
                const cid = c?.id?._serialized || '';
                if (!cid || cid === 'status@broadcast' || cid.endsWith('@newsletter') || cid.endsWith('@broadcast')) continue;
                if (meWid && cid === meWid) continue;
                if (c.archive) continue;

                // Buscar el último mensaje REAL (evitando e2e_notification al vincular dispositivo)
                let lastReal = null;
                try {
                  const arr = c.msgs?.getModelsArray ? c.msgs.getModelsArray() : [];
                  for (let j = arr.length - 1; j >= 0; j--) {
                    const m = arr[j];
                    if (!m) continue;
                    const mt = String(m.type || '').toLowerCase();
                    if (SKIP_TYPES[mt]) continue;
                    if (!m.body && !m.mimetype && mt === 'chat') continue;
                    lastReal = m;
                    break;
                  }
                } catch (_) { }

                const pinTime = Number(c.pin) || 0;
                const realTs = Number(lastReal?.t || c.t || 0);
                if (!pinTime && !realTs) continue;

                const isMedia = Boolean(lastReal?.mimetype || ['image', 'video', 'ptt', 'audio', 'document', 'sticker'].includes(lastReal?.type));
                const body = lastReal?.body || (isMedia ? (lastReal?.type === 'ptt' || lastReal?.type === 'audio' ? '🎤 Mensaje de voz' : lastReal?.type === 'image' ? '📷 Imagen' : lastReal?.type === 'video' ? '🎥 Video' : lastReal?.type === 'document' ? '📄 Documento' : '📎 Archivo multimedia') : '');
                const name = c.formattedTitle || c.name || c.contact?.name || c.contact?.pushname || c.id?.user || cid.split('@')[0];
                const contactPhone = c.id?._serialized?.endsWith('@c.us')
                  ? String(c.id.user || '')
                  : String(c.contact?.phoneNumber?.user || '');

                out.push({
                  cid,
                  user: String(c.id?.user || cid.split('@')[0]),
                  name: String(name || ''),
                  phone: contactPhone.replace(/\D/g, ''),
                  pinned: Boolean(pinTime),
                  pinTime,
                  timestamp: realTs,
                  unreadCount: Number(c.unreadCount) || 0,
                  body: String(body || ''),
                  waOrder: idx
                });
              }
              return out;
            } catch (e) {
              return null;
            }
          });

          if (Array.isArray(nativeChats) && nativeChats.length > 0) {
            const ranked = nativeChats
              .filter(item => isAllowedChat(item.cid))
              .sort((a, b) => {
                if (Boolean(b.pinTime) !== Boolean(a.pinTime)) return b.pinTime ? 1 : -1;
                if (a.pinTime && b.pinTime && a.pinTime !== b.pinTime) return b.pinTime - a.pinTime;
                if (b.timestamp !== a.timestamp) return b.timestamp - a.timestamp;
                return a.waOrder - b.waOrder;
              })
              .slice(0, 80);

            // Resolver teléfonos faltantes para chats @lid
            const lidMap = new Map();
            const needLid = ranked.filter(x => x.cid.endsWith('@lid') && !x.phone).map(x => x.cid);
            if (needLid.length > 0 && typeof instance.client.getContactLidAndPhone === 'function') {
              try {
                const resolved = await instance.client.getContactLidAndPhone(needLid);
                (resolved || []).forEach((r, idx) => {
                  const cleanPn = String(r?.pn || '').split('@')[0].replace(/\D/g, '');
                  const origLid = r?.lid || needLid[idx];
                  const lidDigits = String(origLid || '').split('@')[0].replace(/\D/g, '');
                  if (cleanPn && cleanPn !== lidDigits) {
                    if (origLid) lidMap.set(origLid, cleanPn);
                    if (needLid[idx]) lidMap.set(needLid[idx], cleanPn);
                  }
                });
              } catch (_) { }
            }

            finalChats = ranked.map((item, idx) => {
              const dbInfo = dbChats.get(item.cid);
              const lidDigits = item.user.replace(/\D/g, '');
              let realPhone = item.phone || lidMap.get(item.cid) || dbInfo?.phone || '';
              if (item.cid.endsWith('@lid') && realPhone === lidDigits) realPhone = '';
              return {
                id: { _serialized: item.cid, user: item.user },
                phone: realPhone,
                name: item.name || dbInfo?.name || item.user,
                pinned: item.pinned,
                pinTime: item.pinTime,
                waOrder: idx,
                timestamp: item.timestamp,
                unreadCount: item.unreadCount,
                lastMessage: { body: item.body || dbInfo?.lastMessage?.body || "" }
              };
            });

            logFile(`📋 [WA Native Chats] ${accountId}: ${finalChats.length} chats (top 3: ${finalChats.slice(0, 3).map(x => `${x.name}${x.pinned ? '[PIN]' : ''}@${x.timestamp}`).join(', ')})`);
          }
        } catch (natErr) {
          logFile(`⚠️ [WA Native GetChats] ${accountId}: ${natErr.message}`);
        }
      }

      // 3. Fallback con client.getChats() si pupPage no devolvió lista nativa (solo WWebJS)
      if (!finalChats && instance.provider !== 'meta' && instance.client && typeof instance.client.getChats === 'function') {
        try {
          const waChats = await instance.client.getChats();
          const rankedChats = (waChats || [])
            .filter(c => c && !c.archived && isAllowedChat(c?.id?._serialized))
            .map((c, idx) => {
              const cid = c.id._serialized;
              const ts = Math.max(toUnixSec(c.timestamp), toUnixSec(c.lastMessage?.timestamp));
              return { c, cid, pinned: Boolean(c.pinned), pinTime: c.pinned ? 1 : 0, ts, idx };
            })
            .filter(item => item.pinned || item.ts > 0)
            .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.ts - a.ts)
            .slice(0, 80);

          finalChats = rankedChats.map(({ c, cid, pinned, pinTime, ts }, idx) => {
            const dbInfo = dbChats.get(cid);
            const lidDigits = String(c.id.user || cid.split('@')[0]).replace(/\D/g, '');
            const realPhone = cid.endsWith('@c.us') ? lidDigits : (dbInfo?.phone || '');
            return {
              id: { _serialized: cid, user: c.id.user || cid.split('@')[0] },
              phone: realPhone,
              name: c.name || dbInfo?.name || c.id.user || cid.split('@')[0],
              pinned,
              pinTime,
              waOrder: idx,
              timestamp: ts > 0 ? ts : (dbInfo?.timestamp || 0),
              unreadCount: c.unreadCount || 0,
              lastMessage: { body: c.lastMessage?.body || dbInfo?.lastMessage?.body || "" }
            };
          }).sort(sortWaChats);
        } catch (waErr) {
          logFile(`⚠️ [WA Live GetChats] ${accountId}: ${waErr.message}`);
        }
      }

      const list = finalChats || Array.from(dbChats.values()).filter(c => c.timestamp > 0).sort(sortWaChats);
      chatsCache.set(accountId, { ts: Date.now(), list });
      return list;
      })();

      chatsInFlight.set(accountId, loadPromise);
      try {
        const list = await loadPromise;
        socket.emit('whatsapp_chats_list', { accountId, chats: list });
      } finally {
        chatsInFlight.delete(accountId);
      }
    } catch (e) {
      logFile(`❌ [WA GetChats Error] ${accountId}: ${e.message}`);
      socket.emit('whatsapp_chats_list', { accountId, chats: [] });
    }
  });

  socket.on('whatsapp_resolve_phone', async (data) => {
    const { accountId, chatId } = data || {};
    const instance = whatsappInstances[accountId];
    if (!instance || instance.provider === 'meta' || !instance.client || !chatId) return;
    try {
      const lidDigits = String(chatId).split('@')[0].replace(/\D/g, '');
      let realPhone = '';
      if (chatId.endsWith('@c.us')) {
        realPhone = lidDigits;
      } else {
        if (typeof instance.client.getContactLidAndPhone === 'function') {
          const res = await instance.client.getContactLidAndPhone([chatId]);
          const cand = String(res?.[0]?.pn || '').split('@')[0].replace(/\D/g, '');
          if (cand && cand !== lidDigits) realPhone = cand;
        }
        if (!realPhone) {
          const ct = await instance.client.getContactById(chatId);
          const num = String(ct?.number || '').replace(/\D/g, '');
          if (num && num !== lidDigits) realPhone = num;
          else if (typeof ct?.getFormattedNumber === 'function') {
            const fmt = String(await ct.getFormattedNumber()).replace(/\D/g, '');
            if (fmt && fmt !== lidDigits) realPhone = fmt;
          }
        }
      }
      if (realPhone) {
        if (chatId.endsWith('@lid')) {
          supabase.from('whatsapp_messages')
            .update({ contact_number: realPhone })
            .eq('chat_id', chatId)
            .eq('account_id', accountId)
            .then(() => { }).catch(() => { });
        }
        socket.emit('whatsapp_phone_resolved', { accountId, chatId, phone: realPhone });
      }
    } catch (e) {
      logFile(`⚠️ [WA ResolvePhone] ${chatId}: ${e.message}`);
    }
  });


  socket.on('whatsapp_get_avatar', async (data) => {
    const { accountId, chatId } = data || {};
    const instance = whatsappInstances[accountId];
    if (!instance || instance.provider === 'meta' || !instance.client || typeof instance.client.getProfilePicUrl !== 'function') return;
    try {
      const url = await instance.client.getProfilePicUrl(chatId);
      if (url) socket.emit('whatsapp_avatar_res', { accountId, id: chatId, url });
    } catch (e) { }
  });

  socket.on('whatsapp_get_chat', async (data) => {
    const { accountId, chatId, userId } = data || {};
    const instance = await ensureWhatsAppInstance(accountId);
    if (!instance) return;
    if (!(await canUserAccessWaAccount(accountId, userId))) {
      socket.emit('whatsapp_chat_history', { accountId, chatId, messages: [] });
      return;
    }
    const histKey = `${accountId}:${chatId}`;
    try {
      if (chatHistoryInFlight.has(histKey)) {
        const shared = await chatHistoryInFlight.get(histKey);
        socket.emit('whatsapp_chat_history', { accountId, chatId, messages: shared });
        return;
      }

      const histPromise = (async () => {
      const { data: dbMsgs } = await supabase
        .from('whatsapp_messages')
        .select('*')
        .eq('chat_id', chatId)
        .eq('account_id', accountId)
        .order('timestamp', { ascending: true })
        .limit(80);

      const merged = new Map();
      (dbMsgs || [])
        .filter(m => !String(m.id || '').startsWith('stub_') && (m.body || m.has_media || m.media_url || m.mediaData))
        .forEach(m => {
          const cached = mediaCache.get(m.id);
          merged.set(m.id, cached ? { ...m, hasMedia: true, mediaData: cached.mediaData, mimeType: cached.mimeType, fileName: cached.fileName, type: cached.type } : { ...m, hasMedia: !!(m.has_media || m.hasMedia || m.mediaData) });
        });

      // Traer los últimos 25 mensajes en vivo desde WhatsApp Web (solo WWebJS) con tope de memoria seguro
      if (instance.provider !== 'meta' && instance.client && typeof instance.client.getChatById === 'function' && (instance.ready || instance.waReady)) {
        try {
          const chat = await instance.client.getChatById(chatId);
          const waMsgs = await chat.fetchMessages({ limit: 25 });
          let downloadedInBatch = 0;
          for (const m of (waMsgs || [])) {
            const id = m.id?._serialized || `wa_${m.timestamp}_${Math.random().toString(36).slice(2, 7)}`;
            const existing = merged.get(id);
            let mediaObj = existing?.mediaData ? { mediaData: existing.mediaData, mimeType: existing.mimeType, fileName: existing.fileName, type: existing.type } : mediaCache.get(id);

            if (!mediaObj && downloadedInBatch < 8 && m.hasMedia && ['ptt', 'audio', 'image', 'video', 'sticker', 'document'].includes(m.type)) {
              try {
                const media = await m.downloadMedia();
                if (media && media.data && media.data.length < 8 * 1024 * 1024) {
                  const mediaMime = media.mimetype || (m.type === 'document' ? 'application/pdf' : m.type === 'video' ? 'video/mp4' : m.type === 'image' || m.type === 'sticker' ? 'image/jpeg' : 'audio/ogg; codecs=opus');
                  const mediaDataUrl = `data:${mediaMime};base64,${media.data}`;
                  const mediaFilename = media.filename || (m.type === 'document' ? (m.body || 'documento.pdf') : m.type === 'video' ? 'video.mp4' : m.type === 'image' ? 'imagen.jpg' : 'audio.mp3');
                  mediaObj = { mediaData: mediaDataUrl, mimeType: mediaMime, fileName: mediaFilename, type: m.type };
                  cacheMedia(id, mediaObj);
                  downloadedInBatch++;
                }
              } catch (e) { }
            }

            if (existing) {
              merged.set(id, {
                ...existing,
                hasMedia: !!(existing.hasMedia || m.hasMedia || mediaObj),
                type: existing.type || m.type || 'chat',
                ...(mediaObj ? { mediaData: mediaObj.mediaData, mimeType: mediaObj.mimeType, fileName: mediaObj.fileName, type: mediaObj.type || existing.type || m.type } : {})
              });
            } else {
              merged.set(id, {
                id,
                chat_id: chatId,
                body: m.body || (m.hasMedia && !mediaObj ? (m.type === 'ptt' || m.type === 'audio' ? '🎤 Audio' : m.type === 'video' ? '🎬 Video' : m.type === 'image' ? '🖼️ Imagen' : '📎 Archivo multimedia') : ''),
                from_me: !!m.fromMe,
                timestamp: m.timestamp || Math.floor(Date.now() / 1000),
                ack: m.ack || 1,
                has_media: !!m.hasMedia,
                hasMedia: !!m.hasMedia,
                type: m.type || 'chat',
                mediaData: mediaObj?.mediaData || null,
                mimeType: mediaObj?.mimeType || null,
                fileName: mediaObj?.fileName || null,
                account_id: accountId
              });
            }
          }
        } catch (waErr) {
          logFile(`⚠️ [WA Live GetChat] ${accountId} (${chatId}): ${waErr.message}`);
        }
      }

      return Array.from(merged.values()).sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0));
      })();

      chatHistoryInFlight.set(histKey, histPromise);
      try {
        const resultMsgs = await histPromise;
        socket.emit('whatsapp_chat_history', { accountId, chatId, messages: resultMsgs });
      } finally {
        chatHistoryInFlight.delete(histKey);
      }
    } catch (e) {
      logFile(`❌ [WA GetChat Error] ${accountId}: ${e.message}`);
      socket.emit('whatsapp_chat_history', { accountId, chatId, messages: [] });
    }
  });


  socket.on('whatsapp_send_message', async (data) => {
    const { accountId, to, text, clientId, org_id, userId } = data || {};
    const instance = await ensureWhatsAppInstance(accountId);
    if (!instance || (!instance.ready && !instance.waReady)) {
      const reason = instance?.lastError || 'El canal de WhatsApp aún no está conectado.';
      logFile(`⚠️ [WA Send] Ignorado para ${accountId}: ${reason}`);
      socket.emit('whatsapp_send_error', { accountId, chatId: to, clientId, error: reason });
      return;
    }
    if (!(await canUserAccessWaAccount(accountId, userId))) {
      logFile(`🔒 [WA Send Blocked] Usuario ${userId} sin acceso a canal privado ${accountId}`);
      socket.emit('whatsapp_send_error', { accountId, chatId: to, clientId, error: 'No tienes permiso para enviar mensajes desde este canal.' });
      return;
    }

    const outMsgId = `out_${Date.now()}_${Math.random().toString(36).substring(7)}`;
    try {
      const activeDealId = data.dealId || await getActiveDealId(to);
      const cleanToNum = String(to || '').split('@')[0].replace(/\D/g, '');
      const normalizedChatId = String(to || '').includes('@') ? to : `${cleanToNum}@c.us`;
      const tsNow = Math.floor(Date.now() / 1000);
      const msgOut = {
        id: outMsgId,
        chat_id: normalizedChatId,
        body: text,
        from_me: true,
        timestamp: tsNow,
        ack: 0, // 0 = Pendiente (Relojito)
        deal_id: activeDealId || null,
        account_id: accountId,
        contact_number: cleanToNum || null
      };

      // Guardar inmediatamente para que no desaparezca al refrescar
      socket.emit('whatsapp_message', { ...msgOut, accountId, chatId: normalizedChatId, fromMe: true, clientId });
      await supabase.from('whatsapp_messages').upsert({ ...msgOut, org_id: org_id || instance.orgId }, { onConflict: 'id' });

      // Ahora enviarlo (Meta Cloud API o WhatsApp Web)
      let sentMsg;
      if (instance.provider === 'meta') {
        const metaRes = await sendMetaMessage(instance, normalizedChatId, text);
        const realMetaId = metaRes?.messages?.[0]?.id || outMsgId;
        await supabase.from('whatsapp_messages').update({ id: realMetaId, ack: 1 }).eq('id', outMsgId);
        const ackPayload = { id: realMetaId, oldId: outMsgId, clientId, chat_id: normalizedChatId, ack: 1, accountId };
        if (instance.orgId) io.to(`org_${instance.orgId}`).emit('whatsapp_message_ack', ackPayload);
        else socket.emit('whatsapp_message_ack', ackPayload);
      } else {
        sentMsg = await instance.client.sendMessage(normalizedChatId, text);
        if (sentMsg?.id?._serialized) {
          const finalAck = Math.max(1, Number(sentMsg.ack) || 1);
          await supabase.from('whatsapp_messages').update({ id: sentMsg.id._serialized, ack: finalAck }).eq('id', outMsgId);
          socket.emit('whatsapp_message_ack', { id: sentMsg.id._serialized, oldId: outMsgId, clientId, chat_id: normalizedChatId, ack: finalAck, accountId });
        }
      }
    } catch (e) {
      logFile(`❌ [WA Send Error] ${accountId}: ${e.message}`);
      await supabase.from('whatsapp_messages').delete().eq('id', outMsgId).then(() => { }).catch(() => { });
      socket.emit('whatsapp_send_error', {
        accountId,
        chatId: to,
        clientId,
        id: outMsgId,
        error: e.message || 'No se pudo enviar el mensaje de WhatsApp.'
      });
    }
  });

  socket.on('whatsapp_send_media', async (data) => {
    const { accountId, to, mediaData, fileName, caption, clientId, org_id, isVoice, userId } = data || {};
    const instance = await ensureWhatsAppInstance(accountId);
    if (!instance || (!instance.ready && !instance.waReady)) {
      const reason = instance?.lastError || 'El canal de WhatsApp aún no está conectado.';
      logFile(`⚠️ [WA SendMedia] Ignorado para ${accountId}: ${reason}`);
      socket.emit('whatsapp_send_error', { accountId, chatId: to, clientId, error: reason });
      return;
    }
    if (!(await canUserAccessWaAccount(accountId, userId))) {
      logFile(`🔒 [WA SendMedia Blocked] Usuario ${userId} sin acceso a canal privado ${accountId}`);
      socket.emit('whatsapp_send_error', { accountId, chatId: to, clientId, error: 'No tienes permiso para enviar archivos desde este canal.' });
      return;
    }

    try {
      const matches = mediaData.match(/^data:(.+?);base64,(.+)$/);
      if (!matches) throw new Error('Formato base64 inválido');
      let finalMime = matches[1];
      let finalB64 = matches[2];
      let finalName = fileName || (isVoice ? 'nota_de_voz.ogg' : 'archivo');

      // Convertir notas de voz a MP3 estándar (100% compatible y reproducible en WhatsApp iOS, Android, Web y Meta Cloud API)
      if (isVoice) {
        try {
          const { execFileSync } = require('child_process');
          const os = require('os');
          const extIn = finalMime.includes('ogg') ? 'ogg' : finalMime.includes('mp4') ? 'm4a' : 'webm';
          const tmpIn = path.join(os.tmpdir(), `wa_in_${Date.now()}.${extIn}`);
          const tmpOut = path.join(os.tmpdir(), `wa_out_${Date.now()}.mp3`);
          fs.writeFileSync(tmpIn, Buffer.from(finalB64, 'base64'));
          execFileSync('ffmpeg', [
            '-y',
            '-i', tmpIn,
            '-vn',
            '-ac', '1',
            '-ar', '44100',
            '-c:a', 'libmp3lame',
            '-b:a', '64k',
            tmpOut
          ], { stdio: 'pipe' });
          const outBuf = fs.readFileSync(tmpOut);
          finalB64 = outBuf.toString('base64');
          finalMime = 'audio/mpeg';
          finalName = `audio_${Date.now()}.mp3`;
          logFile(`🎤 [WA Voice] Convertido a MP3 compatible iOS/Android (${outBuf.length} bytes)`);
          try { fs.unlinkSync(tmpIn); fs.unlinkSync(tmpOut); } catch (_) { }
        } catch (ffErr) {
          logFile(`❌ [WA Voice ffmpeg Error]: ${ffErr.stderr?.toString() || ffErr.message}`);
        }
      }

      const cleanToNum = String(to || '').split('@')[0].replace(/\D/g, '');
      const normalizedChatId = String(to || '').includes('@') ? to : `${cleanToNum}@c.us`;
      const activeDealId = await getActiveDealId(normalizedChatId);
      const sentType = isVoice ? 'audio' : finalMime.startsWith('video/') ? 'video' : finalMime.startsWith('image/') ? 'image' : 'document';
      const sentDataUrl = `data:${finalMime};base64,${finalB64}`;

      let finalId;
      let finalTs = Math.floor(Date.now() / 1000);
      let finalAck = 1;
      let finalBody = caption || '';

      if (instance.provider === 'meta') {
        const metaRes = await sendMetaMedia(instance, normalizedChatId, Buffer.from(finalB64, 'base64'), finalMime, finalName, caption || '', Boolean(isVoice));
        finalId = metaRes?.messages?.[0]?.id || `meta_media_${Date.now()}`;
      } else {
        const media = new MessageMedia(finalMime, finalB64, finalName);
        const sendOptions = isVoice
          ? { sendAudioAsVoice: false, sendMediaAsDocument: false }
          : { caption: caption || "", sendMediaAsDocument: !finalMime.startsWith('image/') && !finalMime.startsWith('audio/') && !finalMime.startsWith('video/') };
        const sentMsg = await instance.client.sendMessage(normalizedChatId, media, sendOptions);
        finalId = sentMsg.id._serialized;
        finalTs = sentMsg.timestamp || finalTs;
        finalAck = Math.max(1, Number(sentMsg.ack) || 1);
        finalBody = sentMsg.body || caption || '';
      }

      cacheMedia(finalId, { mediaData: sentDataUrl, mimeType: finalMime, fileName: finalName, type: sentType });

      const msgOut = {
        id: finalId,
        chat_id: normalizedChatId,
        body: finalBody,
        from_me: true,
        timestamp: finalTs,
        ack: finalAck,
        has_media: true,
        file_name: finalName,
        mime_type: finalMime,
        deal_id: activeDealId || null,
        account_id: accountId,
        contact_number: cleanToNum || null
      };
      socket.emit('whatsapp_message', {
        ...msgOut,
        accountId,
        chatId: normalizedChatId,
        fromMe: true,
        clientId,
        hasMedia: true,
        type: sentType,
        mediaData: sentDataUrl,
        mimeType: finalMime,
        fileName: finalName
      });
      await supabase.from('whatsapp_messages').upsert({ ...msgOut, org_id: org_id || instance.orgId }, { onConflict: 'id' });
    } catch (e) {
      logFile(`❌ [WA Media Error] ${accountId}: ${e.message}`);
      socket.emit('whatsapp_send_error', {
        accountId,
        chatId: to,
        clientId,
        error: e.message || 'No se pudo enviar el archivo por WhatsApp.'
      });
    }
  });


  socket.on('whatsapp_update_rules', (rules) => {
    console.log(`🔄 Sincronización: Recibidas ${rules?.length || 0} reglas del frontend.`);
    if (Array.isArray(rules)) {
      autoRules = rules;
      console.log("Keywords sincronizados:", autoRules.map(r => r.keyword).join(", "));
    }
  });

  socket.on('whatsapp_logout', async (data) => {
    const { accountId } = data || {};
    const instance = whatsappInstances[accountId];
    if (!instance) return;

    logFile(`🚩 [WA] Solicitud de cierre de sesión para ${accountId}`);
    try {
      if (instance.provider !== 'meta' && instance.client) {
        try { await instance.client.logout(); } catch (_) { }
        try { await instance.client.destroy(); } catch (_) { }
      }
      delete whatsappInstances[accountId];
      // Actualizar DB
      await supabase.from('whatsapp_accounts').update({ estado: 'desconectado', numero: null }).eq('id', accountId);
      socket.emit('whatsapp_disconnected', { accountId });
    } catch (e) {
      logFile(`❌ [WA Logout Error] ${accountId}: ${e.message}`);
    }
  });

  socket.on('init_whatsapp_account', async (data) => {
    const { accountId, force = false } = data || {};
    // Buscar la cuenta en BD para pasar el objeto completo
    const { data: acc } = await supabase.from('whatsapp_accounts').select('*').eq('id', accountId).maybeSingle();
    if (acc) {
      const inst = await initWhatsAppAccount(acc, Boolean(force || acc.provider === 'meta'));
      if (acc.provider === 'meta') {
        if (inst?.ready) {
          socket.emit('whatsapp_ready', { accountId, numero: inst.numero, provider: 'meta', verifiedName: inst.verified_name || '' });
        } else {
          socket.emit('whatsapp_disconnected', { accountId, error: inst?.lastError || 'No se pudo verificar el canal Meta' });
        }
      }
    } else {
      logFile(`❌ [WA] No se encontro la cuenta ${accountId} en la BD para inicializarla.`);
    }
  });

  socket.on('disconnect', () => {
    console.log('Cliente Web CRM desconectado');
  });
});


// (Eliminamos los antiguos listeners globales fuera del socket)


// Función para obtener el Deal ID activo de un contacto
async function getActiveDealId(chatId) {
  try {
    const phone = chatId.split('@')[0];

    // 1. Buscar contacto
    const { data: contacto } = await supabase.from('contactos').select('id').eq('telefono', phone).maybeSingle();
    if (!contacto) return null;

    // 2. Buscar Deal más reciente que NO sea Ganado ni Perdido
    // Para simplificar, buscamos deals asociados al contacto
    const { data: deal } = await supabase
      .from('deals')
      .select('id, etapa_id')
      .eq('contacto_id', contacto.id)
      .order('creado', { ascending: false })
      .limit(1)
      .maybeSingle();

    return deal?.id || null;
  } catch (e) {
    console.error("Error obteniendo Deal ID activo:", e.message);
    return null;
  }
}

// Desactivado auto-creación masiva de leads por WhatsApp: los contactos/leads se vinculan manualmente desde el CRM
async function handleAutoLead(msg) {
  return null;
}

// Función para obtener respuesta de AI (Gemini)
async function getAIResponse(userText, isRawPrompt = false) {
  if (!GEMINI_API_KEY) return null;
  try {
    const prompt = isRawPrompt ? userText : `Eres un asistente de ventas de ENSING CRM. Responde de forma amable, profesional y concisa. Cliente dice: "${userText}"`;
    // Usamos gemini-1.5-flash que es más estable y tiene límites más altos en nivel gratuito
    const response = await axios.post(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${GEMINI_API_KEY}`, {
      contents: [{ parts: [{ text: prompt }] }]
    });
    return response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
  } catch (e) {
    if (e.response?.status === 429) {
      console.error("⚠️ Gemini: Límite de cuota excedido (Rate Limit).");
    } else {
      console.error("Error en Gemini AI:", e.message);
    }
    return null;
  }
}

// Función para obtener respuesta de OpenAI (ChatGPT)
async function getGPTResponse(prompt, model = "gpt-4o-mini") {
  if (!OPENAI_API_KEY) return null;
  try {
    const response = await axios.post('https://api.openai.com/v1/chat/completions', {
      model: model,
      messages: [{ role: "user", content: prompt }],
      temperature: 0.7
    }, {
      headers: {
        'Authorization': `Bearer ${OPENAI_API_KEY}`,
        'Content-Type': 'application/json'
      }
    });
    return response.data?.choices?.[0]?.message?.content;
  } catch (e) {
    console.error("Error en OpenAI AI:", e.response?.data?.error?.message || e.message);
    return null;
  }
}

// Motor de AI Unificado (Detecta mejor proveedor disponible)
async function getUnifiedAIResponse(userText, isRawPrompt = false) {
  const prompt = isRawPrompt ? userText : `Eres un asistente de ventas de ENSING CRM. Responde de forma amable, profesional y concisa. Cliente dice: "${userText}"`;

  // 1. Prioridad: OpenAI
  if (OPENAI_API_KEY) {
    const res = await getGPTResponse(prompt);
    if (res) return res;
  }

  // 2. Fallback: Gemini
  if (GEMINI_API_KEY) {
    const res = await getAIResponse(userText, isRawPrompt);
    if (res) return res;
  }

  return null;
}

// Función para transcribir audios con Gemini
async function transcribeAudio(media) {
  if (!GEMINI_API_KEY || !media) return null;
  try {
    console.log(`🎙️ Transcribiendo audio (${media.mimetype})...`);

    // Preparar el cuerpo para Gemini multimodal
    const response = await axios.post(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${GEMINI_API_KEY}`, {
      contents: [{
        parts: [
          { text: "Eres un transcriptor preciso. Transcribe exactamente lo que se dice en este audio de WhatsApp. Si no hay voz inteligible, responde '[No se detectó voz clara]'." },
          { inline_data: { mime_type: media.mimetype, data: media.data } }
        ]
      }]
    });

    const transcription = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
    console.log(`✅ Transcripción: ${transcription}`);
    return transcription;
  } catch (e) {
    console.error("Error transcribiendo con Gemini:", e.message);
    return "[Error en transcripción automática]";
  }
}

// Función para sugerir tareas automáticamente basado en el chat
async function suggestCRMTask(chatId, messageText) {
  if (!GEMINI_API_KEY && !OPENAI_API_KEY) return;
  try {
    const prompt = `
      Analiza este mensaje de un chat de ventas y determina si implica una TAREA o COMPROMISO a futuro (ej: llamar, enviar info, revisar presupuesto).
      Mensaje: "${messageText}"
      
      Si hay un compromiso, responde ÚNICAMENTE un objeto JSON con este formato:
      {"tarea": "Título breve de la tarea", "dias": número_de_dias_en_el_futuro}
      Si NO hay compromiso claro, responde: null
    `;

    let aiText = "";
    if (OPENAI_API_KEY) {
      aiText = await getGPTResponse(prompt);
    } else {
      const response = await axios.post(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${GEMINI_API_KEY}`, {
        contents: [{ parts: [{ text: prompt }] }]
      });
      aiText = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
    }
    if (!aiText || aiText.trim() === 'null') return;

    const data = JSON.parse(aiText.match(/\{.*\}/s)?.[0] || 'null');
    if (data && data.tarea) {
      // 1. Buscar contacto vinculado
      const phone = chatId.split('@')[0];
      const { data: contacto } = await supabase.from('contactos').select('id, nombre').eq('telefono', phone).maybeSingle();

      if (contacto) {
        const deadline = new Date();
        deadline.setDate(deadline.getDate() + (data.dias || 1));

        const nuevaTarea = {
          id: `task_ai_${Date.now()}`,
          titulo: data.tarea,
          contactoId: contacto.id,
          prioridad: 'media',
          estado: 'pendiente',
          asignado: 'Sistema (AI)',
          vencimiento: deadline.toISOString().split('T')[0],
          descripcion: `Sugerida automáticamente por IA basado en el chat con ${contacto.nombre}`
        };

        await supabase.from('tareas').insert(nuevaTarea);
        console.log(`📌 Tarea AI creada: ${data.tarea} para el ${nuevaTarea.vencimiento}`);
      }
    }
  } catch (e) {
    console.error("Error sugiriendo tarea con AI:", e.message);
  }
}

// ENDPOINT: Análisis de Negocio Proactivo
app.post('/ai/analyze', async (req, res) => {
  if (!GEMINI_API_KEY && !OPENAI_API_KEY) {
    return res.status(500).json({ error: "No hay API Key de AI (Gemini u OpenAI) configurada." });
  }

  try {
    const { deals, contactos, actividades, tareas } = req.body;

    const prompt = `
      Eres un experto analista de ventas y estrategia de negocios para el CRM "ENSING". 
      Analiza los siguientes datos y genera un reporte PROACTIVO y MOTIVADOR para el usuario.
      
      DATOS:
      - Oportunidades: ${JSON.stringify(deals?.slice(0, 15))}
      - Contactos Recientes: ${JSON.stringify(contactos?.slice(0, 5))}
      - Actividades/Tareas: ${JSON.stringify(tareas?.slice(0, 10))}
      
      INSTRUCCIONES:
      1. Identifica los 3 deals más importantes que se deben cerrar esta semana.
      2. Detecta si hay clientes "atascados" (sin actividad reciente).
      3. Da un consejo estratégico para mejorar la conversión.
      4. Estima el revenue potencial para el periodo.
      
      FORMATO: Responde en Markdown elegante, usa emojis, negritas y listas. Sé breve pero impactante.
    `;

    let analysis = "";
    if (OPENAI_API_KEY) {
      analysis = await getGPTResponse(prompt, "gpt-4o");
    } else {
      const response = await axios.post(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${GEMINI_API_KEY}`, {
        contents: [{ parts: [{ text: prompt }] }]
      });
      analysis = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
    }

    res.json({ analysis });
  } catch (e) {
    const errorMsg = e.response?.data?.error?.message || e.message || "Error desconocido en el servidor AI";
    console.error("❌ Error en /ai/analyze:", errorMsg);
    res.status(500).json({ error: `Error procesando el análisis: ${errorMsg}` });
  }
});

// Caché ligera para Bot de Menú y Horario (sin IA) almacenado en landing_pages (config.__type = 'wa_bot_cfg')
const waMenuBotCache = new Map(); // orgId -> { ts, cfg }
const waBotCooldownMap = new Map(); // key -> ts

async function getMenuBotConfig(orgId) {
  if (!orgId) return null;
  const cached = waMenuBotCache.get(orgId);
  if (cached && (Date.now() - cached.ts) < 25000) return cached.cfg;
  try {
    const { data } = await supabase
      .from('landing_pages')
      .select('id, activa, config, org_id')
      .eq('org_id', orgId)
      .limit(100);
    const row = (data || []).find(r => r.config && r.config.__type === 'wa_bot_cfg');
    const cfg = row ? { ...(row.config || {}), id: row.id, activo: row.activa ?? row.config?.activo ?? false } : null;
    waMenuBotCache.set(orgId, { ts: Date.now(), cfg });
    return cfg;
  } catch (_) {
    return cached?.cfg || null;
  }
}

function isOutsideBusinessHours(botCfg) {
  if (!botCfg || !botCfg.horario_activo) return false;
  try {
    const tz = botCfg.zona_horaria || 'America/Guayaquil';
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(now);
    const wdMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    const wd = wdMap[parts.find(p => p.type === 'weekday')?.value] ?? now.getDay();
    const hh = Number(parts.find(p => p.type === 'hour')?.value || 0);
    const mm = Number(parts.find(p => p.type === 'minute')?.value || 0);
    const currMin = (hh === 24 ? 0 : hh) * 60 + mm;

    const dias = Array.isArray(botCfg.dias_atencion) ? botCfg.dias_atencion : [1, 2, 3, 4, 5];
    if (!dias.includes(wd)) return true;

    const [sH, sM] = String(botCfg.hora_inicio || '08:30').split(':').map(Number);
    const [eH, eM] = String(botCfg.hora_fin || '18:30').split(':').map(Number);
    const startMin = (isNaN(sH) ? 8 : sH) * 60 + (isNaN(sM) ? 30 : sM);
    const endMin = (isNaN(eH) ? 18 : eH) * 60 + (isNaN(eM) ? 30 : eM);
    return currMin < startMin || currMin > endMin;
  } catch (_) {
    return false;
  }
}

async function handleMenuBot(accountId, orgId, instance, msg) {
  if (!msg?.from || String(msg.from).includes('@g.us') || String(msg.from).includes('status@broadcast')) return false;
  const rawBody = String(msg.body || '').trim();
  if (!rawBody) return false;

  const botCfg = await getMenuBotConfig(orgId);
  if (!botCfg || !botCfg.activo) return false;
  if (botCfg.account_id && String(botCfg.account_id) !== String(accountId)) return false;

  const norm = rawBody.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const fill = (s) => String(s || '').replace(/{link_agenda}/g, botCfg.link_agenda || '');
  const cooldownMs = Math.max(5, Number(botCfg.cooldown_min) || 60) * 60000;

  const sendReply = async (replyTxt) => {
    if (!replyTxt) return false;
    try {
      if (instance.provider === 'meta') {
        await sendMetaMessage(instance, msg.from, replyTxt);
      } else if (instance.client) {
        await instance.client.sendMessage(msg.from, replyTxt);
      }
      logFile(`🤖 [MenuBot] Respuesta enviada a ${msg.from}`);
      return true;
    } catch (err) {
      logFile(`❌ [MenuBot] Error enviando respuesta: ${err.message}`);
      return false;
    }
  };

  // 1. Coincidencia directa con opciones del menú (1, 2, precio, agendar, soporte...)
  for (const op of (botCfg.opciones || [])) {
    const keys = String(op.clave || '')
      .split(',')
      .map(k => k.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
      .filter(Boolean);
    const matched = keys.some(k => norm === k || (k.length >= 3 && norm.includes(k)));
    if (matched && op.respuesta) {
      await sendReply(fill(op.respuesta));
      if (op.notificar) {
        supabase.from('notificaciones').insert({
          id: require('crypto').randomUUID(),
          org_id: orgId,
          titulo: `💬 Bot WhatsApp: ${op.titulo || 'Opción elegida'}`,
          mensaje: `El contacto ${String(msg.from).split('@')[0]} escribió "${rawBody.slice(0, 60)}"`,
          tipo: 'info',
          url: 'whatsapp',
          leida: false,
          creado: new Date().toISOString()
        }).then(() => {}).catch(() => {});
      }
      return true;
    }
  }

  // 2. Mensaje fuera de horario laboral (con cooldown por contacto)
  if (isOutsideBusinessHours(botCfg) && botCfg.mensaje_fuera_horario) {
    const key = `${orgId}_${msg.from}_oof`;
    const last = waBotCooldownMap.get(key) || 0;
    if ((Date.now() - last) >= cooldownMs) {
      waBotCooldownMap.set(key, Date.now());
      await sendReply(fill(botCfg.mensaje_fuera_horario));
      return true;
    }
  }

  // 3. Disparo de menú de bienvenida por saludo / palabra clave (con cooldown)
  const greetKeys = String(botCfg.saludo_triggers || '')
    .split(',')
    .map(k => k.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
    .filter(Boolean);
  const isGreet = greetKeys.some(k => norm === k || norm.includes(k));
  if (isGreet && botCfg.mensaje_menu) {
    const key = `${orgId}_${msg.from}_menu`;
    const last = waBotCooldownMap.get(key) || 0;
    if ((Date.now() - last) >= cooldownMs) {
      waBotCooldownMap.set(key, Date.now());
      await sendReply(fill(botCfg.mensaje_menu));
      return true;
    }
  }

  return false;
}

// 🤖 MOTOR DE BOT UNIFICADO PARA MULTI-CUENTA
async function handleChatbotRules(accountId, orgId, msg) {
  try {
    const instance = whatsappInstances[accountId];
    if (!instance) return;

    // 1. LEAD AUTOMÁTICO: Asegurar que el contacto existe en CRM
    await handleAutoLead(msg);
    const activeDealId = await getActiveDealId(msg.from);

    // 1b. BOT DE MENÚ INTERACTIVO Y FUERA DE HORARIO (100% REGLAS, SIN IA)
    const menuHandled = await handleMenuBot(accountId, orgId, instance, msg);
    if (menuHandled) return;

    const text = (msg.body || '').toLowerCase();
    let responded = false;

    // 2. TRANSCRIPCIÓN DE AUDIOS
    if (msg.hasMedia && (msg.type === 'audio' || msg.type === 'voice')) {
      if (instance.provider !== 'meta' && typeof msg.downloadMedia === 'function') {
        const media = await msg.downloadMedia();
        if (media && media.mimetype?.startsWith('audio/')) {
          const transcript = await transcribeAudio(media);
          if (transcript) {
            const transcriptMsg = `🎤 [Audio Transcrito]: ${transcript}`;
            io.to(`org_${orgId}`).emit('whatsapp_message', { chat_id: msg.from, body: transcriptMsg, account_id: accountId });
          }
        }
      }
    }

    // 3. AUTO-RESPUESTAS POR PALABRA CLAVE
    for (let rule of autoRules) {
      // Filtrar reglas por cuenta si la regla tiene account_id, sino aplicar a todas (o filtrar por org_id)
      if (rule.account_id && rule.account_id !== accountId) continue;
      if (rule.org_id && rule.org_id !== orgId) continue;

      // Regex para coincidencia exacta de palabra o frase (ignorando puntuación adyacente)
      const regex = new RegExp(`\\b${rule.keyword}\\b`, 'i');

      if (regex.test(text)) {
        const now = new Date();
        const currentTime = now.getHours() * 60 + now.getMinutes();
        const [startH, startM] = (rule.start_time || "00:00").split(':').map(Number);
        const [endH, endM] = (rule.end_time || "23:59").split(':').map(Number);
        const startTime = startH * 60 + startM;
        const endTime = endH * 60 + endM;

        if (currentTime >= startTime && currentTime <= endTime) {
          responded = true;
          if (instance.provider !== 'meta' && typeof msg.getChat === 'function') {
            const chat = await msg.getChat();
            await chat.sendStateTyping();
          }

          const finalDelay = Math.max(1500, (parseFloat(rule.delay) || 0) * 1000);

          setTimeout(async () => {
            let finalReply = rule.reply_text || "";
            if (rule.ai_prompt && (GEMINI_API_KEY || OPENAI_API_KEY)) {
              const aiResult = await getUnifiedAIResponse(`${rule.ai_prompt}. El cliente dijo: "${msg.body}"`, true);
              if (aiResult) finalReply = aiResult;
            }

            if (instance.provider === 'meta') {
              if (finalReply) {
                await sendMetaMessage(instance, msg.from, finalReply);
              }
            } else {
              if (rule.media_url) {
                const media = await MessageMedia.fromUrl(rule.media_url).catch(() => null);
                if (media) await instance.client.sendMessage(msg.from, media, { caption: finalReply });
                else if (finalReply && typeof msg.reply === 'function') await msg.reply(finalReply);
              } else if (finalReply && typeof msg.reply === 'function') {
                await msg.reply(finalReply);
              }
            }

            const botReply = {
              id: `bot_${Date.now()}`,
              chat_id: msg.from,
              body: finalReply || "Archivo enviado",
              from_me: true,
              timestamp: Math.floor(Date.now() / 1000),
              ack: 1,
              account_id: accountId
            };
            io.to(`org_${orgId}`).emit('whatsapp_message', botReply);
            await supabase.from('whatsapp_messages').insert({ ...botReply, org_id: orgId });
          }, finalDelay);
          break;
        }
      }
    }

    // Se ha eliminado la IA Global (General AI) por defecto.
    // El bot solo responderá a reglas específicas o reglas con AI Prompt configurado
    // para evitar spam y respuestas no deseadas a mensajes personales.

    // 5. SUGERENCIA DE TAREAS
    suggestCRMTask(msg.from, msg.body);

  } catch (e) {
    logFile(`❌ [WA Bot Error] ${accountId}: ${e.message}`);
  }
}


// Removida inicialización única redundante (Se usa bootWhatsAppAccounts)
// logFile('Iniciando Cliente WhatsApp... (Multi-Account Enabled)');

/* ═══════════════════════════════════════════
   PHASE 43: EMAIL BRIDGE (IMAP & SMTP)
   ═══════════════════════════════════════════ */

// Función para refrescar tokens de Google/Microsoft
const lastRefreshErrorByAccount = {};

async function refreshAccessToken(accountId) {
  try {
    const { data: acc, error } = await supabase.from('email_accounts').select('*').eq('id', accountId).single();
    if (error || !acc || !acc.refresh_token) {
      lastRefreshErrorByAccount[accountId] = "No existe refresh_token guardado para esta cuenta. Reconecta tu correo.";
      return null;
    }

    console.log(`🔄 Refrescando token para ${acc.email} (${acc.provider})...`);
    let url = "";
    let attempts = [];

    if (acc.provider === 'google') {
      url = "https://oauth2.googleapis.com/token";
      attempts = [{
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        refresh_token: acc.refresh_token,
        grant_type: 'refresh_token'
      }];
    } else if (acc.provider === 'azure') {
      url = `https://login.microsoftonline.com/common/oauth2/v2.0/token`;
      const base = {
        client_id: process.env.AZURE_CLIENT_ID,
        client_secret: process.env.AZURE_CLIENT_SECRET,
        refresh_token: acc.refresh_token,
        grant_type: 'refresh_token'
      };
      // 1) Sin scope: Microsoft renueva exactamente los permisos ya consentidos (nunca falla por scopes nuevos)
      // 2) Fallback con scopes completos / mínimos
      attempts = [
        { ...base },
        { ...base, scope: 'offline_access Mail.Read Mail.Send Calendars.ReadWrite OnlineMeetings.ReadWrite User.Read' },
        { ...base, scope: 'offline_access Mail.Read Mail.Send User.Read' }
      ];
    }

    let res = null;
    let lastErr = null;
    for (const body of attempts) {
      try {
        res = await axios.post(url, new URLSearchParams(body));
        if (res?.data?.access_token) break;
      } catch (err) {
        lastErr = err;
      }
    }
    if (!res?.data?.access_token) throw lastErr || new Error("No se recibió access_token");

    const { access_token, expires_in, refresh_token: newRefreshToken } = res.data;

    const updates = {
      access_token,
      expires_at: new Date(Date.now() + ((Number(expires_in) || 3500) * 1000)).toISOString()
    };
    if (newRefreshToken) {
      updates.refresh_token = newRefreshToken;
    }
    await supabase.from('email_accounts').update(updates).eq('id', accountId);
    delete lastRefreshErrorByAccount[accountId];
    logFile(`✅ [Refresh] Token renovado con éxito para ${accountId}`);
    return access_token;
  } catch (e) {
    const raw = e.response?.data ? JSON.stringify(e.response.data) : e.message;
    const desc = e.response?.data?.error_description || e.response?.data?.error || e.message || "";
    if (/AADSTS7000215|invalid_client/i.test(raw)) {
      lastRefreshErrorByAccount[accountId] = "Secreto de cliente de Microsoft Azure inválido o vencido en el servidor (AZURE_CLIENT_SECRET).";
    } else if (/invalid_grant|AADSTS70008|AADSTS50173|AADSTS65001|expired|revoked/i.test(raw)) {
      lastRefreshErrorByAccount[accountId] = "La sesión de Outlook venció o cambió de permisos. Haz clic en Reconectar cuenta.";
    } else {
      lastRefreshErrorByAccount[accountId] = desc ? String(desc).slice(0, 180) : "Authentication failed (expired token)";
    }
    logFile(`❌ Error refrescando token para ${accountId}: ${raw}`);
    return null;
  }
}
// Sincronizar correos de Azure/Microsoft vía Graph API (Bypasses IMAP Block)
async function syncAzureEmails(accountId, acc, log) {
  try {
    let token = acc.access_token;
    if (!token || (acc.expires_at && new Date(acc.expires_at) <= new Date(Date.now() + 60000))) {
      log(`🔄 [Graph API] Token expirado para ${accountId}. Refrescando...`);
      token = await refreshAccessToken(accountId);
      if (!token) {
        return {
          error: lastRefreshErrorByAccount[accountId] || "La sesión de Outlook venció. Haz clic en Reconectar cuenta.",
          needsReconnect: true,
          provider: "azure"
        };
      }
    }

    log(`📂 [Graph API] Obteniendo últimos 50 correos...`);
    const fetchGraphMsgs = (tk) => axios.get('https://graph.microsoft.com/v1.0/me/messages?$top=50&$orderby=receivedDateTime desc&$select=id,conversationId,subject,bodyPreview,body,from,toRecipients,receivedDateTime,isRead,hasAttachments', {
      headers: {
        Authorization: `Bearer ${tk}`,
        Prefer: 'outlook.body-content-type="html"'
      }
    });

    let messagesData;
    try {
      const resp = await fetchGraphMsgs(token);
      messagesData = resp.data;
    } catch (graphErr) {
      if (graphErr.response?.status === 401) {
        log(`🔄 [Graph API] HTTP 401 para ${accountId}. Reintentando tras refrescar token...`);
        const freshToken = await refreshAccessToken(accountId);
        if (!freshToken) {
          return {
            error: lastRefreshErrorByAccount[accountId] || "La sesión de Outlook venció. Haz clic en Reconectar cuenta.",
            needsReconnect: true,
            provider: "azure"
          };
        }
        const retryResp = await fetchGraphMsgs(freshToken);
        messagesData = retryResp.data;
      } else {
        throw graphErr;
      }
    }

    const messages = messagesData.value || [];
    log(`📥 [Graph API] Procesando ${messages.length} correos.`);

    let totalCount = 0;
    for (const msg of messages) {
      try {
        const msgId = msg.id;
        const requireCrypto = require('crypto');
        const deterministicId = "em_" + requireCrypto.createHash('md5').update(msgId).digest('hex');

        const fromEmail = msg.from?.emailAddress?.address || "";
        const fromName = msg.from?.emailAddress?.name || fromEmail;
        let isSent = fromEmail.toLowerCase() === acc.email.toLowerCase();

        // Si es mandado por mi, lo mando a 'enviados', si no a 'entrada'
        const carpeta = isSent ? 'enviados' : 'entrada';

        let htmlBody = msg.body?.content || "";
        let textBody = msg.bodyPreview || "";

        const adjuntos = [];
        // NOTA: Para no sobrecargar la API en esta fase, no bajamos los adjuntos completos por Graph a menos que sea necesario.
        // Se puede expandir en el futuro usando /messages/{id}/attachments

        const { data: contacto } = await supabase.from('contactos').select('id').eq('email', fromEmail).maybeSingle();
        let dealId = null;
        if (contacto) {
          const { data: deal } = await supabase.from('deals').select('id').eq('contacto_id', contacto.id).order('creado', { ascending: false }).limit(1).maybeSingle();
          dealId = deal?.id;
        }

        const { error: insertErr } = await supabase.from('emails').upsert({
          id: deterministicId,
          user_id: acc.user_id,
          org_id: acc.org_id,
          account_id: accountId,
          de: fromName,
          para: (msg.toRecipients && msg.toRecipients[0]) ? (msg.toRecipients[0].emailAddress?.name || msg.toRecipients[0].emailAddress?.address) : acc.email,
          asunto: msg.subject || '(Sin asunto)',
          fecha: new Date(msg.receivedDateTime).toISOString(),
          cuerpo: textBody,
          html: htmlBody,
          leido: msg.isRead || isSent,
          carpeta: carpeta,
          mensaje_id: msgId,
          deal_id: dealId,
          contacto_id: contacto?.id,
          adjuntos: adjuntos
        }, { onConflict: 'id' });

        if (!insertErr) totalCount++;
      } catch (msgErr) {
        log(`⚠️ [Graph API] Error guardando msg ${msg.id}: ${msgErr.message}`);
      }
    }

    log(`📩 [Graph API] Sincronización finalizada (${totalCount} procesados).`);
    await supabase.from('email_accounts').update({ last_sync: new Date().toISOString() }).eq('id', accountId);
    return { success: true, count: totalCount };

  } catch (e) {
    log(`❌ [Graph API Error]: ${e.response?.data?.error?.message || e.message}`);
    return { error: e.message };
  }
}


// Sincronizar correos vía IMAP (Soporta XOAUTH2)
async function syncEmails(accountId) {
  const log = (msg) => {
    try { require('fs').appendFileSync('server_log.txt', `[${new Date().toISOString()}] ${msg}\n`); } catch (e) { }
    console.log(msg);
  };

  try {
    log(`Syncing for ${accountId}...`);
    let { data: acc, error } = await supabase.from('email_accounts').select('*').eq('id', accountId).single();
    if (error || !acc || !acc.active) return { error: "Account not found or inactive" };

    if (!acc.org_id && acc.user_id) {
      const { data: u } = await supabase.from('usuariosApp').select('org_id').eq('id', acc.user_id).single();
      if (u) acc.org_id = u.org_id;
    }
    log(`📍 Org ID: ${acc.org_id}`);

    if (syncingAccounts[accountId]) {
      log(`⚠️ Ya hay una sincronización en marcha para ${accountId}.`);
      return { success: false, error: "Sync in progress" };
    }

    if (acc.provider === 'azure') {
      syncingAccounts[accountId] = true;
      const res = await syncAzureEmails(accountId, acc, log);
      delete syncingAccounts[accountId];
      return res;
    }

    syncingAccounts[accountId] = true;

    const config = {
      imap: {
        user: acc.email,
        host: acc.imap_host || (acc.provider === 'google' ? 'imap.gmail.com' : 'outlook.office365.com'),
        port: acc.imap_port || 993,
        tls: true,
        tlsOptions: { rejectUnauthorized: false },
        authTimeout: 10000
      }
    };

    if (acc.access_token) {
      let token = acc.access_token;
      const isExpired = !acc.expires_at || new Date(acc.expires_at) <= new Date();
      if (isExpired) {
        log(`🔄 [IMAP] Token expirado para ${accountId}. Refrescando...`);
        token = await refreshAccessToken(accountId);
      }

      if (!token) {
        log(`❌ [IMAP] No se pudo obtener token para ${accountId}`);
        delete syncingAccounts[accountId];
        return { error: "Authentication failed (expired token)" };
      }

      config.imap.xoauth2 = Buffer.from(`user=${acc.email}\x01auth=Bearer ${token}\x01\x01`).toString('base64');
    } else {
      config.imap.password = acc.password_hash;
    }

    log(`📡 [IMAP] Conectando a ${config.imap.host}:${config.imap.port}...`);
    let connection;
    try {
      connection = await imaps.connect(config);
    } catch (err) {
      if ((err.message.includes('Invalid credentials') || err.message.includes('Failure')) && acc.access_token) {
        log(`🔄 [IMAP] Credenciales inválidas. Forzando refresco de token...`);
        const newToken = await refreshAccessToken(accountId);
        if (newToken) {
          config.imap.xoauth2 = Buffer.from(`user=${acc.email}\x01auth=Bearer ${newToken}\x01\x01`).toString('base64');
          connection = await imaps.connect(config);
        } else throw err;
      } else throw err;
    }

    const boxesToSync = ['INBOX'];
    if (acc.provider === 'google') boxesToSync.push('[Gmail]/Enviados');
    else if (acc.provider === 'azure') boxesToSync.push('Sent Items');

    let totalCount = 0;

    for (const boxName of boxesToSync) {
      try {
        log(`📂 [IMAP] Abriendo carpeta: ${boxName}...`);
        await connection.openBox(boxName);

        const twoDaysAgo = new Date();
        twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);
        const dateStr = twoDaysAgo.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });

        const searchCriteria = [['SINCE', dateStr]];
        const fetchOptions = { bodies: ['HEADER', 'TEXT', ''], struct: true, markSeen: false };

        const results = await connection.search(searchCriteria, fetchOptions);
        const lastResults = (results || []).slice(-50);
        log(`📥 [IMAP] ${boxName}: Procesando ${lastResults.length} correos.`);

        for (const item of lastResults) {
          try {
            const headerPart = item.parts.find(p => p.which === 'HEADER');
            const fullPart = item.parts.find(p => p.which === '');
            const rawContent = fullPart ? fullPart.body : (headerPart ? headerPart.body : null);
            if (!rawContent) continue;

            const mail = await simpleParser(String(rawContent));
            const msgUid = item.attributes.uid.toString();
            const fromEmail = mail.from?.value?.[0]?.address || "";
            const subject = mail.subject || '(Sin asunto)';
            const messageIdHeader = mail.messageId || `no-id-${Date.now()}-${msgUid}`;
            const deterministicId = "em_" + Buffer.from(messageIdHeader).toString('hex').slice(0, 32);

            // Procesar Adjuntos
            const adjuntos = [];
            if (mail.attachments && mail.attachments.length > 0) {
              for (const att of mail.attachments) {
                const fileName = att.filename || `unnamed_${Date.now()}`;
                const safeName = `${deterministicId}_${fileName.replace(/[^a-z0-9.]/gi, '_')}`;

                const { data: uploadData, error: upErr } = await supabase.storage
                  .from('email-attachments')
                  .upload(safeName, att.content, {
                    contentType: att.contentType,
                    upsert: true
                  });

                if (!upErr) {
                  const { data: { publicUrl } } = supabase.storage.from('email-attachments').getPublicUrl(safeName);
                  adjuntos.push({ name: fileName, url: publicUrl, type: att.contentType, size: att.size });
                }
              }
            }

            const { data: contacto } = await supabase.from('contactos').select('id').eq('email', fromEmail).maybeSingle();
            let dealId = null;
            if (contacto) {
              const { data: deal } = await supabase.from('deals').select('id').eq('contacto_id', contacto.id).order('creado', { ascending: false }).limit(1).maybeSingle();
              dealId = deal?.id;
            }

            const { error: insertErr } = await supabase.from('emails').upsert({
              id: deterministicId,
              user_id: acc.user_id,
              org_id: acc.org_id,
              account_id: accountId,
              de: fromEmail,
              para: mail.to?.value?.[0]?.address || acc.email,
              asunto: subject,
              fecha: mail.date ? mail.date.toISOString() : new Date().toISOString(),
              cuerpo: mail.text || "",
              html: mail.html || "",
              leido: boxName !== 'INBOX',
              carpeta: boxName === 'INBOX' ? 'entrada' : 'enviados',
              mensaje_id: messageIdHeader,
              deal_id: dealId,
              contacto_id: contacto?.id,
              adjuntos: adjuntos
            }, { onConflict: 'id' });

            if (!insertErr) totalCount++;
          } catch (msgErr) {
            log(`⚠️ [IMAP] Error msg UID ${item.attributes?.uid}: ${msgErr.message}`);
          }
        }
      } catch (boxErr) {
        log(`⚠️ [IMAP] Error abriendo/procesando ${boxName}: ${boxErr.message}`);
      }
    }

    log(`📩 [IMAP] Sincronización total finalizada (${totalCount} procesados).`);
    connection.end();
    await supabase.from('email_accounts').update({ last_sync: new Date().toISOString() }).eq('id', accountId);
    return { success: true, count: totalCount };
  } catch (e) {
    log(`❌ [IMAP Error]: ${e.message}`);
    console.error("❌ [IMAP Error]:", e.message);
    return { error: e.message };
  } finally {
    // Liberar bloqueo al terminar
    delete syncingAccounts[accountId];
  }
}

// Sincronizar Calendario (Google / Microsoft)
async function syncCalendar(accountId) {
  const log = (msg) => {
    try { require('fs').appendFileSync('server_log.txt', `[${new Date().toISOString()}] [CAL] ${msg}\n`); } catch (e) { }
    console.log(`[CAL] ${msg}`);
  };

  try {
    log(`📅 Iniciando sincronización de calendario para ${accountId}...`);
    let { data: acc, error } = await supabase.from('email_accounts').select('*').eq('id', accountId).single();
    if (error || !acc || !acc.access_token || !acc.sync_calendar) {
      log(`⚠️ Cuenta no elegible para calendario (o sin token)`);
      return;
    }

    if (!acc.org_id && acc.user_id) {
      const { data: u } = await supabase.from('usuariosApp').select('org_id').eq('id', acc.user_id).single();
      if (u) acc.org_id = u.org_id;
    }
    log(`📍 Org ID: ${acc.org_id}`);

    // Validar expiración
    let token = acc.access_token;
    if (acc.expires_at && new Date(acc.expires_at) <= new Date()) {
      token = await refreshAccessToken(accountId);
      if (!token) return;
    }

    log(`📅 [Calendar] Solicitando eventos a Google API...`);
    let events = [];
    if ((acc.provider || 'google') === 'google') {
      const res = await axios.get("https://www.googleapis.com/calendar/v3/calendars/primary/events", {
        headers: { Authorization: `Bearer ${token}` },
        params: { timeMin: new Date().toISOString(), maxResults: 10, singleEvents: true, orderBy: 'startTime' },
        timeout: 10000
      });
      events = (res.data.items || []).map(e => ({
        id: "cal_g_" + e.id,
        titulo: e.summary || "(Sin título)",
        descripcion: e.description || "",
        vencimiento: (e.start.dateTime || e.start.date).split('T')[0],
        estado: 'pendiente'
      }));
    } else if (acc.provider === 'azure') {
      const res = await axios.get("https://graph.microsoft.com/v1.0/me/events", {
        headers: { Authorization: `Bearer ${token}` },
        params: { $top: 10, $select: 'subject,bodyPreview,start,id' }
      });
      events = (res.data.value || []).map(e => ({
        id: "cal_m_" + e.id,
        titulo: e.subject || "(Sin título)",
        descripcion: e.bodyPreview || "",
        vencimiento: e.start.dateTime.split('T')[0],
        estado: 'pendiente'
      }));
    }

    for (const ev of events) {
      await supabase.from('tareas').upsert({
        ...ev,
        user_id: acc.user_id,
        org_id: acc.org_id, // INCLUIR ORG_ID PARA VISIBILIDAD
        prioridad: 'media',
        asignado: 'Sincronizado'
      }, { onConflict: 'id' });
    }
    logFile(`✅ [Calendar] ${events.length} eventos sincronizados.`);
  } catch (e) {
    logFile(`❌ [Calendar Error]: ${e.response?.data?.error?.message || e.message}`);
  }
}

// ═══ WIDGET WEB FLOTANTE EMBEBIBLE (0 IA) ═══
app.get('/api/widget.js', async (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-cache, max-age=0');

  const token = String(req.query.token || '').trim();
  if (!token) return res.send('/* Ensing CRM Widget: token requerido */');

  try {
    const { data } = await supabase
      .from('landing_pages')
      .select('*')
      .eq('slug', `widget-${token}`)
      .limit(1);
    const row = data && data[0];
    if (!row || row.activa === false || (row.config && row.config.activo === false)) {
      return res.send('/* Ensing CRM Widget inactivo */');
    }
    const cfg = row.config || {};
    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
    const host = req.headers['x-forwarded-host'] || req.get('host');
    const apiBase = `${proto}://${host}`;

    const safeCfg = JSON.stringify({
      token,
      marca: String(cfg.marca || row.nombre || 'Ensing'),
      titulo: String(cfg.titulo || '¿En qué podemos ayudarte?'),
      subtitulo: String(cfg.subtitulo || 'Déjanos tus datos y te responderemos en minutos.'),
      texto_boton: String(cfg.texto_boton || 'Enviar consulta'),
      color: String(cfg.color || '#111111'),
      posicion: cfg.posicion === 'left' ? 'left' : 'right',
      temas: Array.isArray(cfg.temas) ? cfg.temas.slice(0, 6) : [],
      whatsapp_destino: String(cfg.whatsapp_destino || '').replace(/\D/g, ''),
      apiBase
    });

    const js = `(function(){
  if (window.__ensingWidgetLoaded_${token.replace(/[^a-zA-Z0-9]/g, '')}) return;
  window.__ensingWidgetLoaded_${token.replace(/[^a-zA-Z0-9]/g, '')} = true;
  var C = ${safeCfg};
  var side = C.posicion === 'left' ? 'left' : 'right';
  var host = document.createElement('div');
  host.style.cssText = 'position:fixed;bottom:20px;' + side + ':20px;z-index:2147483000;font-family:Inter,system-ui,-apple-system,sans-serif;';
  var open = false;
  var selTema = '';

  var btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = C.marca;
  btn.style.cssText = 'height:48px;padding:0 18px;border-radius:999px;border:none;background:' + C.color + ';color:#fff;font-weight:700;font-size:14px;cursor:pointer;box-shadow:0 10px 28px rgba(0,0,0,0.28);display:flex;align-items:center;gap:8px;';

  var box = document.createElement('div');
  box.style.cssText = 'display:none;position:fixed;bottom:80px;' + side + ':20px;width:340px;max-width:calc(100vw - 32px);background:#fff;border-radius:16px;box-shadow:0 20px 50px rgba(0,0,0,0.25);border:1px solid #e4e4e7;overflow:hidden;color:#111;z-index:2147483001;';

  var esc = function(s){ return String(s||'').replace(/[&<>"']/g, function(m){ return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[m]; }); };
  var temasHtml = C.temas.length ? '<div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px;">' + C.temas.map(function(t){ return '<button type="button" data-tema="' + esc(t) + '" style="padding:4px 9px;border-radius:99px;font-size:11px;font-weight:700;border:1px solid #e4e4e7;background:#f4f4f5;color:#18181b;cursor:pointer;">' + esc(t) + '</button>'; }).join('') + '</div>' : '';

  box.innerHTML = '<div style="background:' + C.color + ';color:#fff;padding:15px 16px;display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">'
    + '<div><div style="font-size:10px;font-weight:700;text-transform:uppercase;opacity:.75;">' + esc(C.marca) + '</div>'
    + '<div style="font-size:15px;font-weight:800;margin-top:2px;">' + esc(C.titulo) + '</div>'
    + (C.subtitulo ? '<div style="font-size:11.5px;opacity:.85;margin-top:2px;">' + esc(C.subtitulo) + '</div>' : '')
    + '</div><button type="button" id="ew-close" style="background:none;border:none;color:#fff;font-size:20px;line-height:1;cursor:pointer;">×</button></div>'
    + '<div id="ew-body" style="padding:14px;">'
    + temasHtml
    + '<form id="ew-form" style="display:flex;flex-direction:column;gap:8px;">'
    + '<input name="nombre" required placeholder="Tu nombre *" style="padding:9px 11px;border-radius:8px;border:1px solid #d4d4d8;font-size:13px;outline:none;">'
    + '<input name="telefono" required placeholder="Tu WhatsApp (+593...) *" style="padding:9px 11px;border-radius:8px;border:1px solid #d4d4d8;font-size:13px;outline:none;">'
    + '<input name="email" type="email" placeholder="Correo (opcional)" style="padding:9px 11px;border-radius:8px;border:1px solid #d4d4d8;font-size:13px;outline:none;">'
    + '<textarea name="mensaje" rows="2" placeholder="¿Qué necesitas?" style="padding:9px 11px;border-radius:8px;border:1px solid #d4d4d8;font-size:13px;font-family:inherit;resize:vertical;outline:none;"></textarea>'
    + '<button type="submit" style="padding:10px 14px;border-radius:9px;border:none;background:' + C.color + ';color:#fff;font-weight:700;font-size:13px;cursor:pointer;">' + esc(C.texto_boton) + '</button>'
    + '</form></div>';

  btn.onclick = function(){ open = !open; box.style.display = open ? 'block' : 'none'; };
  box.querySelector('#ew-close').onclick = function(){ open = false; box.style.display = 'none'; };
  box.querySelectorAll('[data-tema]').forEach(function(tb){
    tb.onclick = function(){
      selTema = selTema === tb.getAttribute('data-tema') ? '' : tb.getAttribute('data-tema');
      box.querySelectorAll('[data-tema]').forEach(function(b){
        var act = b.getAttribute('data-tema') === selTema;
        b.style.background = act ? C.color : '#f4f4f5';
        b.style.color = act ? '#fff' : '#18181b';
      });
    };
  });

  box.querySelector('#ew-form').onsubmit = function(ev){
    ev.preventDefault();
    var fd = new FormData(ev.target);
    var sbBtn = ev.target.querySelector('button[type="submit"]');
    sbBtn.disabled = true; sbBtn.textContent = 'Enviando...';
    var payload = {
      token: C.token,
      nombre: fd.get('nombre'),
      telefono: fd.get('telefono'),
      email: fd.get('email'),
      mensaje: fd.get('mensaje'),
      tema: selTema,
      source_url: window.location.href
    };
    fetch(C.apiBase + '/api/widget/lead', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function(r){ return r.json(); }).then(function(){
      var waHtml = C.whatsapp_destino ? '<a href="https://wa.me/' + C.whatsapp_destino + '?text=' + encodeURIComponent('Hola ' + C.marca + ', soy ' + payload.nombre + '. ' + (selTema ? 'Me interesa: ' + selTema + '. ' : '') + (payload.mensaje || '')) + '" target="_blank" rel="noopener" style="display:block;margin-top:10px;padding:10px 14px;border-radius:9px;background:#16A34A;color:#fff;font-weight:700;font-size:13px;text-decoration:none;">Continuar por WhatsApp</a>' : '';
      box.querySelector('#ew-body').innerHTML = '<div style="text-align:center;padding:16px 6px;"><div style="font-size:16px;font-weight:800;color:#16A34A;margin-bottom:6px;">¡Solicitud enviada!</div><div style="font-size:13px;color:#52525b;">Gracias ' + esc(payload.nombre) + ', un asesor te contactará enseguida.</div>' + waHtml + '</div>';
    }).catch(function(){
      sbBtn.disabled = false; sbBtn.textContent = C.texto_boton;
      alert('No se pudo enviar. Intenta nuevamente.');
    });
  };

  host.appendChild(btn);
  document.body.appendChild(host);
  document.body.appendChild(box);
})();`;

    return res.send(js);
  } catch (e) {
    return res.send(`/* Widget error: ${e.message} */`);
  }
});

app.post('/api/widget/lead', async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const { token, nombre, telefono, email = '', mensaje = '', tema = '', source_url = '' } = req.body || {};
  if (!token || !nombre || !telefono) {
    return res.status(400).json({ ok: false, error: 'Faltan datos requeridos' });
  }
  try {
    const { data } = await supabase
      .from('landing_pages')
      .select('*')
      .eq('slug', `widget-${String(token).trim()}`)
      .limit(1);
    const row = data && data[0];
    if (!row) return res.status(404).json({ ok: false, error: 'Widget no encontrado' });

    const cfg = row.config || {};
    const orgId = row.org_id || cfg.org_id || cfg.__org_id;
    const hoy = new Date().toISOString().slice(0, 10);
    const rand = require('crypto').randomBytes(5).toString('hex');
    const cid = 'c' + rand;
    const did = 'd' + rand;
    const nombreClean = String(nombre).trim();
    const telClean = String(telefono).trim();
    const notaFinal = [tema ? `Tema: ${tema}` : '', String(mensaje || '').trim(), source_url ? `Web: ${source_url}` : ''].filter(Boolean).join('\n');
    const iniciales = nombreClean.split(' ').filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase() || 'WB';

    const newContact = {
      id: cid,
      org_id: orgId,
      nombre: nombreClean,
      telefono: telClean,
      email: String(email || '').trim(),
      estado: 'lead',
      fuente: 'Widget Web',
      valor: 0,
      score: 70,
      etiquetas: ['widget-web', ...(tema ? [String(tema).toLowerCase()] : [])],
      notas: notaFinal || 'Captado desde Widget Web',
      avatar: iniciales,
      color: cfg.color || '#111111',
      creado: hoy,
      ultimo_contacto: hoy,
      custom_fields: { __org_id: orgId, widget_id: row.id }
    };
    await supabase.from('contactos').insert(newContact);

    if (cfg.pipeline_id) {
      await supabase.from('deals').insert({
        id: did,
        org_id: orgId,
        titulo: tema ? `${tema} — ${nombreClean}` : `${nombreClean} (Web)`,
        contacto_id: cid,
        pipeline_id: cfg.pipeline_id,
        etapa_id: cfg.etapa_id || null,
        valor: 0,
        prob: 25,
        etiquetas: ['widget-web'],
        notas: notaFinal,
        creado: hoy,
        custom_fields: { __org_id: orgId, fuente: 'Widget Web' }
      });
    }

    if (orgId) {
      await supabase.from('notificaciones').insert({
        id: 'not_' + rand,
        org_id: orgId,
        titulo: `Nuevo lead Web: ${nombreClean}`,
        mensaje: `${nombreClean} (${telClean})${tema ? ` · Interés: ${tema}` : ''}`,
        tipo: 'success',
        url: 'pipeline',
        leida: false,
        creado: new Date().toISOString()
      }).then(() => {}).catch(() => {});
      io.to(`org_${orgId}`).emit('nueva_notificacion', { titulo: `Nuevo lead Web: ${nombreClean}` });
    }

    const nextCapturas = (Number(cfg.capturas) || 0) + 1;
    await supabase.from('landing_pages').update({
      contenido: { capturas: nextCapturas },
      config: { ...cfg, capturas: nextCapturas }
    }).eq('id', row.id).then(() => {}).catch(() => {});

    return res.json({ ok: true, contactId: cid, dealId: did });
  } catch (e) {
    logFile(`❌ [Widget Lead Error]: ${e.message}`);
    return res.status(500).json({ ok: false, error: e.message });
  }
});

// Endpoint para crear reunión real automática (Microsoft Teams vía Graph / Google Meet vía Calendar / Zoom S2S)
app.post('/api/meetings/create', async (req, res) => {
  const {
    org_id,
    user_id,
    platform = 'meet',
    title = 'Reunión Comercial',
    startIso,
    durationMin = 30,
    timeZone = 'America/Guayaquil',
    clientName = '',
    clientEmail = '',
    description = '',
    fallbackUrl = ''
  } = req.body || {};

  if (!startIso) {
    return res.status(400).json({ ok: false, error: 'Falta fecha/hora de inicio', joinUrl: fallbackUrl || '' });
  }

  const normalizedStart = String(startIso).length === 16 ? `${startIso}:00` : String(startIso);
  const startDt = new Date(normalizedStart);
  if (isNaN(startDt.getTime())) {
    return res.status(400).json({ ok: false, error: 'Fecha inválida', joinUrl: fallbackUrl || '' });
  }
  const dur = Math.max(15, Number(durationMin) || 30);
  const endDt = new Date(startDt.getTime() + dur * 60000);
  const pad2 = (n) => String(n).padStart(2, '0');
  const endLocalIso = `${endDt.getFullYear()}-${pad2(endDt.getMonth() + 1)}-${pad2(endDt.getDate())}T${pad2(endDt.getHours())}:${pad2(endDt.getMinutes())}:00`;

  const findEmailAccount = async (provider) => {
    try {
      let query = supabase.from('email_accounts').select('*').eq('provider', provider);
      if (user_id) {
        const { data: userAccs } = await supabase.from('email_accounts').select('*').eq('provider', provider).eq('user_id', user_id).limit(5);
        const picked = (userAccs || []).find(a => a.access_token || a.refresh_token);
        if (picked) return picked;
      }
      if (org_id) {
        const { data: orgAccs } = await supabase.from('email_accounts').select('*').eq('provider', provider).eq('org_id', org_id).limit(10);
        const picked = (orgAccs || []).find(a => a.access_token || a.refresh_token);
        if (picked) return picked;
      }
      const { data: anyAccs } = await query.limit(5);
      return (anyAccs || []).find(a => a.access_token || a.refresh_token) || null;
    } catch (_) {
      return null;
    }
  };

  try {
    // 1. MICROSOFT TEAMS (vía Microsoft Graph API usando cuenta Outlook/Azure conectada)
    if (platform === 'teams') {
      const acc = await findEmailAccount('azure');
      if (acc) {
        let token = acc.access_token;
        if (!token || (acc.expires_at && new Date(acc.expires_at) <= new Date())) {
          token = await refreshAccessToken(acc.id);
        }
        if (token) {
          try {
            const evPayload = {
              subject: title,
              body: {
                contentType: 'HTML',
                content: `<p>${String(description || '').replace(/\n/g, '<br/>')}</p>${clientName ? `<p><strong>Cliente:</strong> ${clientName}</p>` : ''}`
              },
              start: { dateTime: normalizedStart, timeZone },
              end: { dateTime: endLocalIso, timeZone },
              attendees: clientEmail ? [{ emailAddress: { address: clientEmail, name: clientName || clientEmail }, type: 'required' }] : [],
              isOnlineMeeting: true,
              onlineMeetingProvider: 'teamsForBusiness'
            };

            const graphRes = await axios.post('https://graph.microsoft.com/v1.0/me/events', evPayload, {
              headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
              timeout: 10000
            });
            let joinUrl = graphRes.data?.onlineMeeting?.joinUrl || graphRes.data?.onlineMeetingUrl || '';

            if (!joinUrl) {
              try {
                const omRes = await axios.post('https://graph.microsoft.com/v1.0/me/onlineMeetings', {
                  startDateTime: startDt.toISOString(),
                  endDateTime: endDt.toISOString(),
                  subject: title
                }, {
                  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                  timeout: 8000
                });
                joinUrl = omRes.data?.joinWebUrl || omRes.data?.joinUrl || '';
              } catch (_) {}
            }

            if (joinUrl) {
              logFile(`✅ [Teams Meeting] Reunión creada automáticamente: ${joinUrl}`);
              return res.json({ ok: true, joinUrl, createdLive: true, calendarInvited: Boolean(clientEmail), provider: 'teams' });
            }
          } catch (mErr) {
            const st = mErr.response?.status;
            const mMsg = mErr.response?.data?.error?.message || mErr.message;
            logFile(`⚠️ [Teams Meeting] No se pudo crear en vivo (${st}): ${mMsg}`);
            return res.json({
              ok: Boolean(fallbackUrl),
              joinUrl: fallbackUrl || '',
              createdLive: false,
              needsReconnect: st === 401 || st === 403 ? 'azure' : null,
              error: mMsg,
              provider: 'teams'
            });
          }
        }
      }
      return res.json({ ok: Boolean(fallbackUrl), joinUrl: fallbackUrl || '', createdLive: false, provider: 'teams' });
    }

    // 2. GOOGLE MEET (vía Google Calendar API usando cuenta Gmail/Google conectada)
    if (platform === 'meet') {
      const acc = await findEmailAccount('google');
      if (acc) {
        let token = acc.access_token;
        if (!token || (acc.expires_at && new Date(acc.expires_at) <= new Date())) {
          token = await refreshAccessToken(acc.id);
        }
        if (token) {
          try {
            const gRes = await axios.post(
              `https://www.googleapis.com/calendar/v3/calendars/primary/events?conferenceDataVersion=1&sendUpdates=${clientEmail ? 'all' : 'none'}`,
              {
                summary: title,
                description: [description, clientName ? `Cliente: ${clientName}` : ''].filter(Boolean).join('\n'),
                start: { dateTime: startDt.toISOString(), timeZone },
                end: { dateTime: endDt.toISOString(), timeZone },
                attendees: clientEmail ? [{ email: clientEmail, displayName: clientName || undefined }] : [],
                conferenceData: {
                  createRequest: {
                    requestId: `crm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                    conferenceSolutionKey: { type: 'hangoutsMeet' }
                  }
                }
              },
              { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, timeout: 10000 }
            );
            const joinUrl = gRes.data?.hangoutLink
              || gRes.data?.conferenceData?.entryPoints?.find(e => e.entryPointType === 'video')?.uri
              || '';
            if (joinUrl) {
              logFile(`✅ [Google Meet] Reunión creada automáticamente: ${joinUrl}`);
              return res.json({ ok: true, joinUrl, createdLive: true, calendarInvited: Boolean(clientEmail), provider: 'meet' });
            }
          } catch (gErr) {
            const gMsg = gErr.response?.data?.error?.message || gErr.message;
            logFile(`⚠️ [Google Meet] No se pudo crear en vivo: ${gMsg}`);
          }
        }
      }
      return res.json({ ok: Boolean(fallbackUrl), joinUrl: fallbackUrl || '', createdLive: false, provider: 'meet' });
    }

    // 3. ZOOM (vía Server-to-Server OAuth si las variables ZOOM_* están configuradas, si no fallback PMI)
    if (platform === 'zoom' && process.env.ZOOM_ACCOUNT_ID && process.env.ZOOM_CLIENT_ID && process.env.ZOOM_CLIENT_SECRET) {
      try {
        const basic = Buffer.from(`${process.env.ZOOM_CLIENT_ID}:${process.env.ZOOM_CLIENT_SECRET}`).toString('base64');
        const tokRes = await axios.post(
          `https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(process.env.ZOOM_ACCOUNT_ID)}`,
          null,
          { headers: { Authorization: `Basic ${basic}` }, timeout: 8000 }
        );
        const zToken = tokRes.data?.access_token;
        if (zToken) {
          const zRes = await axios.post(
            'https://api.zoom.us/v2/users/me/meetings',
            { topic: title, type: 2, start_time: startDt.toISOString(), duration: dur, timezone: timeZone, agenda: description || '' },
            { headers: { Authorization: `Bearer ${zToken}`, 'Content-Type': 'application/json' }, timeout: 10000 }
          );
          if (zRes.data?.join_url) {
            logFile(`✅ [Zoom Meeting] Reunión creada automáticamente: ${zRes.data.join_url}`);
            return res.json({ ok: true, joinUrl: zRes.data.join_url, createdLive: true, provider: 'zoom' });
          }
        }
      } catch (zErr) {
        logFile(`⚠️ [Zoom Meeting] Error API: ${zErr.response?.data?.message || zErr.message}`);
      }
    }

    return res.json({ ok: Boolean(fallbackUrl), joinUrl: fallbackUrl || '', createdLive: false, provider: platform });
  } catch (err) {
    return res.json({ ok: Boolean(fallbackUrl), joinUrl: fallbackUrl || '', createdLive: false, error: err.message, provider: platform });
  }
});

// Endpoints Email
app.post('/api/email/send', async (req, res) => {
  const { accountId, to, cc, bcc, subject, body, html, attachments, dealId, contactoId } = req.body;
  logFile(`📤 [SMTP] Petición de envío desde cuenta ${accountId} para ${to}`);
  try {
    const { data: acc, error } = await supabase.from('email_accounts').select('*').eq('id', accountId).single();
    if (error || !acc) {
      logFile(`❌ [SMTP] Cuenta ${accountId} no encontrada.`);
      throw new Error("Cuenta no configurada");
    }

    if (!acc.org_id && acc.user_id) {
      const { data: u } = await supabase.from('usuariosApp').select('org_id').eq('id', acc.user_id).single();
      if (u) acc.org_id = u.org_id;
    }

    let messageId = null;

    if (acc.provider === 'azure') {
      let token = acc.access_token;
      if (!token || !acc.expires_at || new Date(acc.expires_at).getTime() <= Date.now() + 120000) {
        token = await refreshAccessToken(accountId);
      }

      logFile(`📡 [Graph API] Enviando email vía Microsoft Graph para ${acc.email}...`);

      const hasHtml = Boolean(html) || /<[a-z][\s\S]*>/i.test(String(body || ''));
      const extractAddr = (s) => {
        const m = String(s || '').match(/<([^>]+)>/);
        return (m ? m[1] : String(s || '')).trim();
      };
      const emailPayload = {
        message: {
          subject: subject,
          body: {
            contentType: hasHtml ? "HTML" : "Text",
            content: hasHtml ? (html || String(body || '')) : String(body || '')
          },
          toRecipients: String(to || '').split(',').map(extractAddr).filter(Boolean).map(address => ({ emailAddress: { address } }))
        },
        saveToSentItems: true
      };

      if (cc) {
        emailPayload.message.ccRecipients = String(cc).split(',').map(extractAddr).filter(Boolean).map(address => ({ emailAddress: { address } }));
      }
      if (bcc) {
        emailPayload.message.bccRecipients = String(bcc).split(',').map(extractAddr).filter(Boolean).map(address => ({ emailAddress: { address } }));
      }

      if (attachments && attachments.length > 0) {
        emailPayload.message.attachments = [];
        for (const att of attachments) {
          try {
            const resp = await axios.get(att.url, { responseType: 'arraybuffer' });
            const base64 = Buffer.from(resp.data, 'binary').toString('base64');
            emailPayload.message.attachments.push({
              "@odata.type": "#microsoft.graph.fileAttachment",
              name: att.name,
              contentBytes: base64
            });
          } catch (e) {
            logFile(`⚠️ Error descargando adjunto para Graph API: ${e.message}`);
          }
        }
      }

      await axios.post('https://graph.microsoft.com/v1.0/me/sendMail', emailPayload, {
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
      });

      messageId = "msg_graph_" + Date.now();
      logFile(`✅ [Graph API] Email enviado! ID: ${messageId}`);

    } else {
      // Flujo original (SMTP) para Google y otros
      let transporterConfig = {
        host: acc.smtp_host || (acc.provider === 'google' ? 'smtp.gmail.com' : 'smtp.office365.com'),
        port: acc.smtp_port || (acc.provider === 'google' ? 465 : 587),
        secure: (acc.smtp_port === 465) || (acc.provider === 'google'),
      };

      if (acc.access_token) {
        let token = acc.access_token;
        if (acc.expires_at && new Date(acc.expires_at) <= new Date()) {
          token = await refreshAccessToken(accountId);
        }
        transporterConfig.auth = {
          type: 'OAuth2',
          user: acc.email,
          accessToken: token
        };
      } else {
        transporterConfig.auth = { user: acc.email, pass: acc.password_hash };
      }

      const transporter = nodemailer.createTransport(transporterConfig);
      logFile(`📡 [SMTP] Conectando a ${transporterConfig.host}:${transporterConfig.port}...`);

      const info = await transporter.sendMail({
        from: `"${acc.email}" <${acc.email}>`,
        to,
        cc,
        bcc,
        subject,
        text: body,
        html: html || body.replace(/\n/g, '<br>'),
        attachments: (attachments || []).map(a => ({
          filename: a.name,
          path: a.url
        }))
      });
      messageId = info.messageId;
      logFile(`✅ [SMTP] Email enviado! ID: ${messageId}`);
    }

    const deterministicId = "em_" + Buffer.from(String(messageId)).toString('hex').slice(0, 32);

    const { error: insErr } = await supabase.from('emails').upsert({
      id: deterministicId,
      account_id: accountId,
      user_id: acc.user_id,
      org_id: acc.org_id,
      carpeta: 'enviados',
      de: acc.email,
      para: to,
      asunto: subject,
      cuerpo: body,
      html: html || body.replace(/\n/g, '<br>'),
      fecha: new Date().toISOString(),
      leido: true,
      mensaje_id: messageId,
      adjuntos: attachments || [],
      deal_id: dealId || null,
      contacto_id: contactoId || null
    }, { onConflict: 'id' });

    if (insErr) {
      logFile(`⚠️ [API] Email enviado pero falló persistencia: ${insErr.message}`);
    }

    res.json({ success: true, id: deterministicId, messageId: messageId });
  } catch (e) {
    logFile(`❌ [API Error] Envío de email fallido: ${e.message}`);
    res.status(500).json({ error: e.message });
  }
});

// Entregar token OAuth fresco de Microsoft Graph para envío directo desde el navegador del usuario
// (Evita bloqueo 550 5.7.708 AS(7230) de Microsoft contra IPs de VPS/datacenter)
app.post('/api/email/azure-token', async (req, res) => {
  const { accountId, userId, forceRefresh } = req.body || {};
  if (!accountId) return res.status(400).json({ error: "Falta accountId" });
  try {
    const { data: acc, error } = await supabase.from('email_accounts').select('*').eq('id', accountId).single();
    if (error || !acc) return res.status(404).json({ error: "Cuenta de correo no encontrada." });
    if (acc.provider !== 'azure') return res.status(400).json({ error: "La cuenta no es de Outlook / Microsoft 365." });
    if (userId && acc.user_id && String(acc.user_id) !== String(userId)) {
      return res.status(403).json({ error: "No autorizado para usar esta cuenta de correo." });
    }

    let token = acc.access_token;
    const expMs = acc.expires_at ? new Date(acc.expires_at).getTime() : 0;
    if (forceRefresh || !token || !expMs || expMs <= Date.now() + 120000) {
      token = await refreshAccessToken(accountId);
    }
    if (!token) {
      return res.status(401).json({ error: "Tu sesión de Outlook expiró. Reconecta tu cuenta en Configuración." });
    }
    res.json({ access_token: token, email: acc.email, provider: 'azure' });
  } catch (e) {
    logFile(`❌ [Azure Token Error] ${accountId}: ${e.message}`);
    res.status(500).json({ error: e.message });
  }
});

// Registrar en Supabase un correo enviado directamente vía Microsoft Graph desde el navegador
app.post('/api/email/record-sent', async (req, res) => {
  const { accountId, userId, to, subject, body, html, attachments, dealId, contactoId, messageId } = req.body || {};
  if (!accountId) return res.status(400).json({ error: "Falta accountId" });
  try {
    const { data: acc, error } = await supabase.from('email_accounts').select('*').eq('id', accountId).single();
    if (error || !acc) return res.status(404).json({ error: "Cuenta de correo no encontrada." });
    if (userId && acc.user_id && String(acc.user_id) !== String(userId)) {
      return res.status(403).json({ error: "No autorizado para esta cuenta." });
    }
    if (!acc.org_id && acc.user_id) {
      const { data: u } = await supabase.from('usuariosApp').select('org_id').eq('id', acc.user_id).single();
      if (u) acc.org_id = u.org_id;
    }

    const finalMsgId = messageId || ("msg_graph_" + Date.now());
    const deterministicId = "em_" + Buffer.from(String(finalMsgId)).toString('hex').slice(0, 32);

    const { error: insErr } = await supabase.from('emails').upsert({
      id: deterministicId,
      account_id: accountId,
      user_id: acc.user_id,
      org_id: acc.org_id,
      carpeta: 'enviados',
      de: acc.email,
      para: to || "",
      asunto: subject || "(Sin asunto)",
      cuerpo: body || "",
      html: html || String(body || "").replace(/\n/g, '<br>'),
      fecha: new Date().toISOString(),
      leido: true,
      mensaje_id: finalMsgId,
      adjuntos: attachments || [],
      deal_id: dealId || null,
      contacto_id: contactoId || null
    }, { onConflict: 'id' });

    if (insErr) {
      logFile(`⚠️ [Record Sent] Falló persistencia: ${insErr.message}`);
      return res.status(500).json({ error: insErr.message });
    }

    logFile(`✅ [Graph Browser] Correo registrado en CRM: ${finalMsgId}`);
    res.json({ success: true, id: deterministicId, messageId: finalMsgId });
  } catch (e) {
    logFile(`❌ [Record Sent Error]: ${e.message}`);
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/email/sync', async (req, res) => {
  const { accountId } = req.body;
  const result = await syncEmails(accountId);
  await syncCalendar(accountId); // Sincronizar también calendario
  if (result.error) return res.status(500).json(result);
  res.json(result);
});

// ═══════════════════════════════════════════
// NEW OAUTH FLOW (CUSTOM)
// ═══════════════════════════════════════════

const getOAuthBaseUrl = (req) => {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, '');
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3001').split(',')[0].trim();
  return `${proto}://${host}`;
};

app.get('/api/auth/google', (req, res) => {
  const { userId, orgId } = req.query;
  if (!userId) return res.status(400).send("Falta userId");

  const redirect_uri = `${getOAuthBaseUrl(req)}/api/auth/google/callback`;
  logFile(`🔗 [OAuth Google] Redirect URI: ${redirect_uri}`);

  const rootUrl = 'https://accounts.google.com/o/oauth2/v2/auth';
  const options = {
    redirect_uri,
    client_id: process.env.GOOGLE_CLIENT_ID,
    access_type: 'offline',
    response_type: 'code',
    prompt: 'consent',
    scope: [
      'https://www.googleapis.com/auth/userinfo.email',
      'https://mail.google.com/',
      'https://www.googleapis.com/auth/calendar.events'
    ].join(' '),
    state: JSON.stringify({ userId, orgId })
  };

  const qs = new URLSearchParams(options);
  res.redirect(`${rootUrl}?${qs.toString()}`);
});

app.get('/api/auth/azure', (req, res) => {
  const { userId, orgId, reconnect } = req.query;
  if (!userId) return res.status(400).send("Falta userId");

  const redirect_uri = `${getOAuthBaseUrl(req)}/api/auth/azure/callback`;
  logFile(`🔗 [OAuth Azure] Redirect URI: ${redirect_uri}`);

  const rootUrl = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize';
  const options = {
    client_id: process.env.AZURE_CLIENT_ID,
    response_type: 'code',
    redirect_uri,
    response_mode: 'query',
    prompt: reconnect ? 'consent' : 'select_account',
    scope: 'offline_access Mail.Read Mail.Send Calendars.ReadWrite OnlineMeetings.ReadWrite User.Read',
    state: JSON.stringify({ userId, orgId })
  };

  const qs = new URLSearchParams(options);
  res.redirect(`${rootUrl}?${qs.toString()}`);
});

app.get('/api/auth/azure/callback', async (req, res) => {
  const { code, state, error, error_description } = req.query;
  if (error) {
    logFile(`❌ [OAuth Azure Callback Error] ${error}: ${error_description || ''}`);
    return res.status(400).send(`<html><body style="font-family:sans-serif;padding:32px;max-width:520px;margin:auto;"><h3>No se pudo conectar Outlook / Microsoft 365</h3><p style="color:#b91c1c;">${error}: ${error_description || ''}</p></body></html>`);
  }
  if (!code) return res.status(400).send("Falta el código de autorización de Microsoft.");

  try {
    const { userId, orgId } = JSON.parse(state || "{}");
    const redirect_uri = `${getOAuthBaseUrl(req)}/api/auth/azure/callback`;

    const { data: tokens } = await axios.post('https://login.microsoftonline.com/common/oauth2/v2.0/token', new URLSearchParams({
      client_id: process.env.AZURE_CLIENT_ID,
      client_secret: process.env.AZURE_CLIENT_SECRET,
      code,
      redirect_uri,
      grant_type: 'authorization_code'
    }));

    const { data: profile } = await axios.get('https://graph.microsoft.com/v1.0/me', {
      headers: { Authorization: `Bearer ${tokens.access_token}` }
    });

    const email = profile.mail || profile.userPrincipalName;
    const crypto = require('crypto');
    const { data: existingAcc } = await supabase
      .from('email_accounts')
      .select('id')
      .eq('user_id', userId)
      .eq('email', email)
      .maybeSingle();
    const accId = existingAcc?.id || crypto.randomUUID();

    const payload = {
      id: accId,
      user_id: userId,
      org_id: orgId || null,
      email: email,
      provider: 'azure',
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expires_at: new Date(Date.now() + (tokens.expires_in * 1000)).toISOString(),
      active: true,
      sync_calendar: true
    };

    const { error: dbErr } = await supabase.from('email_accounts').upsert(payload, { onConflict: 'id' });
    if (dbErr) throw dbErr;

    logFile(`✅ [OAuth Azure] Cuenta ${email} vinculada con éxito al usuario ${userId}`);
    syncEmails(accId).catch(() => { });

    res.send(`<html><body style="font-family:sans-serif;padding:36px;text-align:center;"><h3>Outlook conectado correctamente</h3><p>${email}</p><p style="color:#666;font-size:13px;">Esta ventana se cerrará automáticamente...</p><script>if(window.opener) window.opener.postMessage('oauth_success','*'); setTimeout(()=>window.close(),1500);</script></body></html>`);
  } catch (e) {
    const detail = e.response?.data?.error_description || e.response?.data?.error || e.message;
    logFile(`❌ [OAuth Azure Error]: ${detail}`);
    res.status(500).send(`<html><body style="font-family:sans-serif;padding:32px;max-width:520px;margin:auto;"><h3>Error al vincular Outlook</h3><p style="color:#b91c1c;">${detail}</p></body></html>`);
  }
});

app.get('/api/auth/google/callback', async (req, res) => {
  const { code, state, error } = req.query;
  if (error) return res.status(400).send(`Error de Google OAuth: ${error}`);
  if (!code) return res.status(400).send("Falta el código de autorización");

  try {
    const { userId, orgId } = JSON.parse(state || "{}");
    const redirect_uri = `${getOAuthBaseUrl(req)}/api/auth/google/callback`;

    // 1. Canjear código por tokens
    const { data: tokens } = await axios.post('https://oauth2.googleapis.com/token', new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect_uri,
      grant_type: 'authorization_code'
    }));

    // 2. Obtener email del usuario
    const { data: profile } = await axios.get('https://www.googleapis.com/oauth2/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokens.access_token}` }
    });

    const email = profile.email;
    const crypto = require('crypto');
    const { data: existingAcc } = await supabase
      .from('email_accounts')
      .select('id')
      .eq('user_id', userId)
      .eq('email', email)
      .maybeSingle();
    const accId = existingAcc?.id || crypto.randomUUID();

    // 3. Guardar en email_accounts
    const payload = {
      id: accId,
      user_id: userId,
      org_id: orgId || null,
      email: email,
      provider: 'google',
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expires_at: new Date(Date.now() + (tokens.expires_in * 1000)).toISOString(),
      active: true,
      sync_calendar: true
    };

    const { error: dbErr } = await supabase.from('email_accounts').upsert(payload, { onConflict: 'id' });
    if (dbErr) throw dbErr;

    logFile(`✅ [OAuth Google] Cuenta ${email} vinculada con éxito al usuario ${userId}`);
    syncEmails(accId).catch(() => { });

    res.send(`<html><body style="font-family:sans-serif;padding:36px;text-align:center;"><h3>Google Workspace conectado correctamente</h3><p>${email}</p><p style="color:#666;font-size:13px;">Esta ventana se cerrará automáticamente...</p><script>if(window.opener) window.opener.postMessage('oauth_success','*'); setTimeout(()=>window.close(),1500);</script></body></html>`);
  } catch (e) {
    const detail = e.response?.data?.error_description || e.response?.data?.error || e.message;
    logFile(`❌ [OAuth Google Error]: ${detail}`);
    res.status(500).send(`<html><body style="font-family:sans-serif;padding:32px;max-width:520px;margin:auto;"><h3>Error al vincular Google</h3><p style="color:#b91c1c;">${detail}</p></body></html>`);
  }
});

app.post('/api/email/test-connection', async (req, res) => {
  const { smtp_host, smtp_port, imap_host, imap_port, email, password_hash } = req.body;
  const results = { smtp: null, imap: null };

  // Test SMTP
  try {
    const transporter = nodemailer.createTransport({
      host: smtp_host,
      port: smtp_port,
      secure: smtp_port === 465,
      auth: { user: email, pass: password_hash },
      connectionTimeout: 5000
    });
    await transporter.verify();
    results.smtp = { ok: true };
  } catch (e) {
    results.smtp = { ok: false, error: e.message };
  }

  // Test IMAP
  try {
    const config = {
      imap: {
        user: email,
        password: password_hash,
        host: imap_host,
        port: imap_port,
        tls: true,
        authTimeout: 5000
      }
    };
    const connection = await imaps.connect(config);
    connection.end();
    results.imap = { ok: true };
  } catch (e) {
    results.imap = { ok: false, error: e.message };
  }

  res.json(results);
});

// Sync automático cada 2 minutos (reducido para mejor experiencia)
setInterval(async () => {
  logFile("⏱️ [CRON] Iniciando sync automático...");
  const { data: accounts, error } = await supabase.from('email_accounts').select('id, sync_calendar').eq('active', true);
  if (error) logFile(`❌ Error al buscar cuentas: ${error.message}`);

  if (accounts) {
    logFile(`ℹ️ [CRON] Se encontraron ${accounts.length} cuentas activas para sincronizar.`);
    for (const acc of accounts) {
      await syncEmails(acc.id);
      if (acc.sync_calendar) await syncCalendar(acc.id);
    }
  }
}, 180 * 1000); // Sync automático cada 3 minutos

/* ═══════════════════════════════════════════
   PHASE 44: WORKFLOW ENGINE (AUTOMATIONS)
   ═══════════════════════════════════════════ */

// Evaluar si un deal cumple las condiciones de una regla
function evaluateConditions(ruleConfig, deal) {
  if (!ruleConfig.condiciones || ruleConfig.condiciones.length === 0) return true;

  return ruleConfig.condiciones.every(cond => {
    const dealValue = deal[cond.fieldId];
    const targetValue = cond.val;

    switch (cond.op) {
      case '==': return String(dealValue) === String(targetValue);
      case '!=': return String(dealValue) !== String(targetValue);
      case 'contiene': return String(dealValue || "").toLowerCase().includes(String(targetValue || "").toLowerCase());
      case 'no_contiene': return !String(dealValue || "").toLowerCase().includes(String(targetValue || "").toLowerCase());
      case '>': return Number(dealValue) > Number(targetValue);
      case '<': return Number(dealValue) < Number(targetValue);
      case 'set': return dealValue !== null && dealValue !== undefined && dealValue !== '';
      case 'not_set': return dealValue === null || dealValue === undefined || dealValue === '';
      default: return true;
    }
  });
}

// Helper: Obtener teléfono de un negocio
async function getPhoneFromDeal(dealId) {
  try {
    const { data: deal } = await supabase
      .from('deals')
      .select('contacto_id, contactos(telefono)')
      .eq('id', dealId)
      .single();
    return deal?.contactos?.telefono || null;
  } catch (e) {
    return null;
  }
}

// Ejecutar una acción de automatización
async function executeRuleAction(rule, deal) {
  const { config, tipo } = rule;
  logFile(`🤖 [Workflow] Ejecutando "${rule.nombre}" para deal ${deal.id} (Tipo: ${tipo})`);

  try {
    // Reemplazo de variables comunes
    const replaceVars = (text) => {
      if (!text) return "";
      let t = text;
      // Tratar de obtener el nombre del contacto si no está en el payload del deal
      const nombre = deal.contactos?.nombre || "Cliente";
      t = t.replace(/{nombre}/g, nombre);
      t = t.replace(/{valor}/g, deal.valor || "0");
      t = t.replace(/{titulo}/g, deal.titulo || "");
      return t;
    };

    switch (tipo) {
      case 'change_stage':
        if (config.etapa_destino) {
          await supabase.from('deals').update({ etapa_id: config.etapa_destino }).eq('id', deal.id);
          logFile(`✅ [Workflow] Etapa cambiada a ${config.etapa_destino}`);
        }
        break;

      case 'change_resp':
        if (config.responsable_id) {
          await supabase.from('deals').update({ responsable: config.responsable_id }).eq('id', deal.id);
          logFile(`✅ [Workflow] Responsable cambiado a ${config.responsable_id}`);
        }
        break;

      case 'mod_item':
        if (config.campos && config.campos.length > 0) {
          const updates = {};
          config.campos.forEach(f => {
            updates[f.id] = replaceVars(f.value);
          });
          await supabase.from('deals').update(updates).eq('id', deal.id);
          logFile(`✅ [Workflow] Campos actualizados en deal: ${Object.keys(updates).join(', ')}`);
        }
        break;

      case 'upd_contact':
        if (deal.contacto_id && config.campos && config.campos.length > 0) {
          const updates = {};
          config.campos.forEach(f => {
            updates[f.id] = replaceVars(f.value);
          });
          await supabase.from('contactos').update(updates).eq('id', deal.contacto_id);
          logFile(`✅ [Workflow] Contacto actualizado`);
        }
        break;

      case 'upd_company':
        if (deal.empresa_id && config.campos && config.campos.length > 0) {
          const updates = {};
          config.campos.forEach(f => {
            updates[f.id] = replaceVars(f.value);
          });
          await supabase.from('empresas').update(updates).eq('id', deal.empresa_id);
          logFile(`✅ [Workflow] Empresa actualizada`);
        }
        break;

      case 'create_task':
        await supabase.from('tareas').insert({
          titulo: replaceVars(config.titulo_tarea) || "Tarea automática",
          descripcion: replaceVars(config.desc_tarea) || "",
          user_id: deal.user_id,
          org_id: deal.org_id,
          estado: 'pendiente',
          prioridad: 'media',
          vencimiento: new Date(Date.now() + 86400000).toISOString().split('T')[0]
        });
        logFile(`✅ [Workflow] Tarea creada: ${config.titulo_tarea}`);
        break;

      case 'notif_user':
        await supabase.from('notificaciones').insert({
          user_id: deal.user_id,
          org_id: deal.org_id,
          titulo: rule.nombre,
          mensaje: replaceVars(config.mensaje) || "Se activó una automatización",
          leida: false,
          tipo: 'sistema'
        });
        if (deal.org_id) io.to(`org_${deal.org_id}`).emit('nueva_notificacion', { user_id: deal.user_id });
        logFile(`✅ [Workflow] Notificación enviada al usuario`);
        break;

      case 'delete_item':
        await supabase.from('deals').delete().eq('id', deal.id);
        logFile(`✅ [Workflow] Deal eliminado`);
        break;

      case 'archive_deal':
        await supabase.from('deals').update({ etapa_id: 'archivado' }).eq('id', deal.id);
        logFile(`✅ [Workflow] Deal archivado`);
        break;

      case 'add_tag':
        if (config.tag) {
          const currentTags = Array.isArray(deal.etiquetas) ? deal.etiquetas : [];
          if (!currentTags.includes(config.tag)) {
            await supabase.from('deals').update({ etiquetas: [...currentTags, config.tag] }).eq('id', deal.id);
            logFile(`✅ [Workflow] Etiqueta añadida: ${config.tag}`);
          }
        }
        break;

      case 'remove_tag':
        if (config.tag) {
          const currentTags = Array.isArray(deal.etiquetas) ? deal.etiquetas : [];
          if (currentTags.includes(config.tag)) {
            await supabase.from('deals').update({ etiquetas: currentTags.filter(t => t !== config.tag) }).eq('id', deal.id);
            logFile(`✅ [Workflow] Etiqueta quitada: ${config.tag}`);
          }
        }
        break;

      case 'enviar_wa':
        if (config.mensaje) {
          const phone = await getPhoneFromDeal(deal.id);
          const accId = config.account_id;
          const instance = whatsappInstances[accId];
          if (phone && instance && instance.ready) {
            const finalMsg = replaceVars(config.mensaje);
            // Asegurar formato de WhatsApp (quitar símbolos no numéricos y añadir @c.us)
            const cleanPhone = phone.replace(/\D/g, '');
            await instance.client.sendMessage(`${cleanPhone}@c.us`, finalMsg);
            logFile(`✅ [Workflow] WhatsApp enviado desde ${accId} a ${cleanPhone}`);
          } else {
            logFile(`⚠️ [Workflow] Falló envío WA: Teléfono: ${!!phone}, Cuenta: ${accId}, Lista: ${!!instance?.ready}`);
          }
        }
        break;

      case 'enviar_email':
        // 1. Determinar qué cuenta usar
        let mailAccId = config.account_id;
        let query = supabase.from('email_accounts').select('*').eq('active', true);

        if (mailAccId) query = query.eq('id', mailAccId);
        else query = query.eq('user_id', deal.user_id);

        const { data: accounts } = await query.limit(1);

        if (accounts && accounts[0]) {
          const acc = accounts[0];
          const toEmail = deal.contactos?.email || "";

          if (toEmail) {
            logFile(`📧 [Workflow] Enviando email automático desde ${acc.email} para ${toEmail}`);

            let transporterConfig = {
              host: acc.smtp_host || (acc.provider === 'google' ? 'smtp.gmail.com' : 'smtp.office365.com'),
              port: acc.smtp_port || (acc.provider === 'google' ? 465 : 587),
              secure: (acc.smtp_port === 465) || (acc.provider === 'google'),
            };

            if (acc.access_token) {
              let token = acc.access_token;
              if (acc.expires_at && new Date(acc.expires_at) <= new Date()) {
                token = await refreshAccessToken(acc.id);
              }
              transporterConfig.auth = { type: 'OAuth2', user: acc.email, accessToken: token };
            } else {
              transporterConfig.auth = { user: acc.email, pass: acc.password_hash };
            }

            const transporter = nodemailer.createTransport(transporterConfig);
            await transporter.sendMail({
              from: `"${acc.email}" <${acc.email}>`,
              to: toEmail,
              subject: replaceVars(config.asunto || "Seguimiento CRM"),
              text: replaceVars(config.mensaje),
              html: replaceVars(config.html) || replaceVars(config.mensaje)?.replace(/\n/g, '<br>')
            });

            logFile(`✅ [Workflow] Email enviado con éxito`);
          }
        }
        break;

      case 'run_webhook':
        if (config.url) {
          try {
            await axios.post(config.url, {
              deal,
              event: rule.nombre,
              timestamp: new Date().toISOString()
            });
            logFile(`✅ [Workflow] Webhook enviado a ${config.url}`);
          } catch (e) {
            logFile(`❌ [Workflow] Error en Webhook: ${e.message}`);
          }
        }
        break;

      case 'data_clean':
        if (config.campo && config.metodo) {
          let val = deal[config.campo];
          if (typeof val === 'string') {
            if (config.metodo === 'upper') val = val.toUpperCase();
            if (config.metodo === 'lower') val = val.toLowerCase();
            if (config.metodo === 'trim') val = val.trim();
            await supabase.from('deals').update({ [config.campo]: val }).eq('id', deal.id);
            logFile(`✅ [Workflow] Datos limpiados en ${config.campo} (${config.metodo})`);
          }
        }
        break;

      default:
        logFile(`⚠️ [Workflow] Tipo de acción no soportado: ${tipo}`);
    }
  } catch (err) {
    logFile(`❌ [Workflow Error] Error ejecutando ${rule.nombre}: ${err.message}`);
  }
}


// Listener de tiempo real para DEALS
supabase
  .channel('workflow_engine')
  .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'deals' }, async (payload) => {
    logFile(`🔔 [Realtime] Cambio detectado en tabla 'deals'`);
    const oldDeal = payload.old;
    const newDeal = payload.new;

    if (oldDeal && newDeal && oldDeal.etapa_id !== newDeal.etapa_id) {
      logFile(`🔔 [Workflow] Cambio de etapa en deal ${newDeal.id}: ${oldDeal.etapa_id} -> ${newDeal.etapa_id}`);

      const { data: rules, error } = await supabase
        .from('automatizaciones')
        .select('*')
        .eq('etapa_id', newDeal.etapa_id)
        .eq('activo', true);

      if (!error && rules && rules.length > 0) {
        logFile(`⚙️ [Workflow] ${rules.length} reglas encontradas.`);
        for (const rule of rules) {
          if (evaluateConditions(rule.config || {}, newDeal)) {
            await executeRuleAction(rule, newDeal);
          } else {
            logFile(`⏭️ [Workflow] Condiciones no cumplidas para rule: ${rule.nombre}`);
          }
        }
      }
    } else {
      logFile(`ℹ️ [Workflow] Update recibido pero no hay cambio de etapa o falta payload (Old: ${!!oldDeal}, New: ${!!newDeal})`);
    }
  })
  .subscribe();

const { initTelegram } = require('./telegram');
initTelegram(app, io, logFile, supabase);

const { initMeta } = require('./meta');
initMeta(app, io, logFile);

const port = process.env.PORT || 3001;
server.listen(port, '0.0.0.0', () => {
  logFile(`🚀 Server CRM corriendo en puerto ${port} (0.0.0.0)`);
});

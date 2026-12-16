const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');

let TelegramClient, Api, StringSession, NewMessage, bigInt;
try {
  ({ TelegramClient, Api } = require('telegram'));
  ({ StringSession } = require('telegram/sessions'));
  ({ NewMessage } = require('telegram/events'));
  bigInt = require('big-integer');
} catch (e) {
  console.warn('⚠️ [Telegram] Paquete "telegram" no instalado aún:', e.message);
}

const SESSIONS_DIR = path.join(__dirname, 'tg-sessions');
if (!fs.existsSync(SESSIONS_DIR)) fs.mkdirSync(SESSIONS_DIR, { recursive: true });

const CONFIG_FILE = path.join(SESSIONS_DIR, 'config.json');

// Estado en memoria por orgId
const tgInstances = {}; // { [orgId]: { client, ready, user, qr, qrUrl, qrInProgress, pending2FA, meId } }

function readSavedConfig() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
      if (cfg.apiId && cfg.apiHash) return { apiId: Number(cfg.apiId), apiHash: String(cfg.apiHash).trim() };
    }
  } catch (_) {}
  if (process.env.TELEGRAM_API_ID && process.env.TELEGRAM_API_HASH) {
    return { apiId: Number(process.env.TELEGRAM_API_ID), apiHash: String(process.env.TELEGRAM_API_HASH).trim() };
  }
  return null;
}

function saveConfig(apiId, apiHash) {
  const clean = { apiId: Number(apiId), apiHash: String(apiHash).trim() };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(clean, null, 2), 'utf8');
  return clean;
}

function sessionPath(orgId) {
  const safe = String(orgId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(SESSIONS_DIR, `session_${safe}.json`);
}

function loadSavedSession(orgId) {
  try {
    const p = sessionPath(orgId);
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (_) {}
  return null;
}

function saveSession(orgId, data) {
  fs.writeFileSync(sessionPath(orgId), JSON.stringify(data, null, 2), 'utf8');
}

function deleteSession(orgId) {
  try {
    const p = sessionPath(orgId);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  } catch (_) {}
}

function formatPeerId(peer) {
  if (!peer) return '';
  if (peer.userId !== undefined) return String(peer.userId);
  if (peer.chatId !== undefined) return `-${String(peer.chatId)}`;
  if (peer.channelId !== undefined) return `-100${String(peer.channelId)}`;
  return String(peer);
}

function extractUserSummary(me) {
  if (!me) return null;
  const fullName = [me.firstName, me.lastName].filter(Boolean).join(' ').trim() || me.username || 'Usuario Telegram';
  return {
    id: String(me.id),
    name: fullName,
    username: me.username || '',
    phone: me.phone ? (String(me.phone).startsWith('+') ? String(me.phone) : `+${me.phone}`) : ''
  };
}

function initTelegram(app, io, logFile = console.log) {
  if (!TelegramClient) {
    logFile('⚠️ [TG] Módulo Telegram deshabilitado (falta npm install telegram).');
    return;
  }

  const emitOrg = (orgId, event, payload) => {
    if (orgId) io.to(`org_${orgId}`).emit(event, payload);
    else io.emit(event, payload);
  };

  const attachRealtimeListener = (orgId, client, meId) => {
    client.addEventHandler(async (event) => {
      try {
        const msg = event.message;
        if (!msg) return;
        const chatId = formatPeerId(msg.peerId) || String(event.chatId || '');
        if (!chatId || chatId === String(meId)) return;

        let senderName = '';
        let senderUsername = '';
        let senderPhone = '';
        try {
          const chat = await msg.getChat();
          if (chat?.broadcast) return; // Ignorar canales broadcast
          senderName = [chat?.firstName, chat?.lastName].filter(Boolean).join(' ').trim() || chat?.title || chat?.username || chatId;
          senderUsername = chat?.username || '';
          senderPhone = chat?.phone ? `+${chat.phone}` : '';
        } catch (_) {}

        const payload = {
          orgId,
          id: String(msg.id),
          chatId,
          body: msg.message || (msg.media ? '📎 Archivo multimedia' : ''),
          fromMe: Boolean(msg.out),
          timestamp: msg.date || Math.floor(Date.now() / 1000),
          hasMedia: Boolean(msg.media),
          chatName: senderName,
          username: senderUsername,
          phone: senderPhone
        };
        emitOrg(orgId, 'telegram_message', payload);
      } catch (err) {
        logFile(`⚠️ [TG Event] ${err.message}`);
      }
    }, new NewMessage({}));
  };

  const resolveDialogs = async (client, meId, instRef = null) => {
    const dialogs = await client.getDialogs({ limit: 50 });
    const list = [];
    if (instRef && !instRef.entities) instRef.entities = {};
    for (const d of dialogs) {
      if (!d || !d.entity) continue;
      const entity = d.entity;
      // Omitir canales broadcast y Mensajes Guardados (chat propio)
      if (entity.className === 'Channel' && entity.broadcast) continue;
      const idStr = String(d.id);
      if (idStr === String(meId)) continue;
      if (instRef) instRef.entities[idStr] = d.inputEntity || entity;

      const isGroup = Boolean(d.isGroup);
      const name = d.title || [entity.firstName, entity.lastName].filter(Boolean).join(' ').trim() || entity.username || idStr;
      const username = entity.username || '';
      const phone = entity.phone ? `+${entity.phone}` : '';
      const lastMsg = d.message;

      list.push({
        id: idStr,
        name,
        username,
        phone,
        isGroup,
        unreadCount: d.unreadCount || 0,
        timestamp: lastMsg?.date || d.date || 0,
        lastMessage: {
          body: lastMsg?.message || (lastMsg?.media ? '📎 Archivo multimedia' : ''),
          fromMe: Boolean(lastMsg?.out)
        }
      });
    }
    return list.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  };

  // Restaurar sesiones guardadas al iniciar el servidor
  const restoreExistingSessions = async () => {
    const cfg = readSavedConfig();
    if (!cfg) return;
    try {
      const files = fs.readdirSync(SESSIONS_DIR).filter(f => f.startsWith('session_') && f.endsWith('.json'));
      for (const file of files) {
        try {
          const saved = JSON.parse(fs.readFileSync(path.join(SESSIONS_DIR, file), 'utf8'));
          if (!saved?.sessionString || !saved?.orgId) continue;
          const orgId = saved.orgId;
          logFile(`🔄 [TG] Restaurando sesión guardada para org ${orgId}...`);
          const client = new TelegramClient(new StringSession(saved.sessionString), saved.apiId || cfg.apiId, saved.apiHash || cfg.apiHash, {
            connectionRetries: 5,
            useWSS: false
          });
          client.setLogLevel('none');
          await client.connect();
          const authorized = await client.checkAuthorization();
          if (authorized) {
            const me = await client.getMe();
            const user = extractUserSummary(me);
            tgInstances[orgId] = { client, ready: true, user, meId: String(me.id), qr: '', qrInProgress: false };
            attachRealtimeListener(orgId, client, String(me.id));
            logFile(`✅ [TG] Sesión restaurada: ${user.name} (${user.phone || '@' + user.username})`);
          } else {
            await client.disconnect().catch(() => {});
            deleteSession(orgId);
          }
        } catch (err) {
          logFile(`⚠️ [TG Restore] Error con ${file}: ${err.message}`);
        }
      }
    } catch (e) {
      logFile(`⚠️ [TG RestoreDir] ${e.message}`);
    }
  };
  setTimeout(restoreExistingSessions, 2500);

  // Iniciar flujo QR real de Telegram
  const startQrLogin = async (orgId, forceNew = false) => {
    const cfg = readSavedConfig();
    if (!cfg) {
      emitOrg(orgId, 'telegram_config_needed', { orgId });
      return { ok: false, needsConfig: true };
    }

    const existing = tgInstances[orgId];
    if (existing?.ready && !forceNew) {
      emitOrg(orgId, 'telegram_ready', { orgId, user: existing.user });
      return { ok: true, ready: true, user: existing.user };
    }
    if (existing?.qrInProgress && !forceNew) {
      if (existing.qr) emitOrg(orgId, 'telegram_qr', { orgId, qr: existing.qr, url: existing.qrUrl });
      return { ok: true, qrInProgress: true };
    }

    if (existing?.client) {
      try { await existing.client.disconnect(); } catch (_) {}
    }

    const client = new TelegramClient(new StringSession(''), cfg.apiId, cfg.apiHash, {
      connectionRetries: 5,
      useWSS: false
    });
    client.setLogLevel('none');

    const inst = {
      client,
      ready: false,
      user: null,
      meId: null,
      qr: '',
      qrUrl: '',
      qrInProgress: true,
      pending2FA: null
    };
    tgInstances[orgId] = inst;

    logFile(`📱 [TG] Generando código QR de inicio de sesión para org ${orgId}...`);

    (async () => {
      try {
        await client.connect();
        await client.signInUserWithQrCode(
          { apiId: cfg.apiId, apiHash: cfg.apiHash },
          {
            qrCode: async (code) => {
              if (tgInstances[orgId] !== inst) return;
              const b64 = Buffer.from(code.token).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
              const qrUrl = `tg://login?token=${b64}`;
              const qrDataUrl = await QRCode.toDataURL(qrUrl, { width: 260, margin: 2, color: { dark: '#111111', light: '#FFFFFF' } });
              inst.qr = qrDataUrl;
              inst.qrUrl = qrUrl;
              logFile(`📲 [TG] Código QR emitido para org ${orgId}`);
              emitOrg(orgId, 'telegram_qr', { orgId, qr: qrDataUrl, url: qrUrl, expires: code.expires });
            },
            password: async (hint) => {
              logFile(`🔐 [TG] Se requiere contraseña 2FA para org ${orgId}`);
              emitOrg(orgId, 'telegram_2fa_required', { orgId, hint: hint || '' });
              return await new Promise((resolve, reject) => {
                inst.pending2FA = { resolve, reject };
              });
            },
            onError: (err) => {
              logFile(`⚠️ [TG QR Loop] ${err.message}`);
              if (String(err.message || '').includes('AUTH_TOKEN_EXPIRED')) return false;
              emitOrg(orgId, 'telegram_error', { orgId, error: err.message });
              return false;
            }
          }
        );

        const me = await client.getMe();
        const user = extractUserSummary(me);
        const sessionString = client.session.save();
        saveSession(orgId, { orgId, apiId: cfg.apiId, apiHash: cfg.apiHash, sessionString, user });

        inst.ready = true;
        inst.qr = '';
        inst.qrUrl = '';
        inst.qrInProgress = false;
        inst.user = user;
        inst.meId = String(me.id);

        attachRealtimeListener(orgId, client, String(me.id));
        logFile(`✅ [TG] Conectado por QR: ${user.name} (${user.phone || '@' + user.username})`);
        emitOrg(orgId, 'telegram_ready', { orgId, user });
      } catch (err) {
        inst.qrInProgress = false;
        logFile(`❌ [TG QR Error] ${err.message}`);
        emitOrg(orgId, 'telegram_error', { orgId, error: err.message });
      }
    })();

    return { ok: true, started: true };
  };

  // ── ENDPOINTS HTTP ────────────────────────────────────────────────────────
  app.get('/api/telegram/status', (req, res) => {
    const orgId = String(req.query.orgId || 'default');
    const cfg = readSavedConfig();
    const inst = tgInstances[orgId];
    res.json({
      ok: true,
      configured: Boolean(cfg),
      ready: Boolean(inst?.ready),
      user: inst?.user || null,
      qr: inst?.qr || '',
      qrInProgress: Boolean(inst?.qrInProgress)
    });
  });

  app.post('/api/telegram/config', async (req, res) => {
    const { apiId, apiHash, orgId = 'default' } = req.body || {};
    const numId = Number(apiId);
    if (!numId || !apiHash || String(apiHash).trim().length < 10) {
      return res.status(400).json({ ok: false, error: 'API ID (numérico) y API Hash válidos son requeridos.' });
    }
    try {
      saveConfig(numId, String(apiHash).trim());
      logFile(`⚙️ [TG] Credenciales API guardadas (API ID: ${numId})`);
      await startQrLogin(String(orgId), true);
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  app.post('/api/telegram/start-qr', async (req, res) => {
    const orgId = String(req.body?.orgId || 'default');
    const force = Boolean(req.body?.force);
    const out = await startQrLogin(orgId, force);
    res.json(out);
  });

  app.post('/api/telegram/2fa', (req, res) => {
    const { orgId = 'default', password } = req.body || {};
    const inst = tgInstances[String(orgId)];
    if (!inst?.pending2FA) return res.status(400).json({ ok: false, error: 'No hay solicitud de contraseña 2FA activa.' });
    const { resolve } = inst.pending2FA;
    inst.pending2FA = null;
    resolve(String(password || ''));
    res.json({ ok: true });
  });

  app.post('/api/telegram/disconnect', async (req, res) => {
    const orgId = String(req.body?.orgId || 'default');
    const inst = tgInstances[orgId];
    try {
      if (inst?.client) {
        try { await inst.client.invoke(new Api.auth.LogOut()); } catch (_) {}
        try { await inst.client.disconnect(); } catch (_) {}
      }
      delete tgInstances[orgId];
      deleteSession(orgId);
      emitOrg(orgId, 'telegram_disconnected', { orgId });
      logFile(`🔌 [TG] Sesión desconectada para org ${orgId}`);
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  app.get('/api/telegram/chats', async (req, res) => {
    const orgId = String(req.query.orgId || 'default');
    const inst = tgInstances[orgId];
    if (!inst?.ready || !inst.client) return res.status(400).json({ ok: false, error: 'Telegram no conectado' });
    try {
      const chats = await resolveDialogs(inst.client, inst.meId, inst);
      res.json({ ok: true, chats });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  const resolvePeerEntity = async (inst, chatId) => {
    if (inst?.entities?.[chatId]) return inst.entities[chatId];
    const parsed = bigInt ? bigInt(String(chatId)) : Number(chatId);
    try {
      return await inst.client.getInputEntity(parsed);
    } catch (_) {
      return parsed;
    }
  };

  app.get('/api/telegram/messages', async (req, res) => {
    const orgId = String(req.query.orgId || 'default');
    const chatId = String(req.query.chatId || '');
    const inst = tgInstances[orgId];
    if (!inst?.ready || !inst.client || !chatId) return res.status(400).json({ ok: false, error: 'Falta sesión o chatId' });
    try {
      const entity = await resolvePeerEntity(inst, chatId);
      const raw = await inst.client.getMessages(entity, { limit: 50 });
      const messages = (raw || []).reverse().map(m => ({
        id: String(m.id),
        chatId,
        body: m.message || (m.media ? '📎 Archivo multimedia' : ''),
        fromMe: Boolean(m.out),
        timestamp: m.date || Math.floor(Date.now() / 1000),
        hasMedia: Boolean(m.media)
      }));
      res.json({ ok: true, messages });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  app.post('/api/telegram/send', async (req, res) => {
    const { orgId = 'default', chatId, text } = req.body || {};
    const inst = tgInstances[String(orgId)];
    if (!inst?.ready || !inst.client || !chatId || !text) {
      return res.status(400).json({ ok: false, error: 'Falta sesión activa, chatId o mensaje' });
    }
    try {
      const entity = await resolvePeerEntity(inst, String(chatId));
      const sent = await inst.client.sendMessage(entity, { message: String(text) });
      const msgObj = {
        orgId: String(orgId),
        id: String(sent?.id || Date.now()),
        chatId: String(chatId),
        body: String(text),
        fromMe: true,
        timestamp: sent?.date || Math.floor(Date.now() / 1000)
      };
      emitOrg(String(orgId), 'telegram_message', msgObj);
      res.json({ ok: true, message: msgObj });
    } catch (e) {
      logFile(`❌ [TG Send Error] ${e.message}`);
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  // ── SOCKET EVENTS ─────────────────────────────────────────────────────────
  io.on('connection', (socket) => {
    socket.on('telegram_get_status', ({ orgId = 'default' } = {}) => {
      const cfg = readSavedConfig();
      const inst = tgInstances[String(orgId)];
      if (!cfg) return socket.emit('telegram_config_needed', { orgId });
      if (inst?.ready) return socket.emit('telegram_ready', { orgId, user: inst.user });
      if (inst?.qr) return socket.emit('telegram_qr', { orgId, qr: inst.qr, url: inst.qrUrl });
      startQrLogin(String(orgId), false);
    });

    socket.on('telegram_start_qr', ({ orgId = 'default', force = false } = {}) => {
      startQrLogin(String(orgId), force);
    });
  });

  logFile('✈️ [TG] Módulo Telegram QR (MTProto) inicializado.');
}

module.exports = { initTelegram };

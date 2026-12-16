const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const axios = require('axios');

const META_DIR = path.join(__dirname, 'meta-sessions');
const MEDIA_DIR = path.join(META_DIR, 'media');
if (!fs.existsSync(META_DIR)) fs.mkdirSync(META_DIR, { recursive: true });
if (!fs.existsSync(MEDIA_DIR)) fs.mkdirSync(MEDIA_DIR, { recursive: true });

const CONFIG_FILE = path.join(META_DIR, 'config.json');
const GRAPH_FB = 'https://graph.facebook.com/v21.0';
const GRAPH_IG = 'https://graph.instagram.com/v21.0';

// Caché en memoria de perfiles y selecciones temporales de OAuth
const profileCache = new Map();
const pendingOAuthSelections = new Map();

function readMetaConfig() {
  let fileCfg = {};
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      fileCfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) || {};
    }
  } catch (_) {}
  const appId = String(fileCfg.appId || process.env.META_APP_ID || '').trim();
  const appSecret = String(fileCfg.appSecret || process.env.META_APP_SECRET || '').trim();
  const verifyToken = String(fileCfg.verifyToken || process.env.META_VERIFY_TOKEN || 'ensing_meta_webhook_2026').trim();
  return { appId, appSecret, verifyToken };
}

function saveMetaConfig({ appId, appSecret, verifyToken }) {
  const current = readMetaConfig();
  const next = {
    appId: appId !== undefined ? String(appId).trim() : current.appId,
    appSecret: appSecret !== undefined && String(appSecret).trim() ? String(appSecret).trim() : current.appSecret,
    verifyToken: verifyToken !== undefined && String(verifyToken).trim() ? String(verifyToken).trim() : (current.verifyToken || 'ensing_meta_webhook_2026')
  };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

function safeOrg(orgId) {
  return String(orgId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
}

function accountsFile(orgId) {
  return path.join(META_DIR, `accounts_${safeOrg(orgId)}.json`);
}

function readOrgAccounts(orgId) {
  try {
    const p = accountsFile(orgId);
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8')) || {};
  } catch (_) {}
  return {};
}

function saveOrgAccounts(orgId, data) {
  fs.writeFileSync(accountsFile(orgId), JSON.stringify(data || {}, null, 2), 'utf8');
}

function listAllOrgAccounts() {
  const out = [];
  try {
    const files = fs.readdirSync(META_DIR).filter(f => f.startsWith('accounts_') && f.endsWith('.json'));
    for (const f of files) {
      try {
        const data = JSON.parse(fs.readFileSync(path.join(META_DIR, f), 'utf8'));
        const orgId = data._orgId || f.replace(/^accounts_/, '').replace(/\.json$/, '');
        out.push({ orgId, data });
      } catch (_) {}
    }
  } catch (_) {}
  return out;
}

function localMessagesFile(orgId, channel) {
  return path.join(META_DIR, `msgs_${safeOrg(orgId)}_${channel}.json`);
}

function readLocalCache(orgId, channel) {
  try {
    const p = localMessagesFile(orgId, channel);
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8')) || { chats: {}, messages: {} };
  } catch (_) {}
  return { chats: {}, messages: {} };
}

function saveLocalCache(orgId, channel, cache) {
  try {
    fs.writeFileSync(localMessagesFile(orgId, channel), JSON.stringify(cache, null, 2), 'utf8');
  } catch (_) {}
}

function appendCachedMessage(orgId, channel, chatMeta, msg) {
  const cache = readLocalCache(orgId, channel);
  const key = String(chatMeta.recipientId || chatMeta.id);
  const prevChat = cache.chats[key] || {};
  cache.chats[key] = {
    ...prevChat,
    id: chatMeta.id || prevChat.id || key,
    conversationId: chatMeta.conversationId || prevChat.conversationId || '',
    recipientId: key,
    name: chatMeta.name || prevChat.name || (channel === 'instagram' ? `Usuario IG ${key.slice(-5)}` : `Usuario FB ${key.slice(-5)}`),
    username: chatMeta.username || prevChat.username || '',
    picture: chatMeta.picture || prevChat.picture || '',
    timestamp: msg.timestamp || Math.floor(Date.now() / 1000),
    lastMessage: { body: msg.body || '', fromMe: Boolean(msg.fromMe) },
    unreadCount: msg.fromMe ? 0 : ((prevChat.unreadCount || 0) + 1)
  };
  const list = cache.messages[key] || [];
  if (!list.some(m => String(m.id) === String(msg.id))) {
    list.push(msg);
    if (list.length > 200) list.splice(0, list.length - 200);
    cache.messages[key] = list;
  }
  saveLocalCache(orgId, channel, cache);
  return cache.chats[key];
}

function getPublicBaseUrl(req) {
  if (process.env.PUBLIC_SERVER_URL) return process.env.PUBLIC_SERVER_URL.replace(/\/$/, '');
  const proto = String(req?.headers?.['x-forwarded-proto'] || req?.protocol || 'https').split(',')[0].trim();
  const host = String(req?.headers?.['x-forwarded-host'] || req?.get?.('host') || '103-89-13-146.us-mi-cloud-xip.com').trim();
  if (/localhost|127\.0\.0\.1/.test(host)) return 'https://103-89-13-146.us-mi-cloud-xip.com';
  return `${proto}://${host}`;
}

function extractMetaErr(err) {
  const e = err?.response?.data?.error;
  if (e) {
    const code = e.code ? ` (código ${e.code})` : '';
    return `${e.message || 'Error de Meta Graph API'}${code}`;
  }
  return err?.message || 'Error comunicándose con Meta';
}

function normalizeAttachments(rawList) {
  const arr = Array.isArray(rawList) ? rawList : (rawList?.data || []);
  return arr.map(a => {
    // Formato Graph API /messages
    if (a.image_data?.url) return { type: 'image', url: a.image_data.url, name: a.name || 'imagen.jpg' };
    if (a.video_data?.url) return { type: 'video', url: a.video_data.url, name: a.name || 'video.mp4' };
    if (a.file_url) {
      const mime = String(a.mime_type || '');
      const type = mime.startsWith('audio/') ? 'audio' : mime.startsWith('video/') ? 'video' : mime.startsWith('image/') ? 'image' : 'file';
      return { type, url: a.file_url, name: a.name || 'archivo', mimeType: mime };
    }
    // Formato Webhook messaging.message.attachments
    if (a.payload?.url) {
      return { type: a.type || 'file', url: a.payload.url, name: a.title || a.type || 'archivo' };
    }
    return null;
  }).filter(Boolean);
}

function attachmentSummaryText(attachments) {
  if (!attachments || !attachments.length) return '';
  const t = attachments[0].type;
  if (t === 'image') return 'Imagen adjunta';
  if (t === 'audio') return 'Mensaje de voz / Audio';
  if (t === 'video') return 'Video adjunto';
  return `Archivo: ${attachments[0].name || 'documento'}`;
}

async function subscribePageWebhook(pageId, pageAccessToken, logFile) {
  try {
    await axios.post(`${GRAPH_FB}/${pageId}/subscribed_apps`, null, {
      params: {
        subscribed_fields: 'messages,messaging_postbacks,message_reads,message_deliveries',
        access_token: pageAccessToken
      }
    });
    logFile(`✅ [Meta] Página ${pageId} suscrita automáticamente al Webhook.`);
    return true;
  } catch (err) {
    logFile(`⚠️ [Meta] No se pudo suscribir webhook automáticamente en página ${pageId}: ${extractMetaErr(err)}`);
    return false;
  }
}

async function resolveSenderProfile(senderId, channel, account) {
  const cacheKey = `${channel}:${senderId}`;
  if (profileCache.has(cacheKey)) return profileCache.get(cacheKey);
  try {
    const base = (channel === 'instagram' && account.loginType === 'instagram') ? GRAPH_IG : GRAPH_FB;
    const fields = channel === 'instagram' ? 'name,username,profile_pic' : 'first_name,last_name,name,profile_pic';
    const { data } = await axios.get(`${base}/${senderId}`, {
      params: { fields, access_token: account.accessToken },
      timeout: 6000
    });
    const fullName = data.name || [data.first_name, data.last_name].filter(Boolean).join(' ').trim() || data.username || '';
    const prof = {
      name: fullName,
      username: data.username || '',
      picture: data.profile_pic || ''
    };
    profileCache.set(cacheKey, prof);
    return prof;
  } catch (_) {
    return { name: '', username: '', picture: '' };
  }
}

function sanitizeAccountForClient(acc) {
  if (!acc) return null;
  return {
    pageId: acc.pageId || '',
    pageName: acc.pageName || '',
    igAccountId: acc.igAccountId || '',
    username: acc.username || '',
    name: acc.name || acc.pageName || '',
    picture: acc.picture || '',
    loginType: acc.loginType || 'page',
    appSubscribed: Boolean(acc.appSubscribed),
    connectedAt: acc.connectedAt || ''
  };
}

function initMeta(app, io, logFile = console.log) {
  const emitOrg = (orgId, event, payload) => {
    if (orgId) io.to(`org_${orgId}`).emit(event, payload);
    else io.emit(event, payload);
  };

  // ── SERVIR ARCHIVOS TEMPORALES ENVIADOS A META ─────────────────────────────
  app.get('/api/meta/media/:fileName', (req, res) => {
    const safe = path.basename(String(req.params.fileName || ''));
    const full = path.join(MEDIA_DIR, safe);
    if (!fs.existsSync(full)) return res.status(404).send('Not found');
    res.sendFile(full);
  });

  // ── ESTADO Y CONFIGURACIÓN META ────────────────────────────────────────────
  app.get('/api/meta/status', (req, res) => {
    const orgId = String(req.query.orgId || 'default');
    const cfg = readMetaConfig();
    const accounts = readOrgAccounts(orgId);
    const baseUrl = getPublicBaseUrl(req);
    res.json({
      ok: true,
      hasOAuth: Boolean(cfg.appId && cfg.appSecret),
      appId: cfg.appId || '',
      verifyToken: cfg.verifyToken,
      webhookUrl: `${baseUrl}/api/meta/webhook`,
      oauthCallbackUrl: `${baseUrl}/api/meta/oauth/callback`,
      facebook: sanitizeAccountForClient(accounts.facebook),
      instagram: sanitizeAccountForClient(accounts.instagram)
    });
  });

  app.post('/api/meta/config', (req, res) => {
    const { appId, appSecret, verifyToken } = req.body || {};
    try {
      const saved = saveMetaConfig({ appId, appSecret, verifyToken });
      logFile(`⚙️ [Meta] Configuración OAuth/Webhook guardada (App ID: ${saved.appId || 'sin configurar'})`);
      res.json({
        ok: true,
        hasOAuth: Boolean(saved.appId && saved.appSecret),
        appId: saved.appId,
        verifyToken: saved.verifyToken
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // ── OAUTH 1-CLICK CON META / FACEBOOK ──────────────────────────────────────
  app.get('/api/meta/oauth/start', (req, res) => {
    const cfg = readMetaConfig();
    if (!cfg.appId || !cfg.appSecret) {
      return res.status(400).send('Faltan META_APP_ID y META_APP_SECRET. Configúralos primero en el CRM.');
    }
    const orgId = String(req.query.orgId || 'default');
    const channel = String(req.query.channel || 'facebook');
    const baseUrl = getPublicBaseUrl(req);
    const redirectUri = `${baseUrl}/api/meta/oauth/callback`;
    const state = Buffer.from(JSON.stringify({ orgId, channel })).toString('base64url');
    const scopes = [
      'pages_show_list',
      'pages_messaging',
      'pages_read_engagement',
      'pages_manage_metadata',
      'instagram_basic',
      'instagram_manage_messages'
    ].join(',');
    const url = `https://www.facebook.com/v21.0/dialog/oauth?client_id=${encodeURIComponent(cfg.appId)}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent(scopes)}&response_type=code&state=${encodeURIComponent(state)}`;
    res.redirect(url);
  });

  app.get('/api/meta/oauth/callback', async (req, res) => {
    const sendPopupResponse = (payload) => {
      const json = JSON.stringify(payload).replace(/</g, '\\u003c');
      res.send(`<!doctype html><html><head><meta charset="utf-8"><title>Meta OAuth</title></head><body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#fff;color:#111">
        <div style="text-align:center;max-width:420px;padding:24px;border:1px solid #e5e7eb;border-radius:10px">
          <h3 style="margin:0 0 8px">${payload.ok ? 'Conexión completada' : 'Error de conexión'}</h3>
          <p style="margin:0;color:#555;font-size:13px">${payload.message || payload.error || 'Puedes cerrar esta ventana.'}</p>
        </div>
        <script>
          try { if (window.opener) window.opener.postMessage({ type: 'meta_oauth_result', ...${json} }, '*'); } catch(e) {}
          setTimeout(() => window.close(), 1200);
        </script>
      </body></html>`);
    };

    try {
      if (req.query.error) {
        return sendPopupResponse({ ok: false, error: req.query.error_description || req.query.error });
      }
      const code = String(req.query.code || '');
      let stateObj = { orgId: 'default', channel: 'facebook' };
      try { stateObj = JSON.parse(Buffer.from(String(req.query.state || ''), 'base64url').toString('utf8')); } catch (_) {}

      const cfg = readMetaConfig();
      const baseUrl = getPublicBaseUrl(req);
      const redirectUri = `${baseUrl}/api/meta/oauth/callback`;

      // 1. Intercambiar code por User Access Token
      const tokRes = await axios.get(`${GRAPH_FB}/oauth/access_token`, {
        params: { client_id: cfg.appId, client_secret: cfg.appSecret, redirect_uri: redirectUri, code }
      });
      let userToken = tokRes.data.access_token;

      // 2. Extender a Long-Lived User Token (para que los Page Access Tokens NO expiren)
      try {
        const llRes = await axios.get(`${GRAPH_FB}/oauth/access_token`, {
          params: {
            grant_type: 'fb_exchange_token',
            client_id: cfg.appId,
            client_secret: cfg.appSecret,
            fb_exchange_token: userToken
          }
        });
        if (llRes.data?.access_token) userToken = llRes.data.access_token;
      } catch (_) {}

      // 3. Listar Fanpages y sus cuentas de Instagram Business vinculadas
      const pagesRes = await axios.get(`${GRAPH_FB}/me/accounts`, {
        params: {
          fields: 'id,name,access_token,picture.type(normal){url},instagram_business_account{id,username,name,profile_picture_url}',
          limit: 50,
          access_token: userToken
        }
      });
      const pages = (pagesRes.data?.data || []).map(p => ({
        pageId: String(p.id),
        pageName: p.name || 'Fanpage',
        pageAccessToken: p.access_token,
        picture: p.picture?.data?.url || '',
        instagram: p.instagram_business_account ? {
          igAccountId: String(p.instagram_business_account.id),
          username: p.instagram_business_account.username || '',
          name: p.instagram_business_account.name || p.instagram_business_account.username || p.name,
          picture: p.instagram_business_account.profile_picture_url || ''
        } : null
      }));

      if (!pages.length) {
        return sendPopupResponse({
          ok: false,
          error: 'Tu cuenta de Facebook no devolvió ninguna Fanpage administrada. Asegúrate de seleccionar tu Página en el diálogo de permisos.'
        });
      }

      // Si solo hay 1 página, conectar automáticamente Facebook (y también Instagram si está vinculado)
      if (pages.length === 1) {
        const chosen = pages[0];
        const accounts = readOrgAccounts(stateObj.orgId);
        accounts._orgId = stateObj.orgId;
        const appSubscribed = await subscribePageWebhook(chosen.pageId, chosen.pageAccessToken, logFile);
        const now = new Date().toISOString();

        accounts.facebook = {
          pageId: chosen.pageId,
          pageName: chosen.pageName,
          accessToken: chosen.pageAccessToken,
          picture: chosen.picture,
          appSubscribed,
          connectedAt: now
        };
        if (chosen.instagram) {
          accounts.instagram = {
            igAccountId: chosen.instagram.igAccountId,
            username: chosen.instagram.username,
            name: chosen.instagram.name,
            pageId: chosen.pageId,
            pageName: chosen.pageName,
            accessToken: chosen.pageAccessToken,
            loginType: 'page',
            picture: chosen.instagram.picture,
            appSubscribed,
            connectedAt: now
          };
        }
        saveOrgAccounts(stateObj.orgId, accounts);
        emitOrg(stateObj.orgId, 'meta_status_updated', {
          facebook: sanitizeAccountForClient(accounts.facebook),
          instagram: sanitizeAccountForClient(accounts.instagram)
        });
        logFile(`✅ [Meta OAuth] Conectado: FB "${chosen.pageName}"${chosen.instagram ? ` + IG @${chosen.instagram.username}` : ''}`);
        return sendPopupResponse({
          ok: true,
          autoConnected: true,
          message: `Conectado: ${chosen.pageName}${chosen.instagram ? ` y @${chosen.instagram.username}` : ''}.`
        });
      }

      // Varias páginas: guardar selección temporal en servidor (sin exponer tokens al navegador)
      const selectionId = crypto.randomBytes(12).toString('hex');
      pendingOAuthSelections.set(selectionId, { orgId: stateObj.orgId, pages, createdAt: Date.now() });
      setTimeout(() => pendingOAuthSelections.delete(selectionId), 15 * 60 * 1000);

      const safePages = pages.map(p => ({
        pageId: p.pageId,
        pageName: p.pageName,
        picture: p.picture,
        instagram: p.instagram
      }));
      return sendPopupResponse({
        ok: true,
        needsPageSelection: true,
        selectionId,
        pages: safePages,
        message: 'Selecciona la Fanpage que deseas vincular en el CRM.'
      });
    } catch (err) {
      const msg = extractMetaErr(err);
      logFile(`❌ [Meta OAuth Callback] ${msg}`);
      return sendPopupResponse({ ok: false, error: msg });
    }
  });

  app.post('/api/meta/select-page', async (req, res) => {
    const { selectionId, pageId, orgId = 'default' } = req.body || {};
    const entry = pendingOAuthSelections.get(selectionId);
    if (!entry) return res.status(400).json({ ok: false, error: 'La selección expiró. Vuelve a conectar.' });
    const chosen = entry.pages.find(p => String(p.pageId) === String(pageId));
    if (!chosen) return res.status(404).json({ ok: false, error: 'Página no encontrada en la selección.' });

    const targetOrg = entry.orgId || String(orgId);
    const accounts = readOrgAccounts(targetOrg);
    accounts._orgId = targetOrg;
    const appSubscribed = await subscribePageWebhook(chosen.pageId, chosen.pageAccessToken, logFile);
    const now = new Date().toISOString();

    accounts.facebook = {
      pageId: chosen.pageId,
      pageName: chosen.pageName,
      accessToken: chosen.pageAccessToken,
      picture: chosen.picture,
      appSubscribed,
      connectedAt: now
    };
    if (chosen.instagram) {
      accounts.instagram = {
        igAccountId: chosen.instagram.igAccountId,
        username: chosen.instagram.username,
        name: chosen.instagram.name,
        pageId: chosen.pageId,
        pageName: chosen.pageName,
        accessToken: chosen.pageAccessToken,
        loginType: 'page',
        picture: chosen.instagram.picture,
        appSubscribed,
        connectedAt: now
      };
    }
    saveOrgAccounts(targetOrg, accounts);
    pendingOAuthSelections.delete(selectionId);
    emitOrg(targetOrg, 'meta_status_updated', {
      facebook: sanitizeAccountForClient(accounts.facebook),
      instagram: sanitizeAccountForClient(accounts.instagram)
    });
    res.json({
      ok: true,
      facebook: sanitizeAccountForClient(accounts.facebook),
      instagram: sanitizeAccountForClient(accounts.instagram)
    });
  });

  // ── CONEXIÓN DIRECTA POR TOKEN: FACEBOOK MESSENGER ─────────────────────────
  app.post('/api/meta/facebook/connect', async (req, res) => {
    const { orgId = 'default', accessToken, pageId = '', autoConnectInstagram = true } = req.body || {};
    const token = String(accessToken || '').trim();
    if (!token) return res.status(400).json({ ok: false, error: 'Ingresa tu Page Access Token de Meta.' });

    try {
      let resolvedPage = null;

      // 1. Verificar si el token es directamente un Page Access Token
      const targetNode = String(pageId || '').trim() || 'me';
      try {
        const { data } = await axios.get(`${GRAPH_FB}/${targetNode}`, {
          params: {
            fields: 'id,name,category,picture.type(normal){url},instagram_business_account{id,username,name,profile_picture_url}',
            access_token: token
          }
        });
        if (data?.id && (data.category || pageId)) {
          resolvedPage = {
            pageId: String(data.id),
            pageName: data.name || 'Fanpage',
            pageAccessToken: token,
            picture: data.picture?.data?.url || '',
            instagram: data.instagram_business_account ? {
              igAccountId: String(data.instagram_business_account.id),
              username: data.instagram_business_account.username || '',
              name: data.instagram_business_account.name || data.instagram_business_account.username || data.name,
              picture: data.instagram_business_account.profile_picture_url || ''
            } : null
          };
        }
      } catch (errDirect) {
        // Si falló con pageId explícito, puede ser un User Token: intentar /me/accounts
        if (!pageId) {
          // Intentar /me/accounts abajo
        } else {
          // Probamos /me/accounts antes de fallar
        }
      }

      // 2. Si el usuario pegó un User Access Token (muy común desde Graph API Explorer), buscar sus Fanpages
      if (!resolvedPage) {
        const { data: accRes } = await axios.get(`${GRAPH_FB}/me/accounts`, {
          params: {
            fields: 'id,name,access_token,picture.type(normal){url},instagram_business_account{id,username,name,profile_picture_url}',
            limit: 50,
            access_token: token
          }
        });
        const pages = (accRes?.data || []).map(p => ({
          pageId: String(p.id),
          pageName: p.name || 'Fanpage',
          pageAccessToken: p.access_token || token,
          picture: p.picture?.data?.url || '',
          instagram: p.instagram_business_account ? {
            igAccountId: String(p.instagram_business_account.id),
            username: p.instagram_business_account.username || '',
            name: p.instagram_business_account.name || p.instagram_business_account.username || p.name,
            picture: p.instagram_business_account.profile_picture_url || ''
          } : null
        }));

        if (!pages.length) {
          return res.status(400).json({
            ok: false,
            error: 'El token es válido pero no tiene acceso a ninguna Fanpage. Verifica el permiso pages_show_list y pages_messaging.'
          });
        }
        if (pageId) {
          resolvedPage = pages.find(p => p.pageId === String(pageId).trim()) || pages[0];
        } else if (pages.length === 1) {
          resolvedPage = pages[0];
        } else {
          const selectionId = crypto.randomBytes(12).toString('hex');
          pendingOAuthSelections.set(selectionId, { orgId: String(orgId), pages, createdAt: Date.now() });
          setTimeout(() => pendingOAuthSelections.delete(selectionId), 15 * 60 * 1000);
          return res.json({
            ok: true,
            needsPageSelection: true,
            selectionId,
            pages: pages.map(p => ({ pageId: p.pageId, pageName: p.pageName, picture: p.picture, instagram: p.instagram }))
          });
        }
      }

      const accounts = readOrgAccounts(orgId);
      accounts._orgId = String(orgId);
      const appSubscribed = await subscribePageWebhook(resolvedPage.pageId, resolvedPage.pageAccessToken, logFile);
      const now = new Date().toISOString();

      accounts.facebook = {
        pageId: resolvedPage.pageId,
        pageName: resolvedPage.pageName,
        accessToken: resolvedPage.pageAccessToken,
        picture: resolvedPage.picture,
        appSubscribed,
        connectedAt: now
      };

      if (autoConnectInstagram && resolvedPage.instagram) {
        accounts.instagram = {
          igAccountId: resolvedPage.instagram.igAccountId,
          username: resolvedPage.instagram.username,
          name: resolvedPage.instagram.name,
          pageId: resolvedPage.pageId,
          pageName: resolvedPage.pageName,
          accessToken: resolvedPage.pageAccessToken,
          loginType: 'page',
          picture: resolvedPage.instagram.picture,
          appSubscribed,
          connectedAt: now
        };
      }

      saveOrgAccounts(orgId, accounts);
      emitOrg(orgId, 'meta_status_updated', {
        facebook: sanitizeAccountForClient(accounts.facebook),
        instagram: sanitizeAccountForClient(accounts.instagram)
      });
      logFile(`✅ [Facebook] Fanpage conectada: ${resolvedPage.pageName} (${resolvedPage.pageId})`);
      res.json({
        ok: true,
        facebook: sanitizeAccountForClient(accounts.facebook),
        instagram: sanitizeAccountForClient(accounts.instagram)
      });
    } catch (err) {
      const msg = extractMetaErr(err);
      logFile(`❌ [Facebook Connect] ${msg}`);
      res.status(400).json({ ok: false, error: msg });
    }
  });

  // ── CONEXIÓN DIRECTA POR TOKEN: INSTAGRAM DIRECT ───────────────────────────
  app.post('/api/meta/instagram/connect', async (req, res) => {
    const { orgId = 'default', accessToken, igAccountId = '', pageId = '' } = req.body || {};
    const token = String(accessToken || '').trim();
    if (!token) return res.status(400).json({ ok: false, error: 'Ingresa tu Access Token de Instagram o de tu Página de Meta.' });

    try {
      const accounts = readOrgAccounts(orgId);
      accounts._orgId = String(orgId);
      const now = new Date().toISOString();

      // Caso A: Token oficial de Instagram Login (empieza por IG / IGA) → graph.instagram.com
      if (/^IG/i.test(token)) {
        const { data } = await axios.get(`${GRAPH_IG}/me`, {
          params: { fields: 'user_id,id,username,name,profile_picture_url', access_token: token }
        });
        const realIgId = String(data.user_id || data.id || igAccountId);
        accounts.instagram = {
          igAccountId: realIgId,
          username: data.username || '',
          name: data.name || data.username || 'Instagram Business',
          pageId: realIgId,
          pageName: data.username ? `@${data.username}` : 'Instagram',
          accessToken: token,
          loginType: 'instagram',
          picture: data.profile_picture_url || '',
          appSubscribed: true,
          connectedAt: now
        };
        saveOrgAccounts(orgId, accounts);
        emitOrg(orgId, 'meta_status_updated', {
          facebook: sanitizeAccountForClient(accounts.facebook),
          instagram: sanitizeAccountForClient(accounts.instagram)
        });
        logFile(`✅ [Instagram Login] Conectado: @${accounts.instagram.username} (${realIgId})`);
        return res.json({ ok: true, instagram: sanitizeAccountForClient(accounts.instagram) });
      }

      // Caso B: Page Access Token / User Token de Facebook Graph API (EAA...)
      let foundPageId = String(pageId || '').trim();
      let foundPageName = '';
      let foundPageToken = token;
      let igInfo = null;

      // 1. Intentar consultar /me como Página para descubrir instagram_business_account automáticamente
      try {
        const { data: meData } = await axios.get(`${GRAPH_FB}/${foundPageId || 'me'}`, {
          params: {
            fields: 'id,name,category,instagram_business_account{id,username,name,profile_picture_url}',
            access_token: token
          }
        });
        if (meData?.category) {
          foundPageId = String(meData.id);
          foundPageName = meData.name || '';
          if (meData.instagram_business_account) {
            igInfo = {
              igAccountId: String(meData.instagram_business_account.id),
              username: meData.instagram_business_account.username || '',
              name: meData.instagram_business_account.name || meData.instagram_business_account.username || foundPageName,
              picture: meData.instagram_business_account.profile_picture_url || ''
            };
          }
        }
      } catch (_) {}

      // 2. Si es un User Token, buscar páginas en /me/accounts con instagram_business_account
      if (!igInfo) {
        try {
          const { data: accRes } = await axios.get(`${GRAPH_FB}/me/accounts`, {
            params: {
              fields: 'id,name,access_token,instagram_business_account{id,username,name,profile_picture_url}',
              limit: 50,
              access_token: token
            }
          });
          const withIg = (accRes?.data || []).filter(p => p.instagram_business_account);
          const pick = igAccountId
            ? withIg.find(p => String(p.instagram_business_account.id) === String(igAccountId).trim()) || withIg[0]
            : withIg[0];
          if (pick) {
            foundPageId = String(pick.id);
            foundPageName = pick.name || '';
            foundPageToken = pick.access_token || token;
            igInfo = {
              igAccountId: String(pick.instagram_business_account.id),
              username: pick.instagram_business_account.username || '',
              name: pick.instagram_business_account.name || pick.instagram_business_account.username || foundPageName,
              picture: pick.instagram_business_account.profile_picture_url || ''
            };
          }
        } catch (_) {}
      }

      // 3. Si el usuario dio igAccountId explícito, consultarlo directo
      if (!igInfo && igAccountId) {
        const { data: igDirect } = await axios.get(`${GRAPH_FB}/${String(igAccountId).trim()}`, {
          params: { fields: 'id,username,name,profile_picture_url', access_token: foundPageToken }
        });
        igInfo = {
          igAccountId: String(igDirect.id),
          username: igDirect.username || '',
          name: igDirect.name || igDirect.username || 'Instagram Business',
          picture: igDirect.profile_picture_url || ''
        };
      }

      if (!igInfo) {
        return res.status(400).json({
          ok: false,
          error: 'No se encontró ninguna cuenta de Instagram Business vinculada a este token. Asegúrate de que tu Instagram sea Profesional/Empresa y esté conectado a tu Fanpage.'
        });
      }

      const appSubscribed = foundPageId ? await subscribePageWebhook(foundPageId, foundPageToken, logFile) : false;
      accounts.instagram = {
        igAccountId: igInfo.igAccountId,
        username: igInfo.username,
        name: igInfo.name,
        pageId: foundPageId || igInfo.igAccountId,
        pageName: foundPageName,
        accessToken: foundPageToken,
        loginType: 'page',
        picture: igInfo.picture,
        appSubscribed,
        connectedAt: now
      };
      saveOrgAccounts(orgId, accounts);
      emitOrg(orgId, 'meta_status_updated', {
        facebook: sanitizeAccountForClient(accounts.facebook),
        instagram: sanitizeAccountForClient(accounts.instagram)
      });
      logFile(`✅ [Instagram] Conectado: @${igInfo.username} (IG ID: ${igInfo.igAccountId}, Page: ${foundPageId})`);
      res.json({ ok: true, instagram: sanitizeAccountForClient(accounts.instagram) });
    } catch (err) {
      const msg = extractMetaErr(err);
      logFile(`❌ [Instagram Connect] ${msg}`);
      res.status(400).json({ ok: false, error: msg });
    }
  });

  app.post('/api/meta/disconnect', (req, res) => {
    const { orgId = 'default', channel } = req.body || {};
    if (!['facebook', 'instagram'].includes(channel)) {
      return res.status(400).json({ ok: false, error: 'Canal inválido' });
    }
    const accounts = readOrgAccounts(orgId);
    delete accounts[channel];
    saveOrgAccounts(orgId, accounts);
    emitOrg(orgId, 'meta_status_updated', {
      facebook: sanitizeAccountForClient(accounts.facebook),
      instagram: sanitizeAccountForClient(accounts.instagram)
    });
    logFile(`🔌 [Meta] Canal ${channel} desconectado para org ${orgId}`);
    res.json({ ok: true });
  });

  // ── CONVERSACIONES REALES (FACEBOOK & INSTAGRAM) ───────────────────────────
  app.get('/api/meta/:channel/chats', async (req, res) => {
    const channel = String(req.params.channel || '');
    const orgId = String(req.query.orgId || 'default');
    if (!['facebook', 'instagram'].includes(channel)) return res.status(400).json({ ok: false, error: 'Canal inválido' });

    const accounts = readOrgAccounts(orgId);
    const acc = accounts[channel];
    if (!acc?.accessToken) return res.status(400).json({ ok: false, error: `${channel} no conectado` });

    const local = readLocalCache(orgId, channel);
    const chatMap = new Map();

    // Sembrar con chats recibidos por webhook
    for (const c of Object.values(local.chats || {})) {
      chatMap.set(String(c.recipientId || c.id), c);
    }

    try {
      const isIgLogin = channel === 'instagram' && acc.loginType === 'instagram';
      const base = isIgLogin ? GRAPH_IG : GRAPH_FB;
      const ownerNode = isIgLogin ? 'me' : acc.pageId;
      const selfIds = new Set([String(acc.pageId || ''), String(acc.igAccountId || '')].filter(Boolean));

      const { data } = await axios.get(`${base}/${ownerNode}/conversations`, {
        params: {
          platform: channel === 'instagram' ? 'instagram' : 'messenger',
          fields: 'id,updated_time,unread_count,snippet,participants,messages.limit(1){id,message,from,created_time,attachments{image_data,video_data,file_url,mime_type,name}}',
          limit: 40,
          access_token: acc.accessToken
        },
        timeout: 12000
      });

      for (const conv of (data?.data || [])) {
        const parts = conv.participants?.data || [];
        const other = parts.find(p => !selfIds.has(String(p.id))) || parts[0] || {};
        const recipientId = String(other.id || conv.id);
        const lastMsg = conv.messages?.data?.[0];
        const fromId = String(lastMsg?.from?.id || '');
        const fromMe = selfIds.has(fromId);
        const atts = normalizeAttachments(lastMsg?.attachments);
        const body = lastMsg?.message || conv.snippet || attachmentSummaryText(atts) || '';
        const ts = Math.floor(new Date(lastMsg?.created_time || conv.updated_time || Date.now()).getTime() / 1000);
        const prev = chatMap.get(recipientId) || {};

        chatMap.set(recipientId, {
          id: recipientId,
          conversationId: String(conv.id),
          recipientId,
          name: other.name || other.username || prev.name || (channel === 'instagram' ? `Usuario IG ${recipientId.slice(-5)}` : `Usuario FB ${recipientId.slice(-5)}`),
          username: other.username || prev.username || '',
          picture: prev.picture || '',
          unreadCount: conv.unread_count ?? prev.unreadCount ?? 0,
          timestamp: Math.max(ts, prev.timestamp || 0),
          lastMessage: (ts >= (prev.timestamp || 0)) ? { body, fromMe } : (prev.lastMessage || { body, fromMe })
        });
      }

      const chats = Array.from(chatMap.values()).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      res.json({ ok: true, chats });
    } catch (err) {
      const msg = extractMetaErr(err);
      logFile(`⚠️ [Meta Chats ${channel}] ${msg}`);
      // Si hay caché local por webhooks, devolverla junto con aviso
      const chats = Array.from(chatMap.values()).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      res.json({ ok: true, chats, warning: msg });
    }
  });

  // ── HISTORIAL DE MENSAJES DE UNA CONVERSACIÓN ──────────────────────────────
  app.get('/api/meta/:channel/messages', async (req, res) => {
    const channel = String(req.params.channel || '');
    const orgId = String(req.query.orgId || 'default');
    const conversationId = String(req.query.conversationId || '');
    const recipientId = String(req.query.recipientId || '');
    if (!['facebook', 'instagram'].includes(channel)) return res.status(400).json({ ok: false, error: 'Canal inválido' });

    const acc = readOrgAccounts(orgId)[channel];
    if (!acc?.accessToken) return res.status(400).json({ ok: false, error: `${channel} no conectado` });

    const local = readLocalCache(orgId, channel);
    const localMsgs = local.messages?.[recipientId] || [];
    const byId = new Map();
    for (const m of localMsgs) byId.set(String(m.id), m);

    if (conversationId) {
      try {
        const isIgLogin = channel === 'instagram' && acc.loginType === 'instagram';
        const base = isIgLogin ? GRAPH_IG : GRAPH_FB;
        const selfIds = new Set([String(acc.pageId || ''), String(acc.igAccountId || '')].filter(Boolean));

        const { data } = await axios.get(`${base}/${conversationId}/messages`, {
          params: {
            fields: 'id,message,from,to,created_time,attachments{image_data,video_data,file_url,mime_type,name}',
            limit: 50,
            access_token: acc.accessToken
          },
          timeout: 12000
        });

        for (const m of (data?.data || [])) {
          const atts = normalizeAttachments(m.attachments);
          const fromMe = selfIds.has(String(m.from?.id || ''));
          byId.set(String(m.id), {
            id: String(m.id),
            channel,
            conversationId,
            recipientId,
            body: m.message || '',
            attachments: atts,
            fromMe,
            timestamp: Math.floor(new Date(m.created_time || Date.now()).getTime() / 1000)
          });
        }
      } catch (err) {
        logFile(`⚠️ [Meta Messages ${channel}] ${extractMetaErr(err)}`);
      }
    }

    const messages = Array.from(byId.values()).sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
    res.json({ ok: true, messages });
  });

  // ── ENVIAR MENSAJE DE TEXTO O ARCHIVO REAL ─────────────────────────────────
  app.post('/api/meta/:channel/send', async (req, res) => {
    const channel = String(req.params.channel || '');
    const { orgId = 'default', recipientId, conversationId = '', text = '', mediaBase64 = '', fileName = '', mimeType = '' } = req.body || {};
    if (!['facebook', 'instagram'].includes(channel)) return res.status(400).json({ ok: false, error: 'Canal inválido' });
    if (!recipientId || (!String(text).trim() && !mediaBase64)) {
      return res.status(400).json({ ok: false, error: 'Falta recipientId o contenido del mensaje' });
    }

    const acc = readOrgAccounts(orgId)[channel];
    if (!acc?.accessToken) return res.status(400).json({ ok: false, error: `${channel} no conectado` });

    try {
      const isIgLogin = channel === 'instagram' && acc.loginType === 'instagram';
      const base = isIgLogin ? GRAPH_IG : GRAPH_FB;
      const sendNode = isIgLogin ? 'me' : acc.pageId;
      const cleanText = String(text || '').trim();
      let sentAttachments = [];
      let messagePayload = {};

      if (mediaBase64) {
        const cleanB64 = String(mediaBase64).replace(/^data:[^;]+;base64,/, '');
        const ext = path.extname(fileName || '') || (mimeType.startsWith('image/') ? '.jpg' : mimeType.startsWith('audio/') ? '.mp3' : mimeType.startsWith('video/') ? '.mp4' : '.bin');
        const storedName = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`;
        fs.writeFileSync(path.join(MEDIA_DIR, storedName), Buffer.from(cleanB64, 'base64'));
        const publicMediaUrl = `${getPublicBaseUrl(req)}/api/meta/media/${storedName}`;
        const attType = mimeType.startsWith('image/') ? 'image' : mimeType.startsWith('audio/') ? 'audio' : mimeType.startsWith('video/') ? 'video' : 'file';
        messagePayload = {
          attachment: {
            type: attType,
            payload: { url: publicMediaUrl, is_reusable: true }
          }
        };
        sentAttachments = [{ type: attType, url: publicMediaUrl, name: fileName || storedName, mimeType }];
      } else {
        messagePayload = { text: cleanText };
      }

      const body = {
        recipient: { id: String(recipientId) },
        message: messagePayload
      };
      if (channel === 'facebook') body.messaging_type = 'RESPONSE';

      const { data } = await axios.post(`${base}/${sendNode}/messages`, body, {
        params: { access_token: acc.accessToken },
        timeout: 15000
      });

      const msgObj = {
        orgId: String(orgId),
        channel,
        id: String(data?.message_id || `out_${Date.now()}`),
        conversationId,
        recipientId: String(recipientId),
        body: cleanText,
        attachments: sentAttachments,
        fromMe: true,
        timestamp: Math.floor(Date.now() / 1000)
      };

      appendCachedMessage(orgId, channel, { id: recipientId, conversationId, recipientId }, {
        ...msgObj,
        body: cleanText || attachmentSummaryText(sentAttachments)
      });
      emitOrg(orgId, 'meta_message', msgObj);
      res.json({ ok: true, message: msgObj });
    } catch (err) {
      const msg = extractMetaErr(err);
      logFile(`❌ [Meta Send ${channel}] ${msg}`);
      res.status(400).json({ ok: false, error: msg });
    }
  });

  // ── WEBHOOK EN TIEMPO REAL (FACEBOOK MESSENGER + INSTAGRAM DIRECT) ─────────
  app.get('/api/meta/webhook', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const cfg = readMetaConfig();

    if (mode === 'subscribe' && token === cfg.verifyToken) {
      logFile('✅ [Meta Webhook] Verificado correctamente por Meta.');
      return res.status(200).send(String(challenge || ''));
    }
    logFile(`❌ [Meta Webhook] Token de verificación inválido: "${token}"`);
    return res.sendStatus(403);
  });

  app.post('/api/meta/webhook', async (req, res) => {
    const payload = req.body || {};
    // Responder 200 de inmediato (requisito estricto de Meta)
    res.status(200).send('EVENT_RECEIVED');

    const obj = payload.object;
    if (obj !== 'page' && obj !== 'instagram') return;
    const channel = obj === 'instagram' ? 'instagram' : 'facebook';
    const allOrgs = listAllOrgAccounts();

    for (const entry of (payload.entry || [])) {
      const entryId = String(entry.id || '');
      const matching = allOrgs.filter(({ data }) => {
        const acc = data[channel];
        if (!acc) return false;
        return String(acc.pageId || '') === entryId || String(acc.igAccountId || '') === entryId;
      });
      if (!matching.length) continue;

      for (const ev of (entry.messaging || [])) {
        if (!ev.message && !ev.postback) continue;
        const isEcho = Boolean(ev.message?.is_echo);
        const senderId = String(ev.sender?.id || '');
        const recipientIdRaw = String(ev.recipient?.id || '');
        const peerId = isEcho ? recipientIdRaw : senderId;
        if (!peerId) continue;

        const atts = normalizeAttachments(ev.message?.attachments || []);
        const text = ev.message?.text || ev.postback?.title || '';
        const msgId = String(ev.message?.mid || `wh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
        const ts = ev.timestamp ? Math.floor(Number(ev.timestamp) / (Number(ev.timestamp) > 1e12 ? 1000 : 1)) : Math.floor(Date.now() / 1000);

        for (const { orgId, data } of matching) {
          const acc = data[channel];
          const profile = isEcho ? { name: '', username: '', picture: '' } : await resolveSenderProfile(peerId, channel, acc);

          const msgObj = {
            orgId,
            channel,
            id: msgId,
            recipientId: peerId,
            body: text,
            attachments: atts,
            fromMe: isEcho,
            timestamp: ts,
            chatName: profile.name || '',
            username: profile.username || '',
            picture: profile.picture || ''
          };

          appendCachedMessage(orgId, channel, {
            id: peerId,
            recipientId: peerId,
            name: profile.name,
            username: profile.username,
            picture: profile.picture
          }, {
            ...msgObj,
            body: text || attachmentSummaryText(atts)
          });

          emitOrg(orgId, 'meta_message', msgObj);
          logFile(`📩 [Meta ${channel.toUpperCase()}] ${isEcho ? 'ECHO' : 'RECIBIDO'} (${orgId}) peer=${peerId}: "${(text || attachmentSummaryText(atts)).slice(0, 60)}"`);
        }
      }
    }
  });

  logFile('🌐 [Meta] Módulo Facebook Messenger + Instagram Direct (Graph API v21 + Webhook) inicializado.');
}

module.exports = { initMeta };

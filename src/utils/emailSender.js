import axios from "axios";
import { getApiUrl } from "../utils";

const extractAddress = (raw) => {
  const s = String(raw || "").trim();
  if (!s) return "";
  const match = s.match(/<([^>]+)>/);
  return (match ? match[1] : s).trim();
};

const parseRecipients = (raw) => {
  return String(raw || "")
    .split(/[,;]/)
    .map(extractAddress)
    .filter(addr => addr && addr.includes("@"))
    .map(address => ({ emailAddress: { address } }));
};

const arrayBufferToBase64 = (buffer) => {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
};

async function fetchFreshAzureToken(apiUrl, account, userId, forceRefresh = false) {
  try {
    const res = await axios.post(`${apiUrl}/api/email/azure-token`, {
      accountId: account.id,
      userId,
      forceRefresh
    });
    if (res.data?.access_token) return res.data.access_token;
  } catch (err) {
    // Fallback solo si el backend aún no expone /api/email/azure-token y el token local sigue vigente
    const status = err?.response?.status;
    if (status === 404 && !forceRefresh && account?.access_token) {
      const exp = account.expires_at ? new Date(account.expires_at).getTime() : 0;
      if (!exp || exp > Date.now() + 30000) return account.access_token;
    }
    throw new Error(err?.response?.data?.error || err?.message || "No se pudo validar tu sesión de Outlook.");
  }
  throw new Error("Tu sesión de Outlook expiró. Reconecta tu cuenta en Configuración.");
}

async function buildGraphPayload({ to, cc, bcc, subject, body, html, attachments }) {
  const toRecipients = parseRecipients(to);
  if (toRecipients.length === 0) {
    throw new Error("Ingresa al menos un correo destinatario válido.");
  }

  const rawBody = String(body || "");
  const hasHtml = Boolean(html) || /<[a-z][\s\S]*>/i.test(rawBody);
  const emailPayload = {
    message: {
      subject: subject || "(Sin asunto)",
      body: {
        contentType: hasHtml ? "HTML" : "Text",
        content: hasHtml ? (html || rawBody) : rawBody
      },
      toRecipients
    },
    saveToSentItems: true
  };

  const ccRecipients = parseRecipients(cc);
  if (ccRecipients.length > 0) emailPayload.message.ccRecipients = ccRecipients;

  const bccRecipients = parseRecipients(bcc);
  if (bccRecipients.length > 0) emailPayload.message.bccRecipients = bccRecipients;

  if (Array.isArray(attachments) && attachments.length > 0) {
    const graphAtts = [];
    for (const att of attachments) {
      if (!att?.url) continue;
      try {
        const resp = await fetch(att.url);
        if (!resp.ok) continue;
        const buf = await resp.arrayBuffer();
        graphAtts.push({
          "@odata.type": "#microsoft.graph.fileAttachment",
          name: att.name || "adjunto",
          contentType: att.type || resp.headers.get("content-type") || "application/octet-stream",
          contentBytes: arrayBufferToBase64(buf)
        });
      } catch (e) {
        console.warn("No se pudo adjuntar archivo en Graph:", att?.name, e);
      }
    }
    if (graphAtts.length > 0) {
      emailPayload.message.attachments = graphAtts;
    }
  }

  return emailPayload;
}

async function postToMicrosoftGraph(token, payload) {
  return fetch("https://graph.microsoft.com/v1.0/me/sendMail", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });
}

/**
 * Envía un correo desde el CRM:
 * - Outlook / Microsoft 365 (provider === 'azure'): envía DIRECTAMENTE desde el navegador
 *   hacia Microsoft Graph API (https://graph.microsoft.com/v1.0/me/sendMail) usando la IP real
 *   del usuario, evitando el bloqueo 550 5.7.708 AS(7230) contra IPs de VPS/datacenter.
 * - Gmail / SMTP personalizado: usa el endpoint /api/email/send del servidor.
 */
export async function sendCrmEmail({
  db,
  account,
  accountId,
  to,
  cc,
  bcc,
  subject,
  body,
  html,
  attachments,
  dealId,
  contactoId,
  parentMessageId,
  threadId
}) {
  const apiUrl = getApiUrl(db);
  const acc = account || (db?.email_accounts || []).find(a => a.id === accountId);

  if (acc?.provider === "azure") {
    const payload = await buildGraphPayload({ to, cc, bcc, subject, body, html, attachments });
    let token = await fetchFreshAzureToken(apiUrl, acc, db?.usuario?.id, false);
    let resp = await postToMicrosoftGraph(token, payload);

    // Si expiró el token o faltaba Mail.Send en un token antiguo, forzar refresco y reintentar una vez
    if (resp.status === 401 || resp.status === 403) {
      token = await fetchFreshAzureToken(apiUrl, acc, db?.usuario?.id, true);
      resp = await postToMicrosoftGraph(token, payload);
    }

    if (!resp.ok) {
      let detail = `Error HTTP ${resp.status}`;
      try {
        const errJson = await resp.json();
        detail = errJson?.error?.message || detail;
      } catch (_) {}
      if (resp.status === 401 || resp.status === 403) {
        throw new Error(`Permiso de Outlook vencido o insuficiente (${detail}). Reconecta tu cuenta de Outlook en Configuración.`);
      }
      throw new Error(detail);
    }

    const messageId = "msg_graph_" + Date.now();
    let savedId = null;
    try {
      const recRes = await axios.post(`${apiUrl}/api/email/record-sent`, {
        accountId: acc.id,
        userId: db?.usuario?.id,
        to,
        cc,
        bcc,
        subject: subject || "(Sin asunto)",
        body: body || "",
        html: html || null,
        attachments: attachments || [],
        dealId: dealId || null,
        contactoId: contactoId || null,
        messageId
      });
      savedId = recRes.data?.id || null;
    } catch (recErr) {
      console.warn("Correo enviado por Outlook pero no se pudo registrar en backend:", recErr?.message);
    }

    return {
      data: {
        success: true,
        id: savedId,
        messageId,
        via: "browser_graph"
      }
    };
  }

  return axios.post(`${apiUrl}/api/email/send`, {
    accountId: acc?.id || accountId,
    to,
    cc,
    bcc,
    subject: subject || "(Sin asunto)",
    body,
    html,
    parentMessageId,
    threadId,
    attachments,
    dealId,
    contactoId
  });
}

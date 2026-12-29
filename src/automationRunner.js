import { uid, uuid, getApiUrl } from "./utils.js";
import { sendCrmEmail } from "./utils/emailSender.js";

const LOGS_KEY = "crm_auto_logs";
const TEST_MODE_KEY = "crm_auto_test_mode";
const INACT_FIRED_KEY = "crm_auto_inact_fired";

const getInactFiredMap = () => {
  try { return JSON.parse(localStorage.getItem(INACT_FIRED_KEY) || "{}"); } catch { return {}; }
};
const markInactFired = (key) => {
  try {
    const map = getInactFiredMap();
    map[key] = Date.now();
    // Mantener limpio (máximo 500 marcas recientes)
    const entries = Object.entries(map).slice(-500);
    localStorage.setItem(INACT_FIRED_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {}
};

const buildPublicHashUrl = (path) => {
  if (typeof window === "undefined") return `#/${path}`;
  return `${window.location.origin}${window.location.pathname}#/${path}`;
};

const addDaysToYmd = (days = 30) => {
  const d = new Date(Date.now() + (Number(days) || 30) * 86400000);
  return d.toISOString().slice(0, 10);
};

export const getAutomationLogs = () => {
  try {
    return JSON.parse(localStorage.getItem(LOGS_KEY) || "[]");
  } catch {
    return [];
  }
};

export const clearAutomationLogs = () => {
  try {
    localStorage.removeItem(LOGS_KEY);
    if (typeof window !== "undefined") window.dispatchEvent(new Event("crm-auto-log-updated"));
  } catch {}
};

const pushLog = (entry) => {
  try {
    const prev = getAutomationLogs();
    const next = [{ id: uuid(), fecha: new Date().toISOString(), ...entry }, ...prev].slice(0, 100);
    localStorage.setItem(LOGS_KEY, JSON.stringify(next));
    if (typeof window !== "undefined") window.dispatchEvent(new Event("crm-auto-log-updated"));
  } catch {}
};

/**
 * EVALUADOR DE CONDICIONES
 */
export const matchCondition = (fieldValue, operator, targetValue) => {
  const isArr = Array.isArray(fieldValue);
  const normalizedVal = isArr
    ? fieldValue.map(item => (item && typeof item === "object" ? (item.nombre || item.name || JSON.stringify(item)) : String(item))).join(", ")
    : String(fieldValue ?? "");
  const fv = normalizedVal.trim().toLowerCase();
  const tv = String(targetValue ?? "").trim().toLowerCase();

  switch (operator) {
    case "==": return fv === tv;
    case "!=": return fv !== tv;
    case "contiene": return fv.includes(tv);
    case "no_contiene": return !fv.includes(tv);
    case ">": return Number(isArr ? fieldValue.length : fieldValue) > Number(targetValue);
    case "<": return Number(isArr ? fieldValue.length : fieldValue) < Number(targetValue);
    case "set": return isArr ? fieldValue.length > 0 : (fieldValue !== undefined && fieldValue !== null && String(fieldValue).trim() !== "");
    case "not_set": return isArr ? fieldValue.length === 0 : (fieldValue === undefined || fieldValue === null || String(fieldValue).trim() === "");
    default: return true;
  }
};

/**
 * REEMPLAZO DE VARIABLES EN TEXTO
 */
export const replaceVars = (text, deal = {}, contacto = null, empresa = null, customFieldsDef = []) => {
  if (!text) return "";
  let out = String(text)
    .replace(/{titulo}/g, deal.titulo || "")
    .replace(/{nombre}/g, contacto?.nombre || deal.titulo || "Cliente")
    .replace(/{cliente}/g, contacto?.nombre || deal.titulo || "Cliente")
    .replace(/{email}/g, contacto?.email || "")
    .replace(/{telefono}/g, contacto?.telefono || "")
    .replace(/{empresa}/g, empresa?.nombre || contacto?.empresa || "")
    .replace(/{monto}/g, String(deal.valor ?? 0))
    .replace(/{valor}/g, String(deal.valor ?? 0))
    .replace(/{responsable}/g, deal.responsable || "")
    .replace(/{notas}/g, deal.notas || "")
    .replace(/{fecha_cierre}/g, deal.fecha_cierre || "");

  // Reemplazar variables de campos personalizados por ID o nombre ({cf_id} o {NOMBRE DEL CAMPO})
  const cfVals = deal.custom_fields || {};
  (customFieldsDef || []).filter(cf => cf && cf.entidad !== "deal_std").forEach(cf => {
    if (!cf?.id) return;
    const valStr = String(cfVals[cf.id] ?? "");
    out = out.split(`{${cf.id}}`).join(valStr);
    if (cf.nombre) out = out.split(`{${cf.nombre}}`).join(valStr);
  });
  return out;
};

const getFieldValue = (deal, contacto, empresa, fieldId, ctx = {}) => {
  if (fieldId === "etapa_anterior") return ctx.fromStageId ?? deal.etapa_anterior ?? "";
  if (fieldId === "etapa_id") return ctx.toStageId ?? deal.etapa_id ?? "";
  if (fieldId === "cliente_nombre") return contacto?.nombre || "";
  if (fieldId === "cliente_email") return contacto?.email || "";
  if (fieldId === "cliente_tel") return contacto?.telefono || "";
  if (fieldId === "empresa_nombre") return empresa?.nombre || contacto?.empresa || "";
  if (deal[fieldId] !== undefined) return deal[fieldId];
  return deal.custom_fields?.[fieldId];
};

const evaluateRuleCondition = (c, deal, contacto, empresa, ctx = {}) => {
  if (c.fieldId === "cambio_etapa") {
    const reqFrom = c.fromStageId || "";
    const reqTo = c.toStageId || "";
    const actualFrom = String(ctx.fromStageId ?? deal.etapa_anterior ?? "");
    const actualTo = String(ctx.toStageId ?? deal.etapa_id ?? "");
    // Debe haber un cambio real de etapa
    if (actualFrom && actualTo && actualFrom === actualTo) return false;
    const fromOk = !reqFrom || reqFrom === "*" || actualFrom === reqFrom;
    const toOk = !reqTo || reqTo === "*" || actualTo === reqTo;
    return fromOk && toOk;
  }
  const val = getFieldValue(deal, contacto, empresa, c.fieldId, ctx);
  if (c.fieldId === "valor" && (c.op === "set" || c.op === "not_set")) {
    const hasAmount = Number(val) > 0;
    return c.op === "set" ? hasAmount : !hasAmount;
  }
  return matchCondition(val, c.op, c.val);
};

/**
 * EJECUTOR DE UNA REGLA INDIVIDUAL
 */
export const executeSingleRule = async (db, rule, deal, helpers = {}) => {
  const { guardarEnSupa, eliminarDeSupa, forceTestMode, fromStageId, toStageId } = helpers;
  const testMode = forceTestMode !== undefined
    ? !!forceTestMode
    : (typeof localStorage !== "undefined" && localStorage.getItem(TEST_MODE_KEY) === "true");

  const contacto = (db.contactos || []).find(c => c.id === deal.contacto_id) || null;
  const empresa = (db.empresas || []).find(e => e.id === deal.empresa_id) || null;
  const cfg = rule.config || {};
  const ctx = {
    fromStageId: fromStageId !== undefined ? fromStageId : (deal.etapa_anterior ?? ""),
    toStageId: toStageId !== undefined ? toStageId : (deal.etapa_id ?? "")
  };

  // 1. Verificar condiciones lógicas (incluyendo transición de etapa De -> A)
  const conditions = cfg.condiciones || [];
  if (conditions.length > 0) {
    const allMatch = conditions.every(c => evaluateRuleCondition(c, deal, contacto, empresa, ctx));
    if (!allMatch) {
      const res = { ok: true, skipped: true, detail: "Condiciones no cumplidas (omitida)" };
      pushLog({ rule_id: rule.id, rule_nombre: rule.nombre, tipo: rule.tipo, deal_titulo: deal.titulo || "Sin título", ok: true, skipped: true, test_mode: testMode, detalle: res.detail });
      return res;
    }
  }

  // 2. Modo Prueba: simula sin modificar ni enviar mensajes reales
  if (testMode) {
    const msgPreview = cfg.mensaje ? ` · "${replaceVars(cfg.mensaje, deal, contacto, empresa, db.campos_personalizados).slice(0, 60)}"` : "";
    const detail = `Simulado en Modo Prueba (${rule.tipo})${msgPreview}`;
    pushLog({ rule_id: rule.id, rule_nombre: rule.nombre, tipo: rule.tipo, deal_titulo: deal.titulo || "Sin título", ok: true, test_mode: true, detalle: detail });
    return { ok: true, simulated: true, detail };
  }

  const apiBase = getApiUrl(db);
  const hoy = new Date().toISOString().slice(0, 10);

  try {
    let detail = "Ejecutada correctamente";

    switch (rule.tipo) {
      case "enviar_wa": {
        const texto = replaceVars(cfg.mensaje || `Hola {nombre}, damos seguimiento a tu solicitud "{titulo}".`, deal, contacto, empresa, db.campos_personalizados);
        const phone = contacto?.telefono;
        if (!phone) throw new Error("El contacto vinculado no tiene número de teléfono");
        const accId = cfg.account_id || db.whatsapp_accounts?.[0]?.id || "";
        const r = await fetch(`${apiBase}/api/whatsapp/send`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accountId: accId, phone, text: texto, dealId: deal.id, org_id: db.usuario?.org_id })
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(j.error || `Error HTTP ${r.status}`);
        detail = `WhatsApp enviado a ${phone}`;
        break;
      }

      case "enviar_email": {
        const toEmail = contacto?.email;
        if (!toEmail) throw new Error("El contacto vinculado no tiene email");
        const accObj = (db.email_accounts || []).find(a => a.id === cfg.account_id)
          || (db.email_accounts || []).find(a => a.active)
          || db.email_accounts?.[0];
        if (!accObj) throw new Error("No hay ninguna cuenta de correo conectada en Configuración");
        const subject = replaceVars(cfg.asunto || `Seguimiento: {titulo}`, deal, contacto, empresa, db.campos_personalizados);
        const body = replaceVars(cfg.mensaje || `Hola {nombre}, gracias por tu interés.`, deal, contacto, empresa, db.campos_personalizados);
        const html = cfg.html ? replaceVars(cfg.html, deal, contacto, empresa, db.campos_personalizados) : undefined;
        await sendCrmEmail({
          db,
          account: accObj,
          accountId: accObj.id,
          to: toEmail,
          subject,
          body,
          html,
          dealId: deal.id,
          contactoId: contacto?.id
        });
        detail = `Email enviado a ${toEmail}`;
        break;
      }

      case "run_webhook": {
        if (!cfg.url) throw new Error("Falta la URL del Webhook");
        const r = await fetch(`${apiBase}/api/internal/run-webhook`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: cfg.url,
            payload: { evento: rule.nombre, deal, contacto, empresa, timestamp: new Date().toISOString() }
          })
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(j.error || `Error HTTP ${r.status}`);
        detail = `Webhook enviado (${j.status || 200}) a ${cfg.url}`;
        break;
      }

      case "change_stage": {
        if (!cfg.etapa_destino) throw new Error("No se configuró la etapa destino");
        if (cfg.etapa_destino !== deal.etapa_id) {
          const { error } = await guardarEnSupa("deals", { ...deal, etapa_id: cfg.etapa_destino });
          if (error) throw error;
          detail = `Etapa cambiada a ${cfg.etapa_destino}`;
        } else {
          detail = "El deal ya estaba en la etapa destino";
        }
        break;
      }

      case "change_resp": {
        if (!cfg.responsable_id) throw new Error("No se seleccionó un responsable");
        const user = (db.usuariosApp || []).find(u => u.id === cfg.responsable_id || u.name === cfg.responsable_id);
        const nuevoResp = user?.name || cfg.responsable_id;
        const { error } = await guardarEnSupa("deals", { ...deal, responsable: nuevoResp });
        if (error) throw error;
        detail = `Responsable asignado a ${nuevoResp}`;
        break;
      }

      case "create_task": {
        const task = {
          id: "t" + uid(),
          titulo: replaceVars(cfg.titulo_tarea || `Seguimiento: {titulo}`, deal, contacto, empresa),
          descripcion: replaceVars(cfg.desc_tarea || "Tarea generada automáticamente por regla del pipeline.", deal, contacto, empresa),
          prioridad: cfg.prioridad || "media",
          estado: "pendiente",
          asignado: deal.responsable || db.usuario?.name || "",
          vencimiento: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
          contacto_id: deal.contacto_id || null,
          deal_id: deal.id,
          creado: new Date().toISOString()
        };
        const { error } = await guardarEnSupa("tareas", task);
        if (error) throw error;
        detail = `Tarea creada: "${task.titulo}"`;
        break;
      }

      case "notif_user": {
        const noti = {
          id: uuid(),
          usuario_id: db.usuario?.id || "u1",
          titulo: replaceVars(cfg.asunto || rule.nombre || "Notificación CRM", deal, contacto, empresa),
          mensaje: replaceVars(cfg.mensaje || `Lead "{titulo}" actualizado.`, deal, contacto, empresa),
          tipo: "info",
          leida: false,
          creado: new Date().toISOString()
        };
        const { error } = await guardarEnSupa("notificaciones", noti);
        if (error) throw error;
        detail = `Notificación enviada: "${noti.titulo}"`;
        break;
      }

      case "add_comment": {
        const texto = replaceVars(cfg.mensaje || `Automatización "${rule.nombre}" ejecutada.`, deal, contacto, empresa);
        const act = {
          id: "a" + uid(),
          tipo: "nota",
          titulo: rule.nombre || "Automatización",
          notas: texto,
          deal_id: deal.id,
          contacto_id: deal.contacto_id || null,
          responsable: db.usuario?.name || "Sistema",
          fecha: new Date().toISOString(),
          hecho: true,
          creado: new Date().toISOString()
        };
        const { error } = await guardarEnSupa("actividades", act);
        if (error) throw error;
        detail = `Actividad registrada en el historial`;
        break;
      }

      case "mod_item": {
        const updatedFields = {};
        (cfg.campos || []).forEach(f => {
          const val = replaceVars(f.value, deal, contacto, empresa);
          updatedFields[f.id] = (f.id === "valor" || f.id === "prob") ? Number(val) || 0 : val;
        });
        if (Object.keys(updatedFields).length === 0) throw new Error("No se configuraron campos a modificar");
        const { error } = await guardarEnSupa("deals", { ...deal, ...updatedFields });
        if (error) throw error;
        detail = `Campos actualizados: ${Object.keys(updatedFields).join(", ")}`;
        break;
      }

      case "add_tag": {
        const tag = String(cfg.tag || "").trim();
        if (!tag) throw new Error("No se indicó la etiqueta");
        const current = Array.isArray(deal.etiquetas) ? deal.etiquetas : [];
        const nextTags = current.includes(tag) ? current : [...current, tag];
        const { error } = await guardarEnSupa("deals", { ...deal, etiquetas: nextTags });
        if (error) throw error;
        detail = `Etiqueta "${tag}" agregada`;
        break;
      }

      case "remove_tag": {
        const tag = String(cfg.tag || "").trim();
        if (!tag) throw new Error("No se indicó la etiqueta");
        const current = Array.isArray(deal.etiquetas) ? deal.etiquetas : [];
        const nextTags = current.filter(t => t !== tag);
        const { error } = await guardarEnSupa("deals", { ...deal, etiquetas: nextTags });
        if (error) throw error;
        detail = `Etiqueta "${tag}" eliminada`;
        break;
      }

      case "copy_deal": {
        const targetPl = (db.pipelines || []).find(p => p.id === cfg.pipeline_destino) || (db.pipelines || [])[0];
        const targetEt = cfg.etapa_destino || targetPl?.etapas?.[0]?.id || deal.etapa_id;
        const copia = {
          ...deal,
          id: "d" + uid(),
          titulo: `${deal.titulo} (Copia)`,
          pipeline_id: targetPl?.id || deal.pipeline_id,
          etapa_id: targetEt,
          creado: hoy
        };
        const { error } = await guardarEnSupa("deals", copia);
        if (error) throw error;
        detail = `Duplicado en ${targetPl?.nombre || "Pipeline"}`;
        break;
      }

      case "delete_item": {
        if (!eliminarDeSupa) throw new Error("Acción de eliminación no disponible");
        const { error } = await eliminarDeSupa("deals", deal.id);
        if (error) throw error;
        detail = `Oportunidad "${deal.titulo}" eliminada`;
        break;
      }

      case "upd_contact": {
        if (!contacto) throw new Error("Este deal no tiene un contacto vinculado");
        const updates = {};
        if (cfg.estado_contacto) updates.estado = cfg.estado_contacto;
        (cfg.campos || []).forEach(f => {
          updates[f.id] = replaceVars(f.value, deal, contacto, empresa);
        });
        if (Object.keys(updates).length === 0) throw new Error("No se configuraron cambios para el contacto");
        const { error } = await guardarEnSupa("contactos", { ...contacto, ...updates });
        if (error) throw error;
        detail = `Contacto "${contacto.nombre}" actualizado`;
        break;
      }

      case "scoring": {
        if (!contacto) throw new Error("Este deal no tiene un contacto vinculado");
        const delta = Number(cfg.puntos ?? 10);
        const nuevoScore = Math.max(0, Math.min(100, (Number(contacto.score) || 0) + delta));
        const { error } = await guardarEnSupa("contactos", { ...contacto, score: nuevoScore });
        if (error) throw error;
        detail = `Score de ${contacto.nombre} actualizado a ${nuevoScore}/100`;
        break;
      }

      case "data_clean": {
        const campo = cfg.campo || "titulo";
        const metodo = cfg.metodo || "trim";
        const rawVal = deal[campo];
        if (typeof rawVal !== "string") throw new Error(`El campo "${campo}" no es texto`);
        const limpio = metodo === "upper" ? rawVal.toUpperCase() : metodo === "lower" ? rawVal.toLowerCase() : rawVal.trim().replace(/\s+/g, " ");
        const { error } = await guardarEnSupa("deals", { ...deal, [campo]: limpio });
        if (error) throw error;
        detail = `Campo "${campo}" limpiado (${metodo})`;
        break;
      }

      // ─── NUEVAS ACCIONES PRO (OPCIONES 1, 2 Y 4) ───────────────────────────
      case "post_team_chat": {
        const rooms = Array.isArray(db.team_chat_rooms) ? db.team_chat_rooms : [];
        let targetRoom = rooms.find(r => r && r.id === cfg.room_id)
          || rooms.find(r => r && r.es_general)
          || rooms.find(r => r && r.tipo === "group")
          || null;

        const nowIso = new Date().toISOString();
        if (!targetRoom) {
          const orgId = db.usuario?.org_id || "00000000-0000-0000-0000-000000000001";
          targetRoom = {
            id: `tgrp_general_${orgId}`,
            org_id: orgId,
            tipo: "group",
            es_general: true,
            nombre: "General",
            descripcion: "Canal general del equipo",
            icono: "🏢",
            color: "#111111",
            miembros: [],
            admins: [],
            creado: nowIso,
            ultima_actividad: nowIso
          };
        }

        const texto = replaceVars(
          cfg.mensaje || `🚀 Actualización en Pipeline: *{titulo}* (${contacto?.nombre || "Cliente"}) — $${deal.valor || 0} · Resp: {responsable}`,
          deal, contacto, empresa, db.campos_personalizados
        );

        const msg = {
          id: "tmsg_" + uid(),
          org_id: db.usuario?.org_id,
          room_id: targetRoom.id,
          sender_id: db.usuario?.id || "sistema_auto",
          sender_name: cfg.remitente || "Automatización CRM",
          sender_avatar: "⚡",
          sender_role: "admin",
          texto,
          deal_ref: { id: deal.id, titulo: deal.titulo || "Lead", valor: deal.valor || 0 },
          reacciones: {},
          editado: false,
          eliminado: false,
          creado: nowIso
        };

        const { error: msgErr } = await guardarEnSupa("team_chat_messages", msg);
        if (msgErr) throw msgErr;
        await guardarEnSupa("team_chat_rooms", {
          ...targetRoom,
          ultimo_mensaje: texto.slice(0, 120),
          ultimo_mensaje_por: msg.sender_name,
          ultima_actividad: nowIso
        }).catch(() => {});
        detail = `Publicado en Chat de Equipo (${targetRoom.es_general ? "#General" : targetRoom.nombre})`;
        break;
      }

      case "create_portal": {
        const orgActual = (db.organizacion || []).find(o => o.id === db.usuario?.org_id);
        const orgName = orgActual?.nombre || db.empresaConfigs?.nombre || "Ensing";
        const existingPortal = (db.client_portals || []).find(p => p && p.deal_id === deal.id);
        let portal = existingPortal;

        if (!portal) {
          const token = "cli" + uid();
          portal = {
            id: "pt" + uid(),
            token,
            deal_id: deal.id,
            contacto_id: contacto?.id || null,
            cliente_nombre: contacto?.nombre || deal.titulo || "Cliente",
            cliente_email: contacto?.email || "",
            cliente_telefono: contacto?.telefono || "",
            proyecto_titulo: deal.titulo || "Proyecto Activo",
            empresa_emisora: orgName,
            asesor_nombre: deal.responsable || db.usuario?.name || "Ejecutivo",
            asesor_telefono: db.usuario?.telefono || "",
            mensaje_bienvenida: cfg.bienvenida || "Aquí puedes seguir el avance de tu proyecto en tiempo real, descargar tus propuestas y consultar tus facturas.",
            mostrar_etapas: true,
            mostrar_cotizaciones: true,
            mostrar_facturas: true,
            activo: true,
            creado: new Date().toISOString()
          };
          const { error: pErr } = await guardarEnSupa("client_portals", portal);
          if (pErr) throw pErr;
        }

        const portalUrl = buildPublicHashUrl(`portal/${portal.token || portal.id}`);
        let sentNote = "";
        if (cfg.enviar_wa !== false && contacto?.telefono) {
          const rawMsg = cfg.mensaje || `Hola {nombre} 👋 Ya tienes listo tu *Portal de Cliente* para ver el avance de *{titulo}* y tus documentos en tiempo real:\n\n{link_portal}`;
          const texto = replaceVars(rawMsg, deal, contacto, empresa, db.campos_personalizados)
            .replace(/{link_portal}/g, portalUrl);
          const accId = cfg.account_id || db.whatsapp_accounts?.[0]?.id || "";
          const r = await fetch(`${apiBase}/api/whatsapp/send`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ accountId: accId, phone: contacto.telefono, text: texto, dealId: deal.id, org_id: db.usuario?.org_id })
          });
          const j = await r.json().catch(() => ({}));
          sentNote = (r.ok && j.ok) ? ` y enviado por WhatsApp a ${contacto.telefono}` : " (portal creado, WhatsApp no disponible)";
        }
        detail = `${existingPortal ? "Portal reutilizado" : "Portal creado"}${sentNote}`;
        break;
      }

      case "create_recurring_billing": {
        const exists = (db.cobros_recurrentes || []).find(c => c && c.deal_id === deal.id && c.estado === "activo");
        if (exists) {
          detail = `Ya existe un cobro recurrente activo para "${deal.titulo}"`;
          break;
        }
        const montoFinal = Number(cfg.monto) > 0 ? Number(cfg.monto) : (Number(deal.valor) || 0);
        if (montoFinal <= 0) throw new Error("El monto del cobro recurrente debe ser mayor a 0");
        const diasPrimer = Math.max(1, Number(cfg.dias_primer_cobro) || 30);
        const rec = {
          id: "rec" + uid(),
          contacto_id: contacto?.id || null,
          deal_id: deal.id,
          cliente_nombre: contacto?.nombre || deal.titulo || "Cliente",
          cliente_telefono: contacto?.telefono || "",
          cliente_email: contacto?.email || "",
          concepto: replaceVars(cfg.concepto || `Suscripción / Mensualidad: {titulo}`, deal, contacto, empresa, db.campos_personalizados),
          monto: montoFinal,
          frecuencia: cfg.frecuencia || "mensual",
          proximo_cobro: addDaysToYmd(diasPrimer),
          notas: "Creado automáticamente por regla del Pipeline",
          estado: "activo",
          historial_pagos: [],
          creado: new Date().toISOString()
        };
        const { error: cErr } = await guardarEnSupa("cobros_recurrentes", rec);
        if (cErr) throw cErr;
        detail = `Cobro ${rec.frecuencia} de $${montoFinal} programado para ${rec.proximo_cobro}`;
        break;
      }

      case "send_booking_link": {
        const phone = contacto?.telefono;
        if (!phone) throw new Error("El contacto vinculado no tiene número de teléfono");
        const bks = Array.isArray(db.booking_links) ? db.booking_links : [];
        const bk = bks.find(b => b && b.id === cfg.booking_id) || bks.find(b => b && b.activo !== false) || bks[0];
        if (!bk) throw new Error("Crea primero una Agenda de Citas Online en Agenda → Agenda de Citas");
        const agendaUrl = buildPublicHashUrl(`agendar/${bk.slug || bk.id}`);
        const rawMsg = cfg.mensaje || `Hola {nombre} 👋 Te comparto mi calendario para que elijas día, hora y plataforma (Meet, Teams o Zoom) para conversar sobre *{titulo}*:\n\n{link_agenda}`;
        const texto = replaceVars(rawMsg, deal, contacto, empresa, db.campos_personalizados)
          .replace(/{link_agenda}/g, agendaUrl);
        const accId = cfg.account_id || db.whatsapp_accounts?.[0]?.id || "";
        const r = await fetch(`${apiBase}/api/whatsapp/send`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accountId: accId, phone, text: texto, dealId: deal.id, org_id: db.usuario?.org_id })
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(j.error || `Error HTTP ${r.status}`);
        detail = `Enlace de agenda "${bk.titulo}" enviado por WhatsApp a ${phone}`;
        break;
      }

      case "schedule_followup": {
        const canal = cfg.canal === "email" ? "email" : "whatsapp";
        const destino = canal === "email" ? contacto?.email : contacto?.telefono;
        if (!destino) throw new Error(canal === "email" ? "El contacto no tiene correo electrónico" : "El contacto no tiene teléfono");
        const valNum = Math.max(1, Number(cfg.delay_valor) || 24);
        const unit = cfg.delay_unidad || "horas";
        const multMs = unit === "minutos" ? 60000 : unit === "dias" ? 86400000 : 3600000;
        const sendAt = new Date(Date.now() + valNum * multMs).toISOString();

        const bks = Array.isArray(db.booking_links) ? db.booking_links : [];
        const bk = bks.find(b => b && b.activo !== false) || bks[0];
        const agendaUrl = bk ? buildPublicHashUrl(`agendar/${bk.slug || bk.id}`) : "";
        const latestQuote = (db.cotizaciones || []).find(q => q && q.deal_id === deal.id);
        const propUrl = latestQuote ? buildPublicHashUrl(`propuesta/${latestQuote.token || latestQuote.id}`) : "";

        const texto = replaceVars(
          cfg.mensaje || `Hola {nombre}, paso a dar seguimiento a *{titulo}*. ¿Tienes alguna duda para avanzar?`,
          deal, contacto, empresa, db.campos_personalizados
        )
          .replace(/{link_agenda}/g, agendaUrl)
          .replace(/{link_propuesta}/g, propUrl);

        const asunto = canal === "email"
          ? replaceVars(cfg.asunto || `Seguimiento: {titulo}`, deal, contacto, empresa, db.campos_personalizados)
          : "";

        const sched = {
          id: "sch" + uid(),
          canal,
          account_id: cfg.account_id || "",
          contacto_id: contacto?.id || null,
          contacto_nombre: contacto?.nombre || deal.titulo || "Cliente",
          destino_nombre: contacto?.nombre || deal.titulo || "Cliente",
          destino,
          deal_id: deal.id,
          asunto,
          mensaje: texto,
          programado_para: sendAt,
          estado: "pendiente",
          creado_por_id: db.usuario?.id || "",
          creado_por_nombre: db.usuario?.name || "Automatización",
          cancel_on_stage_change: cfg.cancelar_si_cambia_etapa !== false,
          origin_etapa_id: deal.etapa_id || "",
          auto_rule_id: rule.id,
          creado: new Date().toISOString()
        };
        const { error: sErr } = await guardarEnSupa("scheduled_messages", sched);
        if (sErr) throw sErr;
        detail = `Seguimiento (${canal}) programado en ${valNum} ${unit} para ${destino}`;
        break;
      }

      case "round_robin": {
        const myOrg = db.usuario?.org_id;
        const orgUsers = (db.usuariosApp || []).filter(u => u && (!myOrg || !u.org_id || u.org_id === myOrg));
        const selectedIds = Array.isArray(cfg.miembros_ids) && cfg.miembros_ids.length > 0
          ? cfg.miembros_ids.map(String)
          : orgUsers.map(u => String(u.id));
        const pool = orgUsers.filter(u => selectedIds.includes(String(u.id)));
        if (pool.length === 0) throw new Error("No hay ejecutivos disponibles para el reparto Round-Robin");

        const lsKey = `crm_rr_idx_${rule.id}`;
        const prevIdx = Number(cfg.rr_last_index ?? (typeof localStorage !== "undefined" ? localStorage.getItem(lsKey) : -1));
        const nextIdx = (isNaN(prevIdx) || prevIdx < 0) ? 0 : (prevIdx + 1) % pool.length;
        const chosen = pool[nextIdx];

        const { error: uErr } = await guardarEnSupa("deals", {
          ...deal,
          responsable: chosen.name,
          responsable_id: chosen.id
        });
        if (uErr) throw uErr;

        try { if (typeof localStorage !== "undefined") localStorage.setItem(lsKey, String(nextIdx)); } catch (_) {}
        guardarEnSupa("automatizaciones", {
          ...rule,
          config: { ...cfg, rr_last_index: nextIdx }
        }).catch(() => {});

        if (cfg.notificar_vendedor !== false && chosen.id) {
          guardarEnSupa("notificaciones", {
            id: uuid(),
            usuario_id: chosen.id,
            titulo: `🎯 Nuevo lead asignado (turno): ${deal.titulo}`,
            mensaje: `Se te asignó automáticamente el lead "${deal.titulo}" (${contacto?.nombre || "Cliente"}).`,
            tipo: "info",
            url: "pipeline",
            leida: false,
            creado: new Date().toISOString()
          }).catch(() => {});
        }
        detail = `Lead asignado por turno (Round-Robin) a ${chosen.name}`;
        break;
      }

      default:
        throw new Error(`Tipo de acción "${rule.tipo}" no soportado`);
    }

    pushLog({ rule_id: rule.id, rule_nombre: rule.nombre, tipo: rule.tipo, deal_titulo: deal.titulo || "Sin título", ok: true, test_mode: false, detalle: detail });
    return { ok: true, detail };
  } catch (err) {
    const errMsg = err?.message || String(err);
    console.error(`[AutomationRunner] Error ejecutando ${rule.nombre}:`, errMsg);
    pushLog({ rule_id: rule.id, rule_nombre: rule.nombre, tipo: rule.tipo, deal_titulo: deal.titulo || "Sin título", ok: false, test_mode: false, detalle: errMsg });
    return { ok: false, error: errMsg };
  }
};

/**
 * MOTOR DE AUTOMATIZACIÓN (Ejecuta todas las reglas activas al cambiar de etapa)
 */
export const executeRules = async (db, deal, stageId, helpers = {}) => {
  const prevStageId = helpers.fromStageId !== undefined
    ? helpers.fromStageId
    : (deal.etapa_id && deal.etapa_id !== stageId ? deal.etapa_id : "");

  const rules = (db.automatizaciones || []).filter(r => {
    if (!r || r.activo === false || r.pipeline_id !== deal.pipeline_id) return false;
    const disp = r.config?.disparador || "ambos";
    if (disp === "campo_completado" || disp === "inactividad") return false;
    if (r.etapa_id === stageId || r.etapa_id === "*") return true;
    // También disparar si la regla tiene una condición explícita de cambio de etapa hacia stageId
    const conds = r.config?.condiciones || [];
    return conds.some(c =>
      c.fieldId === "cambio_etapa" &&
      (!c.toStageId || c.toStageId === "*" || c.toStageId === stageId)
    );
  });

  if (rules.length === 0) return [];

  const results = [];
  for (const rule of rules) {
    const r = await executeSingleRule(
      db,
      rule,
      { ...deal, etapa_id: stageId, etapa_anterior: prevStageId },
      { ...helpers, fromStageId: prevStageId, toStageId: stageId }
    );
    results.push({ rule, ...r });
  }
  return results;
};

/**
 * MOTOR DE AUTOMATIZACIÓN POR CAMPO COMPLETADO / ACTUALIZADO
 * Se ejecuta cuando se llena o actualiza un campo del lead (especialmente campos progresivos por etapa).
 * Evita ejecuciones duplicadas verificando que la condición ahora SÍ se cumpla y ANTES NO se cumplía.
 */
export const executeFieldRules = async (db, deal, prevDeal = null, helpers = {}) => {
  if (!deal) return [];
  const contacto = (db.contactos || []).find(c => c.id === deal.contacto_id) || null;
  const empresa = (db.empresas || []).find(e => e.id === deal.empresa_id) || null;
  const customFieldIds = new Set((db.campos_personalizados || []).map(cf => cf.id));

  const rules = (db.automatizaciones || []).filter(r => {
    if (!r || r.activo === false || r.pipeline_id !== deal.pipeline_id) return false;
    const stageOk = !r.etapa_id || r.etapa_id === "*" || r.etapa_id === deal.etapa_id;
    if (!stageOk) return false;

    const conds = r.config?.condiciones || [];
    // Si tiene condición estricta de cambio de etapa, solo aplica al cambiar etapa
    if (conds.some(c => c.fieldId === "cambio_etapa")) return false;

    const disp = r.config?.disparador;
    const hasFieldCond = conds.some(c => c.fieldId !== "cambio_etapa" && c.fieldId !== "etapa_id" && c.fieldId !== "etapa_anterior");
    if (disp === "cambio_etapa" || disp === "inactividad") return false;
    if (disp !== "campo_completado" && disp !== "ambos" && !hasFieldCond) return false;
    if (conds.length === 0) return false;

    // Verificar transición: las condiciones deben cumplirse AHORA y NO haberse cumplido ANTES
    const ctxNow = { fromStageId: deal.etapa_id, toStageId: deal.etapa_id };
    const nowMatches = conds.every(c => evaluateRuleCondition(c, deal, contacto, empresa, ctxNow));
    if (!nowMatches) return false;

    if (prevDeal) {
      const prevContacto = (db.contactos || []).find(c => c.id === prevDeal.contacto_id) || contacto;
      const prevEmpresa = (db.empresas || []).find(e => e.id === prevDeal.empresa_id) || empresa;
      const ctxPrev = { fromStageId: prevDeal.etapa_id, toStageId: prevDeal.etapa_id };
      const prevMatched = conds.every(c => evaluateRuleCondition(c, prevDeal, prevContacto, prevEmpresa, ctxPrev));
      if (prevMatched) return false;
    }

    return true;
  });

  if (rules.length === 0) return [];

  const results = [];
  for (const rule of rules) {
    const r = await executeSingleRule(
      db,
      rule,
      deal,
      { ...helpers, fromStageId: deal.etapa_id, toStageId: deal.etapa_id }
    );
    results.push({ rule, ...r });
  }
  return results;
};

/**
 * MOTOR DE AUTOMATIZACIÓN POR INACTIVIDAD / TIEMPO ESTANCADO EN ETAPA (OPCIÓN 3)
 * Revisa periódicamente leads abiertos que llevan >= X horas/días sin movimiento en su etapa.
 */
export const evaluateInactivityRules = async (db, helpers = {}) => {
  if (!db?.usuario?.id) return [];
  const rules = (db.automatizaciones || []).filter(r =>
    r && r.activo !== false && r.config?.disparador === "inactividad"
  );
  if (rules.length === 0) return [];

  const pipelines = db.pipelines || [];
  const actsByDeal = new Map();
  (db.actividades || []).forEach(a => {
    if (!a?.deal_id) return;
    const ts = new Date(a.creado || a.fecha || 0).getTime();
    if (!isNaN(ts)) actsByDeal.set(a.deal_id, Math.max(actsByDeal.get(a.deal_id) || 0, ts));
  });
  (db.whatsapp_messages || []).forEach(m => {
    if (!m?.deal_id) return;
    const ts = new Date(m.creado || 0).getTime();
    if (!isNaN(ts)) actsByDeal.set(m.deal_id, Math.max(actsByDeal.get(m.deal_id) || 0, ts));
  });

  const firedMap = getInactFiredMap();
  const nowMs = Date.now();
  const results = [];

  for (const rule of rules) {
    const cfg = rule.config || {};
    const val = Math.max(1, Number(cfg.inactividad_valor) || 48);
    const unit = cfg.inactividad_unidad || "horas";
    const thresholdMs = val * (unit === "dias" ? 86400000 : 3600000);

    const candidateDeals = (db.deals || []).filter(d => {
      if (!d || d.pipeline_id !== rule.pipeline_id) return false;
      const pl = pipelines.find(p => p.id === d.pipeline_id);
      const et = pl?.etapas?.find(e => e.id === d.etapa_id);
      if (et?.es_ganado || et?.es_perdido) return false;
      if (rule.etapa_id && rule.etapa_id !== "*" && d.etapa_id !== rule.etapa_id) return false;
      return true;
    });

    for (const deal of candidateDeals) {
      const lastTouch = Math.max(
        actsByDeal.get(deal.id) || 0,
        new Date(deal.actualizado || deal.creado || 0).getTime() || 0
      );
      if (!lastTouch || (nowMs - lastTouch) < thresholdMs) continue;

      const fireKey = `${rule.id}_${deal.id}_${deal.etapa_id}`;
      const prevFired = Number(firedMap[fireKey] || 0);
      if (prevFired > 0) {
        if (!cfg.repetir_inactividad) continue;
        if ((nowMs - prevFired) < thresholdMs) continue;
      }

      markInactFired(fireKey);
      const res = await executeSingleRule(db, rule, deal, {
        ...helpers,
        fromStageId: deal.etapa_id,
        toStageId: deal.etapa_id
      });
      results.push({ rule, deal, ...res });
    }
  }

  return results;
};

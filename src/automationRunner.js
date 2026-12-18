import { uid, uuid, getApiUrl } from "./utils.js";
import { sendCrmEmail } from "./utils/emailSender.js";

const LOGS_KEY = "crm_auto_logs";
const TEST_MODE_KEY = "crm_auto_test_mode";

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
    if (disp === "campo_completado") return false;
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
    if (disp === "cambio_etapa") return false;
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

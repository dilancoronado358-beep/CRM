import { useState, useEffect } from "react";
import { T } from "../theme";
import { uuid } from "../utils";
import { Btn, Inp, Sel, Campo, Modal, EncabezadoSeccion, Ico } from "../components/ui";
import { sileo } from "../utils/sileo";
import { executeSingleRule, getAutomationLogs, clearAutomationLogs } from "../automationRunner";
import {
  canConfigureLeadSettings,
  getCustomOnlyFields,
  getFieldOptions,
  getFieldVisibilityLabel,
  STANDARD_LEAD_FIELDS,
  getStandardFieldStageConfig
} from "../utils/customFields";

// ─── CATEGORÍAS REALES Y FUNCIONALES ─────────────────────────────────────────
const CATEGORIES = [
  { id: "comunicacion", label: "Comunicación y Seguimientos", icon: "mail" },
  { id: "ventas_pro", label: "Portal, Cobros y Equipo", icon: "star" },
  { id: "workflow", label: "Pipeline y Oportunidades", icon: "board" },
  { id: "tareas", label: "Tareas y Notificaciones", icon: "check" },
  { id: "cliente", label: "Contacto y Datos", icon: "user" },
];

const OPERATORS = [
  { id: "==", label: "es igual a" },
  { id: "!=", label: "no es igual a" },
  { id: "contiene", label: "contiene" },
  { id: "no_contiene", label: "no contiene" },
  { id: ">", label: "es mayor que" },
  { id: "<", label: "es menor que" },
  { id: "set", label: "está completo" },
  { id: "not_set", label: "está vacío" },
];

// ─── 22 REGLAS REALES (100% IMPLEMENTADAS EN automationRunner.js) ────────────
const ALL_RULES = [
  // COMUNICACIÓN Y SEGUIMIENTOS
  { cat: "comunicacion", id: "enviar_wa", label: "Enviar mensaje de WhatsApp", sub: "Envía un mensaje automático de WhatsApp al contacto del deal.", icon: "phone" },
  { cat: "comunicacion", id: "schedule_followup", label: "Programar seguimiento futuro (X horas/días)", sub: "Encola un WhatsApp o correo con espera real y cancelación automática si el lead avanza.", icon: "clock" },
  { cat: "comunicacion", id: "send_booking_link", label: "Enviar enlace de Agenda de Citas (WhatsApp)", sub: "Manda automáticamente tu link tipo Calendly (#/agendar/...) para que reserve su reunión.", icon: "calendar" },
  { cat: "comunicacion", id: "enviar_email", label: "Enviar correo electrónico", sub: "Envía un email automático desde tu cuenta conectada al cliente del deal.", icon: "mail" },
  { cat: "comunicacion", id: "run_webhook", label: "Ejecutar Webhook (Make / Zapier / n8n)", sub: "Envía el deal y contacto en JSON por POST a una URL externa.", icon: "link" },

  // PORTAL, COBROS Y EQUIPO (NUEVO)
  { cat: "ventas_pro", id: "post_team_chat", label: "Publicar aviso en Chat de Equipo", sub: "Anuncia cierres o alertas automáticamente en #General o cualquier grupo interno.", icon: "message" },
  { cat: "ventas_pro", id: "create_portal", label: "Crear y enviar Portal del Cliente", sub: "Genera automáticamente el enlace #/portal/... del proyecto y lo envía por WhatsApp.", icon: "link" },
  { cat: "ventas_pro", id: "create_recurring_billing", label: "Crear Cobro Recurrente / Mensualidad", sub: "Registra automáticamente la renovación mensual/anual del cliente en Portal & Cobros.", icon: "credit-card" },

  // PIPELINE Y OPORTUNIDADES
  { cat: "workflow", id: "round_robin", label: "Repartir lead por turno (Round-Robin)", sub: "Asigna leads nuevos de forma equitativa entre tus vendedores y les avisa con sonido.", icon: "users" },
  { cat: "workflow", id: "change_stage", label: "Cambiar etapa del Deal", sub: "Mueve automáticamente la oportunidad a otra etapa del pipeline.", icon: "arrow" },
  { cat: "workflow", id: "change_resp", label: "Cambiar responsable", sub: "Reasigna la oportunidad a otro miembro del equipo.", icon: "users" },
  { cat: "workflow", id: "mod_item", label: "Modificar campos del Deal", sub: "Actualiza monto, probabilidad, título u otro campo de la oportunidad.", icon: "edit" },
  { cat: "workflow", id: "add_tag", label: "Agregar etiqueta", sub: "Añade una etiqueta al deal para segmentación.", icon: "star" },
  { cat: "workflow", id: "remove_tag", label: "Quitar etiqueta", sub: "Elimina una etiqueta específica del deal.", icon: "x" },
  { cat: "workflow", id: "copy_deal", label: "Duplicar en otro Pipeline", sub: "Crea una copia del deal en otro pipeline y etapa.", icon: "board" },
  { cat: "workflow", id: "delete_item", label: "Eliminar oportunidad", sub: "Elimina automáticamente el deal cuando cumple las condiciones.", icon: "trash" },

  // TAREAS Y NOTIFICACIONES
  { cat: "tareas", id: "create_task", label: "Crear tarea automática", sub: "Genera una tarea pendiente asignada al responsable del deal.", icon: "check" },
  { cat: "tareas", id: "notif_user", label: "Enviar notificación interna", sub: "Crea una alerta en el centro de notificaciones del CRM.", icon: "bell" },
  { cat: "tareas", id: "add_comment", label: "Registrar actividad / nota", sub: "Registra automáticamente una nota en el historial de actividades del deal.", icon: "note" },

  // CONTACTO Y DATOS
  { cat: "cliente", id: "upd_contact", label: "Actualizar contacto vinculado", sub: "Cambia el estado (Lead / Prospecto / Cliente) o datos del contacto.", icon: "user" },
  { cat: "cliente", id: "scoring", label: "Ajustar Lead Scoring", sub: "Suma o resta puntos de calificación (0–100) al contacto vinculado.", icon: "trend" },
  { cat: "cliente", id: "data_clean", label: "Limpiar formato de texto", sub: "Convierte a mayúsculas, minúsculas o quita espacios extra en un campo.", icon: "cog" },
];

export const Automatizaciones = ({ db, setDb, guardarEnSupa, eliminarDeSupa }) => {
  const canManageAutomations = canConfigureLeadSettings(db.usuario);
  const [tab, setTab] = useState("reglas");
  const [pipelineId, setPipelineId] = useState(db.pipelines?.[0]?.id || "");
  const [wfs, setWfs] = useState(Array.isArray(db.automatizaciones) ? db.automatizaciones : []);
  const [showAdd, setShowAdd] = useState(false);
  const [showRecipes, setShowRecipes] = useState(false);
  const [addStageId, setAddStageId] = useState(null);
  const [catSel, setCatSel] = useState("comunicacion");
  const [q, setQ] = useState("");
  const [editRule, setEditRule] = useState(null);
  const [testMode, setTestMode] = useState(() => localStorage.getItem("crm_auto_test_mode") === "true");
  const [logs, setLogs] = useState(() => getAutomationLogs());
  const [testingId, setTestingId] = useState(null);

  useEffect(() => {
    if (!pipelineId && db.pipelines?.[0]?.id) setPipelineId(db.pipelines[0].id);
  }, [db.pipelines, pipelineId]);

  useEffect(() => {
    if (Array.isArray(db.automatizaciones)) setWfs(db.automatizaciones);
  }, [db.automatizaciones]);

  useEffect(() => {
    const syncLogs = () => setLogs(getAutomationLogs());
    window.addEventListener("crm-auto-log-updated", syncLogs);
    return () => window.removeEventListener("crm-auto-log-updated", syncLogs);
  }, []);

  const toggleTestMode = () => {
    const next = !testMode;
    setTestMode(next);
    localStorage.setItem("crm_auto_test_mode", next ? "true" : "false");
    sileo.info(next ? "Modo Prueba activado" : "Modo Producción activo", {
      description: next
        ? "Las reglas se simularán y registrarán en Historial sin enviar mensajes ni alterar datos."
        : "Las automatizaciones se ejecutarán en vivo al mover leads entre etapas."
    });
  };

  const customDealFields = getCustomOnlyFields(db.campos_personalizados)
    .filter(f => !f.entidad || f.entidad === "deal")
    .sort((a, b) => (a.orden || 0) - (b.orden || 0));

  const conditionFields = [
    { id: "cambio_etapa", label: "Cambio de etapa (De → A)", type: "stage_transition" },
    { id: "etapa_anterior", label: "Etapa anterior (viene desde)", type: "stage" },
    { id: "etapa_id", label: "Etapa destino (entra a)", type: "stage" },
    ...customDealFields.map(f => ({
      id: f.id,
      label: `Campo personalizado: ${f.nombre}`,
      rawName: f.nombre,
      type: f.tipo || "cadena",
      isCustom: true,
      options: getFieldOptions(f),
      visLabel: getFieldVisibilityLabel(f, db.pipelines)
    })),
    { id: "titulo", label: "Título del negocio", type: "text" },
    { id: "valor", label: "Valor proyectado ($)", type: "number" },
    { id: "prob", label: "Probabilidad de cierre (%)", type: "number" },
    { id: "fecha_cierre", label: "Cierre estimado", type: "date" },
    { id: "etiquetas", label: "Etiquetas", type: "text" },
    { id: "contacto_id", label: "Contacto principal", type: "text" },
    { id: "empresa_id", label: "Empresa asociada", type: "text" },
    { id: "responsable", label: "Responsable asignado", type: "text" },
    { id: "notas", label: "Notas estratégicas", type: "text" },
    { id: "archivos", label: "Documentos adjuntos", type: "archivo" },
    { id: "cliente_nombre", label: "Nombre del contacto", type: "text" },
    { id: "cliente_email", label: "Email del contacto", type: "text" },
    { id: "cliente_tel", label: "Teléfono del contacto", type: "text" },
    { id: "empresa_nombre", label: "Empresa (nombre)", type: "text" }
  ];
  const crmFields = conditionFields.filter(f => f.type !== "stage_transition" && f.id !== "etapa_anterior" && f.id !== "etapa_id");

  const pipeline = (db.pipelines || []).find(p => p.id === pipelineId) || (db.pipelines || [])[0];
  const etapas = pipeline?.etapas || [];
  const usuarios = db.usuariosApp || [];

  const handleAgregarRegla = async (ruleId) => {
    const ruleDef = ALL_RULES.find(r => r.id === ruleId);
    if (!ruleDef) return;

    const newRule = {
      id: uuid(),
      nombre: ruleDef.label,
      etapa_id: addStageId || etapas[0]?.id || "",
      pipeline_id: pipeline?.id || pipelineId,
      tipo: ruleId,
      config: {
        sub: ruleDef.sub,
        disparador: "ambos",
        hora: "inmediatamente",
        condiciones: [],
        campos: [],
        mensaje: ruleId === "enviar_wa"
          ? "Hola {nombre}, gracias por tu interés en {titulo}."
          : ruleId === "schedule_followup"
            ? "Hola {nombre}, paso a dar seguimiento a *{titulo}*. ¿Pudiste revisarlo? Quedo atento."
            : ruleId === "send_booking_link"
              ? "Hola {nombre} 👋 Elige el día, hora y plataforma (Meet, Teams o Zoom) para nuestra reunión sobre *{titulo}* aquí:\n{link_agenda}"
              : ruleId === "post_team_chat"
                ? "🎉 ¡Actualización importante! *{titulo}* ({nombre}) por ${valor} · Asesor: {responsable}"
                : ruleId === "create_portal"
                  ? "Hola {nombre} 👋 Ya tienes listo tu *Portal de Cliente* para ver el avance de *{titulo}* y tus documentos:\n\n{link_portal}"
                  : "",
        asunto: (ruleId === "enviar_email" || ruleId === "schedule_followup") ? "Seguimiento: {titulo}" : "",
        account_id: (ruleId === "enviar_wa" || ruleId === "send_booking_link" || ruleId === "create_portal" || ruleId === "schedule_followup")
          ? (db.whatsapp_accounts?.[0]?.id || "")
          : ruleId === "enviar_email"
            ? ((db.email_accounts || []).find(a => a.active)?.id || db.email_accounts?.[0]?.id || "")
            : "",
        canal: "whatsapp",
        delay_valor: 48,
        delay_unidad: "horas",
        cancelar_si_cambia_etapa: true,
        inactividad_valor: 48,
        inactividad_unidad: "horas",
        repetir_inactividad: false,
        room_id: (db.team_chat_rooms || []).find(r => r && r.es_general)?.id || (db.team_chat_rooms || [])[0]?.id || "",
        remitente: "Automatización CRM",
        booking_id: (db.booking_links || []).find(b => b && b.activo !== false)?.id || (db.booking_links || [])[0]?.id || "",
        enviar_wa: true,
        bienvenida: "Aquí puedes seguir el avance de tu proyecto en tiempo real, descargar tus propuestas y consultar tus facturas.",
        concepto: "Suscripción / Mensualidad: {titulo}",
        monto: 0,
        frecuencia: "mensual",
        dias_primer_cobro: 30,
        miembros_ids: [],
        notificar_vendedor: true,
        etapa_destino: etapas[1]?.id || etapas[0]?.id || "",
        pipeline_destino: db.pipelines?.[0]?.id || "",
        responsable_id: usuarios[0]?.id || "",
        titulo_tarea: ruleId === "create_task" ? "Seguimiento: {titulo}" : "",
        desc_tarea: "",
        prioridad: "media",
        estado_contacto: "prospecto",
        puntos: 15,
        tag: "",
        url: "",
        campo: "titulo",
        metodo: "trim"
      },
      activo: true
    };

    setWfs(prev => [...prev, newRule]);
    setShowAdd(false);
    setEditRule(newRule);
    const { error } = await guardarEnSupa("automatizaciones", newRule);
    if (!error) sileo.success("Regla agregada. Configúrala y guarda los cambios.");
  };

  // Recetas listas en 1 clic adaptadas automáticamente a las etapas del pipeline activo
  const firstStage = etapas[0] || { id: "*", nombre: "Primera etapa" };
  const proposalStage = etapas.find(e => /propuesta|cotiz|negoci/i.test(String(e.nombre || ""))) || etapas[Math.min(1, etapas.length - 1)] || firstStage;
  const wonStage = etapas.find(e => e.es_ganado) || etapas.find(e => /ganad|cerrad/i.test(String(e.nombre || ""))) || etapas[etapas.length - 1] || firstStage;
  const defaultWaId = db.whatsapp_accounts?.[0]?.id || "";
  const defaultGeneralRoomId = (db.team_chat_rooms || []).find(r => r && r.es_general)?.id || (db.team_chat_rooms || [])[0]?.id || "";
  const defaultBookingId = (db.booking_links || []).find(b => b && b.activo !== false)?.id || (db.booking_links || [])[0]?.id || "";

  const RECIPES = [
    {
      id: "rec_welcome_booking",
      badge: firstStage.nombre,
      title: "Bienvenida + Enlace de Agenda de Citas",
      desc: "Al entrar un lead a la primera etapa, le envía automáticamente por WhatsApp tu enlace para agendar reunión por Meet, Teams o Zoom.",
      rules: [{
        nombre: "Bienvenida + Agenda Online",
        etapa_id: firstStage.id,
        tipo: "send_booking_link",
        config: {
          sub: "Envía tu calendario online por WhatsApp al entrar un lead.",
          disparador: "cambio_etapa",
          booking_id: defaultBookingId,
          account_id: defaultWaId,
          mensaje: "Hola {nombre} 👋 Gracias por contactarnos por *{titulo}*. Elige el día, la hora y la plataforma (Meet, Teams o Zoom) para conversar aquí:\n\n{link_agenda}",
          condiciones: []
        }
      }]
    },
    {
      id: "rec_followup_48h",
      badge: proposalStage.nombre,
      title: "Seguimiento automático a las 48 horas",
      desc: "Al mover un lead a Propuesta, programa un WhatsApp en 48h. Si el cliente ya avanzó o cerró antes, se cancela automáticamente.",
      rules: [{
        nombre: "Seguimiento 48h post-propuesta",
        etapa_id: proposalStage.id,
        tipo: "schedule_followup",
        config: {
          sub: "WhatsApp programado en 48h con cancelación inteligente si avanza.",
          disparador: "cambio_etapa",
          canal: "whatsapp",
          delay_valor: 48,
          delay_unidad: "horas",
          cancelar_si_cambia_etapa: true,
          account_id: defaultWaId,
          mensaje: "Hola {nombre} 👋 ¿Pudiste revisar nuestra propuesta para *{titulo}*? Quedo atento a cualquier consulta para ayudarte a iniciar.",
          condiciones: []
        }
      }]
    },
    {
      id: "rec_won_celebrate_portal",
      badge: wonStage.nombre,
      title: "Celebrar Venta Ganada + Portal del Cliente",
      desc: "Crea 2 reglas al ganar: anuncia el cierre en #General del Chat de Equipo y envía automáticamente su Portal del Cliente (#/portal/...) por WhatsApp.",
      rules: [
        {
          nombre: "Anunciar venta ganada en #General",
          etapa_id: wonStage.id,
          tipo: "post_team_chat",
          config: {
            sub: "Publica el logro automáticamente en el Chat de Equipo.",
            disparador: "cambio_etapa",
            room_id: defaultGeneralRoomId,
            remitente: "Bot de Ventas",
            mensaje: "🎉 ¡NUEVA VENTA CERRADA! *{titulo}* ({nombre}) por *${valor}* · Felicitaciones a {responsable} 🚀",
            condiciones: []
          }
        },
        {
          nombre: "Crear y enviar Portal del Cliente",
          etapa_id: wonStage.id,
          tipo: "create_portal",
          config: {
            sub: "Crea el portal del proyecto y envía el enlace por WhatsApp.",
            disparador: "cambio_etapa",
            enviar_wa: true,
            account_id: defaultWaId,
            mensaje: "¡Bienvenido {nombre}! 🎉 Ya creamos tu *Portal de Cliente* donde podrás ver el avance de *{titulo}*, tus propuestas firmadas y facturas:\n\n{link_portal}",
            condiciones: []
          }
        }
      ]
    },
    {
      id: "rec_won_recurring",
      badge: wonStage.nombre,
      title: "Activar Cobro Recurrente al Ganar",
      desc: "Cuando un negocio pasa a Ganado, registra automáticamente su mensualidad en Portal & Cobros con alertas antes del próximo cobro.",
      rules: [{
        nombre: "Registrar mensualidad automática",
        etapa_id: wonStage.id,
        tipo: "create_recurring_billing",
        config: {
          sub: "Crea cobro mensual automático tomando el valor del deal.",
          disparador: "cambio_etapa",
          concepto: "Mensualidad / Servicio: {titulo}",
          monto: 0,
          frecuencia: "mensual",
          dias_primer_cobro: 30,
          condiciones: []
        }
      }]
    },
    {
      id: "rec_cold_72h",
      badge: `${proposalStage.nombre} · 72h`,
      title: "Alerta de Lead Frío (+3 días sin movimiento)",
      desc: "Si un lead permanece 3 días estancado sin mensajes ni actividades, crea automáticamente una tarea urgente para reactivarlo.",
      rules: [{
        nombre: "Alerta lead estancado (+3 días)",
        etapa_id: proposalStage.id,
        tipo: "create_task",
        config: {
          sub: "Disparador por inactividad: crea tarea alta a los 3 días.",
          disparador: "inactividad",
          inactividad_valor: 3,
          inactividad_unidad: "dias",
          repetir_inactividad: false,
          titulo_tarea: "🔥 Reactivar lead frío: {titulo} ({nombre})",
          desc_tarea: "Este lead lleva más de 3 días sin seguimiento en esta etapa.",
          prioridad: "alta",
          condiciones: []
        }
      }]
    },
    {
      id: "rec_round_robin",
      badge: firstStage.nombre,
      title: "Reparto Equitativo de Leads (Round-Robin)",
      desc: "Cada lead nuevo se asigna automáticamente por turno entre tus ejecutivos activos y les manda notificación con sonido.",
      rules: [{
        nombre: "Asignación por turno (Round-Robin)",
        etapa_id: firstStage.id,
        tipo: "round_robin",
        config: {
          sub: "Rota automáticamente el responsable entre el equipo de ventas.",
          disparador: "cambio_etapa",
          miembros_ids: [],
          notificar_vendedor: true,
          condiciones: []
        }
      }]
    }
  ];

  const handleActivarReceta = async (recipe) => {
    const created = recipe.rules.map(r => ({
      id: uuid(),
      nombre: r.nombre,
      etapa_id: r.etapa_id,
      pipeline_id: pipeline?.id || pipelineId,
      tipo: r.tipo,
      config: r.config,
      activo: true
    }));
    setWfs(prev => [...prev, ...created]);
    for (const rule of created) {
      await guardarEnSupa("automatizaciones", rule);
    }
    setShowRecipes(false);
    sileo.success(`Receta "${recipe.title}" activada (${created.length} ${created.length === 1 ? "regla" : "reglas"})`);
  };

  const handleUpdateRule = async (updated) => {
    setWfs(prev => prev.map(w => w.id === updated.id ? updated : w));
    setEditRule(null);
    const { error } = await guardarEnSupa("automatizaciones", updated);
    if (!error) sileo.success("Regla guardada correctamente");
  };

  const handleToggleActivo = async (rule) => {
    const updated = { ...rule, activo: !rule.activo };
    setWfs(prev => prev.map(w => w.id === rule.id ? updated : w));
    await guardarEnSupa("automatizaciones", updated);
  };

  const handleEliminar = async (id) => {
    setWfs(prev => prev.filter(w => w.id !== id));
    await eliminarDeSupa("automatizaciones", id);
    sileo.success("Regla eliminada");
  };

  const handleProbarRegla = async (rule) => {
    const sampleDeal = (db.deals || []).find(d => d.pipeline_id === (pipeline?.id || pipelineId)) || (db.deals || [])[0];
    if (!sampleDeal) {
      sileo.error("Crea al menos un Deal en el Pipeline para probar esta regla.");
      return;
    }
    const transCond = (rule.config?.condiciones || []).find(c => c.fieldId === "cambio_etapa");
    const simFrom = transCond?.fromStageId && transCond.fromStageId !== "*"
      ? transCond.fromStageId
      : (etapas.find(e => e.id !== rule.etapa_id)?.id || sampleDeal.etapa_id || "");
    const simTo = (transCond?.toStageId && transCond.toStageId !== "*")
      ? transCond.toStageId
      : (rule.etapa_id || sampleDeal.etapa_id);

    setTestingId(rule.id);
    try {
      const res = await executeSingleRule(db, rule, { ...sampleDeal, etapa_id: simTo, etapa_anterior: simFrom }, {
        guardarEnSupa,
        eliminarDeSupa,
        fromStageId: simFrom,
        toStageId: simTo
      });
      if (res.ok) {
        sileo.success(res.simulated ? "Simulación exitosa (Modo Prueba)" : res.skipped ? "Regla omitida por condición" : "Regla ejecutada correctamente", {
          description: `${sampleDeal.titulo}: ${res.detail}`
        });
      } else {
        sileo.error("Error en la prueba", { description: res.error });
      }
    } finally {
      setTestingId(null);
    }
  };

  const addInlineCondition = () => {
    if (!editRule) return;
    const curr = editRule.config?.condiciones || [];
    const hasStageCond = curr.some(c => c.fieldId === "cambio_etapa");
    const targetIdx = etapas.findIndex(e => e.id === editRule.etapa_id);
    const defaultFrom = targetIdx > 0 ? etapas[targetIdx - 1].id : (etapas[0]?.id || "*");
    const defaultTo = editRule.etapa_id || etapas[Math.min(1, etapas.length - 1)]?.id || "";

    const newCond = !hasStageCond && etapas.length > 0
      ? { id: uuid(), fieldId: "cambio_etapa", label: "Cambio de etapa (De → A)", op: "==", val: "", fromStageId: defaultFrom, toStageId: defaultTo }
      : { id: uuid(), fieldId: "valor", label: "Monto ($)", op: ">", val: "" };

    setEditRule({
      ...editRule,
      config: {
        ...editRule.config,
        condiciones: [...curr, newCond]
      }
    });
  };

  const addFieldFilledCondition = () => {
    if (!editRule) return;
    const curr = editRule.config?.condiciones || [];
    const targetCf = customDealFields.find(cf => !curr.some(c => c.fieldId === cf.id));
    let newCond = null;
    if (targetCf) {
      newCond = {
        id: uuid(),
        fieldId: targetCf.id,
        label: `Campo personalizado: ${targetCf.nombre}`,
        op: "set",
        val: ""
      };
    } else {
      const stagedStd = STANDARD_LEAD_FIELDS.find(sf => {
        const cfg = getStandardFieldStageConfig(db.campos_personalizados, sf.key);
        return cfg.modo !== "siempre" && !curr.some(c => c.fieldId === sf.key);
      });
      const fallbackStd = stagedStd
        || STANDARD_LEAD_FIELDS.find(sf => !curr.some(c => c.fieldId === sf.key))
        || STANDARD_LEAD_FIELDS[0];
      newCond = {
        id: uuid(),
        fieldId: fallbackStd.key,
        label: fallbackStd.label,
        op: "set",
        val: ""
      };
    }
    setEditRule({
      ...editRule,
      config: {
        ...editRule.config,
        disparador: editRule.config?.disparador === "cambio_etapa" ? "ambos" : (editRule.config?.disparador || "ambos"),
        condiciones: [...curr, newCond]
      }
    });
  };

  const addInlineCampo = () => {
    if (!editRule) return;
    const curr = editRule.config?.campos || [];
    const nextField = crmFields.find(f => !curr.some(c => c.id === f.id)) || crmFields[0];
    if (!nextField) return;
    setEditRule({
      ...editRule,
      config: {
        ...editRule.config,
        campos: [...curr, { id: nextField.id, label: nextField.label, value: "" }]
      }
    });
  };

  const reglasPorEtapa = (eId) => wfs.filter(w => w && w.etapa_id === eId && w.pipeline_id === (pipeline?.id || pipelineId));
  const reglasGlobalesPipeline = wfs.filter(w => w && (!w.etapa_id || w.etapa_id === "*") && w.pipeline_id === (pipeline?.id || pipelineId));

  // Control de acceso estricto: solo Administradores y Managers pueden configurar automatizaciones
  if (!canManageAutomations) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "calc(100vh - 140px)", padding: 24 }}>
        <div style={{ maxWidth: 460, width: "100%", background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 10, padding: "32px 28px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
          <div style={{ width: 44, height: 44, borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, color: T.white, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Ico k="lock" size={20} />
          </div>
          <div style={{ fontSize: 16, fontWeight: 700, color: T.white }}>Acceso restringido</div>
          <div style={{ fontSize: 13, color: T.whiteDim, lineHeight: 1.55 }}>
            La configuración de automatizaciones y reglas del pipeline está disponible únicamente para usuarios con rol <strong>Administrador</strong> o <strong>Manager</strong>.
          </div>
        </div>
      </div>
    );
  }

  // ── VISTA DE PÁGINA COMPLETA PARA CONFIGURAR REGLA ──────────────────────────
  if (editRule) {
    const etapaRule = etapas.find(e => e.id === editRule.etapa_id);
    const ruleDef = ALL_RULES.find(r => r.id === editRule.tipo);
    const varsRapidas = ["{nombre}", "{titulo}", "{valor}", "{empresa}", "{responsable}", ...customDealFields.slice(0, 4).map(cf => `{${cf.nombre}}`)];

    const appendVar = (fieldKey, v) => {
      setEditRule(prev => ({
        ...prev,
        config: { ...prev.config, [fieldKey]: (prev.config?.[fieldKey] || "") + v }
      }));
    };

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {/* CABECERA */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingBottom: 12, borderBottom: `1px solid ${T.border}` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Btn variant="secundario" size="sm" onClick={() => setEditRule(null)}>
              <Ico k="arrow" size={13} style={{ transform: "rotate(180deg)" }} /> Volver
            </Btn>
            <div>
              <div style={{ fontSize: 10.5, color: T.whiteDim, fontWeight: 500 }}>
                Automatizaciones / {pipeline?.nombre || "Pipeline"}{etapaRule ? ` / ${etapaRule.nombre}` : ""}
              </div>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: T.white, letterSpacing: "-0.02em" }}>
                {editRule.nombre || ruleDef?.label || "Configurar Regla"}
              </h2>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Btn variant="secundario" size="sm" onClick={() => handleProbarRegla(editRule)} disabled={testingId === editRule.id}>
              {testingId === editRule.id ? "Probando..." : "Probar ahora"}
            </Btn>
            <Btn variant="secundario" size="sm" onClick={() => setEditRule(null)}>Descartar</Btn>
            <Btn variant="primario" size="sm" onClick={() => handleUpdateRule(editRule)}>Guardar Cambios</Btn>
          </div>
        </div>

        {/* CUERPO EN 2 COLUMNAS */}
        <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.15fr 1fr", gap: 14, alignItems: "start" }}>
          {/* COLUMNA IZQUIERDA: ACCIÓN */}
          <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingBottom: 10, borderBottom: `1px solid ${T.border}` }}>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: T.white, textTransform: "uppercase", letterSpacing: ".05em" }}>Configuración de la Acción</div>
                {ruleDef?.sub && <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 2 }}>{ruleDef.sub}</div>}
              </div>
              <button
                type="button"
                onClick={() => setEditRule({ ...editRule, activo: editRule.activo === false ? true : false })}
                style={{
                  padding: "4px 10px", borderRadius: 5, fontSize: 11, fontWeight: 600, cursor: "pointer",
                  border: `1px solid ${editRule.activo !== false ? T.teal : T.borderHi}`,
                  background: editRule.activo !== false ? T.teal : T.bg0,
                  color: editRule.activo !== false ? T.btnText : T.whiteDim
                }}
              >
                {editRule.activo !== false ? "Activa" : "Pausada"}
              </button>
            </div>

            <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: 10 }}>
              <Campo label="Nombre de la regla">
                <Inp value={editRule.nombre} onChange={e => setEditRule({ ...editRule, nombre: e.target.value })} />
              </Campo>
              <Campo label="Etapa aplicable">
                <Sel value={editRule.etapa_id || ""} onChange={e => setEditRule({ ...editRule, etapa_id: e.target.value })}>
                  <option value="*">Cualquier etapa del pipeline</option>
                  {etapas.map(et => <option key={et.id} value={et.id}>{et.nombre}</option>)}
                </Sel>
              </Campo>
            </div>

            <Campo label="Cuándo se dispara esta automatización">
              <Sel
                value={editRule.config?.disparador || "ambos"}
                onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, disparador: e.target.value } })}
              >
                <option value="ambos">Al cambiar de etapa o al llenar/actualizar un campo del lead</option>
                <option value="campo_completado">Solo al llenar/actualizar un campo del lead (sin mover etapa)</option>
                <option value="cambio_etapa">Solo al entrar a la etapa</option>
                <option value="inactividad">Por inactividad (si lleva X horas/días sin movimiento en esta etapa)</option>
              </Sel>
            </Campo>

            {editRule.config?.disparador === "inactividad" && (
              <div style={{ padding: 12, borderRadius: 8, background: T.bg0, border: `1px solid ${T.amber}60`, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: T.amber, textTransform: "uppercase", letterSpacing: ".05em" }}>
                  Configuración de Inactividad (Anti-enfriamiento)
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <Campo label="Disparar después de">
                    <Inp
                      type="number"
                      min="1"
                      value={editRule.config?.inactividad_valor ?? 48}
                      onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, inactividad_valor: Math.max(1, Number(e.target.value) || 1) } })}
                    />
                  </Campo>
                  <Campo label="Unidad de tiempo">
                    <Sel
                      value={editRule.config?.inactividad_unidad || "horas"}
                      onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, inactividad_unidad: e.target.value } })}
                    >
                      <option value="horas">Horas sin actividad</option>
                      <option value="dias">Días sin actividad</option>
                    </Sel>
                  </Campo>
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: T.white, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={Boolean(editRule.config?.repetir_inactividad)}
                    onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, repetir_inactividad: e.target.checked } })}
                  />
                  Repetir si sigue sin movimiento otro período igual
                </label>
              </div>
            )}

            {editRule.tipo === "enviar_wa" && (
              <>
                <Campo label="Canal de WhatsApp">
                  <Sel value={editRule.config?.account_id || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, account_id: e.target.value } })}>
                    <option value="">Canal conectado automáticamente</option>
                    {(db.whatsapp_accounts || []).map(acc => <option key={acc.id} value={acc.id}>{acc.nombre}</option>)}
                  </Sel>
                </Campo>
                <Campo label="Mensaje de WhatsApp">
                  <Inp rows={4} value={editRule.config?.mensaje || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, mensaje: e.target.value } })} placeholder="Hola {nombre}, gracias por tu interés en {titulo}." />
                </Campo>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 10.5, fontWeight: 600, color: T.whiteDim, textTransform: "uppercase" }}>Variables:</span>
                  {varsRapidas.map(v => (
                    <button key={v} type="button" onClick={() => appendVar("mensaje", v)} style={{ padding: "2px 8px", borderRadius: 4, border: `1px solid ${T.border}`, background: T.bg0, color: T.white, fontSize: 11, fontFamily: "monospace", cursor: "pointer" }}>{v}</button>
                  ))}
                </div>
              </>
            )}

            {editRule.tipo === "enviar_email" && (
              <>
                <Campo label="Cuenta de correo emisora">
                  <Sel value={editRule.config?.account_id || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, account_id: e.target.value } })}>
                    <option value="">Primera cuenta activa</option>
                    {(db.email_accounts || []).map(acc => <option key={acc.id} value={acc.id}>{acc.email}</option>)}
                  </Sel>
                </Campo>
                <Campo label="Asunto del correo">
                  <Inp value={editRule.config?.asunto || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, asunto: e.target.value } })} placeholder="Seguimiento: {titulo}" />
                </Campo>
                <Campo label="Mensaje del correo">
                  <Inp rows={4} value={editRule.config?.mensaje || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, mensaje: e.target.value } })} placeholder="Hola {nombre}..." />
                </Campo>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 10.5, fontWeight: 600, color: T.whiteDim, textTransform: "uppercase" }}>Variables:</span>
                  {varsRapidas.map(v => (
                    <button key={v} type="button" onClick={() => appendVar("mensaje", v)} style={{ padding: "2px 8px", borderRadius: 4, border: `1px solid ${T.border}`, background: T.bg0, color: T.white, fontSize: 11, fontFamily: "monospace", cursor: "pointer" }}>{v}</button>
                  ))}
                </div>
              </>
            )}

            {editRule.tipo === "run_webhook" && (
              <Campo label="URL del Webhook (POST JSON)">
                <Inp value={editRule.config?.url || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, url: e.target.value } })} placeholder="https://hook.us1.make.com/..." />
              </Campo>
            )}

            {editRule.tipo === "change_stage" && (
              <Campo label="Mover a la etapa">
                <Sel value={editRule.config?.etapa_destino || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, etapa_destino: e.target.value } })}>
                  {etapas.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}
                </Sel>
              </Campo>
            )}

            {editRule.tipo === "change_resp" && (
              <Campo label="Nuevo responsable">
                <Sel value={editRule.config?.responsable_id || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, responsable_id: e.target.value } })}>
                  {usuarios.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                </Sel>
              </Campo>
            )}

            {editRule.tipo === "create_task" && (
              <>
                <Campo label="Título de la tarea">
                  <Inp value={editRule.config?.titulo_tarea || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, titulo_tarea: e.target.value } })} placeholder="Llamar a {nombre} por {titulo}" />
                </Campo>
                <Campo label="Descripción">
                  <Inp rows={3} value={editRule.config?.desc_tarea || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, desc_tarea: e.target.value } })} placeholder="Detalles de la tarea..." />
                </Campo>
                <Campo label="Prioridad">
                  <Sel value={editRule.config?.prioridad || "media"} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, prioridad: e.target.value } })}>
                    <option value="baja">Baja</option>
                    <option value="media">Media</option>
                    <option value="alta">Alta</option>
                  </Sel>
                </Campo>
              </>
            )}

            {(editRule.tipo === "notif_user" || editRule.tipo === "add_comment") && (
              <>
                {editRule.tipo === "notif_user" && (
                  <Campo label="Título de la notificación">
                    <Inp value={editRule.config?.asunto || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, asunto: e.target.value } })} placeholder="Alerta de Pipeline" />
                  </Campo>
                )}
                <Campo label="Texto / Mensaje">
                  <Inp rows={3} value={editRule.config?.mensaje || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, mensaje: e.target.value } })} placeholder="El lead {titulo} avanzó de etapa." />
                </Campo>
              </>
            )}

            {(editRule.tipo === "add_tag" || editRule.tipo === "remove_tag") && (
              <Campo label="Etiqueta">
                <Inp value={editRule.config?.tag || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, tag: e.target.value } })} placeholder="Ej: vip, seguimiento" />
              </Campo>
            )}

            {editRule.tipo === "copy_deal" && (
              <Campo label="Pipeline destino">
                <Sel value={editRule.config?.pipeline_destino || ""} onChange={e => {
                  const pl = (db.pipelines || []).find(p => p.id === e.target.value);
                  setEditRule({ ...editRule, config: { ...editRule.config, pipeline_destino: e.target.value, etapa_destino: pl?.etapas?.[0]?.id || "" } });
                }}>
                  {(db.pipelines || []).map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                </Sel>
              </Campo>
            )}

            {editRule.tipo === "upd_contact" && (
              <Campo label="Nuevo estado del contacto">
                <Sel value={editRule.config?.estado_contacto || "prospecto"} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, estado_contacto: e.target.value } })}>
                  <option value="lead">Lead</option>
                  <option value="prospecto">Prospecto</option>
                  <option value="cliente">Cliente</option>
                  <option value="inactivo">Inactivo</option>
                </Sel>
              </Campo>
            )}

            {editRule.tipo === "scoring" && (
              <Campo label="Puntos a sumar (o número negativo para restar)">
                <Inp type="number" value={editRule.config?.puntos ?? 15} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, puntos: Number(e.target.value) } })} />
              </Campo>
            )}

            {editRule.tipo === "data_clean" && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <Campo label="Campo del deal">
                  <Sel value={editRule.config?.campo || "titulo"} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, campo: e.target.value } })}>
                    <option value="titulo">Título</option>
                    <option value="notas">Notas</option>
                  </Sel>
                </Campo>
                <Campo label="Transformación">
                  <Sel value={editRule.config?.metodo || "trim"} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, metodo: e.target.value } })}>
                    <option value="trim">Quitar espacios extra</option>
                    <option value="upper">MAYÚSCULAS</option>
                    <option value="lower">minúsculas</option>
                  </Sel>
                </Campo>
              </div>
            )}

            {editRule.tipo === "mod_item" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase" }}>Campos a modificar</span>
                  <Btn variant="secundario" size="sm" onClick={addInlineCampo} style={{ height: 26, fontSize: 11 }}>+ Agregar campo</Btn>
                </div>
                {(editRule.config?.campos || []).length === 0 ? (
                  <div style={{ fontSize: 12, color: T.whiteDim, padding: "10px 12px", background: T.bg0, borderRadius: 6, border: `1px dashed ${T.borderHi}` }}>
                    Agrega uno o más campos que se actualizarán automáticamente.
                  </div>
                ) : (editRule.config?.campos || []).map((f, i) => (
                  <div key={i} style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 8, alignItems: "center" }}>
                    <Sel value={f.id} onChange={e => {
                      const picked = crmFields.find(cf => cf.id === e.target.value);
                      const next = [...editRule.config.campos];
                      next[i] = { ...next[i], id: e.target.value, label: picked?.label || e.target.value };
                      setEditRule({ ...editRule, config: { ...editRule.config, campos: next } });
                    }}>
                      {crmFields.map(cf => <option key={cf.id} value={cf.id}>{cf.label}</option>)}
                    </Sel>
                    <Inp value={f.value} onChange={e => {
                      const next = [...editRule.config.campos];
                      next[i] = { ...next[i], value: e.target.value };
                      setEditRule({ ...editRule, config: { ...editRule.config, campos: next } });
                    }} placeholder="Nuevo valor..." />
                    <button type="button" onClick={() => setEditRule({ ...editRule, config: { ...editRule.config, campos: editRule.config.campos.filter((_, idx) => idx !== i) } })} style={{ background: "none", border: "none", color: T.red, cursor: "pointer", padding: 4 }}>
                      <Ico k="trash" size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* EDITORES DE LAS 6 NUEVAS ACCIONES PRO */}
            {editRule.tipo === "schedule_followup" && (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
                  <Campo label="Canal">
                    <Sel value={editRule.config?.canal || "whatsapp"} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, canal: e.target.value } })}>
                      <option value="whatsapp">WhatsApp</option>
                      <option value="email">Correo electrónico</option>
                    </Sel>
                  </Campo>
                  <Campo label="Esperar">
                    <Inp type="number" min="1" value={editRule.config?.delay_valor ?? 48} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, delay_valor: Math.max(1, Number(e.target.value) || 1) } })} />
                  </Campo>
                  <Campo label="Unidad">
                    <Sel value={editRule.config?.delay_unidad || "horas"} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, delay_unidad: e.target.value } })}>
                      <option value="minutos">Minutos</option>
                      <option value="horas">Horas</option>
                      <option value="dias">Días</option>
                    </Sel>
                  </Campo>
                </div>
                {editRule.config?.canal === "email" ? (
                  <>
                    <Campo label="Cuenta emisora">
                      <Sel value={editRule.config?.account_id || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, account_id: e.target.value } })}>
                        <option value="">Primera cuenta activa</option>
                        {(db.email_accounts || []).map(acc => <option key={acc.id} value={acc.id}>{acc.email}</option>)}
                      </Sel>
                    </Campo>
                    <Campo label="Asunto del correo">
                      <Inp value={editRule.config?.asunto || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, asunto: e.target.value } })} placeholder="Seguimiento: {titulo}" />
                    </Campo>
                  </>
                ) : (
                  <Campo label="Canal de WhatsApp">
                    <Sel value={editRule.config?.account_id || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, account_id: e.target.value } })}>
                      <option value="">Canal conectado automáticamente</option>
                      {(db.whatsapp_accounts || []).map(acc => <option key={acc.id} value={acc.id}>{acc.nombre}</option>)}
                    </Sel>
                  </Campo>
                )}
                <Campo label="Mensaje programado">
                  <Inp rows={4} value={editRule.config?.mensaje || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, mensaje: e.target.value } })} />
                </Campo>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 10.5, fontWeight: 600, color: T.whiteDim, textTransform: "uppercase" }}>Variables:</span>
                  {[...varsRapidas, "{link_agenda}", "{link_propuesta}"].map(v => (
                    <button key={v} type="button" onClick={() => appendVar("mensaje", v)} style={{ padding: "2px 8px", borderRadius: 4, border: `1px solid ${T.border}`, background: T.bg0, color: T.white, fontSize: 11, fontFamily: "monospace", cursor: "pointer" }}>{v}</button>
                  ))}
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontWeight: 600, color: T.white, cursor: "pointer", padding: "8px 10px", borderRadius: 6, background: T.bg0, border: `1px solid ${T.border}` }}>
                  <input
                    type="checkbox"
                    checked={editRule.config?.cancelar_si_cambia_etapa !== false}
                    onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, cancelar_si_cambia_etapa: e.target.checked } })}
                  />
                  Cancelar envío automáticamente si el lead ya cambió de etapa o pasó a Ganado
                </label>
              </>
            )}

            {editRule.tipo === "post_team_chat" && (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <Campo label="Sala / Grupo del Chat de Equipo">
                    <Sel value={editRule.config?.room_id || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, room_id: e.target.value } })}>
                      <option value="">#General (automático)</option>
                      {(db.team_chat_rooms || []).filter(r => r && r.tipo === "group").map(r => (
                        <option key={r.id} value={r.id}>{r.es_general ? "#General" : `${r.icono || "💬"} ${r.nombre}`}</option>
                      ))}
                    </Sel>
                  </Campo>
                  <Campo label="Nombre remitente">
                    <Inp value={editRule.config?.remitente || "Automatización CRM"} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, remitente: e.target.value } })} />
                  </Campo>
                </div>
                <Campo label="Mensaje para el equipo">
                  <Inp rows={3} value={editRule.config?.mensaje || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, mensaje: e.target.value } })} />
                </Campo>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 10.5, fontWeight: 600, color: T.whiteDim, textTransform: "uppercase" }}>Variables:</span>
                  {varsRapidas.map(v => (
                    <button key={v} type="button" onClick={() => appendVar("mensaje", v)} style={{ padding: "2px 8px", borderRadius: 4, border: `1px solid ${T.border}`, background: T.bg0, color: T.white, fontSize: 11, fontFamily: "monospace", cursor: "pointer" }}>{v}</button>
                  ))}
                </div>
              </>
            )}

            {editRule.tipo === "create_portal" && (
              <>
                <Campo label="Mensaje de bienvenida dentro del portal">
                  <Inp rows={2} value={editRule.config?.bienvenida || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, bienvenida: e.target.value } })} />
                </Campo>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, fontWeight: 600, color: T.white, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={editRule.config?.enviar_wa !== false}
                    onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, enviar_wa: e.target.checked } })}
                  />
                  Enviar enlace del portal automáticamente por WhatsApp al cliente
                </label>
                {editRule.config?.enviar_wa !== false && (
                  <>
                    <Campo label="Canal de WhatsApp">
                      <Sel value={editRule.config?.account_id || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, account_id: e.target.value } })}>
                        <option value="">Canal conectado automáticamente</option>
                        {(db.whatsapp_accounts || []).map(acc => <option key={acc.id} value={acc.id}>{acc.nombre}</option>)}
                      </Sel>
                    </Campo>
                    <Campo label="Mensaje WhatsApp (usa {link_portal})">
                      <Inp rows={3} value={editRule.config?.mensaje || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, mensaje: e.target.value } })} />
                    </Campo>
                  </>
                )}
              </>
            )}

            {editRule.tipo === "create_recurring_billing" && (
              <>
                <Campo label="Concepto del cobro">
                  <Inp value={editRule.config?.concepto || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, concepto: e.target.value } })} placeholder="Mensualidad / Servicio: {titulo}" />
                </Campo>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
                  <Campo label="Monto fijo (0 = valor del deal)">
                    <Inp type="number" min="0" value={editRule.config?.monto ?? 0} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, monto: Number(e.target.value) || 0 } })} />
                  </Campo>
                  <Campo label="Frecuencia">
                    <Sel value={editRule.config?.frecuencia || "mensual"} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, frecuencia: e.target.value } })}>
                      <option value="mensual">Mensual</option>
                      <option value="trimestral">Trimestral</option>
                      <option value="semestral">Semestral</option>
                      <option value="anual">Anual</option>
                    </Sel>
                  </Campo>
                  <Campo label="1.er cobro en (días)">
                    <Inp type="number" min="1" value={editRule.config?.dias_primer_cobro ?? 30} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, dias_primer_cobro: Math.max(1, Number(e.target.value) || 30) } })} />
                  </Campo>
                </div>
              </>
            )}

            {editRule.tipo === "send_booking_link" && (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <Campo label="Agenda de Citas Online">
                    <Sel value={editRule.config?.booking_id || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, booking_id: e.target.value } })}>
                      <option value="">Primera agenda activa</option>
                      {(db.booking_links || []).map(b => <option key={b.id} value={b.id}>{b.titulo} (#/agendar/{b.slug})</option>)}
                    </Sel>
                  </Campo>
                  <Campo label="Canal de WhatsApp">
                    <Sel value={editRule.config?.account_id || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, account_id: e.target.value } })}>
                      <option value="">Canal conectado automáticamente</option>
                      {(db.whatsapp_accounts || []).map(acc => <option key={acc.id} value={acc.id}>{acc.nombre}</option>)}
                    </Sel>
                  </Campo>
                </div>
                <Campo label="Mensaje WhatsApp (usa {link_agenda})">
                  <Inp rows={4} value={editRule.config?.mensaje || ""} onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, mensaje: e.target.value } })} />
                </Campo>
              </>
            )}

            {editRule.tipo === "round_robin" && (
              <>
                <div style={{ padding: 12, borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase" }}>
                    Ejecutivos que participan en el turno (deja vacío para incluir a todos)
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {usuarios.map(u => {
                      const currIds = Array.isArray(editRule.config?.miembros_ids) ? editRule.config.miembros_ids.map(String) : [];
                      const checked = currIds.includes(String(u.id));
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            const next = checked ? currIds.filter(id => id !== String(u.id)) : [...currIds, String(u.id)];
                            setEditRule({ ...editRule, config: { ...editRule.config, miembros_ids: next } });
                          }}
                          style={{
                            padding: "6px 10px", borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
                            background: checked ? T.teal : T.bg1,
                            color: checked ? T.btnText : T.whiteOff,
                            border: `1px solid ${checked ? T.teal : T.borderHi}`
                          }}
                        >
                          {checked ? "✓ " : ""}{u.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, fontWeight: 600, color: T.white, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={editRule.config?.notificar_vendedor !== false}
                    onChange={e => setEditRule({ ...editRule, config: { ...editRule.config, notificar_vendedor: e.target.checked } })}
                  />
                  Avisar con notificación y sonido al vendedor cuando le toque un lead
                </label>
              </>
            )}
          </div>

          {/* COLUMNA DERECHA: CONDICIONES INLINE (SIN VENTANAS DETRÁS) */}
          <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingBottom: 10, borderBottom: `1px solid ${T.border}` }}>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: T.white, textTransform: "uppercase", letterSpacing: ".05em" }}>Condiciones de Disparo</div>
                <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 2 }}>Opcional: filtra cuándo debe ejecutarse esta regla.</div>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <Btn variant="primario" size="sm" onClick={addFieldFilledCondition} style={{ height: 28, fontSize: 11.5 }}>
                  <Ico k="check" size={11} /> Campo lleno
                </Btn>
                <Btn variant="secundario" size="sm" onClick={addInlineCondition} style={{ height: 28, fontSize: 11.5 }}>
                  <Ico k="plus" size={11} /> Condición
                </Btn>
              </div>
            </div>

            {(editRule.config?.condiciones || []).length === 0 ? (
              <div style={{ padding: "18px 14px", background: T.bg0, borderRadius: 6, border: `1px dashed ${T.borderHi}`, textAlign: "center", color: T.whiteDim, fontSize: 12 }}>
                Sin condiciones. La regla se ejecutará siempre que un negocio entre a la etapa <strong style={{ color: T.white }}>{etapaRule?.nombre || "seleccionada"}</strong>.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {editRule.config.condiciones.map((cond, i) => {
                  const isTransition = cond.fieldId === "cambio_etapa";
                  const isStageField = cond.fieldId === "etapa_anterior" || cond.fieldId === "etapa_id";
                  const pickedFieldMeta = conditionFields.find(cf => cf.id === cond.fieldId);
                  const stageOps = OPERATORS.filter(o => o.id === "==" || o.id === "!=");

                  return (
                    <div key={cond.id} style={{ padding: 12, background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6, display: "flex", flexDirection: "column", gap: 9 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase" }}>Condición #{i + 1}</span>
                        <button
                          type="button"
                          onClick={() => setEditRule({ ...editRule, config: { ...editRule.config, condiciones: editRule.config.condiciones.filter(c => c.id !== cond.id) } })}
                          style={{ background: "none", border: "none", color: T.red, cursor: "pointer", padding: 2 }}
                          title="Quitar condición"
                        >
                          <Ico k="trash" size={12} />
                        </button>
                      </div>

                      <div style={{ display: "grid", gridTemplateColumns: isTransition ? "1fr" : "1fr 1fr", gap: 8 }}>
                        <Sel
                          value={cond.fieldId}
                          onChange={e => {
                            const newFieldId = e.target.value;
                            const picked = conditionFields.find(cf => cf.id === newFieldId);
                            const next = [...editRule.config.condiciones];
                            if (newFieldId === "cambio_etapa") {
                              const targetIdx = etapas.findIndex(et => et.id === editRule.etapa_id);
                              next[i] = {
                                ...next[i],
                                fieldId: newFieldId,
                                label: picked?.label || newFieldId,
                                op: "==",
                                fromStageId: cond.fromStageId || (targetIdx > 0 ? etapas[targetIdx - 1].id : "*"),
                                toStageId: cond.toStageId || editRule.etapa_id || etapas[0]?.id || ""
                              };
                            } else if (newFieldId === "etapa_anterior" || newFieldId === "etapa_id") {
                              next[i] = {
                                ...next[i],
                                fieldId: newFieldId,
                                label: picked?.label || newFieldId,
                                op: "==",
                                val: etapas[0]?.id || ""
                              };
                            } else if (picked?.isCustom) {
                              next[i] = {
                                ...next[i],
                                fieldId: newFieldId,
                                label: picked.label,
                                op: "set",
                                val: ""
                              };
                            } else {
                              next[i] = { ...next[i], fieldId: newFieldId, label: picked?.label || newFieldId };
                            }
                            setEditRule({ ...editRule, config: { ...editRule.config, condiciones: next } });
                          }}
                        >
                          {conditionFields.map(cf => <option key={cf.id} value={cf.id}>{cf.label}</option>)}
                        </Sel>

                        {!isTransition && (
                          <Sel
                            value={cond.op}
                            onChange={e => {
                              const next = [...editRule.config.condiciones];
                              next[i] = { ...next[i], op: e.target.value };
                              setEditRule({ ...editRule, config: { ...editRule.config, condiciones: next } });
                            }}
                          >
                            {(isStageField ? stageOps : OPERATORS).map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                          </Sel>
                        )}
                      </div>

                      {isTransition ? (
                        <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", gap: 8, alignItems: "end" }}>
                          <div>
                            <div style={{ fontSize: 10, fontWeight: 600, color: T.whiteDim, textTransform: "uppercase", marginBottom: 4 }}>Desde etapa</div>
                            <Sel
                              value={cond.fromStageId || "*"}
                              onChange={e => {
                                const next = [...editRule.config.condiciones];
                                next[i] = { ...next[i], fromStageId: e.target.value };
                                setEditRule({ ...editRule, config: { ...editRule.config, condiciones: next } });
                              }}
                            >
                              <option value="*">Cualquier etapa</option>
                              {etapas.map(et => <option key={et.id} value={et.id}>{et.nombre}</option>)}
                            </Sel>
                          </div>
                          <div style={{ paddingBottom: 8, color: T.whiteDim, fontSize: 13, fontWeight: 700 }}>→</div>
                          <div>
                            <div style={{ fontSize: 10, fontWeight: 600, color: T.whiteDim, textTransform: "uppercase", marginBottom: 4 }}>Hacia etapa</div>
                            <Sel
                              value={cond.toStageId || editRule.etapa_id || ""}
                              onChange={e => {
                                const newTo = e.target.value;
                                const next = [...editRule.config.condiciones];
                                next[i] = { ...next[i], toStageId: newTo };
                                setEditRule({
                                  ...editRule,
                                  etapa_id: newTo && newTo !== "*" ? newTo : editRule.etapa_id,
                                  config: { ...editRule.config, condiciones: next }
                                });
                              }}
                            >
                              {etapas.map(et => <option key={et.id} value={et.id}>{et.nombre}</option>)}
                            </Sel>
                          </div>
                        </div>
                      ) : isStageField ? (
                        <Sel
                          value={cond.val || etapas[0]?.id || ""}
                          onChange={e => {
                            const next = [...editRule.config.condiciones];
                            next[i] = { ...next[i], val: e.target.value };
                            setEditRule({ ...editRule, config: { ...editRule.config, condiciones: next } });
                          }}
                        >
                          {etapas.map(et => <option key={et.id} value={et.id}>{et.nombre}</option>)}
                        </Sel>
                      ) : (
                        cond.op !== "set" && cond.op !== "not_set" ? (
                          pickedFieldMeta?.isCustom && pickedFieldMeta?.type === "lista" && pickedFieldMeta.options?.length > 0 ? (
                            <Sel
                              value={cond.val || ""}
                              onChange={e => {
                                const next = [...editRule.config.condiciones];
                                next[i] = { ...next[i], val: e.target.value };
                                setEditRule({ ...editRule, config: { ...editRule.config, condiciones: next } });
                              }}
                            >
                              <option value="">— Seleccionar valor —</option>
                              {pickedFieldMeta.options.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                            </Sel>
                          ) : pickedFieldMeta?.isCustom && pickedFieldMeta?.type === "si_no" ? (
                            <Sel
                              value={cond.val || ""}
                              onChange={e => {
                                const next = [...editRule.config.condiciones];
                                next[i] = { ...next[i], val: e.target.value };
                                setEditRule({ ...editRule, config: { ...editRule.config, condiciones: next } });
                              }}
                            >
                              <option value="">— Seleccionar —</option>
                              <option value="Sí">Sí</option>
                              <option value="No">No</option>
                            </Sel>
                          ) : (
                            <Inp
                              value={cond.val}
                              onChange={e => {
                                const next = [...editRule.config.condiciones];
                                next[i] = { ...next[i], val: e.target.value };
                                setEditRule({ ...editRule, config: { ...editRule.config, condiciones: next } });
                              }}
                              placeholder="Valor esperado..."
                            />
                          )
                        ) : (
                          <div style={{ fontSize: 11, color: T.whiteDim, padding: "4px 2px" }}>
                            {cond.op === "set"
                              ? "Se ejecutará en cuanto este campo tenga un valor completado."
                              : "Se ejecutará solo mientras este campo permanezca vacío."}
                          </div>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "calc(100vh - 96px)", background: T.bg1, borderRadius: 8, overflow: "hidden", border: `1px solid ${T.border}`, position: "relative" }}>

      {/* HEADER CORPORATIVO */}
      <div style={{ background: T.bg1, padding: "0 20px", borderBottom: `1px solid ${T.border}`, flexShrink: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: 58 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 32, height: 32, borderRadius: 6, background: T.teal, display: "flex", alignItems: "center", justifyContent: "center", color: T.btnText }}>
              <Ico k="zap" size={16} />
            </div>
            <div>
              <div style={{ fontSize: 15, fontWeight: 700, color: T.white, letterSpacing: "-0.01em" }}>Automatizaciones y Disparadores</div>
              <div style={{ fontSize: 11.5, color: T.whiteDim }}>Pipeline activo: <strong style={{ color: T.white }}>{pipeline?.nombre || "Sin pipeline"}</strong></div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {testMode && (
              <span style={{ fontSize: 11, fontWeight: 600, color: T.amber, background: T.bg0, border: `1px solid ${T.amber}`, borderRadius: 5, padding: "3px 8px" }}>
                Modo Prueba activo
              </span>
            )}
            <Btn variant={testMode ? "secundario" : "primario"} size="sm" style={{ height: 30, fontSize: 11.5 }} onClick={toggleTestMode}>
              {testMode ? "Desactivar Modo Prueba" : "Modo Prueba"}
            </Btn>
          </div>
        </div>

        {/* TABS SOBRIOS */}
        <div style={{ display: "flex", gap: 24 }}>
          {[
            { id: "reglas", label: "Reglas por Etapa" },
            { id: "variables", label: "Variables" },
            { id: "logs", label: `Historial (${logs.length})` }
          ].map(m => {
            const act = tab === m.id;
            return (
              <div key={m.id} onClick={() => setTab(m.id)} style={{ padding: "10px 0", fontSize: 12.5, fontWeight: act ? 600 : 500, color: act ? T.white : T.whiteDim, borderBottom: `2px solid ${act ? T.teal : "transparent"}`, cursor: "pointer" }}>
                {m.label}
              </div>
            );
          })}
        </div>
      </div>

      {/* TAB: REGLAS POR ETAPA */}
      {tab === "reglas" && (
        <>
          <div style={{ padding: "12px 20px", display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: `1px solid ${T.border}`, background: T.bg0, flexShrink: 0 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <Btn variant="primario" size="sm" style={{ height: 34, fontSize: 12 }} onClick={() => { setAddStageId(etapas[0]?.id); setShowAdd(true); }}>
                <Ico k="plus" size={12} /> Crear Regla
              </Btn>
              <Btn variant="secundario" size="sm" style={{ height: 34, fontSize: 12 }} onClick={() => setShowRecipes(true)}>
                <Ico k="zap" size={12} /> Recetas Listas
              </Btn>
              <div style={{ width: 200 }}>
                <Sel value={pipeline?.id || ""} onChange={e => setPipelineId(e.target.value)}>
                  {(db.pipelines || []).map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                </Sel>
              </div>
              <div style={{ position: "relative" }}>
                <Ico k="search" size={13} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: T.whiteDim }} />
                <Inp placeholder="Buscar regla..." value={q} onChange={e => setQ(e.target.value)} style={{ paddingLeft: 30, width: 220, height: 34, fontSize: 12.5 }} />
              </div>
            </div>
            <div style={{ fontSize: 11.5, color: T.whiteDim, fontWeight: 500 }}>
              {wfs.filter(w => w.pipeline_id === (pipeline?.id || pipelineId)).length} reglas configuradas
            </div>
          </div>

          <div style={{ flex: 1, overflowX: "auto", overflowY: "hidden", display: "flex", padding: "16px 20px", background: T.bg0 }}>
            <div style={{ display: "flex", gap: 12, height: "100%" }}>
              {[...(reglasGlobalesPipeline.length > 0 ? [{ id: "*", nombre: "Cualquier etapa", color: "#111111" }] : []), ...etapas].map((et) => {
                const colRules = (et.id === "*" ? reglasGlobalesPipeline : reglasPorEtapa(et.id)).filter(r => !q.trim() || r.nombre?.toLowerCase().includes(q.toLowerCase()));
                const dotColor = (et.color && et.color !== "#ffffff" && et.color !== "#fff") ? et.color : "#71717A";
                return (
                  <div key={et.id} style={{ width: 264, minWidth: 264, display: "flex", flexDirection: "column", background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, overflow: "hidden", height: "100%" }}>
                    <div style={{ background: T.bg1, padding: "11px 14px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexShrink: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                        <span style={{ width: 7, height: 7, borderRadius: "50%", background: dotColor, flexShrink: 0 }} />
                        <span style={{ fontSize: 11.5, fontWeight: 700, color: T.white, textTransform: "uppercase", letterSpacing: ".04em", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {et.nombre}
                        </span>
                      </div>
                      <span style={{ fontSize: 10.5, fontWeight: 600, color: T.whiteDim, background: T.bg2, border: `1px solid ${T.border}`, borderRadius: 4, padding: "1px 6px", fontVariantNumeric: "tabular-nums" }}>
                        {colRules.length}
                      </span>
                    </div>

                    <div style={{ padding: "8px 10px", borderBottom: `1px solid ${T.border}`, background: T.bg0, flexShrink: 0 }}>
                      <button
                        onClick={() => { setAddStageId(et.id); setShowAdd(true); }}
                        style={{ width: "100%", height: 30, border: `1px dashed ${T.borderHi}`, borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", gap: 5, color: T.whiteDim, fontSize: 11.5, fontWeight: 600, cursor: "pointer", background: T.bg1 }}
                        onMouseEnter={e => { e.currentTarget.style.borderColor = T.teal; e.currentTarget.style.color = T.white; }}
                        onMouseLeave={e => { e.currentTarget.style.borderColor = T.borderHi; e.currentTarget.style.color = T.whiteDim; }}
                      >
                        <Ico k="plus" size={12} /> Agregar regla
                      </button>
                    </div>

                    <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, padding: 10, background: T.bg0 }}>
                      {colRules.length === 0 ? (
                        <div style={{ textAlign: "center", padding: "24px 10px", color: T.whiteFade, fontSize: 11.5 }}>
                          Sin reglas en esta etapa
                        </div>
                      ) : colRules.map(r => {
                        const def = ALL_RULES.find(dr => dr.id === r.tipo) || ALL_RULES[0];
                        const isAct = r.activo !== false;
                        return (
                          <div key={r.id} style={{ background: T.bg1, border: `1px solid ${T.border}`, padding: "11px 12px", borderRadius: 6, opacity: isAct ? 1 : 0.55 }}
                            onMouseEnter={e => { e.currentTarget.style.borderColor = T.teal; }}
                            onMouseLeave={e => { e.currentTarget.style.borderColor = T.border; }}
                          >
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 6, marginBottom: 4 }}>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 2 }}>
                                  <span style={{ width: 6, height: 6, borderRadius: "50%", background: isAct ? "#10B981" : T.whiteFade }} />
                                  <span style={{ fontSize: 9.5, color: T.whiteDim, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".05em" }}>
                                    {isAct ? "Activa" : "Pausada"}
                                  </span>
                                </div>
                                <div style={{ fontSize: 12.5, fontWeight: 600, color: T.white, lineHeight: 1.35 }}>{r.nombre}</div>
                              </div>
                              <button onClick={() => handleToggleActivo(r)} title={isAct ? "Pausar" : "Activar"} style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 4, color: T.whiteDim, fontSize: 10, padding: "2px 6px", cursor: "pointer" }}>
                                {isAct ? "Pausar" : "Activar"}
                              </button>
                            </div>
                            <div style={{ fontSize: 11.5, color: T.whiteDim, lineHeight: 1.4 }}>{r.config?.sub || def.sub}</div>
                            {(() => {
                              const conds = r.config?.condiciones || [];
                              const tc = conds.find(c => c.fieldId === "cambio_etapa");
                              const cfCond = conds.find(c => customDealFields.some(cf => cf.id === c.fieldId));
                              const badges = [];
                              if (r.config?.disparador === "inactividad") {
                                badges.push(
                                  <div key="inact" style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "2px 7px", borderRadius: 4, background: T.amberS, border: `1px solid ${T.amber}`, fontSize: 10.5, fontWeight: 700, color: T.amber }}>
                                    <Ico k="clock" size={10} />
                                    <span>Inactivo {r.config.inactividad_valor || 48} {r.config.inactividad_unidad || "horas"}</span>
                                  </div>
                                );
                              }
                              if (r.tipo === "schedule_followup") {
                                badges.push(
                                  <div key="delay" style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "2px 7px", borderRadius: 4, background: T.bg0, border: `1px solid ${T.borderHi}`, fontSize: 10.5, fontWeight: 600, color: T.white }}>
                                    <Ico k="clock" size={10} />
                                    <span>En {r.config?.delay_valor || 48} {r.config?.delay_unidad || "horas"}</span>
                                  </div>
                                );
                              }
                              if (tc) {
                                const fromNom = tc.fromStageId && tc.fromStageId !== "*"
                                  ? (etapas.find(x => x.id === tc.fromStageId)?.nombre || "Origen")
                                  : "Cualquier etapa";
                                const toNom = etapas.find(x => x.id === (tc.toStageId || r.etapa_id))?.nombre || et.nombre;
                                badges.push(
                                  <div key="tr" style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "2px 7px", borderRadius: 4, background: T.bg0, border: `1px solid ${T.border}`, fontSize: 10.5, fontWeight: 600, color: T.white }}>
                                    <span>{fromNom}</span>
                                    <span style={{ color: T.whiteDim }}>→</span>
                                    <span>{toNom}</span>
                                  </div>
                                );
                              }
                              if (cfCond) {
                                const cfObj = customDealFields.find(cf => cf.id === cfCond.fieldId);
                                const opTxt = cfCond.op === "set" ? "lleno" : cfCond.op === "not_set" ? "vacío" : `${cfCond.op} ${cfCond.val || ""}`;
                                badges.push(
                                  <div key="cf" style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "2px 7px", borderRadius: 4, background: T.teal, color: T.btnText, fontSize: 10.5, fontWeight: 600 }}>
                                    <Ico k="check" size={10} />
                                    <span>Si "{cfObj?.nombre || cfCond.label}" {opTxt}</span>
                                  </div>
                                );
                              }
                              if (badges.length === 0) return null;
                              return <div style={{ marginTop: 7, display: "flex", flexWrap: "wrap", gap: 5 }}>{badges}</div>;
                            })()}
                            <div style={{ marginTop: 10, display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 8, borderTop: `1px solid ${T.border}`, gap: 6 }}>
                              <div style={{ display: "flex", gap: 10 }}>
                                <button onClick={() => setEditRule(r)} style={{ background: "none", border: "none", color: T.white, fontSize: 11, fontWeight: 600, cursor: "pointer", padding: 0 }}>Configurar</button>
                                <button onClick={() => handleProbarRegla(r)} disabled={testingId === r.id} style={{ background: "none", border: "none", color: T.whiteDim, fontSize: 11, fontWeight: 600, cursor: "pointer", padding: 0 }}>
                                  {testingId === r.id ? "Probando..." : "Probar"}
                                </button>
                              </div>
                              <button onClick={() => handleEliminar(r.id)} style={{ background: "none", border: "none", color: T.red, fontSize: 11, fontWeight: 600, cursor: "pointer", padding: 0 }}>Eliminar</button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* TAB: VARIABLES DISPONIBLES */}
      {tab === "variables" && (
        <div style={{ flex: 1, padding: 20, overflowY: "auto", background: T.bg0 }}>
          <EncabezadoSeccion title="Variables Disponibles" sub="Usa estas llaves dentro de tus mensajes de WhatsApp, emails, tareas o notas; se reemplazan automáticamente con los datos reales del lead." />
          <div style={{ background: T.bg1, borderRadius: 8, border: `1px solid ${T.border}`, overflow: "hidden" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead style={{ background: T.bg2, borderBottom: `1px solid ${T.border}` }}>
                <tr>
                  <th style={{ padding: "10px 14px", textAlign: "left", fontSize: 11, color: T.whiteDim, textTransform: "uppercase" }}>Variable</th>
                  <th style={{ padding: "10px 14px", textAlign: "left", fontSize: 11, color: T.whiteDim, textTransform: "uppercase" }}>Descripción</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ["{nombre}", "Nombre del contacto vinculado al deal"],
                  ["{titulo}", "Título de la oportunidad / deal"],
                  ["{valor}", "Monto económico proyectado del deal"],
                  ["{email}", "Correo electrónico del contacto"],
                  ["{telefono}", "Teléfono del contacto"],
                  ["{empresa}", "Empresa asociada al deal o contacto"],
                  ["{responsable}", "Nombre del asesor responsable asignado"],
                  ["{link_agenda}", "Enlace público de tu Agenda de Citas Online (#/agendar/...)"],
                  ["{link_portal}", "Enlace público del Portal del Cliente (#/portal/...)"],
                  ["{link_propuesta}", "Enlace de la última propuesta/cotización vinculada al lead"]
                ].map(([v, d]) => (
                  <tr key={v} style={{ borderBottom: `1px solid ${T.border}` }}>
                    <td style={{ padding: "10px 14px", fontSize: 12.5, fontWeight: 600, color: T.white, fontFamily: "monospace" }}>{v}</td>
                    <td style={{ padding: "10px 14px", fontSize: 12.5, color: T.whiteDim }}>{d}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: HISTORIAL REAL DE EJECUCIONES */}
      {tab === "logs" && (
        <div style={{ flex: 1, padding: 20, overflowY: "auto", background: T.bg0 }}>
          <EncabezadoSeccion
            title="Historial de Ejecuciones"
            sub="Registro real de cada automatización disparada o probada."
            actions={logs.length > 0 && <Btn variant="secundario" size="sm" onClick={clearAutomationLogs}>Limpiar historial</Btn>}
          />
          {logs.length === 0 ? (
            <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, padding: 36, textAlign: "center", color: T.whiteDim, fontSize: 12.5 }}>
              Aún no se ha ejecutado ninguna automatización. Crea una regla y pulsa <strong>Probar</strong> o mueve un lead en el Pipeline.
            </div>
          ) : (
            <div style={{ background: T.bg1, borderRadius: 8, border: `1px solid ${T.border}`, overflow: "hidden" }}>
              {logs.map((l, i) => (
                <div key={l.id || i} style={{ padding: "11px 16px", borderBottom: i < logs.length - 1 ? `1px solid ${T.border}` : "none", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                  <div style={{ display: "flex", gap: 10, alignItems: "center", minWidth: 0 }}>
                    <span style={{ width: 7, height: 7, borderRadius: "50%", background: !l.ok ? T.red : l.test_mode ? T.amber : "#10B981", flexShrink: 0 }} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 600, color: T.white }}>
                        {l.rule_nombre} <span style={{ color: T.whiteDim, fontWeight: 400 }}>· {l.deal_titulo}</span>
                      </div>
                      <div style={{ fontSize: 11.5, color: T.whiteDim }}>{l.detalle}</div>
                    </div>
                  </div>
                  <div style={{ textAlign: "right", flexShrink: 0 }}>
                    <div style={{ fontSize: 11, fontWeight: 600, color: !l.ok ? T.red : l.test_mode ? T.amber : "#10B981" }}>
                      {!l.ok ? "Error" : l.test_mode ? "Simulado" : l.skipped ? "Omitida" : "Ejecutada"}
                    </div>
                    <div style={{ fontSize: 10.5, color: T.whiteFade, fontVariantNumeric: "tabular-nums" }}>
                      {new Date(l.fecha).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* CATÁLOGO DE REGLAS FUNCIONALES */}
      <Modal open={showAdd} onClose={() => setShowAdd(false)} title="Agregar Automatización" width={760}>
        <div className="crm-split-mobile" style={{ display: "flex", height: 420, margin: "-16px -20px" }}>
          <div className="crm-split-mobile-side" style={{ width: 220, background: T.bg0, borderRight: `1px solid ${T.border}`, padding: "12px 0", overflowY: "auto", flexShrink: 0 }}>
            <div style={{ padding: "0 12px 12px" }}>
              <Inp value={q} onChange={e => setQ(e.target.value)} placeholder="Filtrar acción..." />
            </div>
            {CATEGORIES.map(c => {
              const act = catSel === c.id;
              return (
                <div key={c.id} onClick={() => setCatSel(c.id)} style={{ padding: "9px 14px", display: "flex", alignItems: "center", gap: 10, cursor: "pointer", background: act ? T.bg1 : "transparent", color: act ? T.white : T.whiteDim, borderLeft: `2.5px solid ${act ? T.teal : "transparent"}`, fontWeight: act ? 600 : 500, fontSize: 12.5 }}>
                  <Ico k={c.icon} size={13} style={{ color: act ? T.white : T.whiteFade, flexShrink: 0 }} />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.label}</span>
                </div>
              );
            })}
          </div>
          <div style={{ flex: 1, padding: "14px 16px", overflowY: "auto", background: T.bg1 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {ALL_RULES.filter(r => (q ? (r.label.toLowerCase().includes(q.toLowerCase()) || r.sub.toLowerCase().includes(q.toLowerCase())) : r.cat === catSel)).map(r => (
                <div key={r.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "11px 14px", border: `1px solid ${T.border}`, borderRadius: 6, background: T.bg0 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: T.white, marginBottom: 2 }}>{r.label}</div>
                    <div style={{ fontSize: 11.5, color: T.whiteDim }}>{r.sub}</div>
                  </div>
                  <Btn variant="primario" size="sm" onClick={() => handleAgregarRegla(r.id)} style={{ height: 28, fontSize: 11.5, flexShrink: 0 }}>Agregar</Btn>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Modal>

      {/* MODAL DE RECETAS LISTAS EN 1 CLIC */}
      <Modal open={showRecipes} onClose={() => setShowRecipes(false)} title="Recetas Listas de Automatización (1 clic)" width={680}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ fontSize: 12.5, color: T.whiteDim }}>
            Activa flujos profesionales preconfigurados para el pipeline <strong style={{ color: T.white }}>{pipeline?.nombre || "actual"}</strong>. Luego podrás editar textos, tiempos o condiciones cuando quieras.
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 10, maxHeight: 440, overflowY: "auto", paddingRight: 4 }}>
            {RECIPES.map(rec => (
              <div key={rec.id} style={{ padding: 14, borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white, lineHeight: 1.3 }}>{rec.title}</div>
                  <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 99, background: T.bg2, border: `1px solid ${T.borderHi}`, color: T.whiteOff, whiteSpace: "nowrap" }}>
                    {rec.badge}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: T.whiteDim, lineHeight: 1.45, flex: 1 }}>{rec.desc}</div>
                <div style={{ paddingTop: 4 }}>
                  <Btn size="sm" full onClick={() => handleActivarReceta(rec)}>
                    <Ico k="zap" size={12} /> Activar en 1 clic
                  </Btn>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
};

const formatUsd = (n) => {
  const v = Number(n) || 0;
  return `$${v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
};

export const AUDIT_TABLE_META = {
  deals: { label: "Deals / Pipeline", recoverable: true },
  contactos: { label: "Contactos", recoverable: true },
  empresas: { label: "Empresas", recoverable: true },
  tareas: { label: "Tareas", recoverable: true },
  actividades: { label: "Actividades", recoverable: true },
  productos: { label: "Catálogo & Precios", recoverable: true },
  cotizaciones: { label: "Cotizaciones", recoverable: true },
  planes_pago: { label: "Planes de Pago", recoverable: true },
  enlaces_cobro: { label: "Enlaces de Cobro", recoverable: true },
  cobros_recurrentes: { label: "Cobros Recurrentes", recoverable: true },
  client_portals: { label: "Portales de Clientes", recoverable: true },
  proyectos_entrega: { label: "Proyectos & Entregas", recoverable: true },
  ordenes_trabajo: { label: "Órdenes de Trabajo", recoverable: true },
  tarjetas_digitales: { label: "Tarjetas Digitales", recoverable: true },
  catalogos_publicos: { label: "Catálogos Públicos", recoverable: true },
  contratos_legales: { label: "Contratos & Firmas", recoverable: true },
  tickets_soporte: { label: "Tickets & Soporte", recoverable: true },
  activos_clientes: { label: "Activos & Renovaciones", recoverable: true },
  finanzas_gastos: { label: "Finanzas / Gastos", recoverable: true },
  caja_sesiones: { label: "Caja (Cierres)", recoverable: true },
  caja_movimientos: { label: "Caja (Movimientos)", recoverable: true },
  caja_gastos_fijos: { label: "Caja (Gastos Fijos)", recoverable: true },
  notas: { label: "Notas Internas", recoverable: true },
  booking_links: { label: "Agenda de Citas", recoverable: true },
  encuestas_nps: { label: "Encuestas & Reseñas", recoverable: true },
  scheduled_messages: { label: "Mensajes Programados", recoverable: true },
  automatizaciones: { label: "Automatizaciones", recoverable: true },
  formularios_publicos: { label: "Formularios", recoverable: true },
  landing_pages: { label: "Landing Pages", recoverable: true },
  usuariosApp: { label: "Equipo & Usuarios", recoverable: false },
  pipelines: { label: "Pipelines", recoverable: false },
  organizacion: { label: "Configuración Empresa", recoverable: false }
};

export const AUDIT_EXCLUDED_TABLES = new Set([
  "audit_logs",
  "papelera",
  "auditoria",
  "notificaciones",
  "team_chat_messages",
  "team_chat_rooms",
  "whatsapp_messages",
  "emails",
  "whatsapp_accounts",
  "email_accounts",
  "api_settings",
  "webhook_subscriptions",
  "wa_bot_config"
]);

const SKIP_DIFF_KEYS = new Set([
  "id", "org_id", "__org_id", "__type", "creado", "updated_at", "created_at",
  "firma_cliente_img", "firma_tecnico_img", "fotos", "comprobante_img",
  "datos_bancarios", "config", "contenido", "historial_pagos", "mensajes"
]);

const FIELD_LABELS = {
  titulo: "Título",
  nombre: "Nombre",
  name: "Nombre",
  valor: "Valor",
  monto: "Monto",
  monto_total: "Monto total",
  etapa_id: "Etapa",
  estado: "Estado",
  prioridad: "Prioridad",
  responsable: "Responsable",
  tecnico_nombre: "Técnico",
  cliente_nombre: "Cliente",
  cliente_telefono: "Teléfono",
  cliente_email: "Correo",
  cliente_cedula: "Cédula/RUC",
  telefono: "Teléfono",
  email: "Correo",
  concepto: "Concepto",
  fecha_vencimiento: "Vencimiento",
  fecha_programada: "Fecha programada",
  proximo_cobro: "Próximo cobro",
  role: "Rol",
  activo: "Activo",
  precio: "Precio",
  completada: "Completada",
  motivo_rechazo: "Motivo rechazo",
  whatsappAccess: "Acceso WhatsApp"
};

export function isAuditableTable(tabla) {
  return Boolean(tabla && !AUDIT_EXCLUDED_TABLES.has(tabla) && AUDIT_TABLE_META[tabla]);
}

export function isRecoverableTable(tabla) {
  return Boolean(tabla && AUDIT_TABLE_META[tabla]?.recoverable);
}

export function extractRecordSummary(tabla, rec) {
  if (!rec || typeof rec !== "object") return { titulo: "Registro", subtitulo: "" };
  const titulo = String(
    rec.titulo ||
    rec.asunto ||
    rec.nombre ||
    rec.name ||
    rec.concepto ||
    rec.proyecto_titulo ||
    rec.cliente_nombre ||
    rec.codigo ||
    rec.numero ||
    rec.id ||
    "Registro"
  ).trim().slice(0, 120);

  const parts = [];
  if (rec.codigo && !titulo.includes(rec.codigo)) parts.push(rec.codigo);
  if (rec.numero && !titulo.includes(rec.numero)) parts.push(rec.numero);
  if (rec.cliente_nombre && !titulo.includes(rec.cliente_nombre)) parts.push(rec.cliente_nombre);
  if (rec.empresa && typeof rec.empresa === "string" && !titulo.includes(rec.empresa)) parts.push(rec.empresa);
  const amt = rec.monto ?? rec.monto_total ?? rec.valor ?? rec.total ?? rec.precio;
  if (amt !== undefined && amt !== null && amt !== "" && !Number.isNaN(Number(amt)) && Number(amt) > 0) {
    parts.push(formatUsd(Number(amt)));
  }
  if (rec.estado && typeof rec.estado === "string") parts.push(rec.estado);
  return { titulo, subtitulo: parts.filter(Boolean).join(" · ").slice(0, 160) };
}

function formatScalarValue(key, val, dbSnapshot, rec) {
  if (val === null || val === undefined || val === "") return "—";
  if (typeof val === "boolean") return val ? "Sí" : "No";
  if (key === "etapa_id" && dbSnapshot?.pipelines) {
    const pl = (dbSnapshot.pipelines || []).find(p => p.id === rec?.pipeline_id);
    const st = pl?.etapas?.find(e => e.id === val);
    if (st?.nombre) return st.nombre;
    for (const p of dbSnapshot.pipelines || []) {
      const found = (p.etapas || []).find(e => e.id === val);
      if (found?.nombre) return found.nombre;
    }
  }
  if (["valor", "monto", "monto_total", "precio", "total"].includes(key) && !Number.isNaN(Number(val))) {
    return formatUsd(Number(val));
  }
  const s = String(val).trim();
  return s.length > 80 ? s.slice(0, 80) + "…" : s;
}

export function computeAuditDiff(tabla, prevRec, nextRec, dbSnapshot) {
  if (!prevRec) {
    return { accion: "crear", detalles: [] };
  }
  const detalles = [];
  const keys = new Set([...Object.keys(prevRec || {}), ...Object.keys(nextRec || {})]);
  for (const k of keys) {
    if (SKIP_DIFF_KEYS.has(k) || k.startsWith("__")) continue;
    const oldV = prevRec[k];
    const newV = nextRec[k];
    if (typeof oldV === "object" && oldV !== null) continue;
    if (typeof newV === "object" && newV !== null) continue;
    const sOld = oldV === undefined || oldV === null ? "" : String(oldV);
    const sNew = newV === undefined || newV === null ? "" : String(newV);
    if (sOld === sNew) continue;
    if (sNew.startsWith("data:image/") || sOld.startsWith("data:image/")) continue;
    detalles.push({
      campo: FIELD_LABELS[k] || k,
      antes: formatScalarValue(k, oldV, dbSnapshot, prevRec),
      despues: formatScalarValue(k, newV, dbSnapshot, nextRec)
    });
    if (detalles.length >= 10) break;
  }

  let accion = "editar";
  if (tabla === "enlaces_cobro" && prevRec.estado !== "aprobado" && nextRec.estado === "aprobado") {
    accion = "aprobar_pago";
  } else if (tabla === "enlaces_cobro" && prevRec.estado !== "rechazado" && nextRec.estado === "rechazado") {
    accion = "rechazar_pago";
  } else if (tabla === "deals" && prevRec.etapa_id && nextRec.etapa_id && prevRec.etapa_id !== nextRec.etapa_id) {
    accion = "mover_etapa";
  } else if (tabla === "ordenes_trabajo" && prevRec.estado !== "completada" && nextRec.estado === "completada") {
    accion = "completar_ot";
  } else if (tabla === "planes_pago" && Array.isArray(prevRec.cuotas) && Array.isArray(nextRec.cuotas)) {
    const prevPaid = prevRec.cuotas.filter(c => c.estado === "pagada").length;
    const nextPaid = nextRec.cuotas.filter(c => c.estado === "pagada").length;
    if (nextPaid > prevPaid) {
      accion = "aprobar_pago";
      detalles.push({ campo: "Cuotas pagadas", antes: String(prevPaid), despues: String(nextPaid) });
    }
  } else if (tabla === "proyectos_entrega" && Array.isArray(prevRec.tareas) && Array.isArray(nextRec.tareas)) {
    const prevDone = prevRec.tareas.filter(t => t.completada).length;
    const nextDone = nextRec.tareas.filter(t => t.completada).length;
    if (nextDone !== prevDone) {
      detalles.push({ campo: "Entregables completados", antes: String(prevDone), despues: String(nextDone) });
    }
  }

  return { accion, detalles };
}

export function getDailyAuditBucketId(orgId, userId, nowDate = new Date()) {
  const orgShort = String(orgId || "default").replace(/[^a-zA-Z0-9]/g, "").slice(0, 10) || "default";
  const usrShort = String(userId || "anon").replace(/[^a-zA-Z0-9]/g, "").slice(0, 10) || "anon";
  const ymd = nowDate.toISOString().slice(0, 10);
  return `ab_${orgShort}_${usrShort}_${ymd}`;
}

export function buildUpdatedAuditBucket({ existingBucket, orgId, usuario, entry }) {
  const now = new Date();
  const ymd = now.toISOString().slice(0, 10);
  const bucketId = existingBucket?.id || getDailyAuditBucketId(orgId, usuario?.id, now);
  const prevEntries = Array.isArray(existingBucket?.entries) ? existingBucket.entries : [];
  const nextEntries = [entry, ...prevEntries.filter(e => e && e.id !== entry.id)].slice(0, 180);
  return {
    id: bucketId,
    org_id: orgId,
    date: existingBucket?.date || ymd,
    user_id: String(usuario?.id || ""),
    user_name: usuario?.name || usuario?.email || "Usuario",
    entries: nextEntries,
    creado: existingBucket?.creado || now.toISOString(),
    ultima_actividad: now.toISOString()
  };
}

export function buildTrashRecord({ tabla, existingRec, orgId, usuario }) {
  const now = new Date();
  const exp = new Date(now.getTime() + 30 * 86400000);
  const { titulo, subtitulo } = extractRecordSummary(tabla, existingRec);
  const cleanId = `tr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  return {
    id: cleanId,
    org_id: orgId,
    tabla,
    tabla_label: AUDIT_TABLE_META[tabla]?.label || tabla,
    registro_id: String(existingRec.id),
    titulo,
    subtitulo,
    datos: existingRec,
    eliminado_por_id: String(usuario?.id || ""),
    eliminado_por_nombre: usuario?.name || usuario?.email || "Usuario",
    eliminado_por_rol: usuario?.role || "ventas",
    eliminado_en: now.toISOString(),
    expira_en: exp.toISOString(),
    creado: now.toISOString()
  };
}

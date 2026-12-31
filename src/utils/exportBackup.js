import * as XLSX from "xlsx";

const formatDateShort = (val) => {
  if (!val) return "";
  const s = String(val);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toISOString().slice(0, 10);
};

const inDateRange = (rawDate, desde, hasta) => {
  if (!desde && !hasta) return true;
  const d = formatDateShort(rawDate);
  if (!d) return true;
  if (desde && d < desde) return false;
  if (hasta && d > hasta) return false;
  return true;
};

const autoSizeColumns = (rows) => {
  if (!rows || rows.length === 0) return [];
  const keys = Object.keys(rows[0]);
  return keys.map(k => {
    let maxLen = k.length + 2;
    for (const r of rows.slice(0, 200)) {
      const len = String(r[k] ?? "").length;
      if (len > maxLen) maxLen = len;
    }
    return { wch: Math.min(48, Math.max(12, maxLen + 2)) };
  });
};

const addStyledSheet = (wb, name, rows) => {
  const safeName = String(name || "Datos").replace(/[\\/?*[\]:]/g, "").slice(0, 31) || "Datos";
  const safeRows = rows.length > 0 ? rows : [{ Estado: "Sin registros en el rango seleccionado" }];
  const ws = XLSX.utils.json_to_sheet(safeRows);
  ws["!cols"] = autoSizeColumns(safeRows);
  XLSX.utils.book_append_sheet(wb, ws, safeName);
};

export function buildExportDatasets(db, { desde = "", hasta = "" } = {}) {
  const stageMap = new Map();
  const pipeMap = new Map();
  (db.pipelines || []).forEach(pl => {
    pipeMap.set(pl.id, pl.nombre || "");
    (pl.etapas || []).forEach(et => stageMap.set(et.id, et.nombre || ""));
  });
  const contactMap = new Map((db.contactos || []).map(c => [c.id, c]));

  const contactos = (db.contactos || [])
    .filter(c => inDateRange(c.creado, desde, hasta))
    .map(c => ({
      Nombre: c.nombre || "",
      "Cédula / RUC": c.cedula || c.ruc || c.custom_fields?.cedula || "",
      Teléfono: c.telefono || "",
      Correo: c.email || "",
      Empresa: c.empresa || "",
      Cargo: c.cargo || "",
      Estado: c.estado || "",
      Fuente: c.fuente || "",
      "Fecha Creación": formatDateShort(c.creado)
    }));

  const deals = (db.deals || [])
    .filter(d => inDateRange(d.creado || d.fechaCierre, desde, hasta))
    .map(d => {
      const ct = contactMap.get(d.contacto_id);
      return {
        Título: d.titulo || "",
        Cliente: ct?.nombre || d.contacto_nombre || "",
        Teléfono: ct?.telefono || "",
        Pipeline: pipeMap.get(d.pipeline_id) || "",
        Etapa: stageMap.get(d.etapa_id) || "",
        "Valor (USD)": Number(d.valor) || 0,
        Responsable: d.responsable || "",
        "Fecha Cierre": formatDateShort(d.fechaCierre),
        "Fecha Creación": formatDateShort(d.creado)
      };
    });

  const enlacesCobro = (db.enlaces_cobro || [])
    .filter(p => inDateRange(p.fecha_vencimiento || p.creado, desde, hasta))
    .map(p => ({
      Cliente: p.cliente_nombre || "",
      "Cédula / RUC": p.cliente_cedula || "",
      Teléfono: p.cliente_telefono || "",
      Concepto: p.concepto || "",
      "Monto (USD)": Number(p.monto) || 0,
      Estado: p.estado || "pendiente",
      Vencimiento: formatDateShort(p.fecha_vencimiento),
      "Fecha Aprobación": formatDateShort(p.fecha_aprobacion),
      "Referencia Bancaria": p.comprobante_referencia || "",
      "Aprobado Por": p.aprobado_por || ""
    }));

  const cuotasPlanes = [];
  (db.planes_pago || []).forEach(pl => {
    (pl.cuotas || []).forEach((c, idx) => {
      if (!inDateRange(c.fecha_vencimiento || pl.creado, desde, hasta)) return;
      cuotasPlanes.push({
        Cliente: pl.cliente_nombre || "",
        Teléfono: pl.cliente_telefono || "",
        "Plan / Proyecto": pl.concepto || "",
        "N° Cuota": idx + 1,
        Descripción: c.descripcion || "",
        "Monto (USD)": Number(c.monto) || 0,
        Estado: c.estado || "pendiente",
        Vencimiento: formatDateShort(c.fecha_vencimiento),
        "Fecha Pago": formatDateShort(c.fecha_pago)
      });
    });
  });

  const ordenesTrabajo = (db.ordenes_trabajo || [])
    .filter(ot => inDateRange(ot.fecha_programada || ot.creado, desde, hasta))
    .map(ot => ({
      Código: ot.codigo || "",
      Servicio: ot.titulo || "",
      Tipo: ot.tipo || "",
      Cliente: ot.cliente_nombre || "",
      "Cédula / RUC": ot.cliente_cedula || "",
      Dirección: ot.direccion || "",
      Técnico: ot.tecnico_nombre || "",
      Estado: ot.estado || "",
      "Fecha Programada": formatDateShort(ot.fecha_programada),
      "Duración (min)": ot.duracion_minutos || 0,
      "Firmado Por": ot.firma_cliente_nombre || "",
      "Equipos Instalados": Array.isArray(ot.equipos) ? ot.equipos.length : 0
    }));

  const proyectos = (db.proyectos_entrega || [])
    .filter(pr => inDateRange(pr.creado || pr.fecha_entrega, desde, hasta))
    .map(pr => {
      const totalT = (pr.tareas || []).length;
      const doneT = (pr.tareas || []).filter(t => t.completada).length;
      return {
        Proyecto: pr.titulo || "",
        Cliente: pr.cliente_nombre || "",
        Responsable: pr.responsable || "",
        Estado: pr.estado || "",
        "Avance (%)": totalT > 0 ? Math.round((doneT / totalT) * 100) : 0,
        "Fecha Entrega Est.": formatDateShort(pr.fecha_entrega),
        "Fecha Creación": formatDateShort(pr.creado)
      };
    });

  const finanzas = (db.finanzas_gastos || [])
    .filter(g => inDateRange(g.fecha || g.creado, desde, hasta))
    .map(g => ({
      Fecha: formatDateShort(g.fecha || g.creado),
      Concepto: g.concepto || g.descripcion || "",
      Categoría: g.categoria || "",
      Tipo: g.tipo || "gasto",
      "Monto (USD)": Number(g.monto) || 0,
      "Registrado Por": g.creado_por || g.responsable || ""
    }));

  const tickets = (db.tickets_soporte || [])
    .filter(t => inDateRange(t.creado, desde, hasta))
    .map(t => ({
      Número: t.numero || "",
      Asunto: t.asunto || "",
      Cliente: t.cliente_nombre || "",
      Prioridad: t.prioridad || "",
      Estado: t.estado || "",
      Responsable: t.asignado_a || "",
      "Fecha Creación": formatDateShort(t.creado)
    }));

  const activos = (db.activos_clientes || [])
    .filter(a => inDateRange(a.fecha_vencimiento || a.creado, desde, hasta))
    .map(a => ({
      Activo: a.nombre || "",
      Tipo: a.tipo || "",
      Cliente: a.cliente_nombre || "",
      Proveedor: a.proveedor || "",
      "Costo Anual (USD)": Number(a.costo_renovacion) || 0,
      "Precio Cliente (USD)": Number(a.precio_cliente) || 0,
      Vencimiento: formatDateShort(a.fecha_vencimiento),
      Estado: a.estado || ""
    }));

  return {
    contactos,
    deals,
    enlacesCobro,
    cuotasPlanes,
    ordenesTrabajo,
    proyectos,
    finanzas,
    tickets,
    activos
  };
}

export function downloadExcelModule(db, moduleKey, { desde = "", hasta = "", orgName = "Ensing" } = {}) {
  const ds = buildExportDatasets(db, { desde, hasta });
  const wb = XLSX.utils.book_new();
  const stamp = new Date().toISOString().slice(0, 10);
  const safeOrg = String(orgName || "Ensing").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 24);

  const labelMap = {
    contactos: ["Contactos", ds.contactos],
    deals: ["Leads_Deals", ds.deals],
    enlacesCobro: ["Enlaces_Cobro", ds.enlacesCobro],
    cuotasPlanes: ["Planes_Cuotas", ds.cuotasPlanes],
    ordenesTrabajo: ["Ordenes_Trabajo", ds.ordenesTrabajo],
    proyectos: ["Proyectos", ds.proyectos],
    finanzas: ["Finanzas_Gastos", ds.finanzas],
    tickets: ["Tickets_Soporte", ds.tickets],
    activos: ["Activos_Renovaciones", ds.activos]
  };

  if (moduleKey === "todo") {
    Object.values(labelMap).forEach(([sheetName, rows]) => addStyledSheet(wb, sheetName, rows));
    XLSX.writeFile(wb, `${safeOrg}_Reporte_Completo_${stamp}.xlsx`);
    return Object.values(labelMap).reduce((s, [, r]) => s + r.length, 0);
  }

  const chosen = labelMap[moduleKey];
  if (!chosen) return 0;
  addStyledSheet(wb, chosen[0], chosen[1]);
  XLSX.writeFile(wb, `${safeOrg}_${chosen[0]}_${stamp}.xlsx`);
  return chosen[1].length;
}

export function downloadOrganizationBackupJson(db, orgName = "Ensing") {
  const BACKUP_TABLES = [
    "organizacion", "usuariosApp", "pipelines", "deals", "contactos", "empresas",
    "actividades", "tareas", "productos", "cotizaciones", "planes_pago",
    "enlaces_cobro", "cobros_recurrentes", "client_portals", "proyectos_entrega",
    "ordenes_trabajo", "contratos_legales", "tickets_soporte", "activos_clientes",
    "finanzas_gastos", "caja_sesiones", "caja_movimientos", "caja_gastos_fijos", "notas", "documentos", "booking_links", "encuestas_nps",
    "scheduled_messages", "automatizaciones", "formularios_publicos", "landing_pages",
    "whatsapp_plantillas", "plantillasEmail", "audit_logs", "papelera"
  ];

  const data = {};
  const conteos = {};
  let totalRegistros = 0;
  for (const t of BACKUP_TABLES) {
    const arr = Array.isArray(db?.[t]) ? db[t] : [];
    data[t] = arr;
    conteos[t] = arr.length;
    totalRegistros += arr.length;
  }

  const payload = {
    formato: "ensing_crm_backup_v1",
    generado_en: new Date().toISOString(),
    organizacion: orgName,
    org_id: db?.usuario?.org_id || null,
    generado_por: db?.usuario?.name || db?.usuario?.email || "Admin",
    total_registros: totalRegistros,
    conteos,
    data
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const stamp = new Date().toISOString().slice(0, 10);
  const safeOrg = String(orgName || "Ensing").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 24);
  a.href = url;
  a.download = `Respaldo_${safeOrg}_${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);

  try {
    localStorage.setItem("crm_last_backup_meta", JSON.stringify({
      fecha: payload.generado_en,
      total: totalRegistros,
      usuario: payload.generado_por
    }));
  } catch (_) {}

  return payload;
}

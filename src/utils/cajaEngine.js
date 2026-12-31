/**
 * Motor de Cuadre Automático de Caja + Integración Total con Portal & Cobros.
 * Consolida automáticamente (sin doble conteo y exacto al centavo):
 *  - Enlaces de Cobro aprobados, en revisión y pendientes (Portal & Cobros)
 *  - Planes de Pago / Abonos / Cuotas pagadas y pendientes (Portal & Cobros)
 *  - Cobros Recurrentes pagados y próximos (Portal & Cobros)
 *  - Facturas pagadas y pendientes (Facturación)
 *  - Gastos de Finanzas y Comisiones pagadas (Finanzas)
 *  - Movimientos manuales de Caja (ingresos, egresos y depósitos de efectivo al banco)
 */

export const USD_DENOMINATIONS = [
  { key: "b100", label: "Billete $100", tipo: "billete", valor: 100 },
  { key: "b50", label: "Billete $50", tipo: "billete", valor: 50 },
  { key: "b20", label: "Billete $20", tipo: "billete", valor: 20 },
  { key: "b10", label: "Billete $10", tipo: "billete", valor: 10 },
  { key: "b5", label: "Billete $5", tipo: "billete", valor: 5 },
  { key: "b1", label: "Billete $1", tipo: "billete", valor: 1 },
  { key: "m1", label: "Moneda $1.00", tipo: "moneda", valor: 1 },
  { key: "m050", label: "Moneda $0.50", tipo: "moneda", valor: 0.5 },
  { key: "m025", label: "Moneda $0.25", tipo: "moneda", valor: 0.25 },
  { key: "m010", label: "Moneda $0.10", tipo: "moneda", valor: 0.1 },
  { key: "m005", label: "Moneda $0.05", tipo: "moneda", valor: 0.05 },
  { key: "m001", label: "Moneda $0.01", tipo: "moneda", valor: 0.01 }
];

export const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export function emptyDenominations() {
  const out = {};
  USD_DENOMINATIONS.forEach(d => { out[d.key] = 0; });
  return out;
}

export function sumDenominations(counts = {}) {
  let cents = 0;
  for (const d of USD_DENOMINATIONS) {
    const qty = Math.max(0, Math.floor(Number(counts?.[d.key]) || 0));
    cents += Math.round(d.valor * 100) * qty;
  }
  return round2(cents / 100);
}

export function normalizePaymentMethod(raw) {
  const s = String(raw || "").toLowerCase();
  if (/efect|cash|contado/.test(s)) return "efectivo";
  if (/tarj|card|cr[eé]d|d[eé]b|datafast|payphone|stripe|pos/.test(s)) return "tarjeta";
  if (/transf|dep[oó]s|banc|pichincha|guayaquil|pac[ií]fico|produbanco|ach/.test(s)) return "transferencia";
  if (/cheq|paypal|otro/.test(s)) return "otro";
  return "transferencia";
}

export const METHOD_META = {
  efectivo: { label: "Efectivo", short: "Efectivo" },
  transferencia: { label: "Banco / Transferencias", short: "Banco / Transf." },
  tarjeta: { label: "Tarjetas (POS)", short: "Tarjetas" },
  otro: { label: "Cheques / Otros", short: "Otros" }
};

export function toLocalYmd(dateLike) {
  if (!dateLike) return "";
  const s = String(dateLike).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getCuotaOrder(concepto, cuotaId = "") {
  const c = String(concepto || "");
  const mConcept = c.match(/cuota\s*#?\s*(\d+)/i);
  if (mConcept) return parseInt(mConcept[1], 10);
  const mId = String(cuotaId || "").match(/^q(\d+)_/i);
  if (mId) return parseInt(mId[1], 10);
  if (/anticipo/i.test(c)) return 1;
  if (/hito|avance/i.test(c)) return 2;
  if (/saldo|liquidaci[oó]n|final/i.test(c)) return 99;
  return 9999;
}

function inWindow(rawDate, { desdeYmd = "", hastaYmd = "", startIso = "", endIso = "" } = {}) {
  // Sin filtros de fecha (modo Todo / Acumulado): incluir 100% de registros
  if (!desdeYmd && !hastaYmd && !startIso && !endIso) return true;
  if (!rawDate) return false;
  const ymd = toLocalYmd(rawDate);
  if (!ymd) return false;

  if (startIso) {
    const startYmd = toLocalYmd(startIso);
    const endYmd = endIso ? toLocalYmd(endIso) : "9999-12-31";
    const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(String(rawDate).trim());
    if (isDateOnly) {
      return ymd >= startYmd && ymd <= endYmd;
    }
    const ts = new Date(rawDate).getTime();
    const sTs = new Date(startIso).getTime();
    const eTs = endIso ? new Date(endIso).getTime() : Number.MAX_SAFE_INTEGER;
    if (!Number.isNaN(ts) && !Number.isNaN(sTs)) {
      return ts >= sTs - 60000 && ts <= eTs + 60000;
    }
    return ymd >= startYmd && ymd <= endYmd;
  }

  if (desdeYmd && ymd < desdeYmd) return false;
  if (hastaYmd && ymd > hastaYmd) return false;
  return true;
}

/**
 * Construye el libro consolidado de caja (dinero efectivamente cobrado y egresado)
 * y el cuadre automático por método de pago.
 */
export function buildAutomaticCashReconciliation(db, options = {}) {
  const {
    desdeYmd = "",
    hastaYmd = "",
    startIso = "",
    endIso = "",
    sesionId = null,
    saldoInicialEfectivo = 0,
    saldoInicialBanco = 0
  } = options;

  const win = { desdeYmd, hastaYmd, startIso, endIso };
  const movimientos = [];
  const coveredPlanCuotas = new Set();
  const coveredRecurringKeys = new Set();

  // Mapa rápido de planes y cuotas para validar estado cruzado
  const planCuotaMap = new Map();
  (db?.planes_pago || []).forEach(plan => {
    if (!plan) return;
    (plan.cuotas || []).forEach(c => {
      if (c) planCuotaMap.set(`${plan.id}::${c.id}`, { plan, cuota: c });
    });
  });

  // 1. AUTOMÁTICO: Enlaces de Cobro aprobados (Portal & Cobros)
  (db?.enlaces_cobro || []).forEach(pl => {
    if (!pl) return;
    const linked = (pl.plan_pago_id && pl.cuota_id) ? planCuotaMap.get(`${pl.plan_pago_id}::${pl.cuota_id}`) : null;
    const isPaid = pl.estado === "aprobado" || linked?.cuota?.estado === "pagada";
    if (!isPaid) return;

    if (pl.plan_pago_id && pl.cuota_id) {
      coveredPlanCuotas.add(`${pl.plan_pago_id}::${pl.cuota_id}`);
    }
    const fecha = pl.fecha_aprobacion || linked?.cuota?.fecha_pago || pl.creado;
    if (pl.cobro_recurrente_id) {
      coveredRecurringKeys.add(`${pl.cobro_recurrente_id}::${toLocalYmd(fecha)}::${round2(pl.monto)}`);
    }
    if (!inWindow(fecha, win)) return;
    const monto = round2(pl.monto);
    if (monto <= 0) return;
    movimientos.push({
      id: `auto_plk_${pl.id}`,
      origen: pl.plan_pago_id ? "Cuota / Abono" : "Enlace de Cobro",
      automatico: true,
      tipo: "ingreso",
      metodo: normalizePaymentMethod(pl.metodo_pago || linked?.cuota?.metodo_pago || "transferencia"),
      concepto: pl.concepto || "Cobro aprobado",
      tercero: pl.cliente_nombre || "Cliente",
      referencia: pl.comprobante_referencia || linked?.cuota?.referencia || (pl.datos_bancarios?.banco ? pl.datos_bancarios.banco : ""),
      monto,
      fecha,
      usuario: pl.aprobado_por || linked?.cuota?.registrado_por || "Portal & Cobros"
    });
  });

  // 2. AUTOMÁTICO: Cuotas / Abonos de Planes de Pago marcados pagados sin enlace duplicado
  (db?.planes_pago || []).forEach(plan => {
    if (!plan) return;
    (plan.cuotas || []).forEach(c => {
      if (!c || c.estado !== "pagada") return;
      if (coveredPlanCuotas.has(`${plan.id}::${c.id}`)) return;
      const fecha = c.fecha_pago || plan.creado;
      if (!inWindow(fecha, win)) return;
      const monto = round2(c.monto);
      if (monto <= 0) return;
      movimientos.push({
        id: `auto_cuota_${plan.id}_${c.id}`,
        origen: "Plan de Pagos",
        automatico: true,
        tipo: "ingreso",
        metodo: normalizePaymentMethod(c.metodo_pago || "transferencia"),
        concepto: `${plan.concepto || "Plan"} — ${c.descripcion || "Cuota"}`,
        tercero: plan.cliente_nombre || "Cliente",
        referencia: c.referencia || "",
        monto,
        fecha,
        usuario: c.registrado_por || "Portal & Cobros"
      });
    });
  });

  // 3. AUTOMÁTICO: Cobros Recurrentes pagados (deduplicados contra enlaces de cobro)
  (db?.cobros_recurrentes || []).forEach(cb => {
    if (!cb || !Array.isArray(cb.historial_pagos)) return;
    cb.historial_pagos.forEach((hp, idx) => {
      if (!hp) return;
      const fecha = hp.fecha || cb.ultimo_pago;
      const monto = round2(hp.monto ?? cb.monto);
      if (monto <= 0) return;
      if (coveredRecurringKeys.has(`${cb.id}::${toLocalYmd(fecha)}::${monto}`)) return;
      if (!inWindow(fecha, win)) return;
      movimientos.push({
        id: `auto_rec_${cb.id}_${idx}`,
        origen: "Cobro Recurrente",
        automatico: true,
        tipo: "ingreso",
        metodo: normalizePaymentMethod(hp.metodo_pago || "transferencia"),
        concepto: cb.concepto || "Mensualidad",
        tercero: cb.cliente_nombre || "Cliente",
        referencia: hp.referencia || "",
        monto,
        fecha,
        usuario: hp.registrado_por || "Portal & Cobros"
      });
    });
  });

  // 4. AUTOMÁTICO: Facturas pagadas
  (db?.facturas || []).forEach(fac => {
    if (!fac || fac.estado !== "pagada") return;
    const fecha = fac.fecha_pago || fac.fecha_emision || fac.creado;
    if (!inWindow(fecha, win)) return;
    const monto = round2(fac.total);
    if (monto <= 0) return;
    movimientos.push({
      id: `auto_fac_${fac.id}`,
      origen: "Facturación",
      automatico: true,
      tipo: "ingreso",
      metodo: normalizePaymentMethod(fac.metodo_pago),
      concepto: `Factura ${fac.numero || ""}`.trim(),
      tercero: fac.cliente_nombre || "Cliente",
      referencia: fac.numero || "",
      monto,
      fecha,
      usuario: "Facturación"
    });
  });

  // 5. AUTOMÁTICO: Gastos registrados en Finanzas
  (db?.finanzas_gastos || []).forEach(g => {
    if (!g) return;
    const fecha = g.fecha || g.creado;
    if (!inWindow(fecha, win)) return;
    const monto = round2(g.monto);
    if (monto <= 0) return;
    movimientos.push({
      id: `auto_gasto_${g.id}`,
      origen: "Gasto Finanzas",
      automatico: true,
      tipo: "egreso",
      metodo: normalizePaymentMethod(g.metodo_pago || "efectivo"),
      concepto: g.descripcion || g.concepto || g.categoria || "Gasto operativo",
      tercero: g.categoria || "Operación",
      referencia: g.referencia || "",
      monto,
      fecha,
      usuario: g.creado_por || "Finanzas"
    });
  });

  // 6. AUTOMÁTICO: Comisiones marcadas como pagadas
  (db?.finanzas_comisiones || []).forEach(cm => {
    if (!cm || cm.status !== "pagada") return;
    const fecha = cm.fecha_pago || cm.creado;
    if (!inWindow(fecha, win)) return;
    const monto = round2(cm.monto);
    if (monto <= 0) return;
    const seller = (db?.usuariosApp || []).find(u => String(u.id) === String(cm.vendedor_id));
    movimientos.push({
      id: `auto_com_${cm.id}`,
      origen: "Comisión Pagada",
      automatico: true,
      tipo: "egreso",
      metodo: "transferencia",
      concepto: `Liquidación comisión (${cm.porcentaje || 0}%)`,
      tercero: seller?.name || "Ejecutivo",
      referencia: "",
      monto,
      fecha,
      usuario: "Finanzas"
    });
  });

  // 7. MANUALES DE CAJA: Ingresos, Egresos y Depósitos de Efectivo -> Banco
  (db?.caja_movimientos || []).forEach(m => {
    if (!m) return;
    const matchesSession = sesionId && m.sesion_id === sesionId;
    const matchesWin = inWindow(m.fecha || m.creado, win);
    if (sesionId ? !(matchesSession || (!m.sesion_id && matchesWin)) : !matchesWin) return;
    const monto = round2(m.monto);
    if (monto <= 0) return;
    movimientos.push({
      id: m.id,
      rawId: m.id,
      origen: m.tipo === "retiro_banco" ? "Depósito a Banco" : "Caja Manual",
      automatico: false,
      tipo: m.tipo || "ingreso",
      metodo: m.tipo === "retiro_banco" ? "efectivo" : normalizePaymentMethod(m.metodo || "efectivo"),
      concepto: m.concepto || (m.tipo === "egreso" ? "Salida de caja" : "Ingreso en caja"),
      tercero: m.tercero || m.categoria || "Caja",
      referencia: m.referencia || "",
      categoria: m.categoria || "",
      comprobante_img: m.comprobante_img || "",
      gasto_fijo_id: m.gasto_fijo_id || null,
      monto,
      fecha: m.fecha || m.creado,
      usuario: m.usuario_nombre || "Cajero"
    });
  });

  movimientos.sort((a, b) => new Date(b.fecha || 0).getTime() - new Date(a.fecha || 0).getTime());

  // Acumuladores por método de pago
  const byMethod = {
    efectivo: { inicial: round2(saldoInicialEfectivo), ingresos: 0, egresos: 0, traspasos: 0, esperado: 0, count: 0 },
    transferencia: { inicial: round2(saldoInicialBanco), ingresos: 0, egresos: 0, traspasos: 0, esperado: 0, count: 0 },
    tarjeta: { inicial: 0, ingresos: 0, egresos: 0, traspasos: 0, esperado: 0, count: 0 },
    otro: { inicial: 0, ingresos: 0, egresos: 0, traspasos: 0, esperado: 0, count: 0 }
  };

  let totalIngresos = 0;
  let totalEgresos = 0;
  let ingresosAutomaticos = 0;
  let ingresosManuales = 0;
  let egresosAutomaticos = 0;
  let egresosManuales = 0;
  let totalTraspasosBanco = 0;

  for (const mv of movimientos) {
    const amt = round2(mv.monto);
    if (mv.tipo === "retiro_banco") {
      byMethod.efectivo.traspasos = round2(byMethod.efectivo.traspasos - amt);
      byMethod.transferencia.traspasos = round2(byMethod.transferencia.traspasos + amt);
      byMethod.efectivo.count += 1;
      totalTraspasosBanco = round2(totalTraspasosBanco + amt);
      continue;
    }
    const bucket = byMethod[mv.metodo] || byMethod.otro;
    bucket.count += 1;
    if (mv.tipo === "egreso") {
      bucket.egresos = round2(bucket.egresos + amt);
      totalEgresos = round2(totalEgresos + amt);
      if (mv.automatico) egresosAutomaticos = round2(egresosAutomaticos + amt);
      else egresosManuales = round2(egresosManuales + amt);
    } else {
      bucket.ingresos = round2(bucket.ingresos + amt);
      totalIngresos = round2(totalIngresos + amt);
      if (mv.automatico) ingresosAutomaticos = round2(ingresosAutomaticos + amt);
      else ingresosManuales = round2(ingresosManuales + amt);
    }
  }

  for (const k of Object.keys(byMethod)) {
    const b = byMethod[k];
    b.esperado = round2(b.inicial + b.ingresos - b.egresos + b.traspasos);
  }

  const saldoInicialTotal = round2(saldoInicialEfectivo + saldoInicialBanco);
  const flujoNeto = round2(totalIngresos - totalEgresos);
  const esperadoTotal = round2(
    byMethod.efectivo.esperado +
    byMethod.transferencia.esperado +
    byMethod.tarjeta.esperado +
    byMethod.otro.esperado
  );

  return {
    movimientos,
    byMethod,
    saldoInicialTotal,
    totalIngresos,
    totalEgresos,
    ingresosAutomaticos,
    ingresosManuales,
    egresosAutomaticos,
    egresosManuales,
    totalTraspasosBanco,
    flujoNeto,
    esperadoTotal
  };
}

/**
 * Consolida el panorama completo de Portal & Cobros + Facturación + Caja:
 *  - Cuánto deberíamos ganar / recaudar con TODAS las cuotas y cobros (pagados + pendientes)
 *  - Cuánto tenemos ya cobrado con las cuotas canceladas / abonos aprobados
 *  - Cuánto falta por cobrar (al día, comprobantes por aprobar, vencido)
 *  - Ganancia neta actual (Cobrado - Gastos) y Ganancia neta proyectada (Total cuotas - Gastos)
 *  - Desglose ordenado por cliente con cada cuota / abono para gestionar cobros directo desde Caja.
 */
export function buildPortfolioAndEarningsSummary(db, todayYmdOverride = "") {
  const todayYmd = todayYmdOverride || toLocalYmd(new Date());
  const items = [];
  const coveredPlanCuotas = new Set();
  const coveredRecurringPaid = new Set();
  const activeRecurringWithOpenLink = new Set();

  const planMap = new Map((db?.planes_pago || []).filter(Boolean).map(p => [p.id, p]));
  const planCuotaMap = new Map();
  (db?.planes_pago || []).forEach(plan => {
    if (!plan) return;
    (plan.cuotas || []).forEach(c => {
      if (c) planCuotaMap.set(`${plan.id}::${c.id}`, { plan, cuota: c });
    });
  });

  const classifyStatus = (isPaid, rawEstado, fechaVenc) => {
    if (isPaid) return "pagada";
    if (rawEstado === "comprobante_subido") return "por_aprobar";
    const due = toLocalYmd(fechaVenc);
    if (due && due < todayYmd) return "vencida";
    return "pendiente";
  };

  // 1. TODOS los Enlaces de Cobro (aprobados, comprobantes por aprobar, pendientes, rechazados)
  (db?.enlaces_cobro || []).forEach(pl => {
    if (!pl) return;
    const monto = round2(pl.monto);
    if (monto <= 0) return;

    const linked = (pl.plan_pago_id && pl.cuota_id) ? planCuotaMap.get(`${pl.plan_pago_id}::${pl.cuota_id}`) : null;
    if (pl.plan_pago_id && pl.cuota_id) {
      coveredPlanCuotas.add(`${pl.plan_pago_id}::${pl.cuota_id}`);
    }
    const isPaid = pl.estado === "aprobado" || linked?.cuota?.estado === "pagada";
    const fechaPago = isPaid ? (pl.fecha_aprobacion || linked?.cuota?.fecha_pago || pl.creado) : "";
    if (pl.cobro_recurrente_id) {
      if (isPaid) {
        coveredRecurringPaid.add(`${pl.cobro_recurrente_id}::${toLocalYmd(fechaPago)}::${monto}`);
      } else {
        activeRecurringWithOpenLink.add(pl.cobro_recurrente_id);
      }
    }

    const estado = classifyStatus(isPaid, pl.estado, pl.fecha_vencimiento || linked?.cuota?.fecha_vencimiento);
    items.push({
      key: `plk:${pl.id}`,
      source: pl.plan_pago_id ? "Plan de Pagos" : "Enlace de Cobro",
      clienteNombre: String(pl.cliente_nombre || linked?.plan?.cliente_nombre || "Cliente").trim(),
      clienteTelefono: pl.cliente_telefono || linked?.plan?.cliente_telefono || "",
      clienteEmail: pl.cliente_email || linked?.plan?.cliente_email || "",
      clienteCedula: pl.cliente_cedula || "",
      concepto: pl.concepto || (linked ? `${linked.plan.concepto} — ${linked.cuota.descripcion}` : "Cobro"),
      monto,
      estado,
      pagado: isPaid,
      fechaPago,
      fechaVencimiento: pl.fecha_vencimiento || linked?.cuota?.fecha_vencimiento || "",
      metodo: normalizePaymentMethod(pl.metodo_pago || linked?.cuota?.metodo_pago || "transferencia"),
      referencia: pl.comprobante_referencia || linked?.cuota?.referencia || "",
      cuotaOrder: getCuotaOrder(pl.concepto, pl.cuota_id),
      rawEnlace: pl,
      rawPlan: linked?.plan || (pl.plan_pago_id ? planMap.get(pl.plan_pago_id) || null : null),
      rawCuota: linked?.cuota || null
    });
  });

  // 2. Cuotas / Abonos de Planes de Pago que NO tienen enlace de cobro cubriéndolas
  (db?.planes_pago || []).forEach(plan => {
    if (!plan) return;
    (plan.cuotas || []).forEach(c => {
      if (!c) return;
      if (coveredPlanCuotas.has(`${plan.id}::${c.id}`)) return;
      const monto = round2(c.monto);
      if (monto <= 0) return;
      const isPaid = c.estado === "pagada";
      const concepto = `${plan.concepto || "Plan de Pago"} — ${c.descripcion || "Cuota"}`;
      const estado = classifyStatus(isPaid, c.estado, c.fecha_vencimiento);
      items.push({
        key: `cuota:${plan.id}:${c.id}`,
        source: "Plan de Pagos",
        clienteNombre: String(plan.cliente_nombre || "Cliente").trim(),
        clienteTelefono: plan.cliente_telefono || "",
        clienteEmail: plan.cliente_email || "",
        clienteCedula: "",
        concepto,
        monto,
        estado,
        pagado: isPaid,
        fechaPago: isPaid ? (c.fecha_pago || plan.creado) : "",
        fechaVencimiento: c.fecha_vencimiento || "",
        metodo: normalizePaymentMethod(c.metodo_pago || "transferencia"),
        referencia: c.referencia || "",
        cuotaOrder: getCuotaOrder(concepto, c.id),
        rawEnlace: null,
        rawPlan: plan,
        rawCuota: c
      });
    });
  });

  // 3. Cobros Recurrentes (pagos históricos sin enlace + próximo cobro activo si no tiene enlace abierto)
  (db?.cobros_recurrentes || []).forEach(cb => {
    if (!cb) return;
    (cb.historial_pagos || []).forEach((hp, idx) => {
      if (!hp) return;
      const monto = round2(hp.monto ?? cb.monto);
      if (monto <= 0) return;
      const fecha = hp.fecha || cb.ultimo_pago;
      if (coveredRecurringPaid.has(`${cb.id}::${toLocalYmd(fecha)}::${monto}`)) return;
      items.push({
        key: `rec_paid:${cb.id}:${idx}`,
        source: "Cobro Recurrente",
        clienteNombre: String(cb.cliente_nombre || "Cliente").trim(),
        clienteTelefono: cb.cliente_telefono || "",
        clienteEmail: cb.cliente_email || "",
        clienteCedula: "",
        concepto: `${cb.concepto || "Mensualidad"} (Pagada)`,
        monto,
        estado: "pagada",
        pagado: true,
        fechaPago: fecha,
        fechaVencimiento: fecha,
        metodo: normalizePaymentMethod(hp.metodo_pago || "transferencia"),
        referencia: hp.referencia || "",
        cuotaOrder: 9000 + idx,
        rawCobro: cb
      });
    });

    if (cb.estado === "activo" && !activeRecurringWithOpenLink.has(cb.id)) {
      const monto = round2(cb.monto);
      if (monto > 0) {
        const estado = classifyStatus(false, "pendiente", cb.proximo_cobro);
        items.push({
          key: `rec_next:${cb.id}`,
          source: "Cobro Recurrente",
          clienteNombre: String(cb.cliente_nombre || "Cliente").trim(),
          clienteTelefono: cb.cliente_telefono || "",
          clienteEmail: cb.cliente_email || "",
          clienteCedula: "",
          concepto: `${cb.concepto || "Mensualidad"} (Próximo cobro)`,
          monto,
          estado,
          pagado: false,
          fechaPago: "",
          fechaVencimiento: cb.proximo_cobro || "",
          metodo: "transferencia",
          referencia: "",
          cuotaOrder: 9500,
          rawCobro: cb
        });
      }
    }
  });

  // 4. Facturas (pagadas y pendientes)
  (db?.facturas || []).forEach(fac => {
    if (!fac || fac.estado === "anulada") return;
    const monto = round2(fac.total);
    if (monto <= 0) return;
    const isPaid = fac.estado === "pagada";
    const estado = classifyStatus(isPaid, fac.estado, fac.fecha_vencimiento || fac.fecha_emision);
    items.push({
      key: `fac:${fac.id}`,
      source: "Facturación",
      clienteNombre: String(fac.cliente_nombre || "Cliente").trim(),
      clienteTelefono: "",
      clienteEmail: "",
      clienteCedula: "",
      concepto: `Factura ${fac.numero || ""}`.trim(),
      monto,
      estado,
      pagado: isPaid,
      fechaPago: isPaid ? (fac.fecha_pago || fac.fecha_emision || fac.creado) : "",
      fechaVencimiento: fac.fecha_vencimiento || fac.fecha_emision || "",
      metodo: normalizePaymentMethod(fac.metodo_pago),
      referencia: fac.numero || "",
      cuotaOrder: 9800,
      rawFactura: fac
    });
  });

  // 5. Ingresos manuales de Caja (siempre ya cobrados)
  let manualIngresosTotal = 0;
  let manualIngresosCount = 0;
  (db?.caja_movimientos || []).forEach(m => {
    if (!m || m.tipo !== "ingreso") return;
    const monto = round2(m.monto);
    if (monto <= 0) return;
    manualIngresosTotal = round2(manualIngresosTotal + monto);
    manualIngresosCount += 1;
  });

  // 6. Egresos totales acumulados (Gastos Finanzas + Comisiones pagadas + Egresos manuales Caja)
  let totalEgresos = 0;
  (db?.finanzas_gastos || []).forEach(g => {
    if (g && Number(g.monto) > 0) totalEgresos = round2(totalEgresos + round2(g.monto));
  });
  (db?.finanzas_comisiones || []).forEach(cm => {
    if (cm && cm.status === "pagada" && Number(cm.monto) > 0) totalEgresos = round2(totalEgresos + round2(cm.monto));
  });
  (db?.caja_movimientos || []).forEach(m => {
    if (m && m.tipo === "egreso" && Number(m.monto) > 0) totalEgresos = round2(totalEgresos + round2(m.monto));
  });

  // Totales de cartera & ganancias
  let totalCobradoPortal = 0;
  let totalPorCobrar = 0;
  let enRevisionMonto = 0;
  let vencidoMonto = 0;
  let alDiaMonto = 0;
  let cuotasPagadasCount = 0;
  let cuotasPendientesCount = 0;
  let porAprobarCount = 0;
  let vencidoCount = 0;

  const clientGroupsMap = new Map();

  for (const it of items) {
    if (it.pagado) {
      totalCobradoPortal = round2(totalCobradoPortal + it.monto);
      cuotasPagadasCount += 1;
    } else {
      totalPorCobrar = round2(totalPorCobrar + it.monto);
      cuotasPendientesCount += 1;
      if (it.estado === "por_aprobar") {
        enRevisionMonto = round2(enRevisionMonto + it.monto);
        porAprobarCount += 1;
      } else if (it.estado === "vencida") {
        vencidoMonto = round2(vencidoMonto + it.monto);
        vencidoCount += 1;
      } else {
        alDiaMonto = round2(alDiaMonto + it.monto);
      }
    }

    const cKey = (it.clienteNombre || "Cliente").toLowerCase();
    if (!clientGroupsMap.has(cKey)) {
      clientGroupsMap.set(cKey, {
        clienteKey: cKey,
        clienteNombre: it.clienteNombre || "Cliente",
        clienteTelefono: it.clienteTelefono || "",
        clienteEmail: it.clienteEmail || "",
        clienteCedula: it.clienteCedula || "",
        totalAcordado: 0,
        totalPagado: 0,
        totalPendiente: 0,
        porAprobar: 0,
        vencido: 0,
        cuotasPagadas: 0,
        cuotasPendientes: 0,
        cuotasTotales: 0,
        items: []
      });
    }
    const g = clientGroupsMap.get(cKey);
    if (!g.clienteTelefono && it.clienteTelefono) g.clienteTelefono = it.clienteTelefono;
    if (!g.clienteEmail && it.clienteEmail) g.clienteEmail = it.clienteEmail;
    if (!g.clienteCedula && it.clienteCedula) g.clienteCedula = it.clienteCedula;
    g.totalAcordado = round2(g.totalAcordado + it.monto);
    g.cuotasTotales += 1;
    if (it.pagado) {
      g.totalPagado = round2(g.totalPagado + it.monto);
      g.cuotasPagadas += 1;
    } else {
      g.totalPendiente = round2(g.totalPendiente + it.monto);
      g.cuotasPendientes += 1;
      if (it.estado === "por_aprobar") g.porAprobar = round2(g.porAprobar + it.monto);
      if (it.estado === "vencida") g.vencido = round2(g.vencido + it.monto);
    }
    g.items.push(it);
  }

  const porCliente = Array.from(clientGroupsMap.values()).map(g => {
    g.items.sort((a, b) => {
      if (a.cuotaOrder !== b.cuotaOrder) return a.cuotaOrder - b.cuotaOrder;
      const dA = toLocalYmd(a.fechaVencimiento || a.fechaPago) || "9999-12-31";
      const dB = toLocalYmd(b.fechaVencimiento || b.fechaPago) || "9999-12-31";
      return dA.localeCompare(dB);
    });
    g.pctCobrado = g.totalAcordado > 0 ? Math.min(100, round2((g.totalPagado / g.totalAcordado) * 100)) : 0;
    return g;
  }).sort((a, b) => {
    if (b.porAprobar !== a.porAprobar) return b.porAprobar - a.porAprobar;
    if (b.vencido !== a.vencido) return b.vencido - a.vencido;
    if (b.totalPendiente !== a.totalPendiente) return b.totalPendiente - a.totalPendiente;
    return b.totalAcordado - a.totalAcordado;
  });

  const totalCobrado = round2(totalCobradoPortal + manualIngresosTotal);
  const totalCuotasYVentas = round2(totalCobrado + totalPorCobrar);
  const gananciaNetaActual = round2(totalCobrado - totalEgresos);
  const gananciaNetaProyectada = round2(totalCuotasYVentas - totalEgresos);
  const porcentajeCobrado = totalCuotasYVentas > 0
    ? Math.min(100, round2((totalCobrado / totalCuotasYVentas) * 100))
    : 0;

  return {
    items,
    porCliente,
    totalCuotasYVentas,
    totalCobrado,
    totalCobradoPortal,
    manualIngresosTotal,
    manualIngresosCount,
    totalPorCobrar,
    enRevisionMonto,
    vencidoMonto,
    alDiaMonto,
    totalEgresos,
    gananciaNetaActual,
    gananciaNetaProyectada,
    porcentajeCobrado,
    cuotasPagadasCount,
    cuotasPendientesCount,
    cuotasTotalesCount: cuotasPagadasCount + cuotasPendientesCount,
    porAprobarCount,
    vencidoCount
  };
}

/**
 * Calcula las diferencias de arqueo (contado vs esperado) con clasificación ejecutiva.
 */
export function evaluateCashVariance({
  esperadoEfectivo = 0,
  esperadoTransferencia = 0,
  esperadoTarjeta = 0,
  esperadoOtro = 0,
  contadoEfectivo = 0,
  contadoTransferencia = 0,
  contadoTarjeta = 0,
  contadoOtro = 0
}) {
  const difEfectivo = round2(contadoEfectivo - esperadoEfectivo);
  const difTransferencia = round2(contadoTransferencia - esperadoTransferencia);
  const difTarjeta = round2(contadoTarjeta - esperadoTarjeta);
  const difOtro = round2(contadoOtro - esperadoOtro);
  const esperadoTotal = round2(esperadoEfectivo + esperadoTransferencia + esperadoTarjeta + esperadoOtro);
  const contadoTotal = round2(contadoEfectivo + contadoTransferencia + contadoTarjeta + contadoOtro);
  const difTotal = round2(contadoTotal - esperadoTotal);

  let estado = "cuadrado";
  if (Math.abs(difTotal) < 0.005) estado = "cuadrado";
  else if (difTotal > 0) estado = "sobrante";
  else estado = "faltante";

  return {
    difEfectivo,
    difTransferencia,
    difTarjeta,
    difOtro,
    esperadoTotal,
    contadoTotal,
    difTotal,
    estado
  };
}

const MONTH_NAMES_ES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
];

/**
 * Calcula el Punto de Equilibrio Mensual y estado de Gastos Fijos del mes (sin doble conteo).
 */
export function evaluateMonthlyBreakEven(db, targetYmOverride = "", todayYmdOverride = "") {
  const todayYmd = todayYmdOverride || toLocalYmd(new Date());
  const ym = /^\d{4}-\d{2}$/.test(targetYmOverride) ? targetYmOverride : todayYmd.slice(0, 7);
  const [yrStr, moStr] = ym.split("-");
  const yr = Number(yrStr) || new Date().getFullYear();
  const mo = Number(moStr) || (new Date().getMonth() + 1);
  const lastDayOfMonth = new Date(yr, mo, 0).getDate();
  const desdeYmd = `${ym}-01`;
  const hastaYmd = `${ym}-${String(lastDayOfMonth).padStart(2, "0")}`;
  const mesLabel = `${MONTH_NAMES_ES[(mo - 1) % 12] || moStr} ${yr}`;

  const todayDate = new Date(todayYmd + "T00:00:00");

  const rawFixed = (db?.caja_gastos_fijos || []).filter(g => g && g.activo !== false);
  const fixedItems = rawFixed.map(g => {
    const monto = round2(g.monto);
    const dia = Math.max(1, Math.min(lastDayOfMonth, Math.floor(Number(g.dia_vencimiento) || 1)));
    const dueYmd = `${ym}-${String(dia).padStart(2, "0")}`;
    const pagoInfo = (g.pagos_meses && typeof g.pagos_meses === "object") ? g.pagos_meses[ym] || null : null;
    const pagadoMes = Boolean(pagoInfo?.pagado);
    const dueDate = new Date(dueYmd + "T00:00:00");
    const diasRestantes = Math.round((dueDate.getTime() - todayDate.getTime()) / 86400000);

    let estadoMes = "pendiente";
    if (pagadoMes) estadoMes = "pagado";
    else if (diasRestantes < 0) estadoMes = "vencido";
    else if (diasRestantes <= 5) estadoMes = "por_vencer";

    return {
      ...g,
      monto,
      dia_vencimiento: dia,
      dueYmd,
      diasRestantes,
      pagadoMes,
      pagoInfo,
      estadoMes
    };
  }).sort((a, b) => a.dia_vencimiento - b.dia_vencimiento);

  let totalGastosFijosMes = 0;
  let fijosPagadosMes = 0;
  let fijosPendientesMes = 0;
  let fijosPagadosCount = 0;
  let fijosPendientesCount = 0;

  for (const f of fixedItems) {
    totalGastosFijosMes = round2(totalGastosFijosMes + f.monto);
    if (f.pagadoMes) {
      fijosPagadosMes = round2(fijosPagadosMes + f.monto);
      fijosPagadosCount += 1;
    } else {
      fijosPendientesMes = round2(fijosPendientesMes + f.monto);
      fijosPendientesCount += 1;
    }
  }

  // Reconciliación real del mes objetivo para ingresos cobrados y gastos variables (excluyendo pagos de gastos fijos ya incluidos arriba)
  const monthRec = buildAutomaticCashReconciliation(db, { desdeYmd, hastaYmd });
  const ingresosMesActual = round2(monthRec.totalIngresos);

  let gastosVariablesMes = 0;
  for (const mv of monthRec.movimientos) {
    if (mv.tipo !== "egreso") continue;
    if (mv.gasto_fijo_id) continue; // Ya contabilizado en totalGastosFijosMes (cero doble conteo)
    gastosVariablesMes = round2(gastosVariablesMes + round2(mv.monto));
  }

  const puntoEquilibrioMes = round2(totalGastosFijosMes + gastosVariablesMes);
  const faltanteEquilibrio = puntoEquilibrioMes > 0
    ? round2(Math.max(0, puntoEquilibrioMes - ingresosMesActual))
    : 0;
  const utilidadLimpiaMes = round2(ingresosMesActual - puntoEquilibrioMes);
  const pctEquilibrioReal = puntoEquilibrioMes > 0
    ? round2((ingresosMesActual / puntoEquilibrioMes) * 100)
    : (ingresosMesActual > 0 ? 100 : 0);
  const pctEquilibrio = Math.min(100, Math.max(0, pctEquilibrioReal));
  const cubierto = puntoEquilibrioMes > 0 && ingresosMesActual >= puntoEquilibrioMes;
  const alertasVencimiento = fixedItems.filter(f => !f.pagadoMes && (f.estadoMes === "vencido" || f.estadoMes === "por_vencer"));

  return {
    ym,
    mesLabel,
    desdeYmd,
    hastaYmd,
    fixedItems,
    totalGastosFijosMes,
    fijosPagadosMes,
    fijosPendientesMes,
    fijosPagadosCount,
    fijosPendientesCount,
    gastosVariablesMes,
    puntoEquilibrioMes,
    ingresosMesActual,
    faltanteEquilibrio,
    utilidadLimpiaMes,
    pctEquilibrio,
    pctEquilibrioReal,
    cubierto,
    alertasVencimiento
  };
}

/**
 * Construye el texto ejecutivo del Reporte de Cierre de Caja listo para enviar por WhatsApp a Gerencia.
 */
export function buildWhatsAppCloseReportText({
  empresa = "Ensing",
  codigo = "",
  periodoLabel = "",
  responsable = "",
  reconciliation,
  variance,
  portfolio = null,
  breakEven = null,
  observaciones = ""
} = {}) {
  const fmt = (n) => `USD ${round2(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const fmtSigned = (n) => {
    const v = round2(n);
    if (Math.abs(v) < 0.005) return "USD 0.00";
    return `${v > 0 ? "+" : "-"}${fmt(Math.abs(v))}`;
  };

  const dif = round2(variance?.difTotal ?? 0);
  const estadoTxt = Math.abs(dif) < 0.005
    ? "CUADRE EXACTO (USD 0.00)"
    : dif > 0
    ? `SOBRANTE (${fmtSigned(dif)})`
    : `FALTANTE (${fmtSigned(dif)})`;

  const lines = [
    `*REPORTE DE CAJA — ${String(empresa || "Ensing").toUpperCase()}*`,
    codigo ? `Ref: ${codigo}` : null,
    periodoLabel ? `Periodo: ${periodoLabel}` : null,
    responsable ? `Responsable: ${responsable}` : null,
    "",
    "*RESUMEN DE CUADRE*",
    `- Saldo inicial: ${fmt(reconciliation?.saldoInicialTotal || 0)}`,
    `- Ingresos: ${fmt(reconciliation?.totalIngresos || 0)}`,
    `- Egresos: ${fmt(reconciliation?.totalEgresos || 0)}`,
    `- Esperado sistema: ${fmt(variance?.esperadoTotal ?? reconciliation?.esperadoTotal ?? 0)}`,
    `- Contado real: ${fmt(variance?.contadoTotal ?? 0)}`,
    `- *Estado: ${estadoTxt}*`
  ].filter(v => v !== null);

  if (reconciliation?.byMethod) {
    lines.push(
      "",
      "*DESGLOSE POR CANAL*",
      `- Efectivo: ${fmt(variance?.contadoEfectivo ?? reconciliation.byMethod.efectivo?.esperado ?? 0)}`,
      `- Banco / Transf.: ${fmt(variance?.contadoTransferencia ?? reconciliation.byMethod.transferencia?.esperado ?? 0)}`,
      `- Tarjetas (POS): ${fmt(variance?.contadoTarjeta ?? reconciliation.byMethod.tarjeta?.esperado ?? 0)}`,
      `- Otros: ${fmt(variance?.contadoOtro ?? reconciliation.byMethod.otro?.esperado ?? 0)}`
    );
  }

  if (portfolio && (portfolio.cuotasTotalesCount > 0 || portfolio.totalCuotasYVentas > 0)) {
    lines.push(
      "",
      "*PORTAL & COBROS (CUOTAS Y GANANCIAS)*",
      `- Total con todas las cuotas: ${fmt(portfolio.totalCuotasYVentas)}`,
      `- Ya cobrado (${portfolio.porcentajeCobrado}%): ${fmt(portfolio.totalCobrado)}`,
      `- Pendiente por cobrar: ${fmt(portfolio.totalPorCobrar)}`,
      `- Ganancia neta actual: ${fmt(portfolio.gananciaNetaActual)}`,
      `- Ganancia neta proyectada: ${fmt(portfolio.gananciaNetaProyectada)}`
    );
  }

  if (breakEven && breakEven.puntoEquilibrioMes > 0) {
    lines.push(
      "",
      `*PUNTO DE EQUILIBRIO (${breakEven.mesLabel.toUpperCase()})*`,
      `- Meta mensual (fijos + variables): ${fmt(breakEven.puntoEquilibrioMes)}`,
      `- Recaudado del mes: ${fmt(breakEven.ingresosMesActual)} (${breakEven.pctEquilibrioReal}%)`,
      breakEven.cubierto
        ? `- Utilidad limpia sobre equilibrio: *${fmtSigned(breakEven.utilidadLimpiaMes)}*`
        : `- Falta para cubrir equilibrio: ${fmt(breakEven.faltanteEquilibrio)}`
    );
  }

  if (observaciones && String(observaciones).trim()) {
    lines.push("", `*Observaciones:* ${String(observaciones).trim()}`);
  }

  return lines.join("\n");
}

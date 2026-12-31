import { useState, useMemo } from "react";
import * as XLSX from "xlsx";
import { T } from "../theme";
import { money, uid } from "../utils";
import { Btn, Inp, Sel, Campo, Modal, EncabezadoSeccion, Ico } from "../components/ui";
import { sileo } from "../utils/sileo";
import { useIsMobile } from "../hooks/useIsMobile";
import {
  USD_DENOMINATIONS,
  METHOD_META,
  round2,
  emptyDenominations,
  sumDenominations,
  toLocalYmd,
  buildAutomaticCashReconciliation,
  buildPortfolioAndEarningsSummary,
  evaluateCashVariance
} from "../utils/cajaEngine";
import { downloadCajaClosePdf } from "../utils/cajaPdf";
import { downloadPaymentReceiptPdf } from "../utils/paymentReceiptPdf";

const CAT_INGRESO = [
  "Venta mostrador",
  "Cobro de cliente",
  "Anticipo / Abono",
  "Reposición fondo de caja",
  "Otro ingreso"
];

const CAT_EGRESO = [
  "Pago a proveedor",
  "Movilización / Mensajería",
  "Suministros de oficina",
  "Servicios básicos",
  "Viáticos / Alimentación",
  "Caja chica",
  "Devolución a cliente",
  "Otro egreso"
];

const CAT_DEPOSITO = [
  "Depósito Banco Pichincha",
  "Depósito bancario del día",
  "Retiro a bóveda / seguridad"
];

const FREQ_MONTHS = { mensual: 1, trimestral: 3, semestral: 6, anual: 12 };

const addMonthsToYmd = (ymd, months) => {
  const base = ymd ? new Date(String(ymd).slice(0, 10) + "T12:00:00") : new Date();
  if (Number.isNaN(base.getTime())) return toLocalYmd(new Date());
  base.setMonth(base.getMonth() + (Number(months) || 1));
  return toLocalYmd(base);
};

const fmtUsd = (n) => {
  const v = round2(n);
  return `USD ${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const fmtSignedUsd = (n) => {
  const v = round2(n);
  if (Math.abs(v) < 0.005) return "USD 0.00";
  return `${v > 0 ? "+" : "-"}${fmtUsd(Math.abs(v))}`;
};

const fmtDateShort = (raw) => {
  if (!raw) return "—";
  const ymd = toLocalYmd(raw);
  if (!ymd) return String(raw);
  const d = new Date(ymd + "T12:00:00");
  if (Number.isNaN(d.getTime())) return ymd;
  return d.toLocaleDateString("es-EC", { day: "2-digit", month: "short", year: "numeric" });
};

const fmtDateTime = (iso) => {
  if (!iso) return "—";
  const s = String(iso).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return fmtDateShort(s);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleString("es-EC", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
};

const nowLocalInput = () => {
  const d = new Date();
  const pad = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const shiftDaysYmd = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return toLocalYmd(d);
};

const firstDayOfMonthYmd = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
};

const decomposeUsdToDenominations = (amount) => {
  const out = emptyDenominations();
  let remainingCents = Math.max(0, Math.round(round2(amount) * 100));
  for (const d of USD_DENOMINATIONS) {
    const unitCents = Math.round(d.valor * 100);
    if (unitCents <= 0 || remainingCents < unitCents) continue;
    const qty = Math.floor(remainingCents / unitCents);
    out[d.key] = qty;
    remainingCents -= qty * unitCents;
  }
  return out;
};

const buildSessionCode = () => {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const rnd = String(Math.floor(100 + Math.random() * 900));
  return `CJ-${ymd}-${rnd}`;
};

const getInitials = (name) =>
  String(name || "C").trim().split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase() || "C";

const renderConceptBoldCuota = (conceptoText) => {
  const txt = String(conceptoText || "");
  if (txt.includes("—")) {
    const idx = txt.lastIndexOf("—");
    const base = txt.slice(0, idx).trim();
    const cuotaPart = txt.slice(idx + 1).trim();
    return (
      <>
        <span style={{ color: T.whiteDim }}>{base} — </span>
        <strong style={{ color: T.white, fontWeight: 700 }}>{cuotaPart}</strong>
      </>
    );
  }
  const match = txt.match(/(cuota\s*#?\s*\d+(?:\s*de\s*\d+)?)/i);
  if (match && match.index !== undefined) {
    const before = txt.slice(0, match.index);
    const hit = match[0];
    const after = txt.slice(match.index + hit.length);
    return (
      <>
        <span style={{ color: T.whiteDim }}>{before}</span>
        <strong style={{ color: T.white, fontWeight: 700 }}>{hit}</strong>
        <span style={{ color: T.whiteDim }}>{after}</span>
      </>
    );
  }
  return <span style={{ color: T.white, fontWeight: 600 }}>{txt}</span>;
};

const EmptyBox = ({ ico = "wallet", title, sub, action }) => (
  <div style={{
    padding: "36px 20px",
    textAlign: "center",
    background: T.bg1,
    border: `1px solid ${T.border}`,
    borderRadius: 10,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 8
  }}>
    <div style={{
      width: 40,
      height: 40,
      borderRadius: 10,
      background: T.bg2,
      border: `1px solid ${T.border}`,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      color: T.whiteDim,
      marginBottom: 4
    }}>
      <Ico k={ico} size={18} />
    </div>
    <div style={{ fontSize: 14, fontWeight: 700, color: T.white }}>{title}</div>
    {sub && <div style={{ fontSize: 12.5, color: T.whiteDim, maxWidth: 440, lineHeight: 1.45 }}>{sub}</div>}
    {action && <div style={{ marginTop: 6 }}>{action}</div>}
  </div>
);

export const Caja = ({ db, guardarEnSupa, eliminarDeSupa, setModulo }) => {
  const isMobile = useIsMobile(780);
  const [tab, setTab] = useState("cuadre"); // "cuadre" | "cuotas" | "movimientos" | "historial"
  const [periodMode, setPeriodMode] = useState("todo"); // "turno" | "todo" | "hoy" | "ayer" | "semana" | "mes" | "rango"
  const [customDesde, setCustomDesde] = useState(() => toLocalYmd(new Date()));
  const [customHasta, setCustomHasta] = useState(() => toLocalYmd(new Date()));

  // Estado del Arqueo en Vivo
  const [cashMode, setCashMode] = useState("denominaciones"); // "denominaciones" | "directo"
  const [denoms, setDenoms] = useState(() => emptyDenominations());
  const [directCashStr, setDirectCashStr] = useState("");
  const [manualChannels, setManualChannels] = useState({
    transferencia: null,
    tarjeta: null,
    otro: null
  });
  const [cierreNotas, setCierreNotas] = useState("");

  // Filtros de la pestaña Cuotas & Abonos (Portal & Cobros)
  const [cuotaSearch, setCuotaSearch] = useState("");
  const [cuotaFilter, setCuotaFilter] = useState("todos"); // "todos" | "pendientes" | "pagados" | "por_aprobar" | "vencidos"
  const [collapsedClients, setCollapsedClients] = useState({});

  // Filtros de la pestaña Movimientos
  const [movSearch, setMovSearch] = useState("");
  const [movTipoFilter, setMovTipoFilter] = useState("todos");
  const [movOrigenFilter, setMovOrigenFilter] = useState("todos");
  const [movMetodoFilter, setMovMetodoFilter] = useState("todos");

  // Modales
  const [showOpenModal, setShowOpenModal] = useState(false);
  const [showMovModal, setShowMovModal] = useState(false);
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  const [autoPdfOnClose, setAutoPdfOnClose] = useState(true);
  const [viewSession, setViewSession] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [quickPayItem, setQuickPayItem] = useState(null);
  const [quickPayMetodo, setQuickPayMetodo] = useState("transferencia");
  const [quickPayRef, setQuickPayRef] = useState("");
  const [quickPayReceiptPdf, setQuickPayReceiptPdf] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Formularios
  const [openForm, setOpenForm] = useState({
    caja_nombre: "Caja Principal",
    saldo_inicial_efectivo: "0",
    saldo_inicial_banco: "0",
    observaciones_apertura: ""
  });

  const [movForm, setMovForm] = useState({
    tipo: "ingreso",
    metodo: "efectivo",
    categoria: CAT_INGRESO[0],
    concepto: "",
    tercero: "",
    referencia: "",
    monto: "",
    fecha: nowLocalInput()
  });

  const isAdmin = db.usuario?.role === "admin";
  const empresaNombre = db.empresaConfigs?.nombre || db.usuario?.empresa || "Ensing";

  // Sesiones ordenadas de más reciente a más antigua
  const sessions = useMemo(
    () => (db.caja_sesiones || []).slice().sort((a, b) => new Date(b.fecha_apertura || b.creado || 0) - new Date(a.fecha_apertura || a.creado || 0)),
    [db.caja_sesiones]
  );

  const openSession = useMemo(
    () => sessions.find(s => s && s.estado === "abierta") || null,
    [sessions]
  );

  const closedSessions = useMemo(
    () => sessions.filter(s => s && s.estado !== "abierta"),
    [sessions]
  );

  const lastClosedSession = closedSessions[0] || null;
  const effectiveMode = (periodMode === "turno" && !openSession) ? "todo" : periodMode;

  // Resumen Global Conectado con Portal & Cobros (Todas las cuotas, abonos, pagos y ganancias)
  const portfolio = useMemo(() => buildPortfolioAndEarningsSummary(db), [db]);

  // Parámetros de ventana y etiqueta legible para el cuadre de caja
  const { windowOptions, periodoLabel } = useMemo(() => {
    const today = toLocalYmd(new Date());
    if (effectiveMode === "turno" && openSession) {
      return {
        windowOptions: {
          startIso: openSession.fecha_apertura,
          sesionId: openSession.id,
          saldoInicialEfectivo: Number(openSession.saldo_inicial_efectivo) || 0,
          saldoInicialBanco: Number(openSession.saldo_inicial_banco) || 0
        },
        periodoLabel: `Turno activo ${openSession.codigo || ""} (desde ${fmtDateTime(openSession.fecha_apertura)})`
      };
    }
    if (effectiveMode === "hoy") {
      return { windowOptions: { desdeYmd: today, hastaYmd: today }, periodoLabel: `Hoy (${today})` };
    }
    if (effectiveMode === "ayer") {
      const y = shiftDaysYmd(-1);
      return { windowOptions: { desdeYmd: y, hastaYmd: y }, periodoLabel: `Ayer (${y})` };
    }
    if (effectiveMode === "semana") {
      const d = shiftDaysYmd(-6);
      return { windowOptions: { desdeYmd: d, hastaYmd: today }, periodoLabel: `Últimos 7 días (${d} al ${today})` };
    }
    if (effectiveMode === "mes") {
      const d = firstDayOfMonthYmd();
      return { windowOptions: { desdeYmd: d, hastaYmd: today }, periodoLabel: `Este mes (${d} al ${today})` };
    }
    if (effectiveMode === "rango") {
      const d1 = customDesde || today;
      const d2 = customHasta || today;
      return { windowOptions: { desdeYmd: d1 <= d2 ? d1 : d2, hastaYmd: d1 <= d2 ? d2 : d1 }, periodoLabel: `Del ${d1} al ${d2}` };
    }
    return { windowOptions: {}, periodoLabel: "Acumulado Total (Todos los pagos, abonos y cuotas canceladas)" };
  }, [effectiveMode, openSession, customDesde, customHasta]);

  // Motor de Cuadre Automático en Vivo
  const reconciliation = useMemo(
    () => buildAutomaticCashReconciliation(db, windowOptions),
    [db, windowOptions]
  );

  // Desglose por origen (para trazabilidad transparente)
  const originSummary = useMemo(() => {
    const map = {};
    for (const m of reconciliation.movimientos) {
      if (!map[m.origen]) map[m.origen] = { origen: m.origen, count: 0, total: 0, tipo: m.tipo, automatico: m.automatico };
      map[m.origen].count += 1;
      map[m.origen].total = round2(map[m.origen].total + (m.tipo === "egreso" ? -m.monto : m.monto));
    }
    return Object.values(map);
  }, [reconciliation.movimientos]);

  // Valores contados en el arqueo en vivo
  const denomTotal = useMemo(() => sumDenominations(denoms), [denoms]);
  const hasDenomInput = useMemo(() => Object.values(denoms).some(v => Number(v) > 0), [denoms]);

  const contadoEfectivo = useMemo(() => {
    if (cashMode === "directo") {
      if (directCashStr === "") return round2(reconciliation.byMethod.efectivo.esperado);
      return round2(Math.max(0, Number(directCashStr) || 0));
    }
    return denomTotal;
  }, [cashMode, directCashStr, denomTotal, reconciliation.byMethod.efectivo.esperado]);

  const contadoTransferencia = manualChannels.transferencia === null
    ? round2(reconciliation.byMethod.transferencia.esperado)
    : round2(Math.max(0, Number(manualChannels.transferencia) || 0));

  const contadoTarjeta = manualChannels.tarjeta === null
    ? round2(reconciliation.byMethod.tarjeta.esperado)
    : round2(Math.max(0, Number(manualChannels.tarjeta) || 0));

  const contadoOtro = manualChannels.otro === null
    ? round2(reconciliation.byMethod.otro.esperado)
    : round2(Math.max(0, Number(manualChannels.otro) || 0));

  const variance = useMemo(() => evaluateCashVariance({
    esperadoEfectivo: reconciliation.byMethod.efectivo.esperado,
    esperadoTransferencia: reconciliation.byMethod.transferencia.esperado,
    esperadoTarjeta: reconciliation.byMethod.tarjeta.esperado,
    esperadoOtro: reconciliation.byMethod.otro.esperado,
    contadoEfectivo,
    contadoTransferencia,
    contadoTarjeta,
    contadoOtro
  }), [reconciliation.byMethod, contadoEfectivo, contadoTransferencia, contadoTarjeta, contadoOtro]);

  // Filtrado de clientes en la pestaña Cuotas & Abonos
  const filteredPortfolioClients = useMemo(() => {
    const q = cuotaSearch.trim().toLowerCase();
    return portfolio.porCliente.filter(grp => {
      if (cuotaFilter === "pendientes" && grp.totalPendiente <= 0) return false;
      if (cuotaFilter === "pagados" && grp.totalPendiente > 0) return false;
      if (cuotaFilter === "por_aprobar" && grp.porAprobar <= 0) return false;
      if (cuotaFilter === "vencidos" && grp.vencido <= 0) return false;
      if (!q) return true;
      const hay = [
        grp.clienteNombre,
        grp.clienteCedula,
        grp.clienteTelefono,
        grp.clienteEmail,
        ...grp.items.map(x => `${x.concepto} ${x.referencia} ${x.source}`)
      ].filter(Boolean).join(" ").toLowerCase();
      return hay.includes(q);
    });
  }, [portfolio.porCliente, cuotaSearch, cuotaFilter]);

  // Filtrado de Movimientos
  const filteredMovimientos = useMemo(() => {
    const q = movSearch.trim().toLowerCase();
    return reconciliation.movimientos.filter(m => {
      if (movTipoFilter !== "todos" && m.tipo !== movTipoFilter) return false;
      if (movOrigenFilter === "automatico" && !m.automatico) return false;
      if (movOrigenFilter === "manual" && m.automatico) return false;
      if (movOrigenFilter !== "todos" && movOrigenFilter !== "automatico" && movOrigenFilter !== "manual" && m.origen !== movOrigenFilter) return false;
      if (movMetodoFilter !== "todos" && m.metodo !== movMetodoFilter) return false;
      if (!q) return true;
      const hay = `${m.concepto} ${m.tercero} ${m.referencia} ${m.origen} ${m.usuario} ${m.categoria || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [reconciliation.movimientos, movSearch, movTipoFilter, movOrigenFilter, movMetodoFilter]);

  // Helpers del Arqueo
  const updateDenom = (key, nextVal) => {
    const n = Math.max(0, Math.min(99999, Math.floor(Number(nextVal) || 0)));
    setDenoms(prev => ({ ...prev, [key]: n }));
  };

  const handleEqualizeCash = () => {
    const target = Math.max(0, round2(reconciliation.byMethod.efectivo.esperado));
    if (cashMode === "denominaciones") {
      setDenoms(decomposeUsdToDenominations(target));
    } else {
      setDirectCashStr(target.toFixed(2));
    }
    sileo.success(`Efectivo igualado al esperado (${fmtUsd(target)})`);
  };

  const handleEqualizeAll = () => {
    const targetCash = Math.max(0, round2(reconciliation.byMethod.efectivo.esperado));
    setDenoms(decomposeUsdToDenominations(targetCash));
    setDirectCashStr(targetCash.toFixed(2));
    setManualChannels({ transferencia: null, tarjeta: null, otro: null });
    sileo.success("Todos los canales igualados automáticamente al sistema");
  };

  const handleResetArqueo = () => {
    setDenoms(emptyDenominations());
    setDirectCashStr("");
    setManualChannels({ transferencia: null, tarjeta: null, otro: null });
  };

  // Cobro directo / Aprobación desde Caja -> sincronizado instantáneamente con Portal & Cobros
  const openQuickPayDialog = (item) => {
    setQuickPayItem(item);
    setQuickPayMetodo(item.estado === "por_aprobar" ? "transferencia" : (item.metodo || "transferencia"));
    setQuickPayRef(item.referencia || "");
    setQuickPayReceiptPdf(true);
  };

  const handleConfirmQuickPay = async () => {
    if (!quickPayItem || saving) return;
    setSaving(true);
    try {
      const hoy = toLocalYmd(new Date());
      const who = db.usuario?.name || db.usuario?.email || "Administrador";
      const refClean = quickPayRef.trim();

      // 1. Si tiene Enlace de Cobro vinculado -> aprobarlo en Portal & Cobros
      if (quickPayItem.rawEnlace) {
        const pl = quickPayItem.rawEnlace;
        const updatedLink = {
          ...pl,
          estado: "aprobado",
          fecha_aprobacion: hoy,
          aprobado_por: who,
          metodo_pago: quickPayMetodo,
          comprobante_referencia: refClean || pl.comprobante_referencia || "",
          motivo_rechazo: ""
        };
        const res = await guardarEnSupa("enlaces_cobro", updatedLink);
        if (res?.error) throw new Error(res.error.message || "Error al aprobar enlace");

        // Sincronizar Plan de Pago vinculado
        if (pl.plan_pago_id && pl.cuota_id) {
          const targetPlan = quickPayItem.rawPlan || (db.planes_pago || []).find(p => p.id === pl.plan_pago_id);
          if (targetPlan) {
            const nextCuotas = (targetPlan.cuotas || []).map(c =>
              c.id === pl.cuota_id
                ? { ...c, estado: "pagada", fecha_pago: hoy, metodo_pago: quickPayMetodo, referencia: refClean || c.referencia || "", registrado_por: who }
                : c
            );
            await guardarEnSupa("planes_pago", { ...targetPlan, cuotas: nextCuotas });
          }
        }

        // Sincronizar Cobro Recurrente vinculado
        if (pl.cobro_recurrente_id) {
          const cb = (db.cobros_recurrentes || []).find(x => x.id === pl.cobro_recurrente_id);
          if (cb) {
            const nextDate = addMonthsToYmd(cb.proximo_cobro, FREQ_MONTHS[cb.frecuencia] || 1);
            await guardarEnSupa("cobros_recurrentes", {
              ...cb,
              ultimo_pago: hoy,
              proximo_cobro: nextDate,
              historial_pagos: [
                { fecha: hoy, monto: round2(pl.monto || cb.monto), metodo_pago: quickPayMetodo, referencia: refClean || pl.comprobante_referencia || "", registrado_por: who },
                ...(cb.historial_pagos || [])
              ]
            });
          }
        }
      } else if (quickPayItem.rawPlan && quickPayItem.rawCuota) {
        // 2. Cuota de Plan de Pagos sin enlace o independiente
        const targetPlan = quickPayItem.rawPlan;
        const targetCuota = quickPayItem.rawCuota;
        const nextCuotas = (targetPlan.cuotas || []).map(c =>
          c.id === targetCuota.id
            ? { ...c, estado: "pagada", fecha_pago: hoy, metodo_pago: quickPayMetodo, referencia: refClean || c.referencia || "", registrado_por: who }
            : c
        );
        const res = await guardarEnSupa("planes_pago", { ...targetPlan, cuotas: nextCuotas });
        if (res?.error) throw new Error(res.error.message || "Error al actualizar cuota");

        if (targetCuota.enlace_cobro_id) {
          const linkObj = (db.enlaces_cobro || []).find(l => l.id === targetCuota.enlace_cobro_id);
          if (linkObj && linkObj.estado !== "aprobado") {
            await guardarEnSupa("enlaces_cobro", {
              ...linkObj,
              estado: "aprobado",
              fecha_aprobacion: hoy,
              aprobado_por: who,
              metodo_pago: quickPayMetodo,
              comprobante_referencia: refClean || linkObj.comprobante_referencia || ""
            });
          }
        }
      } else if (quickPayItem.rawCobro) {
        // 3. Cobro recurrente directo
        const cb = quickPayItem.rawCobro;
        const nextDate = addMonthsToYmd(cb.proximo_cobro, FREQ_MONTHS[cb.frecuencia] || 1);
        const res = await guardarEnSupa("cobros_recurrentes", {
          ...cb,
          ultimo_pago: hoy,
          proximo_cobro: nextDate,
          historial_pagos: [
            { fecha: hoy, monto: round2(cb.monto), metodo_pago: quickPayMetodo, referencia: refClean, registrado_por: who },
            ...(cb.historial_pagos || [])
          ]
        });
        if (res?.error) throw new Error(res.error.message || "Error al registrar mensualidad");
      } else if (quickPayItem.rawFactura) {
        // 4. Factura pendiente
        const fac = quickPayItem.rawFactura;
        const res = await guardarEnSupa("facturas", {
          ...fac,
          estado: "pagada",
          fecha_pago: hoy,
          metodo_pago: METHOD_META[quickPayMetodo]?.label || quickPayMetodo
        });
        if (res?.error) throw new Error(res.error.message || "Error al marcar factura pagada");
      }

      if (quickPayReceiptPdf) {
        downloadPaymentReceiptPdf({
          empresa: empresaNombre,
          numero: `REC-${uid().slice(-6).toUpperCase()}`,
          fecha: hoy,
          clienteNombre: quickPayItem.clienteNombre,
          clienteEmail: quickPayItem.clienteEmail,
          clienteTelefono: quickPayItem.clienteTelefono,
          concepto: quickPayItem.concepto,
          monto: quickPayItem.monto,
          metodoPago: METHOD_META[quickPayMetodo]?.label || quickPayMetodo,
          notas: refClean ? `Referencia: ${refClean}` : "Cobro registrado y cuadrado en Caja.",
          recibidoPor: who
        });
      }

      sileo.success(`Cobro de ${fmtUsd(quickPayItem.monto)} registrado en Caja y Portal & Cobros`);
      setQuickPayItem(null);
    } catch (e) {
      sileo.error(e?.message || "No se pudo registrar el cobro");
    } finally {
      setSaving(false);
    }
  };

  // Abrir Modal de Apertura
  const openShiftDialog = () => {
    const suggestedCash = lastClosedSession ? round2(lastClosedSession.contado_efectivo || 0) : 0;
    setOpenForm({
      caja_nombre: lastClosedSession?.caja_nombre || "Caja Principal",
      saldo_inicial_efectivo: suggestedCash > 0 ? suggestedCash.toFixed(2) : "0",
      saldo_inicial_banco: "0",
      observaciones_apertura: ""
    });
    setShowOpenModal(true);
  };

  const handleOpenShift = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const newSession = {
        id: "cjs_" + uid(),
        codigo: buildSessionCode(),
        caja_nombre: (openForm.caja_nombre || "Caja Principal").trim(),
        estado: "abierta",
        fecha_apertura: nowIso,
        abierto_por: db.usuario?.name || db.usuario?.email || "Responsable",
        abierto_por_id: db.usuario?.id || "",
        saldo_inicial_efectivo: round2(Math.max(0, Number(openForm.saldo_inicial_efectivo) || 0)),
        saldo_inicial_banco: round2(Math.max(0, Number(openForm.saldo_inicial_banco) || 0)),
        observaciones_apertura: (openForm.observaciones_apertura || "").trim(),
        creado: nowIso
      };
      const res = await guardarEnSupa("caja_sesiones", newSession);
      if (res?.error) throw new Error(res.error.message || "Error al abrir caja");
      setShowOpenModal(false);
      setPeriodMode("turno");
      handleResetArqueo();
      sileo.success(`Caja abierta (${newSession.codigo})`);
    } catch (e) {
      sileo.error(e?.message || "No se pudo abrir la caja");
    } finally {
      setSaving(false);
    }
  };

  // Abrir Modal de Movimiento Manual
  const openMovDialog = (defaultTipo = "ingreso") => {
    const cats = defaultTipo === "egreso" ? CAT_EGRESO : defaultTipo === "retiro_banco" ? CAT_DEPOSITO : CAT_INGRESO;
    setMovForm({
      tipo: defaultTipo,
      metodo: "efectivo",
      categoria: cats[0],
      concepto: "",
      tercero: "",
      referencia: "",
      monto: "",
      fecha: nowLocalInput()
    });
    setShowMovModal(true);
  };

  const handleSaveMovimiento = async () => {
    if (saving) return;
    const monto = round2(Number(movForm.monto));
    if (!monto || monto <= 0) {
      sileo.error("Ingresa un monto válido mayor a 0");
      return;
    }
    const concepto = (movForm.concepto || "").trim() || movForm.categoria || "Movimiento de caja";
    setSaving(true);
    try {
      const fechaIso = movForm.fecha ? new Date(movForm.fecha).toISOString() : new Date().toISOString();
      const row = {
        id: "cjm_" + uid(),
        sesion_id: openSession?.id || null,
        tipo: movForm.tipo,
        metodo: movForm.tipo === "retiro_banco" ? "efectivo" : movForm.metodo,
        categoria: movForm.categoria || "",
        concepto,
        tercero: (movForm.tercero || "").trim(),
        referencia: (movForm.referencia || "").trim(),
        monto,
        fecha: fechaIso,
        usuario_nombre: db.usuario?.name || db.usuario?.email || "Cajero",
        usuario_id: db.usuario?.id || "",
        creado: new Date().toISOString()
      };
      const res = await guardarEnSupa("caja_movimientos", row);
      if (res?.error) throw new Error(res.error.message || "Error al guardar movimiento");
      setShowMovModal(false);
      sileo.success(
        row.tipo === "retiro_banco"
          ? `Depósito a banco registrado (${fmtUsd(monto)})`
          : row.tipo === "egreso"
          ? `Egreso registrado (${fmtUsd(monto)})`
          : `Ingreso registrado (${fmtUsd(monto)})`
      );
    } catch (e) {
      sileo.error(e?.message || "No se pudo registrar el movimiento");
    } finally {
      setSaving(false);
    }
  };

  // Cerrar Turno o Guardar Corte Oficial
  const handleConfirmCloseOrSnapshot = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const isClosingOpen = Boolean(openSession && effectiveMode === "turno");
      const baseCode = isClosingOpen ? (openSession.codigo || buildSessionCode()) : buildSessionCode();

      const lightweightMovs = reconciliation.movimientos.slice(0, 120).map(m => ({
        origen: m.origen,
        concepto: m.concepto,
        tercero: m.tercero,
        referencia: m.referencia,
        metodo: m.metodo,
        tipo: m.tipo,
        monto: m.monto,
        fecha: m.fecha
      }));

      const portfolioSnap = {
        totalCuotasYVentas: portfolio.totalCuotasYVentas,
        totalCobrado: portfolio.totalCobrado,
        totalPorCobrar: portfolio.totalPorCobrar,
        totalEgresos: portfolio.totalEgresos,
        gananciaNetaActual: portfolio.gananciaNetaActual,
        gananciaNetaProyectada: portfolio.gananciaNetaProyectada,
        porcentajeCobrado: portfolio.porcentajeCobrado,
        cuotasPagadasCount: portfolio.cuotasPagadasCount,
        cuotasPendientesCount: portfolio.cuotasPendientesCount,
        cuotasTotalesCount: portfolio.cuotasTotalesCount
      };

      const savedSession = {
        ...(isClosingOpen ? openSession : {
          id: "cjs_" + uid(),
          codigo: baseCode,
          caja_nombre: "Corte Automático",
          fecha_apertura: windowOptions.desdeYmd ? `${windowOptions.desdeYmd}T00:00:00` : nowIso,
          abierto_por: db.usuario?.name || db.usuario?.email || "Responsable",
          abierto_por_id: db.usuario?.id || "",
          saldo_inicial_efectivo: reconciliation.byMethod.efectivo.inicial,
          saldo_inicial_banco: reconciliation.byMethod.transferencia.inicial,
          creado: nowIso
        }),
        estado: "cerrada",
        periodo_label: periodoLabel,
        fecha_cierre: nowIso,
        cerrado_por: db.usuario?.name || db.usuario?.email || "Responsable",
        cerrado_por_id: db.usuario?.id || "",
        esperado_efectivo: reconciliation.byMethod.efectivo.esperado,
        esperado_transferencia: reconciliation.byMethod.transferencia.esperado,
        esperado_tarjeta: reconciliation.byMethod.tarjeta.esperado,
        esperado_otro: reconciliation.byMethod.otro.esperado,
        esperado_total: reconciliation.esperadoTotal,
        contado_efectivo: contadoEfectivo,
        contado_transferencia: contadoTransferencia,
        contado_tarjeta: contadoTarjeta,
        contado_otro: contadoOtro,
        contado_total: variance.contadoTotal,
        diferencia_efectivo: variance.difEfectivo,
        diferencia_transferencia: variance.difTransferencia,
        diferencia_tarjeta: variance.difTarjeta,
        diferencia_otro: variance.difOtro,
        diferencia_total: variance.difTotal,
        estado_cuadre: variance.estado,
        total_ingresos: reconciliation.totalIngresos,
        total_egresos: reconciliation.totalEgresos,
        total_traspasos_banco: reconciliation.totalTraspasosBanco,
        movimientos_count: reconciliation.movimientos.length,
        denominaciones: cashMode === "denominaciones" ? denoms : {},
        observaciones: cierreNotas.trim(),
        portfolio_snapshot: portfolioSnap,
        resumen_snapshot: {
          byMethod: reconciliation.byMethod,
          saldoInicialTotal: reconciliation.saldoInicialTotal,
          totalIngresos: reconciliation.totalIngresos,
          totalEgresos: reconciliation.totalEgresos,
          esperadoTotal: reconciliation.esperadoTotal,
          movimientos: lightweightMovs
        }
      };

      const res = await guardarEnSupa("caja_sesiones", savedSession);
      if (res?.error) throw new Error(res.error.message || "Error al guardar el cierre");

      setShowCloseConfirm(false);
      setCierreNotas("");
      handleResetArqueo();
      if (isClosingOpen) setPeriodMode("todo");

      sileo.success(
        isClosingOpen
          ? `Caja cerrada (${savedSession.codigo}) — ${variance.estado === "cuadrado" ? "Cuadre exacto" : fmtSignedUsd(variance.difTotal)}`
          : `Corte de caja guardado (${savedSession.codigo})`
      );

      if (autoPdfOnClose) {
        await downloadCajaClosePdf({
          sesion: savedSession,
          reconciliation,
          variance: { ...variance, contadoEfectivo, contadoTransferencia, contadoTarjeta, contadoOtro },
          portfolio: portfolioSnap,
          denominations: cashMode === "denominaciones" ? denoms : {},
          empresa: empresaNombre,
          periodoLabel
        });
      }
    } catch (e) {
      sileo.error(e?.message || "No se pudo completar el cierre de caja");
    } finally {
      setSaving(false);
    }
  };

  // Exportar Acta PDF en vivo
  const handleDownloadLivePdf = async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      await downloadCajaClosePdf({
        sesion: effectiveMode === "turno" ? openSession : null,
        reconciliation,
        variance: { ...variance, contadoEfectivo, contadoTransferencia, contadoTarjeta, contadoOtro },
        portfolio,
        denominations: cashMode === "denominaciones" ? denoms : {},
        empresa: empresaNombre,
        periodoLabel
      });
      sileo.success("Acta de cuadre de caja descargada en PDF");
    } catch {
      sileo.error("No se pudo generar el PDF");
    } finally {
      setExportingPdf(false);
    }
  };

  // Exportar Acta PDF de una sesión cerrada del Historial
  const handleDownloadHistoryPdf = async (ses) => {
    if (!ses) return;
    try {
      const snap = ses.resumen_snapshot;
      const rec = snap?.byMethod ? snap : buildAutomaticCashReconciliation(db, {
        startIso: ses.fecha_apertura,
        endIso: ses.fecha_cierre,
        sesionId: ses.id,
        saldoInicialEfectivo: Number(ses.saldo_inicial_efectivo) || 0,
        saldoInicialBanco: Number(ses.saldo_inicial_banco) || 0
      });
      await downloadCajaClosePdf({
        sesion: ses,
        reconciliation: rec,
        variance: {
          difTotal: ses.diferencia_total,
          contadoEfectivo: ses.contado_efectivo,
          contadoTransferencia: ses.contado_transferencia,
          contadoTarjeta: ses.contado_tarjeta,
          contadoOtro: ses.contado_otro
        },
        portfolio: ses.portfolio_snapshot || null,
        denominations: ses.denominaciones || {},
        empresa: empresaNombre,
        periodoLabel: ses.periodo_label || `${fmtDateTime(ses.fecha_apertura)} — ${fmtDateTime(ses.fecha_cierre)}`
      });
      sileo.success(`Acta ${ses.codigo || ""} descargada`);
    } catch {
      sileo.error("Error al generar el PDF del cierre");
    }
  };

  // Exportar Excel (.xlsx) completo del cuadre + cartera de cuotas Portal & Cobros
  const handleExportExcel = () => {
    try {
      const wb = XLSX.utils.book_new();
      const bm = reconciliation.byMethod;
      const contMap = {
        efectivo: contadoEfectivo,
        transferencia: contadoTransferencia,
        tarjeta: contadoTarjeta,
        otro: contadoOtro
      };

      const summaryRows = ["efectivo", "transferencia", "tarjeta", "otro"].map(k => {
        const b = bm[k];
        const contado = contMap[k];
        return {
          Canal: METHOD_META[k].label,
          "Saldo Inicial (USD)": b.inicial,
          "Ingresos (USD)": b.ingresos,
          "Egresos (USD)": b.egresos,
          "Traspasos Banco (USD)": b.traspasos,
          "Esperado Sistema (USD)": b.esperado,
          "Contado Real (USD)": contado,
          "Diferencia (USD)": round2(contado - b.esperado)
        };
      });
      summaryRows.push({
        Canal: "TOTAL CONSOLIDADO",
        "Saldo Inicial (USD)": reconciliation.saldoInicialTotal,
        "Ingresos (USD)": reconciliation.totalIngresos,
        "Egresos (USD)": reconciliation.totalEgresos,
        "Traspasos Banco (USD)": 0,
        "Esperado Sistema (USD)": reconciliation.esperadoTotal,
        "Contado Real (USD)": variance.contadoTotal,
        "Diferencia (USD)": variance.difTotal
      });

      const ws1 = XLSX.utils.json_to_sheet(summaryRows);
      ws1["!cols"] = [
        { wch: 24 }, { wch: 18 }, { wch: 16 }, { wch: 16 },
        { wch: 20 }, { wch: 20 }, { wch: 18 }, { wch: 16 }
      ];
      XLSX.utils.book_append_sheet(wb, ws1, "Cuadre por Canal");

      const gananciaRows = [
        { Indicador: "Total Esperado con Todas las Cuotas", Cantidad: `${portfolio.cuotasTotalesCount} cuotas/cobros`, "Monto (USD)": portfolio.totalCuotasYVentas },
        { Indicador: "Ya Cobrado (Cuotas Canceladas)", Cantidad: `${portfolio.cuotasPagadasCount} pagadas (${portfolio.porcentajeCobrado}%)`, "Monto (USD)": portfolio.totalCobrado },
        { Indicador: "Pendiente por Cobrar", Cantidad: `${portfolio.cuotasPendientesCount} pendientes`, "Monto (USD)": portfolio.totalPorCobrar },
        { Indicador: "Comprobantes por Aprobar", Cantidad: `${portfolio.porAprobarCount} en revisión`, "Monto (USD)": portfolio.enRevisionMonto },
        { Indicador: "Cuotas Vencidas", Cantidad: `${portfolio.vencidoCount} vencidas`, "Monto (USD)": portfolio.vencidoMonto },
        { Indicador: "Gastos y Egresos Totales", Cantidad: "Finanzas + Comisiones + Caja", "Monto (USD)": portfolio.totalEgresos },
        { Indicador: "Ganancia Neta Actual (Con Cuotas Canceladas)", Cantidad: "Cobrado - Egresos", "Monto (USD)": portfolio.gananciaNetaActual },
        { Indicador: "Ganancia Neta Proyectada (Todas las Cuotas)", Cantidad: "Total cuotas - Egresos", "Monto (USD)": portfolio.gananciaNetaProyectada }
      ];
      const wsGan = XLSX.utils.json_to_sheet(gananciaRows);
      wsGan["!cols"] = [{ wch: 42 }, { wch: 28 }, { wch: 16 }];
      XLSX.utils.book_append_sheet(wb, wsGan, "Ganancias y Cuotas");

      const cuotaRows = portfolio.items.map(it => ({
        Cliente: it.clienteNombre,
        Origen: it.source,
        Concepto: it.concepto,
        Estado: it.pagado ? "Pagada / Cancelada" : it.estado === "por_aprobar" ? "Comprobante por aprobar" : it.estado === "vencida" ? "Vencida" : "Pendiente",
        "Monto (USD)": it.monto,
        "Fecha Pago": it.fechaPago ? fmtDateShort(it.fechaPago) : "",
        "Fecha Vencimiento": it.fechaVencimiento ? fmtDateShort(it.fechaVencimiento) : "",
        Canal: METHOD_META[it.metodo]?.label || it.metodo,
        Referencia: it.referencia || ""
      }));
      const wsCuotas = XLSX.utils.json_to_sheet(cuotaRows.length > 0 ? cuotaRows : [{ Estado: "Sin cuotas registradas" }]);
      wsCuotas["!cols"] = [
        { wch: 24 }, { wch: 16 }, { wch: 38 }, { wch: 22 },
        { wch: 14 }, { wch: 14 }, { wch: 16 }, { wch: 20 }, { wch: 16 }
      ];
      XLSX.utils.book_append_sheet(wb, wsCuotas, "Detalle Cuotas Portal");

      const denomRows = USD_DENOMINATIONS
        .map(d => ({
          Denominación: d.label,
          Tipo: d.tipo === "billete" ? "Billete" : "Moneda",
          "Valor Unitario": d.valor,
          Cantidad: Number(denoms[d.key]) || 0,
          "Subtotal (USD)": round2((Number(denoms[d.key]) || 0) * d.valor)
        }))
        .filter(r => r.Cantidad > 0);
      if (denomRows.length > 0) {
        const ws2 = XLSX.utils.json_to_sheet(denomRows);
        ws2["!cols"] = [{ wch: 18 }, { wch: 12 }, { wch: 16 }, { wch: 12 }, { wch: 16 }];
        XLSX.utils.book_append_sheet(wb, ws2, "Arqueo Billetes USD");
      }

      const movRows = reconciliation.movimientos.map(m => ({
        Fecha: fmtDateTime(m.fecha),
        Origen: m.origen,
        Fuente: m.automatico ? "Automático CRM" : "Manual Caja",
        Tipo: m.tipo === "egreso" ? "Egreso" : m.tipo === "retiro_banco" ? "Depósito a Banco" : "Ingreso",
        Canal: METHOD_META[m.metodo]?.label || m.metodo,
        Concepto: m.concepto,
        "Cliente / Tercero": m.tercero || "",
        Referencia: m.referencia || "",
        Responsable: m.usuario || "",
        "Importe (USD)": m.tipo === "egreso" ? -m.monto : m.monto
      }));
      const ws3 = XLSX.utils.json_to_sheet(movRows.length > 0 ? movRows : [{ Estado: "Sin movimientos en el período" }]);
      ws3["!cols"] = [
        { wch: 20 }, { wch: 18 }, { wch: 16 }, { wch: 16 }, { wch: 22 },
        { wch: 36 }, { wch: 22 }, { wch: 16 }, { wch: 18 }, { wch: 15 }
      ];
      XLSX.utils.book_append_sheet(wb, ws3, "Movimientos");

      const code = (effectiveMode === "turno" && openSession?.codigo) ? openSession.codigo : toLocalYmd(new Date());
      XLSX.writeFile(wb, `Cuadre_Caja_${code}.xlsx`);
      sileo.success("Excel de cuadre de caja y cuotas descargado");
    } catch {
      sileo.error("No se pudo exportar el archivo Excel");
    }
  };

  // Eliminar movimiento manual o sesión cerrada (admin)
  const handleConfirmDelete = async () => {
    if (!deleteTarget || saving) return;
    setSaving(true);
    try {
      if (deleteTarget.kind === "mov") {
        await eliminarDeSupa("caja_movimientos", deleteTarget.item.rawId || deleteTarget.item.id);
        sileo.success("Movimiento eliminado de caja");
      } else if (deleteTarget.kind === "sesion") {
        await eliminarDeSupa("caja_sesiones", deleteTarget.item.id);
        if (viewSession?.id === deleteTarget.item.id) setViewSession(null);
        sileo.success("Registro de cierre eliminado");
      }
      setDeleteTarget(null);
    } catch {
      sileo.error("No se pudo eliminar el registro");
    } finally {
      setSaving(false);
    }
  };

  // Estilos semáforo de Cuadre
  const varianceUi = variance.estado === "cuadrado"
    ? { label: "CUADRE EXACTO", color: T.green, bg: T.greenS, desc: "Todo coincide al centavo con el sistema." }
    : variance.estado === "sobrante"
    ? { label: "SOBRANTE EN CAJA", color: T.amber, bg: T.amberS, desc: `Hay ${fmtUsd(variance.difTotal)} por encima de lo esperado.` }
    : { label: "FALTANTE EN CAJA", color: T.red, bg: T.redS, desc: `Faltan ${fmtUsd(Math.abs(variance.difTotal))} para igualar el esperado.` };

  const statusPill = (estado, dif) => {
    const v = round2(dif);
    if (estado === "cuadrado" || Math.abs(v) < 0.005) {
      return { text: "Cuadre Exacto", color: T.green, bg: T.greenS };
    }
    if (v > 0) return { text: `Sobrante ${fmtSignedUsd(v)}`, color: T.amber, bg: T.amberS };
    return { text: `Faltante ${fmtSignedUsd(v)}`, color: T.red, bg: T.redS };
  };

  const cuotaStatusUi = (st) => {
    if (st === "pagada") return { label: "Pagada / Cancelada", color: T.green, bg: T.greenS };
    if (st === "por_aprobar") return { label: "Comprobante por aprobar", color: T.amber, bg: T.amberS };
    if (st === "vencida") return { label: "Vencida", color: T.red, bg: T.redS };
    return { label: "Pendiente", color: T.whiteDim, bg: T.bg2 };
  };

  const tabItems = [
    { id: "cuadre", label: "Cuadre Automático", icon: "wallet", count: null },
    { id: "cuotas", label: "Cuotas & Abonos", icon: "layers", count: portfolio.cuotasTotalesCount },
    { id: "movimientos", label: "Movimientos", icon: "list", count: reconciliation.movimientos.length },
    { id: "historial", label: "Historial de Cierres", icon: "history", count: closedSessions.length }
  ];

  const periodPills = [
    ...(openSession ? [{ id: "turno", label: "Turno Abierto" }] : []),
    { id: "todo", label: "Todo (Acumulado)" },
    { id: "hoy", label: "Hoy" },
    { id: "ayer", label: "Ayer" },
    { id: "semana", label: "7 días" },
    { id: "mes", label: "Este mes" },
    { id: "rango", label: "Rango" }
  ];

  const channelKeys = ["efectivo", "transferencia", "tarjeta", "otro"];

  return (
    <div style={{ width: "100%", maxWidth: "100%", overflowX: "hidden", boxSizing: "border-box" }}>
      {/* ENCABEZADO CORPORATIVO */}
      <EncabezadoSeccion
        title="Caja y Cuadre Automático"
        sub={
          openSession
            ? `Caja abierta (${openSession.codigo}) · ${openSession.caja_nombre} · Responsable: ${openSession.abierto_por}`
            : "Unida en tiempo real con Portal & Cobros: todos los pagos, abonos, cuotas canceladas y ganancias proyectadas"
        }
        actions={
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", width: isMobile ? "100%" : "auto" }}>
            <Btn variant="secundario" size="sm" onClick={() => openMovDialog("ingreso")} style={{ flex: isMobile ? "1 1 46%" : undefined, justifyContent: "center" }}>
              <Ico k="plus" size={14} /> Movimiento
            </Btn>
            {!openSession ? (
              <Btn size="sm" onClick={openShiftDialog} style={{ flex: isMobile ? "1 1 46%" : undefined, justifyContent: "center" }}>
                <Ico k="lock" size={14} /> Abrir Caja
              </Btn>
            ) : (
              <Btn size="sm" onClick={() => setShowCloseConfirm(true)} style={{ flex: isMobile ? "1 1 46%" : undefined, justifyContent: "center" }}>
                <Ico k="check-circle" size={14} /> Cerrar Caja
              </Btn>
            )}
            <Btn variant="secundario" size="sm" onClick={handleDownloadLivePdf} disabled={exportingPdf} style={{ flex: isMobile ? "1 1 46%" : undefined, justifyContent: "center" }}>
              <Ico k="download" size={14} /> {exportingPdf ? "PDF..." : "Acta PDF"}
            </Btn>
            <Btn variant="secundario" size="sm" onClick={handleExportExcel} style={{ flex: isMobile ? "1 1 46%" : undefined, justifyContent: "center" }}>
              <Ico k="file" size={14} /> Excel
            </Btn>
          </div>
        }
      />

      {/* BARRA DE PESTAÑAS HORIZONTAL */}
      <div style={{
        display: "flex",
        gap: 4,
        borderBottom: `1px solid ${T.border}`,
        marginBottom: 18,
        overflowX: "auto",
        WebkitOverflowScrolling: "touch",
        scrollbarWidth: "none"
      }}>
        {tabItems.map(it => {
          const active = tab === it.id;
          return (
            <button
              key={it.id}
              type="button"
              onClick={() => setTab(it.id)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                padding: isMobile ? "10px 12px" : "10px 16px",
                background: "transparent",
                border: "none",
                borderBottom: active ? `2px solid ${T.white}` : "2px solid transparent",
                color: active ? T.white : T.whiteDim,
                fontSize: isMobile ? 12.5 : 13,
                fontWeight: active ? 700 : 500,
                cursor: "pointer",
                whiteSpace: "nowrap",
                flexShrink: 0,
                fontFamily: "inherit",
                transition: "color .15s"
              }}
            >
              <Ico k={it.icon} size={14} />
              <span>{it.label}</span>
              {it.count !== null && (
                <span style={{
                  fontSize: 11,
                  fontWeight: 700,
                  padding: "1px 6px",
                  borderRadius: 99,
                  background: active ? T.teal : T.bg2,
                  color: active ? T.btnText : T.whiteDim
                }}>
                  {it.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ====================================================================
          BLOQUE MAESTRO CONECTADO CON PORTAL & COBROS (GANANCIAS Y CUOTAS)
          Visible en Cuadre Automático y Cuotas & Abonos
      ==================================================================== */}
      {(tab === "cuadre" || tab === "cuotas") && (
        <div style={{
          background: T.bg1,
          border: `1px solid ${T.borderHi}`,
          borderRadius: 12,
          padding: isMobile ? 14 : 18,
          marginBottom: 16,
          display: "flex",
          flexDirection: "column",
          gap: 14
        }}>
          <div style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: isMobile ? "flex-start" : "center",
            flexDirection: isMobile ? "column" : "row",
            gap: 10
          }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontSize: 14.5, fontWeight: 800, color: T.white, letterSpacing: "-.01em" }}>
                  Ganancias y Cuotas · Portal & Cobros
                </span>
                <span style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "2px 8px",
                  borderRadius: 99,
                  fontSize: 10.5,
                  fontWeight: 700,
                  background: T.greenS,
                  color: T.green
                }}>
                  <span style={{ width: 6, height: 6, borderRadius: "50%", background: T.green }} />
                  Sincronizado en vivo
                </span>
              </div>
              <div style={{ fontSize: 12, color: T.whiteDim, marginTop: 2 }}>
                Consolidado automático de todos los pagos, abonos, cuotas canceladas y saldo por cobrar
              </div>
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", width: isMobile ? "100%" : "auto" }}>
              {tab !== "cuotas" && (
                <Btn variant="secundario" size="sm" onClick={() => setTab("cuotas")} style={{ flex: isMobile ? 1 : undefined, justifyContent: "center" }}>
                  <Ico k="layers" size={13} /> Ver Cuotas ({portfolio.cuotasTotalesCount})
                </Btn>
              )}
              {setModulo && (
                <Btn variant="secundario" size="sm" onClick={() => setModulo("portal_clientes")} style={{ flex: isMobile ? 1 : undefined, justifyContent: "center" }}>
                  <Ico k="link" size={13} /> Ir a Portal & Cobros
                </Btn>
              )}
            </div>
          </div>

          {/* 4 TARJETAS DE GANANCIA REAL VS. PROYECTADA */}
          <div style={{
            display: "grid",
            gridTemplateColumns: isMobile ? "repeat(2, minmax(0, 1fr))" : "repeat(4, minmax(0, 1fr))",
            gap: isMobile ? 9 : 12
          }}>
            <div style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 9, padding: isMobile ? "11px 11px" : "13px 14px", minWidth: 0 }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em" }}>
                Total con Todas las Cuotas
              </div>
              <div style={{ fontSize: isMobile ? 17 : 21, fontWeight: 800, color: T.white, marginTop: 5, fontVariantNumeric: "tabular-nums" }}>
                {fmtUsd(portfolio.totalCuotasYVentas)}
              </div>
              <div style={{ fontSize: 11, color: T.whiteDim, marginTop: 4 }}>
                Ganancia neta proyectada: <strong style={{ color: T.white }}>{fmtUsd(portfolio.gananciaNetaProyectada)}</strong>
              </div>
            </div>

            <div style={{ background: T.greenS, border: `1px solid ${T.border}`, borderLeft: `3px solid ${T.green}`, borderRadius: 9, padding: isMobile ? "11px 11px" : "13px 14px", minWidth: 0 }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: T.green, textTransform: "uppercase", letterSpacing: ".05em" }}>
                Ya Cobrado (Canceladas)
              </div>
              <div style={{ fontSize: isMobile ? 17 : 21, fontWeight: 800, color: T.green, marginTop: 5, fontVariantNumeric: "tabular-nums" }}>
                {fmtUsd(portfolio.totalCobrado)}
              </div>
              <div style={{ fontSize: 11, color: T.whiteOff, marginTop: 4 }}>
                {portfolio.cuotasPagadasCount} {portfolio.cuotasPagadasCount === 1 ? "pago/cuota cancelada" : "pagos/cuotas canceladas"}
              </div>
            </div>

            <div style={{ background: T.amberS, border: `1px solid ${T.border}`, borderLeft: `3px solid ${T.amber}`, borderRadius: 9, padding: isMobile ? "11px 11px" : "13px 14px", minWidth: 0 }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: T.amber, textTransform: "uppercase", letterSpacing: ".05em" }}>
                Por Cobrar (Pendientes)
              </div>
              <div style={{ fontSize: isMobile ? 17 : 21, fontWeight: 800, color: T.amber, marginTop: 5, fontVariantNumeric: "tabular-nums" }}>
                {fmtUsd(portfolio.totalPorCobrar)}
              </div>
              <div style={{ fontSize: 11, color: T.whiteOff, marginTop: 4 }}>
                {portfolio.cuotasPendientesCount} pendientes
                {portfolio.porAprobarCount > 0 ? ` · ${portfolio.porAprobarCount} por aprobar` : ""}
                {portfolio.vencidoCount > 0 ? ` · ${portfolio.vencidoCount} venc.` : ""}
              </div>
            </div>

            <div style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 9, padding: isMobile ? "11px 11px" : "13px 14px", minWidth: 0 }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em" }}>
                Ganancia Neta Hoy en Caja
              </div>
              <div style={{
                fontSize: isMobile ? 17 : 21,
                fontWeight: 800,
                color: portfolio.gananciaNetaActual >= 0 ? T.white : T.red,
                marginTop: 5,
                fontVariantNumeric: "tabular-nums"
              }}>
                {fmtUsd(portfolio.gananciaNetaActual)}
              </div>
              <div style={{ fontSize: 11, color: T.whiteDim, marginTop: 4 }}>
                Egresos / gastos: <strong style={{ color: portfolio.totalEgresos > 0 ? T.red : T.whiteOff }}>{fmtUsd(portfolio.totalEgresos)}</strong>
              </div>
            </div>
          </div>

          {/* BARRA DE PROGRESO DE RECAUDACIÓN */}
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 12, marginBottom: 6 }}>
              <span style={{ fontWeight: 700, color: T.white }}>
                Avance de cobro: <span style={{ color: T.green }}>{portfolio.porcentajeCobrado}% recaudado</span>
              </span>
              <span style={{ color: T.whiteDim, fontVariantNumeric: "tabular-nums" }}>
                <strong style={{ color: T.green }}>{fmtUsd(portfolio.totalCobrado)}</strong> de <strong style={{ color: T.white }}>{fmtUsd(portfolio.totalCuotasYVentas)}</strong>
                {portfolio.totalPorCobrar > 0 ? ` · Faltan ${fmtUsd(portfolio.totalPorCobrar)}` : " · Cartera 100% cobrada"}
              </span>
            </div>
            <div style={{ height: 8, borderRadius: 99, background: T.bg3, overflow: "hidden", width: "100%" }}>
              <div style={{
                height: "100%",
                width: `${portfolio.porcentajeCobrado}%`,
                background: T.green,
                borderRadius: 99,
                transition: "width .3s ease"
              }} />
            </div>
          </div>
        </div>
      )}

      {/* SELECTOR DE PERÍODO + ESTADO DE TURNO (visible en Cuadre y Movimientos) */}
      {(tab === "cuadre" || tab === "movimientos") && (
        <div style={{
          display: "flex",
          flexDirection: isMobile ? "column" : "row",
          alignItems: isMobile ? "stretch" : "center",
          justifyContent: "space-between",
          gap: 10,
          marginBottom: 16,
          padding: isMobile ? "10px 12px" : "10px 14px",
          background: T.bg1,
          border: `1px solid ${T.border}`,
          borderRadius: 10
        }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            {periodPills.map(p => {
              const active = effectiveMode === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPeriodMode(p.id)}
                  style={{
                    padding: "6px 11px",
                    borderRadius: 7,
                    border: `1px solid ${active ? T.teal : T.border}`,
                    background: active ? T.teal : T.bg2,
                    color: active ? T.btnText : T.whiteOff,
                    fontSize: 12,
                    fontWeight: active ? 700 : 500,
                    cursor: "pointer",
                    fontFamily: "inherit",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6
                  }}
                >
                  {p.id === "turno" && (
                    <span style={{ width: 7, height: 7, borderRadius: "50%", background: T.green, display: "inline-block" }} />
                  )}
                  {p.label}
                </button>
              );
            })}
            {effectiveMode === "rango" && (
              <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", width: isMobile ? "100%" : "auto", marginTop: isMobile ? 4 : 0 }}>
                <input
                  type="date"
                  value={customDesde}
                  onChange={e => setCustomDesde(e.target.value)}
                  style={{ padding: "5px 8px", borderRadius: 6, border: `1px solid ${T.border}`, background: T.bg0, color: T.white, fontSize: 12, fontFamily: "inherit", flex: isMobile ? 1 : undefined }}
                />
                <span style={{ fontSize: 12, color: T.whiteDim }}>a</span>
                <input
                  type="date"
                  value={customHasta}
                  onChange={e => setCustomHasta(e.target.value)}
                  style={{ padding: "5px 8px", borderRadius: 6, border: `1px solid ${T.border}`, background: T.bg0, color: T.white, fontSize: 12, fontFamily: "inherit", flex: isMobile ? 1 : undefined }}
                />
              </div>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: isMobile ? "space-between" : "flex-end", gap: 10, fontSize: 12, color: T.whiteDim }}>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{periodoLabel}</span>
            <span style={{
              padding: "3px 9px",
              borderRadius: 99,
              fontSize: 11,
              fontWeight: 700,
              background: openSession ? T.greenS : T.bg2,
              color: openSession ? T.green : T.whiteDim,
              border: `1px solid ${openSession ? T.green : T.border}`,
              flexShrink: 0
            }}>
              {openSession ? "Turno Abierto" : "Cuadre Automático"}
            </span>
          </div>
        </div>
      )}

      {/* ====================================================================
          PESTAÑA 1: CUADRE AUTOMÁTICO EN VIVO
      ==================================================================== */}
      {tab === "cuadre" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* 4 KPI CARDS DEL PERÍODO SELECCIONADO */}
          <div style={{
            display: "grid",
            gridTemplateColumns: isMobile ? "repeat(2, minmax(0, 1fr))" : "repeat(4, minmax(0, 1fr))",
            gap: isMobile ? 10 : 12
          }}>
            {[
              {
                label: "Saldo Inicial",
                value: fmtUsd(reconciliation.saldoInicialTotal),
                sub: `Efec: ${money(reconciliation.byMethod.efectivo.inicial)} · Bco: ${money(reconciliation.byMethod.transferencia.inicial)}`,
                color: T.white
              },
              {
                label: "Ingresos del Período",
                value: fmtUsd(reconciliation.totalIngresos),
                sub: `Auto CRM: ${money(reconciliation.ingresosAutomaticos)} · Manual: ${money(reconciliation.ingresosManuales)}`,
                color: T.green
              },
              {
                label: "Egresos del Período",
                value: fmtUsd(reconciliation.totalEgresos),
                sub: `Gastos CRM: ${money(reconciliation.egresosAutomaticos)} · Caja: ${money(reconciliation.egresosManuales)}`,
                color: T.red
              },
              {
                label: "Esperado en Caja",
                value: fmtUsd(reconciliation.esperadoTotal),
                sub: `Flujo neto: ${fmtSignedUsd(reconciliation.flujoNeto)}`,
                color: T.white,
                highlight: true
              }
            ].map((kpi, idx) => (
              <div
                key={idx}
                style={{
                  background: T.bg1,
                  border: `1px solid ${kpi.highlight ? T.borderHi : T.border}`,
                  borderRadius: 10,
                  padding: isMobile ? "12px 12px" : "14px 16px",
                  minWidth: 0
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 600, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em", marginBottom: 6 }}>
                  {kpi.label}
                </div>
                <div style={{ fontSize: isMobile ? 17 : 21, fontWeight: 800, color: kpi.color, letterSpacing: "-.02em", fontVariantNumeric: "tabular-nums" }}>
                  {kpi.value}
                </div>
                <div style={{ fontSize: 11, color: T.whiteDim, marginTop: 4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {kpi.sub}
                </div>
              </div>
            ))}
          </div>

          {/* TIRA DE ORÍGENES SINCRONIZADOS AUTOMÁTICAMENTE */}
          {originSummary.length > 0 && (
            <div style={{
              background: T.bg1,
              border: `1px solid ${T.border}`,
              borderRadius: 10,
              padding: "10px 14px",
              display: "flex",
              alignItems: "center",
              gap: 8,
              flexWrap: "wrap"
            }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em", marginRight: 4 }}>
                Fuentes consolidadas:
              </span>
              {originSummary.map(o => (
                <button
                  key={o.origen}
                  type="button"
                  onClick={() => { setMovOrigenFilter(o.origen); setTab("movimientos"); }}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "4px 10px",
                    borderRadius: 99,
                    background: T.bg2,
                    border: `1px solid ${T.border}`,
                    color: T.whiteOff,
                    fontSize: 11.5,
                    fontWeight: 600,
                    cursor: "pointer",
                    fontFamily: "inherit"
                  }}
                >
                  <span>{o.origen}</span>
                  <span style={{ color: T.whiteDim }}>({o.count})</span>
                  <span style={{ fontWeight: 700, color: o.total < 0 ? T.red : T.green, fontVariantNumeric: "tabular-nums" }}>
                    {fmtSignedUsd(o.total)}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* CONCILIACIÓN POR CANAL DE PAGO */}
          <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 10, overflow: "hidden" }}>
            <div style={{
              padding: isMobile ? "12px 14px" : "13px 16px",
              borderBottom: `1px solid ${T.border}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              flexWrap: "wrap"
            }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: T.white }}>Conciliación Automática por Canal</div>
                <div style={{ fontSize: 12, color: T.whiteDim }}>
                  Transferencias, cuotas aprobadas, POS y efectivo se cuadran automáticamente
                </div>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <Btn variant="secundario" size="sm" onClick={() => openMovDialog("retiro_banco")}>
                  <Ico k="arrow" size={13} /> Depósito a Banco
                </Btn>
                <Btn variant="secundario" size="sm" onClick={handleEqualizeAll}>
                  <Ico k="check" size={13} /> Auto-cuadrar Todo
                </Btn>
              </div>
            </div>

            {!isMobile ? (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                  <thead>
                    <tr style={{ background: T.bg2, borderBottom: `1px solid ${T.border}` }}>
                      {["Canal de Pago", "Inicial", "Ingresos", "Egresos", "Traspasos", "Esperado Sistema", "Contado Real", "Diferencia"].map((h, i) => (
                        <th key={h} style={{
                          padding: "9px 14px",
                          textAlign: i === 0 ? "left" : "right",
                          fontSize: 11,
                          fontWeight: 700,
                          color: T.whiteDim,
                          textTransform: "uppercase",
                          letterSpacing: ".04em",
                          whiteSpace: "nowrap"
                        }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {channelKeys.map(k => {
                      const b = reconciliation.byMethod[k];
                      const cont = k === "efectivo" ? contadoEfectivo : k === "transferencia" ? contadoTransferencia : k === "tarjeta" ? contadoTarjeta : contadoOtro;
                      const dif = round2(cont - b.esperado);
                      const isAutoChannel = k !== "efectivo" && manualChannels[k] === null;
                      return (
                        <tr key={k} style={{ borderBottom: `1px solid ${T.border}` }}>
                          <td style={{ padding: "11px 14px", fontWeight: 700, color: T.white }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <span>{METHOD_META[k].label}</span>
                              {isAutoChannel && (
                                <span style={{ fontSize: 10, fontWeight: 700, padding: "1px 6px", borderRadius: 4, background: T.greenS, color: T.green }}>AUTO</span>
                              )}
                            </div>
                          </td>
                          <td style={{ padding: "11px 14px", textAlign: "right", color: T.whiteDim, fontVariantNumeric: "tabular-nums" }}>{fmtUsd(b.inicial)}</td>
                          <td style={{ padding: "11px 14px", textAlign: "right", color: b.ingresos > 0 ? T.green : T.whiteDim, fontWeight: b.ingresos > 0 ? 600 : 400, fontVariantNumeric: "tabular-nums" }}>{fmtUsd(b.ingresos)}</td>
                          <td style={{ padding: "11px 14px", textAlign: "right", color: b.egresos > 0 ? T.red : T.whiteDim, fontWeight: b.egresos > 0 ? 600 : 400, fontVariantNumeric: "tabular-nums" }}>{fmtUsd(b.egresos)}</td>
                          <td style={{ padding: "11px 14px", textAlign: "right", color: T.whiteDim, fontVariantNumeric: "tabular-nums" }}>{b.traspasos === 0 ? "—" : fmtSignedUsd(b.traspasos)}</td>
                          <td style={{ padding: "11px 14px", textAlign: "right", fontWeight: 700, color: T.white, fontVariantNumeric: "tabular-nums" }}>{fmtUsd(b.esperado)}</td>
                          <td style={{ padding: "11px 14px", textAlign: "right", fontWeight: 700, color: T.white, fontVariantNumeric: "tabular-nums" }}>{fmtUsd(cont)}</td>
                          <td style={{
                            padding: "11px 14px",
                            textAlign: "right",
                            fontWeight: 800,
                            fontVariantNumeric: "tabular-nums",
                            color: Math.abs(dif) < 0.005 ? T.green : dif > 0 ? T.amber : T.red
                          }}>
                            {fmtSignedUsd(dif)}
                          </td>
                        </tr>
                      );
                    })}
                    <tr style={{ background: T.bg2 }}>
                      <td style={{ padding: "12px 14px", fontWeight: 800, color: T.white }}>TOTAL CONSOLIDADO</td>
                      <td style={{ padding: "12px 14px", textAlign: "right", fontWeight: 700, color: T.white, fontVariantNumeric: "tabular-nums" }}>{fmtUsd(reconciliation.saldoInicialTotal)}</td>
                      <td style={{ padding: "12px 14px", textAlign: "right", fontWeight: 700, color: T.green, fontVariantNumeric: "tabular-nums" }}>{fmtUsd(reconciliation.totalIngresos)}</td>
                      <td style={{ padding: "12px 14px", textAlign: "right", fontWeight: 700, color: T.red, fontVariantNumeric: "tabular-nums" }}>{fmtUsd(reconciliation.totalEgresos)}</td>
                      <td style={{ padding: "12px 14px", textAlign: "right", color: T.whiteDim }}>—</td>
                      <td style={{ padding: "12px 14px", textAlign: "right", fontWeight: 800, color: T.white, fontVariantNumeric: "tabular-nums" }}>{fmtUsd(reconciliation.esperadoTotal)}</td>
                      <td style={{ padding: "12px 14px", textAlign: "right", fontWeight: 800, color: T.white, fontVariantNumeric: "tabular-nums" }}>{fmtUsd(variance.contadoTotal)}</td>
                      <td style={{ padding: "12px 14px", textAlign: "right", fontWeight: 800, color: varianceUi.color, fontVariantNumeric: "tabular-nums" }}>{fmtSignedUsd(variance.difTotal)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column" }}>
                {channelKeys.map(k => {
                  const b = reconciliation.byMethod[k];
                  const cont = k === "efectivo" ? contadoEfectivo : k === "transferencia" ? contadoTransferencia : k === "tarjeta" ? contadoTarjeta : contadoOtro;
                  const dif = round2(cont - b.esperado);
                  const isAutoChannel = k !== "efectivo" && manualChannels[k] === null;
                  return (
                    <div key={k} style={{ padding: "12px 14px", borderBottom: `1px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 6 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <span style={{ fontSize: 13.5, fontWeight: 700, color: T.white }}>{METHOD_META[k].label}</span>
                          {isAutoChannel && (
                            <span style={{ fontSize: 9.5, fontWeight: 700, padding: "1px 5px", borderRadius: 4, background: T.greenS, color: T.green }}>AUTO</span>
                          )}
                        </div>
                        <span style={{
                          fontSize: 12.5,
                          fontWeight: 800,
                          color: Math.abs(dif) < 0.005 ? T.green : dif > 0 ? T.amber : T.red,
                          fontVariantNumeric: "tabular-nums"
                        }}>
                          {fmtSignedUsd(dif)}
                        </span>
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 6, fontSize: 11.5 }}>
                        <div>
                          <div style={{ color: T.whiteDim, fontSize: 10 }}>Ingresos</div>
                          <div style={{ fontWeight: 600, color: b.ingresos > 0 ? T.green : T.whiteOff }}>{fmtUsd(b.ingresos)}</div>
                        </div>
                        <div>
                          <div style={{ color: T.whiteDim, fontSize: 10 }}>Esperado</div>
                          <div style={{ fontWeight: 700, color: T.white }}>{fmtUsd(b.esperado)}</div>
                        </div>
                        <div>
                          <div style={{ color: T.whiteDim, fontSize: 10 }}>Contado</div>
                          <div style={{ fontWeight: 700, color: T.white }}>{fmtUsd(cont)}</div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* PANEL DUAL: ARQUEO DE BILLETES Y MONEDAS USD + VEREDICTO DE CUADRE */}
          <div style={{
            display: "grid",
            gridTemplateColumns: isMobile ? "1fr" : "minmax(0, 1.35fr) minmax(320px, 1fr)",
            gap: 16,
            alignItems: "start"
          }}>
            {/* IZQUIERDA: CONTADOR DE EFECTIVO + CONCILIACIÓN BANCARIA */}
            <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 10, padding: isMobile ? 14 : 18 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: T.white }}>Arqueo Físico de Efectivo (USD)</div>
                  <div style={{ fontSize: 12, color: T.whiteDim }}>
                    Esperado en gaveta: <strong style={{ color: T.white }}>{fmtUsd(reconciliation.byMethod.efectivo.esperado)}</strong>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 4, background: T.bg2, padding: 3, borderRadius: 8, border: `1px solid ${T.border}` }}>
                  {[
                    { id: "denominaciones", label: "Billetes y Monedas" },
                    { id: "directo", label: "Monto Directo" }
                  ].map(m => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setCashMode(m.id)}
                      style={{
                        padding: "5px 10px",
                        borderRadius: 6,
                        border: "none",
                        background: cashMode === m.id ? T.bg1 : "transparent",
                        color: cashMode === m.id ? T.white : T.whiteDim,
                        fontSize: 11.5,
                        fontWeight: cashMode === m.id ? 700 : 500,
                        cursor: "pointer",
                        fontFamily: "inherit",
                        boxShadow: cashMode === m.id ? "0 1px 2px rgba(0,0,0,0.08)" : "none"
                      }}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {cashMode === "denominaciones" ? (
                <>
                  <div style={{
                    display: "grid",
                    gridTemplateColumns: isMobile ? "1fr" : "repeat(2, minmax(0, 1fr))",
                    gap: 8
                  }}>
                    {USD_DENOMINATIONS.map(d => {
                      const qty = Number(denoms[d.key]) || 0;
                      const sub = round2(qty * d.valor);
                      return (
                        <div
                          key={d.key}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                            padding: "8px 10px",
                            borderRadius: 8,
                            background: qty > 0 ? T.bg2 : T.bg0,
                            border: `1px solid ${qty > 0 ? T.borderHi : T.border}`
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 12.5, fontWeight: 700, color: T.white }}>{d.label}</div>
                            <div style={{ fontSize: 11, color: qty > 0 ? T.green : T.whiteDim, fontWeight: qty > 0 ? 700 : 400, fontVariantNumeric: "tabular-nums" }}>
                              {fmtUsd(sub)}
                            </div>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
                            <button
                              type="button"
                              onClick={() => updateDenom(d.key, qty - 1)}
                              style={{
                                width: 30, height: 30, borderRadius: 6, border: `1px solid ${T.border}`,
                                background: T.bg1, color: T.white, fontSize: 15, fontWeight: 700,
                                cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center"
                              }}
                              aria-label={`Restar ${d.label}`}
                            >
                              -
                            </button>
                            <input
                              type="number"
                              min="0"
                              value={qty === 0 ? "" : qty}
                              placeholder="0"
                              onChange={e => updateDenom(d.key, e.target.value)}
                              style={{
                                width: 48, height: 30, textAlign: "center", borderRadius: 6,
                                border: `1px solid ${T.border}`, background: T.bg1, color: T.white,
                                fontSize: 13, fontWeight: 700, fontFamily: "inherit", fontVariantNumeric: "tabular-nums"
                              }}
                            />
                            <button
                              type="button"
                              onClick={() => updateDenom(d.key, qty + 1)}
                              style={{
                                width: 30, height: 30, borderRadius: 6, border: `1px solid ${T.border}`,
                                background: T.bg1, color: T.white, fontSize: 15, fontWeight: 700,
                                cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center"
                              }}
                              aria-label={`Sumar ${d.label}`}
                            >
                              +
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div style={{
                    marginTop: 12,
                    paddingTop: 12,
                    borderTop: `1px solid ${T.border}`,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    flexWrap: "wrap"
                  }}>
                    <div>
                      <span style={{ fontSize: 12, color: T.whiteDim }}>Total contado en efectivo: </span>
                      <strong style={{ fontSize: 16, color: T.white, fontVariantNumeric: "tabular-nums" }}>{fmtUsd(denomTotal)}</strong>
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      {hasDenomInput && (
                        <Btn variant="secundario" size="sm" onClick={() => setDenoms(emptyDenominations())}>
                          Limpiar
                        </Btn>
                      )}
                      <Btn variant="secundario" size="sm" onClick={handleEqualizeCash}>
                        <Ico k="check" size={13} /> Igualar al esperado
                      </Btn>
                    </div>
                  </div>
                </>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <Campo label="Efectivo físico contado en caja (USD)">
                    <Inp
                      type="number"
                      step="0.01"
                      min="0"
                      value={directCashStr}
                      onChange={e => setDirectCashStr(e.target.value)}
                      placeholder={reconciliation.byMethod.efectivo.esperado.toFixed(2)}
                    />
                  </Campo>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                    <span style={{ fontSize: 11.5, color: T.whiteDim }}>
                      Deja el campo vacío para igualar automáticamente al esperado ({fmtUsd(reconciliation.byMethod.efectivo.esperado)}).
                    </span>
                    <Btn variant="secundario" size="sm" onClick={handleEqualizeCash}>
                      Igualar exacto
                    </Btn>
                  </div>
                </div>
              )}

              {/* CONCILIACIÓN DE BANCO, TARJETAS Y OTROS */}
              <div style={{ marginTop: 18, paddingTop: 16, borderTop: `1px solid ${T.border}` }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: T.white, marginBottom: 4 }}>
                  Verificación de Banco, Tarjetas y Otros Canales
                </div>
                <div style={{ fontSize: 11.5, color: T.whiteDim, marginBottom: 12 }}>
                  Están auto-cuadrados con Portal & Cobros. Solo edítalos si tu estado de cuenta bancario o lote POS difiere.
                </div>
                <div style={{
                  display: "grid",
                  gridTemplateColumns: isMobile ? "1fr" : "repeat(3, minmax(0, 1fr))",
                  gap: 10
                }}>
                  {[
                    { key: "transferencia", label: "Banco / Transferencias", expected: reconciliation.byMethod.transferencia.esperado },
                    { key: "tarjeta", label: "Tarjetas (Lote POS)", expected: reconciliation.byMethod.tarjeta.esperado },
                    { key: "otro", label: "Cheques / Otros", expected: reconciliation.byMethod.otro.esperado }
                  ].map(ch => {
                    const isAuto = manualChannels[ch.key] === null;
                    return (
                      <div key={ch.key} style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8, padding: 10 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                          <span style={{ fontSize: 11.5, fontWeight: 600, color: T.whiteOff }}>{ch.label}</span>
                          {!isAuto && (
                            <button
                              type="button"
                              onClick={() => setManualChannels(prev => ({ ...prev, [ch.key]: null }))}
                              style={{ border: "none", background: "transparent", color: T.teal, fontSize: 10.5, fontWeight: 700, cursor: "pointer", padding: 0 }}
                            >
                              Auto
                            </button>
                          )}
                        </div>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={isAuto ? ch.expected.toFixed(2) : manualChannels[ch.key]}
                          onChange={e => setManualChannels(prev => ({ ...prev, [ch.key]: e.target.value }))}
                          style={{
                            width: "100%",
                            boxSizing: "border-box",
                            padding: "7px 9px",
                            borderRadius: 6,
                            border: `1px solid ${T.border}`,
                            background: T.bg1,
                            color: T.white,
                            fontSize: 13,
                            fontWeight: 700,
                            fontFamily: "inherit",
                            fontVariantNumeric: "tabular-nums"
                          }}
                        />
                        <div style={{ fontSize: 10.5, color: isAuto ? T.green : T.whiteDim, marginTop: 4 }}>
                          {isAuto ? "Sincronizado con CRM" : `Sistema: ${fmtUsd(ch.expected)}`}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* DERECHA: SEMÁFORO DE CUADRE AUTOMÁTICO Y CIERRE */}
            <div style={{
              background: T.bg1,
              border: `1px solid ${T.borderHi}`,
              borderRadius: 10,
              padding: isMobile ? 14 : 18,
              display: "flex",
              flexDirection: "column",
              gap: 14
            }}>
              <div style={{
                padding: "14px 16px",
                borderRadius: 9,
                background: varianceUi.bg,
                border: `1px solid ${T.border}`,
                borderLeft: `3.5px solid ${varianceUi.color}`
              }}>
                <div style={{ fontSize: 10.5, fontWeight: 800, color: varianceUi.color, letterSpacing: ".07em", textTransform: "uppercase" }}>
                  ESTADO DEL CUADRE
                </div>
                <div style={{ fontSize: 20, fontWeight: 800, color: varianceUi.color, marginTop: 4, letterSpacing: "-.02em" }}>
                  {varianceUi.label}
                </div>
                <div style={{ fontSize: 12, color: T.whiteOff, marginTop: 3 }}>
                  {varianceUi.desc}
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 13 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingBottom: 8, borderBottom: `1px solid ${T.border}` }}>
                  <span style={{ color: T.whiteDim }}>Esperado Total (Sistema)</span>
                  <strong style={{ color: T.white, fontVariantNumeric: "tabular-nums" }}>{fmtUsd(variance.esperadoTotal)}</strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingBottom: 8, borderBottom: `1px solid ${T.border}` }}>
                  <span style={{ color: T.whiteDim }}>Contado Total (Arqueo)</span>
                  <strong style={{ color: T.white, fontVariantNumeric: "tabular-nums" }}>{fmtUsd(variance.contadoTotal)}</strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 2 }}>
                  <span style={{ fontWeight: 700, color: T.white }}>Diferencia Neta</span>
                  <strong style={{ fontSize: 17, fontWeight: 800, color: varianceUi.color, fontVariantNumeric: "tabular-nums" }}>
                    {fmtSignedUsd(variance.difTotal)}
                  </strong>
                </div>
              </div>

              {cashMode === "denominaciones" && reconciliation.byMethod.efectivo.esperado > 0 && !hasDenomInput && (
                <div style={{
                  padding: "10px 12px",
                  borderRadius: 8,
                  background: T.bg2,
                  border: `1px solid ${T.border}`,
                  fontSize: 12,
                  color: T.whiteOff,
                  display: "flex",
                  flexDirection: "column",
                  gap: 8
                }}>
                  <span>
                    Tienes <strong>{fmtUsd(reconciliation.byMethod.efectivo.esperado)}</strong> esperados en efectivo físico. Ingresa los billetes o usa el cuadre rápido.
                  </span>
                  <Btn variant="secundario" size="sm" onClick={handleEqualizeCash} style={{ alignSelf: "flex-start" }}>
                    <Ico k="check" size={13} /> Igualar efectivo ahora
                  </Btn>
                </div>
              )}

              <Campo label="Observaciones del cuadre / novedades (opcional)">
                <textarea
                  rows={3}
                  value={cierreNotas}
                  onChange={e => setCierreNotas(e.target.value)}
                  placeholder="Ej. Efectivo verificado, depósito Banco Pichincha confirmado..."
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    padding: "9px 11px",
                    borderRadius: 8,
                    border: `1px solid ${T.border}`,
                    background: T.bg0,
                    color: T.white,
                    fontSize: 12.5,
                    fontFamily: "inherit",
                    resize: "vertical"
                  }}
                />
              </Campo>

              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <Btn
                  onClick={() => setShowCloseConfirm(true)}
                  style={{ width: "100%", justifyContent: "center", padding: "11px 14px" }}
                >
                  <Ico k="check-circle" size={15} />
                  {openSession && effectiveMode === "turno"
                    ? "Confirmar y Cerrar Turno de Caja"
                    : "Guardar Corte Oficial de Caja"}
                </Btn>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <Btn variant="secundario" size="sm" onClick={handleDownloadLivePdf} disabled={exportingPdf} style={{ justifyContent: "center" }}>
                    <Ico k="download" size={13} /> Acta PDF
                  </Btn>
                  <Btn variant="secundario" size="sm" onClick={handleExportExcel} style={{ justifyContent: "center" }}>
                    <Ico k="file" size={13} /> Excel (.xlsx)
                  </Btn>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          PESTAÑA 2: CUOTAS & ABONOS POR CLIENTE (UNIÓN DIRECTA PORTAL & COBROS)
      ==================================================================== */}
      {tab === "cuotas" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {/* BUSCADOR Y FILTROS */}
          <div style={{
            background: T.bg1,
            border: `1px solid ${T.border}`,
            borderRadius: 10,
            padding: 12,
            display: "flex",
            flexDirection: "column",
            gap: 10
          }}>
            <div style={{
              display: "grid",
              gridTemplateColumns: isMobile ? "1fr" : "minmax(220px, 1.5fr) auto",
              gap: 8,
              alignItems: "center"
            }}>
              <Inp
                value={cuotaSearch}
                onChange={e => setCuotaSearch(e.target.value)}
                placeholder="Buscar por cliente, cédula, concepto o referencia..."
              />
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {[
                  { id: "todos", label: `Todos (${portfolio.porCliente.length})` },
                  { id: "pendientes", label: "Con saldo pendiente" },
                  { id: "pagados", label: "100% Pagados" },
                  ...(portfolio.porAprobarCount > 0 ? [{ id: "por_aprobar", label: `Por aprobar (${portfolio.porAprobarCount})` }] : []),
                  ...(portfolio.vencidoCount > 0 ? [{ id: "vencidos", label: `Vencidos (${portfolio.vencidoCount})` }] : [])
                ].map(f => {
                  const active = cuotaFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setCuotaFilter(f.id)}
                      style={{
                        padding: "6px 10px",
                        borderRadius: 7,
                        border: `1px solid ${active ? T.teal : T.border}`,
                        background: active ? T.teal : T.bg2,
                        color: active ? T.btnText : T.whiteOff,
                        fontSize: 12,
                        fontWeight: active ? 700 : 500,
                        cursor: "pointer",
                        fontFamily: "inherit"
                      }}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {filteredPortfolioClients.length === 0 ? (
            <EmptyBox
              ico="layers"
              title="No hay cuotas o abonos para este filtro"
              sub="Todos los Planes de Pago, Enlaces de Cobro, Cobros Recurrentes y Facturas que crees en Portal & Cobros aparecerán automáticamente aquí."
              action={setModulo && (
                <Btn size="sm" onClick={() => setModulo("portal_clientes")}>
                  <Ico k="link" size={14} /> Abrir Portal & Cobros
                </Btn>
              )}
            />
          ) : (
            filteredPortfolioClients.map(grp => {
              const isCollapsed = Boolean(collapsedClients[grp.clienteKey]);
              return (
                <div
                  key={grp.clienteKey}
                  style={{
                    background: T.bg1,
                    border: `1px solid ${T.border}`,
                    borderRadius: 11,
                    overflow: "hidden"
                  }}
                >
                  {/* CABECERA DEL CLIENTE */}
                  <div
                    onClick={() => setCollapsedClients(prev => ({ ...prev, [grp.clienteKey]: !prev[grp.clienteKey] }))}
                    style={{
                      padding: isMobile ? "12px 13px" : "13px 16px",
                      background: T.bg2,
                      borderBottom: isCollapsed ? "none" : `1px solid ${T.border}`,
                      cursor: "pointer",
                      display: "flex",
                      flexDirection: isMobile ? "column" : "row",
                      alignItems: isMobile ? "stretch" : "center",
                      justifyContent: "space-between",
                      gap: 10
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                      <div style={{
                        width: 34,
                        height: 34,
                        borderRadius: 8,
                        background: T.bg1,
                        border: `1px solid ${T.borderHi}`,
                        color: T.white,
                        fontSize: 12,
                        fontWeight: 800,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0
                      }}>
                        {getInitials(grp.clienteNombre)}
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
                          <span style={{ fontSize: 14, fontWeight: 800, color: T.white }}>{grp.clienteNombre}</span>
                          <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 7px", borderRadius: 99, background: T.bg1, border: `1px solid ${T.border}`, color: T.whiteOff }}>
                            {grp.cuotasPagadas}/{grp.cuotasTotales} pagadas
                          </span>
                          {grp.totalPendiente === 0 && (
                            <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 7px", borderRadius: 99, background: T.greenS, color: T.green }}>
                              100% Cancelado
                            </span>
                          )}
                          {grp.porAprobar > 0 && (
                            <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 7px", borderRadius: 99, background: T.amberS, color: T.amber }}>
                              Por aprobar: {fmtUsd(grp.porAprobar)}
                            </span>
                          )}
                          {grp.vencido > 0 && (
                            <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 7px", borderRadius: 99, background: T.redS, color: T.red }}>
                              Vencido: {fmtUsd(grp.vencido)}
                            </span>
                          )}
                        </div>
                        {/* Barra de avance individual del cliente */}
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, maxWidth: 260 }}>
                          <div style={{ flex: 1, height: 5, borderRadius: 99, background: T.bg3, overflow: "hidden" }}>
                            <div style={{ width: `${grp.pctCobrado}%`, height: "100%", background: T.green, borderRadius: 99 }} />
                          </div>
                          <span style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim }}>{grp.pctCobrado}%</span>
                        </div>
                      </div>
                    </div>

                    <div style={{
                      display: "grid",
                      gridTemplateColumns: isMobile ? "repeat(3, minmax(0, 1fr))" : "auto auto auto auto",
                      gap: isMobile ? 8 : 18,
                      alignItems: "center",
                      borderTop: isMobile ? `1px solid ${T.border}` : "none",
                      paddingTop: isMobile ? 8 : 0
                    }}>
                      <div style={{ textAlign: isMobile ? "left" : "right" }}>
                        <div style={{ fontSize: 10, color: T.whiteDim, textTransform: "uppercase", fontWeight: 600 }}>Total Cuotas</div>
                        <div style={{ fontSize: 13.5, fontWeight: 800, color: T.white, fontVariantNumeric: "tabular-nums" }}>{fmtUsd(grp.totalAcordado)}</div>
                      </div>
                      <div style={{ textAlign: isMobile ? "left" : "right" }}>
                        <div style={{ fontSize: 10, color: T.whiteDim, textTransform: "uppercase", fontWeight: 600 }}>Cancelado</div>
                        <div style={{ fontSize: 13.5, fontWeight: 800, color: T.green, fontVariantNumeric: "tabular-nums" }}>{fmtUsd(grp.totalPagado)}</div>
                      </div>
                      <div style={{ textAlign: isMobile ? "left" : "right" }}>
                        <div style={{ fontSize: 10, color: T.whiteDim, textTransform: "uppercase", fontWeight: 600 }}>Por Cobrar</div>
                        <div style={{ fontSize: 13.5, fontWeight: 800, color: grp.totalPendiente > 0 ? T.amber : T.whiteDim, fontVariantNumeric: "tabular-nums" }}>{fmtUsd(grp.totalPendiente)}</div>
                      </div>
                      {!isMobile && (
                        <Ico k={isCollapsed ? "chevron-down" : "chevron-up"} size={15} style={{ color: T.whiteDim }} />
                      )}
                    </div>
                  </div>

                  {/* LISTADO DETALLADO DE CUOTAS Y ABONOS DEL CLIENTE */}
                  {!isCollapsed && (
                    !isMobile ? (
                      <div style={{ overflowX: "auto" }}>
                        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                          <thead>
                            <tr style={{ background: T.bg0, borderBottom: `1px solid ${T.border}` }}>
                              {["Concepto / Cuota", "Origen", "Estado", "Fecha", "Importe", "Acción"].map((h, i) => (
                                <th key={h} style={{
                                  padding: "8px 14px",
                                  textAlign: i === 4 ? "right" : i === 5 ? "right" : "left",
                                  fontSize: 10.5,
                                  fontWeight: 700,
                                  color: T.whiteDim,
                                  textTransform: "uppercase",
                                  letterSpacing: ".04em"
                                }}>{h}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {grp.items.map(it => {
                              const st = cuotaStatusUi(it.estado);
                              return (
                                <tr key={it.key} style={{ borderBottom: `1px solid ${T.border}` }}>
                                  <td style={{ padding: "10px 14px" }}>
                                    <div>{renderConceptBoldCuota(it.concepto)}</div>
                                    {it.referencia && (
                                      <div style={{ fontSize: 11, color: T.whiteDim, marginTop: 2 }}>Ref: {it.referencia}</div>
                                    )}
                                  </td>
                                  <td style={{ padding: "10px 14px", color: T.whiteDim, whiteSpace: "nowrap" }}>{it.source}</td>
                                  <td style={{ padding: "10px 14px", whiteSpace: "nowrap" }}>
                                    <span style={{
                                      padding: "2px 8px",
                                      borderRadius: 99,
                                      fontSize: 11,
                                      fontWeight: 700,
                                      background: st.bg,
                                      color: st.color
                                    }}>
                                      {st.label}
                                    </span>
                                  </td>
                                  <td style={{ padding: "10px 14px", color: T.whiteDim, whiteSpace: "nowrap", fontSize: 12 }}>
                                    {it.pagado
                                      ? `Pagado: ${fmtDateShort(it.fechaPago)}`
                                      : it.fechaVencimiento ? `Vence: ${fmtDateShort(it.fechaVencimiento)}` : "—"}
                                  </td>
                                  <td style={{
                                    padding: "10px 14px",
                                    textAlign: "right",
                                    fontWeight: 800,
                                    color: it.pagado ? T.green : T.white,
                                    fontVariantNumeric: "tabular-nums",
                                    whiteSpace: "nowrap"
                                  }}>
                                    {fmtUsd(it.monto)}
                                  </td>
                                  <td style={{ padding: "10px 14px", textAlign: "right", whiteSpace: "nowrap" }}>
                                    {it.pagado ? (
                                      <span style={{ fontSize: 11.5, fontWeight: 600, color: T.green }}>
                                        En Caja ({METHOD_META[it.metodo]?.short || it.metodo})
                                      </span>
                                    ) : (
                                      <Btn
                                        size="sm"
                                        variant={it.estado === "por_aprobar" ? "primario" : "secundario"}
                                        onClick={() => openQuickPayDialog(it)}
                                      >
                                        <Ico k="check" size={12} />
                                        {it.estado === "por_aprobar" ? "Aprobar Pago" : "Registrar Pago"}
                                      </Btn>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      /* FILAS MÓVILES APILADAS SIN SCROLL HORIZONTAL */
                      <div style={{ display: "flex", flexDirection: "column" }}>
                        {grp.items.map(it => {
                          const st = cuotaStatusUi(it.estado);
                          return (
                            <div key={it.key} style={{ padding: "11px 13px", borderBottom: `1px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 7 }}>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                                <div style={{ fontSize: 13, lineHeight: 1.35, flex: 1, minWidth: 0 }}>
                                  {renderConceptBoldCuota(it.concepto)}
                                </div>
                                <div style={{ fontSize: 13.5, fontWeight: 800, color: it.pagado ? T.green : T.white, flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>
                                  {fmtUsd(it.monto)}
                                </div>
                              </div>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", fontSize: 11, color: T.whiteDim }}>
                                  <span style={{ padding: "2px 7px", borderRadius: 99, fontWeight: 700, background: st.bg, color: st.color }}>
                                    {st.label}
                                  </span>
                                  <span>
                                    {it.pagado
                                      ? `Pagado: ${fmtDateShort(it.fechaPago)}`
                                      : it.fechaVencimiento ? `Vence: ${fmtDateShort(it.fechaVencimiento)}` : it.source}
                                  </span>
                                </div>
                                {!it.pagado && (
                                  <Btn
                                    size="sm"
                                    variant={it.estado === "por_aprobar" ? "primario" : "secundario"}
                                    onClick={() => openQuickPayDialog(it)}
                                  >
                                    <Ico k="check" size={12} />
                                    {it.estado === "por_aprobar" ? "Aprobar" : "Cobrar"}
                                  </Btn>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ====================================================================
          PESTAÑA 3: LIBRO DE MOVIMIENTOS CONSOLIDADOS
      ==================================================================== */}
      {tab === "movimientos" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{
            background: T.bg1,
            border: `1px solid ${T.border}`,
            borderRadius: 10,
            padding: 12,
            display: "grid",
            gridTemplateColumns: isMobile ? "1fr" : "minmax(200px, 1.5fr) repeat(3, minmax(130px, 1fr)) auto",
            gap: 8,
            alignItems: "center"
          }}>
            <Inp
              value={movSearch}
              onChange={e => setMovSearch(e.target.value)}
              placeholder="Buscar concepto, cliente, referencia..."
            />
            <Sel value={movTipoFilter} onChange={e => setMovTipoFilter(e.target.value)}>
              <option value="todos">Todos los tipos</option>
              <option value="ingreso">Ingresos</option>
              <option value="egreso">Egresos</option>
              <option value="retiro_banco">Depósitos a Banco</option>
            </Sel>
            <Sel value={movOrigenFilter} onChange={e => setMovOrigenFilter(e.target.value)}>
              <option value="todos">Todos los orígenes</option>
              <option value="automatico">Solo Automáticos CRM</option>
              <option value="manual">Solo Manuales Caja</option>
              <option value="Cuota / Abono">Cuota / Abono</option>
              <option value="Enlace de Cobro">Enlace de Cobro</option>
              <option value="Plan de Pagos">Plan de Pagos</option>
              <option value="Cobro Recurrente">Cobro Recurrente</option>
              <option value="Facturación">Facturación</option>
              <option value="Gasto Finanzas">Gasto Finanzas</option>
              <option value="Comisión Pagada">Comisión Pagada</option>
              <option value="Caja Manual">Caja Manual</option>
              <option value="Depósito a Banco">Depósito a Banco</option>
            </Sel>
            <Sel value={movMetodoFilter} onChange={e => setMovMetodoFilter(e.target.value)}>
              <option value="todos">Todos los canales</option>
              <option value="efectivo">Efectivo</option>
              <option value="transferencia">Banco / Transferencia</option>
              <option value="tarjeta">Tarjetas (POS)</option>
              <option value="otro">Cheques / Otros</option>
            </Sel>
            <Btn size="sm" onClick={() => openMovDialog("ingreso")} style={{ justifyContent: "center" }}>
              <Ico k="plus" size={14} /> Registrar
            </Btn>
          </div>

          {filteredMovimientos.length === 0 ? (
            <EmptyBox
              ico="wallet"
              title="Sin movimientos en este filtro"
              sub="Los pagos aprobados en Portal & Cobros, cuotas pagadas, facturas, gastos y movimientos manuales aparecen aquí automáticamente."
              action={<Btn size="sm" onClick={() => openMovDialog("ingreso")}><Ico k="plus" size={14} /> Registrar Movimiento</Btn>}
            />
          ) : !isMobile ? (
            <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 10, overflow: "hidden" }}>
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                  <thead>
                    <tr style={{ background: T.bg2, borderBottom: `1px solid ${T.border}` }}>
                      {["Fecha", "Origen", "Concepto / Cliente", "Canal", "Tipo", "Importe", ""].map((h, i) => (
                        <th key={i} style={{
                          padding: "9px 14px",
                          textAlign: i === 5 ? "right" : "left",
                          fontSize: 11,
                          fontWeight: 700,
                          color: T.whiteDim,
                          textTransform: "uppercase",
                          letterSpacing: ".04em",
                          whiteSpace: "nowrap"
                        }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMovimientos.map(m => (
                      <tr key={m.id} style={{ borderBottom: `1px solid ${T.border}` }}>
                        <td style={{ padding: "10px 14px", color: T.whiteDim, whiteSpace: "nowrap", fontSize: 12 }}>{fmtDateTime(m.fecha)}</td>
                        <td style={{ padding: "10px 14px", whiteSpace: "nowrap" }}>
                          <span style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            padding: "2px 8px",
                            borderRadius: 99,
                            fontSize: 11,
                            fontWeight: 600,
                            background: m.automatico ? T.tealSoft : T.bg2,
                            color: m.automatico ? T.white : T.whiteOff,
                            border: `1px solid ${T.border}`
                          }}>
                            {m.origen}
                          </span>
                        </td>
                        <td style={{ padding: "10px 14px", minWidth: 200 }}>
                          <div style={{ fontWeight: 600, color: T.white }}>{renderConceptBoldCuota(m.concepto)}</div>
                          <div style={{ fontSize: 11.5, color: T.whiteDim }}>
                            {m.tercero}{m.referencia ? ` · Ref: ${m.referencia}` : ""}{m.usuario ? ` · ${m.usuario}` : ""}
                          </div>
                        </td>
                        <td style={{ padding: "10px 14px", color: T.whiteOff, whiteSpace: "nowrap" }}>
                          {METHOD_META[m.metodo]?.short || m.metodo}
                        </td>
                        <td style={{ padding: "10px 14px", whiteSpace: "nowrap" }}>
                          <span style={{
                            fontSize: 11,
                            fontWeight: 700,
                            padding: "2px 8px",
                            borderRadius: 6,
                            background: m.tipo === "egreso" ? T.redS : m.tipo === "retiro_banco" ? T.amberS : T.greenS,
                            color: m.tipo === "egreso" ? T.red : m.tipo === "retiro_banco" ? T.amber : T.green
                          }}>
                            {m.tipo === "egreso" ? "Egreso" : m.tipo === "retiro_banco" ? "Depósito Banco" : "Ingreso"}
                          </span>
                        </td>
                        <td style={{
                          padding: "10px 14px",
                          textAlign: "right",
                          fontWeight: 800,
                          fontVariantNumeric: "tabular-nums",
                          whiteSpace: "nowrap",
                          color: m.tipo === "egreso" ? T.red : m.tipo === "retiro_banco" ? T.amber : T.green
                        }}>
                          {m.tipo === "egreso" ? `-${fmtUsd(m.monto)}` : m.tipo === "retiro_banco" ? fmtUsd(m.monto) : `+${fmtUsd(m.monto)}`}
                        </td>
                        <td style={{ padding: "10px 10px", textAlign: "right", width: 38 }}>
                          {!m.automatico && (
                            <button
                              type="button"
                              title="Eliminar movimiento manual"
                              onClick={() => setDeleteTarget({ kind: "mov", item: m })}
                              style={{ background: "transparent", border: "none", color: T.whiteDim, cursor: "pointer", padding: 4 }}
                            >
                              <Ico k="trash" size={14} />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {filteredMovimientos.map(m => (
                <div key={m.id} style={{
                  background: T.bg1,
                  border: `1px solid ${T.border}`,
                  borderRadius: 10,
                  padding: "12px 13px",
                  display: "flex",
                  flexDirection: "column",
                  gap: 6
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white }}>{renderConceptBoldCuota(m.concepto)}</div>
                      <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 2 }}>
                        {m.tercero}{m.referencia ? ` · Ref: ${m.referencia}` : ""}
                      </div>
                    </div>
                    <div style={{
                      fontSize: 14,
                      fontWeight: 800,
                      fontVariantNumeric: "tabular-nums",
                      flexShrink: 0,
                      color: m.tipo === "egreso" ? T.red : m.tipo === "retiro_banco" ? T.amber : T.green
                    }}>
                      {m.tipo === "egreso" ? `-${fmtUsd(m.monto)}` : m.tipo === "retiro_banco" ? fmtUsd(m.monto) : `+${fmtUsd(m.monto)}`}
                    </div>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, flexWrap: "wrap", fontSize: 11, color: T.whiteDim }}>
                    <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                      <span style={{ padding: "2px 7px", borderRadius: 99, background: T.bg2, border: `1px solid ${T.border}`, color: T.whiteOff, fontWeight: 600 }}>
                        {m.origen}
                      </span>
                      <span>{METHOD_META[m.metodo]?.short || m.metodo}</span>
                      <span>· {fmtDateTime(m.fecha)}</span>
                    </div>
                    {!m.automatico && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ kind: "mov", item: m })}
                        style={{ background: "transparent", border: "none", color: T.red, fontSize: 11, fontWeight: 600, cursor: "pointer", padding: "2px 4px" }}
                      >
                        Eliminar
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
          PESTAÑA 4: HISTORIAL DE CIERRES Y CORTES DE CAJA
      ==================================================================== */}
      {tab === "historial" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {closedSessions.length === 0 ? (
            <EmptyBox
              ico="history"
              title="Aún no hay cierres registrados"
              sub="Cuando cierres un turno o guardes un corte de caja, quedará archivado aquí con su Acta PDF auditable."
              action={<Btn size="sm" onClick={() => setTab("cuadre")}>Ir al Cuadre Automático</Btn>}
            />
          ) : (
            closedSessions.map(s => {
              const pill = statusPill(s.estado_cuadre, s.diferencia_total);
              return (
                <div
                  key={s.id}
                  style={{
                    background: T.bg1,
                    border: `1px solid ${T.border}`,
                    borderRadius: 10,
                    padding: isMobile ? 13 : 16,
                    display: "flex",
                    flexDirection: "column",
                    gap: 10
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <span style={{ fontSize: 14, fontWeight: 800, color: T.white }}>{s.codigo || "CIERRE"}</span>
                        <span style={{ fontSize: 12, color: T.whiteDim }}>· {s.caja_nombre || "Caja Principal"}</span>
                        <span style={{
                          padding: "2px 9px",
                          borderRadius: 99,
                          fontSize: 11,
                          fontWeight: 700,
                          background: pill.bg,
                          color: pill.color
                        }}>
                          {pill.text}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: T.whiteDim, marginTop: 3 }}>
                        Cierre: {fmtDateTime(s.fecha_cierre)} · Responsable: {s.cerrado_por || s.abierto_por || "—"}
                        {s.movimientos_count != null ? ` · ${s.movimientos_count} movs.` : ""}
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", width: isMobile ? "100%" : "auto" }}>
                      <Btn variant="secundario" size="sm" onClick={() => setViewSession(s)} style={{ flex: isMobile ? 1 : undefined, justifyContent: "center" }}>
                        <Ico k="eye" size={13} /> Detalle
                      </Btn>
                      <Btn variant="secundario" size="sm" onClick={() => handleDownloadHistoryPdf(s)} style={{ flex: isMobile ? 1 : undefined, justifyContent: "center" }}>
                        <Ico k="download" size={13} /> Acta PDF
                      </Btn>
                      {isAdmin && (
                        <Btn variant="secundario" size="sm" onClick={() => setDeleteTarget({ kind: "sesion", item: s })} title="Eliminar registro">
                          <Ico k="trash" size={13} style={{ color: T.red }} />
                        </Btn>
                      )}
                    </div>
                  </div>

                  <div style={{
                    display: "grid",
                    gridTemplateColumns: isMobile ? "repeat(2, minmax(0, 1fr))" : "repeat(4, minmax(0, 1fr))",
                    gap: 8,
                    paddingTop: 10,
                    borderTop: `1px solid ${T.border}`,
                    fontSize: 12
                  }}>
                    <div>
                      <div style={{ fontSize: 10.5, color: T.whiteDim }}>Ingresos / Egresos</div>
                      <div style={{ fontWeight: 700, color: T.white, fontVariantNumeric: "tabular-nums" }}>
                        <span style={{ color: T.green }}>+{money(s.total_ingresos || 0)}</span> / <span style={{ color: T.red }}>-{money(s.total_egresos || 0)}</span>
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 10.5, color: T.whiteDim }}>Esperado Sistema</div>
                      <div style={{ fontWeight: 700, color: T.white, fontVariantNumeric: "tabular-nums" }}>{fmtUsd(s.esperado_total || 0)}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: 10.5, color: T.whiteDim }}>Contado Real</div>
                      <div style={{ fontWeight: 700, color: T.white, fontVariantNumeric: "tabular-nums" }}>{fmtUsd(s.contado_total || 0)}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: 10.5, color: T.whiteDim }}>Efectivo Contado</div>
                      <div style={{ fontWeight: 700, color: T.white, fontVariantNumeric: "tabular-nums" }}>{fmtUsd(s.contado_efectivo || 0)}</div>
                    </div>
                  </div>

                  {s.observaciones && (
                    <div style={{ fontSize: 12, color: T.whiteDim, background: T.bg0, padding: "8px 10px", borderRadius: 7, border: `1px solid ${T.border}` }}>
                      <strong>Observaciones:</strong> {s.observaciones}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ====================================================================
          MODAL: REGISTRAR COBRO / APROBAR PAGO DIRECTO (SINCRONIZADO PORTAL & COBROS)
      ==================================================================== */}
      <Modal
        open={Boolean(quickPayItem)}
        onClose={() => setQuickPayItem(null)}
        title={quickPayItem?.estado === "por_aprobar" ? "Aprobar Comprobante en Caja y Portal" : "Registrar Pago de Cuota / Cobro"}
      >
        {quickPayItem && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 9, padding: 12 }}>
              <div style={{ fontSize: 13.5, fontWeight: 800, color: T.white }}>{quickPayItem.clienteNombre}</div>
              <div style={{ fontSize: 12.5, marginTop: 2 }}>{renderConceptBoldCuota(quickPayItem.concepto)}</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: T.green, marginTop: 8, fontVariantNumeric: "tabular-nums" }}>
                {fmtUsd(quickPayItem.monto)}
              </div>
              <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 4 }}>
                Al confirmar, se marcará como <strong>Pagada / Aprobada</strong> automáticamente en <strong>Caja</strong> y en <strong>Portal & Cobros</strong>.
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 12 }}>
              <Campo label="Canal donde ingresó el dinero">
                <Sel value={quickPayMetodo} onChange={e => setQuickPayMetodo(e.target.value)}>
                  <option value="transferencia">Banco / Transferencia</option>
                  <option value="efectivo">Efectivo</option>
                  <option value="tarjeta">Tarjeta (POS)</option>
                  <option value="otro">Cheque / Otro</option>
                </Sel>
              </Campo>
              <Campo label="Referencia / Comprobante (opcional)">
                <Inp
                  value={quickPayRef}
                  onChange={e => setQuickPayRef(e.target.value)}
                  placeholder="Ej. 86198979 / Efectivo"
                />
              </Campo>
            </div>

            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: T.whiteOff, cursor: "pointer" }}>
              <input type="checkbox" checked={quickPayReceiptPdf} onChange={e => setQuickPayReceiptPdf(e.target.checked)} />
              Generar y descargar Recibo Oficial en PDF
            </label>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Btn variant="secundario" onClick={() => setQuickPayItem(null)}>Cancelar</Btn>
              <Btn onClick={handleConfirmQuickPay} disabled={saving}>
                {saving ? "Sincronizando..." : (quickPayItem.estado === "por_aprobar" ? "Aprobar y Cuadrar" : "Confirmar Pago")}
              </Btn>
            </div>
          </div>
        )}
      </Modal>

      {/* ====================================================================
          MODAL: ABRIR TURNO DE CAJA
      ==================================================================== */}
      <Modal open={showOpenModal} onClose={() => setShowOpenModal(false)} title="Abrir Turno de Caja">
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Campo label="Nombre de la caja">
            <Inp
              value={openForm.caja_nombre}
              onChange={e => setOpenForm(p => ({ ...p, caja_nombre: e.target.value }))}
              placeholder="Ej. Caja Principal"
            />
          </Campo>

          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 12 }}>
            <Campo label="Fondo inicial en efectivo (USD)">
              <Inp
                type="number"
                step="0.01"
                min="0"
                value={openForm.saldo_inicial_efectivo}
                onChange={e => setOpenForm(p => ({ ...p, saldo_inicial_efectivo: e.target.value }))}
              />
            </Campo>
            <Campo label="Saldo inicial banco (opcional)">
              <Inp
                type="number"
                step="0.01"
                min="0"
                value={openForm.saldo_inicial_banco}
                onChange={e => setOpenForm(p => ({ ...p, saldo_inicial_banco: e.target.value }))}
              />
            </Campo>
          </div>

          {lastClosedSession && Number(lastClosedSession.contado_efectivo) > 0 && (
            <div style={{ fontSize: 12, color: T.whiteDim, background: T.bg2, padding: "8px 11px", borderRadius: 8 }}>
              Fondo sugerido del último cierre ({lastClosedSession.codigo}): <strong>{fmtUsd(lastClosedSession.contado_efectivo)}</strong>
            </div>
          )}

          <Campo label="Notas de apertura (opcional)">
            <Inp
              value={openForm.observaciones_apertura}
              onChange={e => setOpenForm(p => ({ ...p, observaciones_apertura: e.target.value }))}
              placeholder="Ej. Base de cambio verificada al iniciar el día"
            />
          </Campo>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
            <Btn variant="secundario" onClick={() => setShowOpenModal(false)}>Cancelar</Btn>
            <Btn onClick={handleOpenShift} disabled={saving}>{saving ? "Abriendo..." : "Abrir Caja"}</Btn>
          </div>
        </div>
      </Modal>

      {/* ====================================================================
          MODAL: REGISTRAR MOVIMIENTO MANUAL DE CAJA
      ==================================================================== */}
      <Modal open={showMovModal} onClose={() => setShowMovModal(false)} title="Registrar Movimiento de Caja">
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
            {[
              { id: "ingreso", label: "Ingreso", cats: CAT_INGRESO },
              { id: "egreso", label: "Egreso", cats: CAT_EGRESO },
              { id: "retiro_banco", label: "Depósito Banco", cats: CAT_DEPOSITO }
            ].map(opt => {
              const active = movForm.tipo === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMovForm(p => ({
                    ...p,
                    tipo: opt.id,
                    categoria: opt.cats[0],
                    metodo: opt.id === "retiro_banco" ? "efectivo" : p.metodo
                  }))}
                  style={{
                    padding: "9px 8px",
                    borderRadius: 8,
                    border: `1px solid ${active ? T.teal : T.border}`,
                    background: active ? T.teal : T.bg2,
                    color: active ? T.btnText : T.whiteOff,
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: "pointer",
                    fontFamily: "inherit"
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {movForm.tipo === "retiro_banco" && (
            <div style={{ fontSize: 12, color: T.whiteOff, background: T.bg2, padding: "9px 11px", borderRadius: 8, border: `1px solid ${T.border}` }}>
              Traspaso limpio: resta de tu <strong>Efectivo en gaveta</strong> y suma a <strong>Banco / Transferencias</strong> sin inflar gastos ni ingresos.
            </div>
          )}

          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 12 }}>
            <Campo label="Monto (USD) *">
              <Inp
                type="number"
                step="0.01"
                min="0.01"
                value={movForm.monto}
                onChange={e => setMovForm(p => ({ ...p, monto: e.target.value }))}
                placeholder="0.00"
                autoFocus
              />
            </Campo>

            <Campo label="Canal de Pago">
              {movForm.tipo === "retiro_banco" ? (
                <div style={{
                  height: 36,
                  padding: "0 11px",
                  borderRadius: 5,
                  border: `1px solid ${T.border}`,
                  background: T.bg2,
                  color: T.whiteDim,
                  fontSize: 12.5,
                  fontWeight: 600,
                  display: "flex",
                  alignItems: "center"
                }}>
                  Efectivo → Banco
                </div>
              ) : (
                <Sel
                  value={movForm.metodo}
                  onChange={e => setMovForm(p => ({ ...p, metodo: e.target.value }))}
                >
                  <option value="efectivo">Efectivo</option>
                  <option value="transferencia">Banco / Transferencia</option>
                  <option value="tarjeta">Tarjeta (POS)</option>
                  <option value="otro">Cheque / Otro</option>
                </Sel>
              )}
            </Campo>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 12 }}>
            <Campo label="Categoría">
              <Sel value={movForm.categoria} onChange={e => setMovForm(p => ({ ...p, categoria: e.target.value }))}>
                {(movForm.tipo === "egreso" ? CAT_EGRESO : movForm.tipo === "retiro_banco" ? CAT_DEPOSITO : CAT_INGRESO).map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </Sel>
            </Campo>
            <Campo label="Fecha y hora">
              <Inp
                type="datetime-local"
                value={movForm.fecha}
                onChange={e => setMovForm(p => ({ ...p, fecha: e.target.value }))}
              />
            </Campo>
          </div>

          <Campo label="Concepto / Descripción">
            <Inp
              value={movForm.concepto}
              onChange={e => setMovForm(p => ({ ...p, concepto: e.target.value }))}
              placeholder={movForm.tipo === "egreso" ? "Ej. Pago de mensajería y suministros" : "Ej. Abono en efectivo servicio técnico"}
            />
          </Campo>

          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 12 }}>
            <Campo label="Cliente / Beneficiario">
              <Inp
                value={movForm.tercero}
                onChange={e => setMovForm(p => ({ ...p, tercero: e.target.value }))}
                placeholder="Nombre o empresa"
              />
            </Campo>
            <Campo label="N.º Comprobante / Ref.">
              <Inp
                value={movForm.referencia}
                onChange={e => setMovForm(p => ({ ...p, referencia: e.target.value }))}
                placeholder="Ej. DEP-49201"
              />
            </Campo>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
            <Btn variant="secundario" onClick={() => setShowMovModal(false)}>Cancelar</Btn>
            <Btn onClick={handleSaveMovimiento} disabled={saving}>{saving ? "Guardando..." : "Guardar Movimiento"}</Btn>
          </div>
        </div>
      </Modal>

      {/* ====================================================================
          MODAL: CONFIRMAR CIERRE / CORTE DE CAJA
      ==================================================================== */}
      <Modal
        open={showCloseConfirm}
        onClose={() => setShowCloseConfirm(false)}
        title={openSession && effectiveMode === "turno" ? `Confirmar Cierre (${openSession.codigo})` : "Guardar Corte Oficial de Caja"}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{
            padding: "12px 14px",
            borderRadius: 9,
            background: varianceUi.bg,
            border: `1px solid ${T.border}`,
            borderLeft: `3.5px solid ${varianceUi.color}`,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10
          }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 800, color: varianceUi.color, letterSpacing: ".05em" }}>{varianceUi.label}</div>
              <div style={{ fontSize: 12, color: T.whiteOff, marginTop: 2 }}>{periodoLabel}</div>
            </div>
            <div style={{ fontSize: 18, fontWeight: 800, color: varianceUi.color, fontVariantNumeric: "tabular-nums" }}>
              {fmtSignedUsd(variance.difTotal)}
            </div>
          </div>

          <div style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8, padding: 12, display: "flex", flexDirection: "column", gap: 6, fontSize: 12.5 }}>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: T.whiteDim }}>Efectivo esperado / contado</span>
              <strong>{fmtUsd(reconciliation.byMethod.efectivo.esperado)} / {fmtUsd(contadoEfectivo)}</strong>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: T.whiteDim }}>Banco / Transferencias</span>
              <strong>{fmtUsd(reconciliation.byMethod.transferencia.esperado)} / {fmtUsd(contadoTransferencia)}</strong>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: T.whiteDim }}>Tarjetas (POS) y Otros</span>
              <strong>
                {fmtUsd(round2(reconciliation.byMethod.tarjeta.esperado + reconciliation.byMethod.otro.esperado))} / {fmtUsd(round2(contadoTarjeta + contadoOtro))}
              </strong>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", paddingTop: 6, borderTop: `1px solid ${T.border}`, fontSize: 13.5 }}>
              <span style={{ fontWeight: 700, color: T.white }}>Total Esperado vs. Contado</span>
              <strong>{fmtUsd(variance.esperadoTotal)} / {fmtUsd(variance.contadoTotal)}</strong>
            </div>
          </div>

          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: T.whiteOff, cursor: "pointer" }}>
            <input type="checkbox" checked={autoPdfOnClose} onChange={e => setAutoPdfOnClose(e.target.checked)} />
            Descargar automáticamente el Acta de Cierre en PDF (A4)
          </label>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <Btn variant="secundario" onClick={() => setShowCloseConfirm(false)}>Cancelar</Btn>
            <Btn onClick={handleConfirmCloseOrSnapshot} disabled={saving}>
              {saving ? "Procesando..." : (openSession && effectiveMode === "turno" ? "Cerrar Caja Ahora" : "Guardar Corte")}
            </Btn>
          </div>
        </div>
      </Modal>

      {/* ====================================================================
          MODAL: VER DETALLE DE UN CIERRE HISTÓRICO
      ==================================================================== */}
      <Modal open={Boolean(viewSession)} onClose={() => setViewSession(null)} title={viewSession ? `Detalle de Cierre · ${viewSession.codigo || ""}` : ""}>
        {viewSession && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ fontSize: 12.5, color: T.whiteDim }}>
              <div><strong>Caja:</strong> {viewSession.caja_nombre || "Caja Principal"}</div>
              <div><strong>Apertura:</strong> {fmtDateTime(viewSession.fecha_apertura)} ({viewSession.abierto_por || "—"})</div>
              <div><strong>Cierre:</strong> {fmtDateTime(viewSession.fecha_cierre)} ({viewSession.cerrado_por || "—"})</div>
            </div>

            <div style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8, padding: 12, display: "flex", flexDirection: "column", gap: 7, fontSize: 12.5 }}>
              {[
                { label: "Efectivo", esp: viewSession.esperado_efectivo, cont: viewSession.contado_efectivo, dif: viewSession.diferencia_efectivo },
                { label: "Banco / Transferencias", esp: viewSession.esperado_transferencia, cont: viewSession.contado_transferencia, dif: viewSession.diferencia_transferencia },
                { label: "Tarjetas (POS)", esp: viewSession.esperado_tarjeta, cont: viewSession.contado_tarjeta, dif: viewSession.diferencia_tarjeta },
                { label: "Cheques / Otros", esp: viewSession.esperado_otro, cont: viewSession.contado_otro, dif: viewSession.diferencia_otro }
              ].map(row => (
                <div key={row.label} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <span style={{ color: T.whiteDim }}>{row.label}</span>
                  <span style={{ fontVariantNumeric: "tabular-nums" }}>
                    Esp: <strong>{fmtUsd(row.esp || 0)}</strong> · Cont: <strong>{fmtUsd(row.cont || 0)}</strong>{" "}
                    <span style={{ fontWeight: 700, color: Math.abs(Number(row.dif) || 0) < 0.005 ? T.green : Number(row.dif) > 0 ? T.amber : T.red }}>
                      ({fmtSignedUsd(row.dif || 0)})
                    </span>
                  </span>
                </div>
              ))}
              <div style={{ display: "flex", justifyContent: "space-between", paddingTop: 8, borderTop: `1px solid ${T.border}`, fontWeight: 800, color: T.white }}>
                <span>TOTAL CONSOLIDADO</span>
                <span>{fmtUsd(viewSession.contado_total || 0)} ({fmtSignedUsd(viewSession.diferencia_total || 0)})</span>
              </div>
            </div>

            {viewSession.denominaciones && Object.values(viewSession.denominaciones).some(v => Number(v) > 0) && (
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: T.white, marginBottom: 6 }}>Arqueo Físico Registrado</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {USD_DENOMINATIONS.filter(d => Number(viewSession.denominaciones[d.key]) > 0).map(d => (
                    <span key={d.key} style={{ padding: "4px 9px", borderRadius: 6, background: T.bg2, border: `1px solid ${T.border}`, fontSize: 11.5, fontWeight: 600 }}>
                      {viewSession.denominaciones[d.key]} × {d.label} = {fmtUsd(round2(Number(viewSession.denominaciones[d.key]) * d.valor))}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {viewSession.observaciones && (
              <div style={{ fontSize: 12.5, color: T.whiteOff, background: T.bg2, padding: "9px 11px", borderRadius: 8 }}>
                <strong>Observaciones:</strong> {viewSession.observaciones}
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Btn variant="secundario" onClick={() => setViewSession(null)}>Cerrar</Btn>
              <Btn onClick={() => handleDownloadHistoryPdf(viewSession)}>
                <Ico k="download" size={14} /> Descargar Acta PDF
              </Btn>
            </div>
          </div>
        )}
      </Modal>

      {/* ====================================================================
          MODAL: CONFIRMAR ELIMINACIÓN
      ==================================================================== */}
      <Modal open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} title="Confirmar eliminación">
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ fontSize: 13, color: T.whiteOff }}>
            {deleteTarget?.kind === "mov"
              ? `¿Deseas eliminar el movimiento "${deleteTarget.item?.concepto}" (${fmtUsd(deleteTarget.item?.monto || 0)})?`
              : `¿Deseas eliminar permanentemente el registro de cierre ${deleteTarget?.item?.codigo || ""}?`}
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <Btn variant="secundario" onClick={() => setDeleteTarget(null)}>Cancelar</Btn>
            <Btn variant="peligro" onClick={handleConfirmDelete} disabled={saving}>
              {saving ? "Eliminando..." : "Eliminar"}
            </Btn>
          </div>
        </div>
      </Modal>
    </div>
  );
};

import { useState, useMemo, useRef } from "react";
import { T } from "../theme";
import { money, uid, fdate, getApiUrl } from "../utils";
import { Btn, Inp, Sel, Campo, Modal, Tarjeta, EncabezadoSeccion, Ico, Vacio } from "../components/ui";
import { sileo } from "../utils/sileo";
import { getAccessibleWhatsAppAccounts } from "../utils/whatsappAccess";
import { downloadPaymentReceiptPdf } from "../utils/paymentReceiptPdf";
import { downloadAccountStatementPdf } from "../utils/accountStatementPdf";
import { DEFAULT_BANK_DETAILS, buildCobroLink } from "./CobroPublico";
import { useIsMobile } from "../hooks/useIsMobile";

export const buildPortalLink = (token) => {
  if (typeof window === "undefined") return `#/portal/${token}`;
  return `${window.location.origin}${window.location.pathname}#/portal/${token}`;
};

const FREQ_MONTHS = { mensual: 1, trimestral: 3, semestral: 6, anual: 12 };
const FREQ_LABEL = { mensual: "Mensual", trimestral: "Trimestral", semestral: "Semestral", anual: "Anual" };

const addMonthsToYmd = (ymd, months) => {
  const base = ymd ? new Date(ymd + "T12:00:00") : new Date();
  if (isNaN(base.getTime())) return new Date().toISOString().slice(0, 10);
  base.setMonth(base.getMonth() + (Number(months) || 1));
  return base.toISOString().slice(0, 10);
};

const daysUntil = (ymd) => {
  if (!ymd) return 999;
  const target = new Date(String(ymd).slice(0, 10) + "T00:00:00");
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (isNaN(target.getTime())) return 999;
  return Math.round((target.getTime() - today.getTime()) / 86400000);
};

export const PortalClientes = ({ db, guardarEnSupa, eliminarDeSupa }) => {
  const isMobile = useIsMobile(780);
  const [tab, setTab] = useState("portales"); // "portales" | "cobros" | "enlaces" | "planes" | "cobranza"
  const [showPortalModal, setShowPortalModal] = useState(false);
  const [editPortalId, setEditPortalId] = useState(null);
  const [showCobroModal, setShowCobroModal] = useState(false);
  const [editCobroId, setEditCobroId] = useState(null);
  const [showPayLinkModal, setShowPayLinkModal] = useState(false);
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [showBankModal, setShowBankModal] = useState(false);
  const [viewReceiptLink, setViewReceiptLink] = useState(null);
  const [zoomReceiptImg, setZoomReceiptImg] = useState(null);
  const [rejectReason, setRejectReason] = useState("");
  const [waModal, setWaModal] = useState(null);
  const [sendingWa, setSendingWa] = useState(false);
  const [savingAction, setSavingAction] = useState(false);
  const [cleaningDupPortals, setCleaningDupPortals] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [linkEstadoFilter, setLinkEstadoFilter] = useState("todos");
  const [linkClienteFilter, setLinkClienteFilter] = useState("todos");
  const [moraBucket, setMoraBucket] = useState("todos");
  const [autoRemModal, setAutoRemModal] = useState(null);
  const [schedulingRem, setSchedulingRem] = useState(false);
  const [collapsedClients, setCollapsedClients] = useState({});
  const [cobranzaViewMode, setCobranzaViewMode] = useState("cliente"); // "cliente" | "fecha"
  const savingRef = useRef(false);

  const toggleClientCollapse = (scope, clientKey) => {
    const k = `${scope}:${clientKey}`;
    setCollapsedClients(prev => ({ ...prev, [k]: !prev[k] }));
  };

  const renderConceptBoldCuota = (conceptoText) => {
    const txt = String(conceptoText || "");
    if (txt.includes("—")) {
      const idx = txt.lastIndexOf("—");
      const base = txt.slice(0, idx).trim();
      const cuotaPart = txt.slice(idx + 1).trim();
      return (
        <>
          <span style={{ color: T.whiteDim }}>{base} — </span>
          <strong style={{ color: T.white, fontWeight: 800 }}>{cuotaPart}</strong>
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
          <strong style={{ color: T.white, fontWeight: 800 }}>{hit}</strong>
          <span style={{ color: T.whiteDim }}>{after}</span>
        </>
      );
    }
    return <span style={{ color: T.whiteOff, fontWeight: 600 }}>{txt}</span>;
  };

  const getInitials = (name) => String(name || "C").trim().split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase() || "C";

  const planes = useMemo(
    () => (db.planes_pago || []).slice().sort((a, b) => new Date(b.creado || 0) - new Date(a.creado || 0)),
    [db.planes_pago]
  );

  const addDaysStr = (n) => {
    const d = new Date();
    d.setDate(d.getDate() + (Number(n) || 0));
    return d.toISOString().slice(0, 10);
  };

  const buildPresetCuotas = (total, preset) => {
    const amt = Math.max(0, Number(total) || 0);
    if (preset === "50_50") {
      const m1 = Math.round(amt * 0.5 * 100) / 100;
      const m2 = Math.round((amt - m1) * 100) / 100;
      return [
        { id: "q1_" + uid(), descripcion: "Anticipo inicial (50%)", monto: m1, fecha_vencimiento: addDaysStr(2), estado: "pendiente" },
        { id: "q2_" + uid(), descripcion: "Saldo contra entrega final (50%)", monto: m2, fecha_vencimiento: addDaysStr(20), estado: "pendiente" }
      ];
    }
    if (preset === "50_25_25") {
      const m1 = Math.round(amt * 0.5 * 100) / 100;
      const m2 = Math.round(amt * 0.25 * 100) / 100;
      const m3 = Math.round((amt - m1 - m2) * 100) / 100;
      return [
        { id: "q1_" + uid(), descripcion: "Anticipo de inicio (50%)", monto: m1, fecha_vencimiento: addDaysStr(2), estado: "pendiente" },
        { id: "q2_" + uid(), descripcion: "Hito de avance / revisión (25%)", monto: m2, fecha_vencimiento: addDaysStr(15), estado: "pendiente" },
        { id: "q3_" + uid(), descripcion: "Liquidación entrega final (25%)", monto: m3, fecha_vencimiento: addDaysStr(30), estado: "pendiente" }
      ];
    }
    const count = preset === "4_cuotas" ? 4 : 3;
    const each = Math.round((amt / count) * 100) / 100;
    return Array.from({ length: count }, (_, idx) => {
      const m = idx === count - 1 ? Math.round((amt - each * (count - 1)) * 100) / 100 : each;
      return {
        id: `q${idx + 1}_` + uid(),
        descripcion: `Cuota ${idx + 1} de ${count}`,
        monto: m,
        fecha_vencimiento: addDaysStr(idx === 0 ? 3 : idx * 30),
        estado: "pendiente"
      };
    });
  };

  const [planForm, setPlanForm] = useState({
    deal_id: "",
    contacto_id: "",
    cliente_nombre: "",
    cliente_telefono: "",
    cliente_email: "",
    concepto: "",
    monto_total: 0,
    preset: "50_50",
    cuotas: buildPresetCuotas(0, "50_50"),
    generar_enlaces: true,
    notas: ""
  });

  const orgActual = (db.organizacion || []).find(o => o.id === db.usuario?.org_id) || (db.organizacion || [])[0];
  const orgName = orgActual?.nombre || db.empresaConfigs?.nombre || "Ensing CRM";

  const bankDetails = useMemo(
    () => ({ ...DEFAULT_BANK_DETAILS, ...(orgActual?.config?.datos_bancarios || {}) }),
    [orgActual]
  );
  const [bankForm, setBankForm] = useState(DEFAULT_BANK_DETAILS);

  const payLinks = useMemo(() => {
    const raw = (db.enlaces_cobro || []).slice();
    const getCuotaOrder = (p) => {
      const c = String(p?.concepto || "");
      const mConcept = c.match(/cuota\s*#?\s*(\d+)/i);
      if (mConcept) return parseInt(mConcept[1], 10);
      const mId = String(p?.cuota_id || "").match(/^q(\d+)_/i);
      if (mId) return parseInt(mId[1], 10);
      if (/anticipo/i.test(c)) return 1;
      if (/hito|avance/i.test(c)) return 2;
      if (/saldo|liquidaci[oó]n|final/i.test(c)) return 99;
      return 9999;
    };
    const getGroupKey = (p) => {
      if (p?.plan_pago_id) return `plan:${p.plan_pago_id}`;
      const c = String(p?.concepto || "");
      if (c.includes("—") || /cuota\s*#?\s*\d+/i.test(c)) {
        const base = c.split("—")[0].replace(/cuota\s*#?\s*\d+(\s*de\s*\d+)?/i, "").trim().toLowerCase();
        return `grp:${String(p?.cliente_nombre || "").trim().toLowerCase()}|${base}`;
      }
      return `single:${p?.id || ""}`;
    };

    // Fecha más reciente de cada grupo/plan para mantener los planes nuevos arriba
    const groupLatestTs = new Map();
    raw.forEach(p => {
      const gk = getGroupKey(p);
      const ts = new Date(p?.creado || 0).getTime() || 0;
      groupLatestTs.set(gk, Math.max(groupLatestTs.get(gk) || 0, ts));
    });

    return raw.sort((a, b) => {
      const gkA = getGroupKey(a);
      const gkB = getGroupKey(b);
      if (gkA === gkB) {
        // Dentro del mismo plan/cuotas: orden estricto Cuota 1 -> 2 -> 3 -> 4 y fecha vencimiento ascendente
        const ordA = getCuotaOrder(a);
        const ordB = getCuotaOrder(b);
        if (ordA !== ordB) return ordA - ordB;
        const dueA = a?.fecha_vencimiento ? new Date(String(a.fecha_vencimiento).slice(0, 10) + "T00:00:00").getTime() : Number.MAX_SAFE_INTEGER;
        const dueB = b?.fecha_vencimiento ? new Date(String(b.fecha_vencimiento).slice(0, 10) + "T00:00:00").getTime() : Number.MAX_SAFE_INTEGER;
        if (dueA !== dueB) return dueA - dueB;
        return String(a?.concepto || "").localeCompare(String(b?.concepto || ""));
      }
      const tsDiff = (groupLatestTs.get(gkB) || 0) - (groupLatestTs.get(gkA) || 0);
      if (tsDiff !== 0) return tsDiff;
      return gkA.localeCompare(gkB);
    });
  }, [db.enlaces_cobro]);
  const pendingReceiptsCount = useMemo(
    () => payLinks.filter(p => p.estado === "comprobante_subido").length,
    [payLinks]
  );

  const [plForm, setPlForm] = useState({
    contacto_id: "",
    deal_id: "",
    cobro_recurrente_id: "",
    cliente_nombre: "",
    cliente_cedula: "",
    cliente_telefono: "",
    cliente_email: "",
    concepto: "",
    monto: 0,
    fecha_vencimiento: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10)
  });

  const waAccs = useMemo(
    () => getAccessibleWhatsAppAccounts(db.whatsapp_accounts, db.usuario),
    [db.whatsapp_accounts, db.usuario]
  );

  const portals = useMemo(
    () => (db.client_portals || []).slice().sort((a, b) => new Date(b.creado || 0) - new Date(a.creado || 0)),
    [db.client_portals]
  );

  const cobros = useMemo(
    () => (db.cobros_recurrentes || []).slice().sort((a, b) => daysUntil(a.proximo_cobro) - daysUntil(b.proximo_cobro)),
    [db.cobros_recurrentes]
  );

  // Helper: resolver cédula/RUC, teléfono, empresa y texto completo buscable desde el registro, Contacto o Deal vinculado
  const getClientMeta = (rec) => {
    if (!rec) return { cedula: "", haystack: "" };
    const nameLow = String(rec.cliente_nombre || "").trim().toLowerCase();
    const ct = (db.contactos || []).find(c =>
      (rec.contacto_id && c.id === rec.contacto_id) ||
      (nameLow && String(c.nombre || "").trim().toLowerCase() === nameLow)
    ) || null;
    const dl = (db.deals || []).find(d =>
      (rec.deal_id && d.id === rec.deal_id) ||
      (ct?.id && d.contacto_id === ct.id)
    ) || null;

    const findCedulaInObj = (obj) => {
      if (!obj || typeof obj !== "object") return "";
      for (const [k, v] of Object.entries(obj)) {
        if (v && /ced|ruc|dni|ident|nit|doc/i.test(k)) return String(v).trim();
      }
      return "";
    };

    const cedula = String(
      rec.cliente_cedula ||
      ct?.cedula || ct?.ruc || ct?.ci || ct?.identificacion || ct?.nit ||
      findCedulaInObj(ct?.custom_fields) ||
      findCedulaInObj(dl?.custom_fields) ||
      ""
    ).trim();

    const extraCustomVals = [
      ...Object.values(ct?.custom_fields || {}),
      ...Object.values(dl?.custom_fields || {})
    ].filter(v => v != null && typeof v !== "object").map(String);

    const haystack = [
      rec.cliente_nombre,
      cedula,
      rec.cliente_telefono,
      ct?.telefono,
      rec.cliente_email,
      ct?.email,
      ct?.empresa,
      rec.concepto,
      rec.proyecto_titulo,
      rec.comprobante_referencia,
      rec.token,
      rec.monto != null ? String(rec.monto) : "",
      ...extraCustomVals
    ].filter(Boolean).join(" ").toLowerCase();

    return { cedula, haystack };
  };

  const uniquePayLinkClients = useMemo(() => {
    const names = new Set();
    payLinks.forEach(p => {
      const n = String(p.cliente_nombre || "").trim();
      if (n) names.add(n);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [payLinks]);

  const payLinkCounts = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const counts = { todos: payLinks.length, pendiente: 0, comprobante_subido: 0, aprobado: 0, rechazado: 0, vencido: 0 };
    payLinks.forEach(p => {
      const st = p.estado || "pendiente";
      if (st in counts) counts[st]++;
      if (st !== "aprobado" && p.fecha_vencimiento && String(p.fecha_vencimiento).slice(0, 10) < todayStr) {
        counts.vencido++;
      }
    });
    return counts;
  }, [payLinks]);

  const filteredPayLinks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const todayStr = new Date().toISOString().slice(0, 10);
    return payLinks.filter(pl => {
      const st = pl.estado || "pendiente";
      if (linkClienteFilter !== "todos" && String(pl.cliente_nombre || "").trim() !== linkClienteFilter) return false;
      if (linkEstadoFilter === "vencido") {
        if (st === "aprobado" || !pl.fecha_vencimiento || String(pl.fecha_vencimiento).slice(0, 10) >= todayStr) return false;
      } else if (linkEstadoFilter !== "todos" && st !== linkEstadoFilter) {
        return false;
      }
      if (!q) return true;
      return getClientMeta(pl).haystack.includes(q);
    });
  }, [payLinks, searchQuery, linkEstadoFilter, linkClienteFilter, db.contactos, db.deals]);

  const filteredPortals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return portals;
    return portals.filter(pt => getClientMeta(pt).haystack.includes(q));
  }, [portals, searchQuery, db.contactos, db.deals]);

  const filteredPlanes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return planes;
    return planes.filter(pl => getClientMeta(pl).haystack.includes(q));
  }, [planes, searchQuery, db.contactos, db.deals]);

  const filteredCobros = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return cobros;
    return cobros.filter(cb => getClientMeta(cb).haystack.includes(q));
  }, [cobros, searchQuery, db.contactos, db.deals]);

  // Cartera consolidada por cobrar (Enlaces de cobro pendientes + cuotas sin enlace generado)
  const pendingScheduledReminders = useMemo(
    () => (db.scheduled_messages || []).filter(m => m && m.estado === "pendiente" && m.cancel_on_payment),
    [db.scheduled_messages]
  );

  const carteraItems = useMemo(() => {
    const items = [];
    const coveredPlanCuotas = new Set();

    const classifyBucket = (dias) => {
      if (dias < -30) return "mora_30_plus";
      if (dias < -15) return "mora_16_30";
      if (dias < 0) return "mora_1_15";
      if (dias <= 3) return "por_vencer";
      return "al_dia";
    };

    payLinks.forEach(pl => {
      if (!pl || pl.estado === "aprobado") return;
      if (pl.plan_pago_id && pl.cuota_id) {
        coveredPlanCuotas.add(`${pl.plan_pago_id}::${pl.cuota_id}`);
      }
      const dias = daysUntil(pl.fecha_vencimiento);
      const schedCount = pendingScheduledReminders.filter(m =>
        m.payment_link_id === pl.id || (pl.plan_pago_id && pl.cuota_id && m.plan_pago_id === pl.plan_pago_id && m.cuota_id === pl.cuota_id)
      ).length;
      const planRef = pl.plan_pago_id ? planes.find(x => x.id === pl.plan_pago_id) : null;
      items.push({
        key: `plk:${pl.id}`,
        source: "enlace",
        enlace: pl,
        plan: planRef,
        cuota: planRef?.cuotas?.find(c => c.id === pl.cuota_id) || null,
        cliente_nombre: pl.cliente_nombre || "Cliente",
        cliente_cedula: getClientMeta(pl).cedula,
        cliente_telefono: pl.cliente_telefono || "",
        cliente_email: pl.cliente_email || "",
        concepto: pl.concepto || "Cobro pendiente",
        monto: Number(pl.monto) || 0,
        fecha_vencimiento: pl.fecha_vencimiento || "",
        estado: pl.estado || "pendiente",
        dias,
        bucket: classifyBucket(dias),
        schedCount,
        haystack: getClientMeta(pl).haystack
      });
    });

    planes.forEach(plan => {
      (plan.cuotas || []).forEach(c => {
        if (!c || c.estado === "pagada") return;
        if (coveredPlanCuotas.has(`${plan.id}::${c.id}`)) return;
        const dias = daysUntil(c.fecha_vencimiento);
        const schedCount = pendingScheduledReminders.filter(m =>
          m.plan_pago_id === plan.id && m.cuota_id === c.id
        ).length;
        const meta = getClientMeta({ ...plan, concepto: `${plan.concepto} — ${c.descripcion}`, monto: c.monto });
        items.push({
          key: `cuota:${plan.id}:${c.id}`,
          source: "cuota",
          enlace: null,
          plan,
          cuota: c,
          cliente_nombre: plan.cliente_nombre || "Cliente",
          cliente_cedula: meta.cedula,
          cliente_telefono: plan.cliente_telefono || "",
          cliente_email: plan.cliente_email || "",
          concepto: `${plan.concepto} — ${c.descripcion}`,
          monto: Number(c.monto) || 0,
          fecha_vencimiento: c.fecha_vencimiento || "",
          estado: "pendiente",
          dias,
          bucket: classifyBucket(dias),
          schedCount,
          haystack: meta.haystack
        });
      });
    });

    return items.sort((a, b) => a.dias - b.dias);
  }, [payLinks, planes, pendingScheduledReminders, db.contactos, db.deals]);

  const carteraStats = useMemo(() => {
    const sum = (list) => list.reduce((s, x) => s + (Number(x.monto) || 0), 0);
    const porVencer = carteraItems.filter(x => x.bucket === "por_vencer");
    const mora1_15 = carteraItems.filter(x => x.bucket === "mora_1_15");
    const mora16_30 = carteraItems.filter(x => x.bucket === "mora_16_30");
    const mora30 = carteraItems.filter(x => x.bucket === "mora_30_plus");
    const alDia = carteraItems.filter(x => x.bucket === "al_dia");
    return {
      totalCount: carteraItems.length,
      totalMonto: sum(carteraItems),
      overdueCount: mora1_15.length + mora16_30.length + mora30.length,
      porVencer: { count: porVencer.length, monto: sum(porVencer) },
      mora1_15: { count: mora1_15.length, monto: sum(mora1_15) },
      mora16_30: { count: mora16_30.length, monto: sum(mora16_30) },
      mora30: { count: mora30.length, monto: sum(mora30) },
      alDia: { count: alDia.length, monto: sum(alDia) }
    };
  }, [carteraItems]);

  const filteredCartera = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return carteraItems.filter(item => {
      if (moraBucket !== "todos" && item.bucket !== moraBucket) return false;
      if (q && !item.haystack.includes(q)) return false;
      return true;
    });
  }, [carteraItems, moraBucket, searchQuery]);

  const defaultPortalForm = () => ({
    deal_id: "",
    contacto_id: "",
    cliente_nombre: "",
    cliente_email: "",
    cliente_telefono: "",
    proyecto_titulo: "",
    asesor_nombre: db.usuario?.name || "Ejecutivo",
    asesor_telefono: db.usuario?.telefono || "",
    mensaje_bienvenida: "Aquí puedes revisar en tiempo real el avance de tu proyecto, tus propuestas firmadas y tus documentos.",
    mostrar_etapas: true,
    mostrar_cotizaciones: true,
    mostrar_facturas: true,
    activo: true
  });

  const defaultCobroForm = () => ({
    contacto_id: "",
    deal_id: "",
    cliente_nombre: "",
    cliente_telefono: "",
    cliente_email: "",
    concepto: "Suscripción / Mantenimiento Mensual",
    monto: 0,
    frecuencia: "mensual",
    proximo_cobro: addMonthsToYmd(new Date().toISOString().slice(0, 10), 1),
    notas: "",
    estado: "activo"
  });

  const [pForm, setPForm] = useState(defaultPortalForm);
  const [cForm, setCForm] = useState(defaultCobroForm);

  // KPIs de Cobros Recurrentes
  const mrr = useMemo(() => {
    return cobros
      .filter(c => c.estado === "activo")
      .reduce((sum, c) => {
        const months = FREQ_MONTHS[c.frecuencia] || 1;
        return sum + ((Number(c.monto) || 0) / months);
      }, 0);
  }, [cobros]);

  const cobrosProximos = useMemo(() => cobros.filter(c => c.estado === "activo" && daysUntil(c.proximo_cobro) >= 0 && daysUntil(c.proximo_cobro) <= 7), [cobros]);
  const cobrosVencidos = useMemo(() => cobros.filter(c => c.estado === "activo" && daysUntil(c.proximo_cobro) < 0), [cobros]);

  // --- PORTALES CRUD ---
  const abrirCrearPortal = () => {
    setEditPortalId(null);
    setPForm(defaultPortalForm());
    setShowPortalModal(true);
  };

  const abrirEditarPortal = (pt) => {
    setEditPortalId(pt.id);
    setPForm({
      deal_id: pt.deal_id || "",
      contacto_id: pt.contacto_id || "",
      cliente_nombre: pt.cliente_nombre || "",
      cliente_email: pt.cliente_email || "",
      cliente_telefono: pt.cliente_telefono || "",
      proyecto_titulo: pt.proyecto_titulo || "",
      asesor_nombre: pt.asesor_nombre || db.usuario?.name || "",
      asesor_telefono: pt.asesor_telefono || "",
      mensaje_bienvenida: pt.mensaje_bienvenida || "",
      mostrar_etapas: pt.mostrar_etapas !== false,
      mostrar_cotizaciones: pt.mostrar_cotizaciones !== false,
      mostrar_facturas: pt.mostrar_facturas !== false,
      activo: pt.activo !== false
    });
    setShowPortalModal(true);
  };

  const onSelectPortalDeal = (dealId) => {
    const dl = (db.deals || []).find(d => d.id === dealId);
    const ct = dl ? (db.contactos || []).find(c => c.id === dl.contacto_id) : null;
    setPForm(p => ({
      ...p,
      deal_id: dealId,
      contacto_id: ct?.id || p.contacto_id,
      cliente_nombre: ct?.nombre || p.cliente_nombre || dl?.titulo || "",
      cliente_email: ct?.email || p.cliente_email,
      cliente_telefono: ct?.telefono || p.cliente_telefono,
      proyecto_titulo: dl?.titulo || p.proyecto_titulo
    }));
  };

  const guardarPortal = async () => {
    if (savingRef.current) return;
    if (!pForm.cliente_nombre.trim()) return sileo.error("Indica el nombre del cliente.");
    savingRef.current = true;
    setSavingAction(true);
    try {
      const existing = portals.find(x => x.id === editPortalId);
      const token = existing?.token || ("cli" + uid());
      const rec = {
        ...(existing || {}),
        id: editPortalId || ("pt" + uid()),
        token,
        deal_id: pForm.deal_id || null,
        contacto_id: pForm.contacto_id || null,
        cliente_nombre: pForm.cliente_nombre.trim(),
        cliente_email: pForm.cliente_email.trim(),
        cliente_telefono: pForm.cliente_telefono.trim(),
        proyecto_titulo: pForm.proyecto_titulo.trim() || "Proyecto Activo",
        empresa_emisora: orgName,
        asesor_nombre: pForm.asesor_nombre.trim() || db.usuario?.name || "Ejecutivo",
        asesor_telefono: pForm.asesor_telefono.trim(),
        mensaje_bienvenida: pForm.mensaje_bienvenida.trim(),
        mostrar_etapas: Boolean(pForm.mostrar_etapas),
        mostrar_cotizaciones: Boolean(pForm.mostrar_cotizaciones),
        mostrar_facturas: Boolean(pForm.mostrar_facturas),
        activo: pForm.activo !== false,
        creado: existing?.creado || new Date().toISOString()
      };
      const { error } = await guardarEnSupa("client_portals", rec);
      if (!error) {
        sileo.success(editPortalId ? "Portal actualizado" : "Portal del cliente creado");
        setShowPortalModal(false);
      }
    } finally {
      savingRef.current = false;
      setSavingAction(false);
    }
  };

  // --- COBROS RECURRENTES CRUD ---
  const abrirCrearCobro = () => {
    setEditCobroId(null);
    setCForm(defaultCobroForm());
    setShowCobroModal(true);
  };

  const abrirEditarCobro = (cb) => {
    setEditCobroId(cb.id);
    setCForm({
      contacto_id: cb.contacto_id || "",
      deal_id: cb.deal_id || "",
      cliente_nombre: cb.cliente_nombre || "",
      cliente_telefono: cb.cliente_telefono || "",
      cliente_email: cb.cliente_email || "",
      concepto: cb.concepto || "",
      monto: Number(cb.monto) || 0,
      frecuencia: cb.frecuencia || "mensual",
      proximo_cobro: cb.proximo_cobro || new Date().toISOString().slice(0, 10),
      notas: cb.notas || "",
      estado: cb.estado || "activo"
    });
    setShowCobroModal(true);
  };

  const guardarCobro = async () => {
    if (savingRef.current) return;
    if (!cForm.cliente_nombre.trim()) return sileo.error("Indica el cliente.");
    if (!cForm.concepto.trim()) return sileo.error("Indica el concepto del cobro.");
    if (!(Number(cForm.monto) > 0)) return sileo.error("Ingresa un monto mayor a 0.");

    savingRef.current = true;
    setSavingAction(true);
    try {
      const existing = cobros.find(x => x.id === editCobroId);
      const rec = {
        ...(existing || {}),
        id: editCobroId || ("rec" + uid()),
        contacto_id: cForm.contacto_id || null,
        deal_id: cForm.deal_id || null,
        cliente_nombre: cForm.cliente_nombre.trim(),
        cliente_telefono: cForm.cliente_telefono.trim(),
        cliente_email: cForm.cliente_email.trim(),
        concepto: cForm.concepto.trim(),
        monto: Number(cForm.monto) || 0,
        frecuencia: cForm.frecuencia || "mensual",
        proximo_cobro: cForm.proximo_cobro,
        notas: cForm.notas.trim(),
        estado: cForm.estado || "activo",
        historial_pagos: existing?.historial_pagos || [],
        creado: existing?.creado || new Date().toISOString()
      };
      const { error } = await guardarEnSupa("cobros_recurrentes", rec);
      if (!error) {
        sileo.success(editCobroId ? "Cobro actualizado" : "Cobro recurrente registrado");
        setShowCobroModal(false);
      }
    } finally {
      savingRef.current = false;
      setSavingAction(false);
    }
  };

  const registrarPagoCobro = async (cb) => {
    const months = FREQ_MONTHS[cb.frecuencia] || 1;
    const nextDate = addMonthsToYmd(cb.proximo_cobro, months);
    const hoy = new Date().toISOString().slice(0, 10);
    const updated = {
      ...cb,
      ultimo_pago: hoy,
      proximo_cobro: nextDate,
      historial_pagos: [
        { fecha: hoy, monto: Number(cb.monto) || 0, registrado_por: db.usuario?.name || "Usuario" },
        ...(cb.historial_pagos || [])
      ]
    };
    const { error } = await guardarEnSupa("cobros_recurrentes", updated);
    if (!error) {
      sileo.success(`Pago de ${money(cb.monto)} registrado. Próximo cobro: ${fdate(nextDate)}`);
      downloadPaymentReceiptPdf({
        empresa: orgName,
        numero: `REC-${String(cb.id).slice(-5).toUpperCase()}-${(cb.historial_pagos || []).length + 1}`,
        fecha: hoy,
        clienteNombre: cb.cliente_nombre,
        clienteEmail: cb.cliente_email,
        clienteTelefono: cb.cliente_telefono,
        concepto: cb.concepto,
        monto: Number(cb.monto) || 0,
        metodoPago: "Pago de renovación / suscripción",
        notas: `Próximo cobro programado: ${fdate(nextDate)}.`,
        recibidoPor: db.usuario?.name || ""
      });
    }
  };

  // --- ENLACES DE COBRO + DATOS BANCARIOS + APROBACIÓN COMPROBANTES ---
  const abrirConfigBanco = () => {
    setBankForm({ ...DEFAULT_BANK_DETAILS, ...(orgActual?.config?.datos_bancarios || {}) });
    setShowBankModal(true);
  };

  const guardarDatosBancarios = async () => {
    if (!bankForm.banco.trim() || !bankForm.numero_cuenta.trim()) {
      return sileo.error("Indica el banco y el número de cuenta.");
    }
    if (orgActual) {
      await guardarEnSupa("organizacion", {
        ...orgActual,
        config: { ...(orgActual.config || {}), datos_bancarios: { ...bankForm } }
      });
      sileo.success("Datos bancarios guardados");
    }
    setShowBankModal(false);
  };

  const abrirCrearPayLink = (prefill = {}) => {
    setPlForm({
      contacto_id: prefill.contacto_id || "",
      deal_id: prefill.deal_id || "",
      cobro_recurrente_id: prefill.cobro_recurrente_id || "",
      cliente_nombre: prefill.cliente_nombre || "",
      cliente_cedula: prefill.cliente_cedula || "",
      cliente_telefono: prefill.cliente_telefono || "",
      cliente_email: prefill.cliente_email || "",
      concepto: prefill.concepto || "",
      monto: Number(prefill.monto) || 0,
      fecha_vencimiento: prefill.fecha_vencimiento || new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10)
    });
    setShowPayLinkModal(true);
  };

  const crearEnlaceCobro = async () => {
    if (savingRef.current) return;
    if (!plForm.cliente_nombre.trim()) return sileo.error("Indica el cliente.");
    if (!plForm.concepto.trim()) return sileo.error("Indica el concepto del pago.");
    if (!(Number(plForm.monto) > 0)) return sileo.error("Ingresa un monto mayor a 0.");
    savingRef.current = true;
    setSavingAction(true);
    try {
      const token = "pay" + uid();
      const rec = {
        id: "plk" + uid(),
        token,
        contacto_id: plForm.contacto_id || null,
        deal_id: plForm.deal_id || null,
        cobro_recurrente_id: plForm.cobro_recurrente_id || null,
        cliente_nombre: plForm.cliente_nombre.trim(),
        cliente_cedula: (plForm.cliente_cedula || "").trim(),
        cliente_telefono: plForm.cliente_telefono.trim(),
        cliente_email: plForm.cliente_email.trim(),
        concepto: plForm.concepto.trim(),
        monto: Number(plForm.monto) || 0,
        fecha_vencimiento: plForm.fecha_vencimiento,
        empresa_emisora: orgName,
        datos_bancarios: { ...bankDetails },
        estado: "pendiente",
        creado: new Date().toISOString()
      };
      const { error } = await guardarEnSupa("enlaces_cobro", rec);
      if (!error) {
        sileo.success("Enlace de cobro generado");
        setShowPayLinkModal(false);
        setTab("enlaces");
      }
    } finally {
      savingRef.current = false;
      setSavingAction(false);
    }
  };

  const abrirWaPayLink = (pl) => {
    const url = buildCobroLink(pl.token || pl.id);
    const activeWa = waAccs.find(a => a.estado === "conectado" || a.ready) || waAccs[0];
    const emisor = pl.empresa_emisora || orgName;
    const banco = pl.datos_bancarios?.banco || bankDetails.banco;
    let title = `Enviar enlace de cobro · ${pl.cliente_nombre}`;
    let texto = `Hola ${pl.cliente_nombre}, aquí tienes tu enlace de pago por *${pl.concepto}* (${money(pl.monto)}).\n\nDentro encontrarás nuestros datos de *${banco}* y podrás subir la foto de tu comprobante en 1 clic para recibir tu recibo oficial:\n${url}`;

    if (pl.estado === "aprobado") {
      title = `Enviar confirmación y recibo · ${pl.cliente_nombre}`;
      texto = `¡Hola ${pl.cliente_nombre}! ✅\n\n*¡Pago Confirmado y Aprobado!*\nTu pago por *${pl.concepto}* (${money(pl.monto)}) fue verificado correctamente.\n\nPuedes descargar tu *Recibo Oficial en PDF* aquí:\n${url}\n\n¡Gracias por tu confianza en ${emisor}!`;
    } else if (pl.estado === "comprobante_subido") {
      title = `Confirmar recepción de comprobante · ${pl.cliente_nombre}`;
      texto = `Hola ${pl.cliente_nombre} 👋\n\nRecibimos tu comprobante de pago por *${pl.concepto}* (${money(pl.monto)}) y ya se encuentra *en verificación*.\n\nApenas sea aprobado podrás descargar tu *Recibo Oficial PDF* en el mismo enlace:\n${url}`;
    } else if (pl.estado === "rechazado") {
      title = `Solicitar nuevo comprobante · ${pl.cliente_nombre}`;
      texto = `Hola ${pl.cliente_nombre}, revisamos tu comprobante por *${pl.concepto}* (${money(pl.monto)}), pero tuvimos una observación:\n_${pl.motivo_rechazo || "No pudimos validar el depósito correctamente."}_\n\nPor favor vuelve a subir el comprobante desde aquí:\n${url}`;
    }

    setWaModal({
      title,
      phone: pl.cliente_telefono || "",
      accountId: activeWa?.id || "",
      dealId: pl.deal_id || null,
      texto
    });
  };

  const aprobarComprobante = async (pl) => {
    const hoy = new Date().toISOString().slice(0, 10);
    const updated = {
      ...pl,
      estado: "aprobado",
      fecha_aprobacion: hoy,
      aprobado_por: db.usuario?.name || "Administrador",
      motivo_rechazo: ""
    };
    const { error } = await guardarEnSupa("enlaces_cobro", updated);
    if (error) return;

    // Si estaba vinculado a un cobro recurrente, avanzar automáticamente la próxima fecha
    if (pl.cobro_recurrente_id) {
      const cb = cobros.find(x => x.id === pl.cobro_recurrente_id);
      if (cb) {
        const nextDate = addMonthsToYmd(cb.proximo_cobro, FREQ_MONTHS[cb.frecuencia] || 1);
        await guardarEnSupa("cobros_recurrentes", {
          ...cb,
          ultimo_pago: hoy,
          proximo_cobro: nextDate,
          historial_pagos: [
            { fecha: hoy, monto: Number(pl.monto) || Number(cb.monto) || 0, registrado_por: db.usuario?.name || "Aprobado online", referencia: pl.comprobante_referencia || "" },
            ...(cb.historial_pagos || [])
          ]
        });
      }
    }

    // Si estaba vinculado a una cuota de Plan de Pagos, marcar automáticamente esa cuota como pagada
    if (pl.plan_pago_id && pl.cuota_id) {
      const targetPlan = planes.find(x => x.id === pl.plan_pago_id);
      if (targetPlan) {
        const nextCuotas = (targetPlan.cuotas || []).map(c =>
          c.id === pl.cuota_id ? { ...c, estado: "pagada", fecha_pago: hoy } : c
        );
        await guardarEnSupa("planes_pago", { ...targetPlan, cuotas: nextCuotas });
      }
    }

    downloadPaymentReceiptPdf({
      empresa: pl.empresa_emisora || orgName,
      numero: `REC-${String(pl.token || pl.id).slice(-6).toUpperCase()}`,
      fecha: hoy,
      clienteNombre: pl.cliente_nombre,
      clienteEmail: pl.cliente_email,
      clienteTelefono: pl.cliente_telefono,
      concepto: pl.concepto,
      monto: Number(pl.monto) || 0,
      metodoPago: `Transferencia / Depósito (${pl.datos_bancarios?.banco || bankDetails.banco})`,
      notas: pl.comprobante_referencia ? `Ref bancaria: ${pl.comprobante_referencia}` : "Pago verificado y aprobado.",
      recibidoPor: db.usuario?.name || bankDetails.titular
    });

    setViewReceiptLink(null);
    sileo.success("Pago aprobado y Recibo PDF generado");
    abrirWaPayLink(updated);
  };

  const rechazarComprobante = async (pl) => {
    const updated = {
      ...pl,
      estado: "rechazado",
      motivo_rechazo: rejectReason.trim() || "No se pudo verificar el depósito. Sube una imagen más legible o confirma la referencia."
    };
    const { error } = await guardarEnSupa("enlaces_cobro", updated);
    if (!error) {
      setRejectReason("");
      setViewReceiptLink(null);
      sileo.info("Comprobante observado. El cliente puede volver a subirlo desde el mismo enlace.");
    }
  };

  // --- PLANES DE PAGO POR CUOTAS / ANTICIPOS ---
  const abrirCrearPlan = () => {
    setPlanForm({
      deal_id: "",
      contacto_id: "",
      cliente_nombre: "",
      cliente_telefono: "",
      cliente_email: "",
      concepto: "",
      monto_total: 0,
      preset: "50_50",
      cuotas: buildPresetCuotas(0, "50_50"),
      generar_enlaces: true,
      notas: ""
    });
    setShowPlanModal(true);
  };

  const onSelectPlanDeal = (dealId) => {
    const dl = (db.deals || []).find(d => d.id === dealId);
    const ct = dl ? (db.contactos || []).find(c => c.id === dl.contacto_id) : null;
    const total = Number(dl?.valor) || 0;
    setPlanForm(p => ({
      ...p,
      deal_id: dealId,
      contacto_id: ct?.id || p.contacto_id,
      cliente_nombre: ct?.nombre || p.cliente_nombre || dl?.titulo || "",
      cliente_telefono: ct?.telefono || p.cliente_telefono,
      cliente_email: ct?.email || p.cliente_email,
      concepto: dl?.titulo || p.concepto,
      monto_total: total,
      cuotas: buildPresetCuotas(total, p.preset)
    }));
  };

  const guardarPlanPagos = async () => {
    if (savingRef.current) return;
    if (!planForm.cliente_nombre.trim() || !planForm.concepto.trim()) {
      return sileo.error("Indica el cliente y el concepto del plan de pagos.");
    }
    const cleanCuotas = (planForm.cuotas || []).filter(c => Number(c.monto) > 0);
    if (cleanCuotas.length === 0) return sileo.error("Agrega al menos una cuota con monto mayor a 0.");

    savingRef.current = true;
    setSavingAction(true);
    try {
      const planId = "pln" + uid();
      const totalCalc = cleanCuotas.reduce((s, c) => s + (Number(c.monto) || 0), 0);
      const finalCuotas = [];
      const linksToCreate = [];

      for (let i = 0; i < cleanCuotas.length; i++) {
        const c = cleanCuotas[i];
        let linkId = null;
        let linkToken = null;
        if (planForm.generar_enlaces) {
          linkId = "plk" + uid() + i;
          linkToken = "pay" + uid() + i;
          linksToCreate.push({
            id: linkId,
            token: linkToken,
            contacto_id: planForm.contacto_id || null,
            deal_id: planForm.deal_id || null,
            plan_pago_id: planId,
            cuota_id: c.id,
            cliente_nombre: planForm.cliente_nombre.trim(),
            cliente_telefono: planForm.cliente_telefono.trim(),
            cliente_email: planForm.cliente_email.trim(),
            concepto: `${planForm.concepto.trim()} — ${c.descripcion}`,
            monto: Number(c.monto) || 0,
            fecha_vencimiento: c.fecha_vencimiento,
            empresa_emisora: orgName,
            datos_bancarios: { ...bankDetails },
            estado: "pendiente",
            creado: new Date().toISOString()
          });
        }
        finalCuotas.push({
          ...c,
          monto: Number(c.monto) || 0,
          estado: c.estado || "pendiente",
          enlace_cobro_id: linkId,
          enlace_cobro_token: linkToken
        });
      }

      const planRec = {
        id: planId,
        deal_id: planForm.deal_id || null,
        contacto_id: planForm.contacto_id || null,
        cliente_nombre: planForm.cliente_nombre.trim(),
        cliente_telefono: planForm.cliente_telefono.trim(),
        cliente_email: planForm.cliente_email.trim(),
        concepto: planForm.concepto.trim(),
        monto_total: totalCalc,
        cuotas: finalCuotas,
        notas: planForm.notas.trim(),
        creado: new Date().toISOString()
      };

      const { error } = await guardarEnSupa("planes_pago", planRec);
      if (error) return;
      if (linksToCreate.length > 0) {
        await guardarEnSupa("enlaces_cobro", linksToCreate);
      }
      sileo.success(`Plan de ${finalCuotas.length} cuotas creado${linksToCreate.length > 0 ? " con enlaces de cobro listos" : ""}`);
      setShowPlanModal(false);
      setTab("planes");
    } finally {
      savingRef.current = false;
      setSavingAction(false);
    }
  };

  const marcarCuotaPagada = async (plan, cuota) => {
    const hoy = new Date().toISOString().slice(0, 10);
    const nextCuotas = (plan.cuotas || []).map(c =>
      c.id === cuota.id ? { ...c, estado: "pagada", fecha_pago: hoy } : c
    );
    const { error } = await guardarEnSupa("planes_pago", { ...plan, cuotas: nextCuotas });
    if (error) return;

    if (cuota.enlace_cobro_id) {
      const linkObj = payLinks.find(l => l.id === cuota.enlace_cobro_id);
      if (linkObj && linkObj.estado !== "aprobado") {
        await guardarEnSupa("enlaces_cobro", {
          ...linkObj,
          estado: "aprobado",
          fecha_aprobacion: hoy,
          aprobado_por: db.usuario?.name || "Administrador"
        });
      }
    }

    downloadPaymentReceiptPdf({
      empresa: orgName,
      numero: `REC-${String(cuota.enlace_cobro_token || cuota.id).slice(-6).toUpperCase()}`,
      fecha: hoy,
      clienteNombre: plan.cliente_nombre,
      clienteEmail: plan.cliente_email,
      clienteTelefono: plan.cliente_telefono,
      concepto: `${plan.concepto} — ${cuota.descripcion}`,
      monto: Number(cuota.monto) || 0,
      metodoPago: `Transferencia (${bankDetails.banco})`,
      notas: `Plan de pagos: ${plan.concepto}`,
      recibidoPor: db.usuario?.name || bankDetails.titular
    });
    sileo.success("Cuota marcada como pagada y Comprobante PDF generado");
  };

  const asegurarLinkParaCuota = async (plan, cuota) => {
    if (cuota.enlace_cobro_token) return cuota.enlace_cobro_token;
    const linkId = "plk" + uid();
    const linkToken = "pay" + uid();
    await guardarEnSupa("enlaces_cobro", {
      id: linkId,
      token: linkToken,
      contacto_id: plan.contacto_id || null,
      deal_id: plan.deal_id || null,
      plan_pago_id: plan.id,
      cuota_id: cuota.id,
      cliente_nombre: plan.cliente_nombre,
      cliente_telefono: plan.cliente_telefono || "",
      cliente_email: plan.cliente_email || "",
      concepto: `${plan.concepto} — ${cuota.descripcion}`,
      monto: Number(cuota.monto) || 0,
      fecha_vencimiento: cuota.fecha_vencimiento,
      empresa_emisora: orgName,
      datos_bancarios: { ...bankDetails },
      estado: "pendiente",
      creado: new Date().toISOString()
    });
    const nextCuotas = (plan.cuotas || []).map(c =>
      c.id === cuota.id ? { ...c, enlace_cobro_id: linkId, enlace_cobro_token: linkToken } : c
    );
    await guardarEnSupa("planes_pago", { ...plan, cuotas: nextCuotas });
    return linkToken;
  };

  const abrirWaCuota = async (plan, cuota) => {
    const tok = await asegurarLinkParaCuota(plan, cuota);
    const url = buildCobroLink(tok);
    const activeWa = waAccs.find(a => a.estado === "conectado" || a.ready) || waAccs[0];
    setWaModal({
      title: `Enviar cuota · ${plan.cliente_nombre}`,
      phone: plan.cliente_telefono || "",
      accountId: activeWa?.id || "",
      dealId: plan.deal_id || null,
      texto: cuota.estado === "pagada"
        ? `Estimado/a ${plan.cliente_nombre}, confirmamos la recepción y aprobación de su cuota *${cuota.descripcion}* (${money(cuota.monto)}) correspondiente a *${plan.concepto}*.\n\nPuede descargar su Comprobante Oficial en PDF aquí:\n${url}`
        : `Estimado/a ${plan.cliente_nombre}, le compartimos la orden de pago correspondiente a *${cuota.descripcion}* de *${plan.concepto}* por *${money(cuota.monto)}* (vencimiento: ${fdate(cuota.fecha_vencimiento)}).\n\nEn el siguiente enlace encontrará nuestros datos de *${bankDetails.banco}* y podrá adjuntar su comprobante:\n${url}`
    });
  };

  const abrirProgramarRecordatorios = ({ tipo = "plan", plan = null, item = null }) => {
    const activeWa = waAccs.find(a => a.estado === "conectado" || a.ready) || waAccs[0];
    const emailAccs = db.email_accounts || [];
    const activeEmail = emailAccs.find(a => a.active) || emailAccs[0];
    const cliente = tipo === "plan" ? plan?.cliente_nombre : item?.cliente_nombre;
    const tel = tipo === "plan" ? plan?.cliente_telefono : item?.cliente_telefono;
    const mail = tipo === "plan" ? plan?.cliente_email : item?.cliente_email;
    setAutoRemModal({
      tipo,
      plan,
      item,
      cliente: cliente || "Cliente",
      canal: tel ? "whatsapp" : "email",
      accountId: tel ? (activeWa?.id || "") : (activeEmail?.id || ""),
      destino: tel || mail || "",
      hora: "09:00",
      antes3: true,
      mismoDia: true,
      despues3: true
    });
  };

  const confirmarProgramarRecordatorios = async () => {
    if (!autoRemModal || schedulingRem) return;
    const offsets = [];
    if (autoRemModal.antes3) offsets.push({ days: -3, tag: "prev3", label: "3 días antes" });
    if (autoRemModal.mismoDia) offsets.push({ days: 0, tag: "due0", label: "día de vencimiento" });
    if (autoRemModal.despues3) offsets.push({ days: 3, tag: "post3", label: "3 días después" });
    if (offsets.length === 0) return sileo.error("Selecciona al menos una regla de recordatorio.");
    if (!String(autoRemModal.destino || "").trim()) {
      return sileo.error(autoRemModal.canal === "whatsapp" ? "Indica el número de WhatsApp destino." : "Indica el correo electrónico destino.");
    }

    setSchedulingRem(true);
    try {
      // Construir lista de cuotas / cobros objetivo
      const targets = [];
      if (autoRemModal.tipo === "plan" && autoRemModal.plan) {
        const pl = autoRemModal.plan;
        for (const c of pl.cuotas || []) {
          if (!c || c.estado === "pagada" || !c.fecha_vencimiento) continue;
          const tok = await asegurarLinkParaCuota(pl, c);
          const linkObj = (db.enlaces_cobro || []).find(l => l.token === tok || l.id === c.enlace_cobro_id);
          targets.push({
            payment_link_id: linkObj?.id || c.enlace_cobro_id || null,
            plan_pago_id: pl.id,
            cuota_id: c.id,
            deal_id: pl.deal_id || null,
            contacto_id: pl.contacto_id || null,
            cliente_nombre: pl.cliente_nombre,
            concepto: `${pl.concepto} — ${c.descripcion}`,
            monto: Number(c.monto) || 0,
            fecha_vencimiento: c.fecha_vencimiento,
            url: buildCobroLink(tok)
          });
        }
      } else if (autoRemModal.item) {
        const it = autoRemModal.item;
        let url = "";
        let linkId = it.enlace?.id || null;
        if (it.enlace) {
          url = buildCobroLink(it.enlace.token || it.enlace.id);
        } else if (it.plan && it.cuota) {
          const tok = await asegurarLinkParaCuota(it.plan, it.cuota);
          url = buildCobroLink(tok);
          linkId = it.cuota.enlace_cobro_id || null;
        }
        if (it.fecha_vencimiento) {
          targets.push({
            payment_link_id: linkId,
            plan_pago_id: it.plan?.id || null,
            cuota_id: it.cuota?.id || null,
            deal_id: it.enlace?.deal_id || it.plan?.deal_id || null,
            contacto_id: it.enlace?.contacto_id || it.plan?.contacto_id || null,
            cliente_nombre: it.cliente_nombre,
            concepto: it.concepto,
            monto: it.monto,
            fecha_vencimiento: it.fecha_vencimiento,
            url
          });
        }
      }

      if (targets.length === 0) {
        sileo.info("No hay cuotas pendientes con fecha de vencimiento para programar.");
        setAutoRemModal(null);
        return;
      }

      const existingKeys = new Set(
        (db.scheduled_messages || [])
          .filter(m => m && m.estado === "pendiente" && m.cobranza_key)
          .map(m => m.cobranza_key)
      );

      const [hh, mm] = String(autoRemModal.hora || "09:00").split(":").map(Number);
      const nowMs = Date.now();
      const batch = [];

      for (const t of targets) {
        const dueBase = new Date(String(t.fecha_vencimiento).slice(0, 10) + "T12:00:00");
        if (Number.isNaN(dueBase.getTime())) continue;

        for (const off of offsets) {
          const targetDate = new Date(dueBase);
          targetDate.setDate(targetDate.getDate() + off.days);
          targetDate.setHours(Number.isFinite(hh) ? hh : 9, Number.isFinite(mm) ? mm : 0, 0, 0);

          // Si ya pasó la fecha pero la cuota ya está vencida y es el aviso post-vencimiento, agendarlo para hoy + 10 min
          if (targetDate.getTime() < nowMs - 60000) {
            if (off.days > 0 && daysUntil(t.fecha_vencimiento) < 0) {
              targetDate.setTime(nowMs + 10 * 60000);
            } else {
              continue;
            }
          }

          const cobKey = `${t.payment_link_id || `${t.plan_pago_id}_${t.cuota_id}`}_${off.tag}`;
          if (existingKeys.has(cobKey)) continue;
          existingKeys.add(cobKey);

          const texto = off.days < 0
            ? `Estimado/a ${t.cliente_nombre}, le recordamos cordialmente que su pago por ${t.concepto} (${money(t.monto)}) vence el ${fdate(t.fecha_vencimiento)}.\n\nPuede consultar los datos bancarios y subir su comprobante aquí:\n${t.url}\n\nAtentamente, ${orgName}.`
            : off.days === 0
              ? `Estimado/a ${t.cliente_nombre}, hoy (${fdate(t.fecha_vencimiento)}) vence su cuota correspondiente a ${t.concepto} por ${money(t.monto)}.\n\nAdjunte su comprobante de transferencia en el siguiente enlace para recibir su recibo oficial:\n${t.url}\n\nAtentamente, ${orgName}.`
              : `Estimado/a ${t.cliente_nombre}, registramos un saldo vencido correspondiente a ${t.concepto} por ${money(t.monto)} (vencimiento: ${fdate(t.fecha_vencimiento)}).\n\nLe agradecemos regularizar su pago y registrar su comprobante en el siguiente enlace:\n${t.url}\n\nAtentamente, ${orgName}.`;

          batch.push({
            id: "sch_" + uid() + "_" + batch.length,
            canal: autoRemModal.canal,
            account_id: autoRemModal.accountId || null,
            destino: String(autoRemModal.destino).trim(),
            contacto_id: t.contacto_id,
            contacto_nombre: t.cliente_nombre,
            deal_id: t.deal_id,
            asunto: `Recordatorio de pago: ${t.concepto}`,
            mensaje: texto,
            programado_para: targetDate.toISOString(),
            estado: "pendiente",
            cancel_on_payment: true,
            payment_link_id: t.payment_link_id,
            plan_pago_id: t.plan_pago_id,
            cuota_id: t.cuota_id,
            cobranza_key: cobKey,
            creado_por_id: db.usuario?.id || null,
            creado_por_nombre: db.usuario?.name || "Sistema",
            creado: new Date().toISOString()
          });
        }
      }

      if (batch.length === 0) {
        sileo.info("Todos los recordatorios aplicables ya estaban programados o sus fechas ya pasaron.");
        setAutoRemModal(null);
        return;
      }

      const { error } = await guardarEnSupa("scheduled_messages", batch);
      if (!error) {
        sileo.success(`${batch.length} recordatorio(s) de cobro programados con cancelación automática al pagar`);
        setAutoRemModal(null);
      }
    } finally {
      setSchedulingRem(false);
    }
  };

  // --- ENVIAR POR WHATSAPP (CON CONFIRMACIÓN) ---
  const abrirWaPortal = (pt) => {
    const url = buildPortalLink(pt.token || pt.id);
    const activeWa = waAccs.find(a => a.estado === "conectado" || a.ready) || waAccs[0];
    setWaModal({
      title: `Enviar portal a ${pt.cliente_nombre}`,
      phone: pt.cliente_telefono || "",
      accountId: activeWa?.id || "",
      dealId: pt.deal_id || null,
      texto: `Hola ${pt.cliente_nombre}, te comparto tu *Portal de Cliente* de ${orgName} donde puedes ver en tiempo real el avance de "${pt.proyecto_titulo}", tus propuestas y facturas:\n\n${url}`
    });
  };

  const abrirWaCobro = (cb) => {
    const activeWa = waAccs.find(a => a.estado === "conectado" || a.ready) || waAccs[0];
    const d = daysUntil(cb.proximo_cobro);
    const cuando = d < 0 ? `venció el ${fdate(cb.proximo_cobro)}` : d === 0 ? "vence hoy" : `vence el ${fdate(cb.proximo_cobro)}`;
    setWaModal({
      title: `Recordatorio de pago · ${cb.cliente_nombre}`,
      phone: cb.cliente_telefono || "",
      accountId: activeWa?.id || "",
      dealId: cb.deal_id || null,
      texto: `Hola ${cb.cliente_nombre}, te recordamos cordialmente que tu pago de *${cb.concepto}* por *${money(cb.monto)}* ${cuando}.\n\nAvísanos por aquí apenas realices el comprobante para registrarlo. ¡Gracias por tu confianza!`
    });
  };

  const confirmarWa = async () => {
    if (!waModal) return;
    const cleanPhone = String(waModal.phone || "").trim();
    const cleanText = String(waModal.texto || "").trim();
    if (!cleanText) return sileo.error("Escribe el mensaje.");

    const chosenAcc = waAccs.find(a => String(a.id) === String(waModal.accountId)) || waAccs[0];
    if (chosenAcc && cleanPhone) {
      setSendingWa(true);
      try {
        const r = await fetch(`${getApiUrl(db)}/api/whatsapp/send`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            accountId: chosenAcc.id,
            phone: cleanPhone,
            text: cleanText,
            dealId: waModal.dealId || null,
            org_id: db.usuario?.org_id
          })
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) {
          sileo.success("Mensaje enviado por WhatsApp");
          setWaModal(null);
          return;
        }
      } catch (_) {}
      finally {
        setSendingWa(false);
      }
    }

    const digits = cleanPhone.replace(/\D/g, "");
    const url = digits
      ? `https://wa.me/${digits}?text=${encodeURIComponent(cleanText)}`
      : `https://wa.me/?text=${encodeURIComponent(cleanText)}`;
    window.open(url, "_blank", "noopener,noreferrer");
    setWaModal(null);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <EncabezadoSeccion
        title="Portal del Cliente y Cobros Recurrentes"
        sub="Comparte avances y documentos con tus clientes y controla renovaciones y mensualidades"
        actions={
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Btn variant="secundario" size="sm" onClick={abrirConfigBanco}>
              <Ico k="credit-card" size={13} /> Datos Bancarios
            </Btn>
            {tab === "portales" ? (
              <Btn size="sm" onClick={abrirCrearPortal}><Ico k="plus" size={14} /> Nuevo Portal Cliente</Btn>
            ) : tab === "cobros" ? (
              <Btn size="sm" onClick={abrirCrearCobro}><Ico k="plus" size={14} /> Nuevo Cobro Recurrente</Btn>
            ) : tab === "planes" ? (
              <Btn size="sm" onClick={abrirCrearPlan}><Ico k="plus" size={14} /> Nuevo Plan de Pagos</Btn>
            ) : (
              <Btn size="sm" onClick={() => abrirCrearPayLink()}><Ico k="plus" size={14} /> Nuevo Enlace de Cobro</Btn>
            )}
          </div>
        }
      />

      {/* TABS CORPORATIVOS UNIFICADOS (scroll horizontal fluido en celular) */}
      <div style={{
        display: "flex", gap: 4, flexWrap: isMobile ? "nowrap" : "wrap", alignItems: "center",
        overflowX: isMobile ? "auto" : "visible", WebkitOverflowScrolling: "touch",
        borderBottom: `1px solid ${T.border}`, paddingBottom: 0
      }}>
        {[
          { id: "portales", label: "Portales", count: portals.length, icon: "link" },
          { id: "planes", label: isMobile ? "Planes" : "Planes de Pago", count: planes.length, icon: "layers" },
          { id: "cobranza", label: isMobile ? "Cobranza" : "Cobranza y Morosidad", count: carteraStats.totalCount, icon: "clock", badge: carteraStats.overdueCount, badgeText: "venc." },
          { id: "enlaces", label: isMobile ? "Enlaces" : "Enlaces de Cobro", count: payLinks.length, icon: "credit-card", badge: pendingReceiptsCount, badgeText: "aprobar" },
          { id: "cobros", label: "Recurrentes", count: cobros.filter(c => c.estado === "activo").length, icon: "calendar" }
        ].map(t => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              style={{
                display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0, whiteSpace: "nowrap",
                padding: isMobile ? "9px 11px" : "10px 14px", borderRadius: "8px 8px 0 0", fontSize: isMobile ? 12 : 12.5,
                fontWeight: active ? 700 : 600, cursor: "pointer", fontFamily: "inherit",
                background: active ? T.bg1 : "transparent",
                color: active ? T.white : T.whiteDim,
                border: "none",
                borderBottom: active ? `2px solid ${T.teal}` : "2px solid transparent",
                marginBottom: -1,
                transition: "color .15s, background .15s"
              }}
            >
              <Ico k={t.icon} size={13} />
              <span>{t.label}</span>
              <span style={{
                padding: "1px 6px", borderRadius: 99, fontSize: 10.5, fontWeight: 700,
                background: active ? T.teal : T.bg2,
                color: active ? T.btnText : T.whiteDim
              }}>
                {t.count}
              </span>
              {t.badge > 0 && (
                <span style={{ padding: "1px 6px", borderRadius: 99, background: "#DC2626", color: "#FFFFFF", fontSize: 10, fontWeight: 800 }}>
                  {t.badge} {t.badgeText || ""}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: PORTALES */}
      {tab === "portales" && (() => {
        const portalGroups = new Map();
        portals.forEach(pt => {
          const k = `${String(pt.deal_id || "").trim()}|${String(pt.cliente_nombre || "").trim().toLowerCase()}|${String(pt.proyecto_titulo || "").trim().toLowerCase()}`;
          if (!portalGroups.has(k)) portalGroups.set(k, []);
          portalGroups.get(k).push(pt);
        });
        const dupPortals = [];
        portalGroups.forEach(list => {
          if (list.length <= 1) return;
          const sorted = list.slice().sort((a, b) => new Date(a.creado || 0) - new Date(b.creado || 0));
          dupPortals.push(...sorted.slice(1));
        });
        const limpiarDupPortales = async () => {
          if (!eliminarDeSupa || dupPortals.length === 0 || cleaningDupPortals) return;
          if (!confirm(`Se encontraron ${dupPortals.length} portal(es) duplicado(s). ¿Eliminar las copias repetidas y conservar el portal principal de cada cliente?`)) return;
          setCleaningDupPortals(true);
          try {
            for (const dp of dupPortals) await eliminarDeSupa("client_portals", dp.id);
            sileo.success(`${dupPortals.length} portal(es) duplicado(s) eliminados`);
          } finally {
            setCleaningDupPortals(false);
          }
        };
        return portals.length === 0 ? (
          <Tarjeta style={{ padding: 36, textAlign: "center" }}>
            <Vacio text="Aún no has creado portales para clientes. Crea uno y comparte el enlace por WhatsApp para dar una experiencia de nivel ejecutivo." />
            <div style={{ marginTop: 14 }}>
              <Btn onClick={abrirCrearPortal}><Ico k="plus" size={14} /> Crear primer Portal</Btn>
            </div>
          </Tarjeta>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ flex: 1, minWidth: 220, position: "relative" }}>
              <Ico k="search" size={14} style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", color: T.whiteDim, pointerEvents: "none" }} />
              <Inp
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Buscar portal por cliente, cédula/RUC, proyecto o teléfono..."
                style={{ paddingLeft: 32, paddingRight: searchQuery ? 30 : 11 }}
              />
              {searchQuery && (
                <button type="button" onClick={() => setSearchQuery("")} style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", color: T.whiteDim, cursor: "pointer", padding: 2 }}>
                  <Ico k="x" size={13} />
                </button>
              )}
            </div>
          </div>
          {dupPortals.length > 0 && eliminarDeSupa && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 14px", borderRadius: 6, background: "rgba(185,28,28,0.06)", border: "1px solid rgba(185,28,28,0.22)", flexWrap: "wrap" }}>
              <span style={{ fontSize: 12.5, color: T.whiteOff }}>Se detectaron <strong>{dupPortals.length}</strong> portales duplicados para el mismo cliente/proyecto.</span>
              <Btn variant="peligro" size="sm" onClick={limpiarDupPortales} disabled={cleaningDupPortals}>
                <Ico k="trash" size={12} /> {cleaningDupPortals ? "Limpiando..." : `Limpiar duplicados (${dupPortals.length})`}
              </Btn>
            </div>
          )}
          {filteredPortals.length === 0 ? (
            <Tarjeta style={{ padding: 28, textAlign: "center" }}>
              <Vacio text={`No se encontraron portales para "${searchQuery}".`} />
            </Tarjeta>
          ) : (
          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 310px), 1fr))", gap: 14 }}>
            {filteredPortals.map(pt => {
              const dl = (db.deals || []).find(d => d.id === pt.deal_id);
              const pl = dl ? (db.pipelines || []).find(p => p.id === dl.pipeline_id) : null;
              const stage = pl?.etapas?.find(e => e.id === dl?.etapa_id);
              return (
                <Tarjeta key={pt.id} style={{ padding: 16, display: "flex", flexDirection: "column", gap: 11, background: T.bg1 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                    <div>
                      <div style={{ fontSize: 15, fontWeight: 700, color: T.white }}>{pt.cliente_nombre}</div>
                      <div style={{ fontSize: 12, color: T.whiteDim, marginTop: 2 }}>{pt.proyecto_titulo}</div>
                    </div>
                    {stage && (
                      <span style={{ fontSize: 10, fontWeight: 700, padding: "3px 8px", borderRadius: 99, background: T.bg2, border: `1px solid ${T.borderHi}`, color: T.white, textTransform: "uppercase" }}>
                        {stage.nombre}
                      </span>
                    )}
                  </div>

                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", fontSize: 11, color: T.whiteDim }}>
                    {pt.mostrar_etapas !== false && <span style={{ padding: "2px 7px", borderRadius: 5, background: T.bg0, border: `1px solid ${T.border}` }}>Progreso en vivo</span>}
                    {pt.mostrar_cotizaciones !== false && <span style={{ padding: "2px 7px", borderRadius: 5, background: T.bg0, border: `1px solid ${T.border}` }}>Propuestas PDF</span>}
                    {pt.mostrar_facturas !== false && <span style={{ padding: "2px 7px", borderRadius: 5, background: T.bg0, border: `1px solid ${T.border}` }}>Facturas</span>}
                  </div>

                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginTop: "auto" }}>
                    <Btn size="sm" onClick={() => abrirWaPortal(pt)} style={{ height: 29, fontSize: 11.5 }}>
                      <Ico k="phone" size={12} /> WhatsApp
                    </Btn>
                    <Btn variant="secundario" size="sm" onClick={async () => {
                      const u = buildPortalLink(pt.token || pt.id);
                      try { await navigator.clipboard.writeText(u); sileo.success("Enlace del portal copiado"); } catch (_) { window.prompt("Copia el enlace:", u); }
                    }} style={{ height: 29, fontSize: 11.5 }}>
                      <Ico k="copy" size={12} /> Copiar Link
                    </Btn>
                    <Btn variant="secundario" size="sm" onClick={() => window.open(buildPortalLink(pt.token || pt.id), "_blank")} style={{ height: 29, fontSize: 11.5 }}>
                      <Ico k="eye" size={12} /> Ver
                    </Btn>
                    <Btn variant="secundario" size="sm" onClick={() => abrirEditarPortal(pt)} style={{ height: 29, fontSize: 11.5 }}>
                      <Ico k="edit" size={12} />
                    </Btn>
                    {eliminarDeSupa && (
                      <Btn variant="fantasma" size="sm" onClick={() => { if (confirm(`¿Eliminar el portal de ${pt.cliente_nombre}?`)) eliminarDeSupa("client_portals", pt.id); }} style={{ height: 29, color: T.red, marginLeft: "auto" }}>
                        <Ico k="trash" size={12} />
                      </Btn>
                    )}
                  </div>
                </Tarjeta>
              );
            })}
          </div>
          )}
          </div>
        );
      })()}

      {/* TAB 2: COBROS RECURRENTES */}
      {tab === "cobros" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="crm-grid-4-mobile-2" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
            {[
              { label: "MRR Estimado", val: money(Math.round(mrr)), color: T.green },
              { label: "Activos", val: cobros.filter(c => c.estado === "activo").length, color: T.white },
              { label: "Próximos 7 días", val: cobrosProximos.length, color: T.amber },
              { label: "Vencidos", val: cobrosVencidos.length, color: cobrosVencidos.length > 0 ? T.red : T.whiteDim }
            ].map((k, i) => (
              <Tarjeta key={i} style={{ padding: "14px 16px", background: T.bg1 }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: T.whiteDim, textTransform: "uppercase" }}>{k.label}</div>
                <div style={{ fontSize: 22, fontWeight: 800, color: k.color, marginTop: 4, fontVariantNumeric: "tabular-nums" }}>{k.val}</div>
              </Tarjeta>
            ))}
          </div>

          {cobros.length === 0 ? (
            <Tarjeta style={{ padding: 36, textAlign: "center" }}>
              <Vacio text="Aún no tienes mensualidades ni renovaciones configuradas. Agrega tus clientes recurrentes para recibir alertas automáticas antes de cada cobro." />
              <div style={{ marginTop: 14 }}>
                <Btn onClick={abrirCrearCobro}><Ico k="plus" size={14} /> Agregar Cobro Recurrente</Btn>
              </div>
            </Tarjeta>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ position: "relative" }}>
                <Ico k="search" size={14} style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", color: T.whiteDim, pointerEvents: "none" }} />
                <Inp
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Buscar cobro recurrente por cliente, cédula/RUC, concepto o teléfono..."
                  style={{ paddingLeft: 32, paddingRight: searchQuery ? 30 : 11 }}
                />
                {searchQuery && (
                  <button type="button" onClick={() => setSearchQuery("")} style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", color: T.whiteDim, cursor: "pointer", padding: 2 }}>
                    <Ico k="x" size={13} />
                  </button>
                )}
              </div>
              {filteredCobros.length === 0 && (
                <Tarjeta style={{ padding: 28, textAlign: "center" }}>
                  <Vacio text={`No se encontraron cobros recurrentes para "${searchQuery}".`} />
                </Tarjeta>
              )}
              {filteredCobros.map(cb => {
                const d = daysUntil(cb.proximo_cobro);
                const pausado = cb.estado !== "activo";
                const badge = pausado
                  ? { txt: "Pausado", bg: T.bg2, color: T.whiteDim, border: T.border }
                  : d < 0
                    ? { txt: `Vencido hace ${Math.abs(d)}d`, bg: T.redS, color: T.red, border: T.red }
                    : d === 0
                      ? { txt: "Vence hoy", bg: T.amberS, color: T.amber, border: T.amber }
                      : d <= 7
                        ? { txt: `Vence en ${d} días`, bg: T.amberS, color: T.amber, border: T.amber }
                        : { txt: `Al día (${fdate(cb.proximo_cobro)})`, bg: T.greenS, color: T.green, border: T.green };

                return (
                  <Tarjeta key={cb.id} style={{ padding: 15, background: T.bg1, display: "flex", flexDirection: "column", gap: 10 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <span style={{ fontSize: 14.5, fontWeight: 700, color: T.white }}>{cb.cliente_nombre}</span>
                          <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 99, background: badge.bg, color: badge.color, border: `1px solid ${badge.border}` }}>
                            {badge.txt}
                          </span>
                          <span style={{ fontSize: 10.5, fontWeight: 600, color: T.whiteDim }}>{FREQ_LABEL[cb.frecuencia] || "Mensual"}</span>
                        </div>
                        <div style={{ fontSize: 12.5, color: T.whiteOff, marginTop: 3 }}>{cb.concepto}</div>
                        <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 2 }}>
                          Próximo cobro: <strong>{fdate(cb.proximo_cobro)}</strong>
                          {cb.ultimo_pago ? ` · Último pago: ${fdate(cb.ultimo_pago)}` : ""}
                          {(cb.historial_pagos || []).length > 0 ? ` · ${cb.historial_pagos.length} pagos registrados` : ""}
                        </div>
                      </div>
                      <div style={{ fontSize: 19, fontWeight: 800, color: T.white, fontVariantNumeric: "tabular-nums" }}>
                        {money(cb.monto)}
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                      {!pausado && (
                        <Btn size="sm" variant="exito" onClick={() => registrarPagoCobro(cb)} style={{ height: 29, fontSize: 11.5 }}>
                          <Ico k="check" size={12} /> Registrar Pago + Recibo PDF
                        </Btn>
                      )}
                      {(cb.historial_pagos || []).length > 0 && (
                        <Btn
                          size="sm"
                          variant="secundario"
                          onClick={() => {
                            const last = cb.historial_pagos[0];
                            downloadPaymentReceiptPdf({
                              empresa: orgName,
                              numero: `REC-${String(cb.id).slice(-5).toUpperCase()}-${cb.historial_pagos.length}`,
                              fecha: last.fecha || cb.ultimo_pago || new Date().toISOString(),
                              clienteNombre: cb.cliente_nombre,
                              clienteEmail: cb.cliente_email,
                              clienteTelefono: cb.cliente_telefono,
                              concepto: cb.concepto,
                              monto: Number(last.monto || cb.monto) || 0,
                              metodoPago: "Pago registrado",
                              notas: `Próximo cobro: ${fdate(cb.proximo_cobro)}`,
                              recibidoPor: last.registrado_por || db.usuario?.name || ""
                            });
                            sileo.success("Recibo de pago PDF descargado");
                          }}
                          style={{ height: 29, fontSize: 11.5 }}
                        >
                          <Ico k="download" size={12} /> Recibo PDF
                        </Btn>
                      )}
                      <Btn size="sm" onClick={() => abrirWaCobro(cb)} style={{ height: 29, fontSize: 11.5 }}>
                        <Ico k="phone" size={12} /> Recordar por WhatsApp
                      </Btn>
                      <Btn
                        size="sm"
                        variant="secundario"
                        onClick={() => abrirCrearPayLink({
                          contacto_id: cb.contacto_id,
                          deal_id: cb.deal_id,
                          cobro_recurrente_id: cb.id,
                          cliente_nombre: cb.cliente_nombre,
                          cliente_telefono: cb.cliente_telefono,
                          cliente_email: cb.cliente_email,
                          concepto: cb.concepto,
                          monto: cb.monto,
                          fecha_vencimiento: cb.proximo_cobro
                        })}
                        style={{ height: 29, fontSize: 11.5 }}
                      >
                        <Ico k="link" size={12} /> Generar Link de Cobro
                      </Btn>
                      <Btn size="sm" variant="secundario" onClick={() => abrirEditarCobro(cb)} style={{ height: 29, fontSize: 11.5 }}>
                        <Ico k="edit" size={12} /> Editar
                      </Btn>
                      <Btn size="sm" variant="fantasma" onClick={() => guardarEnSupa("cobros_recurrentes", { ...cb, estado: pausado ? "activo" : "pausado" })} style={{ height: 29, fontSize: 11.5 }}>
                        {pausado ? "Reanudar" : "Pausar"}
                      </Btn>
                      {eliminarDeSupa && (
                        <Btn size="sm" variant="fantasma" onClick={() => { if (confirm(`¿Eliminar cobro de ${cb.cliente_nombre}?`)) eliminarDeSupa("cobros_recurrentes", cb.id); }} style={{ height: 29, color: T.red, marginLeft: "auto" }}>
                          <Ico k="trash" size={12} />
                        </Btn>
                      )}
                    </div>
                  </Tarjeta>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: ENLACES DE COBRO + COMPROBANTES (AGRUPADO POR CLIENTE) */}
      {tab === "enlaces" && (() => {
        // Agrupar enlaces filtrados por cliente para una vista ordenada y sin repeticiones
        const groupsMap = new Map();
        filteredPayLinks.forEach(pl => {
          const clientKey = String(pl.cliente_nombre || "Sin cliente").trim().toLowerCase();
          if (!groupsMap.has(clientKey)) {
            const meta = getClientMeta(pl);
            groupsMap.set(clientKey, {
              key: clientKey,
              nombre: pl.cliente_nombre || "Sin cliente",
              cedula: meta.cedula,
              telefono: pl.cliente_telefono || "",
              items: [],
              pagado: 0,
              pendiente: 0,
              porAprobar: 0
            });
          }
          const g = groupsMap.get(clientKey);
          g.items.push(pl);
          const amt = Number(pl.monto) || 0;
          if (pl.estado === "aprobado") g.pagado += amt;
          else g.pendiente += amt;
          if (pl.estado === "comprobante_subido") g.porAprobar += 1;
          if (!g.cedula) g.cedula = getClientMeta(pl).cedula;
          if (!g.telefono && pl.cliente_telefono) g.telefono = pl.cliente_telefono;
        });
        const clientGroups = Array.from(groupsMap.values());
        const allCollapsed = clientGroups.length > 0 && clientGroups.every(g => Boolean(collapsedClients[`enlaces:${g.key}`]));
        const toggleAllLinkGroups = () => {
          const next = { ...collapsedClients };
          clientGroups.forEach(g => { next[`enlaces:${g.key}`] = !allCollapsed; });
          setCollapsedClients(next);
        };

        const stMap = {
          pendiente: { label: "Pendiente", bg: T.bg2, color: T.whiteDim, border: T.border },
          comprobante_subido: { label: "Por aprobar", bg: T.amberS, color: T.amber, border: T.amber },
          aprobado: { label: "Aprobado", bg: T.greenS, color: T.green, border: T.green },
          rechazado: { label: "Rechazado", bg: T.redS, color: T.red, border: T.red }
        };

        return (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {/* FRANJA COMPACTA DE CUENTA BANCARIA */}
          <div style={{
            padding: "9px 14px", borderRadius: 8, background: T.bg1, border: `1px solid ${T.border}`,
            display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, fontSize: 12
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", color: T.whiteDim }}>
              <Ico k="credit-card" size={14} style={{ color: T.white }} />
              <strong style={{ color: T.white }}>{bankDetails.banco}</strong>
              <span>· {bankDetails.tipo_cuenta} N° <strong style={{ color: T.whiteOff }}>{bankDetails.numero_cuenta}</strong></span>
              <span>· {bankDetails.titular} (CI/RUC: {bankDetails.cedula})</span>
            </div>
            <Btn variant="fantasma" size="sm" onClick={abrirConfigBanco} style={{ height: 26, fontSize: 11.5 }}>
              <Ico k="edit" size={11} /> Cambiar cuenta
            </Btn>
          </div>

          {payLinks.length === 0 ? (
            <Tarjeta style={{ padding: 36, textAlign: "center" }}>
              <Vacio text="Aún no has generado enlaces de cobro. Crea uno para que tu cliente copie tus datos de Banco Pichincha y suba su comprobante en 1 clic." />
              <div style={{ marginTop: 14 }}>
                <Btn onClick={() => abrirCrearPayLink()}><Ico k="plus" size={14} /> Generar primer Enlace de Cobro</Btn>
              </div>
            </Tarjeta>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {/* BUSCADOR Y FILTROS COMPACTOS */}
              <Tarjeta style={{ padding: "11px 14px", background: T.bg1, display: "flex", flexDirection: "column", gap: 9 }}>
                <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1.6fr 1fr auto", gap: 8, alignItems: "center" }}>
                  <div style={{ position: "relative" }}>
                    <Ico k="search" size={14} style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", color: T.whiteDim, pointerEvents: "none" }} />
                    <Inp
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      placeholder="Buscar por cliente, cédula/RUC, concepto, teléfono o ref..."
                      style={{ paddingLeft: 32, paddingRight: searchQuery ? 30 : 11 }}
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery("")}
                        title="Limpiar búsqueda"
                        style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", color: T.whiteDim, cursor: "pointer", padding: 2 }}
                      >
                        <Ico k="x" size={13} />
                      </button>
                    )}
                  </div>
                  <Sel value={linkClienteFilter} onChange={e => setLinkClienteFilter(e.target.value)}>
                    <option value="todos">Todos los clientes ({uniquePayLinkClients.length})</option>
                    {uniquePayLinkClients.map(name => (
                      <option key={name} value={name}>{name}</option>
                    ))}
                  </Sel>
                  {clientGroups.length > 1 && (
                    <Btn size="sm" variant="secundario" onClick={toggleAllLinkGroups} style={{ height: 34, whiteSpace: "nowrap" }}>
                      {allCollapsed ? "Expandir todos" : "Contraer todos"}
                    </Btn>
                  )}
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                    {[
                      { id: "todos", label: `Todos (${payLinkCounts.todos})` },
                      { id: "pendiente", label: `Pendientes (${payLinkCounts.pendiente})` },
                      { id: "comprobante_subido", label: `Por aprobar (${payLinkCounts.comprobante_subido})`, highlight: payLinkCounts.comprobante_subido > 0 },
                      { id: "aprobado", label: `Aprobados (${payLinkCounts.aprobado})` },
                      { id: "rechazado", label: `Rechazados (${payLinkCounts.rechazado})` },
                      { id: "vencido", label: `Vencidos (${payLinkCounts.vencido})` }
                    ].map(f => {
                      const active = linkEstadoFilter === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setLinkEstadoFilter(f.id)}
                          style={{
                            padding: "4px 10px",
                            borderRadius: 6,
                            fontSize: 11.5,
                            fontWeight: 600,
                            cursor: "pointer",
                            fontFamily: "inherit",
                            background: active ? T.teal : (f.highlight ? T.amberS : T.bg0),
                            color: active ? T.btnText : (f.highlight ? T.amber : T.whiteOff),
                            border: `1px solid ${active ? T.teal : (f.highlight ? T.amber : T.border)}`
                          }}
                        >
                          {f.label}
                        </button>
                      );
                    })}
                  </div>

                  {(searchQuery || linkEstadoFilter !== "todos" || linkClienteFilter !== "todos") && (
                    <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 11.5, color: T.whiteDim }}>
                      <span>
                        <strong style={{ color: T.white }}>{filteredPayLinks.length}</strong> enlaces ·{" "}
                        <strong style={{ color: T.white, fontVariantNumeric: "tabular-nums" }}>
                          {money(filteredPayLinks.reduce((s, x) => s + (Number(x.monto) || 0), 0))}
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => { setSearchQuery(""); setLinkEstadoFilter("todos"); setLinkClienteFilter("todos"); }}
                        style={{ background: "none", border: "none", color: T.teal, fontSize: 11.5, fontWeight: 700, cursor: "pointer", padding: 0, fontFamily: "inherit", textDecoration: "underline" }}
                      >
                        Limpiar
                      </button>
                    </div>
                  )}
                </div>
              </Tarjeta>

              {clientGroups.length === 0 ? (
                <Tarjeta style={{ padding: 32, textAlign: "center" }}>
                  <Vacio text="No hay enlaces de cobro que coincidan con tu búsqueda o filtro actual." />
                  <div style={{ marginTop: 10 }}>
                    <Btn size="sm" variant="secundario" onClick={() => { setSearchQuery(""); setLinkEstadoFilter("todos"); setLinkClienteFilter("todos"); }}>
                      Ver todos los enlaces
                    </Btn>
                  </div>
                </Tarjeta>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {clientGroups.map(group => {
                    const isCollapsed = Boolean(collapsedClients[`enlaces:${group.key}`]);
                    const totalClient = group.pagado + group.pendiente;
                    const pctPaid = totalClient > 0 ? Math.round((group.pagado / totalClient) * 100) : 0;
                    return (
                      <Tarjeta key={group.key} style={{ padding: 0, overflow: "hidden", background: T.bg1 }}>
                        {/* CABECERA DEL CLIENTE */}
                        <div
                          onClick={() => toggleClientCollapse("enlaces", group.key)}
                          style={{
                            padding: "13px 16px", cursor: "pointer", userSelect: "none",
                            display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap",
                            background: T.bg0, borderBottom: isCollapsed ? "none" : `1px solid ${T.border}`
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: 11, minWidth: 200 }}>
                            <div style={{
                              width: 34, height: 34, borderRadius: "50%", background: T.bg2, border: `1px solid ${T.borderHi}`,
                              color: T.white, fontSize: 12, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0
                            }}>
                              {getInitials(group.nombre)}
                            </div>
                            <div>
                              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                                <strong style={{ fontSize: 14.5, color: T.white }}>{group.nombre}</strong>
                                <span style={{ fontSize: 11, fontWeight: 700, padding: "1px 7px", borderRadius: 99, background: T.bg2, color: T.whiteDim }}>
                                  {group.items.length} {group.items.length === 1 ? "cobro" : "cobros"}
                                </span>
                                {group.porAprobar > 0 && (
                                  <span style={{ fontSize: 10.5, fontWeight: 700, padding: "1px 7px", borderRadius: 99, background: T.amberS, color: T.amber, border: `1px solid ${T.amber}` }}>
                                    {group.porAprobar} por aprobar
                                  </span>
                                )}
                              </div>
                              <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 1 }}>
                                {[group.cedula ? `CI/RUC: ${group.cedula}` : null, group.telefono || null, `${pctPaid}% recaudado`].filter(Boolean).join(" · ")}
                              </div>
                            </div>
                          </div>

                          <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
                            <div style={{ display: "flex", gap: 14, fontSize: 12, fontVariantNumeric: "tabular-nums" }}>
                              <span>Cobrado: <strong style={{ color: T.green }}>{money(group.pagado)}</strong></span>
                              <span>Pendiente: <strong style={{ color: group.pendiente > 0 ? T.amber : T.whiteDim }}>{money(group.pendiente)}</strong></span>
                            </div>
                            <Ico k={isCollapsed ? "chevron-down" : "chevron-up"} size={15} style={{ color: T.whiteDim }} />
                          </div>
                        </div>

                        {/* TABLA EN ESCRITORIO / FILAS COMPACTAS EN CELULAR */}
                        {!isCollapsed && (
                          isMobile ? (
                            <div style={{ display: "flex", flexDirection: "column" }}>
                              {group.items.map((pl, idx) => {
                                const st = stMap[pl.estado || "pendiente"] || stMap.pendiente;
                                const overdue = pl.estado !== "aprobado" && daysUntil(pl.fecha_vencimiento) < 0;
                                return (
                                  <div key={pl.id} style={{ padding: "12px 14px", borderBottom: idx < group.items.length - 1 ? `1px solid ${T.border}` : "none", display: "flex", flexDirection: "column", gap: 7 }}>
                                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                                      <div style={{ fontSize: 12.5, lineHeight: 1.35, flex: 1 }}>{renderConceptBoldCuota(pl.concepto)}</div>
                                      <div style={{ fontSize: 15, fontWeight: 800, color: T.white, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                                        {money(pl.monto)}
                                      </div>
                                    </div>
                                    <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap", fontSize: 11.5, color: T.whiteDim }}>
                                      <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 99, background: overdue && pl.estado === "pendiente" ? T.redS : st.bg, color: overdue && pl.estado === "pendiente" ? T.red : st.color, border: `1px solid ${overdue && pl.estado === "pendiente" ? T.red : st.border}` }}>
                                        {overdue && pl.estado === "pendiente" ? "Vencido" : st.label}
                                      </span>
                                      {pl.fecha_vencimiento && <span style={{ color: overdue ? T.red : T.whiteDim }}>Vence: {fdate(pl.fecha_vencimiento)}</span>}
                                      {pl.comprobante_referencia && <span>Ref: {pl.comprobante_referencia}</span>}
                                    </div>
                                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", paddingTop: 2 }}>
                                      {pl.estado === "comprobante_subido" && (
                                        <Btn size="sm" variant="exito" onClick={() => { setRejectReason(""); setViewReceiptLink(pl); }} style={{ height: 32, fontSize: 11.5 }}>
                                          <Ico k="eye" size={12} /> Aprobar
                                        </Btn>
                                      )}
                                      <Btn size="sm" onClick={() => abrirWaPayLink(pl)} style={{ height: 32, fontSize: 11.5 }}>
                                        <Ico k="phone" size={12} /> WhatsApp
                                      </Btn>
                                      {pl.estado === "aprobado" && (
                                        <Btn
                                          size="sm"
                                          variant="secundario"
                                          onClick={() => {
                                            downloadPaymentReceiptPdf({
                                              empresa: pl.empresa_emisora || orgName,
                                              numero: `REC-${String(pl.token || pl.id).slice(-6).toUpperCase()}`,
                                              fecha: pl.fecha_aprobacion || new Date().toISOString().slice(0, 10),
                                              clienteNombre: pl.cliente_nombre,
                                              clienteEmail: pl.cliente_email,
                                              clienteTelefono: pl.cliente_telefono,
                                              concepto: pl.concepto,
                                              monto: Number(pl.monto) || 0,
                                              metodoPago: `Transferencia (${pl.datos_bancarios?.banco || bankDetails.banco})`,
                                              notas: pl.comprobante_referencia ? `Ref: ${pl.comprobante_referencia}` : "",
                                              recibidoPor: pl.aprobado_por || db.usuario?.name || ""
                                            });
                                            sileo.success("Recibo PDF descargado");
                                          }}
                                          style={{ height: 32, fontSize: 11.5 }}
                                        >
                                          <Ico k="download" size={12} /> PDF
                                        </Btn>
                                      )}
                                      {pl.comprobante_data && pl.estado !== "comprobante_subido" && (
                                        <Btn size="sm" variant="secundario" onClick={() => setViewReceiptLink(pl)} style={{ height: 32, padding: "0 9px" }}>
                                          <Ico k="image" size={13} />
                                        </Btn>
                                      )}
                                      <Btn
                                        size="sm"
                                        variant="secundario"
                                        onClick={async () => {
                                          const u = buildCobroLink(pl.token || pl.id);
                                          try { await navigator.clipboard.writeText(u); sileo.success("Link de cobro copiado"); } catch (_) { window.prompt("Copia el link:", u); }
                                        }}
                                        style={{ height: 32, padding: "0 9px" }}
                                      >
                                        <Ico k="copy" size={13} />
                                      </Btn>
                                      <Btn size="sm" variant="secundario" onClick={() => window.open(buildCobroLink(pl.token || pl.id), "_blank")} style={{ height: 32, padding: "0 9px" }}>
                                        <Ico k="eye" size={13} />
                                      </Btn>
                                      {eliminarDeSupa && (
                                        <Btn size="sm" variant="fantasma" onClick={() => { if (confirm(`¿Eliminar enlace de cobro de ${pl.cliente_nombre}?`)) eliminarDeSupa("enlaces_cobro", pl.id); }} style={{ height: 32, padding: "0 8px", color: T.red, marginLeft: "auto" }}>
                                          <Ico k="trash" size={13} />
                                        </Btn>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                          <div style={{ overflowX: "auto" }}>
                            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                              <thead>
                                <tr style={{ background: T.bg1, borderBottom: `1px solid ${T.border}`, color: T.whiteDim, fontSize: 10.5, textTransform: "uppercase", letterSpacing: ".04em" }}>
                                  <th style={{ padding: "8px 14px", textAlign: "left" }}>Concepto / Cuota</th>
                                  <th style={{ padding: "8px 10px", textAlign: "center", whiteSpace: "nowrap" }}>Vencimiento</th>
                                  <th style={{ padding: "8px 10px", textAlign: "center" }}>Estado</th>
                                  <th style={{ padding: "8px 12px", textAlign: "right" }}>Monto</th>
                                  <th style={{ padding: "8px 14px", textAlign: "right" }}>Acciones</th>
                                </tr>
                              </thead>
                              <tbody>
                                {group.items.map((pl, idx) => {
                                  const st = stMap[pl.estado || "pendiente"] || stMap.pendiente;
                                  const overdue = pl.estado !== "aprobado" && daysUntil(pl.fecha_vencimiento) < 0;
                                  return (
                                    <tr key={pl.id} style={{ borderBottom: idx < group.items.length - 1 ? `1px solid ${T.border}` : "none" }}>
                                      <td style={{ padding: "10px 14px", minWidth: 230 }}>
                                        <div style={{ fontSize: 12.5, lineHeight: 1.35 }}>{renderConceptBoldCuota(pl.concepto)}</div>
                                        {(pl.comprobante_referencia || pl.fecha_aprobacion) && (
                                          <div style={{ fontSize: 11, color: T.whiteDim, marginTop: 2 }}>
                                            {[pl.comprobante_referencia ? `Ref: ${pl.comprobante_referencia}` : null, pl.fecha_aprobacion ? `Aprobado: ${fdate(pl.fecha_aprobacion)}` : null].filter(Boolean).join(" · ")}
                                          </div>
                                        )}
                                      </td>
                                      <td style={{ padding: "10px 10px", textAlign: "center", whiteSpace: "nowrap", fontSize: 12, color: overdue ? T.red : T.whiteDim, fontWeight: overdue ? 700 : 500 }}>
                                        {pl.fecha_vencimiento ? fdate(pl.fecha_vencimiento) : "—"}
                                      </td>
                                      <td style={{ padding: "10px 10px", textAlign: "center", whiteSpace: "nowrap" }}>
                                        <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 99, background: overdue && pl.estado === "pendiente" ? T.redS : st.bg, color: overdue && pl.estado === "pendiente" ? T.red : st.color, border: `1px solid ${overdue && pl.estado === "pendiente" ? T.red : st.border}` }}>
                                          {overdue && pl.estado === "pendiente" ? "Vencido" : st.label}
                                        </span>
                                      </td>
                                      <td style={{ padding: "10px 12px", textAlign: "right", whiteSpace: "nowrap", fontWeight: 800, color: T.white, fontVariantNumeric: "tabular-nums" }}>
                                        {money(pl.monto)}
                                      </td>
                                      <td style={{ padding: "10px 14px", textAlign: "right", whiteSpace: "nowrap" }}>
                                        <div style={{ display: "inline-flex", gap: 5, alignItems: "center", justifyContent: "flex-end" }}>
                                          {pl.estado === "comprobante_subido" && (
                                            <Btn size="sm" variant="exito" onClick={() => { setRejectReason(""); setViewReceiptLink(pl); }} style={{ height: 27, fontSize: 11 }}>
                                              <Ico k="eye" size={11} /> Aprobar
                                            </Btn>
                                          )}
                                          {pl.estado === "aprobado" && (
                                            <Btn
                                              size="sm"
                                              variant="secundario"
                                              title="Descargar Recibo PDF"
                                              onClick={() => {
                                                downloadPaymentReceiptPdf({
                                                  empresa: pl.empresa_emisora || orgName,
                                                  numero: `REC-${String(pl.token || pl.id).slice(-6).toUpperCase()}`,
                                                  fecha: pl.fecha_aprobacion || new Date().toISOString().slice(0, 10),
                                                  clienteNombre: pl.cliente_nombre,
                                                  clienteEmail: pl.cliente_email,
                                                  clienteTelefono: pl.cliente_telefono,
                                                  concepto: pl.concepto,
                                                  monto: Number(pl.monto) || 0,
                                                  metodoPago: `Transferencia (${pl.datos_bancarios?.banco || bankDetails.banco})`,
                                                  notas: pl.comprobante_referencia ? `Ref: ${pl.comprobante_referencia}` : "",
                                                  recibidoPor: pl.aprobado_por || db.usuario?.name || ""
                                                });
                                                sileo.success("Recibo PDF descargado");
                                              }}
                                              style={{ height: 27, fontSize: 11 }}
                                            >
                                              <Ico k="download" size={11} /> PDF
                                            </Btn>
                                          )}
                                          {pl.comprobante_data && pl.estado !== "comprobante_subido" && (
                                            <Btn size="sm" variant="secundario" title="Ver comprobante subido" onClick={() => setViewReceiptLink(pl)} style={{ height: 27, padding: "0 7px" }}>
                                              <Ico k="image" size={12} />
                                            </Btn>
                                          )}
                                          <Btn size="sm" onClick={() => abrirWaPayLink(pl)} title="Enviar por WhatsApp" style={{ height: 27, fontSize: 11 }}>
                                            <Ico k="phone" size={11} /> WA
                                          </Btn>
                                          <Btn
                                            size="sm"
                                            variant="secundario"
                                            title="Copiar enlace de cobro"
                                            onClick={async () => {
                                              const u = buildCobroLink(pl.token || pl.id);
                                              try { await navigator.clipboard.writeText(u); sileo.success("Link de cobro copiado"); } catch (_) { window.prompt("Copia el link:", u); }
                                            }}
                                            style={{ height: 27, padding: "0 7px" }}
                                          >
                                            <Ico k="copy" size={12} />
                                          </Btn>
                                          <Btn size="sm" variant="secundario" title="Abrir enlace público" onClick={() => window.open(buildCobroLink(pl.token || pl.id), "_blank")} style={{ height: 27, padding: "0 7px" }}>
                                            <Ico k="eye" size={12} />
                                          </Btn>
                                          {eliminarDeSupa && (
                                            <Btn size="sm" variant="fantasma" title="Eliminar enlace" onClick={() => { if (confirm(`¿Eliminar enlace de cobro de ${pl.cliente_nombre}?`)) eliminarDeSupa("enlaces_cobro", pl.id); }} style={{ height: 27, padding: "0 6px", color: T.red }}>
                                              <Ico k="trash" size={12} />
                                            </Btn>
                                          )}
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                          )
                        )}
                      </Tarjeta>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
        );
      })()}

      {/* TAB 4: PLANES DE PAGO POR CUOTAS Y ANTICIPOS */}
      {tab === "planes" && (() => {
        const totContratado = planes.reduce((s, p) => s + (Number(p.monto_total) || 0), 0);
        const totCobrado = planes.reduce((s, p) => s + (p.cuotas || []).filter(c => c.estado === "pagada").reduce((a, c) => a + (Number(c.monto) || 0), 0), 0);
        const totSaldo = Math.max(0, totContratado - totCobrado);
        const cuotasVencidas = planes.reduce((s, p) => s + (p.cuotas || []).filter(c => c.estado !== "pagada" && daysUntil(c.fecha_vencimiento) < 0).length, 0);
        return (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div className="crm-grid-4-mobile-2" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
              {[
                { label: "Total Contratado", val: money(totContratado), color: T.white },
                { label: "Total Cobrado", val: money(totCobrado), color: T.green },
                { label: "Saldo Pendiente", val: money(totSaldo), color: T.amber },
                { label: "Cuotas Vencidas", val: cuotasVencidas, color: cuotasVencidas > 0 ? T.red : T.whiteDim }
              ].map((k, i) => (
                <Tarjeta key={i} style={{ padding: "14px 16px", background: T.bg1 }}>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".04em" }}>{k.label}</div>
                  <div style={{ fontSize: 21, fontWeight: 800, color: k.color, marginTop: 4, fontVariantNumeric: "tabular-nums" }}>{k.val}</div>
                </Tarjeta>
              ))}
            </div>

            {planes.length === 0 ? (
              <Tarjeta style={{ padding: 36, textAlign: "center" }}>
                <Vacio text="Aún no tienes planes de cuotas o anticipos. Divide cualquier proyecto en hitos (ej. 50% / 25% / 25%), cobra cada cuota con su enlace y emite el Estado de Cuenta oficial en PDF." />
                <div style={{ marginTop: 14 }}>
                  <Btn onClick={abrirCrearPlan}><Ico k="plus" size={14} /> Crear primer Plan de Pagos</Btn>
                </div>
              </Tarjeta>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div style={{ position: "relative" }}>
                  <Ico k="search" size={14} style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", color: T.whiteDim, pointerEvents: "none" }} />
                  <Inp
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="Buscar plan de pagos por cliente, cédula/RUC, concepto o teléfono..."
                    style={{ paddingLeft: 32, paddingRight: searchQuery ? 30 : 11 }}
                  />
                  {searchQuery && (
                    <button type="button" onClick={() => setSearchQuery("")} style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", color: T.whiteDim, cursor: "pointer", padding: 2 }}>
                      <Ico k="x" size={13} />
                    </button>
                  )}
                </div>
                {filteredPlanes.length === 0 && (
                  <Tarjeta style={{ padding: 28, textAlign: "center" }}>
                    <Vacio text={`No se encontraron planes de pago para "${searchQuery}".`} />
                  </Tarjeta>
                )}
                {filteredPlanes.map(plan => {
                  const cuotas = plan.cuotas || [];
                  const total = Number(plan.monto_total) || cuotas.reduce((s, c) => s + (Number(c.monto) || 0), 0);
                  const pagado = cuotas.filter(c => c.estado === "pagada").reduce((s, c) => s + (Number(c.monto) || 0), 0);
                  const saldo = Math.max(0, total - pagado);
                  const pct = total > 0 ? Math.round((pagado / total) * 100) : 0;
                  return (
                    <Tarjeta key={plan.id} style={{ padding: 18, background: T.bg1, display: "flex", flexDirection: "column", gap: 12 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <span style={{ fontSize: 15, fontWeight: 800, color: T.white }}>{plan.cliente_nombre}</span>
                            <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 4, background: saldo <= 0 ? T.greenS : T.bg2, color: saldo <= 0 ? T.green : T.whiteDim, border: `1px solid ${saldo <= 0 ? T.green : T.border}` }}>
                              {saldo <= 0 ? "LIQUIDADO" : `${pct}% COBRADO`}
                            </span>
                          </div>
                          <div style={{ fontSize: 12.5, color: T.whiteOff, marginTop: 2 }}>{plan.concepto}</div>
                          <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 2, fontVariantNumeric: "tabular-nums" }}>
                            Contratado: <strong>{money(total)}</strong> · Abonado: <strong style={{ color: T.green }}>{money(pagado)}</strong> · Saldo: <strong style={{ color: saldo > 0 ? T.amber : T.green }}>{money(saldo)}</strong>
                          </div>
                        </div>

                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          {saldo > 0 && (
                            <Btn
                              size="sm"
                              onClick={() => abrirProgramarRecordatorios({ tipo: "plan", plan })}
                            >
                              <Ico k="bell" size={12} /> Programar recordatorios
                            </Btn>
                          )}
                          <Btn
                            size="sm"
                            variant="secundario"
                            onClick={() => {
                              downloadAccountStatementPdf({ plan, empresa: orgName, bank: bankDetails, emitidoPor: db.usuario?.name || "" });
                              sileo.success("Estado de Cuenta PDF generado");
                            }}
                          >
                            <Ico k="download" size={12} /> Estado de Cuenta PDF
                          </Btn>
                          {eliminarDeSupa && (
                            <Btn
                              size="sm"
                              variant="fantasma"
                              onClick={() => { if (confirm(`¿Eliminar el plan de pagos de ${plan.cliente_nombre}?`)) eliminarDeSupa("planes_pago", plan.id); }}
                              style={{ color: T.red }}
                            >
                              <Ico k="trash" size={12} />
                            </Btn>
                          )}
                        </div>
                      </div>

                      <div style={{ height: 5, borderRadius: 3, background: T.bg2, overflow: "hidden" }}>
                        <div style={{ height: "100%", width: `${pct}%`, background: saldo <= 0 ? T.green : T.teal, transition: "width .3s ease" }} />
                      </div>

                      {isMobile ? (
                        <div style={{ display: "flex", flexDirection: "column", border: `1px solid ${T.border}`, borderRadius: 7, overflow: "hidden" }}>
                          {cuotas.map((c, idx) => {
                            const linkedPay = c.enlace_cobro_id ? payLinks.find(l => l.id === c.enlace_cobro_id) : null;
                            const isPaid = c.estado === "pagada" || linkedPay?.estado === "aprobado";
                            const inReview = !isPaid && linkedPay?.estado === "comprobante_subido";
                            const overdue = !isPaid && daysUntil(c.fecha_vencimiento) < 0;
                            return (
                              <div key={c.id || idx} style={{ padding: "11px 12px", borderBottom: idx < cuotas.length - 1 ? `1px solid ${T.border}` : "none", background: T.bg0, display: "flex", flexDirection: "column", gap: 6 }}>
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                                  <strong style={{ fontSize: 13, color: T.white }}>{c.descripcion}</strong>
                                  <strong style={{ fontSize: 14, color: T.white, fontVariantNumeric: "tabular-nums" }}>{money(c.monto)}</strong>
                                </div>
                                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 11.5 }}>
                                  <span style={{
                                    fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 4,
                                    background: isPaid ? T.greenS : inReview ? T.amberS : overdue ? T.redS : T.bg2,
                                    color: isPaid ? T.green : inReview ? T.amber : overdue ? T.red : T.whiteDim
                                  }}>
                                    {isPaid ? "PAGADA" : inReview ? "COMPROBANTE SUBIDO" : overdue ? "VENCIDA" : "PENDIENTE"}
                                  </span>
                                  <span style={{ color: overdue ? T.red : T.whiteDim }}>Vence: {c.fecha_vencimiento ? fdate(c.fecha_vencimiento) : "—"}</span>
                                </div>
                                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", paddingTop: 2 }}>
                                  {inReview && linkedPay && (
                                    <Btn size="sm" variant="exito" onClick={() => { setRejectReason(""); setViewReceiptLink(linkedPay); }} style={{ height: 30, fontSize: 11.5 }}>
                                      Revisar
                                    </Btn>
                                  )}
                                  {!isPaid && (
                                    <Btn size="sm" variant="secundario" onClick={() => marcarCuotaPagada(plan, c)} style={{ height: 30, fontSize: 11.5 }}>
                                      Marcar Pagada
                                    </Btn>
                                  )}
                                  <Btn size="sm" onClick={() => abrirWaCuota(plan, { ...c, estado: isPaid ? "pagada" : c.estado })} style={{ height: 30, fontSize: 11.5 }}>
                                    <Ico k="phone" size={11} /> WA
                                  </Btn>
                                  <Btn
                                    size="sm"
                                    variant="secundario"
                                    onClick={async () => {
                                      const tok = await asegurarLinkParaCuota(plan, c);
                                      const u = buildCobroLink(tok);
                                      try { await navigator.clipboard.writeText(u); sileo.success("Enlace de cuota copiado"); } catch (_) { window.prompt("Copia el enlace:", u); }
                                    }}
                                    style={{ height: 30, padding: "0 9px" }}
                                  >
                                    <Ico k="copy" size={12} />
                                  </Btn>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                      <div style={{ overflowX: "auto", border: `1px solid ${T.border}`, borderRadius: 6 }}>
                        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                          <thead>
                            <tr style={{ background: T.bg0, borderBottom: `1px solid ${T.border}`, color: T.whiteDim, fontSize: 10.5, textTransform: "uppercase", letterSpacing: ".04em" }}>
                              <th style={{ padding: "8px 10px", textAlign: "left" }}>Cuota / Hito</th>
                              <th style={{ padding: "8px 10px", textAlign: "center" }}>Vencimiento</th>
                              <th style={{ padding: "8px 10px", textAlign: "right" }}>Importe</th>
                              <th style={{ padding: "8px 10px", textAlign: "center" }}>Estado</th>
                              <th style={{ padding: "8px 10px", textAlign: "right" }}>Acciones</th>
                            </tr>
                          </thead>
                          <tbody>
                            {cuotas.map((c, idx) => {
                              const linkedPay = c.enlace_cobro_id ? payLinks.find(l => l.id === c.enlace_cobro_id) : null;
                              const isPaid = c.estado === "pagada" || linkedPay?.estado === "aprobado";
                              const inReview = !isPaid && linkedPay?.estado === "comprobante_subido";
                              const overdue = !isPaid && daysUntil(c.fecha_vencimiento) < 0;
                              return (
                                <tr key={c.id || idx} style={{ borderBottom: idx < cuotas.length - 1 ? `1px solid ${T.border}` : "none" }}>
                                  <td style={{ padding: "9px 10px", fontWeight: 600, color: T.white }}>{c.descripcion}</td>
                                  <td style={{ padding: "9px 10px", textAlign: "center", color: overdue ? T.red : T.whiteDim }}>{c.fecha_vencimiento ? fdate(c.fecha_vencimiento) : "—"}</td>
                                  <td style={{ padding: "9px 10px", textAlign: "right", fontWeight: 700, color: T.white, fontVariantNumeric: "tabular-nums" }}>{money(c.monto)}</td>
                                  <td style={{ padding: "9px 10px", textAlign: "center" }}>
                                    <span style={{
                                      fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 4,
                                      background: isPaid ? T.greenS : inReview ? T.amberS : overdue ? T.redS : T.bg2,
                                      color: isPaid ? T.green : inReview ? T.amber : overdue ? T.red : T.whiteDim
                                    }}>
                                      {isPaid ? "PAGADA" : inReview ? "COMPROBANTE SUBIDO" : overdue ? "VENCIDA" : "PENDIENTE"}
                                    </span>
                                  </td>
                                  <td style={{ padding: "9px 10px", textAlign: "right" }}>
                                    <div style={{ display: "inline-flex", gap: 5, flexWrap: "wrap", justifyContent: "flex-end" }}>
                                      {inReview && linkedPay && (
                                        <Btn size="sm" variant="exito" onClick={() => { setRejectReason(""); setViewReceiptLink(linkedPay); }} style={{ height: 26, fontSize: 11 }}>
                                          Revisar
                                        </Btn>
                                      )}
                                      {!isPaid && (
                                        <Btn size="sm" variant="secundario" onClick={() => marcarCuotaPagada(plan, c)} style={{ height: 26, fontSize: 11 }}>
                                          Marcar Pagada
                                        </Btn>
                                      )}
                                      <Btn size="sm" onClick={() => abrirWaCuota(plan, { ...c, estado: isPaid ? "pagada" : c.estado })} style={{ height: 26, fontSize: 11 }}>
                                        <Ico k="phone" size={11} /> WA
                                      </Btn>
                                      <Btn
                                        size="sm"
                                        variant="secundario"
                                        onClick={async () => {
                                          const tok = await asegurarLinkParaCuota(plan, c);
                                          const u = buildCobroLink(tok);
                                          try { await navigator.clipboard.writeText(u); sileo.success("Enlace de cuota copiado"); } catch (_) { window.prompt("Copia el enlace:", u); }
                                        }}
                                        style={{ height: 26, fontSize: 11 }}
                                        title="Copiar enlace de cobro"
                                      >
                                        <Ico k="copy" size={11} />
                                      </Btn>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      )}
                    </Tarjeta>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* TAB 5: CENTRO DE COBRANZA AUTOMÁTICA Y CONTROL DE MOROSIDAD (AGRUPADO POR CLIENTE) */}
      {tab === "cobranza" && (() => {
        const cobGroupsMap = new Map();
        filteredCartera.forEach(item => {
          const ck = String(item.cliente_nombre || "Sin cliente").trim().toLowerCase();
          if (!cobGroupsMap.has(ck)) {
            cobGroupsMap.set(ck, {
              key: ck,
              nombre: item.cliente_nombre || "Sin cliente",
              cedula: item.cliente_cedula || "",
              telefono: item.cliente_telefono || "",
              items: [],
              totalMonto: 0,
              minDias: 99999,
              hasReview: false,
              overdueCount: 0,
              primaryPlan: item.plan || null
            });
          }
          const g = cobGroupsMap.get(ck);
          g.items.push(item);
          g.totalMonto += Number(item.monto) || 0;
          if (item.dias < g.minDias) g.minDias = item.dias;
          if (item.estado === "comprobante_subido") g.hasReview = true;
          if (item.dias < 0 && item.estado !== "comprobante_subido") g.overdueCount += 1;
          if (!g.primaryPlan && item.plan) g.primaryPlan = item.plan;
          if (!g.cedula && item.cliente_cedula) g.cedula = item.cliente_cedula;
          if (!g.telefono && item.cliente_telefono) g.telefono = item.cliente_telefono;
        });

        // Ordenar clientes por urgencia (más vencido primero) y cuotas dentro de cada cliente por vencimiento ascendente
        const cobClientGroups = Array.from(cobGroupsMap.values())
          .map(g => ({ ...g, items: g.items.slice().sort((a, b) => a.dias - b.dias) }))
          .sort((a, b) => a.minDias - b.minDias);

        const allCobCollapsed = cobClientGroups.length > 0 && cobClientGroups.every(g => Boolean(collapsedClients[`cobranza:${g.key}`]));
        const toggleAllCobGroups = () => {
          const next = { ...collapsedClients };
          cobClientGroups.forEach(g => { next[`cobranza:${g.key}`] = !allCobCollapsed; });
          setCollapsedClients(next);
        };

        const getUrgBadge = (item) => {
          const isReview = item.estado === "comprobante_subido";
          const label = isReview
            ? "Por aprobar"
            : item.dias < 0
              ? `Vencida ${Math.abs(item.dias)}d`
              : item.dias === 0
                ? "Vence hoy"
                : item.dias <= 3
                  ? `Vence en ${item.dias}d`
                  : `Al día (${item.dias}d)`;
          const color = isReview
            ? T.amber
            : item.dias < -15
              ? "#991B1B"
              : item.dias < 0
                ? T.red
                : item.dias <= 3
                  ? T.amber
                  : T.green;
          return { isReview, label, color };
        };

        return (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(auto-fit, minmax(165px, 1fr))", gap: 8 }}>
            {[
              { id: "todos", label: "Cartera Pendiente", val: money(carteraStats.totalMonto), sub: `${carteraStats.totalCount} cobros · ${cobClientGroups.length} clientes`, color: T.white },
              { id: "por_vencer", label: "Por Vencer (0–3 días)", val: money(carteraStats.porVencer.monto), sub: `${carteraStats.porVencer.count} cobros`, color: T.amber },
              { id: "mora_1_15", label: "Vencidas 1–15 días", val: money(carteraStats.mora1_15.monto), sub: `${carteraStats.mora1_15.count} cobros`, color: "#EA580C" },
              { id: "mora_16_30", label: "Vencidas 16–30 días", val: money(carteraStats.mora16_30.monto), sub: `${carteraStats.mora16_30.count} cobros`, color: T.red },
              { id: "mora_30_plus", label: "Morosidad +30 días", val: money(carteraStats.mora30.monto), sub: `${carteraStats.mora30.count} cobros`, color: "#991B1B" }
            ].map((card, cardIdx) => {
              const active = moraBucket === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => setMoraBucket(card.id)}
                  style={{
                    textAlign: "left", padding: isMobile ? "11px 12px" : "12px 14px", borderRadius: 9, cursor: "pointer", fontFamily: "inherit",
                    gridColumn: isMobile && cardIdx === 0 ? "1 / -1" : undefined,
                    background: active ? T.bg2 : T.bg1,
                    border: `1.5px solid ${active ? T.teal : T.border}`
                  }}
                >
                  <div style={{ fontSize: 10, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".03em" }}>{card.label}</div>
                  <div style={{ fontSize: isMobile ? 17 : 19, fontWeight: 800, color: card.color, marginTop: 3, fontVariantNumeric: "tabular-nums" }}>{card.val}</div>
                  <div style={{ fontSize: 11, color: T.whiteDim, marginTop: 2 }}>{card.sub}</div>
                </button>
              );
            })}
          </div>

          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", justifyContent: "space-between" }}>
            <div style={{ flex: 1, minWidth: 220, position: "relative" }}>
              <Ico k="search" size={14} style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", color: T.whiteDim, pointerEvents: "none" }} />
              <Inp
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Buscar en cobranza por cliente, cédula/RUC, concepto o teléfono..."
                style={{ paddingLeft: 32 }}
              />
            </div>

            <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
              <div style={{ display: "inline-flex", background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 7, padding: 2 }}>
                {[
                  { id: "cliente", label: "Por Cliente" },
                  { id: "fecha", label: "Por Fecha" }
                ].map(v => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setCobranzaViewMode(v.id)}
                    style={{
                      padding: "4px 10px", borderRadius: 5, border: "none", fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
                      background: cobranzaViewMode === v.id ? T.teal : "transparent",
                      color: cobranzaViewMode === v.id ? T.btnText : T.whiteDim
                    }}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
              {cobranzaViewMode === "cliente" && cobClientGroups.length > 1 && (
                <Btn size="sm" variant="secundario" onClick={toggleAllCobGroups} style={{ height: 32 }}>
                  {allCobCollapsed ? "Expandir todos" : "Contraer todos"}
                </Btn>
              )}
              <span style={{ fontSize: 11.5, color: T.whiteDim, padding: "5px 10px", borderRadius: 7, background: T.bg1, border: `1px solid ${T.border}` }}>
                Avisos activos: <strong style={{ color: T.white }}>{pendingScheduledReminders.length}</strong>
              </span>
              {(moraBucket !== "todos" || searchQuery) && (
                <Btn size="sm" variant="secundario" onClick={() => { setMoraBucket("todos"); setSearchQuery(""); }} style={{ height: 32 }}>
                  Limpiar
                </Btn>
              )}
            </div>
          </div>

          {filteredCartera.length === 0 ? (
            <Tarjeta style={{ padding: 36, textAlign: "center" }}>
              <Vacio text={carteraItems.length === 0 ? "Excelente: no tienes cobros ni cuotas pendientes en cartera." : "No hay registros en esta categoría de vencimiento."} />
            </Tarjeta>
          ) : cobranzaViewMode === "cliente" ? (
            /* VISTA AGRUPADA POR CLIENTE */
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {cobClientGroups.map(group => {
                const isCollapsed = Boolean(collapsedClients[`cobranza:${group.key}`]);
                const nextDueItem = group.items[0];
                const groupBadge = group.hasReview
                  ? { label: "Comprobante por aprobar", color: T.amber }
                  : group.overdueCount > 0
                    ? { label: `${group.overdueCount} vencida${group.overdueCount === 1 ? "" : "s"}`, color: T.red }
                    : group.minDias <= 3
                      ? { label: `Próximo en ${Math.max(0, group.minDias)}d`, color: T.amber }
                      : { label: "Al día", color: T.green };

                return (
                  <Tarjeta key={group.key} style={{ padding: 0, overflow: "hidden", background: T.bg1 }}>
                    {/* CABECERA EJECUTIVA DEL CLIENTE */}
                    <div
                      onClick={() => toggleClientCollapse("cobranza", group.key)}
                      style={{
                        padding: "13px 16px", cursor: "pointer", userSelect: "none",
                        display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap",
                        background: T.bg0, borderBottom: isCollapsed ? "none" : `1px solid ${T.border}`
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 11, minWidth: 210 }}>
                        <div style={{
                          width: 34, height: 34, borderRadius: "50%", background: T.bg2, border: `1px solid ${T.borderHi}`,
                          color: T.white, fontSize: 12, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0
                        }}>
                          {getInitials(group.nombre)}
                        </div>
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <strong style={{ fontSize: 14.5, color: T.white }}>{group.nombre}</strong>
                            <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 99, color: groupBadge.color, background: T.bg1, border: `1px solid ${groupBadge.color}` }}>
                              {groupBadge.label}
                            </span>
                            <span style={{ fontSize: 11, color: T.whiteDim, fontWeight: 600 }}>
                              {group.items.length} {group.items.length === 1 ? "cuota pendiente" : "cuotas pendientes"}
                            </span>
                          </div>
                          <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 1 }}>
                            {[
                              group.cedula ? `CI/RUC: ${group.cedula}` : null,
                              group.telefono || null,
                              nextDueItem?.fecha_vencimiento ? `Próx. vencimiento: ${fdate(nextDueItem.fecha_vencimiento)}` : null
                            ].filter(Boolean).join(" · ")}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }} onClick={e => e.stopPropagation()}>
                        <div style={{ textAlign: "right", marginRight: 6 }}>
                          <div style={{ fontSize: 10, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase" }}>Saldo pendiente</div>
                          <div style={{ fontSize: 16, fontWeight: 800, color: T.white, fontVariantNumeric: "tabular-nums" }}>{money(group.totalMonto)}</div>
                        </div>
                        {group.primaryPlan && (
                          <>
                            <Btn size="sm" variant="secundario" onClick={() => abrirProgramarRecordatorios({ tipo: "plan", plan: group.primaryPlan })} style={{ height: 28, fontSize: 11.5 }}>
                              <Ico k="bell" size={11} /> Programar plan
                            </Btn>
                            <Btn
                              size="sm"
                              variant="secundario"
                              onClick={() => {
                                downloadAccountStatementPdf({ plan: group.primaryPlan, empresa: orgName, bank: bankDetails, emitidoPor: db.usuario?.name || "" });
                                sileo.success("Estado de Cuenta PDF generado");
                              }}
                              style={{ height: 28, fontSize: 11.5 }}
                            >
                              <Ico k="download" size={11} /> Estado PDF
                            </Btn>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => toggleClientCollapse("cobranza", group.key)}
                          style={{ background: "none", border: "none", color: T.whiteDim, cursor: "pointer", padding: 4, display: "flex" }}
                        >
                          <Ico k={isCollapsed ? "chevron-down" : "chevron-up"} size={15} />
                        </button>
                      </div>
                    </div>

                    {/* TABLA EN ESCRITORIO / FILAS COMPACTAS EN CELULAR */}
                    {!isCollapsed && (
                      isMobile ? (
                        <div style={{ display: "flex", flexDirection: "column" }}>
                          {group.items.map((item, idx) => {
                            const ub = getUrgBadge(item);
                            return (
                              <div key={item.key} style={{ padding: "12px 14px", borderBottom: idx < group.items.length - 1 ? `1px solid ${T.border}` : "none", display: "flex", flexDirection: "column", gap: 6 }}>
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                                  <div style={{ fontSize: 12.5, lineHeight: 1.35, flex: 1 }}>{renderConceptBoldCuota(item.concepto)}</div>
                                  <div style={{ fontSize: 15, fontWeight: 800, color: T.white, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                                    {money(item.monto)}
                                  </div>
                                </div>
                                <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap", fontSize: 11.5 }}>
                                  <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 99, color: ub.color, background: T.bg0, border: `1px solid ${ub.color}` }}>
                                    {ub.label}
                                  </span>
                                  <span style={{ color: item.dias < 0 ? T.red : T.whiteDim }}>
                                    Vence: {item.fecha_vencimiento ? fdate(item.fecha_vencimiento) : "—"}
                                  </span>
                                  {item.schedCount > 0 && (
                                    <span style={{ color: T.whiteDim }}>· {item.schedCount} aviso{item.schedCount === 1 ? "" : "s"}</span>
                                  )}
                                </div>
                                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", paddingTop: 2 }}>
                                  {ub.isReview && item.enlace && (
                                    <Btn size="sm" variant="exito" onClick={() => { setRejectReason(""); setViewReceiptLink(item.enlace); }} style={{ height: 32, fontSize: 11.5 }}>
                                      Revisar
                                    </Btn>
                                  )}
                                  {item.enlace ? (
                                    <Btn size="sm" onClick={() => abrirWaPayLink(item.enlace)} style={{ height: 32, fontSize: 11.5 }}>
                                      <Ico k="phone" size={12} /> Cobrar WA
                                    </Btn>
                                  ) : item.plan && item.cuota ? (
                                    <Btn size="sm" onClick={() => abrirWaCuota(item.plan, item.cuota)} style={{ height: 32, fontSize: 11.5 }}>
                                      <Ico k="phone" size={12} /> Cobrar WA
                                    </Btn>
                                  ) : null}
                                  {!ub.isReview && (
                                    <Btn size="sm" variant="secundario" onClick={() => abrirProgramarRecordatorios({ tipo: "item", item })} style={{ height: 32, fontSize: 11.5 }}>
                                      <Ico k="bell" size={12} /> Avisos
                                    </Btn>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                      <div style={{ overflowX: "auto" }}>
                        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                          <thead>
                            <tr style={{ background: T.bg1, borderBottom: `1px solid ${T.border}`, color: T.whiteDim, fontSize: 10.5, textTransform: "uppercase", letterSpacing: ".04em" }}>
                              <th style={{ padding: "8px 14px", textAlign: "left" }}>Concepto / Cuota</th>
                              <th style={{ padding: "8px 10px", textAlign: "center" }}>Vencimiento</th>
                              <th style={{ padding: "8px 10px", textAlign: "center" }}>Situación</th>
                              <th style={{ padding: "8px 12px", textAlign: "right" }}>Monto</th>
                              <th style={{ padding: "8px 14px", textAlign: "right" }}>Acciones</th>
                            </tr>
                          </thead>
                          <tbody>
                            {group.items.map((item, idx) => {
                              const ub = getUrgBadge(item);
                              return (
                                <tr key={item.key} style={{ borderBottom: idx < group.items.length - 1 ? `1px solid ${T.border}` : "none" }}>
                                  <td style={{ padding: "10px 14px", minWidth: 230 }}>
                                    <div style={{ fontSize: 12.5 }}>{renderConceptBoldCuota(item.concepto)}</div>
                                    {item.schedCount > 0 && (
                                      <div style={{ fontSize: 10.5, color: T.whiteDim, marginTop: 2 }}>
                                        {item.schedCount} recordatorio{item.schedCount === 1 ? "" : "s"} programado{item.schedCount === 1 ? "" : "s"}
                                      </div>
                                    )}
                                  </td>
                                  <td style={{ padding: "10px 10px", textAlign: "center", whiteSpace: "nowrap", fontSize: 12, color: item.dias < 0 ? T.red : T.whiteDim, fontWeight: item.dias < 0 ? 700 : 500 }}>
                                    {item.fecha_vencimiento ? fdate(item.fecha_vencimiento) : "—"}
                                  </td>
                                  <td style={{ padding: "10px 10px", textAlign: "center", whiteSpace: "nowrap" }}>
                                    <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 99, color: ub.color, background: T.bg0, border: `1px solid ${ub.color}` }}>
                                      {ub.label}
                                    </span>
                                  </td>
                                  <td style={{ padding: "10px 12px", textAlign: "right", whiteSpace: "nowrap", fontWeight: 800, color: T.white, fontVariantNumeric: "tabular-nums" }}>
                                    {money(item.monto)}
                                  </td>
                                  <td style={{ padding: "10px 14px", textAlign: "right", whiteSpace: "nowrap" }}>
                                    <div style={{ display: "inline-flex", gap: 5, alignItems: "center" }}>
                                      {ub.isReview && item.enlace && (
                                        <Btn size="sm" variant="exito" onClick={() => { setRejectReason(""); setViewReceiptLink(item.enlace); }} style={{ height: 27, fontSize: 11 }}>
                                          Revisar
                                        </Btn>
                                      )}
                                      {item.enlace ? (
                                        <Btn size="sm" onClick={() => abrirWaPayLink(item.enlace)} style={{ height: 27, fontSize: 11 }}>
                                          <Ico k="phone" size={11} /> Cobrar WA
                                        </Btn>
                                      ) : item.plan && item.cuota ? (
                                        <Btn size="sm" onClick={() => abrirWaCuota(item.plan, item.cuota)} style={{ height: 27, fontSize: 11 }}>
                                          <Ico k="phone" size={11} /> Cobrar WA
                                        </Btn>
                                      ) : null}
                                      {!ub.isReview && (
                                        <Btn size="sm" variant="secundario" onClick={() => abrirProgramarRecordatorios({ tipo: "item", item })} style={{ height: 27, fontSize: 11 }}>
                                          <Ico k="bell" size={11} /> Avisos
                                        </Btn>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      )
                    )}
                  </Tarjeta>
                );
              })}
            </div>
          ) : isMobile ? (
            /* VISTA CRONOLÓGICA COMPACTA EN CELULAR */
            <Tarjeta style={{ padding: 0, overflow: "hidden", background: T.bg1 }}>
              {filteredCartera.map((item, idx) => {
                const ub = getUrgBadge(item);
                return (
                  <div key={item.key} style={{ padding: "12px 14px", borderBottom: idx < filteredCartera.length - 1 ? `1px solid ${T.border}` : "none", display: "flex", flexDirection: "column", gap: 6 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                      <div style={{ flex: 1 }}>
                        <strong style={{ fontSize: 13.5, color: T.white }}>{item.cliente_nombre}</strong>
                        <div style={{ fontSize: 12, marginTop: 2 }}>{renderConceptBoldCuota(item.concepto)}</div>
                      </div>
                      <strong style={{ fontSize: 15, color: T.white, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{money(item.monto)}</strong>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap", fontSize: 11.5 }}>
                      <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 99, color: ub.color, background: T.bg0, border: `1px solid ${ub.color}` }}>
                        {ub.label}
                      </span>
                      <span style={{ color: item.dias < 0 ? T.red : T.whiteDim }}>Vence: {item.fecha_vencimiento ? fdate(item.fecha_vencimiento) : "—"}</span>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", paddingTop: 2 }}>
                      {ub.isReview && item.enlace && (
                        <Btn size="sm" variant="exito" onClick={() => { setRejectReason(""); setViewReceiptLink(item.enlace); }} style={{ height: 32, fontSize: 11.5 }}>
                          Revisar
                        </Btn>
                      )}
                      {item.enlace ? (
                        <Btn size="sm" onClick={() => abrirWaPayLink(item.enlace)} style={{ height: 32, fontSize: 11.5 }}>
                          <Ico k="phone" size={12} /> Cobrar WA
                        </Btn>
                      ) : item.plan && item.cuota ? (
                        <Btn size="sm" onClick={() => abrirWaCuota(item.plan, item.cuota)} style={{ height: 32, fontSize: 11.5 }}>
                          <Ico k="phone" size={12} /> Cobrar WA
                        </Btn>
                      ) : null}
                      {!ub.isReview && (
                        <Btn size="sm" variant="secundario" onClick={() => abrirProgramarRecordatorios({ tipo: "item", item })} style={{ height: 32, fontSize: 11.5 }}>
                          <Ico k="bell" size={12} /> Avisos
                        </Btn>
                      )}
                    </div>
                  </div>
                );
              })}
            </Tarjeta>
          ) : (
            /* VISTA CRONOLÓGICA EN TABLA LIMPIA */
            <Tarjeta style={{ padding: 0, overflow: "hidden", background: T.bg1 }}>
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                  <thead>
                    <tr style={{ background: T.bg0, borderBottom: `1px solid ${T.border}`, color: T.whiteDim, fontSize: 10.5, textTransform: "uppercase", letterSpacing: ".04em" }}>
                      <th style={{ padding: "9px 14px", textAlign: "left" }}>Cliente</th>
                      <th style={{ padding: "9px 12px", textAlign: "left" }}>Concepto / Cuota</th>
                      <th style={{ padding: "9px 10px", textAlign: "center" }}>Vencimiento</th>
                      <th style={{ padding: "9px 10px", textAlign: "center" }}>Situación</th>
                      <th style={{ padding: "9px 12px", textAlign: "right" }}>Monto</th>
                      <th style={{ padding: "9px 14px", textAlign: "right" }}>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCartera.map((item, idx) => {
                      const ub = getUrgBadge(item);
                      return (
                        <tr key={item.key} style={{ borderBottom: idx < filteredCartera.length - 1 ? `1px solid ${T.border}` : "none" }}>
                          <td style={{ padding: "10px 14px", whiteSpace: "nowrap" }}>
                            <strong style={{ color: T.white }}>{item.cliente_nombre}</strong>
                            {item.cliente_cedula && <div style={{ fontSize: 10.5, color: T.whiteDim }}>CI: {item.cliente_cedula}</div>}
                          </td>
                          <td style={{ padding: "10px 12px" }}>{renderConceptBoldCuota(item.concepto)}</td>
                          <td style={{ padding: "10px 10px", textAlign: "center", whiteSpace: "nowrap", color: item.dias < 0 ? T.red : T.whiteDim }}>
                            {item.fecha_vencimiento ? fdate(item.fecha_vencimiento) : "—"}
                          </td>
                          <td style={{ padding: "10px 10px", textAlign: "center", whiteSpace: "nowrap" }}>
                            <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 99, color: ub.color, background: T.bg0, border: `1px solid ${ub.color}` }}>
                              {ub.label}
                            </span>
                          </td>
                          <td style={{ padding: "10px 12px", textAlign: "right", fontWeight: 800, color: T.white, fontVariantNumeric: "tabular-nums" }}>
                            {money(item.monto)}
                          </td>
                          <td style={{ padding: "10px 14px", textAlign: "right", whiteSpace: "nowrap" }}>
                            <div style={{ display: "inline-flex", gap: 5 }}>
                              {ub.isReview && item.enlace && (
                                <Btn size="sm" variant="exito" onClick={() => { setRejectReason(""); setViewReceiptLink(item.enlace); }} style={{ height: 27, fontSize: 11 }}>
                                  Revisar
                                </Btn>
                              )}
                              {item.enlace ? (
                                <Btn size="sm" onClick={() => abrirWaPayLink(item.enlace)} style={{ height: 27, fontSize: 11 }}>
                                  <Ico k="phone" size={11} /> WA
                                </Btn>
                              ) : item.plan && item.cuota ? (
                                <Btn size="sm" onClick={() => abrirWaCuota(item.plan, item.cuota)} style={{ height: 27, fontSize: 11 }}>
                                  <Ico k="phone" size={11} /> WA
                                </Btn>
                              ) : null}
                              {!ub.isReview && (
                                <Btn size="sm" variant="secundario" onClick={() => abrirProgramarRecordatorios({ tipo: "item", item })} style={{ height: 27, fontSize: 11 }}>
                                  <Ico k="bell" size={11} />
                                </Btn>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Tarjeta>
          )}
        </div>
        );
      })()}

      {/* MODAL CREAR PLAN DE PAGOS */}
      <Modal open={showPlanModal} onClose={() => setShowPlanModal(false)} title="Nuevo Plan de Pagos / Cuotas" width={660}>
        <div style={{ display: "flex", flexDirection: "column", gap: 13 }}>
          <Campo label="Vincular desde Negocio / Deal (opcional)">
            <Sel value={planForm.deal_id} onChange={e => onSelectPlanDeal(e.target.value)}>
              <option value="">— Seleccionar negocio —</option>
              {(db.deals || []).map(d => <option key={d.id} value={d.id}>{d.titulo} ({money(d.valor || 0)})</option>)}
            </Sel>
          </Campo>

          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Cliente *">
              <Inp value={planForm.cliente_nombre} onChange={e => setPlanForm(p => ({ ...p, cliente_nombre: e.target.value }))} placeholder="Nombre completo" />
            </Campo>
            <Campo label="WhatsApp del cliente">
              <Inp value={planForm.cliente_telefono} onChange={e => setPlanForm(p => ({ ...p, cliente_telefono: e.target.value }))} placeholder="+593 99..." />
            </Campo>
          </div>

          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 10 }}>
            <Campo label="Proyecto / Concepto General *">
              <Inp value={planForm.concepto} onChange={e => setPlanForm(p => ({ ...p, concepto: e.target.value }))} placeholder="Ej. Desarrollo Web Corporativo" />
            </Campo>
            <Campo label="Importe Total ($) *">
              <Inp
                type="number"
                min="1"
                value={planForm.monto_total}
                onChange={e => {
                  const val = Number(e.target.value) || 0;
                  setPlanForm(p => ({ ...p, monto_total: val, cuotas: buildPresetCuotas(val, p.preset) }));
                }}
              />
            </Campo>
          </div>

          <div>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em", marginBottom: 6 }}>
              Esquema de Distribución Rápida
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {[
                { id: "50_50", label: "50% / 50%" },
                { id: "50_25_25", label: "50% / 25% / 25%" },
                { id: "3_cuotas", label: "3 Cuotas iguales" },
                { id: "4_cuotas", label: "4 Cuotas mensuales" }
              ].map(pr => (
                <button
                  key={pr.id}
                  type="button"
                  onClick={() => setPlanForm(p => ({ ...p, preset: pr.id, cuotas: buildPresetCuotas(p.monto_total, pr.id) }))}
                  style={{
                    padding: "6px 11px", borderRadius: 5, fontSize: 11.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
                    background: planForm.preset === pr.id ? T.teal : T.bg0,
                    color: planForm.preset === pr.id ? T.btnText : T.whiteOff,
                    border: `1px solid ${planForm.preset === pr.id ? T.teal : T.borderHi}`
                  }}
                >
                  {pr.label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 7, padding: 12, borderRadius: 6, background: T.bg0, border: `1px solid ${T.border}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase" }}>Detalle de Cuotas</span>
              <Btn
                size="sm"
                variant="secundario"
                onClick={() => setPlanForm(p => ({
                  ...p,
                  cuotas: [...p.cuotas, { id: "qx_" + uid(), descripcion: `Cuota ${p.cuotas.length + 1}`, monto: 0, fecha_vencimiento: addDaysStr(30), estado: "pendiente" }]
                }))}
                style={{ height: 25, fontSize: 11 }}
              >
                + Añadir cuota
              </Btn>
            </div>
            {(planForm.cuotas || []).map((c, idx) => (
              <div key={c.id} style={{ display: "grid", gridTemplateColumns: "1.6fr 105px 132px 28px", gap: 6, alignItems: "center" }}>
                <Inp
                  value={c.descripcion}
                  onChange={e => setPlanForm(p => ({ ...p, cuotas: p.cuotas.map((x, i) => i === idx ? { ...x, descripcion: e.target.value } : x) }))}
                  placeholder="Descripción de cuota"
                />
                <Inp
                  type="number"
                  value={c.monto}
                  onChange={e => setPlanForm(p => ({ ...p, cuotas: p.cuotas.map((x, i) => i === idx ? { ...x, monto: Number(e.target.value) || 0 } : x) }))}
                />
                <Inp
                  type="date"
                  value={c.fecha_vencimiento}
                  onChange={e => setPlanForm(p => ({ ...p, cuotas: p.cuotas.map((x, i) => i === idx ? { ...x, fecha_vencimiento: e.target.value } : x) }))}
                />
                {planForm.cuotas.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setPlanForm(p => ({ ...p, cuotas: p.cuotas.filter((_, i) => i !== idx) }))}
                    style={{ background: "none", border: "none", color: T.red, cursor: "pointer", padding: 4 }}
                  >
                    <Ico k="x" size={13} />
                  </button>
                )}
              </div>
            ))}
          </div>

          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: T.whiteOff, cursor: "pointer" }}>
            <input type="checkbox" checked={planForm.generar_enlaces} onChange={e => setPlanForm(p => ({ ...p, generar_enlaces: e.target.checked }))} />
            <span>Generar automáticamente un <strong>Enlace de Cobro</strong> (con datos de {bankDetails.banco}) para cada cuota</span>
          </label>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" onClick={() => setShowPlanModal(false)} disabled={savingAction}>Cancelar</Btn>
            <Btn onClick={guardarPlanPagos} disabled={savingAction}>{savingAction ? "Creando..." : "Crear Plan de Pagos"}</Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL DATOS BANCARIOS */}
      <Modal open={showBankModal} onClose={() => setShowBankModal(false)} title="Configurar Datos Bancarios de Cobro" width={540}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Banco *">
              <Inp value={bankForm.banco} onChange={e => setBankForm(p => ({ ...p, banco: e.target.value }))} placeholder="BANCO PICHINCHA" />
            </Campo>
            <Campo label="Tipo de cuenta *">
              <Inp value={bankForm.tipo_cuenta} onChange={e => setBankForm(p => ({ ...p, tipo_cuenta: e.target.value }))} placeholder="CUENTA AHORROS" />
            </Campo>
          </div>
          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Número de cuenta *">
              <Inp value={bankForm.numero_cuenta} onChange={e => setBankForm(p => ({ ...p, numero_cuenta: e.target.value }))} placeholder="2204508310" />
            </Campo>
            <Campo label="Cédula / RUC *">
              <Inp value={bankForm.cedula} onChange={e => setBankForm(p => ({ ...p, cedula: e.target.value }))} placeholder="1005058241" />
            </Campo>
          </div>
          <Campo label="Titular de la cuenta *">
            <Inp value={bankForm.titular} onChange={e => setBankForm(p => ({ ...p, titular: e.target.value }))} placeholder="DILAN CORONADO" />
          </Campo>
          <Campo label="Link de pago con tarjeta / PayPhone / PayPal (opcional)">
            <Inp value={bankForm.link_pago_extra || ""} onChange={e => setBankForm(p => ({ ...p, link_pago_extra: e.target.value }))} placeholder="https://payp.page.link/..." />
          </Campo>
          <Campo label="Instrucciones para el cliente">
            <Inp rows={2} value={bankForm.instrucciones || ""} onChange={e => setBankForm(p => ({ ...p, instrucciones: e.target.value }))} />
          </Campo>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" onClick={() => setShowBankModal(false)}>Cancelar</Btn>
            <Btn onClick={guardarDatosBancarios}>Guardar Datos Bancarios</Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL NUEVO ENLACE DE COBRO */}
      <Modal open={showPayLinkModal} onClose={() => setShowPayLinkModal(false)} title="Generar Enlace de Cobro" width={520}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {(db.contactos || []).length > 0 && (
            <Campo label="Seleccionar cliente (opcional)">
              <Sel value={plForm.contacto_id} onChange={e => {
                const ct = (db.contactos || []).find(x => x.id === e.target.value);
                setPlForm(p => ({
                  ...p,
                  contacto_id: e.target.value,
                  cliente_nombre: ct?.nombre || p.cliente_nombre,
                  cliente_cedula: ct?.cedula || ct?.ruc || ct?.ci || p.cliente_cedula,
                  cliente_telefono: ct?.telefono || p.cliente_telefono,
                  cliente_email: ct?.email || p.cliente_email
                }));
              }}>
                <option value="">— Elegir contacto —</option>
                {(db.contactos || []).map(c => <option key={c.id} value={c.id}>{c.nombre} {c.telefono ? `(${c.telefono})` : ""}</option>)}
              </Sel>
            </Campo>
          )}
          <div className="crm-grid-3-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr 1fr", gap: 10 }}>
            <Campo label="Nombre del cliente *">
              <Inp value={plForm.cliente_nombre} onChange={e => setPlForm(p => ({ ...p, cliente_nombre: e.target.value }))} placeholder="Nombre completo" />
            </Campo>
            <Campo label="Cédula / RUC">
              <Inp value={plForm.cliente_cedula || ""} onChange={e => setPlForm(p => ({ ...p, cliente_cedula: e.target.value }))} placeholder="Ej. 1005058241" />
            </Campo>
            <Campo label="WhatsApp del cliente">
              <Inp value={plForm.cliente_telefono} onChange={e => setPlForm(p => ({ ...p, cliente_telefono: e.target.value }))} placeholder="+593 99..." />
            </Campo>
          </div>
          <Campo label="Concepto del pago *">
            <Inp value={plForm.concepto} onChange={e => setPlForm(p => ({ ...p, concepto: e.target.value }))} placeholder="Ej. Anticipo 50% Página Web" />
          </Campo>
          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Monto ($) *">
              <Inp type="number" min="1" value={plForm.monto} onChange={e => setPlForm(p => ({ ...p, monto: +e.target.value }))} />
            </Campo>
            <Campo label="Fecha límite de pago">
              <Inp type="date" value={plForm.fecha_vencimiento} onChange={e => setPlForm(p => ({ ...p, fecha_vencimiento: e.target.value }))} />
            </Campo>
          </div>
          <div style={{ padding: "9px 12px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, fontSize: 11.5, color: T.whiteDim }}>
            Se incluirán automáticamente los datos de <strong>{bankDetails.banco}</strong> ({bankDetails.numero_cuenta} · {bankDetails.titular}).
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" onClick={() => setShowPayLinkModal(false)} disabled={savingAction}>Cancelar</Btn>
            <Btn onClick={crearEnlaceCobro} disabled={savingAction}>{savingAction ? "Generando..." : "Crear Enlace de Cobro"}</Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL REVISAR Y APROBAR COMPROBANTE */}
      <Modal open={!!viewReceiptLink} onClose={() => { setViewReceiptLink(null); setZoomReceiptImg(null); }} title={`Revisión de Comprobante · ${viewReceiptLink?.cliente_nombre || ""}`} width={760}>
        {viewReceiptLink && (
          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "250px 1fr", gap: 18, alignItems: "start" }}>
            {/* IZQUIERDA: VISTA PREVIA ENMARCADA CON ZOOM */}
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {viewReceiptLink.comprobante_data ? (
                String(viewReceiptLink.comprobante_mime || "").startsWith("image/") ? (
                  <>
                    <div
                      onClick={() => setZoomReceiptImg(viewReceiptLink.comprobante_data)}
                      title="Clic para ampliar en pantalla completa"
                      style={{
                        background: T.bg0, borderRadius: 10, padding: 10, border: `1px solid ${T.border}`,
                        display: "flex", alignItems: "center", justifyContent: "center",
                        height: 300, cursor: "zoom-in", overflow: "hidden"
                      }}
                    >
                      <img
                        src={viewReceiptLink.comprobante_data}
                        alt="Comprobante de pago"
                        style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", borderRadius: 6 }}
                      />
                    </div>
                    <Btn variant="secundario" size="sm" full onClick={() => setZoomReceiptImg(viewReceiptLink.comprobante_data)}>
                      <Ico k="eye" size={12} /> Ver comprobante en grande
                    </Btn>
                  </>
                ) : (
                  <div style={{ padding: 20, borderRadius: 10, background: T.bg0, border: `1px solid ${T.border}`, textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
                    <Ico k="note" size={32} style={{ color: T.whiteDim }} />
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: T.white }}>Comprobante en PDF</div>
                    <a
                      href={viewReceiptLink.comprobante_data}
                      download={viewReceiptLink.comprobante_nombre || "comprobante.pdf"}
                      style={{ padding: "8px 14px", borderRadius: 7, background: T.teal, color: T.btnText, fontSize: 12, fontWeight: 700, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 6 }}
                    >
                      <Ico k="download" size={13} /> Descargar PDF
                    </a>
                  </div>
                )
              ) : (
                <div style={{ padding: 28, textAlign: "center", color: T.whiteDim, fontSize: 12.5, background: T.bg0, borderRadius: 10, border: `1px solid ${T.border}` }}>
                  Sin archivo adjunto.
                </div>
              )}
            </div>

            {/* DERECHA: DETALLES + ACCIONES CLARAS */}
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ padding: 14, borderRadius: 10, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, paddingBottom: 10, borderBottom: `1px solid ${T.border}` }}>
                  <div>
                    <div style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em" }}>Monto de la Orden</div>
                    <div style={{ fontSize: 24, fontWeight: 800, color: T.white, marginTop: 2, fontVariantNumeric: "tabular-nums" }}>{money(viewReceiptLink.monto)}</div>
                  </div>
                  <span style={{
                    fontSize: 10.5, fontWeight: 700, padding: "3px 9px", borderRadius: 99,
                    background: viewReceiptLink.estado === "aprobado" ? T.greenS : T.amberS,
                    color: viewReceiptLink.estado === "aprobado" ? T.green : T.amber
                  }}>
                    {viewReceiptLink.estado === "aprobado" ? "Aprobado ✓" : "Por aprobar"}
                  </span>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, fontSize: 12 }}>
                  <div>
                    <div style={{ fontSize: 10.5, color: T.whiteDim, fontWeight: 600 }}>Concepto</div>
                    <div style={{ color: T.white, fontWeight: 700, marginTop: 2 }}>{viewReceiptLink.concepto || "—"}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 10.5, color: T.whiteDim, fontWeight: 600 }}>N° Referencia</div>
                    <div style={{ color: T.white, fontWeight: 700, marginTop: 2, fontVariantNumeric: "tabular-nums" }}>{viewReceiptLink.comprobante_referencia || "No indicada"}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 10.5, color: T.whiteDim, fontWeight: 600 }}>Nota del cliente</div>
                    <div style={{ color: T.whiteOff, marginTop: 2 }}>{viewReceiptLink.comprobante_nota || "—"}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 10.5, color: T.whiteDim, fontWeight: 600 }}>Fecha de envío</div>
                    <div style={{ color: T.whiteOff, marginTop: 2 }}>{viewReceiptLink.comprobante_fecha ? fdate(viewReceiptLink.comprobante_fecha) : "Hoy"}</div>
                  </div>
                </div>
              </div>

              {viewReceiptLink.estado !== "aprobado" && (
                <>
                  <Campo label="Motivo solo en caso de rechazar (opcional)">
                    <Inp value={rejectReason} onChange={e => setRejectReason(e.target.value)} placeholder="Ej. Comprobante borroso o monto no coincide" />
                  </Campo>

                  <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingTop: 4 }}>
                    <Btn
                      full
                      onClick={() => aprobarComprobante(viewReceiptLink)}
                      style={{ background: "#16A34A", borderColor: "#16A34A", color: "#FFFFFF", padding: "10px 14px", fontSize: 13 }}
                    >
                      <Ico k="check" size={14} /> Aprobar Pago y Emitir Recibo PDF
                    </Btn>
                    <Btn
                      variant="peligro"
                      full
                      size="sm"
                      onClick={() => rechazarComprobante(viewReceiptLink)}
                      style={{ padding: "8px 12px" }}
                    >
                      Rechazar y pedir nuevo comprobante
                    </Btn>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* LIGHTBOX ZOOM DE COMPROBANTE */}
      {zoomReceiptImg && (
        <div
          onClick={() => setZoomReceiptImg(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(9,9,11,0.88)", zIndex: 99999, display: "flex", alignItems: "center", justifyContent: "center", padding: 20, cursor: "zoom-out" }}
        >
          <img src={zoomReceiptImg} alt="Comprobante ampliado" style={{ maxWidth: "92vw", maxHeight: "90vh", objectFit: "contain", borderRadius: 10, boxShadow: "0 20px 60px rgba(0,0,0,0.5)" }} />
        </div>
      )}

      {/* MODAL PORTAL */}
      <Modal open={showPortalModal} onClose={() => setShowPortalModal(false)} title={editPortalId ? "Editar Portal del Cliente" : "Crear Portal del Cliente"} width={560}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Campo label="Vincular a un Lead / Proyecto (recomendado)">
            <Sel value={pForm.deal_id} onChange={e => onSelectPortalDeal(e.target.value)}>
              <option value="">— Seleccionar Deal —</option>
              {(db.deals || []).map(d => <option key={d.id} value={d.id}>{d.titulo} ({money(d.valor || 0)})</option>)}
            </Sel>
          </Campo>

          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Nombre del cliente *">
              <Inp value={pForm.cliente_nombre} onChange={e => setPForm(p => ({ ...p, cliente_nombre: e.target.value }))} placeholder="Ej: Klever Moreno" />
            </Campo>
            <Campo label="Nombre del proyecto / servicio">
              <Inp value={pForm.proyecto_titulo} onChange={e => setPForm(p => ({ ...p, proyecto_titulo: e.target.value }))} placeholder="Ej: Rediseño Página Web" />
            </Campo>
          </div>

          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="WhatsApp del cliente">
              <Inp value={pForm.cliente_telefono} onChange={e => setPForm(p => ({ ...p, cliente_telefono: e.target.value }))} placeholder="+593 99..." />
            </Campo>
            <Campo label="WhatsApp del asesor (botón soporte)">
              <Inp value={pForm.asesor_telefono} onChange={e => setPForm(p => ({ ...p, asesor_telefono: e.target.value }))} placeholder="+593 99..." />
            </Campo>
          </div>

          <Campo label="Mensaje de bienvenida">
            <Inp rows={2} value={pForm.mensaje_bienvenida} onChange={e => setPForm(p => ({ ...p, mensaje_bienvenida: e.target.value }))} />
          </Campo>

          <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: 12, borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}` }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase" }}>Secciones visibles en el portal</div>
            {[
              { k: "mostrar_etapas", label: "Barra de progreso del proyecto (etapas del Pipeline)" },
              { k: "mostrar_cotizaciones", label: "Propuestas / Cotizaciones y descarga de PDF" },
              { k: "mostrar_facturas", label: "Historial de Facturas emitidas" }
            ].map(op => (
              <label key={op.k} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: T.white, cursor: "pointer" }}>
                <input type="checkbox" checked={Boolean(pForm[op.k])} onChange={e => setPForm(p => ({ ...p, [op.k]: e.target.checked }))} />
                {op.label}
              </label>
            ))}
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" onClick={() => setShowPortalModal(false)} disabled={savingAction}>Cancelar</Btn>
            <Btn onClick={guardarPortal} disabled={savingAction}>{savingAction ? "Guardando..." : (editPortalId ? "Guardar Cambios" : "Crear Portal Compartible")}</Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL COBRO RECURRENTE */}
      <Modal open={showCobroModal} onClose={() => setShowCobroModal(false)} title={editCobroId ? "Editar Cobro Recurrente" : "Nuevo Cobro Recurrente"} width={520}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {(db.contactos || []).length > 0 && (
            <Campo label="Autocompletar desde contacto (opcional)">
              <Sel value={cForm.contacto_id} onChange={e => {
                const ct = (db.contactos || []).find(x => x.id === e.target.value);
                setCForm(p => ({
                  ...p,
                  contacto_id: e.target.value,
                  cliente_nombre: ct?.nombre || p.cliente_nombre,
                  cliente_telefono: ct?.telefono || p.cliente_telefono,
                  cliente_email: ct?.email || p.cliente_email
                }));
              }}>
                <option value="">— Elegir contacto —</option>
                {(db.contactos || []).map(c => <option key={c.id} value={c.id}>{c.nombre} {c.telefono ? `(${c.telefono})` : ""}</option>)}
              </Sel>
            </Campo>
          )}

          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Cliente *">
              <Inp value={cForm.cliente_nombre} onChange={e => setCForm(p => ({ ...p, cliente_nombre: e.target.value }))} placeholder="Nombre del cliente" />
            </Campo>
            <Campo label="WhatsApp del cliente">
              <Inp value={cForm.cliente_telefono} onChange={e => setCForm(p => ({ ...p, cliente_telefono: e.target.value }))} placeholder="+593 99..." />
            </Campo>
          </div>

          <Campo label="Concepto / Plan *">
            <Inp value={cForm.concepto} onChange={e => setCForm(p => ({ ...p, concepto: e.target.value }))} placeholder="Ej: Plan Mensual CRM / Soporte Web" />
          </Campo>

          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
            <Campo label="Monto ($) *">
              <Inp type="number" min="1" value={cForm.monto} onChange={e => setCForm(p => ({ ...p, monto: +e.target.value }))} />
            </Campo>
            <Campo label="Frecuencia">
              <Sel value={cForm.frecuencia} onChange={e => setCForm(p => ({ ...p, frecuencia: e.target.value }))}>
                <option value="mensual">Mensual</option>
                <option value="trimestral">Trimestral</option>
                <option value="semestral">Semestral</option>
                <option value="anual">Anual</option>
              </Sel>
            </Campo>
            <Campo label="Próximo cobro *">
              <Inp type="date" value={cForm.proximo_cobro} onChange={e => setCForm(p => ({ ...p, proximo_cobro: e.target.value }))} />
            </Campo>
          </div>

          <Campo label="Notas internas">
            <Inp rows={2} value={cForm.notas} onChange={e => setCForm(p => ({ ...p, notas: e.target.value }))} placeholder="Cuenta bancaria, observaciones..." />
          </Campo>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" onClick={() => setShowCobroModal(false)} disabled={savingAction}>Cancelar</Btn>
            <Btn onClick={guardarCobro} disabled={savingAction}>{savingAction ? "Guardando..." : (editCobroId ? "Guardar Cambios" : "Guardar Cobro")}</Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL PROGRAMAR RECORDATORIOS AUTOMÁTICOS DE COBRANZA */}
      <Modal
        open={Boolean(autoRemModal)}
        onClose={() => { if (!schedulingRem) setAutoRemModal(null); }}
        title={`Programar Recordatorios de Cobro · ${autoRemModal?.cliente || ""}`}
        width={540}
      >
        {autoRemModal && (
          <div style={{ display: "flex", flexDirection: "column", gap: 13 }}>
            <div style={{ padding: "10px 12px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, fontSize: 12, color: T.whiteOff, lineHeight: 1.5 }}>
              <strong>Cancelación inteligente activa:</strong> los recordatorios se enviarán automáticamente en las fechas elegidas. Si el cliente realiza el pago o sube su comprobante antes del envío, el aviso se cancela solo para no molestarlo.
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <Campo label="Canal de envío">
                <Sel
                  value={autoRemModal.canal}
                  onChange={e => {
                    const canal = e.target.value;
                    const emailAccs = db.email_accounts || [];
                    const defaultAcc = canal === "whatsapp"
                      ? (waAccs.find(a => a.estado === "conectado" || a.ready)?.id || waAccs[0]?.id || "")
                      : (emailAccs.find(a => a.active)?.id || emailAccs[0]?.id || "");
                    const defaultDest = canal === "whatsapp"
                      ? (autoRemModal.plan?.cliente_telefono || autoRemModal.item?.cliente_telefono || "")
                      : (autoRemModal.plan?.cliente_email || autoRemModal.item?.cliente_email || "");
                    setAutoRemModal(p => ({ ...p, canal, accountId: defaultAcc, destino: defaultDest }));
                  }}
                >
                  <option value="whatsapp">WhatsApp</option>
                  <option value="email">Correo Electrónico</option>
                </Sel>
              </Campo>
              <Campo label="Hora de envío">
                <Inp type="time" value={autoRemModal.hora} onChange={e => setAutoRemModal(p => ({ ...p, hora: e.target.value }))} />
              </Campo>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <Campo label={autoRemModal.canal === "whatsapp" ? "Línea de WhatsApp" : "Cuenta de Correo"}>
                {autoRemModal.canal === "whatsapp" ? (
                  <Sel value={autoRemModal.accountId} onChange={e => setAutoRemModal(p => ({ ...p, accountId: e.target.value }))}>
                    {waAccs.length === 0 && <option value="">Sin cuentas conectadas</option>}
                    {waAccs.map(a => <option key={a.id} value={a.id}>{a.nombre || a.phone || a.id}</option>)}
                  </Sel>
                ) : (
                  <Sel value={autoRemModal.accountId} onChange={e => setAutoRemModal(p => ({ ...p, accountId: e.target.value }))}>
                    {(db.email_accounts || []).length === 0 && <option value="">Sin correos conectados</option>}
                    {(db.email_accounts || []).map(a => <option key={a.id} value={a.id}>{a.email || a.user || a.id}</option>)}
                  </Sel>
                )}
              </Campo>
              <Campo label={autoRemModal.canal === "whatsapp" ? "WhatsApp destino *" : "Correo destino *"}>
                <Inp
                  value={autoRemModal.destino}
                  onChange={e => setAutoRemModal(p => ({ ...p, destino: e.target.value }))}
                  placeholder={autoRemModal.canal === "whatsapp" ? "+593 9..." : "cliente@empresa.com"}
                />
              </Campo>
            </div>

            <Campo label="Reglas de aviso automático">
              <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "10px 12px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}` }}>
                {[
                  { key: "antes3", label: "Recordatorio preventivo: 3 días antes del vencimiento" },
                  { key: "mismoDia", label: "Aviso puntual: el mismo día del vencimiento" },
                  { key: "despues3", label: "Aviso de morosidad: 3 días después si sigue pendiente" }
                ].map(opt => (
                  <label key={opt.key} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: T.whiteOff, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={Boolean(autoRemModal[opt.key])}
                      onChange={e => setAutoRemModal(p => ({ ...p, [opt.key]: e.target.checked }))}
                      style={{ width: 15, height: 15, accentColor: T.teal }}
                    />
                    {opt.label}
                  </label>
                ))}
              </div>
            </Campo>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
              <Btn variant="secundario" onClick={() => setAutoRemModal(null)} disabled={schedulingRem}>Cancelar</Btn>
              <Btn onClick={confirmarProgramarRecordatorios} disabled={schedulingRem}>
                <Ico k="bell" size={13} /> {schedulingRem ? "Programando..." : "Programar Recordatorios"}
              </Btn>
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL CONFIRMACIÓN WHATSAPP */}
      <Modal open={Boolean(waModal)} onClose={() => { if (!sendingWa) setWaModal(null); }} title={waModal?.title || "Confirmar envío por WhatsApp"} width={540}>
        {waModal && (
          <div style={{ display: "flex", flexDirection: "column", gap: 13 }}>
            <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: waAccs.length > 0 ? "1fr 1fr" : "1fr", gap: 10 }}>
              {waAccs.length > 0 && (
                <Campo label="Línea de WhatsApp">
                  <Sel value={waModal.accountId} onChange={e => setWaModal(p => ({ ...p, accountId: e.target.value }))}>
                    {waAccs.map(a => <option key={a.id} value={a.id}>{a.nombre || a.phone || a.id}</option>)}
                  </Sel>
                </Campo>
              )}
              <Campo label="Número de destino">
                <Inp value={waModal.phone} onChange={e => setWaModal(p => ({ ...p, phone: e.target.value }))} placeholder="+593 99 123 4567" />
              </Campo>
            </div>
            <Campo label="Mensaje a enviar">
              <Inp
                rows={8}
                value={waModal.texto}
                onChange={e => setWaModal(p => ({ ...p, texto: e.target.value }))}
                style={{ minHeight: 170, lineHeight: 1.55, padding: "10px 12px", fontSize: 13 }}
              />
            </Campo>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
              <Btn variant="secundario" onClick={() => setWaModal(null)}>Cancelar</Btn>
              <Btn onClick={confirmarWa} disabled={sendingWa}>
                <Ico k="send" size={13} /> {sendingWa ? "Enviando..." : "Confirmar y Enviar"}
              </Btn>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

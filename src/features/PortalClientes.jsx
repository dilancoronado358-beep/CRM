import { useState, useMemo, useRef } from "react";
import { T } from "../theme";
import { money, uid, fdate, getApiUrl } from "../utils";
import { Btn, Inp, Sel, Campo, Modal, Tarjeta, EncabezadoSeccion, Ico, Vacio } from "../components/ui";
import { sileo } from "../utils/sileo";
import { getAccessibleWhatsAppAccounts } from "../utils/whatsappAccess";
import { downloadPaymentReceiptPdf } from "../utils/paymentReceiptPdf";
import { downloadAccountStatementPdf } from "../utils/accountStatementPdf";
import { DEFAULT_BANK_DETAILS, buildCobroLink } from "./CobroPublico";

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
  const [tab, setTab] = useState("portales"); // "portales" | "cobros" | "enlaces" | "planes"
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
  const savingRef = useRef(false);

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

  const payLinks = useMemo(
    () => (db.enlaces_cobro || []).slice().sort((a, b) => new Date(b.creado || 0) - new Date(a.creado || 0)),
    [db.enlaces_cobro]
  );
  const pendingReceiptsCount = useMemo(
    () => payLinks.filter(p => p.estado === "comprobante_subido").length,
    [payLinks]
  );

  const [plForm, setPlForm] = useState({
    contacto_id: "",
    deal_id: "",
    cobro_recurrente_id: "",
    cliente_nombre: "",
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

      {/* TABS */}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {[
          { id: "portales", label: `Portales de Clientes (${portals.length})`, icon: "link" },
          { id: "planes", label: `Planes de Pago / Cuotas (${planes.length})`, icon: "layers" },
          { id: "cobros", label: `Cobros Recurrentes (${cobros.filter(c => c.estado === "activo").length})`, icon: "calendar" },
          { id: "enlaces", label: `Enlaces de Cobro (${payLinks.length})`, icon: "credit-card", badge: pendingReceiptsCount }
        ].map(t => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            style={{
              display: "inline-flex", alignItems: "center", gap: 7,
              padding: "8px 14px", borderRadius: 8, fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
              background: tab === t.id ? T.teal : T.bg1,
              color: tab === t.id ? T.btnText : T.whiteOff,
              border: `1px solid ${tab === t.id ? T.teal : T.border}`
            }}
          >
            <Ico k={t.icon} size={13} /> {t.label}
            {t.badge > 0 && (
              <span style={{ padding: "1px 6px", borderRadius: 99, background: "#DC2626", color: "#FFFFFF", fontSize: 10, fontWeight: 800 }}>
                {t.badge} por aprobar
              </span>
            )}
          </button>
        ))}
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
          {dupPortals.length > 0 && eliminarDeSupa && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 14px", borderRadius: 6, background: "rgba(185,28,28,0.06)", border: "1px solid rgba(185,28,28,0.22)", flexWrap: "wrap" }}>
              <span style={{ fontSize: 12.5, color: T.whiteOff }}>Se detectaron <strong>{dupPortals.length}</strong> portales duplicados para el mismo cliente/proyecto.</span>
              <Btn variant="peligro" size="sm" onClick={limpiarDupPortales} disabled={cleaningDupPortals}>
                <Ico k="trash" size={12} /> {cleaningDupPortals ? "Limpiando..." : `Limpiar duplicados (${dupPortals.length})`}
              </Btn>
            </div>
          )}
          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))", gap: 14 }}>
            {portals.map(pt => {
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
              {cobros.map(cb => {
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

      {/* TAB 3: ENLACES DE COBRO + COMPROBANTES */}
      {tab === "enlaces" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {/* RESUMEN CUENTA BANCARIA CONFIGURADA */}
          <Tarjeta style={{ padding: "14px 16px", background: T.bg1, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
            <div>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em" }}>Cuenta Bancaria Activa para Cobros</div>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white, marginTop: 2 }}>
                {bankDetails.banco} · {bankDetails.tipo_cuenta} · N° {bankDetails.numero_cuenta}
              </div>
              <div style={{ fontSize: 11.5, color: T.whiteDim }}>
                Titular: <strong>{bankDetails.titular}</strong> · Cédula/RUC: <strong>{bankDetails.cedula}</strong>
              </div>
            </div>
            <Btn variant="secundario" size="sm" onClick={abrirConfigBanco}>
              <Ico k="edit" size={12} /> Editar Cuenta
            </Btn>
          </Tarjeta>

          {payLinks.length === 0 ? (
            <Tarjeta style={{ padding: 36, textAlign: "center" }}>
              <Vacio text="Aún no has generado enlaces de cobro. Crea uno para que tu cliente copie tus datos de Banco Pichincha y suba su comprobante en 1 clic." />
              <div style={{ marginTop: 14 }}>
                <Btn onClick={() => abrirCrearPayLink()}><Ico k="plus" size={14} /> Generar primer Enlace de Cobro</Btn>
              </div>
            </Tarjeta>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {payLinks.map(pl => {
                const stMap = {
                  pendiente: { label: "Pendiente", bg: T.bg2, color: T.whiteDim, border: T.border },
                  comprobante_subido: { label: "Comprobante por Aprobar", bg: T.amberS, color: T.amber, border: T.amber },
                  aprobado: { label: "Aprobado ✓", bg: T.greenS, color: T.green, border: T.green },
                  rechazado: { label: "Rechazado", bg: T.redS, color: T.red, border: T.red }
                };
                const st = stMap[pl.estado || "pendiente"] || stMap.pendiente;
                return (
                  <Tarjeta key={pl.id} style={{ padding: 15, background: T.bg1, display: "flex", flexDirection: "column", gap: 10 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <span style={{ fontSize: 14.5, fontWeight: 700, color: T.white }}>{pl.cliente_nombre}</span>
                          <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 99, background: st.bg, color: st.color, border: `1px solid ${st.border}` }}>
                            {st.label}
                          </span>
                        </div>
                        <div style={{ fontSize: 12.5, color: T.whiteOff, marginTop: 3 }}>{pl.concepto}</div>
                        <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 2 }}>
                          {pl.fecha_vencimiento ? `Vence: ${fdate(pl.fecha_vencimiento)}` : ""}
                          {pl.comprobante_referencia ? ` · Ref bancaria: ${pl.comprobante_referencia}` : ""}
                          {pl.fecha_aprobacion ? ` · Aprobado: ${fdate(pl.fecha_aprobacion)}` : ""}
                        </div>
                      </div>
                      <div style={{ fontSize: 19, fontWeight: 800, color: T.white, fontVariantNumeric: "tabular-nums" }}>{money(pl.monto)}</div>
                    </div>

                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                      {pl.estado === "comprobante_subido" && (
                        <Btn size="sm" variant="exito" onClick={() => { setRejectReason(""); setViewReceiptLink(pl); }} style={{ height: 29, fontSize: 11.5 }}>
                          <Ico k="eye" size={12} /> Revisar y Aprobar Comprobante
                        </Btn>
                      )}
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
                          style={{ height: 29, fontSize: 11.5 }}
                        >
                          <Ico k="download" size={12} /> Recibo PDF
                        </Btn>
                      )}
                      {pl.comprobante_data && pl.estado !== "comprobante_subido" && (
                        <Btn size="sm" variant="secundario" onClick={() => setViewReceiptLink(pl)} style={{ height: 29, fontSize: 11.5 }}>
                          <Ico k="image" size={12} /> Ver Comprobante
                        </Btn>
                      )}
                      <Btn size="sm" onClick={() => abrirWaPayLink(pl)} style={{ height: 29, fontSize: 11.5 }}>
                        <Ico k="phone" size={12} />{" "}
                        {pl.estado === "aprobado"
                          ? "Enviar Recibo por WhatsApp"
                          : pl.estado === "comprobante_subido"
                            ? "Avisar Recepción WA"
                            : pl.estado === "rechazado"
                              ? "Notificar Observación WA"
                              : "Enviar por WhatsApp"}
                      </Btn>
                      <Btn
                        size="sm"
                        variant="secundario"
                        onClick={async () => {
                          const u = buildCobroLink(pl.token || pl.id);
                          try { await navigator.clipboard.writeText(u); sileo.success("Link de cobro copiado"); } catch (_) { window.prompt("Copia el link:", u); }
                        }}
                        style={{ height: 29, fontSize: 11.5 }}
                      >
                        <Ico k="copy" size={12} /> Copiar Link
                      </Btn>
                      <Btn size="sm" variant="secundario" onClick={() => window.open(buildCobroLink(pl.token || pl.id), "_blank")} style={{ height: 29, fontSize: 11.5 }}>
                        <Ico k="eye" size={12} /> Abrir
                      </Btn>
                      {eliminarDeSupa && (
                        <Btn size="sm" variant="fantasma" onClick={() => { if (confirm(`¿Eliminar enlace de cobro de ${pl.cliente_nombre}?`)) eliminarDeSupa("enlaces_cobro", pl.id); }} style={{ height: 29, color: T.red, marginLeft: "auto" }}>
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
                {planes.map(plan => {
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
                    </Tarjeta>
                  );
                })}
              </div>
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
            <Campo label="Nombre del cliente *">
              <Inp value={plForm.cliente_nombre} onChange={e => setPlForm(p => ({ ...p, cliente_nombre: e.target.value }))} placeholder="Nombre completo" />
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

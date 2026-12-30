import { useState, useMemo, useRef, useEffect } from "react";
import { T } from "../theme";
import { uid, fdate, getApiUrl } from "../utils";
import { Btn, Inp, Sel, Campo, Modal, Tarjeta, EncabezadoSeccion, Ico, Vacio } from "../components/ui";
import { sileo } from "../utils/sileo";
import { getAccessibleWhatsAppAccounts } from "../utils/whatsappAccess";
import { downloadWorkOrderPdf } from "../utils/workOrderPdf";

const ESTADOS_OT = {
  programada: { label: "Programada", color: "#2563EB", bg: "rgba(37,99,235,0.10)" },
  en_sitio: { label: "En sitio", color: "#D97706", bg: "rgba(217,119,6,0.12)" },
  pendiente_firma: { label: "Pendiente firma", color: "#7C3AED", bg: "rgba(124,58,237,0.10)" },
  completada: { label: "Completada", color: "#15803D", bg: "rgba(21,128,61,0.12)" },
  cancelada: { label: "Cancelada", color: "#64748B", bg: "rgba(100,116,139,0.12)" }
};

const CHECKLIST_TEMPLATES = {
  cctv: {
    label: "Instalación CCTV / Cámaras",
    tipo: "Instalación",
    items: [
      "Verificación de puntos de instalación y cobertura de ángulos",
      "Cableado estructurado, canalización y fuentes de poder probadas",
      "Configuración de DVR / NVR, disco duro y grabación continua",
      "Acceso remoto configurado en celulares / PC del cliente",
      "Limpieza del área y capacitación básica de uso"
    ]
  },
  software: {
    label: "Entrega de Software / Sistema",
    tipo: "Entrega de Software",
    items: [
      "Despliegue en producción y verificación de accesos",
      "Creación de usuarios, roles y credenciales entregadas",
      "Pruebas funcionales completas junto al cliente",
      "Respaldo inicial configurado y verificado",
      "Capacitación de uso y entrega de manual / guía"
    ]
  },
  mantenimiento: {
    label: "Mantenimiento Técnico",
    tipo: "Mantenimiento",
    items: [
      "Inspección física de equipos, conectores y alimentación",
      "Limpieza preventiva y ajuste de componentes",
      "Diagnóstico de almacenamiento, red y respaldo",
      "Pruebas operativas posteriores al mantenimiento"
    ]
  },
  soporte: {
    label: "Soporte en Sitio",
    tipo: "Soporte en Sitio",
    items: [
      "Diagnóstico inicial de incidencia reportada",
      "Aplicación de solución técnica / reemplazo de componente",
      "Validación de funcionamiento estable con el cliente"
    ]
  }
};

function compressImageFile(file, maxSide = 960, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("No se pudo leer la imagen"));
    reader.onload = (ev) => {
      const img = new Image();
      img.onerror = () => reject(new Error("Formato de imagen inválido"));
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round((img.width || 1) * scale));
        const h = Math.max(1, Math.round((img.height || 1) * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = ev.target?.result;
    };
    reader.readAsDataURL(file);
  });
}

function SignaturePad({ value, onChange, label = "Firma" }) {
  const canvasRef = useRef(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (value) {
      const img = new Image();
      img.onload = () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      };
      img.src = value;
    }
  }, [value]);

  const getPos = (e) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: ((clientX - rect.left) / rect.width) * canvas.width,
      y: ((clientY - rect.top) / rect.height) * canvas.height
    };
  };

  const startDraw = (e) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    const pos = getPos(e);
    drawingRef.current = true;
    ctx.strokeStyle = "#0F172A";
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
  };

  const moveDraw = (e) => {
    if (!drawingRef.current) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    const pos = getPos(e);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
  };

  const endDraw = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const canvas = canvasRef.current;
    if (canvas && onChange) {
      onChange(canvas.toDataURL("image/png"));
    }
  };

  const clearPad = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    if (onChange) onChange("");
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontSize: 11.5, fontWeight: 700, color: T.whiteOff }}>{label}</span>
        {value && (
          <button
            type="button"
            onClick={clearPad}
            style={{ background: "none", border: "none", color: T.red, fontSize: 11.5, fontWeight: 600, cursor: "pointer", padding: 0 }}
          >
            Limpiar firma
          </button>
        )}
      </div>
      <div style={{
        position: "relative",
        background: "#FFFFFF",
        border: `1.5px dashed ${value ? "#0F172A" : T.borderHi}`,
        borderRadius: 8,
        overflow: "hidden",
        touchAction: "none"
      }}>
        <canvas
          ref={canvasRef}
          width={520}
          height={150}
          onMouseDown={startDraw}
          onMouseMove={moveDraw}
          onMouseUp={endDraw}
          onMouseLeave={endDraw}
          onTouchStart={startDraw}
          onTouchMove={moveDraw}
          onTouchEnd={endDraw}
          style={{ width: "100%", height: 135, display: "block", cursor: "crosshair" }}
        />
        {!value && (
          <div style={{
            position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center",
            pointerEvents: "none", fontSize: 12, color: "#94A3B8"
          }}>
            Firma aquí con el dedo o el mouse
          </div>
        )}
      </div>
    </div>
  );
}

const formatDurationShort = (mins) => {
  const n = Number(mins) || 0;
  if (n <= 0) return "Sin registrar";
  const h = Math.floor(n / 60);
  const m = n % 60;
  if (h === 0) return `${m} min`;
  return m > 0 ? `${h} h ${m} min` : `${h} h`;
};

const formatClock = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit" });
};

export const OrdenesTrabajo = ({ db, guardarEnSupa, eliminarDeSupa }) => {
  const [busqueda, setBusqueda] = useState("");
  const [filtroEstado, setFiltroEstado] = useState("todos");
  const [filtroTecnico, setFiltroTecnico] = useState("todos");
  const [selectedId, setSelectedId] = useState(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showSignModal, setShowSignModal] = useState(false);
  const [zoomPhoto, setZoomPhoto] = useState(null);
  const [waModal, setWaModal] = useState(null);
  const [sendingWa, setSendingWa] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  // Inputs rápidos dentro del detalle
  const [newCheckText, setNewCheckText] = useState("");
  const [newEquip, setNewEquip] = useState({ descripcion: "", modelo: "", serie: "", cantidad: 1, garantia: "12 meses" });
  const [photoStage, setPhotoStage] = useState("Despues");
  const [photoNote, setPhotoNote] = useState("");
  const [signForm, setSignForm] = useState({
    firma_cliente_nombre: "",
    firma_cliente_cedula: "",
    firma_cliente_img: "",
    firma_tecnico_img: ""
  });

  const orgActual = (db.organizacion || []).find(o => o.id === db.usuario?.org_id) || (db.organizacion || [])[0];
  const orgName = orgActual?.nombre || db.empresaConfigs?.nombre || "Ensing";

  const waAccs = useMemo(
    () => getAccessibleWhatsAppAccounts(db.whatsapp_accounts, db.usuario),
    [db.whatsapp_accounts, db.usuario]
  );

  const ordenes = useMemo(
    () => (db.ordenes_trabajo || []).slice().sort((a, b) => new Date(b.creado || 0) - new Date(a.creado || 0)),
    [db.ordenes_trabajo]
  );

  const activeOrder = useMemo(
    () => ordenes.find(o => o.id === selectedId) || null,
    [ordenes, selectedId]
  );

  const tecnicosDisponibles = useMemo(() => {
    const names = new Set();
    (db.usuariosApp || []).forEach(u => { if (u?.name) names.add(u.name); });
    ordenes.forEach(o => { if (o?.tecnico_nombre) names.add(o.tecnico_nombre); });
    if (db.usuario?.name) names.add(db.usuario.name);
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [db.usuariosApp, db.usuario?.name, ordenes]);

  const [form, setForm] = useState({
    id: null,
    codigo: "",
    titulo: "",
    tipo: "Instalación",
    deal_id: "",
    proyecto_id: "",
    proyecto_titulo: "",
    contacto_id: "",
    cliente_nombre: "",
    cliente_cedula: "",
    cliente_telefono: "",
    cliente_email: "",
    direccion: "",
    tecnico_nombre: db.usuario?.name || "",
    fecha_programada: new Date().toISOString().slice(0, 10),
    plantilla: "cctv",
    observaciones: ""
  });

  // Escuchar pre-llenado si el usuario abrió desde ProyectosEntrega
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("crm_prefill_work_order");
      if (!raw) return;
      sessionStorage.removeItem("crm_prefill_work_order");
      const pre = JSON.parse(raw);
      setForm(f => ({
        ...f,
        id: null,
        codigo: `OT-${String(Date.now()).slice(-6)}`,
        titulo: pre.titulo || "",
        proyecto_id: pre.proyecto_id || "",
        proyecto_titulo: pre.proyecto_titulo || "",
        deal_id: pre.deal_id || "",
        contacto_id: pre.contacto_id || "",
        cliente_nombre: pre.cliente_nombre || "",
        cliente_cedula: pre.cliente_cedula || "",
        cliente_telefono: pre.cliente_telefono || "",
        cliente_email: pre.cliente_email || "",
        tecnico_nombre: pre.tecnico_nombre || db.usuario?.name || "",
        fecha_programada: new Date().toISOString().slice(0, 10)
      }));
      setShowCreateModal(true);
    } catch (_) {}
  }, [db.usuario?.name]);

  const kpis = useMemo(() => ({
    total: ordenes.length,
    programadas: ordenes.filter(o => o.estado === "programada").length,
    enSitio: ordenes.filter(o => o.estado === "en_sitio").length,
    pendFirma: ordenes.filter(o => o.estado === "pendiente_firma").length,
    completadas: ordenes.filter(o => o.estado === "completada").length
  }), [ordenes]);

  const filtradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return ordenes.filter(o => {
      if (filtroEstado !== "todos" && o.estado !== filtroEstado) return false;
      if (filtroTecnico !== "todos" && o.tecnico_nombre !== filtroTecnico) return false;
      if (!q) return true;
      const eqText = (o.equipos || []).map(e => `${e.descripcion || ""} ${e.modelo || ""} ${e.serie || ""}`).join(" ");
      const hay = [
        o.codigo, o.titulo, o.tipo, o.cliente_nombre, o.cliente_cedula,
        o.cliente_telefono, o.direccion, o.tecnico_nombre, o.proyecto_titulo, eqText
      ].filter(Boolean).join(" ").toLowerCase();
      return hay.includes(q);
    });
  }, [ordenes, busqueda, filtroEstado, filtroTecnico]);

  const abrirNuevaOrden = () => {
    setForm({
      id: null,
      codigo: `OT-${String(Date.now()).slice(-6)}`,
      titulo: "",
      tipo: "Instalación",
      deal_id: "",
      proyecto_id: "",
      proyecto_titulo: "",
      contacto_id: "",
      cliente_nombre: "",
      cliente_cedula: "",
      cliente_telefono: "",
      cliente_email: "",
      direccion: "",
      tecnico_nombre: db.usuario?.name || "",
      fecha_programada: new Date().toISOString().slice(0, 10),
      plantilla: "cctv",
      observaciones: ""
    });
    setShowCreateModal(true);
  };

  const abrirEditarOrden = (ot) => {
    setForm({
      id: ot.id,
      codigo: ot.codigo || "",
      titulo: ot.titulo || "",
      tipo: ot.tipo || "Instalación",
      deal_id: ot.deal_id || "",
      proyecto_id: ot.proyecto_id || "",
      proyecto_titulo: ot.proyecto_titulo || "",
      contacto_id: ot.contacto_id || "",
      cliente_nombre: ot.cliente_nombre || "",
      cliente_cedula: ot.cliente_cedula || "",
      cliente_telefono: ot.cliente_telefono || "",
      cliente_email: ot.cliente_email || "",
      direccion: ot.direccion || "",
      tecnico_nombre: ot.tecnico_nombre || db.usuario?.name || "",
      fecha_programada: ot.fecha_programada || new Date().toISOString().slice(0, 10),
      plantilla: "ninguna",
      observaciones: ot.observaciones || ""
    });
    setShowCreateModal(true);
  };

  const onSelectProyecto = (projId) => {
    const pr = (db.proyectos_entrega || []).find(p => p.id === projId);
    if (!pr) return setForm(f => ({ ...f, proyecto_id: "", proyecto_titulo: "" }));
    const ct = (db.contactos || []).find(c => c.id === pr.contacto_id || (pr.cliente_nombre && c.nombre === pr.cliente_nombre));
    setForm(f => ({
      ...f,
      proyecto_id: pr.id,
      proyecto_titulo: pr.titulo || "",
      deal_id: pr.deal_id || f.deal_id,
      contacto_id: pr.contacto_id || ct?.id || f.contacto_id,
      titulo: f.titulo || `Entrega / Instalación: ${pr.titulo}`,
      cliente_nombre: pr.cliente_nombre || ct?.nombre || f.cliente_nombre,
      cliente_cedula: ct?.cedula || ct?.ruc || ct?.custom_fields?.cedula || f.cliente_cedula,
      cliente_telefono: pr.cliente_telefono || ct?.telefono || f.cliente_telefono,
      cliente_email: pr.cliente_email || ct?.email || f.cliente_email
    }));
  };

  const onSelectContacto = (ctId) => {
    const ct = (db.contactos || []).find(c => c.id === ctId);
    if (!ct) return setForm(f => ({ ...f, contacto_id: "" }));
    setForm(f => ({
      ...f,
      contacto_id: ct.id,
      cliente_nombre: ct.nombre || f.cliente_nombre,
      cliente_cedula: ct.cedula || ct.ruc || ct.custom_fields?.cedula || f.cliente_cedula,
      cliente_telefono: ct.telefono || f.cliente_telefono,
      cliente_email: ct.email || f.cliente_email
    }));
  };

  const guardarOrdenModal = async () => {
    if (savingRef.current) return;
    if (!form.titulo.trim()) return sileo.error("Indica el título o servicio de la orden.");
    if (!form.cliente_nombre.trim()) return sileo.error("Indica el nombre del cliente.");
    savingRef.current = true;
    setSaving(true);
    try {
      const existing = form.id ? ordenes.find(o => o.id === form.id) : null;
      const tpl = CHECKLIST_TEMPLATES[form.plantilla];
      const initialChecklist = existing
        ? (existing.checklist || [])
        : (tpl ? tpl.items.map((txt, idx) => ({ id: `chk_${idx}_${uid()}`, titulo: txt, completado: false, nota: "" })) : []);

      const rec = {
        ...(existing || {}),
        id: existing?.id || ("ot_" + uid()),
        codigo: (form.codigo || `OT-${String(Date.now()).slice(-6)}`).trim().toUpperCase(),
        titulo: form.titulo.trim(),
        tipo: form.tipo || "Instalación",
        deal_id: form.deal_id || null,
        proyecto_id: form.proyecto_id || null,
        proyecto_titulo: form.proyecto_titulo || "",
        contacto_id: form.contacto_id || null,
        cliente_nombre: form.cliente_nombre.trim(),
        cliente_cedula: form.cliente_cedula.trim(),
        cliente_telefono: form.cliente_telefono.trim(),
        cliente_email: form.cliente_email.trim(),
        direccion: form.direccion.trim(),
        tecnico_nombre: form.tecnico_nombre.trim() || db.usuario?.name || "Equipo Técnico",
        fecha_programada: form.fecha_programada || new Date().toISOString().slice(0, 10),
        estado: existing?.estado || "programada",
        checklist: initialChecklist,
        equipos: existing?.equipos || [],
        fotos: existing?.fotos || [],
        observaciones: form.observaciones || "",
        creado: existing?.creado || new Date().toISOString()
      };

      const { error } = await guardarEnSupa("ordenes_trabajo", rec);
      if (!error) {
        sileo.success(existing ? "Orden de trabajo actualizada" : `Orden ${rec.codigo} creada`);
        setShowCreateModal(false);
        setSelectedId(rec.id);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const updateOrder = async (updated) => {
    const { error } = await guardarEnSupa("ordenes_trabajo", updated);
    return !error;
  };

  const iniciarVisita = async () => {
    if (!activeOrder) return;
    const ok = await updateOrder({
      ...activeOrder,
      estado: "en_sitio",
      hora_inicio: activeOrder.hora_inicio || new Date().toISOString()
    });
    if (ok) sileo.success("Visita iniciada — cronómetro en curso");
  };

  const finalizarVisita = async () => {
    if (!activeOrder) return;
    const nowIso = new Date().toISOString();
    const startMs = activeOrder.hora_inicio ? new Date(activeOrder.hora_inicio).getTime() : Date.now();
    const mins = Math.max(1, Math.round((Date.now() - startMs) / 60000));
    const nextEstado = activeOrder.firma_cliente_img ? "completada" : "pendiente_firma";
    const ok = await updateOrder({
      ...activeOrder,
      hora_inicio: activeOrder.hora_inicio || nowIso,
      hora_fin: nowIso,
      duracion_minutos: mins,
      estado: nextEstado
    });
    if (ok) sileo.success(`Visita finalizada (${formatDurationShort(mins)})`);
  };

  const toggleCheckItem = async (itemId) => {
    if (!activeOrder) return;
    const next = (activeOrder.checklist || []).map(c =>
      c.id === itemId ? { ...c, completado: !c.completado } : c
    );
    await updateOrder({ ...activeOrder, checklist: next });
  };

  const updateCheckNote = async (itemId, nota) => {
    if (!activeOrder) return;
    const next = (activeOrder.checklist || []).map(c =>
      c.id === itemId ? { ...c, nota } : c
    );
    await updateOrder({ ...activeOrder, checklist: next });
  };

  const addCheckItem = async () => {
    if (!activeOrder || !newCheckText.trim()) return;
    const next = [
      ...(activeOrder.checklist || []),
      { id: "chk_" + uid(), titulo: newCheckText.trim(), completado: false, nota: "" }
    ];
    setNewCheckText("");
    await updateOrder({ ...activeOrder, checklist: next });
  };

  const removeCheckItem = async (itemId) => {
    if (!activeOrder) return;
    await updateOrder({ ...activeOrder, checklist: (activeOrder.checklist || []).filter(c => c.id !== itemId) });
  };

  const addEquipment = async () => {
    if (!activeOrder) return;
    if (!newEquip.descripcion.trim()) return sileo.error("Indica la descripción del equipo o material.");
    const item = {
      id: "eq_" + uid(),
      descripcion: newEquip.descripcion.trim(),
      modelo: newEquip.modelo.trim(),
      serie: newEquip.serie.trim(),
      cantidad: Math.max(1, Number(newEquip.cantidad) || 1),
      garantia: newEquip.garantia.trim() || "—"
    };
    setNewEquip({ descripcion: "", modelo: "", serie: "", cantidad: 1, garantia: "12 meses" });
    const ok = await updateOrder({ ...activeOrder, equipos: [...(activeOrder.equipos || []), item] });
    if (ok) sileo.success("Equipo agregado al acta");
  };

  const removeEquipment = async (eqId) => {
    if (!activeOrder) return;
    await updateOrder({ ...activeOrder, equipos: (activeOrder.equipos || []).filter(e => e.id !== eqId) });
  };

  const handleUploadPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !activeOrder) return;
    if ((activeOrder.fotos || []).length >= 8) {
      return sileo.error("Máximo 8 fotografías por orden para mantener el acta ligera.");
    }
    try {
      const dataUrl = await compressImageFile(file, 900, 0.72);
      const nextFoto = {
        id: "ft_" + uid(),
        etapa: photoStage,
        nota: photoNote.trim() || `Evidencia (${photoStage})`,
        dataUrl,
        creado: new Date().toISOString()
      };
      setPhotoNote("");
      const ok = await updateOrder({ ...activeOrder, fotos: [...(activeOrder.fotos || []), nextFoto] });
      if (ok) sileo.success("Fotografía guardada en el acta");
    } catch (err) {
      sileo.error(err?.message || "No se pudo procesar la fotografía.");
    }
  };

  const removePhoto = async (fotoId) => {
    if (!activeOrder) return;
    await updateOrder({ ...activeOrder, fotos: (activeOrder.fotos || []).filter(f => f.id !== fotoId) });
  };

  const abrirModalFirma = () => {
    if (!activeOrder) return;
    setSignForm({
      firma_cliente_nombre: activeOrder.firma_cliente_nombre || activeOrder.cliente_nombre || "",
      firma_cliente_cedula: activeOrder.firma_cliente_cedula || activeOrder.cliente_cedula || "",
      firma_cliente_img: activeOrder.firma_cliente_img || "",
      firma_tecnico_img: activeOrder.firma_tecnico_img || ""
    });
    setShowSignModal(true);
  };

  const guardarFirmasEnCampo = async () => {
    if (!activeOrder) return;
    if (!signForm.firma_cliente_img) return sileo.error("Solicita la firma del cliente en el recuadro.");
    if (!signForm.firma_cliente_nombre.trim()) return sileo.error("Indica el nombre de quien recibe.");
    const nowIso = new Date().toISOString();
    const startMs = activeOrder.hora_inicio ? new Date(activeOrder.hora_inicio).getTime() : Date.now();
    const duracion = activeOrder.duracion_minutos || (activeOrder.hora_inicio ? Math.max(1, Math.round((Date.now() - startMs) / 60000)) : 0);

    const updated = {
      ...activeOrder,
      firma_cliente_nombre: signForm.firma_cliente_nombre.trim(),
      firma_cliente_cedula: signForm.firma_cliente_cedula.trim(),
      firma_cliente_img: signForm.firma_cliente_img,
      firma_tecnico_img: signForm.firma_tecnico_img || activeOrder.firma_tecnico_img || "",
      firma_fecha: nowIso,
      hora_fin: activeOrder.hora_fin || nowIso,
      duracion_minutos: duracion,
      estado: "completada"
    };
    const ok = await updateOrder(updated);
    if (ok) {
      setShowSignModal(false);
      sileo.success("Acta firmada y marcada como completada");
    }
  };

  const abrirWaActa = (ot) => {
    const activeWa = waAccs.find(a => a.estado === "conectado" || a.ready) || waAccs[0];
    const doneChk = (ot.checklist || []).filter(c => c.completado).length;
    const totalChk = (ot.checklist || []).length;
    const eqCount = (ot.equipos || []).length;
    const texto = `Estimado/a ${ot.cliente_nombre},\n\nConfirmamos la finalización de la Orden de Trabajo *${ot.codigo}* correspondiente a *${ot.titulo}*.\n\n` +
      `• Responsable técnico: ${ot.tecnico_nombre || orgName}\n` +
      `• Equipos / ítems registrados: ${eqCount}\n` +
      `• Verificación técnica: ${doneChk} de ${totalChk} puntos completados\n` +
      (ot.firma_cliente_nombre ? `• Recibido conforme por: ${ot.firma_cliente_nombre}\n` : "") +
      `\nAdjuntamos o quedamos atentos para compartir su Acta de Entrega formal en PDF.\nAtentamente,\n${orgName}`;
    setWaModal({
      title: `Enviar resumen de Acta · ${ot.codigo}`,
      phone: ot.cliente_telefono || "",
      accountId: activeWa?.id || "",
      dealId: ot.deal_id || null,
      texto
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
          sileo.success("Resumen enviado por WhatsApp");
          setWaModal(null);
          return;
        }
      } catch (_) {}
      finally {
        setSendingWa(false);
      }
    }

    const digits = cleanPhone.replace(/\D/g, "");
    window.open(
      digits ? `https://wa.me/${digits}?text=${encodeURIComponent(cleanText)}` : `https://wa.me/?text=${encodeURIComponent(cleanText)}`,
      "_blank",
      "noopener,noreferrer"
    );
    setWaModal(null);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <EncabezadoSeccion
        title="Órdenes de Trabajo y Actas de Entrega"
        sub="Registra instalaciones, equipos con serie, evidencia fotográfica y firma digital del cliente en sitio (funciona sin conexión)"
        actions={
          <Btn size="sm" onClick={abrirNuevaOrden}>
            <Ico k="plus" size={14} /> Nueva Orden de Trabajo
          </Btn>
        }
      />

      {/* KPIs */}
      <div className="crm-grid-4-mobile-2" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
        {[
          { label: "Total Órdenes", val: kpis.total, color: T.white },
          { label: "Programadas / En Sitio", val: kpis.programadas + kpis.enSitio, color: "#2563EB" },
          { label: "Pendientes de Firma", val: kpis.pendFirma, color: kpis.pendFirma > 0 ? "#7C3AED" : T.whiteDim },
          { label: "Completadas y Firmadas", val: kpis.completadas, color: T.green }
        ].map((k, i) => (
          <Tarjeta key={i} style={{ padding: "14px 16px", background: T.bg1 }}>
            <div style={{ fontSize: 11, fontWeight: 600, color: T.whiteDim, textTransform: "uppercase" }}>{k.label}</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: k.color, marginTop: 4, fontVariantNumeric: "tabular-nums" }}>{k.val}</div>
          </Tarjeta>
        ))}
      </div>

      {/* FILTROS */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ flex: 1, minWidth: 230, position: "relative" }}>
          <Ico k="search" size={14} style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", color: T.whiteDim, pointerEvents: "none" }} />
          <Inp
            value={busqueda}
            onChange={e => setBusqueda(e.target.value)}
            placeholder="Buscar por código OT, cliente, cédula, equipo o número de serie..."
            style={{ paddingLeft: 32 }}
          />
        </div>
        <Sel value={filtroEstado} onChange={e => setFiltroEstado(e.target.value)} style={{ width: 175 }}>
          <option value="todos">Todos los estados</option>
          {Object.entries(ESTADOS_OT).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </Sel>
        <Sel value={filtroTecnico} onChange={e => setFiltroTecnico(e.target.value)} style={{ width: 185 }}>
          <option value="todos">Todos los técnicos</option>
          {tecnicosDisponibles.map(n => <option key={n} value={n}>{n}</option>)}
        </Sel>
      </div>

      {/* CONTENIDO PRINCIPAL: LISTA O DETALLE */}
      {!activeOrder ? (
        filtradas.length === 0 ? (
          <Tarjeta style={{ padding: 36, textAlign: "center" }}>
            <Vacio text={ordenes.length === 0 ? "Aún no tienes órdenes de trabajo registradas. Crea tu primera orden para levantar actas de instalación y firma en campo." : "No hay órdenes que coincidan con el filtro aplicado."} />
            {ordenes.length === 0 && (
              <div style={{ marginTop: 14 }}>
                <Btn onClick={abrirNuevaOrden}><Ico k="plus" size={14} /> Crear primera Orden de Trabajo</Btn>
              </div>
            )}
          </Tarjeta>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(330px, 1fr))", gap: 14 }}>
            {filtradas.map(ot => {
              const st = ESTADOS_OT[ot.estado] || ESTADOS_OT.programada;
              const totalChk = (ot.checklist || []).length;
              const doneChk = (ot.checklist || []).filter(c => c.completado).length;
              const pct = totalChk > 0 ? Math.round((doneChk / totalChk) * 100) : 0;
              return (
                <Tarjeta
                  key={ot.id}
                  onClick={() => setSelectedId(ot.id)}
                  style={{ padding: 16, background: T.bg1, cursor: "pointer", display: "flex", flexDirection: "column", gap: 10 }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, letterSpacing: "0.04em" }}>{ot.codigo} · {ot.tipo}</div>
                      <div style={{ fontSize: 15, fontWeight: 700, color: T.white, marginTop: 2 }}>{ot.titulo}</div>
                    </div>
                    <span style={{ fontSize: 11, fontWeight: 700, padding: "3px 9px", borderRadius: 99, color: st.color, background: st.bg, whiteSpace: "nowrap" }}>
                      {st.label}
                    </span>
                  </div>

                  <div style={{ fontSize: 12.5, color: T.whiteOff }}>
                    <strong>{ot.cliente_nombre}</strong>
                    {ot.cliente_cedula ? ` · C.I./RUC: ${ot.cliente_cedula}` : ""}
                  </div>
                  {ot.direccion && (
                    <div style={{ fontSize: 12, color: T.whiteDim }}>{ot.direccion}</div>
                  )}

                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, color: T.whiteDim }}>
                    <span>Checklist: {doneChk}/{totalChk} ({pct}%)</span>
                    <span>{(ot.equipos || []).length} equipos · {(ot.fotos || []).length} fotos</span>
                  </div>
                  <div style={{ height: 5, borderRadius: 99, background: T.bg2, overflow: "hidden" }}>
                    <div style={{ width: `${pct}%`, height: "100%", background: ot.estado === "completada" ? T.green : T.teal }} />
                  </div>

                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 11.5, color: T.whiteDim, borderTop: `1px solid ${T.border}`, paddingTop: 9, marginTop: 2 }}>
                    <span>Resp: {ot.tecnico_nombre || "—"}</span>
                    <span>{fdate(ot.fecha_programada || ot.creado)}</span>
                  </div>
                </Tarjeta>
              );
            })}
          </div>
        )
      ) : (
        /* VISTA DETALLADA DE LA ORDEN DE TRABAJO */
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Tarjeta style={{ padding: 18, background: T.bg1 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <Btn variant="secundario" size="sm" onClick={() => setSelectedId(null)}>
                    ← Volver
                  </Btn>
                  <span style={{ fontSize: 12, fontWeight: 800, color: T.whiteDim, letterSpacing: "0.05em" }}>{activeOrder.codigo}</span>
                  <span style={{
                    fontSize: 11, fontWeight: 700, padding: "3px 9px", borderRadius: 99,
                    color: (ESTADOS_OT[activeOrder.estado] || ESTADOS_OT.programada).color,
                    background: (ESTADOS_OT[activeOrder.estado] || ESTADOS_OT.programada).bg
                  }}>
                    {(ESTADOS_OT[activeOrder.estado] || ESTADOS_OT.programada).label}
                  </span>
                </div>
                <h3 style={{ margin: "6px 0 0", fontSize: 19, fontWeight: 800, color: T.white }}>{activeOrder.titulo}</h3>
                <div style={{ fontSize: 12.5, color: T.whiteDim }}>
                  Cliente: <strong style={{ color: T.whiteOff }}>{activeOrder.cliente_nombre}</strong>
                  {activeOrder.cliente_cedula ? ` · C.I./RUC: ${activeOrder.cliente_cedula}` : ""}
                  {activeOrder.cliente_telefono ? ` · ${activeOrder.cliente_telefono}` : ""}
                  {activeOrder.direccion ? ` · Sitio: ${activeOrder.direccion}` : ""}
                </div>
              </div>

              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {activeOrder.estado === "programada" && (
                  <Btn size="sm" onClick={iniciarVisita}><Ico k="clock" size={13} /> Iniciar visita</Btn>
                )}
                {activeOrder.estado === "en_sitio" && (
                  <Btn size="sm" onClick={finalizarVisita}><Ico k="check" size={13} /> Finalizar visita</Btn>
                )}
                <Btn size="sm" variant={activeOrder.firma_cliente_img ? "secundario" : "primario"} onClick={abrirModalFirma}>
                  <Ico k="edit" size={13} /> {activeOrder.firma_cliente_img ? "Ver / Actualizar Firma" : "Firmar en Campo"}
                </Btn>
                <Btn size="sm" variant="secundario" onClick={() => downloadWorkOrderPdf({ orden: activeOrder, empresa: orgName, emitidoPor: db.usuario?.name })}>
                  <Ico k="download" size={13} /> Acta PDF
                </Btn>
                <Btn size="sm" variant="secundario" onClick={() => abrirWaActa(activeOrder)}>
                  <Ico k="phone" size={13} /> WhatsApp
                </Btn>
                <Btn size="sm" variant="secundario" onClick={() => abrirEditarOrden(activeOrder)}>
                  <Ico k="cog" size={13} />
                </Btn>
                {eliminarDeSupa && (
                  <Btn size="sm" variant="fantasma" style={{ color: T.red }} onClick={async () => {
                    if (!confirm(`¿Eliminar la orden ${activeOrder.codigo}? (Quedará respaldada en la Papelera)`)) return;
                    await eliminarDeSupa("ordenes_trabajo", activeOrder.id);
                    setSelectedId(null);
                    sileo.success("Orden enviada a la papelera");
                  }}>
                    <Ico k="trash" size={13} />
                  </Btn>
                )}
              </div>
            </div>

            {/* Control de tiempos en sitio */}
            <div style={{
              marginTop: 14, padding: "10px 14px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`,
              display: "flex", gap: 18, flexWrap: "wrap", alignItems: "center", fontSize: 12, color: T.whiteDim
            }}>
              <span>Técnico: <strong style={{ color: T.white }}>{activeOrder.tecnico_nombre || "—"}</strong></span>
              <span>Programada: <strong style={{ color: T.white }}>{fdate(activeOrder.fecha_programada)}</strong></span>
              <span>Inicio: <strong style={{ color: T.white }}>{formatClock(activeOrder.hora_inicio)}</strong></span>
              <span>Fin: <strong style={{ color: T.white }}>{formatClock(activeOrder.hora_fin)}</strong></span>
              <span>Duración: <strong style={{ color: T.white }}>{formatDurationShort(activeOrder.duracion_minutos)}</strong></span>
              <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 6 }}>
                <span>Estado:</span>
                <Sel
                  value={activeOrder.estado}
                  onChange={e => updateOrder({ ...activeOrder, estado: e.target.value })}
                  style={{ height: 28, fontSize: 12, padding: "0 8px", width: 150 }}
                >
                  {Object.entries(ESTADOS_OT).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </Sel>
              </div>
            </div>
          </Tarjeta>

          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
            {/* CHECKLIST TÉCNICO */}
            <Tarjeta style={{ padding: 16, background: T.bg1, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white }}>Checklist Técnico de Verificación</div>
                <span style={{ fontSize: 11.5, color: T.whiteDim, fontWeight: 600 }}>
                  {(activeOrder.checklist || []).filter(c => c.completado).length}/{(activeOrder.checklist || []).length}
                </span>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                {(activeOrder.checklist || []).map(item => (
                  <div key={item.id} style={{ padding: "8px 10px", borderRadius: 7, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 5 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <input
                        type="checkbox"
                        checked={Boolean(item.completado)}
                        onChange={() => toggleCheckItem(item.id)}
                        style={{ width: 16, height: 16, cursor: "pointer", accentColor: T.teal }}
                      />
                      <span style={{
                        flex: 1, fontSize: 12.5, fontWeight: 600,
                        color: item.completado ? T.whiteDim : T.white,
                        textDecoration: item.completado ? "line-through" : "none"
                      }}>
                        {item.titulo}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeCheckItem(item.id)}
                        style={{ background: "none", border: "none", color: T.whiteDim, cursor: "pointer", padding: 2 }}
                      >
                        <Ico k="x" size={12} />
                      </button>
                    </div>
                    <input
                      type="text"
                      defaultValue={item.nota || ""}
                      onBlur={e => { if (e.target.value !== (item.nota || "")) updateCheckNote(item.id, e.target.value); }}
                      placeholder="Observación opcional..."
                      style={{
                        fontSize: 11.5, padding: "4px 8px", borderRadius: 5,
                        border: `1px solid ${T.border}`, background: T.bg1, color: T.whiteOff, outline: "none"
                      }}
                    />
                  </div>
                ))}
              </div>
              <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                <Inp
                  value={newCheckText}
                  onChange={e => setNewCheckText(e.target.value)}
                  onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addCheckItem(); } }}
                  placeholder="Agregar punto de control técnico..."
                  style={{ flex: 1 }}
                />
                <Btn size="sm" onClick={addCheckItem}><Ico k="plus" size={13} /></Btn>
              </div>
            </Tarjeta>

            {/* EQUIPOS Y MATERIALES CON NÚMERO DE SERIE */}
            <Tarjeta style={{ padding: 16, background: T.bg1, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white }}>Equipos / Materiales Instalados ({(activeOrder.equipos || []).length})</div>

              {(activeOrder.equipos || []).length === 0 ? (
                <div style={{ fontSize: 12, color: T.whiteDim, padding: "10px 0" }}>
                  Agrega los equipos entregados o instalados con su modelo, número de serie/MAC y garantía para que aparezcan en el Acta PDF.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                  {(activeOrder.equipos || []).map(eq => (
                    <div key={eq.id} style={{ padding: "8px 10px", borderRadius: 7, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", justifyContent: "space-between", gap: 8 }}>
                      <div>
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: T.white }}>
                          {eq.cantidad}x {eq.descripcion}
                        </div>
                        <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 2 }}>
                          {[eq.modelo ? `Modelo: ${eq.modelo}` : null, eq.serie ? `Serie/MAC: ${eq.serie}` : null, eq.garantia ? `Garantía: ${eq.garantia}` : null].filter(Boolean).join(" · ")}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeEquipment(eq.id)}
                        style={{ background: "none", border: "none", color: T.red, cursor: "pointer", padding: 2 }}
                      >
                        <Ico k="trash" size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, paddingTop: 6, borderTop: `1px solid ${T.border}` }}>
                <Inp value={newEquip.descripcion} onChange={e => setNewEquip(p => ({ ...p, descripcion: e.target.value }))} placeholder="Descripción (ej. Cámara 4MP)" style={{ gridColumn: "1 / -1" }} />
                <Inp value={newEquip.modelo} onChange={e => setNewEquip(p => ({ ...p, modelo: e.target.value }))} placeholder="Marca / Modelo" />
                <Inp value={newEquip.serie} onChange={e => setNewEquip(p => ({ ...p, serie: e.target.value }))} placeholder="N° Serie / MAC" />
                <Inp type="number" min={1} value={newEquip.cantidad} onChange={e => setNewEquip(p => ({ ...p, cantidad: e.target.value }))} placeholder="Cantidad" />
                <Inp value={newEquip.garantia} onChange={e => setNewEquip(p => ({ ...p, garantia: e.target.value }))} placeholder="Garantía (ej. 12 meses)" />
                <div style={{ gridColumn: "1 / -1" }}>
                  <Btn size="sm" variant="secundario" onClick={addEquipment} style={{ width: "100%" }}>
                    <Ico k="plus" size={13} /> Agregar equipo al acta
                  </Btn>
                </div>
              </div>
            </Tarjeta>
          </div>

          {/* FOTOS DE EVIDENCIA Y OBSERVACIONES */}
          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.2fr 0.8fr", gap: 14 }}>
            <Tarjeta style={{ padding: 16, background: T.bg1, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white }}>Evidencia Fotográfica ({(activeOrder.fotos || []).length}/8)</div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  <Sel value={photoStage} onChange={e => setPhotoStage(e.target.value)} style={{ height: 30, fontSize: 12, width: 105 }}>
                    <option value="Antes">Antes</option>
                    <option value="Durante">Durante</option>
                    <option value="Despues">Después</option>
                  </Sel>
                  <Inp value={photoNote} onChange={e => setPhotoNote(e.target.value)} placeholder="Descripción foto..." style={{ height: 30, width: 150, fontSize: 12 }} />
                  <label style={{
                    display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 11px", borderRadius: 7,
                    background: T.teal, color: T.btnText, fontSize: 12, fontWeight: 700, cursor: "pointer"
                  }}>
                    <Ico k="camera" size={13} /> Subir Foto
                    <input type="file" accept="image/*" capture="environment" onChange={handleUploadPhoto} style={{ display: "none" }} />
                  </label>
                </div>
              </div>

              {(activeOrder.fotos || []).length === 0 ? (
                <div style={{ fontSize: 12, color: T.whiteDim, padding: "12px 0" }}>
                  Toma o adjunta fotos del antes, durante y después de la instalación. Se comprimen automáticamente para funcionar incluso sin internet.
                </div>
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(145px, 1fr))", gap: 10 }}>
                  {(activeOrder.fotos || []).map(f => (
                    <div key={f.id} style={{ borderRadius: 8, overflow: "hidden", border: `1px solid ${T.border}`, background: T.bg0, position: "relative" }}>
                      <img
                        src={f.dataUrl}
                        alt={f.nota || "Evidencia"}
                        onClick={() => setZoomPhoto(f)}
                        style={{ width: "100%", height: 110, objectFit: "cover", display: "block", cursor: "zoom-in" }}
                      />
                      <button
                        type="button"
                        onClick={() => removePhoto(f.id)}
                        style={{
                          position: "absolute", top: 6, right: 6, width: 22, height: 22, borderRadius: "50%",
                          border: "none", background: "rgba(15,23,42,0.75)", color: "#FFFFFF", cursor: "pointer",
                          display: "flex", alignItems: "center", justifyContent: "center"
                        }}
                      >
                        <Ico k="x" size={11} />
                      </button>
                      <div style={{ padding: "6px 8px", fontSize: 11, color: T.whiteOff }}>
                        <strong>{f.etapa}</strong> · {f.nota || "Evidencia"}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Tarjeta>

            {/* CONFORMIDAD Y OBSERVACIONES */}
            <Tarjeta style={{ padding: 16, background: T.bg1, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white }}>Observaciones y Firma de Conformidad</div>
              <textarea
                rows={4}
                defaultValue={activeOrder.observaciones || ""}
                onBlur={e => { if (e.target.value !== (activeOrder.observaciones || "")) updateOrder({ ...activeOrder, observaciones: e.target.value }); }}
                placeholder="Notas técnicas, recomendaciones de mantenimiento o acuerdos finales..."
                style={{
                  width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: 8,
                  border: `1px solid ${T.border}`, background: T.bg0, color: T.white, fontSize: 12.5,
                  fontFamily: "inherit", resize: "vertical"
                }}
              />

              {activeOrder.firma_cliente_img ? (
                <div style={{ padding: 12, borderRadius: 8, background: "rgba(21,128,61,0.08)", border: "1px solid rgba(21,128,61,0.28)", display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: T.green }}>Conformidad firmada en sitio</div>
                  <div style={{ background: "#FFFFFF", borderRadius: 6, padding: 6, border: `1px solid ${T.border}` }}>
                    <img src={activeOrder.firma_cliente_img} alt="Firma cliente" style={{ width: "100%", height: 64, objectFit: "contain" }} />
                  </div>
                  <div style={{ fontSize: 11.5, color: T.whiteOff }}>
                    <strong>{activeOrder.firma_cliente_nombre}</strong>
                    {activeOrder.firma_cliente_cedula ? ` · C.I./RUC: ${activeOrder.firma_cliente_cedula}` : ""}
                  </div>
                </div>
              ) : (
                <div style={{ padding: 12, borderRadius: 8, background: T.bg0, border: `1px dashed ${T.borderHi}`, textAlign: "center" }}>
                  <div style={{ fontSize: 12, color: T.whiteDim, marginBottom: 8 }}>Aún pendiente de firma de conformidad del cliente.</div>
                  <Btn size="sm" onClick={abrirModalFirma}><Ico k="edit" size={13} /> Capturar Firma en Pantalla</Btn>
                </div>
              )}
            </Tarjeta>
          </div>
        </div>
      )}

      {/* MODAL CREAR / EDITAR ORDEN */}
      <Modal
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        title={form.id ? `Editar Orden ${form.codigo}` : "Nueva Orden de Trabajo"}
        width={620}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Vincular Proyecto (opcional)">
              <Sel value={form.proyecto_id} onChange={e => onSelectProyecto(e.target.value)}>
                <option value="">— Sin proyecto vinculado —</option>
                {(db.proyectos_entrega || []).map(p => (
                  <option key={p.id} value={p.id}>{p.titulo} ({p.cliente_nombre})</option>
                ))}
              </Sel>
            </Campo>
            <Campo label="Vincular Contacto (opcional)">
              <Sel value={form.contacto_id} onChange={e => onSelectContacto(e.target.value)}>
                <option value="">— Seleccionar contacto —</option>
                {(db.contactos || []).map(c => (
                  <option key={c.id} value={c.id}>{c.nombre} {c.empresa ? `· ${c.empresa}` : ""}</option>
                ))}
              </Sel>
            </Campo>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "140px 1fr", gap: 10 }}>
            <Campo label="Código OT">
              <Inp value={form.codigo} onChange={e => setForm(f => ({ ...f, codigo: e.target.value }))} placeholder="OT-001" />
            </Campo>
            <Campo label="Servicio / Título de la Orden *">
              <Inp value={form.titulo} onChange={e => setForm(f => ({ ...f, titulo: e.target.value }))} placeholder="Ej. Instalación de 8 cámaras Hikvision + DVR" />
            </Campo>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Cliente *">
              <Inp value={form.cliente_nombre} onChange={e => setForm(f => ({ ...f, cliente_nombre: e.target.value }))} placeholder="Nombre completo o razón social" />
            </Campo>
            <Campo label="Cédula / RUC">
              <Inp value={form.cliente_cedula} onChange={e => setForm(f => ({ ...f, cliente_cedula: e.target.value }))} placeholder="Ej. 1005058241" />
            </Campo>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Teléfono / WhatsApp">
              <Inp value={form.cliente_telefono} onChange={e => setForm(f => ({ ...f, cliente_telefono: e.target.value }))} placeholder="+593 9..." />
            </Campo>
            <Campo label="Correo">
              <Inp value={form.cliente_email} onChange={e => setForm(f => ({ ...f, cliente_email: e.target.value }))} placeholder="cliente@empresa.com" />
            </Campo>
          </div>

          <Campo label="Dirección / Sitio de instalación o entrega">
            <Inp value={form.direccion} onChange={e => setForm(f => ({ ...f, direccion: e.target.value }))} placeholder="Dirección exacta, oficina o referencia" />
          </Campo>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
            <Campo label="Tipo de servicio">
              <Sel value={form.tipo} onChange={e => setForm(f => ({ ...f, tipo: e.target.value }))}>
                <option value="Instalación">Instalación</option>
                <option value="Entrega de Software">Entrega de Software</option>
                <option value="Mantenimiento">Mantenimiento</option>
                <option value="Soporte en Sitio">Soporte en Sitio</option>
                <option value="Inspección">Inspección</option>
              </Sel>
            </Campo>
            <Campo label="Técnico / Responsable">
              <Inp value={form.tecnico_nombre} onChange={e => setForm(f => ({ ...f, tecnico_nombre: e.target.value }))} list="ot-tecnicos-list" />
              <datalist id="ot-tecnicos-list">
                {tecnicosDisponibles.map(n => <option key={n} value={n} />)}
              </datalist>
            </Campo>
            <Campo label="Fecha programada">
              <Inp type="date" value={form.fecha_programada} onChange={e => setForm(f => ({ ...f, fecha_programada: e.target.value }))} />
            </Campo>
          </div>

          {!form.id && (
            <Campo label="Plantilla de Checklist inicial">
              <Sel value={form.plantilla} onChange={e => {
                const v = e.target.value;
                setForm(f => ({ ...f, plantilla: v, tipo: CHECKLIST_TEMPLATES[v]?.tipo || f.tipo }));
              }}>
                {Object.entries(CHECKLIST_TEMPLATES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                <option value="ninguna">Sin plantilla (lista vacía)</option>
              </Sel>
            </Campo>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 6 }}>
            <Btn variant="secundario" onClick={() => setShowCreateModal(false)}>Cancelar</Btn>
            <Btn onClick={guardarOrdenModal} disabled={saving}>
              {saving ? "Guardando..." : form.id ? "Guardar Cambios" : "Crear Orden de Trabajo"}
            </Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL FIRMA EN CAMPO */}
      <Modal
        open={showSignModal}
        onClose={() => setShowSignModal(false)}
        title={`Firma de Conformidad · ${activeOrder?.codigo || ""}`}
        width={580}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Nombre de quien recibe *">
              <Inp value={signForm.firma_cliente_nombre} onChange={e => setSignForm(s => ({ ...s, firma_cliente_nombre: e.target.value }))} placeholder="Nombre completo" />
            </Campo>
            <Campo label="Cédula / RUC">
              <Inp value={signForm.firma_cliente_cedula} onChange={e => setSignForm(s => ({ ...s, firma_cliente_cedula: e.target.value }))} placeholder="Documento de identidad" />
            </Campo>
          </div>

          <SignaturePad
            label="Firma del Cliente *"
            value={signForm.firma_cliente_img}
            onChange={val => setSignForm(s => ({ ...s, firma_cliente_img: val }))}
          />

          <SignaturePad
            label="Firma del Técnico Responsable (opcional)"
            value={signForm.firma_tecnico_img}
            onChange={val => setSignForm(s => ({ ...s, firma_tecnico_img: val }))}
          />

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
            <Btn variant="secundario" onClick={() => setShowSignModal(false)}>Cancelar</Btn>
            <Btn onClick={guardarFirmasEnCampo}>
              <Ico k="check" size={13} /> Confirmar Firma y Completar Orden
            </Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL WHATSAPP */}
      <Modal open={Boolean(waModal)} onClose={() => setWaModal(null)} title={waModal?.title || "Enviar por WhatsApp"} width={520}>
        {waModal && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {waAccs.length > 0 && (
              <Campo label="Cuenta de WhatsApp emisora">
                <Sel value={waModal.accountId} onChange={e => setWaModal(m => ({ ...m, accountId: e.target.value }))}>
                  {waAccs.map(a => <option key={a.id} value={a.id}>{a.nombre || a.phone || a.id}</option>)}
                </Sel>
              </Campo>
            )}
            <Campo label="Teléfono destino">
              <Inp value={waModal.phone} onChange={e => setWaModal(m => ({ ...m, phone: e.target.value }))} placeholder="+593 9..." />
            </Campo>
            <Campo label="Mensaje">
              <textarea
                rows={7}
                value={waModal.texto}
                onChange={e => setWaModal(m => ({ ...m, texto: e.target.value }))}
                style={{ width: "100%", boxSizing: "border-box", padding: 10, borderRadius: 8, border: `1px solid ${T.border}`, background: T.bg0, color: T.white, fontSize: 12.5, fontFamily: "inherit" }}
              />
            </Campo>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Btn variant="secundario" onClick={() => setWaModal(null)}>Cancelar</Btn>
              <Btn onClick={confirmarWa} disabled={sendingWa}>
                <Ico k="send" size={13} /> {sendingWa ? "Enviando..." : "Confirmar envío"}
              </Btn>
            </div>
          </div>
        )}
      </Modal>

      {/* VISOR AMPLIADO DE FOTO */}
      <Modal open={Boolean(zoomPhoto)} onClose={() => setZoomPhoto(null)} title={zoomPhoto ? `${zoomPhoto.etapa} · ${zoomPhoto.nota || "Evidencia"}` : "Evidencia"} width={720}>
        {zoomPhoto && (
          <img src={zoomPhoto.dataUrl} alt={zoomPhoto.nota || "Evidencia"} style={{ width: "100%", maxHeight: "72vh", objectFit: "contain", borderRadius: 8 }} />
        )}
      </Modal>
    </div>
  );
};

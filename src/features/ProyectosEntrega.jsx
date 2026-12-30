import { useState, useMemo, useRef } from "react";
import { T } from "../theme";
import { uid, fdate, getApiUrl } from "../utils";
import { Btn, Inp, Sel, Campo, Modal, Tarjeta, EncabezadoSeccion, Ico, Vacio } from "../components/ui";
import { sileo } from "../utils/sileo";
import { buildPortalLink } from "./PortalClientes";
import { getAccessibleWhatsAppAccounts } from "../utils/whatsappAccess";

export const DEFAULT_PROJECT_TEMPLATES = [
  {
    id: "tpl_web",
    nombre: "Página Web / E-commerce",
    descripcion: "Flujo estándar desde levantamiento hasta publicación con SSL",
    tareas: [
      { titulo: "Recepción de logo, accesos y contenido del cliente", dias: 2, visible_cliente: true },
      { titulo: "Diseño de estructura y vista previa inicial", dias: 5, visible_cliente: true },
      { titulo: "Desarrollo completo y adaptación a celular", dias: 10, visible_cliente: true },
      { titulo: "Revisión con cliente y ajustes finales", dias: 13, visible_cliente: true },
      { titulo: "Publicación en dominio, SSL y entrega final", dias: 15, visible_cliente: true }
    ]
  },
  {
    id: "tpl_sistema",
    nombre: "Implementación Sistema Contable / CRM",
    descripcion: "Puesta en marcha de software empresarial y capacitación",
    tareas: [
      { titulo: "Levantamiento de requerimientos y catálogo inicial", dias: 2, visible_cliente: true },
      { titulo: "Configuración de empresa, usuarios y permisos", dias: 4, visible_cliente: true },
      { titulo: "Migración de clientes y productos iniciales", dias: 7, visible_cliente: true },
      { titulo: "Pruebas en vivo y validación de documentos", dias: 10, visible_cliente: true },
      { titulo: "Capacitación al equipo y salida a producción", dias: 12, visible_cliente: true }
    ]
  },
  {
    id: "tpl_mensual",
    nombre: "Servicio / Campaña Mensual",
    descripcion: "Entregables mensuales con aprobación y reporte de resultados",
    tareas: [
      { titulo: "Reunión de arranque y definición de objetivos", dias: 2, visible_cliente: true },
      { titulo: "Preparación de estrategia y entregables base", dias: 6, visible_cliente: true },
      { titulo: "Revisión y aprobación del cliente", dias: 10, visible_cliente: true },
      { titulo: "Ejecución y monitoreo de métricas", dias: 22, visible_cliente: true },
      { titulo: "Entrega de reporte mensual de resultados", dias: 28, visible_cliente: true }
    ]
  }
];

const ESTADOS_PROYECTO = {
  en_curso: { label: "En curso", color: "#2563EB", bg: "rgba(37,99,235,0.12)" },
  en_revision: { label: "En revisión", color: "#D97706", bg: "rgba(217,119,6,0.12)" },
  entregado: { label: "Entregado", color: "#16A34A", bg: "rgba(22,163,74,0.12)" },
  pausado: { label: "Pausado", color: "#71717A", bg: "rgba(113,113,122,0.14)" }
};

const addDaysYmd = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + (Number(days) || 0));
  return d.toISOString().slice(0, 10);
};

export const ProyectosEntrega = ({ db, guardarEnSupa, eliminarDeSupa, setModulo }) => {
  const [filtroEstado, setFiltroEstado] = useState("todos");
  const [busqueda, setBusqueda] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [showTemplatesModal, setShowTemplatesModal] = useState(false);
  const [newTaskText, setNewTaskText] = useState("");
  const [newTaskDate, setNewTaskDate] = useState(addDaysYmd(3));
  const [waModal, setWaModal] = useState(null);
  const [sendingWa, setSendingWa] = useState(false);
  const [creating, setCreating] = useState(false);
  const [cleaningDups, setCleaningDups] = useState(false);
  const creatingRef = useRef(false);
  const portalLockRef = useRef(false);
  const detailRef = useRef(null);

  // Plantilla editor
  const [tplForm, setTplForm] = useState({ id: "", nombre: "", descripcion: "", tareasText: "" });

  const orgActual = (db.organizacion || []).find(o => o.id === db.usuario?.org_id) || (db.organizacion || [])[0];
  const orgName = orgActual?.nombre || db.empresaConfigs?.nombre || "Ensing";

  const templates = useMemo(() => {
    const custom = orgActual?.config?.project_templates;
    return Array.isArray(custom) && custom.length > 0 ? custom : DEFAULT_PROJECT_TEMPLATES;
  }, [orgActual]);

  const proyectos = useMemo(
    () => (db.proyectos_entrega || []).slice().sort((a, b) => new Date(b.creado || 0) - new Date(a.creado || 0)),
    [db.proyectos_entrega]
  );

  // Detectar proyectos duplicados exactos (mismo cliente + título/deal) conservando el de mayor avance o más antiguo
  const duplicateProjects = useMemo(() => {
    const groups = new Map();
    proyectos.forEach(p => {
      const key = `${String(p.deal_id || "").trim()}|${String(p.titulo || "").trim().toLowerCase()}|${String(p.cliente_nombre || "").trim().toLowerCase()}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(p);
    });
    const extras = [];
    groups.forEach(list => {
      if (list.length <= 1) return;
      const sorted = list.slice().sort((a, b) => {
        const doneA = (a.tareas || []).filter(t => t.completada).length;
        const doneB = (b.tareas || []).filter(t => t.completada).length;
        if (doneB !== doneA) return doneB - doneA;
        return new Date(a.creado || 0) - new Date(b.creado || 0);
      });
      extras.push(...sorted.slice(1));
    });
    return extras;
  }, [proyectos]);

  const limpiarDuplicados = async () => {
    if (!eliminarDeSupa || duplicateProjects.length === 0 || cleaningDups) return;
    if (!confirm(`Se encontraron ${duplicateProjects.length} proyectos duplicados.\n\nSe conservará la versión principal (con mayor avance) y se eliminarán las copias repetidas. ¿Continuar?`)) return;
    setCleaningDups(true);
    try {
      for (const dup of duplicateProjects) {
        await eliminarDeSupa("proyectos_entrega", dup.id);
      }
      if (selectedId && duplicateProjects.some(d => d.id === selectedId)) {
        setSelectedId(null);
      }
      sileo.success(`${duplicateProjects.length} proyecto(s) duplicado(s) eliminados`);
    } finally {
      setCleaningDups(false);
    }
  };

  const waAccs = useMemo(
    () => getAccessibleWhatsAppAccounts(db.whatsapp_accounts, db.usuario),
    [db.whatsapp_accounts, db.usuario]
  );

  // Deals ganados primero en el selector
  const dealsOrdenados = useMemo(() => {
    const wonIds = new Set();
    (db.pipelines || []).forEach(pl => {
      (pl.etapas || []).forEach(et => {
        if (et.es_ganado || /ganad|cerrad|exito|éxito/i.test(et.nombre || "")) wonIds.add(et.id);
      });
    });
    return (db.deals || []).slice().sort((a, b) => {
      const aw = wonIds.has(a.etapa_id) ? 1 : 0;
      const bw = wonIds.has(b.etapa_id) ? 1 : 0;
      return bw - aw;
    });
  }, [db.deals, db.pipelines]);

  const [form, setForm] = useState({
    deal_id: "",
    contacto_id: "",
    cliente_nombre: "",
    cliente_telefono: "",
    cliente_email: "",
    titulo: "",
    responsable: db.usuario?.name || "",
    fecha_entrega: addDaysYmd(15),
    plantilla_id: templates[0]?.id || "",
    notas: "",
    crear_portal: true
  });

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return proyectos.filter(p => {
      if (filtroEstado !== "todos" && (p.estado || "en_curso") !== filtroEstado) return false;
      if (!q) return true;
      return [p.titulo, p.cliente_nombre, p.responsable].some(v => String(v || "").toLowerCase().includes(q));
    });
  }, [proyectos, filtroEstado, busqueda]);

  const selectedProj = proyectos.find(p => p.id === selectedId) || null;

  const getProgress = (p) => {
    const list = Array.isArray(p?.tareas) ? p.tareas : [];
    if (list.length === 0) return p?.estado === "entregado" ? 100 : 0;
    const done = list.filter(t => t.completada).length;
    return Math.round((done / list.length) * 100);
  };

  const kpis = useMemo(() => {
    const activos = proyectos.filter(p => p.estado !== "entregado" && p.estado !== "pausado");
    const entregados = proyectos.filter(p => p.estado === "entregado");
    const avg = proyectos.length > 0
      ? Math.round(proyectos.reduce((s, p) => s + getProgress(p), 0) / proyectos.length)
      : 0;
    const pendientes = proyectos.reduce((s, p) => s + (p.tareas || []).filter(t => !t.completada).length, 0);
    return { activos: activos.length, entregados: entregados.length, avg, pendientes };
  }, [proyectos]);

  const findPortalForProject = (p) => {
    if (!p) return null;
    const cLow = String(p.cliente_nombre || "").trim().toLowerCase();
    return (db.client_portals || []).find(pt =>
      (p.deal_id && pt.deal_id === p.deal_id) ||
      (p.contacto_id && pt.contacto_id === p.contacto_id) ||
      (cLow && String(pt.cliente_nombre || "").trim().toLowerCase() === cLow)
    ) || null;
  };

  const onSelectDeal = (dealId) => {
    const dl = (db.deals || []).find(d => d.id === dealId);
    const ct = dl ? (db.contactos || []).find(c => c.id === dl.contacto_id) : null;
    setForm(prev => ({
      ...prev,
      deal_id: dealId,
      contacto_id: ct?.id || prev.contacto_id,
      cliente_nombre: ct?.nombre || prev.cliente_nombre || dl?.titulo || "",
      cliente_telefono: ct?.telefono || prev.cliente_telefono,
      cliente_email: ct?.email || prev.cliente_email,
      titulo: dl?.titulo || prev.titulo,
      responsable: dl?.responsable || prev.responsable
    }));
  };

  const crearProyecto = async () => {
    if (creatingRef.current) return;
    if (!form.titulo.trim() || !form.cliente_nombre.trim()) {
      return sileo.error("Indica el título del proyecto y el nombre del cliente.");
    }

    // Evitar duplicados accidentales para el mismo deal o mismo cliente + título
    const tituloLow = form.titulo.trim().toLowerCase();
    const clienteLow = form.cliente_nombre.trim().toLowerCase();
    const yaExiste = proyectos.find(p =>
      (form.deal_id && p.deal_id === form.deal_id) ||
      (String(p.titulo || "").trim().toLowerCase() === tituloLow && String(p.cliente_nombre || "").trim().toLowerCase() === clienteLow)
    );
    if (yaExiste) {
      sileo.info("Este proyecto ya existe. Se abrió el registro existente para evitar duplicados.");
      setShowModal(false);
      setSelectedId(yaExiste.id);
      return;
    }

    creatingRef.current = true;
    setCreating(true);
    try {
      const tpl = templates.find(t => t.id === form.plantilla_id);
      const tareas = (tpl?.tareas || []).map((t, idx) => ({
        id: "ptk" + uid() + idx,
        titulo: t.titulo,
        completada: false,
        visible_cliente: t.visible_cliente !== false,
        fecha_limite: addDaysYmd(t.dias || (idx + 1) * 3),
        responsable: form.responsable || db.usuario?.name || ""
      }));

      const proj = {
        id: "prj" + uid(),
        deal_id: form.deal_id || null,
        contacto_id: form.contacto_id || null,
        cliente_nombre: form.cliente_nombre.trim(),
        cliente_telefono: form.cliente_telefono.trim(),
        cliente_email: form.cliente_email.trim(),
        titulo: form.titulo.trim(),
        responsable: form.responsable || db.usuario?.name || "",
        fecha_entrega: form.fecha_entrega || addDaysYmd(15),
        estado: "en_curso",
        notas: form.notas.trim(),
        tareas,
        creado: new Date().toISOString()
      };

      const { error } = await guardarEnSupa("proyectos_entrega", proj);
      if (error) return;

      // Si pidió crear Portal del Cliente y aún no existe, crearlo automáticamente
      if (form.crear_portal && !findPortalForProject(proj)) {
        const portalRec = {
          id: "pt" + uid(),
          token: "cli" + uid(),
          deal_id: proj.deal_id,
          contacto_id: proj.contacto_id,
          cliente_nombre: proj.cliente_nombre,
          cliente_email: proj.cliente_email,
          cliente_telefono: proj.cliente_telefono,
          proyecto_titulo: proj.titulo,
          empresa_emisora: orgName,
          asesor_nombre: proj.responsable || db.usuario?.name || "Ejecutivo",
          asesor_telefono: db.usuario?.telefono || "",
          mensaje_bienvenida: "Aquí puedes seguir paso a paso el avance de tu proyecto y tus documentos en tiempo real.",
          mostrar_etapas: true,
          mostrar_cotizaciones: true,
          mostrar_facturas: true,
          activo: true,
          creado: new Date().toISOString()
        };
        await guardarEnSupa("client_portals", portalRec);
      }

      sileo.success("Proyecto de entrega creado y conectado al Portal del Cliente");
      setShowModal(false);
      setSelectedId(proj.id);
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  };

  const updateProject = async (proj, patch) => {
    const next = { ...proj, ...patch };
    await guardarEnSupa("proyectos_entrega", next);
  };

  const toggleTask = async (proj, taskId) => {
    const nextTasks = (proj.tareas || []).map(t =>
      t.id === taskId
        ? { ...t, completada: !t.completada, fecha_completada: !t.completada ? new Date().toISOString().slice(0, 10) : null }
        : t
    );
    const allDone = nextTasks.length > 0 && nextTasks.every(t => t.completada);
    await updateProject(proj, {
      tareas: nextTasks,
      estado: allDone ? "entregado" : (proj.estado === "entregado" ? "en_curso" : proj.estado)
    });
  };

  const toggleTaskVisibility = async (proj, taskId) => {
    const nextTasks = (proj.tareas || []).map(t =>
      t.id === taskId ? { ...t, visible_cliente: t.visible_cliente === false } : t
    );
    await updateProject(proj, { tareas: nextTasks });
  };

  const addTaskToProject = async (proj) => {
    if (!newTaskText.trim()) return;
    const task = {
      id: "ptk" + uid(),
      titulo: newTaskText.trim(),
      completada: false,
      visible_cliente: true,
      fecha_limite: newTaskDate || addDaysYmd(3),
      responsable: proj.responsable || db.usuario?.name || ""
    };
    await updateProject(proj, { tareas: [...(proj.tareas || []), task] });
    setNewTaskText("");
  };

  const deleteTaskFromProject = async (proj, taskId) => {
    await updateProject(proj, { tareas: (proj.tareas || []).filter(t => t.id !== taskId) });
  };

  const asegurarPortal = async (proj) => {
    const existing = findPortalForProject(proj);
    if (existing) return existing;
    if (portalLockRef.current) return null;
    portalLockRef.current = true;
    try {
      const portalRec = {
        id: "pt" + uid(),
        token: "cli" + uid(),
        deal_id: proj.deal_id || null,
        contacto_id: proj.contacto_id || null,
        cliente_nombre: proj.cliente_nombre,
        cliente_email: proj.cliente_email || "",
        cliente_telefono: proj.cliente_telefono || "",
        proyecto_titulo: proj.titulo,
        empresa_emisora: orgName,
        asesor_nombre: proj.responsable || db.usuario?.name || "Ejecutivo",
        asesor_telefono: db.usuario?.telefono || "",
        mensaje_bienvenida: "Aquí puedes revisar en tiempo real el avance de tu proyecto y tus entregables.",
        mostrar_etapas: true,
        mostrar_cotizaciones: true,
        mostrar_facturas: true,
        activo: true,
        creado: new Date().toISOString()
      };
      await guardarEnSupa("client_portals", portalRec);
      sileo.success("Portal del cliente creado y vinculado");
      return portalRec;
    } finally {
      portalLockRef.current = false;
    }
  };

  const abrirWaAvance = async (proj) => {
    const pt = await asegurarPortal(proj);
    if (!pt) return;
    const pct = getProgress(proj);
    const url = buildPortalLink(pt.token || pt.id);
    const activeWa = waAccs.find(a => a.estado === "conectado" || a.ready) || waAccs[0];
    setWaModal({
      title: `Enviar avance a ${proj.cliente_nombre}`,
      phone: proj.cliente_telefono || "",
      accountId: activeWa?.id || "",
      dealId: proj.deal_id || null,
      texto: `Hola ${proj.cliente_nombre} 👋 Te comparto el avance actualizado de tu proyecto *${proj.titulo}* (${pct}% completado).\n\nPuedes ver cada entregable en tiempo real en tu Portal de Cliente:\n${url}`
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
          sileo.success("Avance enviado por WhatsApp");
          setWaModal(null);
          return;
        }
      } catch (_) {}
      finally { setSendingWa(false); }
    }
    const digits = cleanPhone.replace(/\D/g, "");
    window.open(digits ? `https://wa.me/${digits}?text=${encodeURIComponent(cleanText)}` : `https://wa.me/?text=${encodeURIComponent(cleanText)}`, "_blank", "noopener,noreferrer");
    setWaModal(null);
  };

  const guardarPlantilla = async () => {
    if (!tplForm.nombre.trim()) return sileo.error("Ponle un nombre a la plantilla.");
    const lines = tplForm.tareasText.split("\n").map(l => l.trim()).filter(Boolean);
    if (lines.length === 0) return sileo.error("Agrega al menos una fase/entregable (una por línea).");
    const nueva = {
      id: tplForm.id || ("tpl_" + uid()),
      nombre: tplForm.nombre.trim(),
      descripcion: tplForm.descripcion.trim() || `${lines.length} fases de entrega`,
      tareas: lines.map((titulo, i) => ({ titulo, dias: (i + 1) * 3, visible_cliente: true }))
    };
    const nextList = tplForm.id
      ? templates.map(t => t.id === tplForm.id ? nueva : t)
      : [...templates, nueva];
    if (orgActual) {
      await guardarEnSupa("organizacion", {
        ...orgActual,
        config: { ...(orgActual.config || {}), project_templates: nextList }
      });
    }
    setTplForm({ id: "", nombre: "", descripcion: "", tareasText: "" });
    sileo.success("Plantilla de proyecto guardada");
  };

  const eliminarPlantilla = async (tplId) => {
    const nextList = templates.filter(t => t.id !== tplId);
    if (orgActual) {
      await guardarEnSupa("organizacion", {
        ...orgActual,
        config: { ...(orgActual.config || {}), project_templates: nextList }
      });
      sileo.success("Plantilla eliminada");
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <EncabezadoSeccion
        title="Proyectos & Entregas Post-Venta"
        sub="Controla paso a paso la entrega de cada venta ganada y sincronízala en vivo con el Portal del Cliente"
        actions={
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {duplicateProjects.length > 0 && eliminarDeSupa && (
              <Btn variant="peligro" size="sm" onClick={limpiarDuplicados} disabled={cleaningDups}>
                <Ico k="trash" size={13} /> {cleaningDups ? "Limpiando..." : `Limpiar duplicados (${duplicateProjects.length})`}
              </Btn>
            )}
            <Btn variant="secundario" size="sm" onClick={() => setShowTemplatesModal(true)}>
              <Ico k="layers" size={13} /> Plantillas ({templates.length})
            </Btn>
            <Btn size="sm" onClick={() => {
              setForm({
                deal_id: "",
                contacto_id: "",
                cliente_nombre: "",
                cliente_telefono: "",
                cliente_email: "",
                titulo: "",
                responsable: db.usuario?.name || "",
                fecha_entrega: addDaysYmd(15),
                plantilla_id: templates[0]?.id || "",
                notas: "",
                crear_portal: true
              });
              setShowModal(true);
            }}>
              <Ico k="plus" size={13} /> Nuevo Proyecto
            </Btn>
          </div>
        }
      />

      {/* KPIs */}
      <div className="crm-grid-4-mobile-2" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
        {[
          { label: "Proyectos Activos", val: kpis.activos, color: T.white },
          { label: "Entregados", val: kpis.entregados, color: T.green },
          { label: "Avance Promedio", val: `${kpis.avg}%`, color: T.teal },
          { label: "Entregables Pendientes", val: kpis.pendientes, color: T.amber }
        ].map((k, i) => (
          <Tarjeta key={i} style={{ padding: "14px 16px", background: T.bg1 }}>
            <div style={{ fontSize: 11, fontWeight: 600, color: T.whiteDim, textTransform: "uppercase" }}>{k.label}</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: k.color, marginTop: 4, fontVariantNumeric: "tabular-nums" }}>{k.val}</div>
          </Tarjeta>
        ))}
      </div>

      {/* FILTROS */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {[
            { id: "todos", label: `Todos (${proyectos.length})` },
            { id: "en_curso", label: "En curso" },
            { id: "en_revision", label: "En revisión" },
            { id: "entregado", label: "Entregados" },
            { id: "pausado", label: "Pausados" }
          ].map(f => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFiltroEstado(f.id)}
              style={{
                padding: "6px 12px", borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
                background: filtroEstado === f.id ? T.teal : T.bg1,
                color: filtroEstado === f.id ? T.btnText : T.whiteOff,
                border: `1px solid ${filtroEstado === f.id ? T.teal : T.border}`
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div style={{ width: 240, maxWidth: "100%" }}>
          <Inp value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar proyecto o cliente..." />
        </div>
      </div>

      {/* LAYOUT PRINCIPAL: LISTA + DETALLE CHECKLIST */}
      {filtrados.length === 0 ? (
        <Tarjeta style={{ padding: 38, textAlign: "center" }}>
          <Vacio text="Aún no hay proyectos de entrega. Crea uno desde cualquier venta ganada y dale seguimiento en vivo al cliente." />
          <div style={{ marginTop: 14 }}>
            <Btn onClick={() => setShowModal(true)}><Ico k="plus" size={14} /> Crear primer Proyecto</Btn>
          </div>
        </Tarjeta>
      ) : (
        <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: selectedProj ? "1fr 1.25fr" : "repeat(auto-fill, minmax(330px, 1fr))", gap: 14, alignItems: "start" }}>
          {/* LISTA DE PROYECTOS */}
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {filtrados.map(p => {
              const pct = getProgress(p);
              const st = ESTADOS_PROYECTO[p.estado || "en_curso"] || ESTADOS_PROYECTO.en_curso;
              const doneCnt = (p.tareas || []).filter(t => t.completada).length;
              const totalCnt = (p.tareas || []).length;
              const portal = findPortalForProject(p);
              const isSel = selectedProj?.id === p.id;
              return (
                <Tarjeta
                  key={p.id}
                  onClick={() => {
                    setSelectedId(p.id);
                    if (typeof window !== "undefined" && window.innerWidth <= 900) {
                      setTimeout(() => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
                    }
                  }}
                  style={{
                    padding: 16, cursor: "pointer", background: T.bg1,
                    border: `1.5px solid ${isSel ? T.teal : T.border}`,
                    display: "flex", flexDirection: "column", gap: 10
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 14.5, fontWeight: 700, color: T.white }}>{p.titulo}</div>
                      <div style={{ fontSize: 12, color: T.whiteDim, marginTop: 2 }}>
                        {p.cliente_nombre} {p.responsable ? `· Resp: ${p.responsable}` : ""}
                      </div>
                    </div>
                    <span style={{ fontSize: 10, fontWeight: 700, padding: "3px 8px", borderRadius: 99, background: st.bg, color: st.color, flexShrink: 0 }}>
                      {st.label}
                    </span>
                  </div>

                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, marginBottom: 5 }}>
                      <span style={{ color: T.whiteDim }}>{doneCnt} de {totalCnt} entregables</span>
                      <span style={{ fontWeight: 800, color: pct === 100 ? T.green : T.white }}>{pct}%</span>
                    </div>
                    <div style={{ height: 6, borderRadius: 99, background: T.bg2, overflow: "hidden" }}>
                      <div style={{ height: "100%", width: `${pct}%`, background: pct === 100 ? T.green : T.teal, borderRadius: 99, transition: "width .3s ease" }} />
                    </div>
                  </div>

                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 11, color: T.whiteDim, flexWrap: "wrap", gap: 6 }}>
                    <span>Entrega est.: <strong>{p.fecha_entrega ? fdate(p.fecha_entrega) : "Sin fecha"}</strong></span>
                    <span style={{ color: portal ? T.green : T.whiteDim, fontWeight: portal ? 700 : 500 }}>
                      {portal ? "✓ Portal conectado" : "Sin portal aún"}
                    </span>
                  </div>
                </Tarjeta>
              );
            })}
          </div>

          {/* PANEL DE CHECKLIST DETALLADO */}
          {selectedProj && (() => {
            const pct = getProgress(selectedProj);
            const portal = findPortalForProject(selectedProj);
            return (
              <div ref={detailRef}>
              <Tarjeta style={{ padding: 18, background: T.bg1, display: "flex", flexDirection: "column", gap: 14, position: "sticky", top: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
                  <div>
                    <div style={{ fontSize: 17, fontWeight: 800, color: T.white }}>{selectedProj.titulo}</div>
                    <div style={{ fontSize: 12.5, color: T.whiteDim, marginTop: 2 }}>
                      Cliente: <strong style={{ color: T.whiteOff }}>{selectedProj.cliente_nombre}</strong>
                      {selectedProj.fecha_entrega ? ` · Entrega: ${fdate(selectedProj.fecha_entrega)}` : ""}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <Sel
                      value={selectedProj.estado || "en_curso"}
                      onChange={e => updateProject(selectedProj, { estado: e.target.value })}
                      style={{ height: 30, fontSize: 12, width: 130 }}
                    >
                      {Object.entries(ESTADOS_PROYECTO).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                    </Sel>
                    <Btn variant="fantasma" size="sm" onClick={() => setSelectedId(null)} title="Cerrar panel">
                      <Ico k="x" size={14} />
                    </Btn>
                  </div>
                </div>

                {/* BARRA DE PROGRESO + BOTONES PORTAL */}
                <div style={{ padding: 12, borderRadius: 9, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: T.white }}>Avance sincronizado con el Portal</span>
                    <span style={{ fontSize: 15, fontWeight: 800, color: pct === 100 ? T.green : T.teal }}>{pct}%</span>
                  </div>
                  <div style={{ height: 8, borderRadius: 99, background: T.bg2, overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${pct}%`, background: pct === 100 ? T.green : T.teal, borderRadius: 99, transition: "width .3s ease" }} />
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <Btn size="sm" onClick={() => abrirWaAvance(selectedProj)} style={{ height: 29, fontSize: 11.5 }}>
                      <Ico k="phone" size={12} /> Enviar avance por WA
                    </Btn>
                    <Btn
                      variant="secundario"
                      size="sm"
                      onClick={() => {
                        const ct = (db.contactos || []).find(c => c.id === selectedProj.contacto_id || (selectedProj.cliente_nombre && c.nombre === selectedProj.cliente_nombre));
                        try {
                          sessionStorage.setItem("crm_prefill_work_order", JSON.stringify({
                            proyecto_id: selectedProj.id,
                            proyecto_titulo: selectedProj.titulo,
                            deal_id: selectedProj.deal_id || "",
                            contacto_id: selectedProj.contacto_id || ct?.id || "",
                            titulo: `Entrega / Instalación: ${selectedProj.titulo}`,
                            cliente_nombre: selectedProj.cliente_nombre || ct?.nombre || "",
                            cliente_cedula: ct?.cedula || ct?.ruc || ct?.custom_fields?.cedula || "",
                            cliente_telefono: selectedProj.cliente_telefono || ct?.telefono || "",
                            cliente_email: selectedProj.cliente_email || ct?.email || "",
                            tecnico_nombre: selectedProj.responsable || db.usuario?.name || ""
                          }));
                        } catch (_) {}
                        if (setModulo) setModulo("ordenes_trabajo");
                      }}
                      style={{ height: 29, fontSize: 11.5 }}
                    >
                      <Ico k="wrench" size={12} /> Orden de Trabajo
                    </Btn>
                    <Btn
                      variant="secundario"
                      size="sm"
                      onClick={async () => {
                        const pt = await asegurarPortal(selectedProj);
                        if (!pt) return;
                        window.open(buildPortalLink(pt.token || pt.id), "_blank");
                      }}
                      style={{ height: 29, fontSize: 11.5 }}
                    >
                      <Ico k="eye" size={12} /> {portal ? "Abrir Portal" : "Crear y Ver Portal"}
                    </Btn>
                    <Btn
                      variant="secundario"
                      size="sm"
                      onClick={async () => {
                        const pt = await asegurarPortal(selectedProj);
                        if (!pt) return;
                        const u = buildPortalLink(pt.token || pt.id);
                        try { await navigator.clipboard.writeText(u); sileo.success("Link del Portal copiado"); } catch (_) { window.prompt("Copia el link:", u); }
                      }}
                      style={{ height: 29, fontSize: 11.5 }}
                    >
                      <Ico k="copy" size={12} /> Copiar Link
                    </Btn>
                    {eliminarDeSupa && (
                      <Btn
                        variant="fantasma"
                        size="sm"
                        onClick={async () => {
                          if (!confirm(`¿Eliminar el proyecto "${selectedProj.titulo}"?`)) return;
                          await eliminarDeSupa("proyectos_entrega", selectedProj.id);
                          setSelectedId(null);
                          sileo.success("Proyecto eliminado");
                        }}
                        style={{ height: 29, color: T.red, marginLeft: "auto" }}
                      >
                        <Ico k="trash" size={12} />
                      </Btn>
                    )}
                  </div>
                </div>

                {/* CHECKLIST DE FASES */}
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em" }}>
                    Checklist de Entregables ({(selectedProj.tareas || []).length})
                  </div>
                  {(selectedProj.tareas || []).map(tk => (
                    <div
                      key={tk.id}
                      style={{
                        display: "flex", alignItems: "center", gap: 10, padding: "9px 11px",
                        borderRadius: 8, background: tk.completada ? T.bg0 : T.bg2,
                        border: `1px solid ${T.border}`
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(tk.completada)}
                        onChange={() => toggleTask(selectedProj, tk.id)}
                        style={{ width: 16, height: 16, cursor: "pointer", accentColor: T.teal, flexShrink: 0 }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: tk.completada ? T.whiteDim : T.white, textDecoration: tk.completada ? "line-through" : "none" }}>
                          {tk.titulo}
                        </div>
                        <div style={{ fontSize: 11, color: T.whiteDim, marginTop: 1 }}>
                          {tk.completada && tk.fecha_completada
                            ? `Completado el ${fdate(tk.fecha_completada)}`
                            : tk.fecha_limite ? `Meta: ${fdate(tk.fecha_limite)}` : "Sin fecha"}
                          {tk.visible_cliente === false ? " · Solo interno" : " · Visible en Portal"}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleTaskVisibility(selectedProj, tk.id)}
                        title={tk.visible_cliente === false ? "Oculto al cliente (clic para mostrar en Portal)" : "Visible para el cliente en su Portal (clic para ocultar)"}
                        style={{ background: "none", border: "none", cursor: "pointer", color: tk.visible_cliente === false ? T.whiteFade : T.teal, padding: 4 }}
                      >
                        <Ico k="eye" size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteTaskFromProject(selectedProj, tk.id)}
                        title="Quitar fase"
                        style={{ background: "none", border: "none", cursor: "pointer", color: T.whiteDim, padding: 4 }}
                      >
                        <Ico k="trash" size={12} />
                      </button>
                    </div>
                  ))}
                </div>

                {/* AGREGAR TAREA INLINE */}
                <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", paddingTop: 6, borderTop: `1px solid ${T.border}` }}>
                  <div style={{ flex: 1, minWidth: 170 }}>
                    <Inp
                      value={newTaskText}
                      onChange={e => setNewTaskText(e.target.value)}
                      onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addTaskToProject(selectedProj); } }}
                      placeholder="Agregar nueva fase o entregable..."
                    />
                  </div>
                  <div style={{ width: 132 }}>
                    <Inp type="date" value={newTaskDate} onChange={e => setNewTaskDate(e.target.value)} />
                  </div>
                  <Btn size="sm" onClick={() => addTaskToProject(selectedProj)} disabled={!newTaskText.trim()}>
                    <Ico k="plus" size={13} /> Agregar
                  </Btn>
                </div>
              </Tarjeta>
              </div>
            );
          })()}
        </div>
      )}

      {/* MODAL NUEVO PROYECTO */}
      <Modal open={showModal} onClose={() => setShowModal(false)} title="Nuevo Proyecto de Entrega" width={580}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Campo label="Vincular desde Negocio / Deal (los Ganados aparecen primero)">
            <Sel value={form.deal_id} onChange={e => onSelectDeal(e.target.value)}>
              <option value="">— Seleccionar negocio (opcional) —</option>
              {dealsOrdenados.map(d => {
                const ct = (db.contactos || []).find(c => c.id === d.contacto_id);
                return <option key={d.id} value={d.id}>{d.titulo}{ct ? ` — ${ct.nombre}` : ""}</option>;
              })}
            </Sel>
          </Campo>

          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Título del Proyecto *">
              <Inp value={form.titulo} onChange={e => setForm(p => ({ ...p, titulo: e.target.value }))} placeholder="Ej. Página Web Corporativa" />
            </Campo>
            <Campo label="Nombre del Cliente *">
              <Inp value={form.cliente_nombre} onChange={e => setForm(p => ({ ...p, cliente_nombre: e.target.value }))} placeholder="Ej. Klever Moreno" />
            </Campo>
          </div>

          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="WhatsApp / Teléfono">
              <Inp value={form.cliente_telefono} onChange={e => setForm(p => ({ ...p, cliente_telefono: e.target.value }))} placeholder="+593 99 123 4567" />
            </Campo>
            <Campo label="Plantilla de Entregables">
              <Sel value={form.plantilla_id} onChange={e => setForm(p => ({ ...p, plantilla_id: e.target.value }))}>
                <option value="">— En blanco (agregar fases manualmente) —</option>
                {templates.map(t => <option key={t.id} value={t.id}>{t.nombre} ({t.tareas?.length || 0} fases)</option>)}
              </Sel>
            </Campo>
          </div>

          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Responsable">
              <Sel value={form.responsable} onChange={e => setForm(p => ({ ...p, responsable: e.target.value }))}>
                {(db.usuariosApp || []).map(u => <option key={u.id} value={u.name}>{u.name}</option>)}
                {!((db.usuariosApp || []).some(u => u.name === form.responsable)) && form.responsable && (
                  <option value={form.responsable}>{form.responsable}</option>
                )}
              </Sel>
            </Campo>
            <Campo label="Fecha estimada de entrega">
              <Inp type="date" value={form.fecha_entrega} onChange={e => setForm(p => ({ ...p, fecha_entrega: e.target.value }))} />
            </Campo>
          </div>

          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: T.whiteOff, cursor: "pointer", padding: "8px 10px", background: T.bg0, borderRadius: 7, border: `1px solid ${T.border}` }}>
            <input type="checkbox" checked={form.crear_portal} onChange={e => setForm(p => ({ ...p, crear_portal: e.target.checked }))} />
            <span>Crear y conectar automáticamente un <strong>Portal del Cliente</strong> para que vea el avance en vivo</span>
          </label>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" size="sm" onClick={() => setShowModal(false)} disabled={creating}>Cancelar</Btn>
            <Btn size="sm" onClick={crearProyecto} disabled={creating}>{creating ? "Creando..." : "Crear Proyecto"}</Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL PLANTILLAS DE ENTREGA */}
      <Modal open={showTemplatesModal} onClose={() => setShowTemplatesModal(false)} title="Plantillas de Entrega Reutilizables" width={640}>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {templates.map(tpl => (
              <div key={tpl.id} style={{ padding: "10px 12px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white }}>{tpl.nombre}</div>
                  <div style={{ fontSize: 11.5, color: T.whiteDim }}>{(tpl.tareas || []).length} fases: {(tpl.tareas || []).map(x => x.titulo).slice(0, 2).join(" · ")}{(tpl.tareas || []).length > 2 ? "..." : ""}</div>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <Btn
                    variant="secundario"
                    size="sm"
                    onClick={() => setTplForm({
                      id: tpl.id,
                      nombre: tpl.nombre,
                      descripcion: tpl.descripcion || "",
                      tareasText: (tpl.tareas || []).map(x => x.titulo).join("\n")
                    })}
                  >
                    Editar
                  </Btn>
                  {templates.length > 1 && (
                    <Btn variant="fantasma" size="sm" onClick={() => eliminarPlantilla(tpl.id)} style={{ color: T.red }}>
                      <Ico k="trash" size={12} />
                    </Btn>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div style={{ padding: 14, borderRadius: 10, background: T.bg2, border: `1px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: T.white }}>
              {tplForm.id ? "Editar Plantilla" : "Nueva Plantilla de Entrega"}
            </div>
            <Campo label="Nombre de la plantilla *">
              <Inp value={tplForm.nombre} onChange={e => setTplForm(p => ({ ...p, nombre: e.target.value }))} placeholder="Ej. Diseño de Identidad / Branding" />
            </Campo>
            <Campo label="Fases / Entregables (escribe una por línea) *">
              <textarea
                value={tplForm.tareasText}
                onChange={e => setTplForm(p => ({ ...p, tareasText: e.target.value }))}
                rows={4}
                placeholder={"Brief creativo con el cliente\nPropuestas iniciales de logotipo\nAjustes y paleta corporativa\nEntrega de archivos editables"}
                style={{ width: "100%", padding: "9px 11px", borderRadius: 7, border: `1px solid ${T.border}`, background: T.bg1, color: T.white, fontSize: 12.5, fontFamily: "inherit", resize: "vertical" }}
              />
            </Campo>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              {tplForm.id && <Btn variant="secundario" size="sm" onClick={() => setTplForm({ id: "", nombre: "", descripcion: "", tareasText: "" })}>Cancelar edición</Btn>}
              <Btn size="sm" onClick={guardarPlantilla}>Guardar Plantilla</Btn>
            </div>
          </div>
        </div>
      </Modal>

      {/* MODAL CONFIRMACIÓN WHATSAPP */}
      <Modal open={!!waModal} onClose={() => setWaModal(null)} title={waModal?.title || "Confirmar envío por WhatsApp"} width={520}>
        {waModal && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontSize: 12.5, color: T.whiteDim }}>Revisa el número y mensaje antes de enviarlo al cliente.</div>
            <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <Campo label="WhatsApp del cliente">
                <Inp value={waModal.phone} onChange={e => setWaModal(p => ({ ...p, phone: e.target.value }))} placeholder="+593 99 123 4567" />
              </Campo>
              {waAccs.length > 0 && (
                <Campo label="Canal de WhatsApp">
                  <Sel value={waModal.accountId} onChange={e => setWaModal(p => ({ ...p, accountId: e.target.value }))}>
                    {waAccs.map(a => <option key={a.id} value={a.id}>{a.nombre || a.id}</option>)}
                  </Sel>
                </Campo>
              )}
            </div>
            <Campo label="Mensaje">
              <textarea
                value={waModal.texto}
                onChange={e => setWaModal(p => ({ ...p, texto: e.target.value }))}
                rows={5}
                style={{ width: "100%", padding: "9px 11px", borderRadius: 7, border: `1px solid ${T.border}`, background: T.bg0, color: T.white, fontSize: 12.5, fontFamily: "inherit", resize: "vertical" }}
              />
            </Campo>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
              <Btn variant="secundario" size="sm" onClick={() => setWaModal(null)}>Cancelar</Btn>
              <Btn size="sm" onClick={confirmarWa} disabled={sendingWa}>
                <Ico k="phone" size={13} /> {sendingWa ? "Enviando..." : "Confirmar y Enviar"}
              </Btn>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

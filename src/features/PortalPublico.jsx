import { useState, useEffect, useRef } from "react";
import { money, fdate } from "../utils";
import { Ico } from "../components/ui";
import { sb } from "../hooks/useSupaState";
import { downloadProposalPdf } from "../utils/proposalPdf";
import { downloadPaymentReceiptPdf } from "../utils/paymentReceiptPdf";
import { downloadAccountStatementPdf } from "../utils/accountStatementPdf";
import { DEFAULT_BANK_DETAILS } from "./CobroPublico";
import { Toaster } from "sileo";
import { sileo } from "../utils/sileo";

const compressImg = (file) => new Promise((resolve, reject) => {
  if (!file.type.startsWith("image/")) return reject(new Error("Adjunta una imagen JPG o PNG."));
  const reader = new FileReader();
  reader.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      const MAX = 950;
      let w = img.width, h = img.height;
      if (w > MAX || h > MAX) {
        if (w > h) { h = Math.round((h * MAX) / w); w = MAX; }
        else { w = Math.round((w * MAX) / h); h = MAX; }
      }
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(c.toDataURL("image/jpeg", 0.76));
    };
    img.onerror = () => resolve(ev.target.result);
    img.src = ev.target.result;
  };
  reader.onerror = () => reject(new Error("No se pudo leer la imagen."));
  reader.readAsDataURL(file);
});

/**
 * Vista Pública Formal del Portal del Cliente (#/portal/{token})
 * Integra en vivo: avance de proyecto, entregables, plan de pagos/cuotas, contratos,
 * mesa de tickets de soporte, propuestas PDF y facturas.
 */
export function PortalPublico({ token }) {
  const [portal, setPortal] = useState(null);
  const [deal, setDeal] = useState(null);
  const [pipeline, setPipeline] = useState(null);
  const [quotes, setQuotes] = useState([]);
  const [facturas, setFacturas] = useState([]);
  const [cobros, setCobros] = useState([]);
  const [proyectos, setProyectos] = useState([]);
  const [paymentLinks, setPaymentLinks] = useState([]);
  const [planesPago, setPlanesPago] = useState([]);
  const [contratos, setContratos] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);

  // Nuevo ticket desde el Portal
  const [showTkForm, setShowTkForm] = useState(false);
  const [tkAsunto, setTkAsunto] = useState("");
  const [tkCat, setTkCat] = useState("Soporte Técnico");
  const [tkPrio, setTkPrio] = useState("media");
  const [tkDesc, setTkDesc] = useState("");
  const [tkImg, setTkImg] = useState(null);
  const [tkSaving, setTkSaving] = useState(false);
  const [tkReplySaving, setTkReplySaving] = useState(false);
  const tkSavingRef = useRef(false);
  const tkReplySavingRef = useRef(false);
  const [openTkId, setOpenTkId] = useState(null);
  const [tkReply, setTkReply] = useState("");
  const tkFileRef = useRef(null);

  useEffect(() => {
    const cargar = async () => {
      if (!token) { setLoading(false); return; }
      setLoading(true);
      try {
        const cleanTok = decodeURIComponent(token).split("?")[0];
        const { data } = await sb
          .from("landing_pages")
          .select("*")
          .eq("slug", `portal-${cleanTok}`)
          .limit(1);

        const row = data?.[0];
        if (!row) { setLoading(false); return; }
        const cfg = { ...(row.config || {}), id: row.id, org_id: row.org_id || row.config?.org_id || row.config?.__org_id };
        setPortal(cfg);

        const orgId = cfg.org_id;
        const jobs = [];

        if (cfg.deal_id) {
          jobs.push(
            sb.from("deals").select("*").eq("id", cfg.deal_id).limit(1).then(async ({ data: dlData }) => {
              const dl = dlData?.[0] || null;
              setDeal(dl);
              if (dl?.pipeline_id) {
                const { data: plData } = await sb.from("pipelines").select("*").eq("id", dl.pipeline_id).limit(1);
                if (plData?.[0]) setPipeline(plData[0]);
              }
            }).catch(() => {})
          );
        }

        if (orgId) {
          jobs.push(
            sb.from("landing_pages").select("*").eq("org_id", orgId).limit(400).then(({ data: lpRows }) => {
              const all = Array.isArray(lpRows) ? lpRows : [];
              const clientLower = String(cfg.cliente_nombre || "").trim().toLowerCase();
              const matchClient = (obj) =>
                (cfg.deal_id && obj.deal_id === cfg.deal_id) ||
                (cfg.contacto_id && obj.contacto_id === cfg.contacto_id) ||
                (clientLower && String(obj.cliente_nombre || "").trim().toLowerCase() === clientLower);

              setQuotes(
                all.filter(r => r.config?.__type === "quote")
                  .map(r => ({ ...r.config, id: r.id }))
                  .filter(matchClient)
                  .sort((a, b) => new Date(b.creado || b.fecha || 0) - new Date(a.creado || a.fecha || 0))
              );

              setCobros(
                all.filter(r => r.config?.__type === "recurring_billing" && r.config?.estado === "activo")
                  .map(r => ({ ...r.config, id: r.id }))
                  .filter(matchClient)
              );

              setProyectos(
                all.filter(r => r.config?.__type === "delivery_project" && r.config?.estado !== "cancelado")
                  .map(r => ({ ...r.config, id: r.id, tareas: Array.isArray(r.config?.tareas) ? r.config.tareas : [] }))
                  .filter(matchClient)
              );

              setPaymentLinks(
                all.filter(r => r.config?.__type === "payment_link" && r.config?.estado !== "cancelado")
                  .map(r => ({ ...r.config, id: r.id }))
                  .filter(matchClient)
                  .sort((a, b) => new Date(b.creado || 0) - new Date(a.creado || 0))
              );

              setPlanesPago(
                all.filter(r => r.config?.__type === "payment_plan")
                  .map(r => ({ ...r.config, id: r.id, cuotas: Array.isArray(r.config?.cuotas) ? r.config.cuotas : [] }))
                  .filter(matchClient)
              );

              setContratos(
                all.filter(r => r.config?.__type === "legal_contract")
                  .map(r => ({ ...r.config, id: r.id }))
                  .filter(matchClient)
                  .sort((a, b) => new Date(b.creado || 0) - new Date(a.creado || 0))
              );

              setTickets(
                all.filter(r => r.config?.__type === "support_ticket")
                  .map(r => ({ ...r.config, id: r.id, mensajes: Array.isArray(r.config?.mensajes) ? r.config.mensajes : [] }))
                  .filter(tk => (cfg.id && tk.portal_id === cfg.id) || matchClient(tk))
                  .sort((a, b) => new Date(b.actualizado || b.creado || 0) - new Date(a.actualizado || a.creado || 0))
              );
            }).catch(() => {})
          );

          jobs.push(
            sb.from("facturas").select("*").eq("org_id", orgId).limit(200).then(({ data: facRows }) => {
              const all = Array.isArray(facRows) ? facRows : [];
              const clientLower = String(cfg.cliente_nombre || "").trim().toLowerCase();
              const emailLower = String(cfg.cliente_email || "").trim().toLowerCase();
              const matched = all.filter(f =>
                (emailLower && String(f.cliente_email || "").trim().toLowerCase() === emailLower) ||
                (clientLower && String(f.cliente_nombre || "").trim().toLowerCase() === clientLower)
              ).sort((a, b) => new Date(b.fecha_emision || b.creado || 0) - new Date(a.fecha_emision || a.creado || 0));
              setFacturas(matched);
            }).catch(() => {})
          );
        }

        await Promise.allSettled(jobs);
      } catch (e) {
        console.error("Error cargando portal:", e);
      } finally {
        setLoading(false);
      }
    };
    cargar();
  }, [token]);

  const crearTicketPortal = async (e) => {
    e.preventDefault();
    if (tkSavingRef.current) return;
    if (!tkAsunto.trim() || !tkDesc.trim() || !portal) {
      return sileo.error("Indica el asunto y una descripción de tu solicitud.");
    }
    tkSavingRef.current = true;
    setTkSaving(true);
    try {
      const id = "tkt" + Math.random().toString(36).slice(2, 11);
      const numero = `TK-${String(Math.floor(1000 + Math.random() * 8999))}`;
      const nowIso = new Date().toISOString();
      const slaMap = { urgente: 4, alta: 12, media: 24, baja: 48 };
      const tkObj = {
        id,
        org_id: portal.org_id,
        numero,
        portal_id: portal.id,
        deal_id: portal.deal_id || null,
        contacto_id: portal.contacto_id || null,
        cliente_nombre: portal.cliente_nombre,
        cliente_email: portal.cliente_email || "",
        cliente_telefono: portal.cliente_telefono || "",
        asunto: tkAsunto.trim(),
        categoria: tkCat,
        prioridad: tkPrio,
        sla_horas: slaMap[tkPrio] || 24,
        estado: "abierto",
        responsable: portal.asesor_nombre || "",
        descripcion: tkDesc.trim(),
        mensajes: [{
          id: "m" + Math.random().toString(36).slice(2, 10),
          autor: portal.cliente_nombre,
          es_cliente: true,
          interno: false,
          texto: tkDesc.trim(),
          adjunto_data: tkImg || null,
          fecha: nowIso
        }],
        creado: nowIso,
        actualizado: nowIso
      };

      const { error } = await sb.from("landing_pages").insert({
        id,
        org_id: portal.org_id,
        slug: `tkt-${id}`,
        nombre: tkObj.asunto,
        activa: true,
        contenido: { estado: "abierto", prioridad: tkPrio },
        config: { __type: "support_ticket", __org_id: portal.org_id, ...tkObj }
      });
      if (error) throw error;

      if (portal.org_id) {
        try {
          await sb.from("notificaciones").insert({
            id: "not_" + Math.random().toString(36).slice(2, 11),
            org_id: portal.org_id,
            titulo: `Nuevo Ticket ${numero}: ${portal.cliente_nombre}`,
            mensaje: `${tkObj.asunto} (${tkCat} · Prioridad ${tkPrio})`,
            tipo: tkPrio === "urgente" ? "warning" : "info",
            url: "tickets",
            leida: false,
            creado: nowIso
          });
        } catch (_) {}
      }

      setTickets(prev => [tkObj, ...prev]);
      setTkAsunto("");
      setTkDesc("");
      setTkImg(null);
      setShowTkForm(false);
      setOpenTkId(tkObj.id);
      sileo.success(`Ticket ${numero} creado correctamente`);
    } catch (err) {
      sileo.error("No se pudo enviar el ticket. Intenta nuevamente.");
    } finally {
      tkSavingRef.current = false;
      setTkSaving(false);
    }
  };

  const responderTicketCliente = async (tk) => {
    if (tkReplySavingRef.current || !tkReply.trim() || !portal) return;
    tkReplySavingRef.current = true;
    setTkReplySaving(true);
    try {
      const nowIso = new Date().toISOString();
      const newMsg = {
        id: "m" + Math.random().toString(36).slice(2, 10),
        autor: portal.cliente_nombre,
        es_cliente: true,
        interno: false,
        texto: tkReply.trim(),
        fecha: nowIso
      };
      const updated = {
        ...tk,
        estado: tk.estado === "esperando_cliente" ? "abierto" : tk.estado,
        mensajes: [...(tk.mensajes || []), newMsg],
        actualizado: nowIso
      };
      const { error } = await sb.from("landing_pages").update({
        contenido: { estado: updated.estado, prioridad: updated.prioridad || "media" },
        config: { __type: "support_ticket", __org_id: portal.org_id, ...updated }
      }).eq("id", tk.id);
      if (error) throw error;

      if (portal.org_id) {
        try {
          await sb.from("notificaciones").insert({
            id: "not_" + Math.random().toString(36).slice(2, 11),
            org_id: portal.org_id,
            titulo: `Respuesta en Ticket ${tk.numero}`,
            mensaje: `${portal.cliente_nombre}: "${tkReply.trim().slice(0, 100)}"`,
            tipo: "info",
            url: "tickets",
            leida: false,
            creado: nowIso
          });
        } catch (_) {}
      }

      setTickets(prev => prev.map(x => x.id === tk.id ? updated : x));
      setTkReply("");
      sileo.success("Mensaje enviado al equipo de soporte");
    } catch (_) {
      sileo.error("No se pudo enviar la respuesta.");
    } finally {
      tkReplySavingRef.current = false;
      setTkReplySaving(false);
    }
  };

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#F1F5F9", color: "#475569", fontFamily: "Inter, system-ui, sans-serif" }}>
        Cargando portal corporativo...
      </div>
    );
  }

  if (!portal || portal.activo === false) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "#F1F5F9", color: "#0F172A", padding: 24, textAlign: "center", fontFamily: "Inter, system-ui, sans-serif" }}>
        <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 6 }}>Portal no disponible</div>
        <div style={{ fontSize: 13.5, color: "#64748B" }}>Solicita a tu asesor un enlace actualizado para consultar el estado de tu proyecto.</div>
      </div>
    );
  }

  const rawStages = Array.isArray(pipeline?.etapas) ? pipeline.etapas : [];
  const visibleStages = rawStages.filter(st => !st.es_perdido || st.id === deal?.etapa_id);
  const currentStageIdx = visibleStages.findIndex(st => st.id === deal?.etapa_id);
  const progressPct = visibleStages.length > 1 && currentStageIdx >= 0
    ? Math.round((currentStageIdx / (visibleStages.length - 1)) * 100)
    : (currentStageIdx >= 0 ? 100 : 0);

  const waSupportUrl = portal.asesor_telefono
    ? `https://wa.me/${String(portal.asesor_telefono).replace(/\D/g, "")}?text=${encodeURIComponent(`Hola ${portal.asesor_nombre || ""}, te escribo desde mi Portal de Cliente (${portal.proyecto_titulo}).`)}`
    : null;

  const emisor = portal.empresa_emisora || "Ensing";
  const cardBox = { background: "#FFFFFF", borderRadius: 8, border: "1px solid #CBD5E1", padding: "20px 22px", display: "flex", flexDirection: "column", gap: 14 };

  return (
    <div style={{ height: "100dvh", overflowY: "auto", WebkitOverflowScrolling: "touch", background: "#F1F5F9", padding: "24px 14px 56px", fontFamily: "Inter, system-ui, -apple-system, sans-serif", color: "#0F172A" }}>
      <Toaster position="top-center" theme="dark" />
      <div style={{ maxWidth: 860, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 }}>

        {/* MEMBRETE CORPORATIVO DEL PORTAL */}
        <div style={{ background: "#FFFFFF", borderRadius: 8, border: "1px solid #CBD5E1", borderTop: "4px solid #0F172A", padding: "22px 24px", boxShadow: "0 6px 24px rgba(15,23,42,0.05)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16 }}>
          <div>
            <img
              src="/brand/logo-dark.png"
              alt={emisor}
              onError={e => { e.currentTarget.style.display = "none"; }}
              style={{ height: 30, width: "auto", objectFit: "contain", display: "block", marginBottom: 8 }}
            />
            <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "#64748B" }}>
              {emisor} · Portal del Cliente
            </div>
            <div style={{ fontSize: 21, fontWeight: 800, letterSpacing: "-0.02em", marginTop: 2, color: "#0F172A" }}>
              {portal.cliente_nombre}
            </div>
            <div style={{ fontSize: 13.5, color: "#475569", marginTop: 2 }}>{portal.proyecto_titulo}</div>
          </div>

          {waSupportUrl && (
            <a
              href={waSupportUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                padding: "9px 16px", borderRadius: 6, background: "#0F172A", color: "#FFFFFF",
                fontWeight: 600, fontSize: 12.5, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 8
              }}
            >
              <Ico k="phone" size={14} /> Contactar a {portal.asesor_nombre?.split(" ")[0] || "mi asesor"}
            </a>
          )}
        </div>

        {portal.mensaje_bienvenida && (
          <div style={{ background: "#FFFFFF", borderRadius: 6, border: "1px solid #E2E8F0", borderLeft: "3px solid #0F172A", padding: "12px 16px", fontSize: 13, color: "#334155", lineHeight: 1.55 }}>
            {portal.mensaje_bienvenida}
          </div>
        )}

        {/* BARRA DE PROGRESO DEL PIPELINE */}
        {portal.mostrar_etapas !== false && visibleStages.length > 0 && (
          <div style={cardBox}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <div>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: "#64748B", textTransform: "uppercase", letterSpacing: ".06em" }}>Estado del Proyecto</div>
                <div style={{ fontSize: 16, fontWeight: 800, marginTop: 2 }}>{visibleStages[currentStageIdx]?.nombre || "En proceso"}</div>
              </div>
              <span style={{ padding: "4px 10px", borderRadius: 4, background: "#0F172A", color: "#FFFFFF", fontSize: 11.5, fontWeight: 700 }}>
                {progressPct}% completado
              </span>
            </div>
            <div style={{ height: 6, borderRadius: 3, background: "#E2E8F0", overflow: "hidden" }}>
              <div style={{ height: "100%", width: `${Math.max(6, progressPct)}%`, background: "#0F172A", transition: "width .4s ease" }} />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 8 }}>
              {visibleStages.map((st, idx) => {
                const done = currentStageIdx > idx || (currentStageIdx === idx && st.es_ganado);
                const current = currentStageIdx === idx && !st.es_ganado;
                return (
                  <div key={st.id} style={{ padding: "9px 10px", borderRadius: 5, background: done ? "#ECFDF5" : current ? "#0F172A" : "#F8FAFC", border: `1px solid ${done ? "#A7F3D0" : current ? "#0F172A" : "#E2E8F0"}`, color: done ? "#065F46" : current ? "#FFFFFF" : "#64748B" }}>
                    <div style={{ fontSize: 9.5, fontWeight: 700, opacity: 0.8 }}>{done ? "COMPLETADO" : current ? "EN CURSO" : `FASE ${idx + 1}`}</div>
                    <div style={{ fontSize: 12, fontWeight: 700, marginTop: 2 }}>{st.nombre}</div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ENTREGABLES DEL PROYECTO */}
        {proyectos.length > 0 && proyectos.map(pr => {
          const visTasks = (pr.tareas || []).filter(t => t.visible_cliente !== false);
          const doneCnt = visTasks.filter(t => t.completada).length;
          const pct = visTasks.length > 0 ? Math.round((doneCnt / visTasks.length) * 100) : (pr.estado === "entregado" ? 100 : 0);
          return (
            <div key={pr.id} style={cardBox}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <div>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: "#64748B", textTransform: "uppercase", letterSpacing: ".06em" }}>Avance de Entregables</div>
                  <div style={{ fontSize: 16, fontWeight: 800, marginTop: 2 }}>{pr.titulo}</div>
                </div>
                <span style={{ padding: "4px 10px", borderRadius: 4, background: pct === 100 ? "#065F46" : "#0F172A", color: "#FFFFFF", fontSize: 11.5, fontWeight: 700 }}>
                  {pct}% ({doneCnt}/{visTasks.length})
                </span>
              </div>
              <div style={{ height: 6, borderRadius: 3, background: "#E2E8F0", overflow: "hidden" }}>
                <div style={{ height: "100%", width: `${Math.max(4, pct)}%`, background: pct === 100 ? "#065F46" : "#0F172A", transition: "width .4s ease" }} />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                {visTasks.map(tk => (
                  <div key={tk.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", borderRadius: 5, background: tk.completada ? "#ECFDF5" : "#F8FAFC", border: `1px solid ${tk.completada ? "#A7F3D0" : "#E2E8F0"}` }}>
                    <span style={{ width: 18, height: 18, borderRadius: 4, background: tk.completada ? "#065F46" : "#E2E8F0", color: tk.completada ? "#FFFFFF" : "#64748B", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 10.5, fontWeight: 800, flexShrink: 0 }}>
                      {tk.completada ? "✓" : "•"}
                    </span>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 600, color: tk.completada ? "#065F46" : "#0F172A" }}>{tk.titulo}</div>
                      {tk.fecha_limite && !tk.completada && <div style={{ fontSize: 11, color: "#64748B" }}>Meta estimada: {fdate(tk.fecha_limite)}</div>}
                    </div>
                    <span style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", color: tk.completada ? "#065F46" : "#64748B" }}>
                      {tk.completada ? "Completado" : "En proceso"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}

        {/* PLANES DE PAGO Y ESTADO DE CUENTA */}
        {planesPago.length > 0 && planesPago.map(plan => {
          const cuotas = plan.cuotas || [];
          const total = Number(plan.monto_total) || cuotas.reduce((s, c) => s + (Number(c.monto) || 0), 0);
          const pagado = cuotas.filter(c => c.estado === "pagada").reduce((s, c) => s + (Number(c.monto) || 0), 0);
          const saldo = Math.max(0, total - pagado);
          return (
            <div key={plan.id} style={cardBox}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                <div>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: "#64748B", textTransform: "uppercase", letterSpacing: ".06em" }}>Plan de Pagos y Saldo</div>
                  <div style={{ fontSize: 15.5, fontWeight: 800, marginTop: 2 }}>{plan.concepto}</div>
                  <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>
                    Total: <strong>{money(total)}</strong> · Abonado: <strong style={{ color: "#065F46" }}>{money(pagado)}</strong> · Saldo pendiente: <strong>{money(saldo)}</strong>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => downloadAccountStatementPdf({
                    plan,
                    empresa: emisor,
                    bank: paymentLinks.find(l => l.plan_pago_id === plan.id && l.datos_bancarios)?.datos_bancarios || DEFAULT_BANK_DETAILS
                  })}
                  style={{ padding: "7px 13px", borderRadius: 5, border: "1px solid #CBD5E1", background: "#F8FAFC", color: "#0F172A", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  <Ico k="download" size={12} /> Estado de Cuenta PDF
                </button>
              </div>

              <div style={{ border: "1px solid #E2E8F0", overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                  <thead>
                    <tr style={{ background: "#0F172A", color: "#FFFFFF", fontSize: 10.5, textTransform: "uppercase" }}>
                      <th style={{ padding: "8px 10px", textAlign: "left" }}>Cuota / Hito</th>
                      <th style={{ padding: "8px 10px", textAlign: "center" }}>Vencimiento</th>
                      <th style={{ padding: "8px 10px", textAlign: "right" }}>Importe</th>
                      <th style={{ padding: "8px 10px", textAlign: "right" }}>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cuotas.map((c, idx) => {
                      const paid = c.estado === "pagada";
                      return (
                        <tr key={c.id || idx} style={{ borderBottom: idx < cuotas.length - 1 ? "1px solid #E2E8F0" : "none" }}>
                          <td style={{ padding: "9px 10px", fontWeight: 600 }}>{c.descripcion}</td>
                          <td style={{ padding: "9px 10px", textAlign: "center", color: "#475569" }}>{c.fecha_vencimiento ? fdate(c.fecha_vencimiento) : "—"}</td>
                          <td style={{ padding: "9px 10px", textAlign: "right", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{money(c.monto)}</td>
                          <td style={{ padding: "9px 10px", textAlign: "right" }}>
                            {paid ? (
                              <span style={{ fontSize: 10.5, fontWeight: 700, color: "#065F46" }}>PAGADA</span>
                            ) : c.enlace_cobro_token ? (
                              <a
                                href={`${window.location.origin}${window.location.pathname}#/cobro/${c.enlace_cobro_token}`}
                                style={{ padding: "4px 10px", borderRadius: 4, background: "#0F172A", color: "#FFFFFF", fontSize: 11, fontWeight: 600, textDecoration: "none" }}
                              >
                                Pagar cuota
                              </a>
                            ) : (
                              <span style={{ fontSize: 10.5, fontWeight: 600, color: "#64748B" }}>PENDIENTE</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}

        {/* CONTRATOS CORPORATIVOS */}
        {contratos.length > 0 && (
          <div style={cardBox}>
            <div style={{ fontSize: 14, fontWeight: 800 }}>Contratos y Acuerdos ({contratos.length})</div>
            {contratos.map(ct => {
              const firmado = ct.estado === "firmado";
              return (
                <div key={ct.id} style={{ padding: "12px 14px", borderRadius: 6, background: "#F8FAFC", border: "1px solid #E2E8F0", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ fontSize: 13.5, fontWeight: 700 }}>{ct.titulo}</span>
                      <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 4, background: firmado ? "#ECFDF5" : "#F1F5F9", color: firmado ? "#065F46" : "#475569", border: `1px solid ${firmado ? "#A7F3D0" : "#CBD5E1"}` }}>
                        {firmado ? "FIRMADO" : "PENDIENTE DE FIRMA"}
                      </span>
                    </div>
                    <div style={{ fontSize: 11.5, color: "#64748B", marginTop: 2 }}>N.º {ct.numero} · Fecha: {fdate(ct.fecha_emision || ct.creado)}</div>
                  </div>
                  <a
                    href={`${window.location.origin}${window.location.pathname}#/contrato/${ct.token || ct.id}`}
                    style={{ padding: "7px 14px", borderRadius: 5, background: firmado ? "#FFFFFF" : "#0F172A", color: firmado ? "#0F172A" : "#FFFFFF", border: "1px solid #0F172A", fontSize: 12, fontWeight: 600, textDecoration: "none" }}
                  >
                    {firmado ? "Ver / Descargar PDF" : "Revisar y Firmar"}
                  </a>
                </div>
              );
            })}
          </div>
        )}

        {/* MESA DE SOPORTE / TICKETS */}
        <div style={cardBox}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
            <div>
              <div style={{ fontSize: 14, fontWeight: 800 }}>Mesa de Soporte Técnico ({tickets.length})</div>
              <div style={{ fontSize: 12, color: "#64748B" }}>Reporta incidencias o solicita cambios con seguimiento formal.</div>
            </div>
            <button
              type="button"
              onClick={() => setShowTkForm(v => !v)}
              style={{ padding: "7px 14px", borderRadius: 5, border: "none", background: "#0F172A", color: "#FFFFFF", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}
            >
              {showTkForm ? "Cancelar" : "+ Abrir Ticket de Soporte"}
            </button>
          </div>

          {showTkForm && (
            <form onSubmit={crearTicketPortal} style={{ padding: 14, borderRadius: 6, background: "#F8FAFC", border: "1px solid #CBD5E1", display: "flex", flexDirection: "column", gap: 10 }}>
              <input
                value={tkAsunto}
                onChange={e => setTkAsunto(e.target.value)}
                required
                placeholder="Asunto del requerimiento *"
                style={{ width: "100%", height: 36, padding: "0 11px", borderRadius: 5, border: "1px solid #CBD5E1", fontSize: 13, boxSizing: "border-box" }}
              />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <select value={tkCat} onChange={e => setTkCat(e.target.value)} style={{ height: 36, padding: "0 10px", borderRadius: 5, border: "1px solid #CBD5E1", fontSize: 12.5, background: "#FFFFFF" }}>
                  {["Soporte Técnico", "Cambio / Mejora", "Incidencia Crítica", "Accesos / Correo", "Facturación / Cobros"].map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <select value={tkPrio} onChange={e => setTkPrio(e.target.value)} style={{ height: 36, padding: "0 10px", borderRadius: 5, border: "1px solid #CBD5E1", fontSize: 12.5, background: "#FFFFFF" }}>
                  <option value="baja">Prioridad Baja</option>
                  <option value="media">Prioridad Media</option>
                  <option value="alta">Prioridad Alta</option>
                  <option value="urgente">Prioridad Urgente</option>
                </select>
              </div>
              <textarea
                value={tkDesc}
                onChange={e => setTkDesc(e.target.value)}
                required
                rows={3}
                placeholder="Describe detalladamente tu solicitud o incidencia..."
                style={{ width: "100%", padding: "9px 11px", borderRadius: 5, border: "1px solid #CBD5E1", fontSize: 13, fontFamily: "inherit", boxSizing: "border-box" }}
              />
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <div>
                  <input
                    ref={tkFileRef}
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      try { setTkImg(await compressImg(f)); } catch (err) { sileo.error(err.message); }
                      e.target.value = "";
                    }}
                  />
                  <button type="button" onClick={() => tkFileRef.current?.click()} style={{ padding: "6px 11px", borderRadius: 5, border: "1px solid #CBD5E1", background: "#FFFFFF", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
                    {tkImg ? "✓ Captura adjunta (cambiar)" : "Adjuntar captura (opcional)"}
                  </button>
                </div>
                <button type="submit" disabled={tkSaving} style={{ padding: "8px 16px", borderRadius: 5, border: "none", background: "#0F172A", color: "#FFFFFF", fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
                  {tkSaving ? "Enviando..." : "Enviar Ticket"}
                </button>
              </div>
            </form>
          )}

          {tickets.length === 0 ? (
            <div style={{ fontSize: 12.5, color: "#64748B" }}>No tienes tickets de soporte abiertos.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {tickets.map(tk => {
                const isOpen = openTkId === tk.id;
                const visMsgs = (tk.mensajes || []).filter(m => !m.interno);
                const resolved = tk.estado === "resuelto" || tk.estado === "cerrado";
                return (
                  <div key={tk.id} style={{ border: "1px solid #E2E8F0", borderRadius: 6, overflow: "hidden" }}>
                    <div
                      onClick={() => setOpenTkId(isOpen ? null : tk.id)}
                      style={{ padding: "11px 14px", background: "#F8FAFC", cursor: "pointer", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}
                    >
                      <div>
                        <span style={{ fontSize: 11, fontWeight: 800, color: "#64748B", fontFamily: "monospace", marginRight: 8 }}>{tk.numero}</span>
                        <span style={{ fontSize: 13, fontWeight: 700, color: "#0F172A" }}>{tk.asunto}</span>
                        <div style={{ fontSize: 11.5, color: "#64748B", marginTop: 2 }}>{tk.categoria} · Actualizado: {fdate(tk.actualizado || tk.creado)}</div>
                      </div>
                      <span style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", padding: "3px 8px", borderRadius: 4, background: resolved ? "#ECFDF5" : "#FFFFFF", color: resolved ? "#065F46" : "#0F172A", border: `1px solid ${resolved ? "#A7F3D0" : "#CBD5E1"}` }}>
                        {(tk.estado || "abierto").replace("_", " ")}
                      </span>
                    </div>

                    {isOpen && (
                      <div style={{ padding: "12px 14px", background: "#FFFFFF", borderTop: "1px solid #E2E8F0", display: "flex", flexDirection: "column", gap: 8 }}>
                        {visMsgs.map(m => (
                          <div key={m.id} style={{ padding: "8px 10px", borderRadius: 5, background: m.es_cliente ? "#F8FAFC" : "#FFFFFF", border: "1px solid #E2E8F0", borderLeft: `3px solid ${m.es_cliente ? "#94A3B8" : "#0F172A"}` }}>
                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, marginBottom: 3 }}>
                              <strong>{m.es_cliente ? "Tú" : `${m.autor} (${emisor})`}</strong>
                              <span style={{ color: "#64748B" }}>{fdate(m.fecha)}</span>
                            </div>
                            <div style={{ fontSize: 12.5, color: "#334155", whiteSpace: "pre-wrap" }}>{m.texto}</div>
                            {m.adjunto_data && <img src={m.adjunto_data} alt="Adjunto" style={{ marginTop: 6, maxHeight: 130, borderRadius: 4, border: "1px solid #E2E8F0" }} />}
                          </div>
                        ))}
                        {!resolved && (
                          <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                            <input
                              value={tkReply}
                              onChange={e => setTkReply(e.target.value)}
                              placeholder="Añadir comentario al ticket..."
                              style={{ flex: 1, height: 34, padding: "0 10px", borderRadius: 5, border: "1px solid #CBD5E1", fontSize: 12.5 }}
                            />
                            <button type="button" disabled={tkReplySaving || !tkReply.trim()} onClick={() => responderTicketCliente(tk)} style={{ padding: "0 14px", height: 34, borderRadius: 5, border: "none", background: tkReplySaving ? "#94A3B8" : "#0F172A", color: "#FFFFFF", fontSize: 12, fontWeight: 600, cursor: tkReplySaving ? "not-allowed" : "pointer" }}>
                              {tkReplySaving ? "Enviando..." : "Enviar"}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* ENLACES DE COBRO */}
        {paymentLinks.length > 0 && (
          <div style={cardBox}>
            <div style={{ fontSize: 14, fontWeight: 800 }}>Órdenes de Pago y Comprobantes ({paymentLinks.length})</div>
            {paymentLinks.map(pl => {
              const ok = pl.estado === "aprobado";
              const rev = pl.estado === "comprobante_subido";
              return (
                <div key={pl.id} style={{ padding: "12px 14px", borderRadius: 6, background: "#F8FAFC", border: "1px solid #E2E8F0", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ fontSize: 13.5, fontWeight: 700 }}>{pl.concepto}</span>
                      <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 4, background: ok ? "#ECFDF5" : rev ? "#FFFBEB" : "#F1F5F9", color: ok ? "#065F46" : rev ? "#92400E" : "#475569", border: `1px solid ${ok ? "#A7F3D0" : rev ? "#FDE68A" : "#CBD5E1"}` }}>
                        {ok ? "PAGADO" : rev ? "EN VERIFICACIÓN" : "PENDIENTE"}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: "#64748B", marginTop: 2 }}>
                      Importe: <strong>{money(pl.monto)}</strong>{pl.fecha_vencimiento ? ` · Vence: ${fdate(pl.fecha_vencimiento)}` : ""}
                    </div>
                  </div>
                  {ok ? (
                    <button
                      type="button"
                      onClick={() => downloadPaymentReceiptPdf({
                        empresa: emisor,
                        numero: `REC-${String(pl.token || pl.id).slice(-6).toUpperCase()}`,
                        fecha: pl.fecha_aprobacion || new Date().toISOString().slice(0, 10),
                        clienteNombre: pl.cliente_nombre,
                        clienteEmail: pl.cliente_email,
                        clienteTelefono: pl.cliente_telefono,
                        concepto: pl.concepto,
                        monto: Number(pl.monto) || 0,
                        metodoPago: `Transferencia (${pl.datos_bancarios?.banco || "Banco"})`,
                        notas: pl.comprobante_referencia ? `Ref: ${pl.comprobante_referencia}` : ""
                      })}
                      style={{ padding: "7px 13px", borderRadius: 5, border: "1px solid #CBD5E1", background: "#FFFFFF", color: "#0F172A", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}
                    >
                      Descargar Comprobante PDF
                    </button>
                  ) : (
                    <a
                      href={`${window.location.origin}${window.location.pathname}#/cobro/${pl.token || pl.id}`}
                      style={{ padding: "7px 14px", borderRadius: 5, background: "#0F172A", color: "#FFFFFF", fontSize: 12, fontWeight: 600, textDecoration: "none" }}
                    >
                      {rev ? "Ver Comprobante" : "Pagar / Adjuntar Comprobante"}
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* RENOVACIONES RECURRENTES */}
        {cobros.length > 0 && (
          <div style={cardBox}>
            <div style={{ fontSize: 14, fontWeight: 800 }}>Suscripciones y Renovaciones Activas</div>
            {cobros.map(cb => (
              <div key={cb.id} style={{ padding: "11px 14px", borderRadius: 6, background: "#F8FAFC", border: "1px solid #E2E8F0", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 700 }}>{cb.concepto}</div>
                  <div style={{ fontSize: 12, color: "#64748B", marginTop: 2 }}>Próxima renovación: <strong>{fdate(cb.proximo_cobro)}</strong></div>
                </div>
                <div style={{ fontSize: 15.5, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{money(cb.monto)}</div>
              </div>
            ))}
          </div>
        )}

        {/* PROPUESTAS */}
        {portal.mostrar_cotizaciones !== false && (
          <div style={cardBox}>
            <div style={{ fontSize: 14, fontWeight: 800 }}>Propuestas Comerciales ({quotes.length})</div>
            {quotes.length === 0 ? (
              <div style={{ fontSize: 12.5, color: "#64748B" }}>Aún no hay propuestas publicadas en tu portal.</div>
            ) : (
              quotes.map(q => {
                const aceptada = q.estado === "aceptada";
                return (
                  <div key={q.id} style={{ padding: "12px 14px", borderRadius: 6, background: "#F8FAFC", border: "1px solid #E2E8F0", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <span style={{ fontSize: 13.5, fontWeight: 800 }}>{q.numero}</span>
                        <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 4, background: aceptada ? "#ECFDF5" : "#F1F5F9", color: aceptada ? "#065F46" : "#475569", border: `1px solid ${aceptada ? "#A7F3D0" : "#CBD5E1"}` }}>
                          {aceptada ? "ACEPTADA Y FIRMADA" : "VIGENTE"}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: "#64748B", marginTop: 2 }}>Fecha: {fdate(q.fecha)} · Importe: <strong>{money(q.total)}</strong></div>
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      {!aceptada && (
                        <a href={`${window.location.origin}${window.location.pathname}#/propuesta/${q.token || q.id}`} style={{ padding: "7px 13px", borderRadius: 5, background: "#0F172A", color: "#FFFFFF", fontSize: 12, fontWeight: 600, textDecoration: "none" }}>
                          Revisar y Firmar
                        </a>
                      )}
                      <button type="button" onClick={() => downloadProposalPdf(q, emisor)} style={{ padding: "7px 13px", borderRadius: 5, border: "1px solid #CBD5E1", background: "#FFFFFF", color: "#0F172A", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <Ico k="download" size={12} /> Descargar PDF
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* FACTURAS */}
        {portal.mostrar_facturas !== false && facturas.length > 0 && (
          <div style={cardBox}>
            <div style={{ fontSize: 14, fontWeight: 800 }}>Facturas Emitidas ({facturas.length})</div>
            {facturas.map(fac => (
              <div key={fac.id} style={{ padding: "11px 14px", borderRadius: 6, background: "#F8FAFC", border: "1px solid #E2E8F0", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 700 }}>{fac.numero}</div>
                  <div style={{ fontSize: 12, color: "#64748B" }}>Emisión: {fdate(fac.fecha_emision || fac.creado)} · Estado: <strong style={{ textTransform: "uppercase" }}>{fac.estado || "emitida"}</strong></div>
                </div>
                <div style={{ fontSize: 15, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{money(fac.total)}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

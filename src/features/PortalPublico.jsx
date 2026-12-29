import { useState, useEffect } from "react";
import { money, fdate } from "../utils";
import { Ico } from "../components/ui";
import { sb } from "../hooks/useSupaState";
import { downloadProposalPdf } from "../utils/proposalPdf";
import { downloadPaymentReceiptPdf } from "../utils/paymentReceiptPdf";
import { Toaster } from "sileo";

/**
 * Vista Pública del Portal del Cliente (#/portal/{token})
 * Muestra en tiempo real: barra de avance de etapas, entregables del proyecto post-venta,
 * enlaces de cobro/comprobantes, propuestas con descarga PDF/firma, facturas y asesor.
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
  const [loading, setLoading] = useState(true);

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

        // Cargar datos vinculados en paralelo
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
            sb.from("landing_pages").select("*").eq("org_id", orgId).limit(300).then(({ data: lpRows }) => {
              const all = Array.isArray(lpRows) ? lpRows : [];
              const clientLower = String(cfg.cliente_nombre || "").trim().toLowerCase();

              const matchedQuotes = all
                .filter(r => r.config?.__type === "quote")
                .map(r => ({ ...r.config, id: r.id }))
                .filter(q =>
                  (cfg.deal_id && q.deal_id === cfg.deal_id) ||
                  (cfg.contacto_id && q.contacto_id === cfg.contacto_id) ||
                  (clientLower && String(q.cliente_nombre || "").trim().toLowerCase() === clientLower)
                )
                .sort((a, b) => new Date(b.creado || b.fecha || 0) - new Date(a.creado || a.fecha || 0));
              setQuotes(matchedQuotes);

              const matchedCobros = all
                .filter(r => r.config?.__type === "recurring_billing" && r.config?.estado === "activo")
                .map(r => ({ ...r.config, id: r.id }))
                .filter(cb =>
                  (cfg.contacto_id && cb.contacto_id === cfg.contacto_id) ||
                  (cfg.deal_id && cb.deal_id === cfg.deal_id) ||
                  (clientLower && String(cb.cliente_nombre || "").trim().toLowerCase() === clientLower)
                );
              setCobros(matchedCobros);

              const matchedProyectos = all
                .filter(r => r.config?.__type === "delivery_project" && r.config?.estado !== "cancelado")
                .map(r => ({ ...r.config, id: r.id, tareas: Array.isArray(r.config?.tareas) ? r.config.tareas : [] }))
                .filter(pr =>
                  (cfg.deal_id && pr.deal_id === cfg.deal_id) ||
                  (cfg.contacto_id && pr.contacto_id === cfg.contacto_id) ||
                  (clientLower && String(pr.cliente_nombre || "").trim().toLowerCase() === clientLower)
                );
              setProyectos(matchedProyectos);

              const matchedPayLinks = all
                .filter(r => r.config?.__type === "payment_link" && r.config?.estado !== "cancelado")
                .map(r => ({ ...r.config, id: r.id }))
                .filter(pl =>
                  (cfg.contacto_id && pl.contacto_id === cfg.contacto_id) ||
                  (cfg.deal_id && pl.deal_id === cfg.deal_id) ||
                  (clientLower && String(pl.cliente_nombre || "").trim().toLowerCase() === clientLower)
                )
                .sort((a, b) => new Date(b.creado || 0) - new Date(a.creado || 0));
              setPaymentLinks(matchedPayLinks);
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

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#FAFAFA", color: "#111", fontFamily: "Inter, system-ui, sans-serif" }}>
        Cargando tu portal de cliente...
      </div>
    );
  }

  if (!portal || portal.activo === false) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "#FAFAFA", color: "#111", padding: 24, textAlign: "center", fontFamily: "Inter, system-ui, sans-serif" }}>
        <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 6 }}>Portal no disponible</div>
        <div style={{ fontSize: 13.5, color: "#6B7280" }}>Solicita a tu asesor un enlace actualizado para consultar el estado de tu proyecto.</div>
      </div>
    );
  }

  // Etapas visibles (omitir "Perdido" a menos que el deal esté en esa etapa)
  const rawStages = Array.isArray(pipeline?.etapas) ? pipeline.etapas : [];
  const visibleStages = rawStages.filter(st => !st.es_perdido || st.id === deal?.etapa_id);
  const currentStageIdx = visibleStages.findIndex(st => st.id === deal?.etapa_id);
  const progressPct = visibleStages.length > 1 && currentStageIdx >= 0
    ? Math.round((currentStageIdx / (visibleStages.length - 1)) * 100)
    : (currentStageIdx >= 0 ? 100 : 0);

  const waSupportUrl = portal.asesor_telefono
    ? `https://wa.me/${String(portal.asesor_telefono).replace(/\D/g, "")}?text=${encodeURIComponent(`Hola ${portal.asesor_nombre || ""}, te escribo desde mi Portal de Cliente (${portal.proyecto_titulo}).`)}`
    : null;

  return (
    <div style={{ height: "100dvh", overflowY: "auto", WebkitOverflowScrolling: "touch", background: "#F4F4F5", padding: "24px 14px 56px", fontFamily: "Inter, system-ui, -apple-system, sans-serif", color: "#09090B" }}>
      <Toaster position="top-center" theme="dark" />
      <div style={{ maxWidth: 840, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 }}>

        {/* CABECERA */}
        <div style={{ background: "#111111", color: "#FFFFFF", borderRadius: 16, padding: "24px 24px", boxShadow: "0 12px 32px rgba(15,23,42,0.1)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16 }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", opacity: 0.65 }}>
              {portal.empresa_emisora || "Ensing"} · Portal del Cliente
            </div>
            <div style={{ fontSize: 23, fontWeight: 800, letterSpacing: "-0.02em", marginTop: 4 }}>
              Hola, {portal.cliente_nombre}
            </div>
            <div style={{ fontSize: 13.5, opacity: 0.85, marginTop: 4 }}>
              {portal.proyecto_titulo}
            </div>
          </div>

          {waSupportUrl && (
            <a
              href={waSupportUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                padding: "10px 18px", borderRadius: 10, background: "#16A34A", color: "#FFFFFF",
                fontWeight: 700, fontSize: 13, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 8
              }}
            >
              <Ico k="phone" size={14} /> Hablar con {portal.asesor_nombre?.split(" ")[0] || "mi asesor"}
            </a>
          )}
        </div>

        {portal.mensaje_bienvenida && (
          <div style={{ background: "#FFFFFF", borderRadius: 12, border: "1px solid #E4E4E7", padding: "14px 18px", fontSize: 13.5, color: "#52525B", lineHeight: 1.55 }}>
            {portal.mensaje_bienvenida}
          </div>
        )}

        {/* BARRA DE PROGRESO DEL PROYECTO / PEDIDO */}
        {portal.mostrar_etapas !== false && visibleStages.length > 0 && (
          <div style={{ background: "#FFFFFF", borderRadius: 14, border: "1px solid #E4E4E7", padding: "20px 22px", display: "flex", flexDirection: "column", gap: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: "#71717A", textTransform: "uppercase", letterSpacing: ".06em" }}>Estado actual en tiempo real</div>
                <div style={{ fontSize: 17, fontWeight: 800, marginTop: 2 }}>
                  {visibleStages[currentStageIdx]?.nombre || "En proceso"}
                </div>
              </div>
              <span style={{ padding: "5px 12px", borderRadius: 99, background: "#111111", color: "#FFFFFF", fontSize: 12, fontWeight: 800 }}>
                {progressPct}% completado
              </span>
            </div>

            <div style={{ height: 7, borderRadius: 99, background: "#F4F4F5", overflow: "hidden" }}>
              <div style={{ height: "100%", width: `${Math.max(8, progressPct)}%`, background: "#111111", borderRadius: 99, transition: "width .4s ease" }} />
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 8 }}>
              {visibleStages.map((st, idx) => {
                const done = currentStageIdx > idx || (currentStageIdx === idx && st.es_ganado);
                const current = currentStageIdx === idx && !st.es_ganado;
                return (
                  <div
                    key={st.id}
                    style={{
                      padding: "10px 10px", borderRadius: 9,
                      background: done ? "#F0FDF4" : current ? "#111111" : "#FAFAFA",
                      border: `1px solid ${done ? "#86EFAC" : current ? "#111111" : "#E4E4E7"}`,
                      color: done ? "#166534" : current ? "#FFFFFF" : "#71717A"
                    }}
                  >
                    <div style={{ fontSize: 10, fontWeight: 700, opacity: 0.75 }}>
                      {done ? "✓ COMPLETADO" : current ? "● EN CURSO" : `PASO ${idx + 1}`}
                    </div>
                    <div style={{ fontSize: 12.5, fontWeight: 700, marginTop: 2 }}>{st.nombre}</div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ENTREGABLES DEL PROYECTO POST-VENTA EN VIVO */}
        {proyectos.length > 0 && proyectos.map(pr => {
          const visTasks = (pr.tareas || []).filter(t => t.visible_cliente !== false);
          const doneCnt = visTasks.filter(t => t.completada).length;
          const pct = visTasks.length > 0 ? Math.round((doneCnt / visTasks.length) * 100) : (pr.estado === "entregado" ? 100 : 0);
          return (
            <div key={pr.id} style={{ background: "#FFFFFF", borderRadius: 14, border: "1px solid #E4E4E7", padding: "20px 22px", display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "#71717A", textTransform: "uppercase", letterSpacing: ".06em" }}>Avance de Entregables</div>
                  <div style={{ fontSize: 16.5, fontWeight: 800, marginTop: 2 }}>{pr.titulo}</div>
                </div>
                <span style={{ padding: "5px 12px", borderRadius: 99, background: pct === 100 ? "#16A34A" : "#111111", color: "#FFFFFF", fontSize: 12, fontWeight: 800 }}>
                  {pct}% ({doneCnt}/{visTasks.length})
                </span>
              </div>
              <div style={{ height: 7, borderRadius: 99, background: "#F4F4F5", overflow: "hidden" }}>
                <div style={{ height: "100%", width: `${Math.max(4, pct)}%`, background: pct === 100 ? "#16A34A" : "#111111", borderRadius: 99, transition: "width .4s ease" }} />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {visTasks.map(tk => (
                  <div key={tk.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 9, background: tk.completada ? "#F0FDF4" : "#FAFAFA", border: `1px solid ${tk.completada ? "#BBF7D0" : "#E4E4E7"}` }}>
                    <span style={{ width: 20, height: 20, borderRadius: "50%", background: tk.completada ? "#16A34A" : "#E4E4E7", color: tk.completada ? "#FFFFFF" : "#71717A", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 800, flexShrink: 0 }}>
                      {tk.completada ? "✓" : "•"}
                    </span>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: tk.completada ? "#166534" : "#18181B" }}>{tk.titulo}</div>
                      {tk.fecha_limite && !tk.completada && (
                        <div style={{ fontSize: 11, color: "#71717A" }}>Fecha estimada: {fdate(tk.fecha_limite)}</div>
                      )}
                    </div>
                    <span style={{ fontSize: 10.5, fontWeight: 700, color: tk.completada ? "#166534" : "#71717A" }}>
                      {tk.completada ? "Completado" : "En proceso"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}

        {/* ENLACES DE COBRO / SUBIDA DE COMPROBANTES */}
        {paymentLinks.length > 0 && (
          <div style={{ background: "#FFFFFF", borderRadius: 14, border: "1px solid #E4E4E7", padding: "18px 22px", display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ fontSize: 14, fontWeight: 800 }}>Pagos y Comprobantes ({paymentLinks.length})</div>
            {paymentLinks.map(pl => {
              const ok = pl.estado === "aprobado";
              const rev = pl.estado === "comprobante_subido";
              return (
                <div key={pl.id} style={{ padding: "13px 14px", borderRadius: 10, background: "#FAFAFA", border: "1px solid #E4E4E7", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ fontSize: 13.5, fontWeight: 700 }}>{pl.concepto}</span>
                      <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 99, background: ok ? "#DCFCE7" : rev ? "#FEF3C7" : "#F4F4F5", color: ok ? "#166534" : rev ? "#92400E" : "#3F3F46" }}>
                        {ok ? "✓ Pagado" : rev ? "En revisión" : "Pendiente"}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: "#71717A", marginTop: 2 }}>
                      Monto: <strong>{money(pl.monto)}</strong>{pl.fecha_vencimiento ? ` · Vence: ${fdate(pl.fecha_vencimiento)}` : ""}
                    </div>
                  </div>
                  {ok ? (
                    <button
                      type="button"
                      onClick={() => downloadPaymentReceiptPdf({
                        empresa: portal.empresa_emisora || "Ensing",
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
                      style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid #D4D4D8", background: "#FFFFFF", color: "#111111", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}
                    >
                      Descargar Recibo PDF
                    </button>
                  ) : (
                    <a
                      href={`${window.location.origin}${window.location.pathname}#/cobro/${pl.token || pl.id}`}
                      style={{ padding: "8px 14px", borderRadius: 8, background: "#111111", color: "#FFFFFF", fontSize: 12, fontWeight: 700, textDecoration: "none" }}
                    >
                      {rev ? "Ver Comprobante" : "Pagar / Subir Comprobante →"}
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* SUSCRIPCIÓN / PRÓXIMO COBRO ACTIVO */}
        {cobros.length > 0 && (
          <div style={{ background: "#FFFFFF", borderRadius: 14, border: "1px solid #E4E4E7", padding: "18px 22px", display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ fontSize: 14, fontWeight: 800 }}>Tu Plan / Renovaciones Activas</div>
            {cobros.map(cb => (
              <div key={cb.id} style={{ padding: "12px 14px", borderRadius: 10, background: "#FAFAFA", border: "1px solid #E4E4E7", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 700 }}>{cb.concepto}</div>
                  <div style={{ fontSize: 12, color: "#71717A", marginTop: 2 }}>
                    Próxima renovación: <strong>{fdate(cb.proximo_cobro)}</strong>
                  </div>
                </div>
                <div style={{ fontSize: 16, fontWeight: 800 }}>{money(cb.monto)}</div>
              </div>
            ))}
          </div>
        )}

        {/* PROPUESTAS Y COTIZACIONES */}
        {portal.mostrar_cotizaciones !== false && (
          <div style={{ background: "#FFFFFF", borderRadius: 14, border: "1px solid #E4E4E7", padding: "18px 22px", display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontSize: 14, fontWeight: 800 }}>Propuestas y Cotizaciones ({quotes.length})</div>
            {quotes.length === 0 ? (
              <div style={{ fontSize: 13, color: "#71717A" }}>Aún no hay propuestas publicadas en tu portal.</div>
            ) : (
              quotes.map(q => {
                const aceptada = q.estado === "aceptada";
                return (
                  <div key={q.id} style={{ padding: "13px 14px", borderRadius: 10, background: "#FAFAFA", border: "1px solid #E4E4E7", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <span style={{ fontSize: 14, fontWeight: 800 }}>{q.numero}</span>
                        <span style={{
                          fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 99,
                          background: aceptada ? "#DCFCE7" : "#FEF3C7",
                          color: aceptada ? "#166534" : "#92400E"
                        }}>
                          {aceptada ? "✓ Aceptada y Firmada" : "Pendiente de firma"}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: "#71717A", marginTop: 2 }}>
                        Fecha: {fdate(q.fecha)} · Total: <strong>{money(q.total)}</strong>
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      {!aceptada && (
                        <a
                          href={`${window.location.origin}${window.location.pathname}#/propuesta/${q.token || q.id}`}
                          style={{ padding: "8px 14px", borderRadius: 8, background: "#111111", color: "#FFFFFF", fontSize: 12, fontWeight: 700, textDecoration: "none" }}
                        >
                          Revisar y Firmar
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => downloadProposalPdf(q, portal.empresa_emisora)}
                        style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid #D4D4D8", background: "#FFFFFF", color: "#111111", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", display: "inline-flex", alignItems: "center", gap: 6 }}
                      >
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
          <div style={{ background: "#FFFFFF", borderRadius: 14, border: "1px solid #E4E4E7", padding: "18px 22px", display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ fontSize: 14, fontWeight: 800 }}>Facturas ({facturas.length})</div>
            {facturas.map(fac => (
              <div key={fac.id} style={{ padding: "12px 14px", borderRadius: 10, background: "#FAFAFA", border: "1px solid #E4E4E7", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 700 }}>{fac.numero}</div>
                  <div style={{ fontSize: 12, color: "#71717A" }}>
                    Emisión: {fdate(fac.fecha_emision || fac.creado)} · Estado: <strong style={{ textTransform: "uppercase" }}>{fac.estado || "emitida"}</strong>
                  </div>
                </div>
                <div style={{ fontSize: 15, fontWeight: 800 }}>{money(fac.total)}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

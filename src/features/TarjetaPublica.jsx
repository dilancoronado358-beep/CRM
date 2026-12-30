import { useState, useEffect } from "react";
import { uid } from "../utils";
import { sb } from "../hooks/useSupaState";
import { Ico } from "../components/ui";
import { Toaster } from "sileo";
import { sileo as toast } from "../utils/sileo";
import { downloadVCardFile, buildCatalogPublicUrl } from "../utils/qrHelper";

/**
 * Vista Pública de Tarjeta Digital Corporativa (#/card/{slug})
 * Permite guardar vCard (.vcf), contactar por WhatsApp/teléfono/correo,
 * agendar cita, abrir catálogo y enviar solicitud de cotización directo al Pipeline.
 */
export function TarjetaPublica({ slug }) {
  const [card, setCard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showQuoteForm, setShowQuoteForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [qForm, setQForm] = useState({ nombre: "", empresa: "", telefono: "", email: "", detalle: "" });

  useEffect(() => {
    const load = async () => {
      if (!slug) { setLoading(false); return; }
      setLoading(true);
      try {
        const cleanSlug = decodeURIComponent(slug).split("?")[0];
        let found = null;
        const { data } = await sb.from("landing_pages").select("*").eq("slug", `card-${cleanSlug}`).limit(1);
        found = data?.[0] || null;
        if (!found) {
          const { data: byId } = await sb.from("landing_pages").select("*").eq("id", cleanSlug).limit(1);
          found = byId?.[0] || null;
        }
        if (found) {
          setCard({
            ...(found.config || {}),
            id: found.id,
            org_id: found.org_id || found.config?.org_id || found.config?.__org_id
          });
        }
      } catch (e) {
        console.error("Error cargando tarjeta digital:", e);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [slug]);

  const submitQuoteRequest = async (e) => {
    e.preventDefault();
    if (!qForm.nombre.trim()) return toast.error("Ingresa tu nombre completo.");
    if (!qForm.telefono.trim() && !qForm.email.trim()) return toast.error("Indica tu WhatsApp o correo para contactarte.");
    if (!card) return;

    setSubmitting(true);
    try {
      const orgId = card.org_id;
      const nowIso = new Date().toISOString();
      let contactoId = null;

      try {
        const newCid = "c" + uid();
        const { error: cErr } = await sb.from("contactos").insert({
          id: newCid,
          org_id: orgId,
          nombre: qForm.nombre.trim(),
          empresa: qForm.empresa.trim(),
          telefono: qForm.telefono.trim(),
          email: qForm.email.trim(),
          estado: "lead",
          fuente: `Tarjeta QR (${card.nombre})`,
          notas: qForm.detalle.trim(),
          creado: nowIso
        });
        if (!cErr) contactoId = newCid;
      } catch (_) {}

      try {
        let plId = card.pipeline_id;
        let etId = card.etapa_id;
        if (!plId && orgId) {
          const { data: pls } = await sb.from("pipelines").select("id, etapas").eq("org_id", orgId).limit(1);
          if (pls?.[0]) {
            plId = pls[0].id;
            etId = pls[0].etapas?.[0]?.id || "";
          }
        }
        await sb.from("deals").insert({
          id: "d" + uid(),
          org_id: orgId,
          titulo: `Solicitud vía Tarjeta QR · ${qForm.nombre.trim()}`,
          contacto_id: contactoId,
          pipeline_id: plId || null,
          etapa_id: etId || null,
          valor: 0,
          responsable: card.nombre || "",
          notas: qForm.detalle.trim() || `Contacto desde la tarjeta digital de ${card.nombre}`,
          creado: nowIso
        });
      } catch (_) {}

      try {
        if (card.usuario_id) {
          await sb.from("notificaciones").insert({
            id: "ntf_" + uid(),
            org_id: orgId,
            usuario_id: card.usuario_id,
            titulo: "Nuevo prospecto desde tu Tarjeta QR",
            mensaje: `${qForm.nombre.trim()} (${qForm.telefono || qForm.email}) solicitó información.`,
            tipo: "info",
            url: "pipeline",
            leida: false,
            creado: nowIso
          });
        }
      } catch (_) {}

      setSent(true);
      toast.success("Solicitud enviada correctamente");
    } catch (_) {
      toast.error("No se pudo enviar la solicitud. Intenta por WhatsApp.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#F8FAFC", color: "#0F172A", fontFamily: "system-ui, -apple-system, sans-serif" }}>
        Cargando tarjeta corporativa...
      </div>
    );
  }

  if (!card) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#F8FAFC", color: "#334155", padding: 24, fontFamily: "system-ui, -apple-system, sans-serif", textAlign: "center" }}>
        <div>
          <h2 style={{ margin: "0 0 8px", color: "#0F172A" }}>Tarjeta no encontrada</h2>
          <p style={{ margin: 0, fontSize: 14 }}>Verifica el enlace o solicita un nuevo código QR al ejecutivo.</p>
        </div>
      </div>
    );
  }

  const isLight = card.tema === "claro";
  const headerBg = card.tema === "grafito" ? "#18181B" : card.tema === "claro" ? "#FFFFFF" : "#0F172A";
  const headerText = isLight ? "#0F172A" : "#FFFFFF";
  const initials = String(card.nombre || "E").split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase();
  const waDigits = String(card.telefono || "").replace(/\D/g, "");
  const bookingUrl = card.booking_slug ? `${window.location.origin}${window.location.pathname}#/agendar/${encodeURIComponent(card.booking_slug)}` : "";
  const catalogUrl = card.catalog_slug ? buildCatalogPublicUrl(card.catalog_slug) : "";

  return (
    <div style={{ minHeight: "100vh", background: "#F1F5F9", padding: "24px 14px 48px", fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif", display: "flex", flexDirection: "column", alignItems: "center" }}>
      <Toaster position="top-center" />
      <div style={{ width: "100%", maxWidth: 440, background: "#FFFFFF", borderRadius: 16, overflow: "hidden", boxShadow: "0 20px 50px rgba(15,23,42,0.10)", border: "1px solid #E2E8F0" }}>
        {/* Encabezado Ejecutivo */}
        <div style={{ background: headerBg, color: headerText, padding: "28px 24px 24px", textAlign: "center", borderBottom: isLight ? "1px solid #E2E8F0" : "none" }}>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", opacity: 0.72, marginBottom: 16 }}>
            {card.empresa || "ENSING"}
          </div>
          {card.foto ? (
            <img src={card.foto} alt={card.nombre} style={{ width: 96, height: 96, borderRadius: "50%", objectFit: "cover", border: isLight ? "3px solid #0F172A" : "3px solid rgba(255,255,255,0.28)", marginBottom: 14 }} />
          ) : (
            <div style={{ width: 92, height: 92, borderRadius: "50%", background: isLight ? "#0F172A" : "rgba(255,255,255,0.14)", color: "#FFFFFF", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 28, fontWeight: 800, marginBottom: 14 }}>
              {initials}
            </div>
          )}
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: "-0.02em" }}>{card.nombre}</h1>
          {card.cargo && <div style={{ fontSize: 13.5, opacity: 0.82, marginTop: 4, fontWeight: 500 }}>{card.cargo}</div>}
          {card.ciudad && <div style={{ fontSize: 12, opacity: 0.65, marginTop: 4 }}>{card.ciudad}</div>}
          {card.bio && <p style={{ margin: "12px auto 0", maxWidth: 340, fontSize: 12.5, lineHeight: 1.5, opacity: 0.82 }}>{card.bio}</p>}
        </div>

        {/* Botones Principales */}
        <div style={{ padding: "20px 22px 24px", display: "flex", flexDirection: "column", gap: 10 }}>
          <button
            type="button"
            onClick={() => { downloadVCardFile(card); toast.success("Contacto listo para guardar (.vcf)"); }}
            style={{
              width: "100%", padding: "13px 16px", borderRadius: 10, border: "none",
              background: "#0F172A", color: "#FFFFFF", fontSize: 14, fontWeight: 700, cursor: "pointer",
              display: "flex", alignItems: "center", justifyContent: "center", gap: 8
            }}
          >
            <Ico k="user-plus" size={16} /> Guardar Contacto en mi Teléfono
          </button>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {waDigits && (
              <a
                href={`https://wa.me/${waDigits}?text=${encodeURIComponent(`Hola ${card.nombre}, te contacto desde tu tarjeta digital corporativa.`)}`}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  padding: "11px 12px", borderRadius: 10, textDecoration: "none",
                  background: "#15803D", color: "#FFFFFF", fontSize: 13, fontWeight: 700,
                  display: "flex", alignItems: "center", justifyContent: "center", gap: 7
                }}
              >
                <Ico k="phone" size={14} /> WhatsApp
              </a>
            )}
            {card.telefono && (
              <a
                href={`tel:${card.telefono}`}
                style={{
                  padding: "11px 12px", borderRadius: 10, textDecoration: "none",
                  background: "#F8FAFC", color: "#0F172A", border: "1px solid #CBD5E1", fontSize: 13, fontWeight: 700,
                  display: "flex", alignItems: "center", justifyContent: "center", gap: 7
                }}
              >
                <Ico k="phone" size={14} /> Llamar
              </a>
            )}
            {card.email && (
              <a
                href={`mailto:${card.email}`}
                style={{
                  padding: "11px 12px", borderRadius: 10, textDecoration: "none",
                  background: "#F8FAFC", color: "#0F172A", border: "1px solid #CBD5E1", fontSize: 13, fontWeight: 700,
                  display: "flex", alignItems: "center", justifyContent: "center", gap: 7,
                  gridColumn: (!waDigits && !card.telefono) ? "1 / -1" : undefined
                }}
              >
                <Ico k="mail" size={14} /> Correo
              </a>
            )}
            {card.sitio_web && (
              <a
                href={card.sitio_web.startsWith("http") ? card.sitio_web : `https://${card.sitio_web}`}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  padding: "11px 12px", borderRadius: 10, textDecoration: "none",
                  background: "#F8FAFC", color: "#0F172A", border: "1px solid #CBD5E1", fontSize: 13, fontWeight: 700,
                  display: "flex", alignItems: "center", justifyContent: "center", gap: 7
                }}
              >
                <Ico k="link" size={14} /> Sitio Web
              </a>
            )}
          </div>

          {bookingUrl && (
            <a
              href={bookingUrl}
              style={{
                width: "100%", boxSizing: "border-box", padding: "11px 14px", borderRadius: 10, textDecoration: "none",
                background: "#FFFFFF", color: "#0F172A", border: "1.5px solid #0F172A", fontSize: 13, fontWeight: 700,
                display: "flex", alignItems: "center", justifyContent: "center", gap: 8
              }}
            >
              <Ico k="calendar" size={15} /> Agendar Reunión Directa
            </a>
          )}

          {catalogUrl && (
            <a
              href={catalogUrl}
              style={{
                width: "100%", boxSizing: "border-box", padding: "11px 14px", borderRadius: 10, textDecoration: "none",
                background: "#F8FAFC", color: "#0F172A", border: "1px solid #CBD5E1", fontSize: 13, fontWeight: 700,
                display: "flex", alignItems: "center", justifyContent: "center", gap: 8
              }}
            >
              <Ico k="store" size={15} /> Ver Catálogo de Servicios
            </a>
          )}

          {/* Formulario Solicitar Cotización */}
          {card.mostrar_formulario !== false && (
            <div style={{ marginTop: 8, paddingTop: 14, borderTop: "1px solid #E2E8F0" }}>
              {!showQuoteForm && !sent ? (
                <button
                  type="button"
                  onClick={() => setShowQuoteForm(true)}
                  style={{
                    width: "100%", padding: "11px 14px", borderRadius: 10, border: "1px solid #E2E8F0",
                    background: "#F8FAFC", color: "#0F172A", fontSize: 13, fontWeight: 700, cursor: "pointer"
                  }}
                >
                  Solicitar Cotización / Dejar mis Datos
                </button>
              ) : sent ? (
                <div style={{ padding: 14, borderRadius: 10, background: "#ECFDF5", border: "1px solid #A7F3D0", color: "#065F46", fontSize: 13, textAlign: "center", fontWeight: 600 }}>
                  Gracias por escribirnos. {card.nombre} recibió tus datos y te contactará a la brevedad.
                </div>
              ) : (
                <form onSubmit={submitQuoteRequest} style={{ display: "flex", flexDirection: "column", gap: 9 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 800, color: "#0F172A" }}>Solicitar Cotización</div>
                  <input required value={qForm.nombre} onChange={e => setQForm(p => ({ ...p, nombre: e.target.value }))} placeholder="Tu nombre completo *" style={{ padding: "10px 12px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 13 }} />
                  <input value={qForm.empresa} onChange={e => setQForm(p => ({ ...p, empresa: e.target.value }))} placeholder="Empresa (opcional)" style={{ padding: "10px 12px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 13 }} />
                  <input value={qForm.telefono} onChange={e => setQForm(p => ({ ...p, telefono: e.target.value }))} placeholder="WhatsApp / Teléfono *" style={{ padding: "10px 12px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 13 }} />
                  <input type="email" value={qForm.email} onChange={e => setQForm(p => ({ ...p, email: e.target.value }))} placeholder="Correo electrónico" style={{ padding: "10px 12px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 13 }} />
                  <textarea rows={3} value={qForm.detalle} onChange={e => setQForm(p => ({ ...p, detalle: e.target.value }))} placeholder="¿Qué servicio o proyecto necesitas cotizar?" style={{ padding: "10px 12px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 13, fontFamily: "inherit" }} />
                  <button
                    type="submit"
                    disabled={submitting}
                    style={{ padding: "11px 14px", borderRadius: 9, border: "none", background: "#0F172A", color: "#FFFFFF", fontSize: 13.5, fontWeight: 700, cursor: "pointer" }}
                  >
                    {submitting ? "Enviando..." : "Enviar Solicitud"}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>

      <div style={{ marginTop: 18, fontSize: 11.5, color: "#64748B" }}>
        Tarjeta Digital Corporativa · {card.empresa || "Ensing"}
      </div>
    </div>
  );
}

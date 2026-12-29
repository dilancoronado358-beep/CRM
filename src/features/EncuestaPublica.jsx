import { useState, useEffect } from "react";
import { uuid } from "../utils";
import { Ico } from "../components/ui";
import { sb } from "../hooks/useSupaState";
import { Toaster } from "sileo";
import { sileo as toast } from "../utils/sileo";

const RATING_LABELS = {
  1: "Muy insatisfecho",
  2: "Puede mejorar",
  3: "Regular",
  4: "¡Muy bueno!",
  5: "¡Excelente servicio!"
};

/**
 * Vista Pública de Encuesta de Satisfacción (#/encuesta/{token})
 * 4-5 estrellas: invita a dejar reseña en Google Business.
 * 1-3 estrellas: guarda el feedback en privado y dispara alerta urgente al CRM.
 */
export function EncuestaPublica({ token }) {
  const [row, setRow] = useState(null);
  const [survey, setSurvey] = useState(null);
  const [googleUrl, setGoogleUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [comentario, setComentario] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const cargar = async () => {
      if (!token) { setLoading(false); return; }
      setLoading(true);
      try {
        const cleanTok = decodeURIComponent(token).split("?")[0];
        const { data } = await sb.from("landing_pages").select("*").eq("slug", `nps-${cleanTok}`).limit(1);
        const found = data?.[0];
        if (found) {
          const cfg = { ...(found.config || {}), id: found.id, org_id: found.org_id || found.config?.org_id || found.config?.__org_id };
          setRow(found);
          setSurvey(cfg);
          setRating(Number(cfg.rating) || 0);
          setComentario(cfg.comentario || "");
          let gUrl = cfg.google_review_url || "";
          if (!gUrl && cfg.org_id) {
            try {
              const { data: orgs } = await sb.from("organizacion").select("config").eq("id", cfg.org_id).limit(1);
              if (orgs?.[0]?.config?.google_review_url) gUrl = orgs[0].config.google_review_url;
            } catch (_) {}
          }
          setGoogleUrl(gUrl);
        }
      } catch (e) {
        console.error("Error cargando encuesta:", e);
      } finally {
        setLoading(false);
      }
    };
    cargar();
  }, [token]);

  const enviar = async (e) => {
    e.preventDefault();
    if (rating < 1) return toast.error("Por favor elige de 1 a 5 estrellas.");
    if (!row || !survey) return;

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const updated = {
        ...survey,
        respondida: true,
        rating,
        comentario: comentario.trim(),
        fecha_respuesta: nowIso
      };

      const { error } = await sb
        .from("landing_pages")
        .update({
          contenido: { rating, respondida: true },
          config: { ...(row.config || {}), ...updated, __type: "nps_survey" }
        })
        .eq("id", row.id);
      if (error) throw error;

      // Notificación instantánea al CRM (alerta urgente si <= 3 estrellas, positiva si >= 4)
      try {
        await sb.from("notificaciones").insert({
          id: uuid(),
          org_id: survey.org_id || row.org_id,
          usuario_id: survey.vendedor_id || null,
          titulo: rating <= 3
            ? `⚠️ Calificación baja (${rating}★): ${survey.cliente_nombre}`
            : `⭐ Nueva calificación ${rating}★ de ${survey.cliente_nombre}`,
          mensaje: comentario.trim()
            ? `"${comentario.trim().slice(0, 140)}" (${survey.servicio})`
            : `Calificó "${survey.servicio}" con ${rating} de 5 estrellas.`,
          tipo: rating <= 3 ? "warning" : "success",
          url: "encuestas",
          leida: false,
          creado: nowIso
        });
      } catch (_) {}

      setSurvey(updated);
      toast.success("¡Gracias por tu calificación!");
    } catch (err) {
      toast.error("No se pudo enviar: " + (err?.message || "Error"));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#FAFAFA", color: "#111", fontFamily: "Inter, system-ui, sans-serif" }}>
        Cargando encuesta...
      </div>
    );
  }

  if (!survey) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "#FAFAFA", color: "#111", padding: 24, textAlign: "center", fontFamily: "Inter, system-ui, sans-serif" }}>
        <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 6 }}>Encuesta no encontrada</div>
        <div style={{ fontSize: 13.5, color: "#6B7280" }}>Verifica que el enlace compartido esté completo.</div>
      </div>
    );
  }

  const activeStars = hover || rating;

  return (
    <div style={{ height: "100dvh", overflowY: "auto", WebkitOverflowScrolling: "touch", background: "#F4F4F5", padding: "32px 14px", fontFamily: "Inter, system-ui, -apple-system, sans-serif", color: "#09090B", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <Toaster position="top-center" theme="dark" />
      <div style={{ width: "100%", maxWidth: 500, background: "#FFFFFF", borderRadius: 16, border: "1px solid #E4E4E7", boxShadow: "0 14px 36px rgba(15,23,42,0.08)", overflow: "hidden" }}>
        <div style={{ background: "#111111", color: "#FFFFFF", padding: "22px 24px", textAlign: "center" }}>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", opacity: 0.65 }}>
            Encuesta de Satisfacción
          </div>
          <div style={{ fontSize: 21, fontWeight: 800, marginTop: 4 }}>{survey.empresa_emisora || "Ensing"}</div>
          {survey.servicio && <div style={{ fontSize: 12.5, opacity: 0.8, marginTop: 3 }}>{survey.servicio}</div>}
        </div>

        <div style={{ padding: "26px 24px" }}>
          {survey.respondida ? (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 14 }}>
              <div style={{ width: 52, height: 52, borderRadius: "50%", background: survey.rating >= 4 ? "#16A34A" : "#111111", color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <Ico k={survey.rating >= 4 ? "star" : "check"} size={26} />
              </div>
              <div style={{ fontSize: 20, fontWeight: 800 }}>
                {survey.rating >= 4 ? `¡Muchísimas gracias por tus ${survey.rating} estrellas!` : "¡Gracias por tu sinceridad!"}
              </div>
              <div style={{ fontSize: 24, letterSpacing: 4, color: "#F59E0B" }}>
                {"★".repeat(survey.rating)}{"☆".repeat(5 - survey.rating)}
              </div>

              {survey.rating >= 4 ? (
                <>
                  <div style={{ fontSize: 13.5, color: "#52525B", lineHeight: 1.55 }}>
                    Nos alegra enormemente saber que tuviste una excelente experiencia con nosotros.
                    {googleUrl ? " ¿Nos ayudarías compartiendo tu opinión en Google? Solo toma 15 segundos:" : ""}
                  </div>
                  {googleUrl && (
                    <a
                      href={googleUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ marginTop: 4, width: "100%", padding: "12px 18px", borderRadius: 10, background: "#111111", color: "#FFFFFF", fontSize: 14, fontWeight: 800, textDecoration: "none", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, boxSizing: "border-box" }}
                    >
                      ⭐ Compartir mi reseña en Google
                    </a>
                  )}
                </>
              ) : (
                <div style={{ fontSize: 13.5, color: "#52525B", lineHeight: 1.55 }}>
                  Tus comentarios fueron enviados directamente a la gerencia de <strong>{survey.empresa_emisora || "nuestro equipo"}</strong>. Nos pondremos en contacto contigo pronto para mejorar tu experiencia.
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={enviar} style={{ display: "flex", flexDirection: "column", gap: 18, textAlign: "center" }}>
              <div>
                <div style={{ fontSize: 17, fontWeight: 800 }}>Hola, {survey.cliente_nombre}</div>
                <div style={{ fontSize: 13.5, color: "#52525B", marginTop: 4 }}>
                  ¿Qué tan satisfecho quedaste con nuestra atención y servicio?
                </div>
              </div>

              <div>
                <div style={{ display: "flex", justifyContent: "center", gap: 10 }}>
                  {[1, 2, 3, 4, 5].map(n => (
                    <button
                      key={n}
                      type="button"
                      onMouseEnter={() => setHover(n)}
                      onMouseLeave={() => setHover(0)}
                      onClick={() => setRating(n)}
                      style={{
                        background: "none",
                        border: "none",
                        cursor: "pointer",
                        fontSize: 40,
                        lineHeight: 1,
                        padding: 4,
                        color: n <= activeStars ? "#F59E0B" : "#D4D4D8",
                        transform: n <= activeStars ? "scale(1.12)" : "scale(1)",
                        transition: "transform .12s, color .12s"
                      }}
                    >
                      ★
                    </button>
                  ))}
                </div>
                <div style={{ fontSize: 13, fontWeight: 700, color: activeStars ? "#111111" : "#A1A1AA", marginTop: 8, minHeight: 20 }}>
                  {activeStars ? RATING_LABELS[activeStars] : "Toca una estrella para calificar"}
                </div>
              </div>

              <div style={{ textAlign: "left" }}>
                <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#52525B", textTransform: "uppercase", marginBottom: 5 }}>
                  Cuéntanos un breve comentario (opcional)
                </label>
                <textarea
                  rows={3}
                  value={comentario}
                  onChange={e => setComentario(e.target.value)}
                  placeholder="¿Qué fue lo que más te gustó o qué podemos mejorar?"
                  style={{ width: "100%", borderRadius: 10, border: "1px solid #D4D4D8", padding: "10px 12px", fontSize: 14.5, fontFamily: "inherit", boxSizing: "border-box", resize: "vertical" }}
                />
              </div>

              <button
                type="submit"
                disabled={saving || rating < 1}
                style={{
                  width: "100%", height: 46, borderRadius: 10, border: "none",
                  background: "#111111", color: "#FFFFFF", fontSize: 14.5, fontWeight: 800,
                  cursor: rating >= 1 && !saving ? "pointer" : "not-allowed",
                  opacity: rating >= 1 && !saving ? 1 : 0.45,
                  fontFamily: "inherit"
                }}
              >
                {saving ? "Enviando calificación..." : "Enviar Calificación"}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

import { useState, useEffect } from "react";
import { sb } from "../hooks/useSupaState";
import { Ico } from "../components/ui";
import { Toaster } from "sileo";
import { sileo } from "../utils/sileo";

/**
 * Vista Pública / Iframe del Widget Web (#/widget/{token})
 * Permite capturar leads directamente desde un enlace o iframe sin IA ni SQL extra.
 */
export function WidgetPublico({ token }) {
  const [rowData, setRowData] = useState(null);
  const [widget, setWidget] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tema, setTema] = useState("");
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [email, setEmail] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const cargar = async () => {
      if (!token) { setLoading(false); return; }
      setLoading(true);
      try {
        const cleanTok = decodeURIComponent(token).split("?")[0];
        const { data } = await sb
          .from("landing_pages")
          .select("*")
          .eq("slug", `widget-${cleanTok}`)
          .limit(1);
        const row = data?.[0];
        if (row) {
          setRowData(row);
          setWidget({ ...(row.config || {}), id: row.id, org_id: row.org_id || row.config?.org_id || row.config?.__org_id });
        }
      } catch (e) {
        console.error("Error cargando widget:", e);
      } finally {
        setLoading(false);
      }
    };
    cargar();
  }, [token]);

  const enviar = async (e) => {
    e.preventDefault();
    if (!nombre.trim() || !telefono.trim()) {
      return sileo.error("Ingresa tu nombre y número de WhatsApp.");
    }
    if (!widget) return;
    setSending(true);
    try {
      const orgId = widget.org_id;
      const hoy = new Date().toISOString().slice(0, 10);
      const cid = "c" + Math.random().toString(36).slice(2, 11);
      const did = "d" + Math.random().toString(36).slice(2, 11);
      const iniciales = nombre.trim().split(" ").filter(Boolean).map(w => w[0]).join("").slice(0, 2).toUpperCase() || "WB";
      const notaFinal = [tema ? `Tema: ${tema}` : "", mensaje.trim()].filter(Boolean).join("\n");

      await sb.from("contactos").insert({
        id: cid,
        org_id: orgId,
        nombre: nombre.trim(),
        telefono: telefono.trim(),
        email: email.trim(),
        estado: "lead",
        fuente: "Widget Web",
        valor: 0,
        score: 70,
        etiquetas: ["widget-web", ...(tema ? [tema.toLowerCase()] : [])],
        notas: notaFinal || "Captado desde Widget Web",
        avatar: iniciales,
        color: widget.color || "#111111",
        creado: hoy,
        ultimo_contacto: hoy,
        custom_fields: { __org_id: orgId, widget_id: widget.id }
      });

      if (widget.pipeline_id) {
        await sb.from("deals").insert({
          id: did,
          org_id: orgId,
          titulo: tema ? `${tema} — ${nombre.trim()}` : `${nombre.trim()} (Web)`,
          contacto_id: cid,
          pipeline_id: widget.pipeline_id,
          etapa_id: widget.etapa_id || null,
          valor: 0,
          prob: 25,
          etiquetas: ["widget-web"],
          notas: notaFinal,
          creado: hoy,
          custom_fields: { __org_id: orgId, fuente: "Widget Web" }
        });
      }

      if (orgId) {
        try {
          await sb.from("notificaciones").insert({
            id: "not_" + Math.random().toString(36).slice(2, 11),
            org_id: orgId,
            titulo: `Nuevo lead Web: ${nombre.trim()}`,
            mensaje: `${nombre.trim()} (${telefono.trim()})${tema ? ` · Interés: ${tema}` : ""}${mensaje.trim() ? ` — "${mensaje.trim().slice(0, 80)}"` : ""}`,
            tipo: "success",
            url: "pipeline",
            leida: false,
            creado: new Date().toISOString()
          });
        } catch (_) {}
      }

      if (rowData?.id) {
        try {
          const nextCapturas = (Number(widget.capturas) || 0) + 1;
          await sb.from("landing_pages").update({
            contenido: { capturas: nextCapturas },
            config: { ...(rowData.config || {}), capturas: nextCapturas }
          }).eq("id", rowData.id);
        } catch (_) {}
      }

      setDone(true);
      sileo.success("¡Solicitud enviada!");
    } catch (err) {
      console.error("Error enviando consulta:", err);
      sileo.error("No se pudo enviar. Intenta nuevamente.");
    } finally {
      setSending(false);
    }
  };

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#F4F4F5", fontFamily: "Inter, system-ui, sans-serif" }}>
        Cargando...
      </div>
    );
  }

  if (!widget || widget.activo === false) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#F4F4F5", color: "#52525B", fontFamily: "Inter, system-ui, sans-serif", padding: 24, textAlign: "center" }}>
        Este widget de contacto no está activo actualmente.
      </div>
    );
  }

  const accent = widget.color || "#111111";
  const temas = Array.isArray(widget.temas) ? widget.temas : [];
  const waDest = String(widget.whatsapp_destino || "").replace(/\D/g, "");
  const waUrl = waDest
    ? `https://wa.me/${waDest}?text=${encodeURIComponent(`Hola ${widget.marca}, soy ${nombre}. ${tema ? `Me interesa: ${tema}. ` : ""}${mensaje}`)}`
    : null;

  return (
    <div style={{ minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center", background: "#F4F4F5", padding: 16, fontFamily: "Inter, system-ui, -apple-system, sans-serif" }}>
      <Toaster position="top-center" theme="dark" />
      <div style={{ width: "100%", maxWidth: 420, background: "#FFFFFF", borderRadius: 16, boxShadow: "0 18px 42px rgba(15,23,42,0.12)", border: "1px solid #E4E4E7", overflow: "hidden" }}>
        <div style={{ background: accent, color: "#FFFFFF", padding: "20px 20px" }}>
          <div style={{ fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".08em", opacity: 0.75 }}>{widget.marca}</div>
          <div style={{ fontSize: 19, fontWeight: 800, marginTop: 4 }}>{widget.titulo}</div>
          {widget.subtitulo && <div style={{ fontSize: 13, opacity: 0.85, marginTop: 4 }}>{widget.subtitulo}</div>}
        </div>

        {done ? (
          <div style={{ padding: "28px 22px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
            <div style={{ width: 52, height: 52, borderRadius: "50%", background: "#16A34A", color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Ico k="check" size={26} />
            </div>
            <div style={{ fontSize: 18, fontWeight: 800, color: "#111111" }}>¡Gracias, {nombre}!</div>
            <div style={{ fontSize: 13.5, color: "#52525B", lineHeight: 1.5 }}>
              Recibimos tu solicitud correctamente. Un asesor de <strong>{widget.marca}</strong> se pondrá en contacto contigo en breve.
            </div>
            {waUrl && (
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  marginTop: 6, width: "100%", padding: "11px 16px", borderRadius: 10,
                  background: "#16A34A", color: "#FFFFFF", fontWeight: 700, fontSize: 13.5,
                  textDecoration: "none", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, boxSizing: "border-box"
                }}
              >
                <Ico k="phone" size={14} /> Continuar ahora por WhatsApp
              </a>
            )}
          </div>
        ) : (
          <form onSubmit={enviar} style={{ padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
            {temas.length > 0 && (
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: "#52525B", marginBottom: 6 }}>¿Qué te interesa?</div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {temas.map((tp, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setTema(tema === tp ? "" : tp)}
                      style={{
                        padding: "5px 10px", borderRadius: 99, fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
                        background: tema === tp ? accent : "#F4F4F5",
                        color: tema === tp ? "#FFFFFF" : "#18181B",
                        border: `1px solid ${tema === tp ? accent : "#E4E4E7"}`
                      }}
                    >
                      {tp}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#52525B", marginBottom: 4 }}>Tu nombre *</div>
              <input value={nombre} onChange={e => setNombre(e.target.value)} required placeholder="Ej. Carlos Pérez" style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid #D4D4D8", fontSize: 14, boxSizing: "border-box" }} />
            </div>

            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#52525B", marginBottom: 4 }}>Tu WhatsApp / Teléfono *</div>
              <input value={telefono} onChange={e => setTelefono(e.target.value)} required placeholder="+593 99 123 4567" style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid #D4D4D8", fontSize: 14, boxSizing: "border-box" }} />
            </div>

            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#52525B", marginBottom: 4 }}>Correo electrónico (opcional)</div>
              <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="tu@correo.com" style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid #D4D4D8", fontSize: 14, boxSizing: "border-box" }} />
            </div>

            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#52525B", marginBottom: 4 }}>Cuéntanos brevemente qué necesitas</div>
              <textarea value={mensaje} onChange={e => setMensaje(e.target.value)} rows={3} placeholder="Escribe tu consulta..." style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid #D4D4D8", fontSize: 14, fontFamily: "inherit", resize: "vertical", boxSizing: "border-box" }} />
            </div>

            <button
              type="submit"
              disabled={sending}
              style={{
                padding: "12px 16px", borderRadius: 10, border: "none",
                background: sending ? "#71717A" : accent, color: "#FFFFFF",
                fontSize: 14, fontWeight: 700, cursor: sending ? "not-allowed" : "pointer", fontFamily: "inherit"
              }}
            >
              {sending ? "Enviando..." : (widget.texto_boton || "Enviar consulta")}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

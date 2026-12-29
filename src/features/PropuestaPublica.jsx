import { useState, useEffect, useRef } from "react";
import { money, fdate, uuid } from "../utils";
import { Ico } from "../components/ui";
import { sb } from "../hooks/useSupaState";
import { Toaster } from "sileo";
import { sileo as toast } from "../utils/sileo";
import { downloadProposalPdf } from "../utils/proposalPdf";

/**
 * Vista Pública de Propuesta / Cotización Interactiva (#/propuesta/{token})
 * El cliente la abre desde WhatsApp en su celular o PC, revisa los precios,
 * firma con el dedo o mouse y al aceptar mueve el Lead automáticamente a GANADO.
 */
export function PropuestaPublica({ token }) {
  const [row, setRow] = useState(null);
  const [quote, setQuote] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [signerName, setSignerName] = useState("");
  const [hasStroke, setHasStroke] = useState(false);
  const canvasRef = useRef(null);

  useEffect(() => {
    const cargar = async () => {
      if (!token) { setLoading(false); return; }
      setLoading(true);
      try {
        const slug = `prop-${token}`;
        const { data } = await sb
          .from("landing_pages")
          .select("*")
          .or(`slug.eq.${slug},id.eq.${token}`)
          .limit(1);
        const found = data?.[0] || null;
        if (found) {
          setRow(found);
          const q = { ...(found.config || {}), id: found.id, org_id: found.org_id || found.config?.org_id || found.config?.__org_id };
          setQuote(q);
          setSignerName(q.firmado_por || q.cliente_nombre || "");
        }
      } catch (e) {
        console.error("Error cargando propuesta:", e);
      } finally {
        setLoading(false);
      }
    };
    cargar();
  }, [token]);

  // Canvas de firma (mouse + touch para celular)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !quote || quote.estado === "aceptada") return;
    const ctx = canvas.getContext("2d");
    let drawing = false;

    const getPos = (e) => {
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      const src = e.touches ? e.touches[0] : e;
      return {
        x: (src.clientX - rect.left) * scaleX,
        y: (src.clientY - rect.top) * scaleY
      };
    };

    const start = (e) => {
      e.preventDefault();
      drawing = true;
      const { x, y } = getPos(e);
      ctx.beginPath();
      ctx.moveTo(x, y);
    };
    const move = (e) => {
      if (!drawing) return;
      e.preventDefault();
      setHasStroke(true);
      const { x, y } = getPos(e);
      ctx.lineWidth = 2.6;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#111111";
      ctx.lineTo(x, y);
      ctx.stroke();
    };
    const end = () => {
      drawing = false;
      ctx.beginPath();
    };

    canvas.addEventListener("mousedown", start);
    canvas.addEventListener("mousemove", move);
    window.addEventListener("mouseup", end);
    canvas.addEventListener("touchstart", start, { passive: false });
    canvas.addEventListener("touchmove", move, { passive: false });
    canvas.addEventListener("touchend", end);

    return () => {
      canvas.removeEventListener("mousedown", start);
      canvas.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", end);
      canvas.removeEventListener("touchstart", start);
      canvas.removeEventListener("touchmove", move);
      canvas.removeEventListener("touchend", end);
    };
  }, [quote?.estado, loading]);

  const limpiarFirma = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  };

  const aceptarYFirmar = async () => {
    if (!signerName.trim()) return toast.error("Por favor escribe tu nombre completo.");
    if (!hasStroke) return toast.error("Por favor dibuja tu firma en el recuadro.");
    if (!row || !quote) return;

    setSaving(true);
    try {
      const firmaImg = canvasRef.current.toDataURL("image/png");
      const fechaFirma = new Date().toISOString();
      const updatedQuote = {
        ...quote,
        estado: "aceptada",
        firmado_por: signerName.trim(),
        firma_img: firmaImg,
        fecha_firma: fechaFirma
      };

      // 1. Guardar aceptación y firma en la propuesta
      const { error: qErr } = await sb
        .from("landing_pages")
        .update({
          config: { ...(row.config || {}), ...updatedQuote, __type: "quote" }
        })
        .eq("id", row.id);
      if (qErr) throw qErr;

      // 2. Mover automáticamente el Lead / Deal vinculado a la etapa GANADO
      if (quote.deal_id) {
        try {
          const { data: deals } = await sb.from("deals").select("*").eq("id", quote.deal_id).limit(1);
          const deal = deals?.[0];
          if (deal) {
            const { data: pls } = await sb.from("pipelines").select("*").eq("id", deal.pipeline_id).limit(1);
            const pl = pls?.[0];
            const etapas = Array.isArray(pl?.etapas) ? pl.etapas : [];
            const etGanado = etapas.find(e => e.es_ganado)
              || etapas.find(e => /ganad|cerrad|exito|éxito/i.test(String(e.nombre || "")))
              || etapas[etapas.length - 1];
            if (etGanado?.id) {
              await sb.from("deals").update({
                etapa_id: etGanado.id,
                prob: 100,
                ...(quote.total > 0 ? { valor: quote.total } : {})
              }).eq("id", deal.id);
            }
          }
        } catch (dealErr) {
          console.warn("No se pudo mover el deal automáticamente:", dealErr);
        }
      }

      // 3. Crear notificación en tiempo real para el ejecutivo (dispara sonido bonito en su PC/celular)
      try {
        await sb.from("notificaciones").insert({
          id: uuid(),
          org_id: quote.org_id || row.org_id,
          usuario_id: quote.vendedor_id || null,
          titulo: `🎉 ¡Propuesta Aceptada! ${quote.numero}`,
          mensaje: `${signerName.trim()} firmó la propuesta por ${money(quote.total)}. El lead pasó automáticamente a Ganado.`,
          tipo: "success",
          url: "pipeline",
          leida: false,
          creado: fechaFirma
        });
      } catch (_) {}

      setQuote(updatedQuote);
      toast.success("¡Propuesta aceptada y firmada correctamente!");
    } catch (e) {
      toast.error("No se pudo registrar la firma: " + (e.message || "Error de conexión"));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#FAFAFA", color: "#111", fontFamily: "Inter, system-ui, sans-serif" }}>
        Cargando propuesta...
      </div>
    );
  }

  if (!quote) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "#FAFAFA", color: "#111", padding: 24, textAlign: "center", fontFamily: "Inter, system-ui, sans-serif" }}>
        <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 6 }}>Propuesta no encontrada</div>
        <div style={{ fontSize: 13.5, color: "#6B7280" }}>Verifica que el enlace compartido esté completo o solicita uno nuevo a tu asesor.</div>
      </div>
    );
  }

  const aceptada = quote.estado === "aceptada";

  return (
    <div className="proposal-print-page" style={{ height: "100dvh", overflowY: "auto", WebkitOverflowScrolling: "touch", background: "#F1F5F9", padding: "28px 14px 56px", fontFamily: "Inter, system-ui, -apple-system, sans-serif", color: "#0F172A" }}>
      <div className="no-print"><Toaster position="top-center" theme="dark" /></div>
      <div className="proposal-print-card" style={{ maxWidth: 780, margin: "0 auto", background: "#FFFFFF", borderRadius: 8, border: "1px solid #CBD5E1", borderTop: "4px solid #0F172A", boxShadow: "0 12px 36px rgba(15,23,42,0.07)", overflow: "hidden" }}>
        {/* MEMBRETE FORMAL CORPORATIVO */}
        <div style={{ padding: "24px 28px 20px", borderBottom: "1.5px solid #0F172A", display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 16 }}>
          <div>
            <img
              src="/brand/logo-dark.png"
              alt={quote.empresa_emisora || "Ensing"}
              onError={(e) => { e.currentTarget.style.display = "none"; }}
              style={{ height: 34, width: "auto", objectFit: "contain", display: "block", marginBottom: 7 }}
            />
            <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: ".05em", textTransform: "uppercase", color: "#0F172A" }}>
              {quote.empresa_emisora || "Ensing"}
            </div>
            {quote.deal_titulo && (
              <div style={{ fontSize: 12.5, color: "#64748B", marginTop: 2 }}>{quote.deal_titulo}</div>
            )}
          </div>
          <div style={{ textAlign: "right", display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 3 }}>
            <div style={{ fontSize: 15, fontWeight: 800, letterSpacing: ".03em", color: "#0F172A" }}>PROPUESTA COMERCIAL</div>
            <div style={{ fontSize: 13, fontWeight: 700, color: "#334155", fontVariantNumeric: "tabular-nums" }}>N.º {quote.numero}</div>
            <div style={{ fontSize: 11.5, color: "#64748B" }}>Fecha: {fdate(quote.fecha)} · Vigencia: {quote.validez_dias || 15} días</div>
            <button
              type="button"
              className="no-print"
              onClick={() => downloadProposalPdf(quote)}
              style={{ marginTop: 6, padding: "5px 11px", borderRadius: 5, border: "1px solid #CBD5E1", background: "#F8FAFC", color: "#0F172A", fontSize: 11.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", display: "inline-flex", alignItems: "center", gap: 5 }}
            >
              <Ico k="download" size={12} /> Descargar PDF
            </button>
          </div>
        </div>

        {/* CUERPO */}
        <div style={{ padding: "24px 28px", display: "flex", flexDirection: "column", gap: 20 }}>
          {/* DATOS CLIENTE */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14, padding: "14px 16px", background: "#F8FAFC", border: "1px solid #E2E8F0" }}>
            <div>
              <div style={{ fontSize: 10, fontWeight: 700, color: "#64748B", textTransform: "uppercase", letterSpacing: ".05em" }}>Preparado para</div>
              <div style={{ fontSize: 14, fontWeight: 700, marginTop: 3, color: "#0F172A" }}>{quote.cliente_nombre || "Cliente"}</div>
              {quote.cliente_email && <div style={{ fontSize: 12, color: "#475569", marginTop: 1 }}>{quote.cliente_email}</div>}
            </div>
            <div>
              <div style={{ fontSize: 10, fontWeight: 700, color: "#64748B", textTransform: "uppercase", letterSpacing: ".05em" }}>Asesor comercial</div>
              <div style={{ fontSize: 14, fontWeight: 700, marginTop: 3, color: "#0F172A" }}>{quote.vendedor_nombre || "Ejecutivo"}</div>
              <div style={{ fontSize: 11.5, color: aceptada ? "#065F46" : "#64748B", fontWeight: 600, marginTop: 1 }}>
                {aceptada ? "Estado: Aceptada y firmada" : "Estado: Propuesta vigente"}
              </div>
            </div>
          </div>

          {/* TABLA DE ÍTEMS */}
          <div style={{ overflowX: "auto", border: "1px solid #CBD5E1" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ background: "#0F172A", color: "#FFFFFF" }}>
                  <th style={{ textAlign: "left", padding: "10px 14px", fontSize: 10.5, textTransform: "uppercase", letterSpacing: ".04em" }}>Descripción</th>
                  <th style={{ textAlign: "center", padding: "10px 10px", fontSize: 10.5, textTransform: "uppercase", letterSpacing: ".04em" }}>Cant.</th>
                  <th style={{ textAlign: "right", padding: "10px 12px", fontSize: 10.5, textTransform: "uppercase", letterSpacing: ".04em" }}>Precio Unit.</th>
                  <th style={{ textAlign: "right", padding: "10px 14px", fontSize: 10.5, textTransform: "uppercase", letterSpacing: ".04em" }}>Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {(quote.items || []).map((it, idx) => (
                  <tr key={idx} style={{ borderBottom: idx < quote.items.length - 1 ? "1px solid #E2E8F0" : "none" }}>
                    <td style={{ padding: "12px 14px", fontWeight: 600, color: "#0F172A" }}>{it.desc}</td>
                    <td style={{ padding: "12px 10px", textAlign: "center", color: "#475569" }}>{it.qty}</td>
                    <td style={{ padding: "12px 12px", textAlign: "right", color: "#475569", fontVariantNumeric: "tabular-nums" }}>{money(it.precio)}</td>
                    <td style={{ padding: "12px 14px", textAlign: "right", fontWeight: 700, color: "#0F172A", fontVariantNumeric: "tabular-nums" }}>{money(Number(it.qty) * Number(it.precio))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* TOTALES */}
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <div style={{ minWidth: 240, display: "flex", flexDirection: "column", gap: 6, fontSize: 13 }}>
              <div style={{ display: "flex", justifyContent: "space-between", color: "#52525B" }}>
                <span>Subtotal</span>
                <span>{money(quote.subtotal ?? quote.total)}</span>
              </div>
              {quote.descuento > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between", color: "#DC2626" }}>
                  <span>Descuento ({quote.descuento_pct}%)</span>
                  <span>-{money(quote.descuento)}</span>
                </div>
              )}
              {quote.impuesto > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between", color: "#52525B" }}>
                  <span>Impuesto ({quote.impuesto_pct}%)</span>
                  <span>+{money(quote.impuesto)}</span>
                </div>
              )}
              <div style={{ display: "flex", justifyContent: "space-between", paddingTop: 10, borderTop: "2px solid #111111", fontSize: 20, fontWeight: 800 }}>
                <span>Total</span>
                <span>{money(quote.total)}</span>
              </div>
            </div>
          </div>

          {quote.notas && (
            <div style={{ padding: 14, background: "#FAFAFA", borderRadius: 8, border: "1px solid #E4E4E7", fontSize: 12.5, color: "#52525B", lineHeight: 1.55 }}>
              {quote.notas}
            </div>
          )}

          {/* ZONA DE ACEPTACIÓN Y FIRMA */}
          {aceptada ? (
            <div style={{ border: "1px solid #0F172A", background: "#FFFFFF", overflow: "hidden" }}>
              <div style={{ padding: "10px 16px", background: "#F8FAFC", borderBottom: "1px solid #E2E8F0", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: ".05em", textTransform: "uppercase", color: "#0F172A" }}>
                  Certificado de Aceptación y Firma Electrónica
                </span>
                <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 4, background: "#ECFDF5", color: "#065F46", border: "1px solid #A7F3D0" }}>
                  FIRMADA · VERIFICADA
                </span>
              </div>
              <div style={{ padding: "18px 20px", display: "flex", flexDirection: "column", alignItems: "center", gap: 10, textAlign: "center" }}>
                <div style={{ fontSize: 13, color: "#334155" }}>
                  Aceptada y firmada electrónicamente por <strong style={{ color: "#0F172A" }}>{quote.firmado_por || quote.cliente_nombre}</strong> el {fdate(quote.fecha_firma)}.
                </div>
                {quote.firma_img && (
                  <div style={{ marginTop: 4, padding: "10px 24px", background: "#FFFFFF", borderBottom: "1px solid #CBD5E1" }}>
                    <img src={quote.firma_img} alt="Firma registrada" style={{ maxHeight: 74, display: "block" }} />
                  </div>
                )}
                <div style={{ fontSize: 11, color: "#64748B" }}>Ref. {quote.numero}</div>
                <div className="no-print" style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center", marginTop: 6 }}>
                  <button
                    type="button"
                    onClick={() => downloadProposalPdf(quote)}
                    style={{ padding: "10px 20px", borderRadius: 6, border: "none", background: "#0F172A", color: "#FFFFFF", fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "inherit", display: "inline-flex", alignItems: "center", gap: 8 }}
                  >
                    <Ico k="download" size={14} /> Descargar PDF Firmado
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="no-print" style={{ padding: 20, borderRadius: 12, background: "#FAFAFA", border: "1px solid #E4E4E7", display: "flex", flexDirection: "column", gap: 14 }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 800 }}>Aceptar y Firmar Propuesta</div>
                <div style={{ fontSize: 12.5, color: "#71717A", marginTop: 2 }}>
                  Escribe tu nombre y dibuja tu firma con el dedo o mouse para aprobar esta cotización al instante.
                </div>
              </div>

              <div>
                <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#52525B", textTransform: "uppercase", marginBottom: 5 }}>
                  Nombre completo *
                </label>
                <input
                  value={signerName}
                  onChange={e => setSignerName(e.target.value)}
                  placeholder="Tu nombre y apellido"
                  style={{ width: "100%", height: 42, borderRadius: 8, border: "1px solid #D4D4D8", background: "#FFFFFF", padding: "0 12px", fontSize: 16, color: "#09090B", outline: "none", fontFamily: "inherit", boxSizing: "border-box" }}
                />
              </div>

              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: "#52525B", textTransform: "uppercase" }}>Firma digital *</span>
                  <button type="button" onClick={limpiarFirma} style={{ background: "none", border: "none", color: "#DC2626", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
                    Limpiar
                  </button>
                </div>
                <div style={{ border: "1.5px dashed #A1A1AA", borderRadius: 10, background: "#FFFFFF", overflow: "hidden", touchAction: "none" }}>
                  <canvas
                    ref={canvasRef}
                    width={680}
                    height={170}
                    style={{ width: "100%", height: 155, display: "block", cursor: "crosshair" }}
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={saving}
                onClick={aceptarYFirmar}
                style={{
                  width: "100%",
                  height: 48,
                  borderRadius: 10,
                  border: "none",
                  background: "#111111",
                  color: "#FFFFFF",
                  fontSize: 15,
                  fontWeight: 800,
                  cursor: saving ? "not-allowed" : "pointer",
                  opacity: saving ? 0.65 : 1,
                  fontFamily: "inherit"
                }}
              >
                {saving ? "Registrando aprobación..." : `✓ Aceptar y Firmar Propuesta (${money(quote.total)})`}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

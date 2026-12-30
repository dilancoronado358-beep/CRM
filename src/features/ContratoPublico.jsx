import { useState, useEffect, useRef } from "react";
import { money, fdate } from "../utils";
import { Ico } from "../components/ui";
import { sb } from "../hooks/useSupaState";
import { downloadContractPdf } from "../utils/contractPdf";
import { Toaster } from "sileo";
import { sileo } from "../utils/sileo";

/**
 * Vista Pública Formal de Contrato Corporativo con Firma Electrónica (#/contrato/{token})
 */
export function ContratoPublico({ token }) {
  const [rowData, setRowData] = useState(null);
  const [contract, setContract] = useState(null);
  const [loading, setLoading] = useState(true);
  const [signerName, setSignerName] = useState("");
  const [signerCedula, setSignerCedula] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [hasStroke, setHasStroke] = useState(false);
  const [saving, setSaving] = useState(false);
  const canvasRef = useRef(null);
  const drawingRef = useRef(false);
  const savingRef = useRef(false);

  useEffect(() => {
    const cargar = async () => {
      if (!token) { setLoading(false); return; }
      setLoading(true);
      try {
        const cleanTok = decodeURIComponent(token).split("?")[0];
        const { data } = await sb
          .from("landing_pages")
          .select("*")
          .eq("slug", `contrato-${cleanTok}`)
          .limit(1);
        const row = data?.[0];
        if (row) {
          setRowData(row);
          const cfg = { ...(row.config || {}), id: row.id, org_id: row.org_id || row.config?.org_id || row.config?.__org_id };
          setContract(cfg);
          setSignerName(cfg.cliente_nombre || "");
          setSignerCedula(cfg.cliente_cedula || "");
        }
      } catch (e) {
        console.error("Error cargando contrato:", e);
      } finally {
        setLoading(false);
      }
    };
    cargar();
  }, [token]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx.strokeStyle = "#0F172A";
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const getPos = (e) => {
      const rect = canvas.getBoundingClientRect();
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      return {
        x: ((clientX - rect.left) / rect.width) * canvas.width,
        y: ((clientY - rect.top) / rect.height) * canvas.height
      };
    };

    const start = (e) => {
      e.preventDefault();
      drawingRef.current = true;
      const p = getPos(e);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      setHasStroke(true);
    };
    const move = (e) => {
      if (!drawingRef.current) return;
      e.preventDefault();
      const p = getPos(e);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    };
    const end = () => { drawingRef.current = false; };

    canvas.addEventListener("mousedown", start);
    canvas.addEventListener("mousemove", move);
    window.addEventListener("mouseup", end);
    canvas.addEventListener("touchstart", start, { passive: false });
    canvas.addEventListener("touchmove", move, { passive: false });
    window.addEventListener("touchend", end);
    return () => {
      canvas.removeEventListener("mousedown", start);
      canvas.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", end);
      canvas.removeEventListener("touchstart", start);
      canvas.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", end);
    };
  }, [contract?.estado]);

  const limpiarFirma = () => {
    const c = canvasRef.current;
    if (!c) return;
    c.getContext("2d").clearRect(0, 0, c.width, c.height);
    setHasStroke(false);
  };

  const suscribirContrato = async () => {
    if (savingRef.current) return;
    if (!signerName.trim()) return sileo.error("Ingresa tu nombre completo.");
    if (!signerCedula.trim()) return sileo.error("Ingresa tu número de Cédula o RUC.");
    if (!accepted) return sileo.error("Debes confirmar la lectura y aceptación de las cláusulas.");
    if (!hasStroke) return sileo.error("Dibuja tu firma en el recuadro para continuar.");
    if (!rowData || !contract) return;

    savingRef.current = true;
    setSaving(true);
    try {
      const firmaImg = canvasRef.current.toDataURL("image/png");
      const fechaFirma = new Date().toISOString();
      const updated = {
        ...contract,
        estado: "firmado",
        firmado_por: signerName.trim(),
        firmado_cedula: signerCedula.trim(),
        firma_img: firmaImg,
        fecha_firma: fechaFirma
      };

      const { error } = await sb
        .from("landing_pages")
        .update({
          contenido: { estado: "firmado", numero: contract.numero || "" },
          config: { ...(rowData.config || {}), ...updated, __type: "legal_contract" }
        })
        .eq("id", rowData.id);
      if (error) throw error;

      if (contract.org_id) {
        try {
          await sb.from("notificaciones").insert({
            id: "not_" + Math.random().toString(36).slice(2, 11),
            org_id: contract.org_id,
            titulo: `Contrato Firmado: ${contract.numero}`,
            mensaje: `${signerName.trim()} (CI/RUC ${signerCedula.trim()}) firmó electrónicamente "${contract.titulo}".`,
            tipo: "success",
            url: "contratos",
            leida: false,
            creado: fechaFirma
          });
        } catch (_) {}
      }

      setContract(updated);
      setRowData(prev => ({ ...prev, config: { ...(prev?.config || {}), ...updated } }));
      sileo.success("Contrato firmado electrónicamente");
    } catch (e) {
      sileo.error("No se pudo registrar la firma. Intenta nuevamente.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#F1F5F9", color: "#475569", fontFamily: "Inter, system-ui, sans-serif" }}>
        Cargando contrato corporativo...
      </div>
    );
  }

  if (!contract) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "#F1F5F9", color: "#0F172A", padding: 24, textAlign: "center", fontFamily: "Inter, system-ui, sans-serif" }}>
        <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 6 }}>Contrato no encontrado</div>
        <div style={{ fontSize: 13.5, color: "#64748B" }}>Verifica que el enlace compartido esté completo o solicita uno nuevo a tu asesor.</div>
      </div>
    );
  }

  const firmado = contract.estado === "firmado";
  const emisor = contract.empresa_emisora || "Ensing";

  return (
    <div style={{ height: "100dvh", overflowY: "auto", WebkitOverflowScrolling: "touch", background: "#F1F5F9", padding: "28px 14px 56px", fontFamily: "Inter, system-ui, -apple-system, sans-serif", color: "#0F172A" }}>
      <Toaster position="top-center" theme="dark" />
      <div style={{ maxWidth: 800, margin: "0 auto", background: "#FFFFFF", borderRadius: 8, border: "1px solid #CBD5E1", borderTop: "4px solid #0F172A", boxShadow: "0 12px 36px rgba(15,23,42,0.07)", overflow: "hidden" }}>

        {/* MEMBRETE FORMAL */}
        <div style={{ padding: "24px 28px 20px", borderBottom: "1.5px solid #0F172A", display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 14 }}>
          <div>
            <img
              src="/brand/logo-dark.png"
              alt={emisor}
              onError={e => { e.currentTarget.style.display = "none"; }}
              style={{ height: 34, width: "auto", objectFit: "contain", display: "block", marginBottom: 7 }}
            />
            <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: ".05em", textTransform: "uppercase", color: "#0F172A" }}>{emisor}</div>
            {contract.emisor_ruc && <div style={{ fontSize: 11, color: "#64748B" }}>CI/RUC: {contract.emisor_ruc}</div>}
          </div>

          <div style={{ textAlign: "right", display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 3 }}>
            <div style={{ fontSize: 13.5, fontWeight: 800, letterSpacing: ".03em" }}>INSTRUMENTO CONTRACTUAL</div>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: "#334155", fontVariantNumeric: "tabular-nums" }}>N.º {contract.numero}</div>
            <div style={{ fontSize: 11.5, color: "#64748B" }}>Emisión: {fdate(contract.fecha_emision || contract.creado)}</div>
            <button
              type="button"
              onClick={() => downloadContractPdf(contract, emisor)}
              style={{ marginTop: 6, padding: "5px 12px", borderRadius: 5, border: "1px solid #CBD5E1", background: "#F8FAFC", color: "#0F172A", fontSize: 11.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", display: "inline-flex", alignItems: "center", gap: 5 }}
            >
              <Ico k="download" size={12} /> Descargar PDF
            </button>
          </div>
        </div>

        {/* CUERPO DEL CONTRATO */}
        <div style={{ padding: "26px 28px", display: "flex", flexDirection: "column", gap: 20 }}>
          <h1 style={{ margin: 0, textAlign: "center", fontSize: 16.5, fontWeight: 800, letterSpacing: ".02em", textTransform: "uppercase", color: "#0F172A" }}>
            {contract.titulo}
          </h1>

          {/* PARTES */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14, padding: "14px 16px", background: "#F8FAFC", border: "1px solid #E2E8F0" }}>
            <div>
              <div style={{ fontSize: 10, fontWeight: 700, color: "#64748B", textTransform: "uppercase", letterSpacing: ".05em" }}>El Prestador / Emisor</div>
              <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 2 }}>{contract.emisor_representante || emisor}</div>
              <div style={{ fontSize: 11.5, color: "#475569" }}>{emisor}{contract.emisor_ruc ? ` · CI/RUC ${contract.emisor_ruc}` : ""}</div>
            </div>
            <div>
              <div style={{ fontSize: 10, fontWeight: 700, color: "#64748B", textTransform: "uppercase", letterSpacing: ".05em" }}>El Cliente / Contratante</div>
              <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 2 }}>{contract.cliente_nombre}</div>
              <div style={{ fontSize: 11.5, color: "#475569" }}>
                {[contract.cliente_empresa, contract.cliente_cedula ? `CI/RUC ${contract.cliente_cedula}` : "", Number(contract.monto) > 0 ? money(contract.monto) : ""].filter(Boolean).join(" · ")}
              </div>
            </div>
          </div>

          {/* CLÁUSULAS */}
          <div style={{ fontSize: 13.5, color: "#1E293B", lineHeight: 1.72, whiteSpace: "pre-wrap", textAlign: "justify" }}>
            {contract.cuerpo_texto}
          </div>

          {/* SECCIÓN DE FIRMA */}
          {firmado ? (
            <div style={{ border: "1px solid #0F172A", background: "#FFFFFF" }}>
              <div style={{ padding: "10px 16px", background: "#F8FAFC", borderBottom: "1px solid #E2E8F0", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: ".05em", textTransform: "uppercase" }}>Constancia de Firma Electrónica</span>
                <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 4, background: "#ECFDF5", color: "#065F46", border: "1px solid #A7F3D0" }}>
                  FIRMADO · VERIFICADO
                </span>
              </div>
              <div style={{ padding: "20px 22px", display: "flex", flexDirection: "column", alignItems: "center", gap: 10, textAlign: "center" }}>
                <div style={{ fontSize: 13, color: "#334155" }}>
                  Suscrito electrónicamente por <strong style={{ color: "#0F172A" }}>{contract.firmado_por}</strong> (CI/RUC {contract.firmado_cedula}) el {fdate(contract.fecha_firma)}.
                </div>
                {contract.firma_img && (
                  <div style={{ padding: "8px 24px", borderBottom: "1px solid #CBD5E1" }}>
                    <img src={contract.firma_img} alt="Firma electrónica" style={{ maxHeight: 76, display: "block" }} />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => downloadContractPdf(contract, emisor)}
                  style={{ marginTop: 8, padding: "10px 22px", borderRadius: 6, border: "none", background: "#0F172A", color: "#FFFFFF", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", display: "inline-flex", alignItems: "center", gap: 8 }}
                >
                  <Ico k="download" size={14} /> Descargar Contrato Firmado (PDF)
                </button>
              </div>
            </div>
          ) : (
            <div style={{ padding: 20, background: "#F8FAFC", border: "1px solid #CBD5E1", borderRadius: 6, display: "flex", flexDirection: "column", gap: 14 }}>
              <div>
                <div style={{ fontSize: 14.5, fontWeight: 800 }}>Suscripción y Firma Electrónica</div>
                <div style={{ fontSize: 12.5, color: "#64748B", marginTop: 2 }}>Complete sus datos de identificación y trace su firma en el recuadro inferior.</div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
                <div>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: "#475569", textTransform: "uppercase", marginBottom: 4 }}>Nombre completo del firmante *</div>
                  <input value={signerName} onChange={e => setSignerName(e.target.value)} style={{ width: "100%", height: 38, padding: "0 11px", borderRadius: 5, border: "1px solid #CBD5E1", fontSize: 13.5, boxSizing: "border-box" }} />
                </div>
                <div>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: "#475569", textTransform: "uppercase", marginBottom: 4 }}>Cédula / RUC *</div>
                  <input value={signerCedula} onChange={e => setSignerCedula(e.target.value)} placeholder="Ej. 1005058241" style={{ width: "100%", height: 38, padding: "0 11px", borderRadius: 5, border: "1px solid #CBD5E1", fontSize: 13.5, boxSizing: "border-box" }} />
                </div>
              </div>

              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 5 }}>
                  <span style={{ fontSize: 10.5, fontWeight: 700, color: "#475569", textTransform: "uppercase" }}>Firma manuscrita digital *</span>
                  <button type="button" onClick={limpiarFirma} style={{ background: "none", border: "none", color: "#991B1B", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
                    Limpiar recuadro
                  </button>
                </div>
                <div style={{ border: "1px dashed #94A3B8", borderRadius: 6, background: "#FFFFFF", overflow: "hidden", touchAction: "none" }}>
                  <canvas ref={canvasRef} width={720} height={170} style={{ width: "100%", height: 150, display: "block", cursor: "crosshair" }} />
                </div>
              </div>

              <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 12.5, color: "#334155", cursor: "pointer" }}>
                <input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} style={{ marginTop: 3 }} />
                <span>Declaro haber leído y aceptado íntegramente todas las cláusulas del presente instrumento contractual.</span>
              </label>

              <button
                type="button"
                disabled={saving}
                onClick={suscribirContrato}
                style={{
                  width: "100%", height: 44, borderRadius: 6, border: "none",
                  background: saving ? "#94A3B8" : "#0F172A", color: "#FFFFFF",
                  fontSize: 13.5, fontWeight: 700, cursor: saving ? "not-allowed" : "pointer", fontFamily: "inherit"
                }}
              >
                {saving ? "Registrando firma..." : "Firmar y Aceptar Contrato"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

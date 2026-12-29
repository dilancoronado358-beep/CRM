import { useState, useEffect, useRef } from "react";
import { money, fdate } from "../utils";
import { Ico } from "../components/ui";
import { sb } from "../hooks/useSupaState";
import { downloadPaymentReceiptPdf } from "../utils/paymentReceiptPdf";
import { Toaster } from "sileo";
import { sileo } from "../utils/sileo";

export const DEFAULT_BANK_DETAILS = {
  banco: "BANCO PICHINCHA",
  tipo_cuenta: "CUENTA AHORROS",
  numero_cuenta: "2204508310",
  cedula: "1005058241",
  titular: "DILAN CORONADO",
  link_pago_extra: "",
  instrucciones: "Realiza tu transferencia o depósito a la cuenta indicada y sube la foto o PDF del comprobante para emitir tu recibo oficial."
};

export const buildCobroLink = (token) => {
  if (typeof window === "undefined") return `#/cobro/${token}`;
  return `${window.location.origin}${window.location.pathname}#/cobro/${token}`;
};

const compressFileToDataUrl = (file) => new Promise((resolve, reject) => {
  const isImg = file.type.startsWith("image/");
  if (!isImg) {
    if (file.size > 1.8 * 1024 * 1024) {
      return reject(new Error("El PDF supera 1.8 MB. Comprímelo o sube una captura de pantalla."));
    }
    const reader = new FileReader();
    reader.onload = () => resolve({ dataUrl: reader.result, mime: file.type || "application/pdf" });
    reader.onerror = () => reject(new Error("No se pudo leer el archivo."));
    reader.readAsDataURL(file);
    return;
  }

  const reader = new FileReader();
  reader.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      const MAX = 1100;
      let w = img.width;
      let h = img.height;
      if (w > MAX || h > MAX) {
        if (w > h) { h = Math.round((h * MAX) / w); w = MAX; }
        else { w = Math.round((w * MAX) / h); h = MAX; }
      }
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      resolve({ dataUrl: canvas.toDataURL("image/jpeg", 0.78), mime: "image/jpeg" });
    };
    img.onerror = () => resolve({ dataUrl: ev.target.result, mime: file.type });
    img.src = ev.target.result;
  };
  reader.onerror = () => reject(new Error("No se pudo leer la imagen."));
  reader.readAsDataURL(file);
});

/**
 * Vista Pública Unificada de Enlace de Cobro (#/cobro/{token})
 */
export function CobroPublico({ token }) {
  const [rowData, setRowData] = useState(null);
  const [cobro, setCobro] = useState(null);
  const [loading, setLoading] = useState(true);
  const [referencia, setReferencia] = useState("");
  const [nota, setNota] = useState("");
  const [preview, setPreview] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [showReplaceForm, setShowReplaceForm] = useState(false);
  const [zoomImg, setZoomImg] = useState(null);
  const fileRef = useRef(null);
  const scrollContainerRef = useRef(null);

  useEffect(() => {
    const cargar = async () => {
      if (!token) { setLoading(false); return; }
      setLoading(true);
      try {
        const cleanTok = decodeURIComponent(token).split("?")[0];
        const { data } = await sb
          .from("landing_pages")
          .select("*")
          .eq("slug", `cobro-${cleanTok}`)
          .limit(1);
        const row = data?.[0];
        if (row) {
          setRowData(row);
          setCobro({ ...(row.config || {}), id: row.id, org_id: row.org_id || row.config?.org_id || row.config?.__org_id });
        }
      } catch (e) {
        console.error("Error cargando enlace de cobro:", e);
      } finally {
        setLoading(false);
      }
    };
    cargar();
  }, [token]);

  const copyText = async (val, label) => {
    try {
      await navigator.clipboard.writeText(val);
      sileo.success(`${label} copiado`);
    } catch (_) {
      window.prompt(`Copia ${label}:`, val);
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await compressFileToDataUrl(file);
      setPreview({ dataUrl: res.dataUrl, name: file.name, mime: res.mime });
    } catch (err) {
      sileo.error(err.message || "Error al procesar el archivo.");
    }
    e.target.value = "";
  };

  const enviarComprobante = async () => {
    if (!preview?.dataUrl || !cobro || !rowData) {
      return sileo.error("Adjunta primero la foto o PDF de tu comprobante.");
    }
    setSubmitting(true);
    try {
      const fechaSubida = new Date().toISOString();
      const updatedCfg = {
        ...(rowData.config || {}),
        ...cobro,
        __type: "payment_link",
        estado: "comprobante_subido",
        comprobante_data: preview.dataUrl,
        comprobante_nombre: preview.name,
        comprobante_mime: preview.mime,
        comprobante_referencia: referencia.trim(),
        comprobante_nota: nota.trim(),
        comprobante_fecha: fechaSubida,
        motivo_rechazo: ""
      };

      const { error } = await sb
        .from("landing_pages")
        .update({
          contenido: { monto: Number(cobro.monto) || 0, estado: "comprobante_subido" },
          config: updatedCfg
        })
        .eq("id", rowData.id);

      if (error) throw error;

      if (cobro.org_id) {
        try {
          await sb.from("notificaciones").insert({
            id: "not_" + Math.random().toString(36).slice(2, 11),
            org_id: cobro.org_id,
            titulo: `Comprobante recibido: ${cobro.cliente_nombre}`,
            mensaje: `${cobro.cliente_nombre} subió comprobante por ${money(cobro.monto)} (${cobro.concepto})${referencia.trim() ? ` · Ref: ${referencia.trim()}` : ""}.`,
            tipo: "success",
            url: "portal_clientes",
            leida: false,
            creado: fechaSubida
          });
        } catch (_) {}
      }

      setCobro(updatedCfg);
      setRowData(prev => ({ ...prev, config: updatedCfg }));
      setPreview(null);
      setReferencia("");
      setNota("");
      setShowReplaceForm(false);
      sileo.success("¡Comprobante enviado correctamente!");
      try {
        scrollContainerRef.current?.scrollTo({ top: 0, behavior: "smooth" });
      } catch (_) {}
    } catch (e) {
      console.error("Error enviando comprobante:", e);
      sileo.error("No se pudo subir el comprobante. Intenta de nuevo.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#F4F4F5", color: "#52525B", fontSize: 13.5, fontFamily: "Inter, system-ui, sans-serif" }}>
        Cargando orden de cobro...
      </div>
    );
  }

  if (!cobro || cobro.estado === "cancelado") {
    return (
      <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "#F4F4F5", color: "#111", padding: 24, textAlign: "center", fontFamily: "Inter, system-ui, sans-serif" }}>
        <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 6 }}>Enlace de cobro no disponible</div>
        <div style={{ fontSize: 13.5, color: "#6B7280" }}>Solicita a tu asesor un nuevo enlace de pago actualizado.</div>
      </div>
    );
  }

  const bank = { ...DEFAULT_BANK_DETAILS, ...(cobro.datos_bancarios || {}) };
  const aprobado = cobro.estado === "aprobado";
  const enRevision = cobro.estado === "comprobante_subido";
  const rechazado = cobro.estado === "rechazado";
  const receiptNumber = `REC-${String(cobro.token || cobro.id).slice(-6).toUpperCase()}`;
  const emisor = cobro.empresa_emisora || "Ensing";

  const copyAllBankText = () => {
    const txt = [
      `Banco: ${bank.banco}`,
      `Tipo: ${bank.tipo_cuenta}`,
      `N° Cuenta: ${bank.numero_cuenta}`,
      `Cédula/RUC: ${bank.cedula}`,
      `Titular: ${bank.titular}`,
      `Monto: ${money(cobro.monto)}`,
      `Concepto: ${cobro.concepto}`
    ].join("\n");
    copyText(txt, "Todos los datos bancarios");
  };

  const handleDownloadPdf = () => {
    downloadPaymentReceiptPdf({
      empresa: emisor,
      numero: receiptNumber,
      fecha: cobro.fecha_aprobacion || new Date().toISOString().slice(0, 10),
      clienteNombre: cobro.cliente_nombre,
      clienteEmail: cobro.cliente_email,
      clienteTelefono: cobro.cliente_telefono,
      concepto: cobro.concepto,
      monto: Number(cobro.monto) || 0,
      metodoPago: `Transferencia / Depósito (${bank.banco})`,
      notas: cobro.comprobante_referencia ? `Referencia bancaria: ${cobro.comprobante_referencia}` : "Pago verificado en línea.",
      recibidoPor: cobro.aprobado_por || bank.titular
    });
  };

  const statusPill = aprobado
    ? { label: "✓ Pago Aprobado", bg: "#16A34A", color: "#FFFFFF" }
    : enRevision
      ? { label: "● En verificación", bg: "#D97706", color: "#FFFFFF" }
      : rechazado
        ? { label: "Comprobante observado", bg: "#DC2626", color: "#FFFFFF" }
        : { label: "Pendiente de pago", bg: "rgba(255,255,255,0.14)", color: "#FFFFFF" };

  return (
    <div
      ref={scrollContainerRef}
      style={{
        height: "100dvh",
        overflowY: "auto",
        WebkitOverflowScrolling: "touch",
        background: "#F4F4F5",
        padding: "28px 14px 56px",
        fontFamily: "Inter, system-ui, -apple-system, sans-serif",
        color: "#09090B"
      }}
    >
      <Toaster position="top-center" theme="dark" />

      {/* TARJETA ÚNICA UNIFICADA DE COBRO / RECIBO */}
      <div
        style={{
          maxWidth: 560,
          margin: "0 auto",
          background: "#FFFFFF",
          borderRadius: 20,
          border: "1px solid #E4E4E7",
          boxShadow: "0 20px 50px rgba(9,9,11,0.08)",
          overflow: "hidden"
        }}
      >
        {/* CABECERA NEGRO MATE INTEGRADA */}
        <div style={{ background: "#09090B", color: "#FFFFFF", padding: "24px 26px 22px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "rgba(255,255,255,0.68)" }}>
              {emisor} · {aprobado ? "Recibo de Pago" : "Orden de Cobro"}
            </span>
            <span style={{ fontSize: 11, fontWeight: 700, padding: "4px 11px", borderRadius: 99, background: statusPill.bg, color: statusPill.color }}>
              {statusPill.label}
            </span>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginTop: 18, flexWrap: "wrap", gap: 12 }}>
            <div>
              <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: ".05em", color: "rgba(255,255,255,0.58)" }}>
                {aprobado ? "Total Pagado" : "Total a Pagar"}
              </div>
              <div style={{ fontSize: 34, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.1, marginTop: 3, fontVariantNumeric: "tabular-nums" }}>
                {money(cobro.monto)}
              </div>
            </div>
            {(aprobado ? cobro.fecha_aprobacion : cobro.fecha_vencimiento) && (
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: ".05em", color: "rgba(255,255,255,0.58)" }}>
                  {aprobado ? "Fecha de Pago" : "Vencimiento"}
                </div>
                <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 2 }}>
                  {fdate(aprobado ? cobro.fecha_aprobacion : cobro.fecha_vencimiento)}
                </div>
              </div>
            )}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12, marginTop: 18, paddingTop: 16, borderTop: "1px solid rgba(255,255,255,0.12)" }}>
            <div>
              <div style={{ fontSize: 10, textTransform: "uppercase", letterSpacing: ".06em", color: "rgba(255,255,255,0.55)" }}>Cliente</div>
              <div style={{ fontSize: 14, fontWeight: 700, marginTop: 2 }}>{cobro.cliente_nombre}</div>
            </div>
            <div>
              <div style={{ fontSize: 10, textTransform: "uppercase", letterSpacing: ".06em", color: "rgba(255,255,255,0.55)" }}>Concepto</div>
              <div style={{ fontSize: 14, fontWeight: 700, marginTop: 2 }}>{cobro.concepto}</div>
            </div>
          </div>
        </div>

        {/* CUERPO BLANCO UNIFICADO */}
        <div style={{ padding: "24px 26px 26px", display: "flex", flexDirection: "column", gap: 20 }}>

          {/* ═══ ESTADO 1: PAGO APROBADO (COMPROBANTE EJECUTIVO) ═══ */}
          {aprobado && (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <div style={{ width: 46, height: 46, borderRadius: 12, background: "#ECFDF5", border: "1px solid #A7F3D0", color: "#16A34A", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <Ico k="check" size={24} />
                </div>
                <div>
                  <div style={{ fontSize: 17, fontWeight: 800, color: "#09090B", letterSpacing: "-0.01em" }}>
                    Pago confirmado y verificado
                  </div>
                  <div style={{ fontSize: 13, color: "#52525B", marginTop: 2 }}>
                    Tu transacción fue aprobada por <strong>{emisor}</strong>. Ya puedes descargar tu comprobante oficial.
                  </div>
                </div>
              </div>

              {/* TABLA DE DETALLES DEL RECIBO */}
              <div style={{ borderRadius: 12, border: "1px solid #E4E4E7", background: "#FAFAFA", overflow: "hidden" }}>
                {[
                  ["N° de Recibo", receiptNumber, true],
                  ["Método de pago", `Transferencia · ${bank.banco}`, false],
                  ...(cobro.comprobante_referencia ? [["N° Referencia bancaria", cobro.comprobante_referencia, true]] : []),
                  ...(cobro.comprobante_nota ? [["Observación", cobro.comprobante_nota, false]] : []),
                  ["Fecha de aprobación", fdate(cobro.fecha_aprobacion || new Date().toISOString().slice(0, 10)), false],
                  ["Estado", "Verificado y liquidado", false, "#16A34A"]
                ].map(([label, val, mono, accentColor], idx, arr) => (
                  <div
                    key={label}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 12,
                      padding: "11px 14px",
                      borderBottom: idx < arr.length - 1 ? "1px solid #E4E4E7" : "none",
                      fontSize: 13
                    }}
                  >
                    <span style={{ color: "#71717A", fontWeight: 500 }}>{label}</span>
                    <span style={{ color: accentColor || "#09090B", fontWeight: 700, textAlign: "right", fontVariantNumeric: mono ? "tabular-nums" : undefined }}>
                      {val}
                    </span>
                  </div>
                ))}
              </div>

              {/* BOTONES DE ACCIÓN */}
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  style={{
                    width: "100%",
                    height: 46,
                    borderRadius: 11,
                    border: "none",
                    background: "#09090B",
                    color: "#FFFFFF",
                    fontSize: 14,
                    fontWeight: 700,
                    cursor: "pointer",
                    fontFamily: "inherit",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8
                  }}
                >
                  <Ico k="download" size={15} /> Descargar Recibo Oficial en PDF
                </button>

                {cobro.comprobante_data && String(cobro.comprobante_mime || "").startsWith("image/") && (
                  <button
                    type="button"
                    onClick={() => setZoomImg(cobro.comprobante_data)}
                    style={{
                      width: "100%",
                      height: 38,
                      borderRadius: 10,
                      border: "1px solid #E4E4E7",
                      background: "#FFFFFF",
                      color: "#3F3F46",
                      fontSize: 12.5,
                      fontWeight: 600,
                      cursor: "pointer",
                      fontFamily: "inherit",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 7
                    }}
                  >
                    <Ico k="eye" size={13} /> Ver comprobante bancario adjunto
                  </button>
                )}
              </div>

              <div style={{ textAlign: "center", fontSize: 11.5, color: "#A1A1AA", paddingTop: 4 }}>
                Documento verificado y emitido electrónicamente por {emisor}
              </div>
            </>
          )}

          {/* ═══ ESTADO 2: COMPROBANTE EN VERIFICACIÓN ═══ */}
          {enRevision && (
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
                {[
                  { num: "✓", label: "Enviado", done: true },
                  { num: "2", label: "Validando", active: true },
                  { num: "3", label: "Recibo PDF", pending: true }
                ].map((st, idx) => (
                  <div
                    key={idx}
                    style={{
                      padding: "9px 8px", borderRadius: 10, textAlign: "center",
                      background: st.done ? "#ECFDF5" : st.active ? "#09090B" : "#FAFAFA",
                      border: `1px solid ${st.done ? "#A7F3D0" : st.active ? "#09090B" : "#E4E4E7"}`,
                      color: st.done ? "#166534" : st.active ? "#FFFFFF" : "#A1A1AA"
                    }}
                  >
                    <div style={{ fontSize: 11, fontWeight: 800 }}>{st.num}</div>
                    <div style={{ fontSize: 11, fontWeight: 700, marginTop: 2 }}>{st.label}</div>
                  </div>
                ))}
              </div>

              <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap", padding: 14, borderRadius: 12, background: "#FAFAFA", border: "1px solid #E4E4E7" }}>
                {cobro.comprobante_data && String(cobro.comprobante_mime || "").startsWith("image/") && (
                  <div
                    onClick={() => setZoomImg(cobro.comprobante_data)}
                    style={{
                      width: 88, height: 116, borderRadius: 9, border: "1px solid #E4E4E7",
                      background: "#FFFFFF", overflow: "hidden", cursor: "zoom-in", flexShrink: 0,
                      position: "relative"
                    }}
                  >
                    <img src={cobro.comprobante_data} alt="Comprobante enviado" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    <span style={{ position: "absolute", bottom: 5, left: "50%", transform: "translateX(-50%)", background: "rgba(9,9,11,0.8)", color: "#FFFFFF", fontSize: 9.5, fontWeight: 700, padding: "2px 7px", borderRadius: 99, whiteSpace: "nowrap" }}>
                      Ampliar
                    </span>
                  </div>
                )}

                <div style={{ flex: 1, minWidth: 200, display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ fontSize: 15.5, fontWeight: 800, color: "#09090B" }}>
                    Comprobante recibido
                  </div>
                  <div style={{ fontSize: 13, color: "#52525B", lineHeight: 1.5 }}>
                    Estamos validando tu depósito. Apenas sea aprobado, aquí mismo aparecerá tu botón de <strong>Recibo Oficial PDF</strong>.
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 2 }}>
                    {cobro.comprobante_referencia && (
                      <span style={{ fontSize: 11.5, fontWeight: 700, padding: "3px 9px", borderRadius: 6, background: "#FFFFFF", border: "1px solid #E4E4E7", color: "#18181B" }}>
                        Ref: {cobro.comprobante_referencia}
                      </span>
                    )}
                    {cobro.comprobante_nota && (
                      <span style={{ fontSize: 11.5, fontWeight: 600, padding: "3px 9px", borderRadius: 6, background: "#FFFFFF", border: "1px solid #E4E4E7", color: "#52525B" }}>
                        {cobro.comprobante_nota}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div style={{ textAlign: "center" }}>
                <button
                  type="button"
                  onClick={() => setShowReplaceForm(v => !v)}
                  style={{ background: "none", border: "none", color: "#71717A", fontSize: 12, fontWeight: 600, cursor: "pointer", textDecoration: "underline", fontFamily: "inherit" }}
                >
                  {showReplaceForm ? "Ocultar datos bancarios y formulario" : "¿Subiste un archivo incorrecto? Reemplazar comprobante"}
                </button>
              </div>
            </div>
          )}

          {/* AVISO DE RECHAZO */}
          {rechazado && (
            <div style={{ background: "#FEF2F2", border: "1px solid #FECACA", borderRadius: 11, padding: "12px 14px", color: "#991B1B", fontSize: 13, lineHeight: 1.5 }}>
              <strong>Comprobante observado:</strong> {cobro.motivo_rechazo || "No se pudo validar el depósito. Sube una nueva foto más clara."}
            </div>
          )}

          {/* ═══ ESTADO 3: PENDIENTE / REEMPLAZAR (DATOS BANCARIOS + SUBIR COMPROBANTE) ═══ */}
          {!aprobado && (!enRevision || showReplaceForm) && (
            <>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                  <div>
                    <div style={{ fontSize: 10.5, fontWeight: 700, color: "#71717A", textTransform: "uppercase", letterSpacing: ".06em" }}>Transferencia o Depósito</div>
                    <div style={{ fontSize: 16, fontWeight: 800, marginTop: 1 }}>{bank.banco}</div>
                  </div>
                  <button
                    type="button"
                    onClick={copyAllBankText}
                    style={{ padding: "6px 12px", borderRadius: 8, border: "1px solid #D4D4D8", background: "#FAFAFA", color: "#111111", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", display: "inline-flex", alignItems: "center", gap: 6 }}
                  >
                    <Ico k="copy" size={12} /> Copiar todo
                  </button>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 9 }}>
                  <div style={{ padding: "10px 12px", borderRadius: 10, background: "#FAFAFA", border: "1px solid #E4E4E7" }}>
                    <div style={{ fontSize: 10, fontWeight: 700, color: "#71717A", textTransform: "uppercase" }}>Tipo de Cuenta</div>
                    <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 2 }}>{bank.tipo_cuenta}</div>
                  </div>

                  <div style={{ padding: "10px 12px", borderRadius: 10, background: "#FAFAFA", border: "1px solid #E4E4E7", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 10, fontWeight: 700, color: "#71717A", textTransform: "uppercase" }}>N° de Cuenta</div>
                      <div style={{ fontSize: 14, fontWeight: 800, marginTop: 2, fontVariantNumeric: "tabular-nums" }}>{bank.numero_cuenta}</div>
                    </div>
                    <button type="button" onClick={() => copyText(bank.numero_cuenta, "Número de cuenta")} style={{ padding: "5px 9px", borderRadius: 6, border: "1px solid #D4D4D8", background: "#FFFFFF", cursor: "pointer", fontSize: 11, fontWeight: 700, flexShrink: 0 }}>
                      Copiar
                    </button>
                  </div>

                  <div style={{ padding: "10px 12px", borderRadius: 10, background: "#FAFAFA", border: "1px solid #E4E4E7" }}>
                    <div style={{ fontSize: 10, fontWeight: 700, color: "#71717A", textTransform: "uppercase" }}>Titular</div>
                    <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 2 }}>{bank.titular}</div>
                  </div>

                  <div style={{ padding: "10px 12px", borderRadius: 10, background: "#FAFAFA", border: "1px solid #E4E4E7", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 10, fontWeight: 700, color: "#71717A", textTransform: "uppercase" }}>Cédula / RUC</div>
                      <div style={{ fontSize: 14, fontWeight: 800, marginTop: 2, fontVariantNumeric: "tabular-nums" }}>{bank.cedula}</div>
                    </div>
                    <button type="button" onClick={() => copyText(bank.cedula, "Cédula / RUC")} style={{ padding: "5px 9px", borderRadius: 6, border: "1px solid #D4D4D8", background: "#FFFFFF", cursor: "pointer", fontSize: 11, fontWeight: 700, flexShrink: 0 }}>
                      Copiar
                    </button>
                  </div>
                </div>

                {bank.link_pago_extra && (
                  <a
                    href={bank.link_pago_extra}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      padding: "11px 16px", borderRadius: 10, background: "#09090B", color: "#FFFFFF",
                      fontWeight: 700, fontSize: 13, textDecoration: "none", textAlign: "center",
                      display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8
                    }}
                  >
                    <Ico k="credit-card" size={14} /> Pagar en línea con Tarjeta / Link Directo
                  </a>
                )}
              </div>

              <div style={{ height: 1, background: "#E4E4E7" }} />

              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div>
                  <div style={{ fontSize: 14.5, fontWeight: 800 }}>
                    {enRevision ? "Subir nuevo comprobante" : "Subir Comprobante de Pago"}
                  </div>
                  <div style={{ fontSize: 12.5, color: "#71717A", marginTop: 2 }}>{bank.instrucciones}</div>
                </div>

                <div
                  onClick={() => fileRef.current?.click()}
                  style={{
                    border: "1.5px dashed #D4D4D8", borderRadius: 12, padding: "20px 14px", textAlign: "center",
                    cursor: "pointer", background: "#FAFAFA"
                  }}
                >
                  <input ref={fileRef} type="file" accept="image/*,.pdf" hidden onChange={handleFileChange} />
                  {preview ? (
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
                      {preview.mime.startsWith("image/") ? (
                        <img src={preview.dataUrl} alt="Vista previa" style={{ maxHeight: 190, maxWidth: "100%", borderRadius: 8, border: "1px solid #E4E4E7" }} />
                      ) : (
                        <div style={{ padding: "9px 14px", borderRadius: 8, background: "#09090B", color: "#FFFFFF", fontSize: 12.5, fontWeight: 700 }}>
                          PDF listo para enviar
                        </div>
                      )}
                      <span style={{ fontSize: 12, color: "#52525B", fontWeight: 600 }}>Toca aquí para cambiar el archivo</span>
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 5, color: "#52525B" }}>
                      <Ico k="upload" size={22} />
                      <div style={{ fontSize: 13.5, fontWeight: 700, color: "#09090B" }}>Seleccionar foto o PDF del comprobante</div>
                      <div style={{ fontSize: 11.5 }}>JPG, PNG o PDF</div>
                    </div>
                  )}
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: "#52525B", marginBottom: 4 }}>N° Comprobante / Referencia</div>
                    <input
                      value={referencia}
                      onChange={e => setReferencia(e.target.value)}
                      placeholder="Ej. 4829103"
                      style={{ width: "100%", padding: "9px 11px", borderRadius: 8, border: "1px solid #D4D4D8", fontSize: 13.5, boxSizing: "border-box" }}
                    />
                  </div>
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: "#52525B", marginBottom: 4 }}>Nota opcional</div>
                    <input
                      value={nota}
                      onChange={e => setNota(e.target.value)}
                      placeholder="Ej. Transferencia Banco Pichincha"
                      style={{ width: "100%", padding: "9px 11px", borderRadius: 8, border: "1px solid #D4D4D8", fontSize: 13.5, boxSizing: "border-box" }}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={enviarComprobante}
                  disabled={submitting || !preview}
                  style={{
                    width: "100%",
                    height: 44,
                    borderRadius: 11,
                    border: "none",
                    background: (!preview || submitting) ? "#A1A1AA" : "#09090B",
                    color: "#FFFFFF",
                    fontSize: 14,
                    fontWeight: 700,
                    cursor: (!preview || submitting) ? "not-allowed" : "pointer",
                    fontFamily: "inherit"
                  }}
                >
                  {submitting ? "Enviando comprobante..." : "Enviar Comprobante de Pago"}
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* LIGHTBOX ZOOM */}
      {zoomImg && (
        <div
          onClick={() => setZoomImg(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(9,9,11,0.88)", zIndex: 99999, display: "flex", alignItems: "center", justifyContent: "center", padding: 20, cursor: "zoom-out" }}
        >
          <img src={zoomImg} alt="Comprobante ampliado" style={{ maxWidth: "92vw", maxHeight: "90vh", objectFit: "contain", borderRadius: 10 }} />
        </div>
      )}
    </div>
  );
}

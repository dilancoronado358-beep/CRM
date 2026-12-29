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
  instrucciones: "Realiza la transferencia o depósito a la cuenta indicada y sube aquí la foto o PDF de tu comprobante para validar tu pago y emitir tu recibo oficial."
};

export const buildCobroLink = (token) => {
  if (typeof window === "undefined") return `#/cobro/${token}`;
  return `${window.location.origin}${window.location.pathname}#/cobro/${token}`;
};

// Comprimir imágenes grandes en navegador para guardar el comprobante rápido y liviano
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
 * Vista Pública de Enlace de Cobro (#/cobro/{token})
 * Permite copiar los datos bancarios en 1 clic, subir el comprobante de depósito/transferencia
 * y descargar el Recibo Oficial PDF apenas el pago es aprobado.
 */
export function CobroPublico({ token }) {
  const [rowData, setRowData] = useState(null);
  const [cobro, setCobro] = useState(null);
  const [loading, setLoading] = useState(true);
  const [referencia, setReferencia] = useState("");
  const [nota, setNota] = useState("");
  const [preview, setPreview] = useState(null); // { dataUrl, name, mime }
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

      // Notificación urgente al CRM (envuelta en try/catch porque PostgrestBuilder no tiene .catch)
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
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#F4F4F5", color: "#111", fontFamily: "Inter, system-ui, sans-serif" }}>
        Cargando enlace de pago...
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

  return (
    <div ref={scrollContainerRef} style={{ height: "100dvh", overflowY: "auto", WebkitOverflowScrolling: "touch", background: "#F4F4F5", padding: "24px 14px 56px", fontFamily: "Inter, system-ui, -apple-system, sans-serif", color: "#09090B" }}>
      <Toaster position="top-center" theme="dark" />
      <div style={{ maxWidth: 620, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 }}>

        {/* CABECERA CORPORATIVA */}
        <div style={{ background: "#111111", color: "#FFFFFF", borderRadius: 16, padding: "24px 22px", boxShadow: "0 12px 32px rgba(15,23,42,0.12)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", opacity: 0.7 }}>
              {cobro.empresa_emisora || "Ensing"} · Orden de Cobro
            </span>
            <span style={{
              fontSize: 11, fontWeight: 700, padding: "3px 10px", borderRadius: 99,
              background: aprobado ? "#16A34A" : enRevision ? "#D97706" : rechazado ? "#DC2626" : "rgba(255,255,255,0.14)",
              color: "#FFFFFF"
            }}>
              {aprobado ? "✓ Pago Aprobado" : enRevision ? "En revisión" : rechazado ? "Comprobante rechazado" : "Pendiente de pago"}
            </span>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10, marginTop: 16 }}>
            <div>
              <div style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: ".05em", opacity: 0.6 }}>Cliente</div>
              <div style={{ fontSize: 15, fontWeight: 700, marginTop: 2 }}>{cobro.cliente_nombre}</div>
            </div>
            <div>
              <div style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: ".05em", opacity: 0.6 }}>Concepto</div>
              <div style={{ fontSize: 15, fontWeight: 700, marginTop: 2 }}>{cobro.concepto}</div>
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginTop: 16, paddingTop: 14, borderTop: "1px solid rgba(255,255,255,0.14)", flexWrap: "wrap", gap: 10 }}>
            <div>
              <div style={{ fontSize: 10.5, textTransform: "uppercase", opacity: 0.65 }}>Total a Pagar</div>
              <div style={{ fontSize: 32, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.1 }}>{money(cobro.monto)}</div>
            </div>
            {cobro.fecha_vencimiento && (
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 10.5, textTransform: "uppercase", opacity: 0.65 }}>Vencimiento</div>
                <div style={{ fontSize: 13.5, fontWeight: 700 }}>{fdate(cobro.fecha_vencimiento)}</div>
              </div>
            )}
          </div>
        </div>

        {/* ESTADO APROBADO */}
        {aprobado && (
          <div style={{ background: "#F0FDF4", border: "1px solid #86EFAC", borderRadius: 14, padding: "22px 20px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
            <div style={{ width: 46, height: 46, borderRadius: "50%", background: "#16A34A", color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Ico k="check" size={24} />
            </div>
            <div style={{ fontSize: 18, fontWeight: 800, color: "#166534" }}>¡Pago Confirmado y Aprobado!</div>
            <div style={{ fontSize: 13, color: "#15803D" }}>
              Gracias {cobro.cliente_nombre}. Tu pago por <strong>{money(cobro.monto)}</strong> fue verificado correctamente.
            </div>
            <button
              type="button"
              onClick={() => downloadPaymentReceiptPdf({
                empresa: cobro.empresa_emisora || "Ensing",
                numero: `REC-${String(cobro.token || cobro.id).slice(-6).toUpperCase()}`,
                fecha: cobro.fecha_aprobacion || new Date().toISOString().slice(0, 10),
                clienteNombre: cobro.cliente_nombre,
                clienteEmail: cobro.cliente_email,
                clienteTelefono: cobro.cliente_telefono,
                concepto: cobro.concepto,
                monto: Number(cobro.monto) || 0,
                metodoPago: `Transferencia / Depósito (${bank.banco})`,
                notas: cobro.comprobante_referencia ? `Referencia bancaria: ${cobro.comprobante_referencia}` : "Pago verificado en línea.",
                recibidoPor: cobro.aprobado_por || bank.titular
              })}
              style={{
                marginTop: 4, padding: "10px 18px", borderRadius: 10, border: "none",
                background: "#111111", color: "#FFFFFF", fontSize: 13, fontWeight: 700,
                cursor: "pointer", fontFamily: "inherit", display: "inline-flex", alignItems: "center", gap: 7
              }}
            >
              <Ico k="download" size={14} /> Descargar Recibo Oficial PDF
            </button>
          </div>
        )}

        {/* ESTADO EN REVISIÓN — TARJETA LIMPIA EJECUTIVA */}
        {enRevision && (
          <div style={{ background: "#FFFFFF", border: "1px solid #E4E4E7", borderRadius: 16, padding: "22px 22px", boxShadow: "0 4px 18px rgba(15,23,42,0.04)", display: "flex", flexDirection: "column", gap: 18 }}>
            {/* PASOS DE ESTADO */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
              {[
                { num: "✓", label: "Comprobante enviado", done: true },
                { num: "2", label: "Validando pago", active: true },
                { num: "3", label: "Recibo Oficial PDF", pending: true }
              ].map((st, idx) => (
                <div
                  key={idx}
                  style={{
                    padding: "9px 10px", borderRadius: 10, textAlign: "center",
                    background: st.done ? "#F0FDF4" : st.active ? "#111111" : "#FAFAFA",
                    border: `1px solid ${st.done ? "#BBF7D0" : st.active ? "#111111" : "#E4E4E7"}`,
                    color: st.done ? "#166534" : st.active ? "#FFFFFF" : "#A1A1AA"
                  }}
                >
                  <div style={{ fontSize: 11, fontWeight: 800 }}>{st.num}</div>
                  <div style={{ fontSize: 11, fontWeight: 700, marginTop: 2 }}>{st.label}</div>
                </div>
              ))}
            </div>

            {/* RESUMEN + MINIATURA COMPACTA AL COSTADO */}
            <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
              {cobro.comprobante_data && String(cobro.comprobante_mime || "").startsWith("image/") && (
                <div
                  onClick={() => setZoomImg(cobro.comprobante_data)}
                  style={{
                    width: 104, height: 136, borderRadius: 10, border: "1px solid #E4E4E7",
                    background: "#FAFAFA", overflow: "hidden", cursor: "zoom-in", flexShrink: 0,
                    position: "relative", display: "flex", alignItems: "center", justifyContent: "center"
                  }}
                >
                  <img src={cobro.comprobante_data} alt="Comprobante enviado" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                  <span style={{ position: "absolute", bottom: 6, left: "50%", transform: "translateX(-50%)", background: "rgba(9,9,11,0.78)", color: "#FFFFFF", fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 99, whiteSpace: "nowrap" }}>
                    Ver foto
                  </span>
                </div>
              )}

              <div style={{ flex: 1, minWidth: 210, display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "inline-flex", alignItems: "center", gap: 6, width: "fit-content", padding: "3px 10px", borderRadius: 99, background: "#FEF3C7", color: "#92400E", fontSize: 11, fontWeight: 700 }}>
                  ● En verificación bancaria
                </div>
                <div style={{ fontSize: 16, fontWeight: 800, color: "#09090B" }}>
                  ¡Recibimos tu comprobante!
                </div>
                <div style={{ fontSize: 13, color: "#52525B", lineHeight: 1.55 }}>
                  Nuestro equipo está validando tu transferencia. Apenas se apruebe, podrás descargar tu <strong>Recibo Oficial PDF</strong> en esta misma página.
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
                  {cobro.comprobante_referencia && (
                    <span style={{ fontSize: 11.5, fontWeight: 700, padding: "4px 9px", borderRadius: 7, background: "#F4F4F5", color: "#18181B" }}>
                      Ref: {cobro.comprobante_referencia}
                    </span>
                  )}
                  {cobro.comprobante_nota && (
                    <span style={{ fontSize: 11.5, fontWeight: 600, padding: "4px 9px", borderRadius: 7, background: "#F4F4F5", color: "#52525B" }}>
                      {cobro.comprobante_nota}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div style={{ paddingTop: 12, borderTop: "1px solid #F4F4F5", display: "flex", justifyContent: "center" }}>
              <button
                type="button"
                onClick={() => setShowReplaceForm(v => !v)}
                style={{ background: "none", border: "none", color: "#52525B", fontSize: 12.5, fontWeight: 600, cursor: "pointer", textDecoration: "underline", fontFamily: "inherit" }}
              >
                {showReplaceForm ? "Ocultar formulario y datos bancarios" : "¿Subiste un archivo incorrecto? Reemplazar comprobante o ver datos bancarios"}
              </button>
            </div>
          </div>
        )}

        {/* AVISO DE RECHAZO */}
        {rechazado && (
          <div style={{ background: "#FEF2F2", border: "1px solid #FECACA", borderRadius: 12, padding: "14px 16px", color: "#991B1B", fontSize: 13 }}>
            <strong>Tu comprobante anterior fue observado:</strong> {cobro.motivo_rechazo || "No se pudo validar el depósito. Por favor vuelve a subir una imagen clara."}
          </div>
        )}

        {/* DATOS BANCARIOS PARA TRANSFERENCIA / DEPÓSITO (ocultos mientras está en revisión salvo que el cliente pida reemplazar) */}
        {!aprobado && (!enRevision || showReplaceForm) && (
          <div style={{ background: "#FFFFFF", borderRadius: 14, border: "1px solid #E4E4E7", padding: "20px 20px", display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: "#71717A", textTransform: "uppercase", letterSpacing: ".06em" }}>Transferencia o Depósito Bancario</div>
                <div style={{ fontSize: 16, fontWeight: 800, marginTop: 2 }}>{bank.banco}</div>
              </div>
              <button
                type="button"
                onClick={copyAllBankText}
                style={{ padding: "7px 12px", borderRadius: 8, border: "1px solid #D4D4D8", background: "#FAFAFA", color: "#111111", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <Ico k="copy" size={12} /> Copiar todo
              </button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
              <div style={{ padding: "10px 12px", borderRadius: 9, background: "#FAFAFA", border: "1px solid #E4E4E7" }}>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: "#71717A", textTransform: "uppercase" }}>Tipo de Cuenta</div>
                <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 2 }}>{bank.tipo_cuenta}</div>
              </div>

              <div style={{ padding: "10px 12px", borderRadius: 9, background: "#FAFAFA", border: "1px solid #E4E4E7", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: "#71717A", textTransform: "uppercase" }}>N° de Cuenta</div>
                  <div style={{ fontSize: 14, fontWeight: 800, marginTop: 2, fontVariantNumeric: "tabular-nums" }}>{bank.numero_cuenta}</div>
                </div>
                <button type="button" onClick={() => copyText(bank.numero_cuenta, "Número de cuenta")} style={{ padding: "5px 8px", borderRadius: 6, border: "1px solid #D4D4D8", background: "#FFFFFF", cursor: "pointer", fontSize: 11, fontWeight: 700 }}>
                  Copiar
                </button>
              </div>

              <div style={{ padding: "10px 12px", borderRadius: 9, background: "#FAFAFA", border: "1px solid #E4E4E7" }}>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: "#71717A", textTransform: "uppercase" }}>Titular</div>
                <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 2 }}>{bank.titular}</div>
              </div>

              <div style={{ padding: "10px 12px", borderRadius: 9, background: "#FAFAFA", border: "1px solid #E4E4E7", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: "#71717A", textTransform: "uppercase" }}>Cédula / RUC</div>
                  <div style={{ fontSize: 14, fontWeight: 800, marginTop: 2, fontVariantNumeric: "tabular-nums" }}>{bank.cedula}</div>
                </div>
                <button type="button" onClick={() => copyText(bank.cedula, "Cédula / RUC")} style={{ padding: "5px 8px", borderRadius: 6, border: "1px solid #D4D4D8", background: "#FFFFFF", cursor: "pointer", fontSize: 11, fontWeight: 700 }}>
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
                  padding: "11px 16px", borderRadius: 10, background: "#111111", color: "#FFFFFF",
                  fontWeight: 700, fontSize: 13, textDecoration: "none", textAlign: "center",
                  display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8
                }}
              >
                <Ico k="credit-card" size={14} /> Pagar en línea con Tarjeta / Link Directo
              </a>
            )}
          </div>
        )}

        {/* FORMULARIO PARA SUBIR COMPROBANTE */}
        {!aprobado && (!enRevision || showReplaceForm) && (
          <div style={{ background: "#FFFFFF", borderRadius: 14, border: "1px solid #E4E4E7", padding: "20px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
            <div>
              <div style={{ fontSize: 15, fontWeight: 800 }}>
                {enRevision ? "¿Deseas reemplazar el comprobante?" : "Subir Comprobante de Pago"}
              </div>
              <div style={{ fontSize: 12.5, color: "#71717A", marginTop: 2 }}>{bank.instrucciones}</div>
            </div>

            <div
              onClick={() => fileRef.current?.click()}
              style={{
                border: "2px dashed #D4D4D8", borderRadius: 12, padding: "22px 16px", textAlign: "center",
                cursor: "pointer", background: "#FAFAFA"
              }}
            >
              <input ref={fileRef} type="file" accept="image/*,.pdf" hidden onChange={handleFileChange} />
              {preview ? (
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
                  {preview.mime.startsWith("image/") ? (
                    <img src={preview.dataUrl} alt="Vista previa" style={{ maxHeight: 200, maxWidth: "100%", borderRadius: 8, border: "1px solid #E4E4E7" }} />
                  ) : (
                    <div style={{ padding: "10px 14px", borderRadius: 8, background: "#111111", color: "#FFFFFF", fontSize: 12.5, fontWeight: 700 }}>
                      PDF: {preview.name}
                    </div>
                  )}
                  <span style={{ fontSize: 12, color: "#52525B" }}>Clic aquí para cambiar el archivo ({preview.name})</span>
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, color: "#52525B" }}>
                  <Ico k="upload" size={24} />
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: "#111111" }}>Toca aquí para seleccionar foto o PDF</div>
                  <div style={{ fontSize: 11.5 }}>JPG, PNG o PDF del comprobante bancario</div>
                </div>
              )}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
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
                  placeholder="Ej. Transferencia desde Produbanco"
                  style={{ width: "100%", padding: "9px 11px", borderRadius: 8, border: "1px solid #D4D4D8", fontSize: 13.5, boxSizing: "border-box" }}
                />
              </div>
            </div>

            <button
              type="button"
              onClick={enviarComprobante}
              disabled={submitting || !preview}
              style={{
                padding: "12px 18px", borderRadius: 10, border: "none",
                background: (!preview || submitting) ? "#A1A1AA" : "#111111",
                color: "#FFFFFF", fontSize: 14, fontWeight: 700, cursor: (!preview || submitting) ? "not-allowed" : "pointer",
                fontFamily: "inherit"
              }}
            >
              {submitting ? "Enviando comprobante..." : "Enviar Comprobante de Pago"}
            </button>
          </div>
        )}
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

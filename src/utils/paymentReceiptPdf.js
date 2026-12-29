import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { money, fdate } from "../utils";
import { loadCorporateLogo, PDF_PALETTE as P } from "./pdfBrand";

const cleanText = (val) => {
  if (val == null) return "";
  return String(val)
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
};

/**
 * Genera y descarga un Comprobante / Recibo de Pago formal corporativo en PDF A4.
 */
export async function downloadPaymentReceiptPdf({
  empresa = "Ensing",
  numero = "",
  fecha = new Date().toISOString(),
  clienteNombre = "Cliente",
  clienteEmail = "",
  clienteTelefono = "",
  concepto = "Pago de servicio",
  monto = 0,
  metodoPago = "Transferencia bancaria",
  items = null,
  notas = "",
  recibidoPor = ""
} = {}) {
  const logo = await loadCorporateLogo();

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  const pageW = doc.internal.pageSize.getWidth(); // 210mm
  const pageH = doc.internal.pageSize.getHeight(); // 297mm
  const marginX = 18;
  const contentW = pageW - marginX * 2; // 174mm
  const refNum = cleanText(numero || `REC-${Math.floor(10000 + Math.random() * 89999)}`);
  const emp = cleanText(empresa || "Ensing");
  const fechaStr = cleanText(fdate(fecha));
  const montoNum = Number(monto) || 0;

  // 1. BANDA SUPERIOR FINA CORPORATIVA (estilo membrete ejecutivo)
  doc.setFillColor(...P.ink);
  doc.rect(0, 0, pageW, 3.2, "F");

  // 2. MEMBRETE FORMAL BLANCO (Logotipo izquierda + Datos del Documento derecha)
  let topY = 14;
  if (logo?.dataUrl) {
    const logoH = 11.5;
    const logoW = Math.min(44, logoH * (logo.ratio || 3));
    try {
      doc.addImage(logo.dataUrl, "PNG", marginX, topY, logoW, logoH, undefined, "FAST");
    } catch (_) {}
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...P.ink);
    doc.text(emp.toUpperCase(), marginX, topY + logoH + 5);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...P.muted);
    doc.text("Departamento de Facturación y Cobranzas", marginX, topY + logoH + 9.2);
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.setTextColor(...P.ink);
    doc.text(emp.toUpperCase(), marginX, topY + 8);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...P.muted);
    doc.text("Departamento de Facturación y Cobranzas", marginX, topY + 13.5);
  }

  // Derecha: Tipo de Documento, Número, Fecha y Sello Formal
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13.5);
  doc.setTextColor(...P.ink);
  doc.text("COMPROBANTE DE PAGO", pageW - marginX, topY + 4.5, { align: "right" });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...P.inkSoft);
  doc.text(`N.º ${refNum}`, pageW - marginX, topY + 10.5, { align: "right" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...P.muted);
  doc.text(`Fecha de emisión: ${fechaStr}`, pageW - marginX, topY + 15.5, { align: "right" });

  // Sello rectangular sobrio de estado (sin pastilla neón)
  const badgeW = 36;
  const badgeX = pageW - marginX - badgeW;
  const badgeY = topY + 18.5;
  doc.setFillColor(...P.emeraldBg);
  doc.setDrawColor(...P.emeraldBorder);
  doc.setLineWidth(0.35);
  doc.rect(badgeX, badgeY, badgeW, 6.2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.4);
  doc.setTextColor(...P.emerald);
  doc.text("PAGADO · VERIFICADO", badgeX + badgeW / 2, badgeY + 4.2, { align: "center" });

  // Línea divisoria principal
  let y = 45;
  doc.setDrawColor(...P.ink);
  doc.setLineWidth(0.5);
  doc.line(marginX, y, pageW - marginX, y);

  // 3. BLOQUE ESTRUCTURADO DE PARTES Y TRANSACCIÓN (2 columnas con divisoria fina)
  y += 6;
  const colW = (contentW - 8) / 2;
  const rightColX = marginX + colW + 8;

  doc.setFillColor(...P.surface);
  doc.setDrawColor(...P.borderSoft);
  doc.setLineWidth(0.3);
  doc.rect(marginX, y, contentW, 27, "FD");
  doc.setDrawColor(...P.border);
  doc.line(marginX + colW + 4, y + 3.5, marginX + colW + 4, y + 23.5);

  // Columna Izquierda: Cliente
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(...P.muted);
  doc.text("RECIBIDO DE / CLIENTE", marginX + 5, y + 6.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.8);
  doc.setTextColor(...P.ink);
  const clientLines = doc.splitTextToSize(cleanText(clienteNombre), colW - 8);
  doc.text(clientLines.slice(0, 2), marginX + 5, y + 12.5);

  const clientSub = [cleanText(clienteEmail), cleanText(clienteTelefono)].filter(Boolean).join("  |  ");
  if (clientSub) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.2);
    doc.setTextColor(...P.inkSoft);
    doc.text(doc.splitTextToSize(clientSub, colW - 8)[0] || "", marginX + 5, y + 22);
  }

  // Columna Derecha: Pago
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(...P.muted);
  doc.text("INFORMACIÓN DE LIQUIDACIÓN", rightColX + 1, y + 6.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...P.ink);
  doc.text(cleanText(metodoPago || "Transferencia bancaria"), rightColX + 1, y + 12.5);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(...P.inkSoft);
  doc.text(`Moneda: USD (Dólares Americanos)`, rightColX + 1, y + 17.8);
  if (recibidoPor) {
    doc.text(`Autorizado por: ${cleanText(recibidoPor)}`, rightColX + 1, y + 22.3);
  }

  // 4. TABLA CONTABLE FORMAL DE CONCEPTOS
  y += 35;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.2);
  doc.setTextColor(...P.ink);
  doc.text("DETALLE DEL PAGO", marginX, y);
  y += 3;

  const rows = Array.isArray(items) && items.length > 0
    ? items.map((it, idx) => {
        const qty = Number(it.cantidad || it.qty || 1);
        const unit = Number(it.precio_unitario || it.precio || 0);
        return [
          String(idx + 1).padStart(2, "0"),
          cleanText(it.descripcion || it.desc || concepto),
          String(qty),
          cleanText(money(unit)),
          cleanText(money(qty * unit))
        ];
      })
    : [["01", cleanText(concepto), "1", cleanText(money(montoNum)), cleanText(money(montoNum))]];

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    head: [["ÍTEM", "DESCRIPCIÓN DEL SERVICIO / CONCEPTO", "CANT.", "VALOR UNIT.", "IMPORTE"]],
    body: rows,
    theme: "plain",
    styles: {
      font: "helvetica",
      fontSize: 9.2,
      textColor: P.ink,
      cellPadding: { top: 4.5, right: 3.5, bottom: 4.5, left: 3.5 },
      lineColor: P.borderSoft,
      lineWidth: 0.25,
      valign: "middle"
    },
    headStyles: {
      fillColor: P.ink,
      textColor: P.white,
      fontStyle: "bold",
      fontSize: 7.4,
      cellPadding: { top: 3.8, right: 3.5, bottom: 3.8, left: 3.5 }
    },
    columnStyles: {
      0: { cellWidth: 14, halign: "center", textColor: P.muted },
      1: { cellWidth: "auto", fontStyle: "bold" },
      2: { cellWidth: 16, halign: "center", textColor: P.inkSoft },
      3: { cellWidth: 32, halign: "right", textColor: P.inkSoft },
      4: { cellWidth: 34, halign: "right", fontStyle: "bold", textColor: P.ink }
    },
    tableLineColor: P.border,
    tableLineWidth: 0.3
  });

  y = (doc.lastAutoTable?.finalY || y + 20) + 8;

  // 5. RESUMEN CONTABLE ALINEADO A LA DERECHA (Sobrio, sin cajas verdes)
  const sumW = 76;
  const sumX = pageW - marginX - sumW;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...P.inkSoft);
  doc.text("Subtotal", sumX, y);
  doc.text(cleanText(money(montoNum)), pageW - marginX, y, { align: "right" });
  y += 5.8;

  doc.text("Retenciones / Ajustes", sumX, y);
  doc.text(cleanText(money(0)), pageW - marginX, y, { align: "right" });
  y += 4.5;

  doc.setDrawColor(...P.ink);
  doc.setLineWidth(0.55);
  doc.line(sumX, y, pageW - marginX, y);
  y += 7;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...P.ink);
  doc.text("TOTAL PAGADO", sumX, y);
  doc.setFontSize(13.5);
  doc.text(cleanText(money(montoNum)), pageW - marginX, y, { align: "right" });

  doc.setDrawColor(...P.border);
  doc.setLineWidth(0.3);
  doc.line(sumX, y + 3, pageW - marginX, y + 3);

  y += 14;

  // 6. OBSERVACIONES / REFERENCIA BANCARIA (barra lateral fina formal)
  if (notas && cleanText(notas)) {
    const lines = doc.splitTextToSize(cleanText(notas), contentW - 12);
    const boxH = Math.max(15, lines.length * 4.6 + 9.5);

    doc.setFillColor(...P.surface);
    doc.setDrawColor(...P.borderSoft);
    doc.setLineWidth(0.25);
    doc.rect(marginX, y, contentW, boxH, "FD");
    doc.setFillColor(...P.ink);
    doc.rect(marginX, y, 1.4, boxH, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(...P.muted);
    doc.text("REFERENCIA Y OBSERVACIONES", marginX + 5.5, y + 5.5);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.8);
    doc.setTextColor(...P.inkSoft);
    doc.text(lines, marginX + 5.5, y + 10.5);
    y += boxH + 10;
  }

  // 7. CONSTANCIA DE CONFORMIDAD Y FIRMAS CORPORATIVAS (equilibra visualmente la hoja A4)
  const sigY = Math.max(y + 14, pageH - 54);
  if (sigY < pageH - 28) {
    const lineW = 68;

    doc.setDrawColor(...P.border);
    doc.setLineWidth(0.35);
    doc.line(marginX, sigY, marginX + lineW, sigY);
    doc.line(pageW - marginX - lineW, sigY, pageW - marginX, sigY);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...P.ink);
    doc.text(cleanText(recibidoPor || emp), marginX, sigY + 4.8);
    doc.text(cleanText(clienteNombre), pageW - marginX - lineW, sigY + 4.8);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...P.muted);
    doc.text(`Emitido y verificado por ${emp}`, marginX, sigY + 9);
    doc.text("Cliente / Titular del pago", pageW - marginX - lineW, sigY + 9);
  }

  // 8. PIE DE PÁGINA INSTITUCIONAL
  doc.setDrawColor(...P.border);
  doc.setLineWidth(0.3);
  doc.line(marginX, pageH - 18, pageW - marginX, pageH - 18);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...P.muted);
  doc.text(`Este documento constituye comprobante oficial de pago emitido electrónicamente por ${emp}.`, marginX, pageH - 13);
  doc.text(`Ref. ${refNum}  ·  Página 1 de 1`, pageW - marginX, pageH - 13, { align: "right" });

  const fileSafe = `Comprobante_${refNum.replace(/[^a-zA-Z0-9_-]/g, "")}.pdf`;
  doc.save(fileSafe);
}

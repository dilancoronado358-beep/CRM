import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { money, fdate } from "../utils";

const cleanText = (val) => {
  if (val == null) return "";
  return String(val)
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
};

/**
 * Genera y descarga un Comprobante / Recibo de Pago corporativo en PDF A4.
 */
export function downloadPaymentReceiptPdf({
  empresa = "Ensing",
  numero = "",
  fecha = new Date().toISOString(),
  clienteNombre = "Cliente",
  clienteEmail = "",
  clienteTelefono = "",
  concepto = "Pago de servicio",
  monto = 0,
  metodoPago = "Transferencia / Pago registrado",
  items = null,
  notas = "",
  recibidoPor = ""
} = {}) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 16;
  const contentW = pageW - marginX * 2;
  const refNum = cleanText(numero || `REC-${Math.floor(10000 + Math.random() * 89999)}`);
  const emp = cleanText(empresa || "Ensing");

  // 1. CABECERA CORPORATIVA OSCURA
  doc.setFillColor(17, 17, 17);
  doc.rect(0, 0, pageW, 38, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(161, 161, 170);
  doc.text("COMPROBANTE DE PAGO", marginX, 12);

  doc.setFontSize(19);
  doc.setTextColor(255, 255, 255);
  doc.text(emp, marginX, 22);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(212, 212, 216);
  doc.text(`Emitido el ${cleanText(fdate(fecha))}`, marginX, 29);

  // Derecha: Número + Sello PAGADO
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.text(refNum, pageW - marginX, 16, { align: "right" });

  doc.setFillColor(22, 163, 74); // #16A34A
  doc.roundedRect(pageW - marginX - 30, 20.5, 30, 8, 2, 2, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text("PAGADO", pageW - marginX - 15, 25.8, { align: "center" });

  // 2. TARJETA CLIENTE Y DETALLE DEL PAGO
  let y = 47;
  doc.setFillColor(250, 250, 250);
  doc.setDrawColor(228, 228, 231);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, y, contentW, 25, 2.5, 2.5, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(113, 113, 122);
  doc.text("RECIBIDO DE", marginX + 5, y + 6.5);

  doc.setFontSize(11.5);
  doc.setTextColor(9, 9, 11);
  doc.text(cleanText(clienteNombre), marginX + 5, y + 13);

  const clientSub = [cleanText(clienteEmail), cleanText(clienteTelefono)].filter(Boolean).join(" · ");
  if (clientSub) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(82, 82, 91);
    doc.text(clientSub, marginX + 5, y + 19);
  }

  const midX = marginX + contentW * 0.54;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(113, 113, 122);
  doc.text("MÉTODO DE PAGO", midX, y + 6.5);

  doc.setFontSize(10.5);
  doc.setTextColor(9, 9, 11);
  doc.text(cleanText(metodoPago || "Transferencia"), midX, y + 13);

  if (recibidoPor) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(82, 82, 91);
    doc.text(`Registrado por: ${cleanText(recibidoPor)}`, midX, y + 19);
  }

  // 3. TABLA DE CONCEPTOS
  y += 34;
  const rows = Array.isArray(items) && items.length > 0
    ? items.map(it => [
        cleanText(it.descripcion || it.desc || concepto),
        String(Number(it.cantidad || it.qty || 1)),
        cleanText(money(Number(it.precio_unitario || it.precio || 0))),
        cleanText(money((Number(it.cantidad || it.qty || 1)) * (Number(it.precio_unitario || it.precio || 0))))
      ])
    : [[cleanText(concepto), "1", cleanText(money(monto)), cleanText(money(monto))]];

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    head: [["CONCEPTO", "CANT.", "PRECIO UNIT.", "IMPORTE"]],
    body: rows,
    theme: "plain",
    styles: {
      font: "helvetica",
      fontSize: 9.5,
      textColor: [9, 9, 11],
      cellPadding: { top: 4.5, right: 4, bottom: 4.5, left: 4 },
      lineColor: [244, 244, 245],
      lineWidth: 0.25
    },
    headStyles: {
      fillColor: [244, 244, 245],
      textColor: [82, 82, 91],
      fontStyle: "bold",
      fontSize: 7.8,
      lineColor: [228, 228, 231],
      lineWidth: 0.3
    },
    columnStyles: {
      0: { cellWidth: "auto", fontStyle: "bold" },
      1: { cellWidth: 18, halign: "center" },
      2: { cellWidth: 32, halign: "right" },
      3: { cellWidth: 34, halign: "right", fontStyle: "bold" }
    },
    tableLineColor: [228, 228, 231],
    tableLineWidth: 0.3
  });

  y = (doc.lastAutoTable?.finalY || y + 20) + 10;

  // 4. BLOQUE TOTAL PAGADO
  doc.setFillColor(240, 253, 244); // #F0FDF4
  doc.setDrawColor(134, 239, 172); // #86EFAC
  doc.setLineWidth(0.4);
  doc.roundedRect(pageW - marginX - 80, y, 80, 20, 2.5, 2.5, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(22, 101, 52);
  doc.text("TOTAL PAGADO", pageW - marginX - 75, y + 7);

  doc.setFontSize(16);
  doc.setTextColor(22, 101, 52);
  doc.text(cleanText(money(monto)), pageW - marginX - 5, y + 15.5, { align: "right" });

  y += 28;

  if (notas && cleanText(notas)) {
    doc.setFillColor(250, 250, 250);
    doc.setDrawColor(228, 228, 231);
    doc.setLineWidth(0.3);
    const lines = doc.splitTextToSize(cleanText(notas), contentW - 10);
    const boxH = Math.max(15, lines.length * 4.5 + 10);
    doc.roundedRect(marginX, y, contentW, boxH, 2.5, 2.5, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(113, 113, 122);
    doc.text("OBSERVACIONES", marginX + 5, y + 5.5);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(82, 82, 91);
    doc.text(lines, marginX + 5, y + 10.5);
  }

  // PIE DE PÁGINA
  doc.setDrawColor(228, 228, 231);
  doc.setLineWidth(0.25);
  doc.line(marginX, pageH - 14, pageW - marginX, pageH - 14);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(113, 113, 122);
  doc.text(`${emp} · Comprobante de pago ${refNum} · Gracias por su confianza`, marginX, pageH - 9.5);
  doc.text("Página 1 de 1", pageW - marginX, pageH - 9.5, { align: "right" });

  const fileSafe = `Recibo_${refNum.replace(/[^a-zA-Z0-9_-]/g, "")}.pdf`;
  doc.save(fileSafe);
}

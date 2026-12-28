import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { money, fdate } from "../utils";

// Limpiar emojis o caracteres fuera de Latin-1 que Helvetica estándar de jsPDF no dibuja bien,
// manteniendo intactas tildes, eñes y signos del español (áéíóúñÁÉÍÓÚÑ¡¿°).
const safePdfText = (val) => {
  if (val == null) return "";
  return String(val)
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
};

const safePdfMultiline = (val) => {
  if (val == null) return "";
  return String(val)
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}]/gu, "")
    .trim();
};

/**
 * Genera y descarga un PDF corporativo A4 limpio y sin cortes de una propuesta/cotización,
 * incluyendo la firma digital si ya fue aceptada.
 */
export function downloadProposalPdf(quote, fallbackOrgName = "Ensing") {
  if (!quote) return;

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true
  });

  const pageW = doc.internal.pageSize.getWidth(); // 210mm
  const pageH = doc.internal.pageSize.getHeight(); // 297mm
  const marginX = 16;
  const contentW = pageW - marginX * 2; // 178mm

  const empresa = safePdfText(quote.empresa_emisora || fallbackOrgName || "Ensing");
  const numero = safePdfText(quote.numero || "COT-0001");
  const titulo = safePdfText(quote.deal_titulo || "");
  const cliente = safePdfText(quote.cliente_nombre || "Cliente");
  const clienteEmail = safePdfText(quote.cliente_email || "");
  const clienteTel = safePdfText(quote.cliente_telefono || "");
  const vendedor = safePdfText(quote.vendedor_nombre || "Ejecutivo Comercial");
  const fechaStr = safePdfText(fdate(quote.fecha || new Date().toISOString()));
  const validez = Number(quote.validez_dias) || 15;
  const aceptada = quote.estado === "aceptada";

  // 1. CABECERA OSCURA CORPORATIVA
  const headerH = titulo ? 40 : 34;
  doc.setFillColor(17, 17, 17); // #111111
  doc.rect(0, 0, pageW, headerH, "F");

  // Izquierda: Etiqueta + Empresa + Proyecto
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(161, 161, 170); // #A1A1AA
  doc.text("PROPUESTA COMERCIAL", marginX, 12);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(19);
  doc.setTextColor(255, 255, 255);
  doc.text(empresa, marginX, 21.5);

  if (titulo) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(212, 212, 216); // #D4D4D8
    const titleLines = doc.splitTextToSize(titulo, contentW * 0.62);
    doc.text(titleLines.slice(0, 2), marginX, 28.5);
  }

  // Derecha: Número + Fecha + Validez
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.setTextColor(255, 255, 255);
  doc.text(numero, pageW - marginX, 17, { align: "right" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.8);
  doc.setTextColor(212, 212, 216);
  doc.text(`Fecha: ${fechaStr}`, pageW - marginX, 23.5, { align: "right" });
  doc.setTextColor(161, 161, 170);
  doc.text(`Válida por ${validez} días`, pageW - marginX, 28.5, { align: "right" });

  // 2. TARJETA DE DATOS DEL CLIENTE Y ASESOR
  let y = headerH + 8;
  const infoCardH = clienteEmail || clienteTel ? 24 : 19;
  doc.setFillColor(250, 250, 250); // #FAFAFA
  doc.setDrawColor(228, 228, 231); // #E4E4E7
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, y, contentW, infoCardH, 2.5, 2.5, "FD");

  // Columna izquierda: Cliente
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(113, 113, 122); // #71717A
  doc.text("PREPARADO PARA", marginX + 5, y + 6.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(9, 9, 11); // #09090B
  doc.text(cliente, marginX + 5, y + 12.5);

  const clientSub = [clienteEmail, clienteTel].filter(Boolean).join(" · ");
  if (clientSub) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(82, 82, 91);
    doc.text(clientSub, marginX + 5, y + 18);
  }

  // Columna derecha: Asesor y Estado
  const midX = marginX + contentW * 0.54;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(113, 113, 122);
  doc.text("ASESOR COMERCIAL", midX, y + 6.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(9, 9, 11);
  doc.text(vendedor, midX, y + 12.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  if (aceptada) {
    doc.setTextColor(22, 163, 74); // #16A34A
    doc.text("ESTADO: ACEPTADA Y FIRMADA", midX, y + 18);
  } else {
    doc.setTextColor(113, 113, 122);
    doc.text("ESTADO: PROPUESTA VIGENTE", midX, y + 18);
  }

  // 3. TABLA DE ÍTEMS
  y += infoCardH + 8;
  const rows = (quote.items || []).map(it => {
    const qty = Number(it.qty) || 1;
    const precio = Number(it.precio) || 0;
    return [
      safePdfText(it.desc || "Servicio / Producto"),
      String(qty),
      safePdfText(money(precio)),
      safePdfText(money(qty * precio))
    ];
  });

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    head: [["DESCRIPCIÓN", "CANT.", "PRECIO UNIT.", "SUBTOTAL"]],
    body: rows.length > 0 ? rows : [["Sin ítems registrados", "-", "-", money(0)]],
    theme: "plain",
    styles: {
      font: "helvetica",
      fontSize: 9.5,
      textColor: [9, 9, 11],
      cellPadding: { top: 4.2, right: 4, bottom: 4.2, left: 4 },
      lineColor: [244, 244, 245],
      lineWidth: 0.25,
      valign: "middle"
    },
    headStyles: {
      fillColor: [244, 244, 245],
      textColor: [82, 82, 91],
      fontStyle: "bold",
      fontSize: 7.8,
      cellPadding: { top: 3.8, right: 4, bottom: 3.8, left: 4 },
      lineColor: [228, 228, 231],
      lineWidth: 0.3
    },
    columnStyles: {
      0: { cellWidth: "auto", fontStyle: "bold" },
      1: { cellWidth: 18, halign: "center", textColor: [82, 82, 91] },
      2: { cellWidth: 32, halign: "right", textColor: [82, 82, 91] },
      3: { cellWidth: 34, halign: "right", fontStyle: "bold", textColor: [9, 9, 11] }
    },
    tableLineColor: [228, 228, 231],
    tableLineWidth: 0.3
  });

  y = (doc.lastAutoTable?.finalY || y + 20) + 8;

  // 4. BLOQUE DE TOTALES (alineado a la derecha)
  if (y > pageH - 65) {
    doc.addPage();
    y = 20;
  }

  const totW = 74;
  const totX = pageW - marginX - totW;
  const subtotalVal = Number(quote.subtotal ?? quote.total ?? 0);
  const descuentoVal = Number(quote.descuento) || 0;
  const impuestoVal = Number(quote.impuesto) || 0;
  const totalVal = Number(quote.total) || 0;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(82, 82, 91);
  doc.text("Subtotal", totX, y);
  doc.text(safePdfText(money(subtotalVal)), pageW - marginX, y, { align: "right" });
  y += 5.5;

  if (descuentoVal > 0) {
    doc.setTextColor(220, 38, 38);
    doc.text(`Descuento (${quote.descuento_pct || 0}%)`, totX, y);
    doc.text(`-${safePdfText(money(descuentoVal))}`, pageW - marginX, y, { align: "right" });
    y += 5.5;
  }

  if (impuestoVal > 0) {
    doc.setTextColor(82, 82, 91);
    doc.text(`Impuesto (${quote.impuesto_pct || 0}%)`, totX, y);
    doc.text(`+${safePdfText(money(impuestoVal))}`, pageW - marginX, y, { align: "right" });
    y += 5.5;
  }

  doc.setDrawColor(17, 17, 17);
  doc.setLineWidth(0.6);
  doc.line(totX, y + 1, pageW - marginX, y + 1);
  y += 8;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(9, 9, 11);
  doc.text("Total", totX, y);
  doc.text(safePdfText(money(totalVal)), pageW - marginX, y, { align: "right" });
  y += 10;

  // 5. NOTAS Y CONDICIONES
  const notasText = safePdfMultiline(quote.notas || "");
  if (notasText) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    const noteLines = doc.splitTextToSize(notasText, contentW - 10);
    const noteBoxH = Math.max(15, noteLines.length * 4.5 + 10);

    if (y + noteBoxH > pageH - 25) {
      doc.addPage();
      y = 20;
    }

    doc.setFillColor(250, 250, 250);
    doc.setDrawColor(228, 228, 231);
    doc.setLineWidth(0.3);
    doc.roundedRect(marginX, y, contentW, noteBoxH, 2.5, 2.5, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(113, 113, 122);
    doc.text("NOTAS Y CONDICIONES", marginX + 5, y + 5.5);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(82, 82, 91);
    doc.text(noteLines, marginX + 5, y + 10.5);
    y += noteBoxH + 8;
  }

  // 6. CERTIFICADO DE ACEPTACIÓN Y FIRMA DIGITAL (siempre íntegro, sin cortes)
  if (aceptada) {
    const hasImg = Boolean(quote.firma_img && String(quote.firma_img).startsWith("data:image/"));
    const signBoxH = hasImg ? 54 : 26;

    if (y + signBoxH > pageH - 22) {
      doc.addPage();
      y = 20;
    }

    doc.setFillColor(240, 253, 244); // #F0FDF4
    doc.setDrawColor(134, 239, 172); // #86EFAC
    doc.setLineWidth(0.4);
    doc.roundedRect(marginX, y, contentW, signBoxH, 3, 3, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(22, 101, 52); // #166534
    doc.text("PROPUESTA ACEPTADA Y FIRMADA", pageW / 2, y + 8.5, { align: "center" });

    const firmante = safePdfText(quote.firmado_por || cliente);
    const fechaFirmaStr = safePdfText(fdate(quote.fecha_firma || new Date().toISOString()));
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(21, 128, 61); // #15803D
    doc.text(`Firmada electrónicamente por ${firmante} el ${fechaFirmaStr}`, pageW / 2, y + 14.5, { align: "center" });

    if (hasImg) {
      // Marco blanco centrado manteniendo proporción 4:1 del canvas (680x170 -> 88mm x 22mm)
      const frameW = 94;
      const frameH = 26;
      const frameX = (pageW - frameW) / 2;
      const frameY = y + 18.5;

      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(220, 252, 231);
      doc.setLineWidth(0.3);
      doc.roundedRect(frameX, frameY, frameW, frameH, 2, 2, "FD");

      try {
        doc.addImage(quote.firma_img, "PNG", frameX + 3, frameY + 2, frameW - 6, frameH - 4, undefined, "FAST");
      } catch (_) {}

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(21, 128, 61);
      doc.text(`Firma verificada · Ref. ${numero}`, pageW / 2, y + signBoxH - 3.5, { align: "center" });
    }
  }

  // 7. PIE DE PÁGINA DISCRETO EN TODAS LAS PÁGINAS
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(228, 228, 231);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageH - 14, pageW - marginX, pageH - 14);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.8);
    doc.setTextColor(113, 113, 122);
    doc.text(`${empresa} · Propuesta ${numero}`, marginX, pageH - 9.5);
    doc.text(`Página ${p} de ${totalPages}`, pageW - marginX, pageH - 9.5, { align: "right" });
  }

  const cleanFile = `Propuesta_${numero.replace(/[^a-zA-Z0-9_-]/g, "") || "CRM"}.pdf`;
  doc.save(cleanFile);
}

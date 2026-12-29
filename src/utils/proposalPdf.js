import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { money, fdate } from "../utils";
import { loadCorporateLogo, PDF_PALETTE as P } from "./pdfBrand";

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
 * Genera y descarga una Propuesta Comercial formal corporativa A4 con membrete, logotipo y firma electrónica.
 */
export async function downloadProposalPdf(quote, fallbackOrgName = "Ensing") {
  if (!quote) return;
  const logo = await loadCorporateLogo();

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true
  });

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 18;
  const contentW = pageW - marginX * 2;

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

  // 1. BANDA SUPERIOR FINA CORPORATIVA
  doc.setFillColor(...P.ink);
  doc.rect(0, 0, pageW, 3.2, "F");

  // 2. MEMBRETE FORMAL BLANCO
  const topY = 14;
  if (logo?.dataUrl) {
    const logoH = 11.5;
    const logoW = Math.min(44, logoH * (logo.ratio || 3));
    try {
      doc.addImage(logo.dataUrl, "PNG", marginX, topY, logoW, logoH, undefined, "FAST");
    } catch (_) {}
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...P.ink);
    doc.text(empresa.toUpperCase(), marginX, topY + logoH + 5);
    if (titulo) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.2);
      doc.setTextColor(...P.muted);
      doc.text(doc.splitTextToSize(titulo, contentW * 0.56)[0] || "", marginX, topY + logoH + 9.2);
    }
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.setTextColor(...P.ink);
    doc.text(empresa.toUpperCase(), marginX, topY + 8);
    if (titulo) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(...P.muted);
      doc.text(doc.splitTextToSize(titulo, contentW * 0.56)[0] || "", marginX, topY + 13.5);
    }
  }

  // Derecha: Título + Número + Fecha + Validez
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13.5);
  doc.setTextColor(...P.ink);
  doc.text("PROPUESTA COMERCIAL", pageW - marginX, topY + 4.5, { align: "right" });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...P.inkSoft);
  doc.text(`N.º ${numero}`, pageW - marginX, topY + 10.5, { align: "right" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.3);
  doc.setTextColor(...P.muted);
  doc.text(`Fecha: ${fechaStr}  |  Vigencia: ${validez} días`, pageW - marginX, topY + 15.5, { align: "right" });

  const badgeW = aceptada ? 38 : 34;
  const badgeX = pageW - marginX - badgeW;
  const badgeY = topY + 18.5;
  if (aceptada) {
    doc.setFillColor(...P.emeraldBg);
    doc.setDrawColor(...P.emeraldBorder);
    doc.rect(badgeX, badgeY, badgeW, 6, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(...P.emerald);
    doc.text("ACEPTADA Y FIRMADA", badgeX + badgeW / 2, badgeY + 4.1, { align: "center" });
  } else {
    doc.setFillColor(...P.surface);
    doc.setDrawColor(...P.border);
    doc.rect(badgeX, badgeY, badgeW, 6, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(...P.inkSoft);
    doc.text("PROPUESTA VIGENTE", badgeX + badgeW / 2, badgeY + 4.1, { align: "center" });
  }

  let y = 45;
  doc.setDrawColor(...P.ink);
  doc.setLineWidth(0.5);
  doc.line(marginX, y, pageW - marginX, y);

  // 3. DATOS DEL CLIENTE Y EJECUTIVO
  y += 6;
  const colW = (contentW - 8) / 2;
  const rightColX = marginX + colW + 8;

  doc.setFillColor(...P.surface);
  doc.setDrawColor(...P.borderSoft);
  doc.setLineWidth(0.3);
  doc.rect(marginX, y, contentW, 25, "FD");
  doc.setDrawColor(...P.border);
  doc.line(marginX + colW + 4, y + 3.5, marginX + colW + 4, y + 21.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(...P.muted);
  doc.text("PREPARADO PARA", marginX + 5, y + 6.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.8);
  doc.setTextColor(...P.ink);
  doc.text(doc.splitTextToSize(cliente, colW - 8)[0] || cliente, marginX + 5, y + 12.8);

  const clientSub = [clienteEmail, clienteTel].filter(Boolean).join("  |  ");
  if (clientSub) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.2);
    doc.setTextColor(...P.inkSoft);
    doc.text(doc.splitTextToSize(clientSub, colW - 8)[0] || "", marginX + 5, y + 19);
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(...P.muted);
  doc.text("ASESOR COMERCIAL", rightColX + 1, y + 6.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(...P.ink);
  doc.text(vendedor, rightColX + 1, y + 12.8);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(...P.inkSoft);
  doc.text(`Moneda: USD (Dólares Americanos)`, rightColX + 1, y + 19);

  // 4. TABLA DE ÍTEMS
  y += 33;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.2);
  doc.setTextColor(...P.ink);
  doc.text("ALCANCE Y DETALLE ECONÓMICO", marginX, y);
  y += 3;

  const rows = (quote.items || []).map((it, idx) => {
    const qty = Number(it.qty) || 1;
    const precio = Number(it.precio) || 0;
    return [
      String(idx + 1).padStart(2, "0"),
      safePdfText(it.desc || "Servicio / Producto"),
      String(qty),
      safePdfText(money(precio)),
      safePdfText(money(qty * precio))
    ];
  });

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    head: [["ÍTEM", "DESCRIPCIÓN", "CANT.", "PRECIO UNIT.", "SUBTOTAL"]],
    body: rows.length > 0 ? rows : [["01", "Sin ítems registrados", "-", "-", money(0)]],
    theme: "plain",
    styles: {
      font: "helvetica",
      fontSize: 9.2,
      textColor: P.ink,
      cellPadding: { top: 4.3, right: 3.5, bottom: 4.3, left: 3.5 },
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

  // 5. BLOQUE DE TOTALES
  if (y > pageH - 68) {
    doc.addPage();
    y = 20;
  }

  const totW = 76;
  const totX = pageW - marginX - totW;
  const subtotalVal = Number(quote.subtotal ?? quote.total ?? 0);
  const descuentoVal = Number(quote.descuento) || 0;
  const impuestoVal = Number(quote.impuesto) || 0;
  const totalVal = Number(quote.total) || 0;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.2);
  doc.setTextColor(...P.inkSoft);
  doc.text("Subtotal", totX, y);
  doc.text(safePdfText(money(subtotalVal)), pageW - marginX, y, { align: "right" });
  y += 5.5;

  if (descuentoVal > 0) {
    doc.setTextColor(...P.red);
    doc.text(`Descuento (${quote.descuento_pct || 0}%)`, totX, y);
    doc.text(`-${safePdfText(money(descuentoVal))}`, pageW - marginX, y, { align: "right" });
    y += 5.5;
  }

  if (impuestoVal > 0) {
    doc.setTextColor(...P.inkSoft);
    doc.text(`Impuesto (${quote.impuesto_pct || 0}%)`, totX, y);
    doc.text(`+${safePdfText(money(impuestoVal))}`, pageW - marginX, y, { align: "right" });
    y += 5.5;
  }

  doc.setDrawColor(...P.ink);
  doc.setLineWidth(0.55);
  doc.line(totX, y + 1, pageW - marginX, y + 1);
  y += 7.5;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(...P.ink);
  doc.text("TOTAL PROPUESTA", totX, y);
  doc.setFontSize(13.5);
  doc.text(safePdfText(money(totalVal)), pageW - marginX, y, { align: "right" });
  doc.setDrawColor(...P.border);
  doc.setLineWidth(0.3);
  doc.line(totX, y + 3, pageW - marginX, y + 3);
  y += 12;

  // 6. NOTAS Y CONDICIONES
  const notasText = safePdfMultiline(quote.notas || "");
  if (notasText) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.8);
    const noteLines = doc.splitTextToSize(notasText, contentW - 12);
    const noteBoxH = Math.max(15, noteLines.length * 4.5 + 9.5);

    if (y + noteBoxH > pageH - 28) {
      doc.addPage();
      y = 20;
    }

    doc.setFillColor(...P.surface);
    doc.setDrawColor(...P.borderSoft);
    doc.setLineWidth(0.25);
    doc.rect(marginX, y, contentW, noteBoxH, "FD");
    doc.setFillColor(...P.ink);
    doc.rect(marginX, y, 1.4, noteBoxH, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(...P.muted);
    doc.text("TÉRMINOS Y CONDICIONES", marginX + 5.5, y + 5.5);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.8);
    doc.setTextColor(...P.inkSoft);
    doc.text(noteLines, marginX + 5.5, y + 10.5);
    y += noteBoxH + 10;
  }

  // 7. CERTIFICADO FORMAL DE ACEPTACIÓN Y FIRMA ELECTRÓNICA (Sobrio y corporativo)
  if (aceptada) {
    const hasImg = Boolean(quote.firma_img && String(quote.firma_img).startsWith("data:image/"));
    const signBoxH = hasImg ? 54 : 26;

    if (y + signBoxH > pageH - 24) {
      doc.addPage();
      y = 20;
    }

    doc.setFillColor(...P.white);
    doc.setDrawColor(...P.ink);
    doc.setLineWidth(0.4);
    doc.rect(marginX, y, contentW, signBoxH, "FD");

    doc.setFillColor(...P.surface);
    doc.rect(marginX + 0.2, y + 0.2, contentW - 0.4, 8.5, "F");
    doc.setDrawColor(...P.borderSoft);
    doc.line(marginX, y + 8.7, marginX + contentW, y + 8.7);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...P.ink);
    doc.text("CERTIFICADO DE ACEPTACIÓN Y FIRMA ELECTRÓNICA", marginX + 5, y + 5.8);

    const firmante = safePdfText(quote.firmado_por || cliente);
    const fechaFirmaStr = safePdfText(fdate(quote.fecha_firma || new Date().toISOString()));
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...P.inkSoft);
    doc.text(`Aceptada por ${firmante} el ${fechaFirmaStr}`, pageW - marginX - 5, y + 5.8, { align: "right" });

    if (hasImg) {
      const frameW = 90;
      const frameH = 26;
      const frameX = (pageW - frameW) / 2;
      const frameY = y + 13;

      try {
        doc.addImage(quote.firma_img, "PNG", frameX + 2, frameY + 1, frameW - 4, frameH - 2, undefined, "FAST");
      } catch (_) {}

      doc.setDrawColor(...P.border);
      doc.setLineWidth(0.3);
      doc.line(frameX, frameY + frameH + 2, frameX + frameW, frameY + frameH + 2);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(...P.ink);
      doc.text(firmante, pageW / 2, frameY + frameH + 6.5, { align: "center" });

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.2);
      doc.setTextColor(...P.muted);
      doc.text(`Firma electrónica verificada  ·  Documento N.º ${numero}`, pageW / 2, frameY + frameH + 10.5, { align: "center" });
    } else {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.8);
      doc.setTextColor(...P.inkSoft);
      doc.text(`Aprobación registrada electrónicamente bajo la referencia ${numero}.`, marginX + 5, y + 17);
    }
  }

  // 8. PIE DE PÁGINA FORMAL EN TODAS LAS PÁGINAS
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...P.border);
    doc.setLineWidth(0.3);
    doc.line(marginX, pageH - 17, pageW - marginX, pageH - 17);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...P.muted);
    doc.text(`${empresa}  ·  Propuesta Comercial N.º ${numero}  ·  Documento confidencial`, marginX, pageH - 12);
    doc.text(`Página ${p} de ${totalPages}`, pageW - marginX, pageH - 12, { align: "right" });
  }

  const cleanFile = `Propuesta_${numero.replace(/[^a-zA-Z0-9_-]/g, "") || "CRM"}.pdf`;
  doc.save(cleanFile);
}

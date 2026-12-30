import { jsPDF } from "jspdf";
import { money, fdate } from "../utils";
import { loadCorporateLogo, PDF_PALETTE as P } from "./pdfBrand";

const cleanText = (val) => {
  if (val == null) return "";
  return String(val)
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
};

const cleanMultiline = (val) => {
  if (val == null) return "";
  return String(val)
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}]/gu, "")
    .trim();
};

/**
 * Genera y descarga un Contrato Corporativo formal multipágina en PDF A4
 * con membrete, logotipo real y bloque de firma electrónica verificada.
 */
export async function downloadContractPdf(contract, fallbackOrg = "Ensing") {
  if (!contract) return;
  const logo = await loadCorporateLogo();

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 20;
  const contentW = pageW - marginX * 2;

  const emp = cleanText(contract.empresa_emisora || fallbackOrg || "Ensing");
  const numero = cleanText(contract.numero || "CTR-0001");
  const titulo = cleanText(contract.titulo || "CONTRATO DE PRESTACIÓN DE SERVICIOS");
  const fechaStr = cleanText(fdate(contract.fecha_emision || contract.creado || new Date().toISOString()));
  const firmado = contract.estado === "firmado";

  // 1. BANDA SUPERIOR FINA CORPORATIVA
  doc.setFillColor(...P.ink);
  doc.rect(0, 0, pageW, 3.2, "F");

  // 2. MEMBRETE FORMAL
  const topY = 14;
  if (logo?.dataUrl) {
    const logoH = 11;
    const logoW = Math.min(42, logoH * (logo.ratio || 3));
    try {
      doc.addImage(logo.dataUrl, "PNG", marginX, topY, logoW, logoH, undefined, "FAST");
    } catch (_) {}
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...P.ink);
    doc.text(emp.toUpperCase(), marginX, topY + logoH + 5);
    if (contract.emisor_ruc) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...P.muted);
      doc.text(`RUC / Cédula: ${cleanText(contract.emisor_ruc)}`, marginX, topY + logoH + 9);
    }
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(17);
    doc.setTextColor(...P.ink);
    doc.text(emp.toUpperCase(), marginX, topY + 8);
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11.5);
  doc.setTextColor(...P.ink);
  doc.text("INSTRUMENTO CONTRACTUAL", pageW - marginX, topY + 4.5, { align: "right" });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...P.inkSoft);
  doc.text(`N.º ${numero}`, pageW - marginX, topY + 10, { align: "right" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(...P.muted);
  doc.text(`Fecha de emisión: ${fechaStr}`, pageW - marginX, topY + 14.8, { align: "right" });

  const badgeW = 42;
  const badgeX = pageW - marginX - badgeW;
  const badgeY = topY + 17.8;
  if (firmado) {
    doc.setFillColor(...P.emeraldBg);
    doc.setDrawColor(...P.emeraldBorder);
    doc.rect(badgeX, badgeY, badgeW, 5.8, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.9);
    doc.setTextColor(...P.emerald);
    doc.text("FIRMADO ELECTRÓNICAMENTE", badgeX + badgeW / 2, badgeY + 4, { align: "center" });
  } else {
    doc.setFillColor(...P.surface);
    doc.setDrawColor(...P.border);
    doc.rect(badgeX, badgeY, badgeW, 5.8, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.9);
    doc.setTextColor(...P.inkSoft);
    doc.text("PENDIENTE DE FIRMA", badgeX + badgeW / 2, badgeY + 4, { align: "center" });
  }

  let y = 44;
  doc.setDrawColor(...P.ink);
  doc.setLineWidth(0.5);
  doc.line(marginX, y, pageW - marginX, y);

  // 3. TÍTULO DEL CONTRATO
  y += 8;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12.5);
  doc.setTextColor(...P.ink);
  const titleLines = doc.splitTextToSize(titulo.toUpperCase(), contentW);
  doc.text(titleLines, pageW / 2, y, { align: "center" });
  y += titleLines.length * 5.5 + 4;

  // 4. PARTES CONTRATANTES (2 columnas formales)
  const colW = (contentW - 8) / 2;
  const rightX = marginX + colW + 8;

  doc.setFillColor(...P.surface);
  doc.setDrawColor(...P.borderSoft);
  doc.setLineWidth(0.3);
  doc.rect(marginX, y, contentW, 24, "FD");
  doc.setDrawColor(...P.border);
  doc.line(marginX + colW + 4, y + 3, marginX + colW + 4, y + 21);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7);
  doc.setTextColor(...P.muted);
  doc.text("EL PRESTADOR / EMISOR", marginX + 4.5, y + 6);
  doc.setFontSize(9.8);
  doc.setTextColor(...P.ink);
  doc.text(cleanText(contract.emisor_representante || emp), marginX + 4.5, y + 11.8);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...P.inkSoft);
  doc.text(`${emp}${contract.emisor_ruc ? `  ·  CI/RUC: ${cleanText(contract.emisor_ruc)}` : ""}`, marginX + 4.5, y + 17.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7);
  doc.setTextColor(...P.muted);
  doc.text("EL CLIENTE / CONTRATANTE", rightX + 0.5, y + 6);
  doc.setFontSize(9.8);
  doc.setTextColor(...P.ink);
  doc.text(cleanText(contract.cliente_nombre || "Cliente"), rightX + 0.5, y + 11.8);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...P.inkSoft);
  const cliLine = [
    contract.cliente_empresa ? cleanText(contract.cliente_empresa) : "",
    contract.cliente_cedula ? `CI/RUC: ${cleanText(contract.cliente_cedula)}` : "",
    Number(contract.monto) > 0 ? `Monto: ${cleanText(money(contract.monto))}` : ""
  ].filter(Boolean).join("  ·  ");
  doc.text(doc.splitTextToSize(cliLine || cleanText(contract.cliente_email || ""), colW - 5)[0] || "", rightX + 0.5, y + 17.5);

  y += 31;

  // 5. CLÁUSULAS DEL CONTRATO (paginación automática limpia)
  const paragraphs = cleanMultiline(contract.cuerpo_texto || "").split(/\n+/);
  const lineH = 4.6;

  const ensureSpace = (needed) => {
    if (y + needed > pageH - 24) {
      doc.addPage();
      doc.setFillColor(...P.ink);
      doc.rect(0, 0, pageW, 2.2, "F");
      y = 18;
    }
  };

  paragraphs.forEach((rawP) => {
    const p = rawP.trim();
    if (!p) {
      y += 3;
      return;
    }
    const isHeading = /^(CLÁUSULA|CLAUSULA|PRIMERA|SEGUNDA|TERCERA|CUARTA|QUINTA|SEXTA|SÉPTIMA|SEPTIMA|OCTAVA|NOVENA|DÉCIMA|DECIMA|ARTÍCULO|ARTICULO|\d+\.)/i.test(p) && p.length < 130;
    doc.setFont("helvetica", isHeading ? "bold" : "normal");
    doc.setFontSize(isHeading ? 9.4 : 9);
    doc.setTextColor(...(isHeading ? P.ink : P.inkSoft));

    const wrapped = doc.splitTextToSize(p, contentW);
    ensureSpace(wrapped.length * lineH + (isHeading ? 5 : 2));
    if (isHeading) y += 2;
    doc.text(wrapped, marginX, y);
    y += wrapped.length * lineH + 2.8;
  });

  // 6. BLOQUE FORMAL DE FIRMAS Y CERTIFICADO ELECTRÓNICO
  const sigBlockH = 56;
  ensureSpace(sigBlockH + 8);
  y += 6;

  doc.setDrawColor(...P.ink);
  doc.setLineWidth(0.4);
  doc.rect(marginX, y, contentW, sigBlockH, "S");
  doc.setFillColor(...P.surface);
  doc.rect(marginX + 0.2, y + 0.2, contentW - 0.4, 8, "F");
  doc.setDrawColor(...P.borderSoft);
  doc.line(marginX, y + 8.2, marginX + contentW, y + 8.2);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.6);
  doc.setTextColor(...P.ink);
  doc.text("SUSCRIPCIÓN Y CONSTANCIA DE FIRMA ELECTRÓNICA", marginX + 4.5, y + 5.4);

  if (firmado) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...P.emerald);
    doc.text(`Verificado el ${cleanText(fdate(contract.fecha_firma || new Date().toISOString()))}`, pageW - marginX - 4.5, y + 5.4, { align: "right" });
  }

  const sigColW = (contentW - 16) / 2;
  const leftSigX = marginX + 5;
  const rightSigX = marginX + sigColW + 11;
  const lineY = y + 39;

  // Firma izquierda (Prestador)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(...P.inkSoft);
  doc.text(cleanText(contract.emisor_representante || emp), leftSigX + sigColW / 2, lineY - 9, { align: "center" });

  doc.setDrawColor(...P.border);
  doc.setLineWidth(0.35);
  doc.line(leftSigX, lineY, leftSigX + sigColW, lineY);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.2);
  doc.setTextColor(...P.ink);
  doc.text(cleanText(contract.emisor_representante || emp), leftSigX, lineY + 4.6);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.4);
  doc.setTextColor(...P.muted);
  doc.text(`EL PRESTADOR · ${emp}`, leftSigX, lineY + 8.8);
  if (contract.emisor_ruc) {
    doc.text(`CI/RUC: ${cleanText(contract.emisor_ruc)}`, leftSigX, lineY + 12.6);
  }

  // Firma derecha (Cliente)
  if (firmado && contract.firma_img && String(contract.firma_img).startsWith("data:image/")) {
    try {
      doc.addImage(contract.firma_img, "PNG", rightSigX + 4, y + 12, sigColW - 8, 24, undefined, "FAST");
    } catch (_) {}
  }
  doc.setDrawColor(...P.border);
  doc.line(rightSigX, lineY, rightSigX + sigColW, lineY);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.2);
  doc.setTextColor(...P.ink);
  doc.text(cleanText(contract.firmado_por || contract.cliente_nombre || "Cliente"), rightSigX, lineY + 4.6);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.4);
  doc.setTextColor(...P.muted);
  doc.text("EL CLIENTE / CONTRATANTE", rightSigX, lineY + 8.8);
  const cedFirm = cleanText(contract.firmado_cedula || contract.cliente_cedula || "");
  if (cedFirm) {
    doc.text(`CI/RUC: ${cedFirm}`, rightSigX, lineY + 12.6);
  }

  // PIE DE PÁGINA FORMAL EN TODAS LAS PÁGINAS
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...P.border);
    doc.setLineWidth(0.3);
    doc.line(marginX, pageH - 16, pageW - marginX, pageH - 16);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.4);
    doc.setTextColor(...P.muted);
    doc.text(`${emp}  ·  Contrato N.º ${numero}  ·  Documento confidencial`, marginX, pageH - 11);
    doc.text(`Página ${p} de ${totalPages}`, pageW - marginX, pageH - 11, { align: "right" });
  }

  doc.save(`Contrato_${numero.replace(/[^a-zA-Z0-9_-]/g, "")}.pdf`);
}

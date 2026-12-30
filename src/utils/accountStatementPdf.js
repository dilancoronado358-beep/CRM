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
 * Genera y descarga un Estado de Cuenta / Plan de Pagos formal corporativo en PDF A4.
 */
export async function downloadAccountStatementPdf({
  plan,
  empresa = "Ensing",
  bank = null,
  emitidoPor = ""
} = {}) {
  if (!plan) return;
  const logo = await loadCorporateLogo();

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 18;
  const contentW = pageW - marginX * 2;

  const emp = cleanText(empresa || "Ensing");
  const refNum = cleanText(`EC-${String(plan.id || "").slice(-6).toUpperCase()}`);
  const hoyStr = cleanText(fdate(new Date().toISOString()));

  const cuotas = Array.isArray(plan.cuotas) ? plan.cuotas : [];
  const totalContratado = Number(plan.monto_total) || cuotas.reduce((s, c) => s + (Number(c.monto) || 0), 0);
  const totalPagado = cuotas.filter(c => c.estado === "pagada").reduce((s, c) => s + (Number(c.monto) || 0), 0);
  const saldoPendiente = Math.max(0, totalContratado - totalPagado);
  const liquidado = saldoPendiente <= 0.01 && totalContratado > 0;

  // 1. BANDA SUPERIOR FINA CORPORATIVA
  doc.setFillColor(...P.ink);
  doc.rect(0, 0, pageW, 3.2, "F");

  // 2. MEMBRETE FORMAL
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
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13.5);
  doc.setTextColor(...P.ink);
  doc.text("ESTADO DE CUENTA", pageW - marginX, topY + 4.5, { align: "right" });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...P.inkSoft);
  doc.text(`Ref. ${refNum}`, pageW - marginX, topY + 10.5, { align: "right" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...P.muted);
  doc.text(`Fecha de corte: ${hoyStr}`, pageW - marginX, topY + 15.5, { align: "right" });

  const badgeW = 36;
  const badgeX = pageW - marginX - badgeW;
  const badgeY = topY + 18.5;
  if (liquidado) {
    doc.setFillColor(...P.emeraldBg);
    doc.setDrawColor(...P.emeraldBorder);
    doc.rect(badgeX, badgeY, badgeW, 6, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(...P.emerald);
    doc.text("SALDO LIQUIDADO", badgeX + badgeW / 2, badgeY + 4.1, { align: "center" });
  } else {
    doc.setFillColor(...P.surface);
    doc.setDrawColor(...P.border);
    doc.rect(badgeX, badgeY, badgeW, 6, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(...P.inkSoft);
    doc.text("PLAN EN CURSO", badgeX + badgeW / 2, badgeY + 4.1, { align: "center" });
  }

  let y = 45;
  doc.setDrawColor(...P.ink);
  doc.setLineWidth(0.5);
  doc.line(marginX, y, pageW - marginX, y);

  // 3. RESUMEN DEL TITULAR Y PROYECTO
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
  doc.text("TITULAR / CLIENTE", marginX + 5, y + 6.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.8);
  doc.setTextColor(...P.ink);
  doc.text(cleanText(plan.cliente_nombre || "Cliente"), marginX + 5, y + 12.8);

  const subClient = [cleanText(plan.cliente_email), cleanText(plan.cliente_telefono)].filter(Boolean).join("  |  ");
  if (subClient) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.2);
    doc.setTextColor(...P.inkSoft);
    doc.text(doc.splitTextToSize(subClient, colW - 8)[0] || "", marginX + 5, y + 19);
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(...P.muted);
  doc.text("CONCEPTO / PROYECTO", rightColX + 1, y + 6.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.2);
  doc.setTextColor(...P.ink);
  doc.text(doc.splitTextToSize(cleanText(plan.concepto || "Plan de pagos"), colW - 6)[0] || "", rightColX + 1, y + 12.8);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(...P.inkSoft);
  doc.text(`${cuotas.length} cuota(s) pactadas  ·  Moneda: USD`, rightColX + 1, y + 19);

  // 4. CRONOGRAMA DE CUOTAS
  y += 33;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.2);
  doc.setTextColor(...P.ink);
  doc.text("CRONOGRAMA DE CUOTAS Y ANTICIPOS", marginX, y);
  y += 3;

  const todayYmd = new Date().toISOString().slice(0, 10);
  const rows = cuotas.map((c, idx) => {
    const isPaid = c.estado === "pagada";
    const isOverdue = !isPaid && c.fecha_vencimiento && String(c.fecha_vencimiento).slice(0, 10) < todayYmd;
    const estadoTxt = isPaid
      ? `PAGADA${c.fecha_pago ? ` (${cleanText(fdate(c.fecha_pago))})` : ""}`
      : isOverdue
        ? "VENCIDA"
        : "PENDIENTE";
    return [
      String(idx + 1).padStart(2, "0"),
      cleanText(c.descripcion || `Cuota ${idx + 1}`),
      c.fecha_vencimiento ? cleanText(fdate(c.fecha_vencimiento)) : "—",
      cleanText(money(Number(c.monto) || 0)),
      estadoTxt
    ];
  });

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    head: [["N.º", "DESCRIPCIÓN DE CUOTA / HITO", "VENCIMIENTO", "IMPORTE", "ESTADO"]],
    body: rows.length > 0 ? rows : [["01", "Sin cuotas registradas", "—", money(0), "—"]],
    theme: "plain",
    styles: {
      font: "helvetica",
      fontSize: 8.9,
      textColor: P.ink,
      cellPadding: { top: 4.2, right: 3.5, bottom: 4.2, left: 3.5 },
      lineColor: P.borderSoft,
      lineWidth: 0.25,
      valign: "middle"
    },
    headStyles: {
      fillColor: P.ink,
      textColor: P.white,
      fontStyle: "bold",
      fontSize: 7.3,
      cellPadding: { top: 3.8, right: 3.5, bottom: 3.8, left: 3.5 }
    },
    columnStyles: {
      0: { cellWidth: 12, halign: "center", textColor: P.muted },
      1: { cellWidth: "auto", fontStyle: "bold" },
      2: { cellWidth: 28, halign: "center", textColor: P.inkSoft },
      3: { cellWidth: 30, halign: "right", fontStyle: "bold" },
      4: { cellWidth: 36, halign: "center", fontStyle: "bold", fontSize: 7.8 }
    },
    didParseCell: (data) => {
      if (data.section === "body" && data.column.index === 4) {
        const val = String(data.cell.raw || "");
        if (val.startsWith("PAGADA")) data.cell.styles.textColor = P.emerald;
        else if (val === "VENCIDA") data.cell.styles.textColor = P.red;
        else data.cell.styles.textColor = P.inkSoft;
      }
    },
    tableLineColor: P.border,
    tableLineWidth: 0.3
  });

  y = (doc.lastAutoTable?.finalY || y + 20) + 8;

  // 5. RESUMEN FINANCIERO (Total Contratado / Total Pagado / Saldo Pendiente)
  const sumW = 80;
  const sumX = pageW - marginX - sumW;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.2);
  doc.setTextColor(...P.inkSoft);
  doc.text("Total Contratado", sumX, y);
  doc.text(cleanText(money(totalContratado)), pageW - marginX, y, { align: "right" });
  y += 5.8;

  doc.setTextColor(...P.emerald);
  doc.text("Total Abonado / Pagado", sumX, y);
  doc.text(cleanText(money(totalPagado)), pageW - marginX, y, { align: "right" });
  y += 4.5;

  doc.setDrawColor(...P.ink);
  doc.setLineWidth(0.55);
  doc.line(sumX, y, pageW - marginX, y);
  y += 7;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...P.ink);
  doc.text("SALDO PENDIENTE", sumX, y);
  doc.setFontSize(13.5);
  doc.text(cleanText(money(saldoPendiente)), pageW - marginX, y, { align: "right" });
  doc.setDrawColor(...P.border);
  doc.setLineWidth(0.3);
  doc.line(sumX, y + 3, pageW - marginX, y + 3);
  y += 14;

  // 6. DATOS BANCARIOS PARA LIQUIDAR SALDO (si aún hay saldo pendiente)
  if (!liquidado && bank && bank.banco) {
    if (y > pageH - 46) { doc.addPage(); y = 20; }
    doc.setFillColor(...P.surface);
    doc.setDrawColor(...P.borderSoft);
    doc.setLineWidth(0.25);
    doc.rect(marginX, y, contentW, 22, "FD");
    doc.setFillColor(...P.ink);
    doc.rect(marginX, y, 1.4, 22, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.4);
    doc.setTextColor(...P.muted);
    doc.text("DATOS BANCARIOS PARA TRANSFERENCIA O DEPÓSITO", marginX + 5.5, y + 5.8);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.2);
    doc.setTextColor(...P.ink);
    doc.text(`${cleanText(bank.banco)}  ·  ${cleanText(bank.tipo_cuenta)}  ·  N.º ${cleanText(bank.numero_cuenta)}`, marginX + 5.5, y + 12);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.4);
    doc.setTextColor(...P.inkSoft);
    doc.text(`Titular: ${cleanText(bank.titular)}  |  Cédula / RUC: ${cleanText(bank.cedula)}`, marginX + 5.5, y + 17.5);
  }

  // PIE DE PÁGINA FORMAL
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...P.border);
    doc.setLineWidth(0.3);
    doc.line(marginX, pageH - 17, pageW - marginX, pageH - 17);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...P.muted);
    doc.text(`${emp}  ·  Estado de Cuenta ${refNum}${emitidoPor ? `  ·  Emitido por ${cleanText(emitidoPor)}` : ""}`, marginX, pageH - 12);
    doc.text(`Página ${p} de ${totalPages}`, pageW - marginX, pageH - 12, { align: "right" });
  }

  doc.save(`Estado_Cuenta_${refNum}.pdf`);
}

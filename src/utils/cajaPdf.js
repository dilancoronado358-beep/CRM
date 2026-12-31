import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { money } from "../utils";
import { loadCorporateLogo, PDF_PALETTE as P } from "./pdfBrand";
import { USD_DENOMINATIONS, METHOD_META, round2 } from "./cajaEngine";

const cleanText = (val) => {
  if (val == null) return "";
  return String(val)
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
};

const fmtDateTime = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString("es-EC", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
};

const fmtUsdSigned = (n) => {
  const v = round2(n);
  if (Math.abs(v) < 0.005) return "USD 0.00";
  return `${v > 0 ? "+" : "-"}${money(Math.abs(v))}`;
};

/**
 * Genera y descarga el Acta Formal de Cuadre y Cierre de Caja en PDF A4.
 */
export async function downloadCajaClosePdf({
  sesion,
  reconciliation,
  variance,
  portfolio = null,
  denominations = {},
  empresa = "Ensing",
  periodoLabel = ""
} = {}) {
  if (!reconciliation) return;
  const logo = await loadCorporateLogo();

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 16;
  const contentW = pageW - marginX * 2;

  const emp = cleanText(empresa || "Ensing");
  const codigo = cleanText(sesion?.codigo || `CJ-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}`);
  const difTot = round2(variance?.difTotal ?? sesion?.diferencia_total ?? 0);
  const statusLabel = Math.abs(difTot) < 0.005 ? "CUADRE EXACTO" : difTot > 0 ? "SOBRANTE" : "FALTANTE";

  const ensureSpace = (needed, currentY) => {
    if (currentY + needed > pageH - 22) {
      doc.addPage();
      doc.setFillColor(...P.ink);
      doc.rect(0, 0, pageW, 2.2, "F");
      return 16;
    }
    return currentY;
  };

  // 1. BANDA SUPERIOR
  doc.setFillColor(...P.ink);
  doc.rect(0, 0, pageW, 3.2, "F");

  // 2. MEMBRETE FORMAL
  const topY = 13;
  if (logo?.dataUrl) {
    const logoH = 11;
    const logoW = Math.min(42, logoH * (logo.ratio || 3));
    try { doc.addImage(logo.dataUrl, "PNG", marginX, topY, logoW, logoH, undefined, "FAST"); } catch { /* ignore logo error */ }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...P.ink);
    doc.text(emp.toUpperCase(), marginX, topY + logoH + 5);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...P.muted);
    doc.text("Tesorería y Control de Caja", marginX, topY + logoH + 9);
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.setTextColor(...P.ink);
    doc.text(emp.toUpperCase(), marginX, topY + 8);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.2);
    doc.setTextColor(...P.muted);
    doc.text("Tesorería y Control de Caja", marginX, topY + 13);
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(...P.ink);
  doc.text("ACTA DE CUADRE Y CIERRE DE CAJA", pageW - marginX, topY + 4.5, { align: "right" });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...P.inkSoft);
  doc.text(`Ref. ${codigo}`, pageW - marginX, topY + 10, { align: "right" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(...P.muted);
  doc.text(`Generado: ${cleanText(fmtDateTime(new Date().toISOString()))}`, pageW - marginX, topY + 14.8, { align: "right" });

  const badgeW = 36;
  const badgeX = pageW - marginX - badgeW;
  const badgeY = topY + 17.5;
  if (statusLabel === "CUADRE EXACTO") {
    doc.setFillColor(...P.emeraldBg);
    doc.setDrawColor(...P.emeraldBorder);
    doc.rect(badgeX, badgeY, badgeW, 6, "FD");
    doc.setTextColor(...P.emerald);
  } else {
    doc.setFillColor(...P.surface);
    doc.setDrawColor(...P.border);
    doc.rect(badgeX, badgeY, badgeW, 6, "FD");
    doc.setTextColor(difTot < 0 ? 185 : 180, difTot < 0 ? 28 : 83, difTot < 0 ? 28 : 9);
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.4);
  doc.text(statusLabel, badgeX + badgeW / 2, badgeY + 4.1, { align: "center" });

  let y = 43;
  doc.setDrawColor(...P.ink);
  doc.setLineWidth(0.5);
  doc.line(marginX, y, pageW - marginX, y);

  // 3. METADATOS DE LA JORNADA
  y += 5;
  doc.setFillColor(...P.surface);
  doc.setDrawColor(...P.borderSoft);
  doc.setLineWidth(0.3);
  doc.rect(marginX, y, contentW, 20, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...P.muted);
  doc.text("DETALLE DE LA JORNADA", marginX + 4, y + 5.2);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.3);
  doc.setTextColor(...P.inkSoft);
  const leftInfo = sesion
    ? `Caja: ${cleanText(sesion.caja_nombre || "Caja Principal")} · Apertura: ${cleanText(fmtDateTime(sesion.fecha_apertura))} (${cleanText(sesion.abierto_por || "—")})`
    : `Período analizado: ${cleanText(periodoLabel || "Hoy")} · Cuadre automático consolidado`;
  const rightInfo = sesion?.fecha_cierre
    ? `Cierre: ${cleanText(fmtDateTime(sesion.fecha_cierre))} · Responsable cierre: ${cleanText(sesion.cerrado_por || sesion.abierto_por || "—")}`
    : `Movimientos consolidados: ${(reconciliation.movimientos || []).length} (Ingresos: ${money(reconciliation.totalIngresos)} · Egresos: ${money(reconciliation.totalEgresos)})`;
  doc.text(leftInfo.slice(0, 110), marginX + 4, y + 11);
  doc.text(rightInfo.slice(0, 110), marginX + 4, y + 16);

  y += 26;

  // 4. RESUMEN CONSOLIDADO POR MÉTODO DE PAGO
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...P.ink);
  doc.text("1. CONCILIACIÓN POR CANAL DE PAGO (ESPERADO VS. CONTADO)", marginX, y);
  y += 3;

  const bm = reconciliation.byMethod;
  const contMap = {
    efectivo: round2(variance?.contadoEfectivo ?? sesion?.contado_efectivo ?? bm.efectivo.esperado),
    transferencia: round2(variance?.contadoTransferencia ?? sesion?.contado_transferencia ?? bm.transferencia.esperado),
    tarjeta: round2(variance?.contadoTarjeta ?? sesion?.contado_tarjeta ?? bm.tarjeta.esperado),
    otro: round2(variance?.contadoOtro ?? sesion?.contado_otro ?? bm.otro.esperado)
  };

  const rowsConc = ["efectivo", "transferencia", "tarjeta", "otro"].map(k => {
    const b = bm[k];
    const contado = contMap[k];
    const dif = round2(contado - b.esperado);
    return [
      METHOD_META[k].label,
      money(b.inicial),
      money(b.ingresos),
      money(b.egresos),
      b.traspasos === 0 ? "—" : fmtUsdSigned(b.traspasos),
      money(b.esperado),
      money(contado),
      fmtUsdSigned(dif)
    ];
  });

  rowsConc.push([
    "TOTAL CONSOLIDADO",
    money(reconciliation.saldoInicialTotal),
    money(reconciliation.totalIngresos),
    money(reconciliation.totalEgresos),
    "—",
    money(reconciliation.esperadoTotal),
    money(round2(contMap.efectivo + contMap.transferencia + contMap.tarjeta + contMap.otro)),
    fmtUsdSigned(difTot)
  ]);

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    head: [["Canal", "Inicial", "Ingresos", "Egresos", "Traspasos", "Esperado", "Contado", "Diferencia"]],
    body: rowsConc,
    styles: { font: "helvetica", fontSize: 7.8, cellPadding: 2.4, textColor: P.inkSoft, lineColor: P.borderSoft, lineWidth: 0.2 },
    headStyles: { fillColor: P.ink, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 7.6 },
    columnStyles: {
      1: { halign: "right" },
      2: { halign: "right" },
      3: { halign: "right" },
      4: { halign: "right" },
      5: { halign: "right", fontStyle: "bold" },
      6: { halign: "right", fontStyle: "bold" },
      7: { halign: "right", fontStyle: "bold" }
    },
    didParseCell: (data) => {
      if (data.section === "body" && data.row.index === rowsConc.length - 1) {
        data.cell.styles.fillColor = P.surface;
        data.cell.styles.fontStyle = "bold";
        data.cell.styles.textColor = P.ink;
      }
    }
  });
  y = (doc.lastAutoTable?.finalY || y + 35) + 8;

  // 4B. RESUMEN DE CARTERA Y GANANCIAS PROYECTADAS (PORTAL & COBROS)
  let nextSection = 2;
  if (portfolio && (portfolio.cuotasTotalesCount > 0 || portfolio.totalCuotasYVentas > 0)) {
    y = ensureSpace(32, y);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...P.ink);
    doc.text(`${nextSection}. GANANCIAS Y AVANCE DE CUOTAS (PORTAL & COBROS)`, marginX, y);
    nextSection += 1;
    y += 3;

    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      head: [["Indicador", "Detalle", "Importe"]],
      body: [
        ["Total Esperado con Todas las Cuotas", `${portfolio.cuotasTotalesCount} cuotas/cobros registrados`, money(portfolio.totalCuotasYVentas)],
        ["Ya Cobrado (Cuotas Canceladas)", `${portfolio.cuotasPagadasCount} pagadas (${portfolio.porcentajeCobrado}% recaudado)`, money(portfolio.totalCobrado)],
        ["Pendiente por Cobrar", `${portfolio.cuotasPendientesCount} cuotas pendientes`, money(portfolio.totalPorCobrar)],
        ["Gastos y Egresos Acumulados", "Finanzas, comisiones y caja", money(portfolio.totalEgresos)],
        ["Ganancia Neta Real (Con Cuotas Canceladas)", "Cobrado menos egresos", money(portfolio.gananciaNetaActual)],
        ["Ganancia Neta Proyectada (Al Cobrar Todas)", "Total cuotas menos egresos", money(portfolio.gananciaNetaProyectada)]
      ],
      styles: { font: "helvetica", fontSize: 7.9, cellPadding: 2.2, textColor: P.inkSoft, lineColor: P.borderSoft, lineWidth: 0.2 },
      headStyles: { fillColor: P.ink, textColor: [255, 255, 255], fontStyle: "bold" },
      columnStyles: { 2: { halign: "right", fontStyle: "bold" } }
    });
    y = (doc.lastAutoTable?.finalY || y + 28) + 8;
  }

  // 5. DESGLOSE DE ARQUEO FÍSICO (BILLETES Y MONEDAS USD)
  const denomRows = USD_DENOMINATIONS
    .map(d => ({ ...d, qty: Math.max(0, Math.floor(Number(denominations?.[d.key]) || 0)) }))
    .filter(d => d.qty > 0);

  if (denomRows.length > 0) {
    y = ensureSpace(30, y);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...P.ink);
    doc.text(`${nextSection}. ARQUEO FÍSICO DE EFECTIVO (BILLETES Y MONEDAS USD)`, marginX, y);
    nextSection += 1;
    y += 3;

    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      head: [["Denominación", "Tipo", "Cantidad", "Subtotal"]],
      body: denomRows.map(d => [d.label, d.tipo === "billete" ? "Billete" : "Moneda", String(d.qty), money(round2(d.qty * d.valor))]),
      styles: { font: "helvetica", fontSize: 8, cellPadding: 2.2, textColor: P.inkSoft, lineColor: P.borderSoft, lineWidth: 0.2 },
      headStyles: { fillColor: P.ink, textColor: [255, 255, 255], fontStyle: "bold" },
      columnStyles: { 2: { halign: "center" }, 3: { halign: "right", fontStyle: "bold" } }
    });
    y = (doc.lastAutoTable?.finalY || y + 25) + 8;
  }

  // 6. LIBRO DETALLADO DE MOVIMIENTOS
  const movs = (reconciliation.movimientos || []).slice(0, 120);
  if (movs.length > 0) {
    y = ensureSpace(30, y);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...P.ink);
    doc.text(`${nextSection}. DETALLE DE MOVIMIENTOS (${movs.length})`, marginX, y);
    y += 3;

    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      head: [["Origen", "Concepto / Cliente", "Canal", "Tipo", "Importe"]],
      body: movs.map(m => [
        cleanText(m.origen),
        cleanText(`${m.concepto}${m.tercero ? ` · ${m.tercero}` : ""}${m.referencia ? ` (Ref: ${m.referencia})` : ""}`).slice(0, 62),
        METHOD_META[m.metodo]?.short || m.metodo,
        m.tipo === "egreso" ? "Egreso" : m.tipo === "retiro_banco" ? "Depósito Banco" : "Ingreso",
        m.tipo === "egreso" ? `-${money(m.monto)}` : money(m.monto)
      ]),
      styles: { font: "helvetica", fontSize: 7.6, cellPadding: 2.1, textColor: P.inkSoft, lineColor: P.borderSoft, lineWidth: 0.2 },
      headStyles: { fillColor: P.ink, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 7.6 },
      columnStyles: { 4: { halign: "right", fontStyle: "bold" } }
    });
    y = (doc.lastAutoTable?.finalY || y + 25) + 8;
  }

  // 7. OBSERVACIONES + FIRMAS
  if (sesion?.observaciones && String(sesion.observaciones).trim()) {
    const lines = doc.splitTextToSize(cleanText(sesion.observaciones), contentW - 8);
    const h = Math.max(13, lines.length * 4.3 + 7);
    y = ensureSpace(h + 8, y);
    doc.setFillColor(...P.surface);
    doc.setDrawColor(...P.borderSoft);
    doc.rect(marginX, y, contentW, h, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.4);
    doc.setTextColor(...P.muted);
    doc.text("OBSERVACIONES DEL CIERRE", marginX + 4, y + 4.8);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.2);
    doc.setTextColor(...P.inkSoft);
    doc.text(lines, marginX + 4, y + 9.5);
    y += h + 7;
  }

  y = ensureSpace(36, y);
  const boxW = (contentW - 10) / 2;
  doc.setDrawColor(...P.muted);
  doc.line(marginX + 8, y + 18, marginX + boxW - 8, y + 18);
  doc.line(marginX + boxW + 18, y + 18, marginX + contentW - 8, y + 18);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...P.ink);
  doc.text("RESPONSABLE DE CAJA", marginX + boxW / 2, y + 23, { align: "center" });
  doc.text("SUPERVISIÓN / ADMINISTRACIÓN", marginX + boxW + 10 + boxW / 2, y + 23, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.6);
  doc.setTextColor(...P.muted);
  doc.text(cleanText(sesion?.cerrado_por || sesion?.abierto_por || emp), marginX + boxW / 2, y + 27.5, { align: "center" });
  doc.text(emp.toUpperCase(), marginX + boxW + 10 + boxW / 2, y + 27.5, { align: "center" });

  // PIE EN TODAS LAS PÁGINAS
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...P.borderSoft);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageH - 13, pageW - marginX, pageH - 13);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...P.muted);
    doc.text(`${emp} · Cuadre de Caja ${codigo}`, marginX, pageH - 8.5);
    doc.text(`Página ${p} de ${totalPages}`, pageW - marginX, pageH - 8.5, { align: "right" });
  }

  doc.save(`Cuadre_Caja_${codigo}.pdf`);
}

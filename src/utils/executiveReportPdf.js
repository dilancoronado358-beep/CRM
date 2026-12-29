import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { money, fdate } from "../utils";
import { loadCorporateLogo, PDF_PALETTE as P } from "./pdfBrand";

const safeText = (val) => {
  if (val == null) return "";
  return String(val)
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
};

const daysUntil = (ymd) => {
  if (!ymd) return 999;
  const target = new Date(String(ymd).slice(0, 10) + "T00:00:00");
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (isNaN(target.getTime())) return 999;
  return Math.round((target.getTime() - today.getTime()) / 86400000);
};

/**
 * Genera y descarga un Informe Ejecutivo Comercial corporativo en PDF A4.
 */
export async function downloadExecutiveReportPdf({ db = {}, rango = "30" } = {}) {
  const logo = await loadCorporateLogo();
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 18;
  const contentW = pageW - marginX * 2;

  const myOrgId = db.usuario?.org_id;
  const orgActual = (db.organizacion || []).find(o => o.id === myOrgId) || (db.organizacion || [])[0] || null;
  const empresa = safeText(orgActual?.nombre || db.empresaConfigs?.nombre || "Ensing");
  const metaMensual = Math.max(1, Number(orgActual?.config?.meta_mensual) || 50000);
  const pipelines = db.pipelines || [];
  const deals = (db.deals || []).filter(d => d && (!myOrgId || !d.org_id || d.org_id === myOrgId));
  const contactos = db.contactos || [];
  const cotizaciones = db.cotizaciones || [];
  const cobros = db.cobros_recurrentes || [];
  const usuarios = (db.usuariosApp || []).filter(u => u && (!myOrgId || !u.org_id || u.org_id === myOrgId));

  const now = new Date();
  const limitDays = parseInt(rango, 10) || 30;
  const limit = new Date(now.getTime() - limitDays * 86400000);
  const rangoLabel = rango === "365" ? "Último año (365 días)" : `Últimos ${limitDays} días`;

  const esGanado = (d) => {
    const pl = pipelines.find(p => p.id == d.pipeline_id);
    return Boolean(pl?.etapas?.find(e => e.id == d.etapa_id)?.es_ganado);
  };
  const esPerdido = (d) => {
    const pl = pipelines.find(p => p.id == d.pipeline_id);
    return Boolean(pl?.etapas?.find(e => e.id == d.etapa_id)?.es_perdido);
  };

  const wonRango = deals.filter(d => esGanado(d) && new Date(d.actualizado || d.creado) >= limit);
  const valWonRango = wonRango.reduce((s, d) => s + (Number(d.valor) || 0), 0);
  const wonMes = deals.filter(d => {
    if (!esGanado(d)) return false;
    const dt = new Date(d.actualizado || d.creado);
    return !isNaN(dt.getTime()) && dt.getFullYear() === now.getFullYear() && dt.getMonth() === now.getMonth();
  });
  const valMes = wonMes.reduce((s, d) => s + (Number(d.valor) || 0), 0);
  const pctMeta = Math.round((valMes / metaMensual) * 100);

  const activos = deals.filter(d => !esGanado(d) && !esPerdido(d));
  const valPipelineActivo = activos.reduce((s, d) => s + (Number(d.valor) || 0), 0);
  const convGlobal = Math.round((deals.filter(esGanado).length / Math.max(1, deals.length)) * 100);

  // 1. MEMBRETE CORPORATIVO FORMAL
  doc.setFillColor(...P.ink);
  doc.rect(0, 0, pageW, 3.2, "F");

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
    doc.text(empresa.toUpperCase(), marginX, topY + logoH + 5);
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(17);
    doc.setTextColor(...P.ink);
    doc.text(empresa.toUpperCase(), marginX, topY + 8);
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(...P.ink);
  doc.text("INFORME EJECUTIVO COMERCIAL", pageW - marginX, topY + 4.5, { align: "right" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...P.inkSoft);
  doc.text(`Período: ${rangoLabel}`, pageW - marginX, topY + 10.5, { align: "right" });
  doc.setTextColor(...P.muted);
  doc.text(`Emitido: ${safeText(fdate(now.toISOString()))}  |  Por: ${safeText(db.usuario?.name || "Dirección")}`, pageW - marginX, topY + 15.5, { align: "right" });

  let y = 37;
  doc.setDrawColor(...P.ink);
  doc.setLineWidth(0.5);
  doc.line(marginX, y, pageW - marginX, y);

  // 2. KPI GRID SOBRIO (4 columnas con borde recto)
  y += 6;
  const cardGap = 3.5;
  const cardW = (contentW - cardGap * 3) / 4;
  const kpis = [
    { label: `INGRESOS (${rango === "365" ? "AÑO" : limitDays + "D"})`, val: money(valWonRango), sub: `${wonRango.length} cierres ganados` },
    { label: "META DEL MES", val: `${pctMeta}%`, sub: `${money(valMes)} / ${money(metaMensual)}` },
    { label: "PIPELINE ACTIVO", val: money(valPipelineActivo), sub: `${activos.length} negocios abiertos` },
    { label: "CONVERSIÓN", val: `${convGlobal}%`, sub: `${contactos.length} contactos` }
  ];

  kpis.forEach((k, idx) => {
    const x = marginX + idx * (cardW + cardGap);
    doc.setFillColor(...P.surface);
    doc.setDrawColor(...P.border);
    doc.setLineWidth(0.3);
    doc.rect(x, y, cardW, 21, "FD");
    doc.setFillColor(...P.ink);
    doc.rect(x, y, cardW, 1.1, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.6);
    doc.setTextColor(...P.muted);
    doc.text(safeText(k.label), x + 3.2, y + 6);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11.5);
    doc.setTextColor(...P.ink);
    doc.text(safeText(k.val), x + 3.2, y + 13);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...P.inkSoft);
    doc.text(safeText(k.sub), x + 3.2, y + 18);
  });

  y += 29;

  // 3. RANKING DE EJECUTIVOS
  const sellers = (usuarios.length > 0 ? usuarios : (db.usuario ? [db.usuario] : [])).map(u => {
    const uDeals = deals.filter(d =>
      (d.responsable_id && String(d.responsable_id) === String(u.id)) ||
      (d.responsable && String(d.responsable).trim().toLowerCase() === String(u.name || "").trim().toLowerCase())
    );
    const uWon = uDeals.filter(esGanado);
    const uAct = uDeals.filter(d => !esGanado(d) && !esPerdido(d));
    const rev = uWon.reduce((s, d) => s + (Number(d.valor) || 0), 0);
    const pipe = uAct.reduce((s, d) => s + (Number(d.valor) || 0), 0);
    const conv = uDeals.length > 0 ? Math.round((uWon.length / uDeals.length) * 100) : 0;
    return { name: u.name || u.email || "Ejecutivo", won: uWon.length, conv, pipe, rev };
  }).sort((a, b) => b.rev - a.rev || b.won - a.won);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...P.ink);
  doc.text("1. DESEMPEÑO Y RANKING DE EJECUTIVOS", marginX, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    head: [["#", "EJECUTIVO", "GANADOS", "CONVERSIÓN", "PIPELINE ACTIVO", "TOTAL CERRADO"]],
    body: sellers.length > 0
      ? sellers.map((s, i) => [String(i + 1), safeText(s.name), String(s.won), `${s.conv}%`, safeText(money(s.pipe)), safeText(money(s.rev))])
      : [["-", "Sin ejecutivos registrados", "0", "0%", money(0), money(0)]],
    theme: "plain",
    styles: { font: "helvetica", fontSize: 8.6, cellPadding: 3.2, textColor: P.ink, lineColor: P.borderSoft, lineWidth: 0.25 },
    headStyles: { fillColor: P.ink, textColor: P.white, fontStyle: "bold", fontSize: 7.3 },
    columnStyles: {
      0: { cellWidth: 10, halign: "center", fontStyle: "bold" },
      2: { halign: "center" },
      3: { halign: "center" },
      4: { halign: "right" },
      5: { halign: "right", fontStyle: "bold" }
    },
    tableLineColor: P.border,
    tableLineWidth: 0.3
  });

  y = (doc.lastAutoTable?.finalY || y + 20) + 10;

  // 4. EMBUDO DEL PIPELINE PRINCIPAL
  const mainPl = pipelines[0];
  if (mainPl && Array.isArray(mainPl.etapas) && mainPl.etapas.length > 0) {
    if (y > pageH - 65) { doc.addPage(); y = 20; }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...P.ink);
    doc.text(`2. EMBUDO DE VENTAS — ${safeText(mainPl.nombre).toUpperCase()}`, marginX, y);
    y += 3;

    const stageRows = mainPl.etapas.map(st => {
      const stDeals = deals.filter(d => d.pipeline_id === mainPl.id && d.etapa_id === st.id);
      const stVal = stDeals.reduce((s, d) => s + (Number(d.valor) || 0), 0);
      return [safeText(st.nombre), String(stDeals.length), `${st.prob ?? st.probabilidad ?? 0}%`, safeText(money(stVal))];
    });

    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      head: [["ETAPA", "OPORTUNIDADES", "PROB.", "VALOR EN ETAPA"]],
      body: stageRows,
      theme: "plain",
      styles: { font: "helvetica", fontSize: 8.6, cellPadding: 3, textColor: P.ink, lineColor: P.borderSoft, lineWidth: 0.25 },
      headStyles: { fillColor: P.ink, textColor: P.white, fontStyle: "bold", fontSize: 7.3 },
      columnStyles: {
        1: { halign: "center" },
        2: { halign: "center" },
        3: { halign: "right", fontStyle: "bold" }
      },
      tableLineColor: P.border,
      tableLineWidth: 0.3
    });

    y = (doc.lastAutoTable?.finalY || y + 20) + 10;
  }

  // 5. CARTERA RECURRENTE Y PROPUESTAS PENDIENTES
  if (y > pageH - 58) { doc.addPage(); y = 20; }
  const pendQuotes = cotizaciones.filter(q => q.estado !== "aceptada");
  const valPendQuotes = pendQuotes.reduce((s, q) => s + (Number(q.total) || 0), 0);
  const activeCobros = cobros.filter(c => c.estado === "activo");
  const mrr = activeCobros.reduce((s, c) => {
    const m = c.frecuencia === "anual" ? 12 : c.frecuencia === "semestral" ? 6 : c.frecuencia === "trimestral" ? 3 : 1;
    return s + (Number(c.monto) || 0) / m;
  }, 0);
  const vencidos = activeCobros.filter(c => daysUntil(c.proximo_cobro) < 0).length;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...P.ink);
  doc.text("3. RESUMEN FINANCIERO Y CARTERA", marginX, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    head: [["INDICADOR", "CANTIDAD", "MONTO ESTIMADO"]],
    body: [
      ["Propuestas comerciales pendientes de firma", String(pendQuotes.length), safeText(money(valPendQuotes))],
      ["Suscripciones / Cobros recurrentes activos (MRR)", String(activeCobros.length), safeText(money(Math.round(mrr)))],
      ["Renovaciones vencidas por gestionar", String(vencidos), "—"]
    ],
    theme: "plain",
    styles: { font: "helvetica", fontSize: 8.6, cellPadding: 3, textColor: P.ink, lineColor: P.borderSoft, lineWidth: 0.25 },
    headStyles: { fillColor: P.ink, textColor: P.white, fontStyle: "bold", fontSize: 7.3 },
    columnStyles: {
      1: { halign: "center" },
      2: { halign: "right", fontStyle: "bold" }
    },
    tableLineColor: P.border,
    tableLineWidth: 0.3
  });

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
    doc.text(`${empresa}  ·  Informe Ejecutivo Comercial  ·  Uso Interno`, marginX, pageH - 12);
    doc.text(`Página ${p} de ${totalPages}`, pageW - marginX, pageH - 12, { align: "right" });
  }

  doc.save(`Informe_Ejecutivo_${now.toISOString().slice(0, 10)}.pdf`);
}

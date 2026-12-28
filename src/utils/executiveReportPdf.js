import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { money, fdate } from "../utils";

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
 * Genera y descarga un Reporte Ejecutivo Comercial corporativo en PDF A4.
 */
export function downloadExecutiveReportPdf({ db = {}, rango = "30" } = {}) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 16;
  const contentW = pageW - marginX * 2;

  const myOrgId = db.usuario?.org_id;
  const orgActual = (db.organizacion || []).find(o => o.id === myOrgId) || (db.organizacion || [])[0] || null;
  const empresa = safeText(orgActual?.nombre || db.empresaConfigs?.nombre || "Ensing CRM");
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

  // 1. CABECERA CORPORATIVA
  doc.setFillColor(17, 17, 17);
  doc.rect(0, 0, pageW, 36, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(161, 161, 170);
  doc.text("REPORTE EJECUTIVO COMERCIAL", marginX, 12);

  doc.setFontSize(18);
  doc.setTextColor(255, 255, 255);
  doc.text(empresa, marginX, 21.5);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(212, 212, 216);
  doc.text(`Período analizado: ${rangoLabel}`, marginX, 28.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(255, 255, 255);
  doc.text(safeText(fdate(now.toISOString())), pageW - marginX, 17, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(161, 161, 170);
  doc.text(`Generado por: ${safeText(db.usuario?.name || "Administrador")}`, pageW - marginX, 23, { align: "right" });

  // 2. KPI CARDS (4 columnas)
  let y = 44;
  const cardGap = 4;
  const cardW = (contentW - cardGap * 3) / 4;
  const kpis = [
    { label: `INGRESOS (${rango === "365" ? "AÑO" : limitDays + "D"})`, val: money(valWonRango), sub: `${wonRango.length} cierres ganados` },
    { label: "META DEL MES", val: `${pctMeta}%`, sub: `${money(valMes)} / ${money(metaMensual)}` },
    { label: "PIPELINE ACTIVO", val: money(valPipelineActivo), sub: `${activos.length} leads abiertos` },
    { label: "CONVERSIÓN", val: `${convGlobal}%`, sub: `${contactos.length} contactos totales` }
  ];

  kpis.forEach((k, idx) => {
    const x = marginX + idx * (cardW + cardGap);
    doc.setFillColor(250, 250, 250);
    doc.setDrawColor(228, 228, 231);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, y, cardW, 22, 2.2, 2.2, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.8);
    doc.setTextColor(113, 113, 122);
    doc.text(safeText(k.label), x + 3.5, y + 6);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(9, 9, 11);
    doc.text(safeText(k.val), x + 3.5, y + 13.5);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(82, 82, 91);
    doc.text(safeText(k.sub), x + 3.5, y + 18.8);
  });

  y += 30;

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
  doc.setFontSize(10.5);
  doc.setTextColor(9, 9, 11);
  doc.text("1. Desempeño y Ranking de Ejecutivos", marginX, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    head: [["#", "EJECUTIVO", "GANADOS", "CONVERSIÓN", "PIPELINE ACTIVO", "TOTAL CERRADO"]],
    body: sellers.length > 0
      ? sellers.map((s, i) => [String(i + 1), safeText(s.name), String(s.won), `${s.conv}%`, safeText(money(s.pipe)), safeText(money(s.rev))])
      : [["-", "Sin ejecutivos registrados", "0", "0%", money(0), money(0)]],
    theme: "plain",
    styles: { font: "helvetica", fontSize: 8.8, cellPadding: 3.2, textColor: [9, 9, 11], lineColor: [244, 244, 245], lineWidth: 0.25 },
    headStyles: { fillColor: [244, 244, 245], textColor: [82, 82, 91], fontStyle: "bold", fontSize: 7.5 },
    columnStyles: {
      0: { cellWidth: 10, halign: "center", fontStyle: "bold" },
      2: { halign: "center" },
      3: { halign: "center" },
      4: { halign: "right" },
      5: { halign: "right", fontStyle: "bold" }
    },
    tableLineColor: [228, 228, 231],
    tableLineWidth: 0.3
  });

  y = (doc.lastAutoTable?.finalY || y + 20) + 10;

  // 4. EMBUDO DEL PIPELINE PRINCIPAL
  const mainPl = pipelines[0];
  if (mainPl && Array.isArray(mainPl.etapas) && mainPl.etapas.length > 0) {
    if (y > pageH - 65) { doc.addPage(); y = 20; }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(9, 9, 11);
    doc.text(`2. Embudo de Ventas — ${safeText(mainPl.nombre)}`, marginX, y);
    y += 3;

    const stageRows = mainPl.etapas.map(st => {
      const stDeals = deals.filter(d => d.pipeline_id === mainPl.id && d.etapa_id === st.id);
      const stVal = stDeals.reduce((s, d) => s + (Number(d.valor) || 0), 0);
      return [safeText(st.nombre), String(stDeals.length), `${st.prob ?? 0}%`, safeText(money(stVal))];
    });

    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      head: [["ETAPA", "OPORTUNIDADES", "PROB.", "VALOR EN ETAPA"]],
      body: stageRows,
      theme: "plain",
      styles: { font: "helvetica", fontSize: 8.8, cellPadding: 3, textColor: [9, 9, 11], lineColor: [244, 244, 245], lineWidth: 0.25 },
      headStyles: { fillColor: [244, 244, 245], textColor: [82, 82, 91], fontStyle: "bold", fontSize: 7.5 },
      columnStyles: {
        1: { halign: "center" },
        2: { halign: "center" },
        3: { halign: "right", fontStyle: "bold" }
      },
      tableLineColor: [228, 228, 231],
      tableLineWidth: 0.3
    });

    y = (doc.lastAutoTable?.finalY || y + 20) + 10;
  }

  // 5. PROPUESTAS PENDIENTES & COBROS RECURRENTES
  if (y > pageH - 60) { doc.addPage(); y = 20; }
  const pendQuotes = cotizaciones.filter(q => q.estado !== "aceptada");
  const valPendQuotes = pendQuotes.reduce((s, q) => s + (Number(q.total) || 0), 0);
  const activeCobros = cobros.filter(c => c.estado === "activo");
  const mrr = activeCobros.reduce((s, c) => {
    const m = c.frecuencia === "anual" ? 12 : c.frecuencia === "semestral" ? 6 : c.frecuencia === "trimestral" ? 3 : 1;
    return s + (Number(c.monto) || 0) / m;
  }, 0);
  const cobrosUrg = activeCobros.filter(c => daysUntil(c.proximo_cobro) <= 7).length;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(9, 9, 11);
  doc.text("3. Propuestas en Curso y Cobros Recurrentes", marginX, y);
  y += 4;

  doc.setFillColor(250, 250, 250);
  doc.setDrawColor(228, 228, 231);
  doc.roundedRect(marginX, y, contentW, 20, 2.5, 2.5, "FD");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(82, 82, 91);
  doc.text(`• Propuestas pendientes de firma: ${pendQuotes.length} por un total de ${safeText(money(valPendQuotes))}`, marginX + 5, y + 7.5);
  doc.text(`• Ingreso recurrente mensual (MRR): ${safeText(money(Math.round(mrr)))} (${activeCobros.length} activos · ${cobrosUrg} por cobrar en ≤7 días)`, marginX + 5, y + 14.5);
  y += 28;

  // 6. TOP OPORTUNIDADES ACTIVAS
  const topActivos = activos.slice().sort((a, b) => (Number(b.valor) || 0) - (Number(a.valor) || 0)).slice(0, 8);
  if (topActivos.length > 0) {
    if (y > pageH - 60) { doc.addPage(); y = 20; }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(9, 9, 11);
    doc.text("4. Principales Oportunidades Activas", marginX, y);
    y += 3;

    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      head: [["OPORTUNIDAD", "RESPONSABLE", "VALOR"]],
      body: topActivos.map(d => [safeText(d.titulo || "Lead"), safeText(d.responsable || "Sin asignar"), safeText(money(d.valor || 0))]),
      theme: "plain",
      styles: { font: "helvetica", fontSize: 8.8, cellPadding: 3, textColor: [9, 9, 11], lineColor: [244, 244, 245], lineWidth: 0.25 },
      headStyles: { fillColor: [244, 244, 245], textColor: [82, 82, 91], fontStyle: "bold", fontSize: 7.5 },
      columnStyles: { 2: { halign: "right", fontStyle: "bold" } },
      tableLineColor: [228, 228, 231],
      tableLineWidth: 0.3
    });
  }

  // PIE DE PÁGINA
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(228, 228, 231);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageH - 14, pageW - marginX, pageH - 14);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.8);
    doc.setTextColor(113, 113, 122);
    doc.text(`${empresa} · Reporte Ejecutivo CRM`, marginX, pageH - 9.5);
    doc.text(`Página ${p} de ${totalPages}`, pageW - marginX, pageH - 9.5, { align: "right" });
  }

  const stamp = now.toISOString().slice(0, 10);
  doc.save(`Reporte_Ejecutivo_${stamp}.pdf`);
}

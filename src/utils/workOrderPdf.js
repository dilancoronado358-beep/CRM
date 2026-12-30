import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { fdate } from "../utils";
import { loadCorporateLogo, PDF_PALETTE as P } from "./pdfBrand";

const cleanText = (val) => {
  if (val == null) return "";
  return String(val)
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
};

const formatTimeHm = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit" });
};

const formatDateTimeFull = (iso) => {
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

const formatDuration = (mins) => {
  const n = Number(mins) || 0;
  if (n <= 0) return "—";
  const h = Math.floor(n / 60);
  const m = n % 60;
  if (h === 0) return `${m} min`;
  return m > 0 ? `${h} h ${m} min` : `${h} h`;
};

const STATUS_LABELS = {
  programada: "PROGRAMADA",
  en_sitio: "EN SITIO",
  pendiente_firma: "PENDIENTE FIRMA",
  completada: "COMPLETADA",
  cancelada: "CANCELADA"
};

/**
 * Genera y descarga el Acta de Entrega / Orden de Trabajo en formato PDF A4 corporativo.
 */
export async function downloadWorkOrderPdf({ orden, empresa = "Ensing", emitidoPor = "" } = {}) {
  if (!orden) return;
  const logo = await loadCorporateLogo();

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 18;
  const contentW = pageW - marginX * 2;

  const emp = cleanText(empresa || "Ensing");
  const codigo = cleanText(orden.codigo || `OT-${String(orden.id || "").slice(-6).toUpperCase()}`);
  const statusTxt = STATUS_LABELS[orden.estado] || "EN CURSO";
  const isCompleted = orden.estado === "completada";

  const ensureSpace = (neededMm, currentY) => {
    if (currentY + neededMm > pageH - 22) {
      doc.addPage();
      doc.setFillColor(...P.ink);
      doc.rect(0, 0, pageW, 2.2, "F");
      return 16;
    }
    return currentY;
  };

  // 1. BANDA SUPERIOR CORPORATIVA
  doc.setFillColor(...P.ink);
  doc.rect(0, 0, pageW, 3.2, "F");

  // 2. MEMBRETE
  const topY = 13;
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
    doc.text("Departamento Técnico y Entregas", marginX, topY + logoH + 9.2);
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(17);
    doc.setTextColor(...P.ink);
    doc.text(emp.toUpperCase(), marginX, topY + 8);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...P.muted);
    doc.text("Departamento Técnico y Entregas", marginX, topY + 13);
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12.5);
  doc.setTextColor(...P.ink);
  doc.text("ACTA DE ENTREGA Y CONFORMIDAD", pageW - marginX, topY + 4.5, { align: "right" });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...P.inkSoft);
  doc.text(`Orden N° ${codigo}`, pageW - marginX, topY + 10.5, { align: "right" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...P.muted);
  doc.text(`Fecha: ${cleanText(fdate(orden.fecha_programada || orden.creado || new Date().toISOString()))}`, pageW - marginX, topY + 15.5, { align: "right" });

  const badgeW = 36;
  const badgeX = pageW - marginX - badgeW;
  const badgeY = topY + 18.2;
  if (isCompleted) {
    doc.setFillColor(...P.emeraldBg);
    doc.setDrawColor(...P.emeraldBorder);
    doc.rect(badgeX, badgeY, badgeW, 6, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(...P.emerald);
    doc.text(statusTxt, badgeX + badgeW / 2, badgeY + 4.1, { align: "center" });
  } else {
    doc.setFillColor(...P.surface);
    doc.setDrawColor(...P.border);
    doc.rect(badgeX, badgeY, badgeW, 6, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(...P.inkSoft);
    doc.text(statusTxt, badgeX + badgeW / 2, badgeY + 4.1, { align: "center" });
  }

  let y = 44;
  doc.setDrawColor(...P.ink);
  doc.setLineWidth(0.5);
  doc.line(marginX, y, pageW - marginX, y);

  // 3. DATOS DEL CLIENTE Y DE LA VISITA
  y += 5;
  const colW = (contentW - 8) / 2;
  const rightX = marginX + colW + 8;

  doc.setFillColor(...P.surface);
  doc.setDrawColor(...P.borderSoft);
  doc.setLineWidth(0.3);
  doc.rect(marginX, y, contentW, 32, "FD");
  doc.setDrawColor(...P.border);
  doc.line(marginX + colW + 4, y + 3.5, marginX + colW + 4, y + 28.5);

  // Columna izquierda: Cliente
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...P.muted);
  doc.text("DATOS DEL CLIENTE", marginX + 4, y + 5.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...P.ink);
  doc.text(cleanText(orden.cliente_nombre || "Cliente").slice(0, 42), marginX + 4, y + 11.2);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(...P.inkSoft);
  const clientLines = [
    orden.cliente_cedula ? `Cédula / RUC: ${cleanText(orden.cliente_cedula)}` : null,
    [orden.cliente_telefono, orden.cliente_email].filter(Boolean).map(cleanText).join(" · ") || null,
    orden.direccion ? `Sitio: ${cleanText(orden.direccion)}` : null
  ].filter(Boolean);
  let cy = y + 16;
  clientLines.slice(0, 3).forEach(line => {
    const wrapped = doc.splitTextToSize(line, colW - 6);
    doc.text(wrapped[0] || "", marginX + 4, cy);
    cy += 4.6;
  });

  // Columna derecha: Detalles del servicio
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...P.muted);
  doc.text("DETALLES DE LA ORDEN", rightX, y + 5.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...P.ink);
  const titleWrap = doc.splitTextToSize(cleanText(orden.titulo || "Servicio Técnico"), colW - 6);
  doc.text(titleWrap[0] || "", rightX, y + 11.2);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(...P.inkSoft);
  const metaLines = [
    `Tipo: ${cleanText(orden.tipo || "Instalación")} · Responsable: ${cleanText(orden.tecnico_nombre || emitidoPor || "Equipo Técnico")}`,
    `Horario: ${formatTimeHm(orden.hora_inicio)} a ${formatTimeHm(orden.hora_fin)} (Duración: ${formatDuration(orden.duracion_minutos)})`,
    orden.proyecto_titulo ? `Proyecto: ${cleanText(orden.proyecto_titulo)}` : null
  ].filter(Boolean);
  let ry = y + 16;
  metaLines.slice(0, 3).forEach(line => {
    const wrapped = doc.splitTextToSize(line, colW - 6);
    doc.text(wrapped[0] || "", rightX, ry);
    ry += 4.6;
  });

  y += 38;

  // 4. EQUIPOS / MATERIALES ENTREGADOS O INSTALADOS
  const equipos = Array.isArray(orden.equipos) ? orden.equipos.filter(eq => eq && (eq.descripcion || eq.modelo || eq.serie)) : [];
  if (equipos.length > 0) {
    y = ensureSpace(28, y);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...P.ink);
    doc.text("1. EQUIPOS Y MATERIALES ENTREGADOS / INSTALADOS", marginX, y);
    y += 3;

    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      head: [["Descripción", "Marca / Modelo", "N° Serie / MAC", "Cant.", "Garantía"]],
      body: equipos.map(eq => [
        cleanText(eq.descripcion || "—"),
        cleanText(eq.modelo || "—"),
        cleanText(eq.serie || "—"),
        String(eq.cantidad || 1),
        cleanText(eq.garantia || "—")
      ]),
      styles: { font: "helvetica", fontSize: 8.2, cellPadding: 2.6, textColor: P.inkSoft, lineColor: P.borderSoft, lineWidth: 0.2 },
      headStyles: { fillColor: P.ink, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 8 },
      alternateRowStyles: { fillColor: P.surface },
      columnStyles: {
        3: { halign: "center", cellWidth: 14 },
        4: { cellWidth: 26 }
      }
    });
    y = (doc.lastAutoTable?.finalY || y + 20) + 8;
  }

  // 5. CHECKLIST DE VERIFICACIÓN TÉCNICA
  const checklist = Array.isArray(orden.checklist) ? orden.checklist.filter(c => c && c.titulo) : [];
  if (checklist.length > 0) {
    y = ensureSpace(28, y);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...P.ink);
    const secNum = equipos.length > 0 ? "2" : "1";
    doc.text(`${secNum}. VERIFICACIÓN Y PRUEBAS REALIZADAS`, marginX, y);
    y += 3;

    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      head: [["Actividad / Punto de Control", "Estado", "Observación"]],
      body: checklist.map(item => [
        cleanText(item.titulo),
        item.completado ? "CUMPLE" : "PENDIENTE",
        cleanText(item.nota || "—")
      ]),
      styles: { font: "helvetica", fontSize: 8.2, cellPadding: 2.5, textColor: P.inkSoft, lineColor: P.borderSoft, lineWidth: 0.2 },
      headStyles: { fillColor: P.ink, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 8 },
      alternateRowStyles: { fillColor: P.surface },
      columnStyles: {
        1: { halign: "center", cellWidth: 24, fontStyle: "bold" }
      },
      didParseCell: (data) => {
        if (data.section === "body" && data.column.index === 1) {
          data.cell.styles.textColor = data.cell.raw === "CUMPLE" ? P.emerald : P.muted;
        }
      }
    });
    y = (doc.lastAutoTable?.finalY || y + 20) + 8;
  }

  // 6. OBSERVACIONES Y RECOMENDACIONES TÉCNICAS
  if (orden.observaciones && String(orden.observaciones).trim()) {
    const obsLines = doc.splitTextToSize(cleanText(orden.observaciones), contentW - 8);
    const boxH = Math.max(14, obsLines.length * 4.5 + 8);
    y = ensureSpace(boxH + 8, y);
    doc.setFillColor(...P.surface);
    doc.setDrawColor(...P.borderSoft);
    doc.rect(marginX, y, contentW, boxH, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(...P.muted);
    doc.text("OBSERVACIONES TÉCNICAS Y RECOMENDACIONES", marginX + 4, y + 5);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...P.inkSoft);
    doc.text(obsLines, marginX + 4, y + 10);
    y += boxH + 7;
  }

  // 7. EVIDENCIA FOTOGRÁFICA
  const fotos = Array.isArray(orden.fotos) ? orden.fotos.filter(f => f && f.dataUrl) : [];
  if (fotos.length > 0) {
    y = ensureSpace(56, y);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...P.ink);
    doc.text("REGISTRO FOTOGRÁFICO DE EVIDENCIA", marginX, y);
    y += 4;

    const cardW = (contentW - 6) / 2;
    const imgH = 40;
    const rowH = imgH + 10;

    for (let i = 0; i < fotos.length; i += 2) {
      y = ensureSpace(rowH + 4, y);
      for (let c = 0; c < 2; c++) {
        const f = fotos[i + c];
        if (!f) continue;
        const fx = marginX + c * (cardW + 6);
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(...P.borderSoft);
        doc.rect(fx, y, cardW, rowH, "FD");
        try {
          const fmt = String(f.dataUrl).includes("image/png") ? "PNG" : "JPEG";
          doc.addImage(f.dataUrl, fmt, fx + 2, y + 2, cardW - 4, imgH - 2, undefined, "FAST");
        } catch (_) {}
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7.5);
        doc.setTextColor(...P.inkSoft);
        const cap = cleanText(`${f.etapa ? `[${String(f.etapa).toUpperCase()}] ` : ""}${f.nota || "Evidencia fotográfica"}`);
        doc.text(cap.slice(0, 48), fx + 3, y + imgH + 5.5);
      }
      y += rowH + 4;
    }
    y += 3;
  }

  // 8. CONFORMIDAD Y BLOQUE DE FIRMAS
  y = ensureSpace(56, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(...P.inkSoft);
  const clause = doc.splitTextToSize(
    `El cliente declara recibir a entera satisfacción los servicios, instalaciones y/o equipos detallados en la presente orden de trabajo N° ${codigo}, verificando su correcto funcionamiento en presencia del representante técnico de ${emp}.`,
    contentW
  );
  doc.text(clause, marginX, y);
  y += clause.length * 4.2 + 5;

  const sigBoxW = (contentW - 10) / 2;
  const sigBoxH = 38;
  const sigRightX = marginX + sigBoxW + 10;

  // Caja firma cliente
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...P.border);
  doc.rect(marginX, y, sigBoxW, sigBoxH, "FD");
  if (orden.firma_cliente_img) {
    try {
      doc.addImage(orden.firma_cliente_img, "PNG", marginX + 6, y + 3, sigBoxW - 12, 18, undefined, "FAST");
    } catch (_) {}
  }
  doc.setDrawColor(...P.muted);
  doc.line(marginX + 8, y + 23, marginX + sigBoxW - 8, y + 23);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...P.ink);
  doc.text("RECIBÍ CONFORME (CLIENTE)", marginX + sigBoxW / 2, y + 27.2, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.6);
  doc.setTextColor(...P.inkSoft);
  doc.text(cleanText(orden.firma_cliente_nombre || orden.cliente_nombre || "—").slice(0, 38), marginX + sigBoxW / 2, y + 31.2, { align: "center" });
  doc.setTextColor(...P.muted);
  const clientSigMeta = [
    orden.firma_cliente_cedula || orden.cliente_cedula ? `C.I./RUC: ${cleanText(orden.firma_cliente_cedula || orden.cliente_cedula)}` : null,
    orden.firma_fecha ? formatDateTimeFull(orden.firma_fecha) : null
  ].filter(Boolean).join(" · ");
  if (clientSigMeta) {
    doc.text(clientSigMeta.slice(0, 44), marginX + sigBoxW / 2, y + 35.2, { align: "center" });
  }

  // Caja firma técnico
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...P.border);
  doc.rect(sigRightX, y, sigBoxW, sigBoxH, "FD");
  if (orden.firma_tecnico_img) {
    try {
      doc.addImage(orden.firma_tecnico_img, "PNG", sigRightX + 6, y + 3, sigBoxW - 12, 18, undefined, "FAST");
    } catch (_) {}
  }
  doc.setDrawColor(...P.muted);
  doc.line(sigRightX + 8, y + 23, sigRightX + sigBoxW - 8, y + 23);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...P.ink);
  doc.text("ENTREGADO POR (TÉCNICO)", sigRightX + sigBoxW / 2, y + 27.2, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.6);
  doc.setTextColor(...P.inkSoft);
  doc.text(cleanText(orden.tecnico_nombre || emitidoPor || emp).slice(0, 38), sigRightX + sigBoxW / 2, y + 31.2, { align: "center" });
  doc.setTextColor(...P.muted);
  doc.text(emp.toUpperCase(), sigRightX + sigBoxW / 2, y + 35.2, { align: "center" });

  // PIE DE PÁGINA EN TODAS LAS PÁGINAS
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...P.borderSoft);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageH - 13, pageW - marginX, pageH - 13);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...P.muted);
    doc.text(`${emp} · Acta de Entrega ${codigo}`, marginX, pageH - 8.5);
    doc.text(`Página ${p} de ${totalPages}`, pageW - marginX, pageH - 8.5, { align: "right" });
  }

  const safeClient = cleanText(orden.cliente_nombre || "Cliente").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 24);
  doc.save(`Acta_Entrega_${codigo}_${safeClient}.pdf`);
}

import { uid, uuid, getApiUrl, money } from "./utils";
import { executeRules, getAutomationLogs, clearAutomationLogs } from "./automationRunner";
import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import "jspdf-autotable";

// ─── NORMALIZACIÓN, SINÓNIMOS Y SIMILITUD FUZZY ──────────────────────────────
export const norm = (s = "") =>
  String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[¿¡!?.,;:()[\]{}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const levenshtein = (a, b) => {
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const m = Array.from({ length: b.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= a.length; j++) m[0][j] = j;
  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      m[i][j] = b[i - 1] === a[j - 1]
        ? m[i - 1][j - 1]
        : Math.min(m[i - 1][j - 1] + 1, m[i][j - 1] + 1, m[i - 1][j] + 1);
    }
  }
  return m[b.length][a.length];
};

const similarity = (a, b) => {
  const na = norm(a), nb = norm(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) return 0.9;
  const dist = levenshtein(na, nb);
  return 1 - dist / Math.max(na.length, nb.length);
};

// Normalizador de coloquialismos y errores comunes de escritura
const expandSlang = (text = "") =>
  norm(text)
    .replace(/\b(guasap|wasap|wsp|ws|whats|whatsap|whasap|wpp)\b/g, "whatsapp")
    .replace(/\b(pipline|pipelin|emvudo)\b/g, "pipeline")
    .replace(/\b(negosio|negosios)\b/g, "negocio")
    .replace(/\b(e-mail|imail|imeil)\b/g, "email")
    .replace(/\b(fatura|faturas)\b/g, "factura")
    .replace(/\b(cotisacion|cotisasion)\b/g, "cotizacion")
    .replace(/\b(automatisacion|automatisaciones)\b/g, "automatizacion")
    .replace(/\b(clinete|clinetes)\b/g, "cliente");

export const findMentionedRecord = (list = [], rawText = "", getLabels = (x) => [x.nombre || x.titulo || ""]) => {
  if (!Array.isArray(list) || list.length === 0 || !rawText) return null;
  const nt = norm(rawText);
  const words = nt.split(" ").filter(w => w.length >= 2);
  let best = null;
  let bestScore = 0;

  for (const item of list) {
    const labels = getLabels(item).filter(Boolean).map(norm).filter(l => l.length >= 2);
    for (const lbl of labels) {
      let score = 0;
      const escaped = lbl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`(^|\\s)${escaped}(\\s|$)`).test(nt)) {
        score = 0.98 + Math.min(lbl.length, 20) * 0.001;
      } else if (lbl.length >= 4 && nt.includes(lbl)) {
        score = 0.88;
      } else {
        const lblWords = lbl.split(" ").filter(w => w.length >= 2);
        if (lblWords.length === 1) {
          for (const w of words) {
            if (Math.abs(w.length - lbl.length) <= 2 && w.length >= 3) {
              const sim = similarity(w, lbl);
              if (sim >= 0.76 && sim > score) score = sim;
            }
          }
        } else {
          for (let i = 0; i < words.length; i++) {
            const windowStr = words.slice(i, i + lblWords.length).join(" ");
            const sim = similarity(windowStr, lbl);
            if (sim >= 0.78 && sim > score) score = sim;
          }
          const firstTok = lblWords[0];
          if (firstTok.length >= 4) {
            for (const w of words) {
              if (w.length >= 4 && similarity(w, firstTok) >= 0.84) score = Math.max(score, 0.78);
            }
          }
        }
      }
      if (score > bestScore) {
        bestScore = score;
        best = item;
      }
    }
  }
  return bestScore >= 0.76 ? best : null;
};

// ─── VARIABLES EN VIVO DE TODO EL CRM (CEREBRO CONTEXTUAL) ───────────────────
export function buildCrmVars(db = {}) {
  const now = new Date();
  const h = now.getHours();
  const saludo_hora = h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches";
  const hoy = now.toISOString().slice(0, 10);
  const hora = now.toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit" });
  const fecha = now.toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  const usuario = db.usuario?.name || "Equipo";
  const primer_nombre = usuario.split(" ")[0] || "Equipo";
  const pipelines = db.pipelines || [];
  const allStages = pipelines.flatMap(p => (p.etapas || []).map(e => ({ ...e, pipeline_id: p.id, pipeline_nombre: p.nombre })));
  const stageMap = new Map(allStages.map(e => [e.id, e]));

  const contactos = db.contactos || [];
  const empresas = db.empresas || [];
  const deals = db.deals || [];
  const tareas = db.tareas || [];
  const actividades = db.actividades || [];
  const productos = db.productos || [];
  const facturas = db.facturas || [];
  const gastosArr = db.finanzas_gastos || [];
  const comisionesArr = db.finanzas_comisiones || [];
  const automatizaciones = db.automatizaciones || [];
  const plantillas = db.plantillasEmail || [];
  const formularios = db.formularios_publicos || [];
  const landings = db.landing_pages || [];
  const notas = db.notas || [];

  const isWon = (d) => { const st = stageMap.get(d.etapa_id); return d.estado === "ganado" || st?.es_ganado || norm(st?.nombre || "").includes("ganad"); };
  const isLost = (d) => { const st = stageMap.get(d.etapa_id); return d.estado === "perdido" || st?.es_perdido || norm(st?.nombre || "").includes("perdid"); };

  const deals_ganados = deals.filter(isWon);
  const deals_perdidos = deals.filter(isLost);
  const deals_activos = deals.filter(d => !isWon(d) && !isLost(d));

  const valor_pipeline = deals.reduce((s, d) => s + (Number(d.valor) || 0), 0);
  const valor_activo = deals_activos.reduce((s, d) => s + (Number(d.valor) || 0), 0);
  const ventas_ganadas = deals_ganados.reduce((s, d) => s + (Number(d.valor) || 0), 0);
  const ticket_promedio = deals.length > 0 ? Math.round(valor_pipeline / deals.length) : 0;
  const cerrados = deals_ganados.length + deals_perdidos.length;
  const tasa_conversion = cerrados > 0 ? Math.round((deals_ganados.length / cerrados) * 100) : (deals.length > 0 ? Math.round((deals_ganados.length / deals.length) * 100) : 0);

  const gastos = gastosArr.reduce((s, g) => s + (Number(g.monto) || 0), 0);
  const comisiones = comisionesArr.reduce((s, c) => s + (Number(c.monto) || 0), 0);
  const margen_neto = ventas_ganadas - gastos - comisiones;
  const rentabilidad_pct = ventas_ganadas > 0 ? Math.round((margen_neto / ventas_ganadas) * 100) : 0;

  const tareas_pendientes = tareas.filter(t => t.estado !== "completada");
  const tareas_hoy = tareas_pendientes.filter(t => t.vencimiento === hoy);
  const tareas_vencidas = tareas_pendientes.filter(t => t.vencimiento && t.vencimiento < hoy);
  const tareas_completadas = tareas.filter(t => t.estado === "completada");

  const deal_mayor = [...deals_activos].sort((a, b) => (Number(b.valor) || 0) - (Number(a.valor) || 0))[0]
    || [...deals].sort((a, b) => (Number(b.valor) || 0) - (Number(a.valor) || 0))[0] || null;

  // Negocios fríos (activos sin actividad reciente > 3 días o sin actividades)
  const deals_frios = deals_activos.filter(d => {
    const acts = actividades.filter(a => a.deal_id === d.id || a.dealId === d.id);
    if (acts.length === 0) {
      const creadoMs = d.creado ? new Date(d.creado).getTime() : Date.now();
      return (Date.now() - creadoMs) >= 2 * 86400000;
    }
    const lastMs = Math.max(...acts.map(a => new Date(a.fecha || a.creado || 0).getTime()));
    return (Date.now() - lastMs) >= 3 * 86400000;
  });

  const deals_sin_valor = deals_activos.filter(d => !Number(d.valor));
  const deals_sin_contacto = deals_activos.filter(d => !d.contacto_id);

  // Ranking clientes por valor acumulado + score
  const contactRanking = contactos.map(c => {
    const cDeals = deals.filter(d => d.contacto_id === c.id);
    const totalVal = cDeals.reduce((s, d) => s + (Number(d.valor) || 0), 0);
    return { contacto: c, totalVal, dealsCount: cDeals.length, score: Number(c.score || 0) };
  }).sort((a, b) => (b.totalVal - a.totalVal) || (b.score - a.score));

  return {
    saludo_hora, hoy, hora, fecha, usuario, primer_nombre,
    pipelines, allStages, stageMap,
    contactos, empresas, deals, tareas, actividades, productos, facturas,
    gastosArr, comisionesArr, automatizaciones, plantillas, formularios, landings, notas,
    deals_ganados, deals_perdidos, deals_activos,
    valor_pipeline, valor_activo, ventas_ganadas, ticket_promedio, tasa_conversion,
    gastos, comisiones, margen_neto, rentabilidad_pct,
    tareas_pendientes, tareas_hoy, tareas_vencidas, tareas_completadas,
    deal_mayor, deals_frios, deals_sin_valor, deals_sin_contacto,
    contactRanking,
    contacto_top: contactRanking[0]?.contacto || null,
    whatsapp_conectados: (db.whatsapp_accounts || []).length,
    emails_conectados: (db.email_accounts || []).length
  };
}

// ─── EXTRACTORES DE ENTIDADES (NÚMEROS, FECHAS, TELÉFONO, EMAIL, MENSAJE) ───
const WORD_NUMS = {
  cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9,
  diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, veinte: 20, treinta: 30, cuarenta: 40,
  cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100, doscientos: 200,
  trescientos: 300, cuatrocientos: 400, quinientos: 500, seiscientos: 600, setecientos: 700, ochocientos: 800,
  novecientos: 900, mil: 1000
};

export const extractMoney = (rawText = "") => {
  const withoutPhones = String(rawText).replace(/(\+?\d[\d\s-]{7,}\d)/g, " ");
  const explicit = withoutPhones.match(/(?:\$|usd\s*|us\$\s*)(\d+(?:[.,]\d{1,3})?)(k)?|(\d+(?:[.,]\d{1,3})?)\s*(k|dolares|dólares|usd|pesos|euros|bucks)/i);
  if (explicit) {
    const numStr = (explicit[1] || explicit[3] || "0").replace(/,(?=\d{3}\b)/g, "").replace(",", ".");
    let val = parseFloat(numStr);
    const mult = (explicit[2] || explicit[4] || "").toLowerCase() === "k" ? 1000 : 1;
    if (!isNaN(val)) return val * mult;
  }
  const afterKw = withoutPhones.match(/(?:valor|monto|precio|costo|de|por|a|ingresos)\s+(?:de\s+)?(\d+(?:[.,]\d+)?)/i);
  if (afterKw) {
    const val = parseFloat(afterKw[1].replace(/,(?=\d{3}\b)/g, "").replace(",", "."));
    if (!isNaN(val)) return val;
  }
  const tokens = norm(withoutPhones).split(" ");
  let bestSpoken = 0, total = 0, current = 0, inSeq = false;
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    const nextTk = tokens[i + 1] || "";
    const isStandaloneArticle = (tk === "un" || tk === "una") && !inSeq && nextTk !== "mil";
    if (!isStandaloneArticle && WORD_NUMS[tk] !== undefined) {
      inSeq = true;
      const v = WORD_NUMS[tk];
      if (v === 1000) { total += (current || 1) * 1000; current = 0; }
      else { current += v; }
      if (total + current > bestSpoken) bestSpoken = total + current;
    } else if (tk !== "y" || !inSeq) {
      total = 0; current = 0; inSeq = false;
    }
  }
  if (bestSpoken > 0) return bestSpoken;
  const loose = withoutPhones.match(/\b(\d{1,7}(?:\.\d{1,2})?)\b/);
  return loose ? parseFloat(loose[1]) : null;
};

export const extractEmail = (rawText = "") => {
  const m = String(rawText).match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  return m ? m[0].toLowerCase() : "";
};

export const extractPhone = (rawText = "") => {
  const m = String(rawText).match(/(?:\+?\d[\d\s-]{7,15}\d)/);
  if (!m) return "";
  const digits = m[0].replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return "";
  return m[0].trim();
};

export const extractDate = (rawText = "") => {
  const nt = norm(rawText);
  const now = new Date();
  const fmt = (d) => d.toISOString().slice(0, 10);

  if (/\bpasado manana\b/.test(nt)) return fmt(new Date(now.getTime() + 2 * 86400000));
  if (/\bmanana\b/.test(nt)) return fmt(new Date(now.getTime() + 86400000));
  if (/\bhoy\b/.test(nt)) return fmt(now);
  if (/\bproxima semana\b|\bsiguiente semana\b|\ben una semana\b/.test(nt)) return fmt(new Date(now.getTime() + 7 * 86400000));

  const inDays = nt.match(/en\s+(\d+)\s+dias?/);
  if (inDays) return fmt(new Date(now.getTime() + Number(inDays[1]) * 86400000));

  const weekdays = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
  for (let i = 0; i < weekdays.length; i++) {
    if (new RegExp(`\\b${weekdays[i]}\\b`).test(nt)) {
      let diff = (i - now.getDay() + 7) % 7;
      if (diff === 0) diff = 7;
      return fmt(new Date(now.getTime() + diff * 86400000));
    }
  }
  const iso = rawText.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (iso) return iso[1];
  const dmy = rawText.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](20\d{2}))?\b/);
  if (dmy) {
    const yr = dmy[3] || String(now.getFullYear());
    return `${yr}-${String(dmy[2]).padStart(2, "0")}-${String(dmy[1]).padStart(2, "0")}`;
  }
  return fmt(now);
};

export const extractPriority = (rawText = "") => {
  const nt = norm(rawText);
  if (/\b(urgente|alta|critica|inmediata|importante|prioritaria)\b/.test(nt)) return "alta";
  if (/\b(baja|tranquila|despues|cuando puedas)\b/.test(nt)) return "baja";
  return "media";
};

export const extractQuotedOrTrailing = (rawText = "", markers = []) => {
  const quoted = rawText.match(/["“”'«»]([^"“”'«»]+)["“”'«»]/);
  if (quoted) return quoted[1].trim();
  for (const mk of markers) {
    const re = new RegExp(`(?:^|\\s)${mk}\\s*[:,-]?\\s*(.+)$`, "i");
    const m = rawText.match(re);
    if (m && m[1]?.trim()) return m[1].trim();
  }
  return "";
};

const stripFillers = (rawText = "") =>
  String(rawText || "")
    .replace(/^(?:(?:hey|oye|hola|ok|okay|buenas|por favor|disculpa)\s+)?(?:ensing|asistente|bot|copiloto)[,:\s]+/i, "")
    .replace(/^(?:por favor|me puedes|puedes|podrias|podrías|quiero que|necesito que|hazme el favor de|ayudame a|ayúdame a|serias tan amable de|dale|pilas)\s+/i, "")
    .trim();

const cleanEntityName = (str = "") =>
  str
    .replace(/\b(con|de|por|para|en|telefono|teléfono|tel|celular|numero|número|correo|email|mail|empresa|industria|sector|rubro|ingresos|sitio|web|cargo|estado|precio|valor|monto|prioridad|etapa|pipeline|diciendo|asunto|mensaje|notas|fecha|hoy|manana|mañana)\b.*$/i, "")
    .replace(/^["'“”]+|["'“”.,;]+$/g, "")
    .trim();

// ─── EXPORTACIONES UNIVERSALES ───────────────────────────────────────────────
export const generateExcel = (data, sheetName = "Datos", fileName = "Reporte") => {
  if (!data || data.length === 0) return false;
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, String(sheetName).substring(0, 31));
  XLSX.writeFile(wb, `${fileName}_${new Date().toISOString().split("T")[0]}.xlsx`);
  return true;
};

export const generatePDF = (data, fileName = "Reporte") => {
  if (!data || data.length === 0) return false;
  const doc = new jsPDF("landscape");
  const keys = Object.keys(data[0] || {}).slice(0, 10);
  const rows = data.map(d => keys.map(k => {
    let val = d[k];
    if (typeof val === "object" && val !== null) val = JSON.stringify(val).substring(0, 30);
    return String(val ?? "").substring(0, 45);
  }));
  doc.text(`Reporte Ensing CRM: ${fileName}`, 14, 15);
  doc.autoTable({
    startY: 20,
    head: [keys.map(k => k.toUpperCase())],
    body: rows,
    theme: "grid",
    styles: { fontSize: 7, cellPadding: 2 },
    headStyles: { fillColor: [17, 17, 17] }
  });
  doc.save(`${fileName}_${new Date().toISOString().split("T")[0]}.pdf`);
  return true;
};

export const generateWord = (data, fileName = "Reporte") => {
  if (!data || data.length === 0) return false;
  let html = "<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'><head><meta charset='utf-8'><title>Reporte CRM</title></head><body style='font-family:sans-serif;'>";
  html += `<h2>Reporte Ensing CRM: ${fileName}</h2><table border="1" style="border-collapse:collapse;width:100%;font-size:11px;">`;
  const keys = Object.keys(data[0] || {});
  html += "<thead><tr>" + keys.map(k => `<th style="background:#f4f4f5;padding:6px;text-align:left;">${k.toUpperCase()}</th>`).join("") + "</tr></thead><tbody>";
  data.forEach(row => {
    html += "<tr>" + keys.map(k => `<td style="padding:4px;">${typeof row[k] === "object" ? JSON.stringify(row[k] || "") : (row[k] ?? "")}</td>`).join("") + "</tr>";
  });
  html += "</tbody></table></body></html>";
  const blob = new Blob(["\ufeff", html], { type: "application/msword" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${fileName}_${new Date().toISOString().split("T")[0]}.doc`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return true;
};

export const generateMultiExcel = (db) => {
  const wb = XLSX.utils.book_new();
  let count = 0;
  Object.keys(db || {}).filter(k => Array.isArray(db[k]) && db[k].length > 0).forEach(k => {
    const ws = XLSX.utils.json_to_sheet(db[k]);
    XLSX.utils.book_append_sheet(wb, ws, k.substring(0, 31));
    count++;
  });
  if (count === 0) return false;
  XLSX.writeFile(wb, `Respaldo_Total_Ensing_${new Date().toISOString().split("T")[0]}.xlsx`);
  return true;
};

// ─── BASE DE CONOCIMIENTO: GUÍAS DEL SISTEMA ENSING CRM ──────────────────────
const CRM_HOWTO_KB = [
  {
    keys: ["whatsapp", "qr", "vincular whatsapp", "conectar whatsapp"],
    exclude: ["pipeline", "lead", "chat a pipeline"],
    module: "whatsapp", moduleLabel: "Abrir WhatsApp",
    title: "Cómo conectar tu cuenta de WhatsApp",
    steps: [
      "Ve al módulo WhatsApp en el menú izquierdo.",
      "Crea o selecciona tu canal de WhatsApp y espera a que aparezca el código QR en vivo desde tu servidor VPS.",
      "En tu teléfono abre WhatsApp → Dispositivos vinculados → Vincular un dispositivo y escanea el QR.",
      "Tus chats, audios, imágenes, videos y documentos sincronizarán en tiempo real."
    ]
  },
  {
    keys: ["vincular lead", "enviar chat", "whatsapp a pipeline", "chat a pipeline", "vincular un chat"],
    module: "whatsapp", moduleLabel: "Abrir WhatsApp",
    title: "Cómo vincular un chat de WhatsApp a un Pipeline",
    steps: [
      "Abre la conversación del cliente en el módulo WhatsApp.",
      "Haz clic en el botón superior «Vincular a Lead / Enviar a Pipeline».",
      "Verifica el número real detectado automáticamente, elige el Pipeline y la etapa inicial.",
      "El sistema creará automáticamente el Contacto y la Oportunidad enlazados al chat en vivo."
    ]
  },
  {
    keys: ["automatizacion", "automatizaciones", "cambio de etapa", "regla", "disparador", "workflow"],
    module: "workflows", moduleLabel: "Abrir Automatizaciones",
    title: "Cómo crear automatizaciones por cambio de etapa (De → A)",
    steps: [
      "Entra a Automatizaciones en el menú izquierdo y selecciona tu Pipeline.",
      "Haz clic en «+ Agregar regla» en la etapa destino y elige la acción (WhatsApp, Correo, Tarea, Webhook, Notificación, Scoring, etc.).",
      "En el panel derecho «Condiciones de Disparo», pulsa «+ Condición» y selecciona «Cambio de etapa (De → A)».",
      "Define Desde etapa → Hacia etapa, pulsa «Guardar Cambios» y pruébala con «Probar ahora» o activando «Modo Prueba»."
    ]
  },
  {
    keys: ["correo", "email", "smtp", "gmail", "outlook"],
    exclude: ["plantilla"],
    module: "email", moduleLabel: "Abrir Correo",
    title: "Cómo conectar tu correo electrónico",
    steps: [
      "Entra a Bandeja de Correo o Configuración → SMTP / IMAP.",
      "Conecta tu cuenta de Google Workspace / Gmail, Microsoft Outlook o servidor SMTP/IMAP corporativo.",
      "Una vez activa, podrás enviar y recibir correos directamente desde la Bandeja, desde cada Deal y mediante Automatizaciones."
    ]
  },
  {
    keys: ["plantilla", "plantillas", "variables"],
    module: "plantillas", moduleLabel: "Abrir Plantillas Email",
    title: "Cómo crear plantillas de correo con variables automáticas",
    steps: [
      "Abre Plantillas Email en el menú Comunicación y haz clic en «Nueva Plantilla».",
      "Define nombre interno, categoría y asunto.",
      "Usa los botones de variables ({nombre}, {empresa}, {titulo}, {valor}, {responsable}) para personalizar cada correo automáticamente.",
      "Previsualiza en la pestaña «Vista previa» y guarda."
    ]
  },
  {
    keys: ["formulario", "formularios", "landing", "captar leads", "captacion"],
    module: "formularios", moduleLabel: "Abrir Form Builder",
    title: "Cómo captar leads con Formularios y Landing Pages",
    steps: [
      "Entra a Form Builder o Landing Pages en la sección Captación Leads.",
      "Crea un nuevo formulario/página, personaliza los campos, elige el Pipeline destino y guarda.",
      "Pulsa «Copiar Link» para compartir la URL pública o insertarla en tus campañas; cada envío creará el lead en tu CRM."
    ]
  },
  {
    keys: ["factura", "facturacion", "cobrar"],
    module: "facturacion", moduleLabel: "Abrir Facturación",
    title: "Cómo emitir facturas en Ensing CRM",
    steps: [
      "Ve a Facturación en el menú izquierdo y haz clic en «Nueva Factura».",
      "Selecciona el cliente, agrega productos o conceptos, define el % de IVA y el método de pago.",
      "También puedes pedirme aquí mismo: «Crea una factura para [cliente] de [monto] dólares por [concepto]»."
    ]
  },
  {
    keys: ["soporte", "ayuda tecnica", "ticket"],
    module: "soporte", moduleLabel: "Abrir Soporte",
    title: "Soporte técnico de Ensing CRM",
    steps: [
      "Puedes contactar directamente con nuestro equipo por WhatsApp al +593 99 043 0890.",
      "También puedes revisar las preguntas frecuentes dentro del módulo Soporte ENSING."
    ]
  }
];

// ─── REDACTOR COMERCIAL INTELIGENTE + MANEJO DE OBJECIONES ───────────────────
function buildSmartDraft(rawText, db, lastContext) {
  const t = expandSlang(rawText);
  const vars = buildCrmVars(db);
  const contacto = findMentionedRecord(db.contactos || [], rawText, c => [c.nombre, c.email, c.telefono]) || lastContext.contacto || null;
  const deal = findMentionedRecord(db.deals || [], rawText, d => [d.titulo]) || (contacto ? (db.deals || []).find(d => d.contacto_id === contacto.id) : null) || lastContext.deal || null;
  const empresa = (deal?.empresa_id ? (db.empresas || []).find(e => e.id === deal.empresa_id) : null)
    || (contacto?.empresa_id ? (db.empresas || []).find(e => e.id === contacto.empresa_id) : null)
    || (contacto?.empresa ? { nombre: contacto.empresa } : null);

  const cName = contacto?.nombre || "[Nombre del cliente]";
  const dTitle = deal?.titulo || "nuestra propuesta";
  const dVal = deal?.valor ? money(deal.valor) : "[valor acordado]";
  const eName = empresa?.nombre ? ` de ${empresa.nombre}` : "";
  const me = vars.usuario;
  const isEmail = /\b(correo|email|mail)\b/.test(t);

  let category = "Seguimiento Comercial";
  let subject = `Seguimiento: ${dTitle}`;
  let body = "";

  if (/\b(caro|precio alto|muy costoso|descuento|rebaja|presupuesto|no tiene presupuesto|barato)\b/.test(t)) {
    category = "Respuesta a Objeción de Precio";
    subject = `Opciones de inversión para ${dTitle}`;
    body = `${vars.saludo_hora} ${cName}, entiendo perfectamente tu punto sobre la inversión de ${dVal} para ${dTitle}.\n\nMás que un gasto, nuestro enfoque está diseñado para que recuperes esa inversión en el menor tiempo posible mediante resultados medibles y acompañamiento directo. Si lo prefieres, podemos revisar un esquema por fases o facilidades de pago para ajustarnos a tu presupuesto actual sin sacrificar calidad.\n\n¿Te parece si conversamos 10 minutos hoy o mañana para estructurar la mejor alternativa?\n\nAtentamente,\n${me}`;
  } else if (/\b(lo va a pensar|pensarlo|lo voy a pensar|indeciso|duda|consultar con su socio)\b/.test(t)) {
    category = "Objeción: «Lo voy a pensar»";
    subject = `Resolviendo dudas sobre ${dTitle}`;
    body = `${vars.saludo_hora} ${cName}, respeto totalmente que quieras evaluarlo con calma.\n\nPara ayudarte a tomar la mejor decisión respecto a ${dTitle}, cuéntame con total confianza: ¿hay algún punto específico sobre el alcance, tiempos de entrega o condiciones de ${dVal} que te gustaría aclarar? Así te envío la información exacta para que puedas revisarla sin pendientes.\n\nQuedo atento,\n${me}`;
  } else if (/\b(no\s+(?:me\s+|nos\s+)?responde|no\s+(?:me\s+|nos\s+)?contesta|en visto|frio|reactivar|reactivacion|desaparecio|ignora)\b/.test(t)) {
    category = "Reactivación de Cliente Sin Respuesta";
    subject = `¿Seguimos adelante con ${dTitle}?`;
    body = `${vars.saludo_hora} ${cName}, espero que te encuentres muy bien.\n\nTe escribo brevemente para saber si ${dTitle} sigue siendo prioridad para ti${eName} este mes, o si prefieres que retomemos la conversación en una fecha posterior. Con un simple «sí» o la fecha que te convenga me organizo para no interrumpirte.\n\nUn saludo cordial,\n${me}`;
  } else if (/\b(competencia|otro proveedor|mas barato en otro lado)\b/.test(t)) {
    category = "Objeción frente a Competencia";
    subject = `Diferenciales clave en ${dTitle}`;
    body = `${vars.saludo_hora} ${cName}, qué bueno que estés comparando opciones para asegurarte la mejor decisión.\n\nNuestro diferencial en ${dTitle} no es solo el entregable inicial, sino el soporte continuo, cumplimiento garantizado y personalización real para las metas${eName}. Si me compartes qué aspectos valoras más de la otra propuesta, con gusto te muestro exactamente cómo los cubrimos o superamos.\n\nSaludos,\n${me}`;
  } else if (/\b(cobro|cobranza|pago pendiente|factura vencida|recordatorio de pago)\b/.test(t)) {
    category = "Recordatorio Formal de Pago";
    subject = `Recordatorio cordial de pago — ${dTitle}`;
    body = `${vars.saludo_hora} ${cName}, espero que estés teniendo una excelente semana.\n\nTe comparto un recordatorio cordial sobre el saldo pendiente correspondiente a ${dTitle} por ${dVal}. Si ya realizaste la transferencia, por favor compártenos el comprobante para registrarlo de inmediato; de lo contrario, indícanos si necesitas nuevamente los datos bancarios o la factura.\n\nMuchas gracias por tu atención,\n${me}`;
  } else if (/\b(reunion|cita|confirmar|confirmacion|agendar|llamada)\b/.test(t)) {
    category = "Confirmación de Reunión";
    subject = `Confirmación de reunión — ${dTitle}`;
    body = `${vars.saludo_hora} ${cName}, te escribo para confirmar nuestra reunión respecto a ${dTitle}.\n\nPor favor confírmame si el horario acordado sigue funcionando para ti o si prefieres que lo ajustemos. Tendré listo todo el detalle para aprovechar al máximo tu tiempo.\n\nSaludos cordiales,\n${me}`;
  } else if (/\b(bienvenida|nuevo cliente|agradecimiento|postventa|gracias por comprar|cerrado)\b/.test(t)) {
    category = "Bienvenida y Postventa";
    subject = `¡Bienvenido! Próximos pasos para ${dTitle}`;
    body = `${vars.saludo_hora} ${cName}, muchas gracias por la confianza depositada en nosotros para ${dTitle}.\n\nA partir de este momento quedo como tu punto de contacto directo para coordinar el inicio y asegurar que cada etapa se cumpla con excelencia. En breve te compartiré el cronograma con los siguientes pasos.\n\nUn cordial saludo,\n${me}`;
  } else if (/\b(propuesta|cotizacion|presentacion|oferta)\b/.test(t)) {
    category = "Envío de Propuesta Comercial";
    subject = `Propuesta comercial: ${dTitle}`;
    body = `${vars.saludo_hora} ${cName}, conforme a lo conversado te comparto la propuesta formal para ${dTitle} con una inversión estimada de ${dVal}.\n\nIncluye el detalle completo de entregables, tiempos y acompañamiento. Quedo a tu disposición para revisarla juntos y realizar cualquier ajuste que necesites${eName}.\n\nQuedo atento a tus comentarios,\n${me}`;
  } else if (/\b(disculpa|demora|retraso|error)\b/.test(t)) {
    category = "Disculpa Corporativa";
    subject = `Actualización prioritaria sobre ${dTitle}`;
    body = `${vars.saludo_hora} ${cName}, te ofrezco una disculpa sincera por el inconveniente presentado en ${dTitle}.\n\nYa estamos atendiendo personalmente tu caso con prioridad absoluta para darte una solución definitiva hoy mismo. Agradezco mucho tu paciencia y confianza; te mantendré informado paso a paso.\n\nAtentamente,\n${me}`;
  } else {
    body = `${vars.saludo_hora} ${cName}, espero que te encuentres muy bien.\n\nQuería dar seguimiento a ${dTitle}${deal?.valor ? ` (${dVal})` : ""} y saber si tienes alguna consulta adicional o si podemos coordinar el siguiente paso esta semana.\n\nQuedo atento a tu respuesta,\n${me}`;
  }

  return {
    ok: true,
    badge: category,
    cardType: "draft_message",
    title: isEmail ? `Borrador de correo listo${contacto ? ` para ${contacto.nombre}` : ""}` : `Mensaje redactado${contacto ? ` para ${contacto.nombre}` : ""}`,
    detail: `Personalizado automáticamente con los datos reales de tu CRM.`,
    data: {
      subject,
      body,
      channel: isEmail ? "email" : "whatsapp",
      contacto,
      deal
    },
    suggestions: [
      contacto?.telefono ? `Envía un WhatsApp a ${contacto.nombre}` : "Ver todos mis contactos",
      "Redacta respuesta si dice que está caro",
      "Redacta mensaje de reactivación",
      "¿Qué debo hacer hoy?"
    ],
    updatedContext: { ...(contacto ? { contacto } : {}), ...(deal ? { deal } : {}) }
  };
}

// ─── CALCULADORA FINANCIERA, PORCENTAJES, IVA Y MÁRGENES ─────────────────────
function tryFinancialCalculation(rawText = "") {
  const t = expandSlang(rawText);

  // 1. IVA (ej. "1200 mas iva", "calcula 500 + iva 15%")
  const ivaMatch = t.match(/(\d+(?:[.,]\d+)?)\s*(?:\+|mas|con)\s*iva(?:\s*(\d+))?/);
  if (ivaMatch) {
    const base = parseFloat(ivaMatch[1].replace(",", "."));
    const pct = ivaMatch[2] ? parseFloat(ivaMatch[2]) : 15;
    const iva = +(base * pct / 100).toFixed(2);
    const total = +(base + iva).toFixed(2);
    return {
      ok: true, badge: "Cálculo IVA", cardType: "kpis",
      title: `Cálculo de ${money(base)} + IVA (${pct}%)`,
      data: [
        { label: "Subtotal", value: money(base) },
        { label: `IVA (${pct}%)`, value: money(iva) },
        { label: "Total con IVA", value: money(total) }
      ],
      suggestions: [`Crea una factura de ${base} dólares`, "Abrir cotizador"]
    };
  }

  // 2. Descuento (ej. "2500 con 20% de descuento")
  const descMatch = t.match(/(\d+(?:[.,]\d+)?)\s*(?:con|menos|-)\s*(\d+(?:[.,]\d+)?)\s*%?\s*(?:de\s*)?(?:descuento|dto|off)/);
  if (descMatch) {
    const base = parseFloat(descMatch[1].replace(",", "."));
    const pct = parseFloat(descMatch[2].replace(",", "."));
    const ahorro = +(base * pct / 100).toFixed(2);
    const finalVal = +(base - ahorro).toFixed(2);
    return {
      ok: true, badge: "Cálculo Descuento", cardType: "kpis",
      title: `${money(base)} con ${pct}% de descuento`,
      data: [
        { label: "Precio Original", value: money(base) },
        { label: `Descuento (${pct}%)`, value: `-${money(ahorro)}` },
        { label: "Precio Final", value: money(finalVal) }
      ],
      suggestions: [`Calcula ${finalVal} más IVA`, "Abrir cotizador"]
    };
  }

  // 3. Porcentaje directo (ej. "cuanto es el 15% de 3500")
  const pctMatch = t.match(/(\d+(?:[.,]\d+)?)\s*(?:%|por ciento|porciento)\s*de\s*(\d+(?:[.,]\d+)?)/);
  if (pctMatch) {
    const pct = parseFloat(pctMatch[1].replace(",", "."));
    const base = parseFloat(pctMatch[2].replace(",", "."));
    const res = +(base * pct / 100).toFixed(2);
    return {
      ok: true, badge: "Cálculo Porcentaje", cardType: "kpis",
      title: `El ${pct}% de ${base.toLocaleString("en-US")} es ${res.toLocaleString("en-US")}`,
      data: [
        { label: "Base", value: base.toLocaleString("en-US") },
        { label: `${pct}%`, value: res.toLocaleString("en-US") },
        { label: "Base + %", value: (base + res).toLocaleString("en-US") },
        { label: "Base - %", value: (base - res).toLocaleString("en-US") }
      ]
    };
  }

  // 4. Margen de ganancia (ej. "margen si vendo en 1000 y cuesta 650")
  const marginMatch = t.match(/(?:vendo|venta|precio).*?(\d+(?:[.,]\d+)?).*?(?:cuesta|costo|compra).*?(\d+(?:[.,]\d+)?)/);
  if (marginMatch) {
    const venta = parseFloat(marginMatch[1].replace(",", "."));
    const costo = parseFloat(marginMatch[2].replace(",", "."));
    const utilidad = +(venta - costo).toFixed(2);
    const margen = venta > 0 ? Math.round((utilidad / venta) * 100) : 0;
    const roi = costo > 0 ? Math.round((utilidad / costo) * 100) : 0;
    return {
      ok: true, badge: "Análisis de Margen", cardType: "kpis",
      title: `Rentabilidad sobre venta de ${money(venta)}`,
      data: [
        { label: "Utilidad Neta", value: money(utilidad) },
        { label: "Margen s/ Venta", value: `${margen}%` },
        { label: "ROI s/ Costo", value: `${roi}%` }
      ]
    };
  }

  // 5. Operación aritmética simple (ej. "cuanto es 450 x 12" o "calcula 1500 / 3")
  const arithMatch = rawText.match(/(\d+(?:\.\d+)?)\s*([+\-*/xX×÷])\s*(\d+(?:\.\d+)?)/);
  if (arithMatch && /\b(cuanto|calcula|calcular|multiplica|divide|suma|resta|=|\+|\*|\/|x)\b/i.test(rawText)) {
    const a = parseFloat(arithMatch[1]), op = arithMatch[2].toLowerCase(), b = parseFloat(arithMatch[3]);
    let r = 0;
    if (op === "+") r = a + b;
    else if (op === "-") r = a - b;
    else if (op === "*" || op === "x" || op === "×") r = a * b;
    else if ((op === "/" || op === "÷") && b !== 0) r = +(a / b).toFixed(2);
    return {
      ok: true, badge: "Calculadora",
      title: `Resultado: ${r.toLocaleString("en-US")}`,
      detail: `${a.toLocaleString("en-US")} ${op} ${b.toLocaleString("en-US")} = ${r.toLocaleString("en-US")}`
    };
  }
  return null;
}

// ─── MAPA DE MÓDULOS ─────────────────────────────────────────────────────────
const MODULE_ALIASES = [
  { id: "dashboard", label: "Control Center", keys: ["dashboard", "inicio", "panel", "control center", "portada", "principal"] },
  { id: "pipeline", label: "Pipeline (Kanban)", keys: ["pipeline", "kanban", "embudo", "tablero"] },
  { id: "deals", label: "Deals / Oportunidades", keys: ["deals", "oportunidades", "negocios", "tratos", "ventas"] },
  { id: "contactos", label: "Directorio Contactos", keys: ["contactos", "clientes", "leads", "prospectos", "directorio"] },
  { id: "empresas", label: "Empresas", keys: ["empresas", "companias", "organizaciones", "cuentas"] },
  { id: "actividades", label: "Registro Actividades", keys: ["actividades", "llamadas", "reuniones", "bitacora"] },
  { id: "tareas", label: "Gestión de Tareas", keys: ["tareas", "pendientes", "recordatorios"] },
  { id: "catalogo", label: "Catálogo & Precios", keys: ["catalogo", "productos", "servicios", "precios"] },
  { id: "tienda", label: "Tienda", keys: ["tienda", "store"] },
  { id: "facturacion", label: "Facturación", keys: ["facturacion", "facturas", "cobros"] },
  { id: "finanzas", label: "Finanzas & Comisiones", keys: ["finanzas", "gastos", "comisiones", "rentabilidad"] },
  { id: "email", label: "Bandeja de Correo", keys: ["correo", "correos", "email", "emails", "bandeja", "inbox", "gmail", "outlook"] },
  { id: "whatsapp", label: "WhatsApp", keys: ["whatsapp", "chat"] },
  { id: "telegram", label: "Telegram", keys: ["telegram"] },
  { id: "instagram", label: "Instagram", keys: ["instagram"] },
  { id: "facebook", label: "Facebook", keys: ["facebook", "messenger"] },
  { id: "plantillas", label: "Plantillas Email", keys: ["plantillas", "templates", "plantillas email", "plantillas de correo"] },
  { id: "email_sequences", label: "Secuencias Email", keys: ["secuencias", "campanas", "cadencias"] },
  { id: "calendario", label: "Calendario Global", keys: ["calendario", "agenda", "citas"] },
  { id: "documentos", label: "Gestión Documental", keys: ["documentos", "archivos", "contratos", "firmas"] },
  { id: "workflows", label: "Automatizaciones", keys: ["automatizaciones", "workflows", "flujos", "reglas", "disparadores"] },
  { id: "notas", label: "Notas Internas", keys: ["notas", "apuntes"] },
  { id: "playbook", label: "Sales Playbook", keys: ["playbook", "guia de ventas", "wiki"] },
  { id: "reportes", label: "Reportes Analíticos", keys: ["reportes", "graficos", "analitica", "estadisticas"] },
  { id: "hygiene", label: "Limpieza de Datos", keys: ["limpieza", "duplicados", "higiene"] },
  { id: "formularios", label: "Form Builder", keys: ["formularios", "form builder", "forms"] },
  { id: "websites", label: "Landing Pages", keys: ["landing", "landings", "landing pages", "sitio web", "pagina web", "websites"] },
  { id: "config", label: "Configuración", keys: ["configuracion", "ajustes", "perfil", "equipo", "usuarios", "planes"] },
  { id: "soporte", label: "Soporte ENSING", keys: ["soporte", "ayuda tecnica", "ticket"] },
];

// ─── EJECUTOR UNIVERSAL DE ACCIONES Y ASESORÍA INTELIGENTE ───────────────────
export async function executeTool(tool, args = {}, ctx = {}) {
  const { db, setDb, guardarEnSupa, eliminarDeSupa, setModulo, setFocusDealId, setFocusContactoId, recargar, applyTheme, lastContext = {} } = ctx;
  const vars = buildCrmVars(db);
  const { hoy, allStages } = vars;
  const apiBase = getApiUrl(db);

  const resolveContact = (nameOrId) => {
    if (nameOrId) {
      const exact = (db.contactos || []).find(c => c.id === nameOrId);
      if (exact) return exact;
      const found = findMentionedRecord(db.contactos || [], String(nameOrId), c => [c.nombre, c.email, c.telefono]);
      if (found) return found;
    }
    return lastContext.contacto || null;
  };
  const resolveDeal = (nameOrId) => {
    if (nameOrId) {
      const exact = (db.deals || []).find(d => d.id === nameOrId);
      if (exact) return exact;
      const found = findMentionedRecord(db.deals || [], String(nameOrId), d => [d.titulo]);
      if (found) return found;
    }
    return lastContext.deal || null;
  };
  const resolveCompany = (nameOrId) => {
    if (nameOrId) {
      const exact = (db.empresas || []).find(e => e.id === nameOrId);
      if (exact) return exact;
      const found = findMentionedRecord(db.empresas || [], String(nameOrId), e => [e.nombre]);
      if (found) return found;
    }
    return lastContext.empresa || null;
  };

  try {
    switch (tool) {
      // ── PLAN DE ACCIÓN DIARIO / ASESORÍA INTELIGENTE ──────────────────────
      case "daily_briefing": {
        const items = [];
        if (vars.tareas_vencidas.length > 0) {
          items.push({ primary: `1. Atender ${vars.tareas_vencidas.length} tarea(s) vencida(s)`, secondary: `Prioridad crítica: "${vars.tareas_vencidas[0].titulo}" (venció ${vars.tareas_vencidas[0].vencimiento}).` });
        }
        if (vars.tareas_hoy.length > 0) {
          items.push({ primary: `Completar ${vars.tareas_hoy.length} tarea(s) programada(s) para hoy`, secondary: vars.tareas_hoy.slice(0, 3).map(t => t.titulo).join(" · ") });
        }
        if (vars.deal_mayor) {
          const st = vars.stageMap.get(vars.deal_mayor.etapa_id)?.nombre || "En curso";
          items.push({ primary: `Impulsar oportunidad clave: "${vars.deal_mayor.titulo}" (${money(vars.deal_mayor.valor)})`, secondary: `Etapa actual: ${st}. Un seguimiento oportuno puede acelerar el cierre.` });
        }
        if (vars.deals_frios.length > 0) {
          items.push({ primary: `Reactivar ${vars.deals_frios.length} negocio(s) sin movimiento reciente`, secondary: `Ej: "${vars.deals_frios[0].titulo}". Pídeme redactar un mensaje de reactivación.` });
        }
        if (vars.deals_sin_valor.length > 0) {
          items.push({ primary: `Completar monto en ${vars.deals_sin_valor.length} oportunidad(es) sin valor`, secondary: "Asignar valor real mejora la precisión de tu pronóstico financiero." });
        }
        if (items.length === 0) {
          items.push({ primary: "Tu operación está al día y sin pendientes críticos", secondary: `Pipeline activo: ${money(vars.valor_activo)} en ${vars.deals_activos.length} negocios. Excelente momento para prospectar nuevos leads.` });
        }
        return {
          ok: true, badge: "Plan de Acción Diario", cardType: "list",
          title: `${vars.saludo_hora}, ${vars.primer_nombre}. Esto es lo más prioritario para hoy:`,
          detail: `Resumen en vivo: ${vars.deals_activos.length} negocios activos (${money(vars.valor_activo)}) · ${vars.tareas_pendientes.length} tareas pendientes · ${vars.contactos.length} contactos.`,
          data: items,
          suggestions: [
            vars.deal_mayor ? `¿Cómo cierro ${vars.deal_mayor.titulo}?` : "Dame consejos para vender más",
            vars.contacto_top ? `Redacta un seguimiento para ${vars.contacto_top.nombre}` : "Redacta un mensaje de seguimiento",
            "Hazme un diagnóstico de mi CRM",
            "¿Cómo están las finanzas?"
          ]
        };
      }

      // ── RADIOGRAFÍA 360° DE CONTACTO / DEAL / EMPRESA ─────────────────────
      case "dossier_360": {
        if (args.contacto_id) {
          const c = resolveContact(args.contacto_id);
          if (c) {
            const cDeals = vars.deals.filter(d => d.contacto_id === c.id);
            const cTareas = vars.tareas.filter(t => t.contacto_id === c.id && t.estado !== "completada");
            const cActs = vars.actividades.filter(a => a.contacto_id === c.id || a.contactoId === c.id);
            const totalVal = cDeals.reduce((s, d) => s + (Number(d.valor) || 0), 0);
            const emp = c.empresa_id ? vars.empresas.find(e => e.id === c.empresa_id) : null;
            const listData = [
              { primary: "Datos de contacto", secondary: `Tel: ${c.telefono || "Sin teléfono"} · Email: ${c.email || "Sin correo"} · Estado: ${(c.estado || "lead").toUpperCase()} · Score: ${c.score || 0}/100` },
              ...(emp || c.empresa ? [{ primary: "Empresa asociada", secondary: emp ? `${emp.nombre}${emp.industria ? ` (${emp.industria})` : ""}` : c.empresa }] : []),
              { primary: `Oportunidades vinculadas (${cDeals.length})`, secondary: cDeals.length ? cDeals.map(d => `${d.titulo} (${money(d.valor)} · ${vars.stageMap.get(d.etapa_id)?.nombre || "Etapa"})`).join(" | ") : "Aún no tiene negocios vinculados." },
              { primary: `Tareas pendientes (${cTareas.length}) · Actividades (${cActs.length})`, secondary: cTareas.length ? `Próxima: ${cTareas[0].titulo} (${cTareas[0].vencimiento})` : "Sin tareas pendientes." }
            ];
            return {
              ok: true, badge: "Radiografía 360°", cardType: "list",
              title: `${c.nombre} — Valor en pipeline: ${money(totalVal)}`,
              data: listData,
              navAction: { label: "Abrir perfil completo", run: () => { setFocusContactoId?.(c.id); setModulo?.("contactos"); } },
              suggestions: [
                `Redacta un WhatsApp de seguimiento para ${c.nombre}`,
                `Recuérdame llamar a ${c.nombre} mañana`,
                `Cambia a ${c.nombre} a cliente`,
                cDeals[0] ? `¿Cómo cierro ${cDeals[0].titulo}?` : `Crea un negocio para ${c.nombre}`
              ],
              updatedContext: { contacto: c, ...(cDeals[0] ? { deal: cDeals[0] } : {}) }
            };
          }
        }
        if (args.deal_id) {
          const d = resolveDeal(args.deal_id);
          if (d) {
            const c = d.contacto_id ? vars.contactos.find(x => x.id === d.contacto_id) : null;
            const pl = vars.pipelines.find(p => p.id === d.pipeline_id);
            const st = vars.stageMap.get(d.etapa_id);
            const dTareas = vars.tareas.filter(t => t.deal_id === d.id && t.estado !== "completada");
            return {
              ok: true, badge: "Detalle de Negocio", cardType: "list",
              title: `${d.titulo} — ${money(d.valor)}`,
              data: [
                { primary: "Ubicación en embudo", secondary: `Pipeline: ${pl?.nombre || "Principal"} · Etapa: ${st?.nombre || "Inicial"} · Probabilidad: ${d.prob || 0}%` },
                { primary: "Contacto y Responsable", secondary: `Contacto: ${c ? `${c.nombre} (${c.telefono || c.email || "sin datos"})` : "Sin contacto"} · Asesor: ${d.responsable || "Sin asignar"}` },
                { primary: "Seguimiento", secondary: `${dTareas.length} tarea(s) pendiente(s) · Cierre estimado: ${d.fecha_cierre || "No definido"}${d.notas ? ` · Notas: ${d.notas.slice(0, 80)}` : ""}` }
              ],
              navAction: { label: "Abrir negocio", run: () => { setFocusDealId?.(d.id); setModulo?.("pipeline"); } },
              suggestions: [
                `Mueve ${d.titulo} a Ganado`,
                `¿Cómo cierro ${d.titulo}?`,
                c ? `Redacta una propuesta para ${c.nombre}` : "Redacta una propuesta comercial",
                `Crea una factura de ${d.valor || 1000} dólares${c ? ` para ${c.nombre}` : ""}`
              ],
              updatedContext: { deal: d, ...(c ? { contacto: c } : {}) }
            };
          }
        }
        if (args.empresa_id) {
          const emp = resolveCompany(args.empresa_id);
          if (emp) {
            const empContacts = vars.contactos.filter(c => c.empresa_id === emp.id || norm(c.empresa || "") === norm(emp.nombre));
            const empDeals = vars.deals.filter(d => d.empresa_id === emp.id);
            const val = empDeals.reduce((s, d) => s + (Number(d.valor) || 0), 0);
            return {
              ok: true, badge: "Ficha de Empresa", cardType: "list",
              title: `${emp.nombre}${emp.industria ? ` · ${emp.industria}` : ""}`,
              data: [
                { primary: "Perfil corporativo", secondary: `Ingresos anuales: ${emp.ingresos_anuales || "No registrados"} · Web: ${emp.sitio || "No registrada"}` },
                { primary: `Contactos (${empContacts.length})`, secondary: empContacts.length ? empContacts.map(c => c.nombre).join(", ") : "Sin contactos vinculados." },
                { primary: `Negocios (${empDeals.length})`, secondary: `Valor acumulado: ${money(val)}` }
              ],
              navAction: { label: "Ir a Empresas", run: () => setModulo?.("empresas") },
              updatedContext: { empresa: emp }
            };
          }
        }
        return { ok: false, title: "Indícame el nombre del contacto, negocio o empresa que quieres revisar." };
      }

      // ── DIAGNÓSTICO & COACHING DE VENTAS ──────────────────────────────────
      case "sales_coaching": {
        const deal = args.deal_id ? resolveDeal(args.deal_id) : null;
        if (deal) {
          const c = deal.contacto_id ? vars.contactos.find(x => x.id === deal.contacto_id) : null;
          const st = vars.stageMap.get(deal.etapa_id)?.nombre || "Inicial";
          const tips = [
            { primary: `Diagnóstico de "${deal.titulo}" (${money(deal.valor)})`, secondary: `Etapa actual: ${st} (${deal.prob || 0}% probabilidad).${!c ? " Alerta: aún no tiene contacto vinculado." : ` Contacto principal: ${c.nombre}.`}` },
            { primary: "Paso 1 — Confirma el criterio de decisión", secondary: "Envía un mensaje breve validando si el alcance y la fecha de inicio siguen alineados con su objetivo." },
            { primary: "Paso 2 — Reduce la fricción del cierre", secondary: `Propón un siguiente paso concreto (llamada de 10 min o envío de factura/propuesta formal por ${money(deal.valor)}).` },
            { primary: "Paso 3 — Deja recordatorio y automatización", secondary: "Agenda una tarea de seguimiento a 48 horas para no perder ritmo." }
          ];
          return {
            ok: true, badge: "Estrategia de Cierre", cardType: "list",
            title: `Plan recomendado para cerrar "${deal.titulo}"`,
            data: tips,
            suggestions: [
              c ? `Redacta un seguimiento para ${c.nombre}` : "Redacta un mensaje de cierre",
              `Recuérdame hacer seguimiento a ${deal.titulo} en 2 días`,
              `Mueve ${deal.titulo} a Ganado`
            ],
            updatedContext: { deal, ...(c ? { contacto: c } : {}) }
          };
        }

        const findings = [];
        findings.push({ primary: `Tasa de conversión actual: ${vars.tasa_conversion}%`, secondary: `${vars.deals_ganados.length} ganados vs ${vars.deals_perdidos.length} perdidos · Ticket promedio: ${money(vars.ticket_promedio)}.` });
        if (vars.deals_frios.length > 0) findings.push({ primary: `Oportunidad rápida: ${vars.deals_frios.length} negocio(s) enfriándose`, secondary: `Reactiva "${vars.deals_frios[0].titulo}" hoy con un WhatsApp breve y directo.` });
        if (vars.deals_sin_valor.length > 0) findings.push({ primary: `Datos incompletos: ${vars.deals_sin_valor.length} negocio(s) con valor $0`, secondary: "Asigna el monto estimado para medir el potencial real de tu embudo." });
        if (vars.deals_sin_contacto.length > 0) findings.push({ primary: `${vars.deals_sin_contacto.length} negocio(s) sin contacto enlazado`, secondary: "Vincular el contacto habilita los envíos automáticos de WhatsApp y correo." });
        if (vars.tareas_vencidas.length > 0) findings.push({ primary: `${vars.tareas_vencidas.length} tarea(s) vencida(s)`, secondary: "Resolver los seguimientos atrasados es la forma más rápida de rescatar cierres." });
        if (vars.automatizaciones.length === 0) findings.push({ primary: "Automatización comercial pendiente", secondary: "Aún no tienes reglas automáticas activas. Puedo crearte una al instante para dar seguimiento automático al cambiar de etapa." });

        return {
          ok: true, badge: "Diagnóstico Comercial", cardType: "list",
          title: `Diagnóstico en vivo de tu CRM — ${vars.primer_nombre}`,
          detail: `Valor activo en pipeline: ${money(vars.valor_activo)} · Ventas ganadas: ${money(vars.ventas_ganadas)} · Margen neto: ${money(vars.margen_neto)}.`,
          data: findings,
          suggestions: [
            "¿Qué debo hacer hoy?",
            "Redacta un mensaje para reactivar clientes fríos",
            "Crea una automatización cuando pase de Nuevo Lead a En Proceso enviar WhatsApp",
            "¿Quién es mi mejor cliente?"
          ]
        };
      }

      // ── RANKINGS Y COMPARATIVAS ───────────────────────────────────────────
      case "rankings_query": {
        if (args.kind === "top_clients") {
          const top = vars.contactRanking.slice(0, 6);
          return {
            ok: true, badge: "Ranking de Clientes", cardType: "list",
            title: top.length ? `Tus mejores clientes (${top.length})` : "Aún no hay contactos registrados",
            data: top.map((r, i) => ({
              primary: `#${i + 1} ${r.contacto.nombre}`,
              secondary: `${r.dealsCount} negocio(s) · Valor: ${money(r.totalVal)} · Score: ${r.score}/100 · Estado: ${r.contacto.estado || "lead"}`
            })),
            suggestions: top[0] ? [`Háblame de ${top[0].contacto.nombre}`, `Redacta un seguimiento para ${top[0].contacto.nombre}`] : ["Crear nuevo contacto"]
          };
        }
        if (args.kind === "top_deals") {
          const top = [...vars.deals].sort((a, b) => (Number(b.valor) || 0) - (Number(a.valor) || 0)).slice(0, 6);
          return {
            ok: true, badge: "Top Oportunidades", cardType: "list",
            title: top.length ? `Negocios de mayor valor (${top.length})` : "Aún no tienes negocios creados",
            data: top.map((d, i) => ({
              primary: `#${i + 1} ${d.titulo} — ${money(d.valor)}`,
              secondary: `Etapa: ${vars.stageMap.get(d.etapa_id)?.nombre || "Sin etapa"} · Responsable: ${d.responsable || "Sin asignar"}`
            })),
            suggestions: top[0] ? [`Háblame de ${top[0].titulo}`, `¿Cómo cierro ${top[0].titulo}?`] : ["Crea un negocio de 2000 dólares"]
          };
        }
        if (args.kind === "by_stage") {
          const pl = vars.pipelines[0];
          const rows = (pl?.etapas || []).map(et => {
            const etDeals = vars.deals.filter(d => d.etapa_id === et.id);
            const sum = etDeals.reduce((s, d) => s + (Number(d.valor) || 0), 0);
            return { primary: `${et.nombre} (${etDeals.length} negocios)`, secondary: `Monto acumulado: ${money(sum)} · Probabilidad: ${et.probabilidad || 0}%` };
          });
          return { ok: true, badge: "Embudo por Etapa", cardType: "list", title: `Distribución del pipeline "${pl?.nombre || ""}"`, data: rows, navAction: { label: "Abrir Pipeline", run: () => setModulo?.("pipeline") } };
        }
        if (args.kind === "by_rep") {
          const map = {};
          vars.deals.forEach(d => {
            const k = d.responsable || "Sin asignar";
            if (!map[k]) map[k] = { count: 0, total: 0, won: 0 };
            map[k].count++;
            map[k].total += Number(d.valor) || 0;
            if (vars.deals_ganados.some(g => g.id === d.id)) map[k].won += Number(d.valor) || 0;
          });
          const rows = Object.entries(map).sort((a, b) => b[1].total - a[1].total).map(([rep, st]) => ({
            primary: rep,
            secondary: `${st.count} negocio(s) · Pipeline: ${money(st.total)} · Ganado: ${money(st.won)}`
          }));
          return { ok: true, badge: "Rendimiento por Asesor", cardType: "list", title: "Ranking del equipo comercial", data: rows };
        }
        // Conteo específico de cualquier entidad
        const counts = [
          { label: "Contactos", value: vars.contactos.length },
          { label: "Empresas", value: vars.empresas.length },
          { label: "Negocios", value: vars.deals.length },
          { label: "Tareas Pend.", value: vars.tareas_pendientes.length },
          { label: "Productos", value: vars.productos.length },
          { label: "Facturas", value: vars.facturas.length },
          { label: "Automatizaciones", value: vars.automatizaciones.length },
          { label: "Plantillas Email", value: vars.plantillas.length }
        ];
        return {
          ok: true, badge: "Inventario del CRM", cardType: "kpis",
          title: `Conteo completo de tu sistema`,
          data: counts,
          suggestions: ["Dame el resumen ejecutivo del CRM", "¿Quién es mi mejor cliente?", "Exportar respaldo completo"]
        };
      }

      // ── GUÍA DEL SISTEMA ENSING CRM ───────────────────────────────────────
      case "crm_howto": {
        const entry = args.entry;
        return {
          ok: true, badge: "Guía Ensing CRM", cardType: "list",
          title: entry.title,
          data: entry.steps.map((s, i) => ({ primary: `Paso ${i + 1}`, secondary: s })),
          navAction: entry.module ? { label: entry.moduleLabel || "Abrir módulo", run: () => setModulo?.(entry.module) } : undefined,
          suggestions: ["¿Qué puedes hacer por mí?", "Dame el resumen del CRM"]
        };
      }

      // ── REDACCIÓN INTELIGENTE ─────────────────────────────────────────────
      case "draft_message":
        return buildSmartDraft(args.rawText || "", db, lastContext);

      // ── NAVEGACIÓN ────────────────────────────────────────────────────────
      case "navigate": {
        if (args.contacto_id || args.open_contact) {
          const c = resolveContact(args.contacto_id || args.open_contact);
          if (c && setFocusContactoId && setModulo) {
            setFocusContactoId(c.id);
            setModulo("contactos");
            return { ok: true, badge: "Navegación", title: `Abriendo el perfil de ${c.nombre}`, updatedContext: { contacto: c } };
          }
        }
        if (args.deal_id || args.open_deal) {
          const d = resolveDeal(args.deal_id || args.open_deal);
          if (d && setFocusDealId && setModulo) {
            setFocusDealId(d.id);
            setModulo("pipeline");
            return { ok: true, badge: "Navegación", title: `Abriendo la oportunidad "${d.titulo}"`, updatedContext: { deal: d } };
          }
        }
        const mod = MODULE_ALIASES.find(m => m.id === args.module) || MODULE_ALIASES[0];
        if (setModulo) setModulo(mod.id);
        return { ok: true, badge: "Navegación", title: `Listo, abrí ${mod.label}.` };
      }

      // ── CONTACTO CRUD ─────────────────────────────────────────────────────
      case "create_contact": {
        const nombre = (args.nombre || "").trim();
        if (!nombre) {
          return {
            ok: true, badge: "Nuevo Contacto", cardType: "form_contact",
            title: "Completa los datos para registrar el contacto (o dímelos en una frase):",
            detail: 'Ejemplo: "Crea un contacto María López teléfono 0991234567 correo maria@empresa.com"'
          };
        }
        const emp = args.empresa ? resolveCompany(args.empresa) : null;
        const nuevo = {
          id: "c" + uid(),
          nombre,
          telefono: args.telefono || "",
          email: args.email || "",
          empresa: emp?.nombre || args.empresa || "",
          empresa_id: emp?.id || null,
          cargo: args.cargo || "",
          estado: args.estado || "lead",
          fuente: args.fuente || "Asistente Ensing",
          responsable: args.responsable || db.usuario?.name || "",
          score: Number(args.score || 20),
          creado: hoy
        };
        const { error } = await guardarEnSupa("contactos", nuevo);
        if (error) throw error;
        setDb?.(d => ({ ...d, contactos: [nuevo, ...(d.contactos || [])] }));
        return {
          ok: true, badge: "Contacto creado",
          title: `Contacto "${nuevo.nombre}" registrado correctamente`,
          detail: [nuevo.telefono, nuevo.email, nuevo.empresa].filter(Boolean).join(" · ") || "Guardado en tu directorio.",
          navAction: { label: "Ver perfil", run: () => { setFocusContactoId?.(nuevo.id); setModulo?.("contactos"); } },
          suggestions: [
            `Redacta un mensaje de bienvenida para ${nuevo.nombre}`,
            `Crea un negocio para ${nuevo.nombre}`,
            `Recuérdame llamar a ${nuevo.nombre} mañana`
          ],
          updatedContext: { contacto: nuevo }
        };
      }

      case "update_contact": {
        const c = resolveContact(args.target || args.nombre);
        if (!c) return { ok: false, title: "No encontré ese contacto en tu directorio.", suggestions: vars.contactos.slice(0, 3).map(x => `Háblame de ${x.nombre}`) };
        const patch = {};
        if (args.telefono) patch.telefono = args.telefono;
        if (args.email) patch.email = args.email;
        if (args.estado) patch.estado = args.estado;
        if (args.cargo) patch.cargo = args.cargo;
        if (args.empresa) {
          const emp = resolveCompany(args.empresa);
          patch.empresa = emp?.nombre || args.empresa;
          if (emp) patch.empresa_id = emp.id;
        }
        if (args.score_delta !== undefined) patch.score = Math.max(0, Math.min(100, (Number(c.score) || 0) + Number(args.score_delta)));
        else if (args.score !== undefined) patch.score = Math.max(0, Math.min(100, Number(args.score)));
        const updated = { ...c, ...patch };
        const { error } = await guardarEnSupa("contactos", updated);
        if (error) throw error;
        setDb?.(d => ({ ...d, contactos: (d.contactos || []).map(x => x.id === c.id ? updated : x) }));
        return {
          ok: true, badge: "Contacto actualizado",
          title: `Actualicé los datos de "${updated.nombre}"`,
          detail: Object.entries(patch).map(([k, v]) => `${k}: ${v}`).join(" · "),
          navAction: { label: "Ver perfil", run: () => { setFocusContactoId?.(updated.id); setModulo?.("contactos"); } },
          updatedContext: { contacto: updated }
        };
      }

      case "delete_contact": {
        const c = resolveContact(args.target || args.nombre);
        if (!c) return { ok: false, title: "No encontré ese contacto para eliminar." };
        const { error } = await eliminarDeSupa("contactos", c.id);
        if (error) throw error;
        setDb?.(d => ({ ...d, contactos: (d.contactos || []).filter(x => x.id !== c.id) }));
        return { ok: true, badge: "Eliminado", title: `Contacto "${c.nombre}" eliminado del directorio.` };
      }

      // ── EMPRESA CRUD ──────────────────────────────────────────────────────
      case "create_company": {
        const nombre = (args.nombre || "").trim();
        if (!nombre) return { ok: true, badge: "Nueva Empresa", cardType: "form_company", title: "Completa los datos de la nueva empresa:" };
        const nueva = {
          id: "e" + uid(),
          nombre,
          industria: args.industria || "",
          sitio: args.sitio || "",
          ingresos_anuales: args.ingresos ? String(args.ingresos) : "",
          tamano: args.tamano || "",
          ciudad: args.ciudad || "",
          creado: hoy
        };
        const { error } = await guardarEnSupa("empresas", nueva);
        if (error) throw error;
        setDb?.(d => ({ ...d, empresas: [nueva, ...(d.empresas || [])] }));
        return {
          ok: true, badge: "Empresa creada",
          title: `Empresa "${nueva.nombre}" registrada correctamente`,
          detail: [nueva.industria, nueva.ingresos_anuales ? `Ingresos: ${nueva.ingresos_anuales}` : "", nueva.sitio].filter(Boolean).join(" · ") || "Guardada en Empresas.",
          navAction: { label: "Ir a Empresas", run: () => setModulo?.("empresas") },
          updatedContext: { empresa: nueva }
        };
      }

      case "update_company": {
        const emp = resolveCompany(args.target || args.nombre);
        if (!emp) return { ok: false, title: "No encontré esa empresa en tu CRM." };
        const patch = {};
        if (args.industria) patch.industria = args.industria;
        if (args.ingresos !== undefined) patch.ingresos_anuales = String(args.ingresos);
        if (args.sitio) patch.sitio = args.sitio;
        const updated = { ...emp, ...patch };
        const { error } = await guardarEnSupa("empresas", updated);
        if (error) throw error;
        setDb?.(d => ({ ...d, empresas: (d.empresas || []).map(x => x.id === emp.id ? updated : x) }));
        return { ok: true, badge: "Empresa actualizada", title: `Empresa "${updated.nombre}" actualizada.`, updatedContext: { empresa: updated } };
      }

      case "delete_company": {
        const emp = resolveCompany(args.target || args.nombre);
        if (!emp) return { ok: false, title: "No encontré esa empresa para eliminar." };
        const { error } = await eliminarDeSupa("empresas", emp.id);
        if (error) throw error;
        setDb?.(d => ({ ...d, empresas: (d.empresas || []).filter(x => x.id !== emp.id) }));
        return { ok: true, badge: "Eliminada", title: `Empresa "${emp.nombre}" eliminada.` };
      }

      // ── PIPELINES & DEALS ─────────────────────────────────────────────────
      case "create_pipeline": {
        const nombre = (args.nombre || "").trim();
        if (!nombre) return { ok: true, badge: "Nuevo Pipeline", title: "¿Qué nombre le ponemos al nuevo pipeline?", detail: 'Ejemplo: "Crea un pipeline llamado Postventa Corporativa"', pendingSlot: { tool: "create_pipeline", field: "nombre" } };
        const np = {
          id: "pl" + uid(),
          nombre,
          color: "#111111",
          es_principal: false,
          etapas: [
            { id: "e" + uid(), nombre: "Nuevo Lead", color: "#71717A", orden: 0, probabilidad: 10 },
            { id: "e" + uid(), nombre: "En Proceso", color: "#3B82F6", orden: 1, probabilidad: 40 },
            { id: "e" + uid(), nombre: "Propuesta", color: "#8B5CF6", orden: 2, probabilidad: 65 },
            { id: "e" + uid(), nombre: "Ganado", color: "#10B981", orden: 3, probabilidad: 100, es_ganado: true },
            { id: "e" + uid(), nombre: "Perdido", color: "#EF4444", orden: 4, probabilidad: 0, es_perdido: true }
          ]
        };
        const { error } = await guardarEnSupa("pipelines", np);
        if (error) throw error;
        setDb?.(d => ({ ...d, pipelines: [...(d.pipelines || []), np] }));
        return {
          ok: true, badge: "Pipeline creado",
          title: `Pipeline "${np.nombre}" creado con 5 etapas estándar`,
          detail: "Nuevo Lead → En Proceso → Propuesta → Ganado → Perdido",
          navAction: { label: "Ir al Pipeline", run: () => { localStorage.setItem("crm_active_pipeline", np.id); setModulo?.("pipeline"); } },
          updatedContext: { pipeline: np }
        };
      }

      case "create_deal": {
        const contacto = args.contacto ? resolveContact(args.contacto) : null;
        const empresa = args.empresa ? resolveCompany(args.empresa) : (contacto?.empresa_id ? resolveCompany(contacto.empresa_id) : null);
        const pl = (args.pipeline ? findMentionedRecord(db.pipelines || [], args.pipeline, p => [p.nombre]) : null)
          || (db.pipelines || []).find(p => p.id === localStorage.getItem("crm_active_pipeline"))
          || (db.pipelines || [])[0];
        if (!pl) return { ok: false, title: "Primero crea un Pipeline para poder agregar negocios.", suggestions: ["Crea un pipeline Ventas B2B"] };
        const etapa = (args.etapa ? findMentionedRecord(pl.etapas || [], args.etapa, e => [e.nombre]) : null) || pl.etapas?.[0];
        const titulo = (args.titulo || (contacto ? `Oportunidad ${contacto.nombre}` : "")).trim();
        if (!titulo) {
          return {
            ok: true, badge: "Nueva Oportunidad",
            title: "¿Qué título y valor tendrá el nuevo negocio?",
            detail: 'Ejemplo: "Diseño Web Corporativo de 2500 dólares para Evelin"',
            pendingSlot: { tool: "create_deal", baseArgs: args }
          };
        }
        const nuevo = {
          id: "d" + uid(),
          titulo,
          valor: Number(args.valor || 0),
          prob: etapa?.probabilidad ?? 20,
          pipeline_id: pl.id,
          etapa_id: etapa?.id || "",
          contacto_id: contacto?.id || null,
          empresa_id: empresa?.id || null,
          responsable: args.responsable || db.usuario?.name || "",
          fecha_cierre: args.fecha_cierre || "",
          etiquetas: Array.isArray(args.etiquetas) ? args.etiquetas : (args.etiquetas ? [args.etiquetas] : []),
          notas: args.notas || "",
          archivos: [],
          custom_fields: {},
          creado: hoy
        };
        const { error } = await guardarEnSupa("deals", nuevo);
        if (error) throw error;
        setDb?.(d => ({ ...d, deals: [nuevo, ...(d.deals || [])] }));
        if (nuevo.etapa_id) {
          await executeRules({ ...db, deals: [nuevo, ...(db.deals || [])] }, nuevo, nuevo.etapa_id, { guardarEnSupa, eliminarDeSupa, fromStageId: "" });
        }
        return {
          ok: true, badge: "Oportunidad creada",
          title: `Negocio "${nuevo.titulo}" creado por ${money(nuevo.valor)}`,
          detail: `Pipeline: ${pl.nombre} · Etapa: ${etapa?.nombre || "Inicial"}${contacto ? ` · Contacto: ${contacto.nombre}` : ""}`,
          navAction: { label: "Abrir negocio", run: () => { setFocusDealId?.(nuevo.id); setModulo?.("pipeline"); } },
          suggestions: [
            `¿Cómo cierro ${nuevo.titulo}?`,
            `Recuérdame hacer seguimiento a ${nuevo.titulo} mañana`,
            `Mueve ${nuevo.titulo} a Propuesta`
          ],
          updatedContext: { deal: nuevo, contacto: contacto || lastContext.contacto }
        };
      }

      case "move_deal_stage": {
        const deal = resolveDeal(args.deal);
        if (!deal) {
          return {
            ok: true, badge: "Mover Negocio",
            title: "¿Qué negocio deseas mover de etapa?",
            suggestions: vars.deals.slice(0, 4).map(d => `Mueve ${d.titulo} a En Proceso`),
            pendingSlot: { tool: "move_deal_stage", baseArgs: args }
          };
        }
        const pl = (db.pipelines || []).find(p => p.id === deal.pipeline_id) || (db.pipelines || [])[0];
        const etapas = pl?.etapas || [];
        let targetEtapa = null;
        if (args.etapa === "__GANADO__") targetEtapa = etapas.find(e => e.es_ganado || norm(e.nombre).includes("ganad")) || etapas[etapas.length - 1];
        else if (args.etapa === "__PERDIDO__") targetEtapa = etapas.find(e => e.es_perdido || norm(e.nombre).includes("perdid"));
        else if (args.etapa) targetEtapa = findMentionedRecord(etapas, args.etapa, e => [e.nombre]);

        if (!targetEtapa) {
          return {
            ok: true, badge: "Elegir Etapa",
            title: `¿A qué etapa quieres mover "${deal.titulo}"?`,
            detail: `Etapas en ${pl?.nombre || "tu pipeline"}: ${etapas.map(e => e.nombre).join(" · ")}`,
            suggestions: etapas.map(e => `Mueve ${deal.titulo} a ${e.nombre}`),
            updatedContext: { deal }
          };
        }
        const prevStageId = deal.etapa_id;
        const prevStageName = etapas.find(e => e.id === prevStageId)?.nombre || "anterior";
        const updated = { ...deal, etapa_id: targetEtapa.id, prob: targetEtapa.probabilidad ?? deal.prob };
        const { error } = await guardarEnSupa("deals", updated);
        if (error) throw error;
        setDb?.(d => ({ ...d, deals: (d.deals || []).map(x => x.id === deal.id ? updated : x) }));
        const autoRes = await executeRules(db, deal, targetEtapa.id, { guardarEnSupa, eliminarDeSupa, fromStageId: prevStageId });
        const ranCount = autoRes.filter(r => r.ok && !r.skipped).length;
        return {
          ok: true, badge: "Etapa actualizada",
          title: `"${deal.titulo}" avanzó: ${prevStageName} → ${targetEtapa.nombre}`,
          detail: ranCount > 0 ? `Se ejecutaron ${ranCount} automatización(es) automáticamente.` : `Pipeline: ${pl?.nombre || ""}`,
          navAction: { label: "Abrir negocio", run: () => { setFocusDealId?.(updated.id); setModulo?.("pipeline"); } },
          updatedContext: { deal: updated }
        };
      }

      case "update_deal": {
        const deal = resolveDeal(args.deal);
        if (!deal) return { ok: false, title: "No encontré ese negocio para actualizar.", suggestions: vars.deals.slice(0, 3).map(d => `Háblame de ${d.titulo}`) };
        const patch = {};
        if (args.valor !== undefined && args.valor !== null) patch.valor = Number(args.valor);
        if (args.prob !== undefined) patch.prob = Number(args.prob);
        if (args.responsable) patch.responsable = args.responsable;
        if (args.fecha_cierre) patch.fecha_cierre = args.fecha_cierre;
        if (args.notas) patch.notas = deal.notas ? `${deal.notas}\n${args.notas}` : args.notas;
        if (args.add_tag) {
          const curr = Array.isArray(deal.etiquetas) ? deal.etiquetas : String(deal.etiquetas || "").split(",").map(s => s.trim()).filter(Boolean);
          patch.etiquetas = [...new Set([...curr, args.add_tag])];
        }
        if (args.remove_tag) {
          const curr = Array.isArray(deal.etiquetas) ? deal.etiquetas : String(deal.etiquetas || "").split(",").map(s => s.trim()).filter(Boolean);
          patch.etiquetas = curr.filter(t => norm(t) !== norm(args.remove_tag));
        }
        const updated = { ...deal, ...patch };
        const { error } = await guardarEnSupa("deals", updated);
        if (error) throw error;
        setDb?.(d => ({ ...d, deals: (d.deals || []).map(x => x.id === deal.id ? updated : x) }));
        return {
          ok: true, badge: "Negocio actualizado",
          title: `Negocio "${updated.titulo}" actualizado`,
          detail: Object.entries(patch).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : v}`).join(" · "),
          navAction: { label: "Abrir negocio", run: () => { setFocusDealId?.(updated.id); setModulo?.("pipeline"); } },
          updatedContext: { deal: updated }
        };
      }

      case "delete_deal": {
        const deal = resolveDeal(args.deal);
        if (!deal) return { ok: false, title: "No encontré ese negocio para eliminar." };
        const { error } = await eliminarDeSupa("deals", deal.id);
        if (error) throw error;
        setDb?.(d => ({ ...d, deals: (d.deals || []).filter(x => x.id !== deal.id) }));
        return { ok: true, badge: "Eliminado", title: `Negocio "${deal.titulo}" eliminado.` };
      }

      // ── WHATSAPP Y CORREO REALES ──────────────────────────────────────────
      case "send_whatsapp": {
        const contacto = args.contacto ? resolveContact(args.contacto) : (args.phone ? null : lastContext.contacto);
        const phone = args.phone || contacto?.telefono;
        const text = (args.mensaje || "").trim();
        if (!phone) {
          return {
            ok: true, badge: "Enviar WhatsApp",
            title: "¿A qué contacto o número deseas enviar el mensaje de WhatsApp?",
            detail: 'Ejemplo: "a Evelin diciendo Hola, ¿cómo estás?"',
            suggestions: vars.contactos.filter(c => c.telefono).slice(0, 4).map(c => `Envía un WhatsApp a ${c.nombre} diciendo Hola ${c.nombre}`),
            pendingSlot: { tool: "send_whatsapp", baseArgs: args }
          };
        }
        if (!text) {
          return {
            ok: true, badge: "Mensaje de WhatsApp",
            title: `¿Qué mensaje quieres enviarle por WhatsApp a ${contacto?.nombre || phone}?`,
            detail: "Escribe el mensaje directamente o pídeme que te redacte uno profesional.",
            suggestions: [
              `Redacta un seguimiento para ${contacto?.nombre || "este cliente"}`,
              `Envía un WhatsApp a ${contacto?.nombre || phone} diciendo Hola, quería dar seguimiento a nuestra conversación`
            ],
            pendingSlot: { tool: "send_whatsapp", baseArgs: { contacto: contacto?.id || "", phone } },
            updatedContext: contacto ? { contacto } : {}
          };
        }
        const acc = (db.whatsapp_accounts || [])[0];
        const resp = await fetch(`${apiBase}/api/whatsapp/send`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accountId: acc?.id || "", phone, text, dealId: lastContext.deal?.id || null, org_id: db.usuario?.org_id || null })
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || data.ok === false) throw new Error(data.error || `Error HTTP ${resp.status}`);
        return {
          ok: true, badge: "WhatsApp enviado",
          title: `Mensaje enviado a ${contacto?.nombre || phone}`,
          detail: `"${text}"`,
          navAction: { label: "Abrir WhatsApp", run: () => setModulo?.("whatsapp") },
          updatedContext: contacto ? { contacto } : {}
        };
      }

      case "send_email": {
        const contacto = args.contacto ? resolveContact(args.contacto) : (args.to ? null : lastContext.contacto);
        const to = args.to || contacto?.email;
        if (!to) {
          return {
            ok: true, badge: "Enviar Correo",
            title: "¿A qué contacto o dirección de correo deseas enviar el email?",
            detail: 'Ejemplo: "Envía un correo a cliente@empresa.com asunto Propuesta mensaje Adjunto detalles"',
            pendingSlot: { tool: "send_email", baseArgs: args }
          };
        }
        const acc = (db.email_accounts || []).find(a => a.active) || (db.email_accounts || [])[0];
        if (!acc) {
          return { ok: false, title: "Aún no tienes una cuenta de correo conectada.", detail: "Conecta Gmail, Outlook o SMTP en Bandeja de Correo para enviar emails desde aquí.", navAction: { label: "Ir a Correo", run: () => setModulo?.("email") } };
        }
        const tpl = args.plantilla ? findMentionedRecord(db.plantillasEmail || [], args.plantilla, p => [p.nombre, p.asunto]) : null;
        const subject = args.asunto || tpl?.asunto || "Seguimiento — Ensing CRM";
        const body = args.mensaje || tpl?.cuerpo?.replace(/<[^>]*>/g, "") || `Hola ${contacto?.nombre || ""}, te escribo para dar seguimiento.`;
        const html = tpl?.cuerpo || body.replace(/\n/g, "<br>");
        const resp = await fetch(`${apiBase}/api/email/send`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accountId: acc.id, to, subject, body, html, contactoId: contacto?.id || null, dealId: lastContext.deal?.id || null })
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || data.error) throw new Error(data.error || `Error HTTP ${resp.status}`);
        return {
          ok: true, badge: "Correo enviado",
          title: `Correo enviado a ${to}`,
          detail: `Asunto: ${subject}`,
          navAction: { label: "Ir a Correo", run: () => setModulo?.("email") },
          updatedContext: contacto ? { contacto } : {}
        };
      }

      // ── TAREAS, ACTIVIDADES, NOTAS ────────────────────────────────────────
      case "create_task": {
        const titulo = (args.titulo || "").trim();
        if (!titulo) return { ok: true, badge: "Programar Tarea", cardType: "form_task", title: "Indica los detalles de la tarea:" };
        const contacto = args.contacto ? resolveContact(args.contacto) : null;
        const deal = args.deal ? resolveDeal(args.deal) : null;
        const nueva = {
          id: "t" + uid(),
          titulo,
          descripcion: args.descripcion || "",
          prioridad: args.prioridad || "media",
          estado: "pendiente",
          asignado: args.asignado || db.usuario?.name || "",
          vencimiento: args.vencimiento || hoy,
          contacto_id: contacto?.id || null,
          deal_id: deal?.id || null,
          creado: hoy
        };
        const { error } = await guardarEnSupa("tareas", nueva);
        if (error) throw error;
        setDb?.(d => ({ ...d, tareas: [nueva, ...(d.tareas || [])] }));
        return {
          ok: true, badge: "Tarea programada",
          title: `Tarea "${nueva.titulo}" agendada`,
          detail: `Vence: ${nueva.vencimiento} · Prioridad: ${nueva.prioridad}${contacto ? ` · Contacto: ${contacto.nombre}` : ""}`,
          navAction: { label: "Ver Tareas", run: () => setModulo?.("tareas") },
          updatedContext: { tarea: nueva, ...(contacto ? { contacto } : {}) }
        };
      }

      case "complete_task": {
        const pendientes = vars.tareas_pendientes;
        const tarea = (args.target ? findMentionedRecord(pendientes, args.target, t => [t.titulo]) : null) || lastContext.tarea || pendientes[0];
        if (!tarea) return { ok: false, title: "No tienes tareas pendientes que coincidan." };
        const updated = { ...tarea, estado: "completada" };
        const { error } = await guardarEnSupa("tareas", updated);
        if (error) throw error;
        setDb?.(d => ({ ...d, tareas: (d.tareas || []).map(x => x.id === tarea.id ? updated : x) }));
        return { ok: true, badge: "Tarea completada", title: `¡Listo! Marqué "${tarea.titulo}" como completada.` };
      }

      case "list_tasks": {
        let list = vars.tareas_pendientes;
        let label = "Tareas pendientes";
        if (args.filter === "hoy") { list = vars.tareas_hoy; label = "Tareas para hoy"; }
        if (args.filter === "vencidas") { list = vars.tareas_vencidas; label = "Tareas vencidas"; }
        if (args.filter === "completadas") { list = vars.tareas_completadas; label = "Tareas completadas"; }
        return {
          ok: true, badge: `${list.length} tareas`, cardType: "list",
          title: `${label} (${list.length})`,
          data: list.slice(0, 10).map(t => ({ primary: t.titulo, secondary: `Vence: ${t.vencimiento || "Sin fecha"} · Prioridad: ${t.prioridad || "media"} · ${t.asignado || "Sin asignar"}` })),
          navAction: { label: "Ir a Tareas", run: () => setModulo?.("tareas") },
          suggestions: list[0] ? [`Marca como completada la tarea ${list[0].titulo}`, "Crear nueva tarea"] : ["Crear nueva tarea"]
        };
      }

      case "delete_task": {
        const tarea = (args.target ? findMentionedRecord(db.tareas || [], args.target, t => [t.titulo]) : null) || lastContext.tarea;
        if (!tarea) return { ok: false, title: "No encontré esa tarea." };
        const { error } = await eliminarDeSupa("tareas", tarea.id);
        if (error) throw error;
        setDb?.(d => ({ ...d, tareas: (d.tareas || []).filter(x => x.id !== tarea.id) }));
        return { ok: true, badge: "Eliminada", title: `Tarea "${tarea.titulo}" eliminada.` };
      }

      case "create_activity": {
        const contacto = args.contacto ? resolveContact(args.contacto) : lastContext.contacto;
        const deal = args.deal ? resolveDeal(args.deal) : lastContext.deal;
        const tipo = args.tipo || "llamada";
        const titulo = args.titulo || `${tipo.charAt(0).toUpperCase() + tipo.slice(1)}${contacto ? ` con ${contacto.nombre}` : ""}`;
        const nueva = {
          id: "a" + uid(),
          tipo, titulo, notas: args.notas || "",
          contacto_id: contacto?.id || null,
          deal_id: deal?.id || null,
          responsable: db.usuario?.name || "",
          fecha: args.fecha || new Date().toISOString().slice(0, 16),
          hecho: Boolean(args.hecho),
          creado: new Date().toISOString()
        };
        const { error } = await guardarEnSupa("actividades", nueva);
        if (error) throw error;
        setDb?.(d => ({ ...d, actividades: [nueva, ...(d.actividades || [])] }));
        return { ok: true, badge: "Actividad registrada", title: `Actividad "${nueva.titulo}" guardada`, detail: nueva.notas || `Tipo: ${tipo}`, navAction: { label: "Ver Actividades", run: () => setModulo?.("actividades") } };
      }

      case "create_note": {
        const texto = (args.texto || "").trim();
        if (!texto) return { ok: true, badge: "Nueva Nota", title: "¿Qué quieres que anote?", pendingSlot: { tool: "create_note", field: "texto" } };
        const contacto = args.contacto ? resolveContact(args.contacto) : null;
        const deal = args.deal ? resolveDeal(args.deal) : null;
        const nueva = { id: "n" + uid(), texto, contactoId: contacto?.id || "", dealId: deal?.id || "", fijada: Boolean(args.fijada), autor: db.usuario?.name || "Usuario", fecha: new Date().toISOString() };
        const { error } = await guardarEnSupa("notas", nueva);
        if (error) throw error;
        setDb?.(d => ({ ...d, notas: [nueva, ...(d.notas || [])] }));
        return { ok: true, badge: "Nota guardada", title: "Nota interna registrada", detail: texto, navAction: { label: "Ver Notas", run: () => setModulo?.("notas") } };
      }

      // ── PRODUCTOS, FACTURAS, GASTOS ───────────────────────────────────────
      case "create_product": {
        const nombre = (args.nombre || "").trim();
        if (!nombre) return { ok: true, badge: "Nuevo Producto", title: "Indica el nombre y precio del producto (ej. 'Plan Anual precio 1200')." };
        const nv = { id: "prd" + uid(), sku: args.sku || `PRD-${uid().slice(0, 5).toUpperCase()}`, nombre, descripcion: args.descripcion || "", precio: Number(args.precio || 0), categoria: args.categoria || "Servicio", activo: true, creado: new Date().toISOString() };
        const { error } = await guardarEnSupa("productos", nv);
        if (error) throw error;
        setDb?.(d => ({ ...d, productos: [nv, ...(d.productos || [])] }));
        return { ok: true, badge: "Producto creado", title: `Producto "${nv.nombre}" agregado (${money(nv.precio)})`, detail: `SKU: ${nv.sku} · Categoría: ${nv.categoria}`, navAction: { label: "Ver Catálogo", run: () => setModulo?.("catalogo") } };
      }

      case "create_invoice": {
        const contacto = args.contacto ? resolveContact(args.contacto) : lastContext.contacto;
        const facturas = db.facturas || [];
        const maxNum = facturas.reduce((mx, f) => Math.max(mx, parseInt((f.numero || "0").replace(/\D/g, ""), 10) || 0), 0);
        const numero = `FAC-${String(maxNum + 1).padStart(5, "0")}`;
        const subtotal = Number(args.monto || 0);
        const ivaPct = Number(args.iva_pct ?? 15);
        const ivaAmt = +(subtotal * (ivaPct / 100)).toFixed(2);
        const total = +(subtotal + ivaAmt).toFixed(2);
        const nv = {
          id: "fac" + uid(), numero,
          cliente_nombre: args.cliente_nombre || contacto?.nombre || "Cliente General",
          cliente_email: contacto?.email || "",
          cliente_telefono: contacto?.telefono || "",
          fecha_emision: hoy,
          fecha_vencimiento: new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10),
          metodo_pago: "Transferencia",
          iva_pct: ivaPct, subtotal, iva: ivaAmt, total, estado: "pendiente",
          items: [{ descripcion: args.concepto || "Servicios profesionales", cantidad: 1, precio_unitario: subtotal, descuento: 0 }],
          creado: new Date().toISOString()
        };
        const { error } = await guardarEnSupa("facturas", nv);
        if (error) throw error;
        setDb?.(d => ({ ...d, facturas: [nv, ...(d.facturas || [])] }));
        return { ok: true, badge: "Factura generada", title: `Factura ${numero} para ${nv.cliente_nombre}`, detail: `Subtotal: ${money(subtotal)} · IVA (${ivaPct}%): ${money(ivaAmt)} · Total: ${money(total)}`, navAction: { label: "Ver Facturación", run: () => setModulo?.("facturacion") } };
      }

      case "create_expense": {
        const monto = Number(args.monto || 0);
        if (!monto) return { ok: false, title: "Indica el monto del gasto (ej. 'Registra un gasto de 120 dólares en publicidad')." };
        const payload = { id: "gst" + uid(), deal_id: null, categoria: args.categoria || "Operativo", descripcion: args.descripcion || "Gasto registrado por Asistente Ensing", monto, creado: new Date().toISOString() };
        const { error } = await guardarEnSupa("finanzas_gastos", payload);
        if (error) throw error;
        setDb?.(d => ({ ...d, finanzas_gastos: [payload, ...(d.finanzas_gastos || [])] }));
        return { ok: true, badge: "Gasto registrado", title: `Gasto de ${money(monto)} registrado`, detail: `Categoría: ${payload.categoria} · ${payload.descripcion}`, navAction: { label: "Ver Finanzas", run: () => setModulo?.("finanzas") } };
      }

      // ── AUTOMATIZACIONES, PLANTILLAS, MARKETING ───────────────────────────
      case "create_automation": {
        const pl = (args.pipeline ? ((db.pipelines || []).find(p => p.id === args.pipeline) || findMentionedRecord(db.pipelines || [], args.pipeline, p => [p.nombre])) : null) || (db.pipelines || [])[0];
        if (!pl) return { ok: false, title: "Necesitas al menos un Pipeline para crear la automatización." };
        const plStages = pl.etapas || [];
        const findStage = (val) => val ? (plStages.find(e => e.id === val) || findMentionedRecord(plStages, String(val), e => [e.nombre])) : null;
        const toEt = findStage(args.to_stage) || plStages[1] || plStages[0];
        const fromEt = findStage(args.from_stage);
        const tipo = args.tipo || "create_task";
        const labels = { enviar_wa: "Enviar mensaje de WhatsApp", enviar_email: "Enviar correo electrónico", create_task: "Crear tarea automática", notif_user: "Enviar notificación interna", add_tag: "Agregar etiqueta", scoring: "Ajustar Lead Scoring" };
        const condiciones = fromEt ? [{ id: uuid(), fieldId: "cambio_etapa", label: "Cambio de etapa (De → A)", op: "==", val: "", fromStageId: fromEt.id, toStageId: toEt?.id || "" }] : [];
        const rule = {
          id: uuid(),
          nombre: args.nombre || `${labels[tipo] || "Automatización"} (${toEt?.nombre || ""})`,
          pipeline_id: pl.id, etapa_id: toEt?.id || "", tipo, activo: true,
          config: {
            sub: "Creada desde Asistente Ensing", condiciones,
            mensaje: args.mensaje || "Hola {nombre}, damos seguimiento a tu solicitud {titulo}.",
            asunto: args.asunto || "Seguimiento: {titulo}",
            titulo_tarea: args.titulo_tarea || "Seguimiento a {nombre} ({titulo})",
            prioridad: "alta", tag: args.tag || "seguimiento", puntos: 15,
            account_id: tipo === "enviar_wa" ? (db.whatsapp_accounts?.[0]?.id || "") : (db.email_accounts?.[0]?.id || "")
          }
        };
        const { error } = await guardarEnSupa("automatizaciones", rule);
        if (error) throw error;
        setDb?.(d => ({ ...d, automatizaciones: [...(d.automatizaciones || []), rule] }));
        return {
          ok: true, badge: "Automatización activa",
          title: `Regla "${rule.nombre}" creada y activada`,
          detail: `${fromEt ? `Transición: ${fromEt.nombre} → ${toEt?.nombre}` : `Al entrar en: ${toEt?.nombre}`} · Pipeline: ${pl.nombre}`,
          navAction: { label: "Ver Automatizaciones", run: () => setModulo?.("workflows") }
        };
      }

      case "automation_control": {
        if (args.action === "test_mode_on" || args.action === "test_mode_off") {
          const on = args.action === "test_mode_on";
          localStorage.setItem("crm_auto_test_mode", on ? "true" : "false");
          return { ok: true, badge: "Automatizaciones", title: on ? "Modo Prueba activado (simulación segura)" : "Modo Producción activado (ejecución en vivo)" };
        }
        if (args.action === "clear_logs") {
          clearAutomationLogs();
          return { ok: true, badge: "Automatizaciones", title: "Historial de automatizaciones limpiado." };
        }
        const logs = getAutomationLogs();
        return {
          ok: true, badge: `${logs.length} ejecuciones`, cardType: "list",
          title: `Historial de automatizaciones (${logs.length})`,
          data: logs.slice(0, 8).map(l => ({ primary: `${l.rule_nombre} · ${l.deal_titulo}`, secondary: `${l.ok ? (l.skipped ? "Omitida" : "Ejecutada") : "Error"} — ${l.detalle}` })),
          navAction: { label: "Abrir Automatizaciones", run: () => setModulo?.("workflows") }
        };
      }

      case "create_email_template": {
        const nombre = (args.nombre || "Plantilla corporativa").trim();
        const nv = { id: "pe" + uid(), nombre, asunto: args.asunto || "Seguimiento: {titulo}", categoria: "Seguimiento", cuerpo: `<p>${args.cuerpo || "Hola {nombre}, gracias por tu interés en {titulo}."}</p>`, usos: 0, creado: hoy };
        const { error } = await guardarEnSupa("plantillasEmail", nv);
        if (error) throw error;
        setDb?.(d => ({ ...d, plantillasEmail: [nv, ...(d.plantillasEmail || [])] }));
        return { ok: true, badge: "Plantilla creada", title: `Plantilla de correo "${nv.nombre}" guardada`, detail: `Asunto: ${nv.asunto}`, navAction: { label: "Ver Plantillas", run: () => setModulo?.("plantillas") } };
      }

      case "create_marketing_asset": {
        const isLanding = args.kind === "landing";
        const nombre = (args.nombre || (isLanding ? "Nueva Landing Corporativa" : "Formulario de Captación")).trim();
        if (isLanding) {
          const nv = {
            id: "lp" + uid(), nombre, slug: norm(nombre).replace(/\s+/g, "-") + "-" + uid().slice(0, 4), activa: true, creado: hoy,
            config: { titulo: nombre, subtitulo: "Atención empresarial personalizada.", color: "#111111", boton: "Solicitar información" },
            bloques: [{ id: "b1", tipo: "hero", titulo: nombre, subtitulo: "Soluciones diseñadas para tu crecimiento.", cta: "Contactar ahora" }]
          };
          const { error } = await guardarEnSupa("landing_pages", nv);
          if (error) throw error;
          setDb?.(d => ({ ...d, landing_pages: [nv, ...(d.landing_pages || [])] }));
          return { ok: true, badge: "Landing publicada", title: `Landing Page "${nombre}" creada`, detail: `${window.location.origin}/#/sites/${nv.slug}`, navAction: { label: "Ver Landing Pages", run: () => setModulo?.("websites") } };
        }
        const nv = {
          id: "frm" + uid(), nombre, activo: true, pipeline_id: db.pipelines?.[0]?.id || "", etapa_id: db.pipelines?.[0]?.etapas?.[0]?.id || "",
          campos: [{ id: "nombre", label: "Nombre completo", tipo: "text", requerido: true }, { id: "email", label: "Correo electrónico", tipo: "email", requerido: true }, { id: "telefono", label: "Teléfono / WhatsApp", tipo: "tel", requerido: false }],
          estilo: { color: "#111111", textoBoton: "Enviar solicitud" }, creado: hoy
        };
        const { error } = await guardarEnSupa("formularios_publicos", nv);
        if (error) throw error;
        setDb?.(d => ({ ...d, formularios_publicos: [nv, ...(d.formularios_publicos || [])] }));
        return { ok: true, badge: "Formulario creado", title: `Formulario "${nombre}" listo para compartir`, detail: `${window.location.origin}/#/f/${nv.id}`, navAction: { label: "Ver Formularios", run: () => setModulo?.("formularios") } };
      }

      // ── ANALÍTICA, FINANZAS, BÚSQUEDA, EXPORTACIÓN Y CONVERSACIÓN ─────────
      case "executive_summary": {
        return {
          ok: true, badge: "Resumen Ejecutivo", cardType: "analytics_pipeline",
          title: `Estado actual de tu operación — ${vars.primer_nombre}`,
          detail: `Tasa de conversión: ${vars.tasa_conversion}% · Ticket promedio: ${money(vars.ticket_promedio)} · Margen neto: ${money(vars.margen_neto)}.`,
          data: {
            kpis: [
              { label: "Oportunidades", value: vars.deals.length },
              { label: "Valor Pipeline", value: money(vars.valor_pipeline) },
              { label: "Ventas Ganadas", value: money(vars.ventas_ganadas) },
              { label: "Contactos", value: vars.contactos.length },
              { label: "Empresas", value: vars.empresas.length },
              { label: "Tareas Pend.", value: vars.tareas_pendientes.length }
            ],
            chart: [
              { name: "En proceso", value: vars.deals_activos.length, color: "#111111" },
              { name: "Ganados", value: vars.deals_ganados.length, color: "#10B981" },
              { name: "Perdidos", value: vars.deals_perdidos.length, color: "#DC2626" }
            ].filter(c => c.value > 0),
            deals: vars.deals
          },
          suggestions: ["¿Qué debo hacer hoy?", "Hazme un diagnóstico de mi CRM", "¿Quién es mi mejor cliente?", "¿Cómo están las finanzas?"]
        };
      }

      case "finance_summary": {
        return {
          ok: true, badge: "Finanzas", cardType: "kpis",
          title: `Resumen Financiero (${vars.rentabilidad_pct}% rentabilidad)`,
          data: [
            { label: "Ventas Ganadas", value: money(vars.ventas_ganadas) },
            { label: "Gastos", value: money(vars.gastos) },
            { label: "Comisiones", value: money(vars.comisiones) },
            { label: "Margen Neto", value: money(vars.margen_neto) }
          ],
          navAction: { label: "Ir a Finanzas", run: () => setModulo?.("finanzas") },
          suggestions: ["Registra un gasto de 100 dólares en publicidad", "Dame el resumen ejecutivo del CRM", "Exportar respaldo completo"]
        };
      }

      case "export_data": {
        const format = args.format || "excel";
        if (args.entity === "all") {
          const ok = generateMultiExcel(db);
          return ok ? { ok: true, badge: "Respaldo listo", title: "Descargué el respaldo completo de todo el CRM (.xlsx)." } : { ok: false, title: "No hay datos para respaldar todavía." };
        }
        const key = args.entity || "deals";
        const data = db[key] || [];
        if (data.length === 0) return { ok: false, title: `No hay registros en "${key}" para exportar.` };
        if (format === "pdf") generatePDF(data, key);
        else if (format === "word") generateWord(data, key);
        else generateExcel(data, key, `Reporte_${key}`);
        return { ok: true, badge: "Descarga lista", title: `${data.length} registros de "${key}" exportados en ${format.toUpperCase()}.` };
      }

      case "search_crm": {
        const q = norm(args.query || "");
        const stopWords = new Set(["el", "la", "los", "las", "un", "una", "de", "del", "a", "al", "en", "con", "por", "para", "y", "o", "me", "mi", "que", "es", "son", "como", "esta", "hay", "tengo", "quiero", "quisiera", "necesito", "sobre", "este", "esta", "mejorar", "conversar", "hablar", "ayuda", "empresa", "trimestre", "mes", "ano", "hoy", "todo"]);
        const terms = q.split(" ").filter(w => w.length >= 2 && !stopWords.has(w));
        const tables = ["contactos", "deals", "empresas", "tareas", "productos", "notas", "actividades", "facturas"];
        const matches = [];
        for (const table of tables) {
          for (const rec of (db[table] || [])) {
            const hay = norm([rec.nombre, rec.titulo, rec.numero, rec.email, rec.telefono, rec.industria, rec.texto, rec.sku].filter(Boolean).join(" "));
            let score = 0;
            for (const tk of terms) {
              if (hay.includes(tk)) score += 2;
              else {
                const nameToks = norm(rec.nombre || rec.titulo || "").split(" ");
                if (nameToks.some(nt => nt.length >= 3 && similarity(nt, tk) >= 0.78)) score += 1.5;
              }
            }
            if (score > 0) matches.push({ table, rec, score });
          }
        }
        matches.sort((a, b) => b.score - a.score);
        if (matches.length > 0) {
          const top = matches[0];
          const ctxPatch = {};
          if (top.table === "contactos") ctxPatch.contacto = top.rec;
          if (top.table === "deals") ctxPatch.deal = top.rec;
          if (top.table === "empresas") ctxPatch.empresa = top.rec;
          if (top.table === "tareas") ctxPatch.tarea = top.rec;
          return {
            ok: true, badge: `${matches.length} coincidencia(s)`, cardType: "search_results",
            title: `Esto encontré en tu CRM sobre "${args.query}"`,
            data: matches.slice(0, 6),
            updatedContext: ctxPatch,
            suggestions: top.table === "contactos"
              ? [`Háblame de ${top.rec.nombre}`, `Redacta un seguimiento para ${top.rec.nombre}`, "¿Qué debo hacer hoy?"]
              : top.table === "deals"
                ? [`Háblame de ${top.rec.titulo}`, `¿Cómo cierro ${top.rec.titulo}?`, "Dame el resumen del CRM"]
                : ["¿Qué debo hacer hoy?", "Dame el resumen del CRM", "Hazme un diagnóstico de mi CRM"]
          };
        }
        // Respuesta inteligente y útil incluso ante consultas totalmente abiertas (cero callejones sin salida)
        return {
          ok: true, badge: "Asistente Ensing",
          title: `Entiendo tu consulta, ${vars.primer_nombre}. Así puedo ayudarte ahora mismo:`,
          detail: `Actualmente gestionas ${vars.deals_activos.length} negocio(s) activo(s) (${money(vars.valor_activo)}), ${vars.contactos.length} contacto(s) y ${vars.tareas_pendientes.length} tarea(s) pendiente(s). Dime si quieres que analice tu embudo, redacte un mensaje para un cliente, cree un registro, mueva una oportunidad, envíe un WhatsApp/correo o te guíe paso a paso en cualquier módulo.`,
          suggestions: [
            "¿Qué debo hacer hoy?",
            "Hazme un diagnóstico de mi CRM",
            "Redacta un mensaje de seguimiento comercial",
            "¿Qué puedes hacer por mí?"
          ]
        };
      }

      case "show_quote_calc":
        return { ok: true, badge: "Cotizador", cardType: "cotizador", title: "Simulador de Cotización" };

      case "show_timeline":
        return { ok: true, badge: "Actividad de Hoy", cardType: "timeline", title: `Actividad registrada hoy (${hoy})` };

      case "system_action": {
        if (args.action === "theme_dark" || args.action === "theme_light") {
          const themeId = args.action === "theme_dark" ? "dark" : "light";
          applyTheme?.(themeId);
          localStorage.setItem("crm_theme", themeId);
          return { ok: true, badge: "Apariencia", title: themeId === "dark" ? "Modo oscuro aplicado." : "Modo claro corporativo aplicado." };
        }
        if (args.action === "reload") {
          await recargar?.();
          return { ok: true, badge: "Sincronizado", title: "Todos los datos del CRM han sido sincronizados." };
        }
        if (args.action === "time") {
          return { ok: true, badge: "Fecha y Hora", title: `${vars.hora} — ${vars.fecha}` };
        }
        if (args.action === "thanks") {
          return {
            ok: true, badge: "Asistente Ensing",
            title: `Con mucho gusto, ${vars.primer_nombre}. Aquí estoy cuando me necesites.`,
            detail: vars.tareas_hoy.length > 0 ? `Recuerda que tienes ${vars.tareas_hoy.length} tarea(s) programada(s) para hoy.` : "Si necesitas redactar un mensaje, mover un deal o consultar cifras, solo dímelo.",
            suggestions: ["¿Qué debo hacer hoy?", "Dame el resumen del CRM"]
          };
        }
        if (args.action === "who_are_you") {
          return {
            ok: true, badge: "Sobre mí",
            title: "Soy Asistente Ensing, tu copiloto ejecutivo integrado al 100% con tu CRM.",
            detail: `Tengo acceso en tiempo real a tus ${vars.contactos.length} contactos, ${vars.deals.length} oportunidades, ${vars.empresas.length} empresas, finanzas, tareas, automatizaciones, WhatsApp y correo. Puedo asesorarte comercialmente, redactar mensajes y respuestas a objeciones con datos reales de tus clientes, ejecutar cualquier operación del sistema y guiarte paso a paso.`,
            suggestions: ["¿Qué debo hacer hoy?", "¿Qué puedes hacer?", "Hazme un diagnóstico de mi CRM"]
          };
        }
        if (args.action === "help") {
          return {
            ok: true, badge: "Capacidades Completas", cardType: "help",
            title: "Todo lo que puedo hacer por ti con tus datos en tiempo real:",
            suggestions: ["¿Qué debo hacer hoy?", "Redacta respuesta si dice que está caro", "Hazme un diagnóstico de mi CRM", "Dame el resumen del CRM"]
          };
        }
        return {
          ok: true, badge: `${vars.saludo_hora}, ${vars.primer_nombre}`,
          title: `${vars.saludo_hora}, ${vars.primer_nombre}. ¿En qué te ayudo hoy?`,
          detail: `En este momento tienes ${vars.deals_activos.length} negocio(s) activo(s) por ${money(vars.valor_activo)}${vars.tareas_pendientes.length ? ` y ${vars.tareas_pendientes.length} tarea(s) pendiente(s)` : ""}. Pídeme un plan de acción, redactar mensajes, mover oportunidades, enviar WhatsApp o consultar cualquier dato.`,
          suggestions: [
            "¿Qué debo hacer hoy?",
            "Dame el resumen del CRM",
            "Redacta un mensaje de seguimiento",
            "¿Qué puedes hacer?"
          ]
        };
      }

      default:
        return { ok: false, title: `No pude procesar esa instrucción.` };
    }
  } catch (err) {
    return { ok: false, badge: "Error", title: "No se pudo completar la acción", detail: err?.message || String(err) };
  }
}

// ─── DIVISOR DE FRASES COMPUESTAS (MULTI-ACCIÓN) ─────────────────────────────
const ACTION_START_RE = /^(?:crea|crear|creame|agrega|agregar|registra|registrar|guarda|guardar|anota|anotar|programa|programar|agenda|agendar|recuerdame|recuerda|envia|enviar|enviale|manda|mandar|mandale|escribe|escribir|escribele|dile|avisale|chateale|mueve|mover|pasa|pasar|pasale|cambia|cambiar|actualiza|actualizar|edita|editar|marca|marcar|completa|completar|elimina|eliminar|borra|borrar|abre|abrir|llevame|muestrame|muestra|ver|exporta|exportar|descarga|descargar|dame|dime|busca|buscar|analiza|analizar|redacta|redactar|factura|facturar|emite|pon|ponme|sube|baja|activa|desactiva)\b/i;

export const splitCompoundCommands = (rawText = "") => {
  const cleaned = stripFillers(rawText);
  const parts = cleaned.split(/\s*(?:;|\by luego\b|\by despues\b|\by después\b|\by tambien\b|\by también\b|\bluego\b)\s*/i);
  const finalParts = [];
  for (const part of parts) {
    const sub = part.split(/\s+y\s+(?=[a-záéíóúñ]+)/i);
    if (sub.length === 1) {
      finalParts.push(part);
    } else {
      let acc = sub[0];
      for (let i = 1; i < sub.length; i++) {
        if (ACTION_START_RE.test(norm(sub[i]))) {
          finalParts.push(acc.trim());
          acc = sub[i];
        } else {
          acc += " y " + sub[i];
        }
      }
      if (acc.trim()) finalParts.push(acc.trim());
    }
  }
  return finalParts.filter(Boolean);
};

// ─── CLASIFICADOR SEMÁNTICO DE ALTA COBERTURA (100% LOCAL) ───────────────────
export function parseLocalIntent(rawInput = "", db = {}, lastContext = {}) {
  const raw = stripFillers(rawInput);
  const t = expandSlang(raw);
  if (!t) return { tool: "system_action", args: { action: "greet" } };

  const allStages = (db.pipelines || []).flatMap(p => p.etapas || []);

  // 0. RESPUESTA A SLOT PENDIENTE (CONVERSACIÓN MULTI-TURNO)
  if (lastContext.pendingSlot) {
    const ps = lastContext.pendingSlot;
    if (ps.tool === "create_pipeline" && ps.field === "nombre" && t.length < 60 && !ACTION_START_RE.test(t)) {
      return { tool: "create_pipeline", args: { nombre: raw } };
    }
    if (ps.tool === "create_note" && ps.field === "texto" && !ACTION_START_RE.test(t)) {
      return { tool: "create_note", args: { texto: raw } };
    }
    if (ps.tool === "send_whatsapp" && ps.baseArgs?.phone && !/\b(whatsapp|envia|manda|redacta|cancelar)\b/.test(t)) {
      return { tool: "send_whatsapp", args: { ...ps.baseArgs, mensaje: raw } };
    }
  }

  // 1. SALUDOS, AGRADECIMIENTOS, IDENTIDAD, AYUDA, HORA, TEMA, RECARGA
  if (/^(hola|buenos dias|buenas tardes|buenas noches|hey|que tal|como estas|saludos|buenas|hola asistente|buen dia)$/.test(t)) {
    return { tool: "system_action", args: { action: "greet" } };
  }
  if (/\b(gracias|muchas gracias|mil gracias|excelente|perfecto|genial|te pasaste|eres lo maximo|buen trabajo)\b/.test(t) && t.split(" ").length <= 6) {
    return { tool: "system_action", args: { action: "thanks" } };
  }
  if (/\b(quien eres|que eres|como te llamas|cual es tu nombre|eres una ia|eres inteligencia artificial)\b/.test(t)) {
    return { tool: "system_action", args: { action: "who_are_you" } };
  }
  if (/\b(ayuda|que puedes hacer|comandos|capacidades|funciones|en que me puedes ayudar|para que sirves)\b/.test(t)) {
    return { tool: "system_action", args: { action: "help" } };
  }
  if (/\b(que hora|hora es|que dia|que fecha|fecha de hoy)\b/.test(t)) {
    return { tool: "system_action", args: { action: "time" } };
  }
  if (/\b(modo oscuro|tema oscuro|dark mode|poner oscuro|pon oscuro|tema negro)\b/.test(t)) {
    return { tool: "system_action", args: { action: "theme_dark" } };
  }
  if (/\b(modo claro|tema claro|light mode|poner claro|pon claro|tema blanco)\b/.test(t)) {
    return { tool: "system_action", args: { action: "theme_light" } };
  }
  if (/\b(recarga|recargar|sincroniza|sincronizar|refresca|refrescar|actualiza los datos|actualizar datos)\b/.test(t)) {
    return { tool: "system_action", args: { action: "reload" } };
  }

  // 2. PLAN DE ACCIÓN DIARIO / PRIORIDADES / ESTRÉS / POR DÓNDE EMPEZAR
  if (/\b(que debo hacer|por donde empiezo|organiza.*dia|organizame|plan de accion|plan del dia|prioridades|que es lo mas urgente|estoy abrumado|mucho trabajo|que me recomiendas hacer|que hago hoy|agenda de hoy)\b/.test(t)) {
    return { tool: "daily_briefing", args: {} };
  }

  // 3. GUÍAS DEL SISTEMA ("¿cómo hago X en el CRM?")
  if (/\b(como hago|como puedo|como conecto|como vinculo|como creo|como configuro|como se crea|como se conecta|donde esta|donde encuentro|explicame como|pasos para)\b/.test(t)) {
    for (const entry of CRM_HOWTO_KB) {
      const blocked = entry.exclude?.some(ex => t.includes(ex));
      if (!blocked && entry.keys.some(k => t.includes(k))) {
        return { tool: "crm_howto", args: { entry } };
      }
    }
  }

  // 4. REDACTOR INTELIGENTE + RESPUESTAS A OBJECIONES DE CLIENTES
  if (
    /\b(redacta|redactar|redactame|escribeme|escribe un mensaje|borrador|plantilla de respuesta|ayudame a responder|como le respondo|que le digo|que le respondo|respuesta para|mensaje de seguimiento|mensaje de cobranza|mensaje de bienvenida|mensaje de reactivacion|script de ventas)\b/.test(t) ||
    /\b(dice que esta caro|esta muy caro|lo va a pensar|no me contesta|me dejo en visto|pide descuento|compara con la competencia|no tiene presupuesto)\b/.test(t)
  ) {
    return { tool: "draft_message", args: { rawText: raw } };
  }

  // 5. COACHING Y DIAGNÓSTICO COMERCIAL
  if (/\b(como cierro|como cerrar|estrategia para cerrar|tips para cerrar|consejos para vender|como vendo mas|como puedo vender mas|como mejorar mis ventas|diagnostico|salud del crm|en riesgo|estancados|negocios frios|leads frios|que se me esta escapando|que estoy haciendo mal)\b/.test(t)) {
    const deal = findMentionedRecord(db.deals || [], raw, d => [d.titulo]);
    return { tool: "sales_coaching", args: { deal_id: deal?.id || "" } };
  }

  // 6. ENVIAR WHATSAPP REAL
  if (/\b(whatsapp|chateale|chatear|mensajito|mandale un mensaje|enviale un mensaje|envia un mensaje|dile por|avisale por)\b/.test(t) && !/\b(automatizacion|regla|cuando|abrir|abre|ir a|llevame|ver|muestrame|redacta|como)\b/.test(t)) {
    const phone = extractPhone(raw);
    const contacto = findMentionedRecord(db.contactos || [], raw, c => [c.nombre, c.telefono]);
    const mensaje = extractQuotedOrTrailing(raw, [
      "diciendo que", "diciendo", "diciendole que", "diciendole", "que diga", "dile que", "dile",
      "avisale que", "avísale que", "preguntale", "pregúntale", "mensaje", "texto", "con el mensaje"
    ]);
    return { tool: "send_whatsapp", args: { contacto: contacto?.id || "", phone, mensaje } };
  }

  // 7. ENVIAR CORREO REAL
  if (/\b(envia|enviar|enviale|manda|mandar|mandale|escribele)\b/.test(t) && /\b(correo|email|mail|correo electronico|gmail|outlook)\b/.test(t) && !/\b(plantilla|automatizacion|regla|redacta)\b/.test(t)) {
    const to = extractEmail(raw);
    const contacto = findMentionedRecord(db.contactos || [], raw, c => [c.nombre, c.email]);
    const asuntoMatch = raw.match(/asunto\s*[:,-]?\s*([^.,;]+?)(?=\s+(?:mensaje|cuerpo|diciendo|texto|contenido)|$)/i);
    const mensaje = extractQuotedOrTrailing(raw, ["mensaje", "cuerpo", "diciendo", "texto", "contenido", "que diga"]);
    const plantilla = findMentionedRecord(db.plantillasEmail || [], raw, p => [p.nombre]);
    return { tool: "send_email", args: { to, contacto: contacto?.id || "", asunto: asuntoMatch?.[1]?.trim() || "", mensaje, plantilla: plantilla?.id || "" } };
  }

  // 8. EXPORTACIONES
  if (/\b(exporta|exportar|descarga|descargar|bajar|baja|respaldo|backup)\b/.test(t) || (/\b(excel|xlsx|pdf|word|doc)\b/.test(t) && /\b(dame|pasame|genera|crea|saca|lista|reporte|datos)\b/.test(t))) {
    const format = /\bpdf\b/.test(t) ? "pdf" : /\b(word|doc)\b/.test(t) ? "word" : "excel";
    if (/\b(todo|completo|total|respaldo|backup|absolutamente)\b/.test(t)) return { tool: "export_data", args: { entity: "all", format } };
    const map = [
      ["contactos", /\b(contacto|contactos|cliente|clientes|lead|leads|prospecto|prospectos)\b/],
      ["empresas", /\b(empresa|empresas|compania|companias)\b/],
      ["tareas", /\b(tarea|tareas|pendiente|pendientes)\b/],
      ["productos", /\b(producto|productos|catalogo)\b/],
      ["facturas", /\b(factura|facturas)\b/],
      ["actividades", /\b(actividad|actividades)\b/],
      ["notas", /\b(nota|notas)\b/],
      ["finanzas_gastos", /\b(gasto|gastos)\b/],
      ["deals", /\b(deal|deals|negocio|negocios|venta|ventas|pipeline|oportunidad|oportunidades)\b/]
    ];
    const hit = map.find(([, re]) => re.test(t));
    return { tool: "export_data", args: { entity: hit ? hit[0] : "deals", format } };
  }

  // 9. AUTOMATIZACIONES
  if (/\b(modo prueba|modo produccion)\b/.test(t)) {
    const off = /\b(desactiva|desactivar|apaga|apagar|quita|quitar|produccion)\b/.test(t);
    return { tool: "automation_control", args: { action: off ? "test_mode_off" : "test_mode_on" } };
  }
  if (/\b(historial|logs)\b/.test(t) && /\b(automatizacion|automatizaciones|reglas)\b/.test(t)) {
    return { tool: "automation_control", args: { action: /\b(limpia|limpiar|borra|borrar)\b/.test(t) ? "clear_logs" : "logs" } };
  }
  if (/\b(automatizacion|regla|disparador|workflow|cuando un|cuando pase|cuando cambie)\b/.test(t) && /\b(crea|crear|agrega|nueva|haz|configura|cuando)\b/.test(t)) {
    const tipo = /\b(whatsapp)\b/.test(t) ? "enviar_wa" : /\b(correo|email|mail)\b/.test(t) ? "enviar_email" : /\b(notificacion|alerta|avisa)\b/.test(t) ? "notif_user" : /\b(etiqueta|tag)\b/.test(t) ? "add_tag" : /\b(score|puntos)\b/.test(t) ? "scoring" : "create_task";
    const pl = findMentionedRecord(db.pipelines || [], raw, p => [p.nombre]) || (db.pipelines || [])[0];
    const plStages = pl?.etapas || allStages;
    const fromMatch = raw.match(/(?:de|desde)\s+([a-zA-ZáéíóúñÁÉÍÓÚÑ\s]+?)\s+(?:a|hacia|para)\s+([a-zA-ZáéíóúñÁÉÍÓÚÑ\s]+)/i);
    let fromStage = "", toStage = "";
    if (fromMatch) {
      fromStage = findMentionedRecord(plStages, fromMatch[1], e => [e.nombre])?.id || "";
      toStage = findMentionedRecord(plStages, fromMatch[2], e => [e.nombre])?.id || "";
    } else {
      toStage = findMentionedRecord(plStages, raw, e => [e.nombre])?.id || "";
    }
    const mensaje = extractQuotedOrTrailing(raw, ["diciendo", "mensaje", "que diga"]);
    return { tool: "create_automation", args: { pipeline: pl?.id, from_stage: fromStage, to_stage: toStage, tipo, mensaje } };
  }

  // 10. MOVER DEAL DE ETAPA / GANAR / PERDER
  if (/\b(mueve|mover|mueveme|pasa|pasar|pasale|cambia.*etapa|sube.*etapa|avanza|marcar como ganad|marca.*ganad|cerrar como ganad|ganamos|marcar como perdid|marca.*perdid|cerrar como perdid|perdimos)\b/.test(t)) {
    const deal = findMentionedRecord(db.deals || [], raw, d => [d.titulo]);
    let etapa = "";
    if (/\b(ganado|ganada|ganamos)\b/.test(t)) etapa = "__GANADO__";
    else if (/\b(perdido|perdida|perdimos)\b/.test(t)) etapa = "__PERDIDO__";
    else {
      const toPart = raw.match(/(?:a la etapa|a etapa|hacia|a)\s+([a-zA-ZáéíóúñÁÉÍÓÚÑ0-9\s]+)$/i);
      const foundEt = findMentionedRecord(allStages, toPart ? toPart[1] : raw, e => [e.nombre]);
      etapa = foundEt?.id || toPart?.[1]?.trim() || "";
    }
    return { tool: "move_deal_stage", args: { deal: deal?.id || "", etapa } };
  }

  // 11. COMPLETAR TAREA
  if (/\b(completa|completar|completada|completado|termina|terminar|terminada|finaliza|finalizar|finalizada|marcar hecha|marca.*hecha|marca.*completad|marca.*lista|ya hice|cerrar tarea)\b/.test(t) && /\b(tarea|pendiente|llamada|recordatorio)\b/.test(t)) {
    const tarea = findMentionedRecord((db.tareas || []).filter(x => x.estado !== "completada"), raw, x => [x.titulo]);
    return { tool: "complete_task", args: { target: tarea?.id || "" } };
  }

  // 12. ELIMINAR / BORRAR
  if (/\b(elimina|eliminar|borra|borrar|suprime|suprimir|remueve|remover)\b/.test(t)) {
    if (/\b(contacto|cliente|lead|prospecto)\b/.test(t)) return { tool: "delete_contact", args: { target: findMentionedRecord(db.contactos || [], raw, x => [x.nombre, x.email])?.id || "" } };
    if (/\b(empresa|compania)\b/.test(t)) return { tool: "delete_company", args: { target: findMentionedRecord(db.empresas || [], raw, x => [x.nombre])?.id || "" } };
    if (/\b(deal|negocio|oportunidad|trato)\b/.test(t)) return { tool: "delete_deal", args: { deal: findMentionedRecord(db.deals || [], raw, x => [x.titulo])?.id || "" } };
    if (/\b(tarea|pendiente)\b/.test(t)) return { tool: "delete_task", args: { target: findMentionedRecord(db.tareas || [], raw, x => [x.titulo])?.id || "" } };
  }

  // 13. EDITAR / ACTUALIZAR / ETIQUETAR / SCORE
  if (/\b(edita|editar|modifica|modificar|cambia|cambiar|actualiza|actualizar|corrige|ajusta|asigna|reasigna|etiqueta|ponle etiqueta|agrega etiqueta|quita etiqueta|sube.*score|suma.*puntos|baja.*score)\b/.test(t)) {
    const deal = findMentionedRecord(db.deals || [], raw, x => [x.titulo]);
    const contacto = findMentionedRecord(db.contactos || [], raw, x => [x.nombre]);
    const emp = findMentionedRecord(db.empresas || [], raw, x => [x.nombre]);

    if (/\b(score|puntos)\b/.test(t) || (contacto && /\b(estado|cliente|prospecto|lead|inactivo|telefono|correo|email|cargo)\b/.test(t))) {
      const estado = /\bcliente\b/.test(t) ? "cliente" : /\bprospecto\b/.test(t) ? "prospecto" : /\binactivo\b/.test(t) ? "inactivo" : /\blead\b/.test(t) ? "lead" : undefined;
      const num = extractMoney(raw);
      return {
        tool: "update_contact",
        args: {
          target: contacto?.id || "", estado,
          telefono: extractPhone(raw) || undefined,
          email: extractEmail(raw) || undefined,
          score_delta: /\b(score|puntos)\b/.test(t) && num !== null ? (/\b(baja|resta|quita)\b/.test(t) ? -Math.abs(num) : Math.abs(num)) : undefined
        }
      };
    }
    if (emp && /\b(empresa|ingresos|industria|sitio)\b/.test(t)) {
      const num = extractMoney(raw);
      return { tool: "update_company", args: { target: emp.id, ingresos: num !== null ? num : undefined } };
    }
    if (deal || /\b(deal|negocio|oportunidad|valor|monto|etiqueta|tag|responsable)\b/.test(t)) {
      const tagM = raw.match(/(?:etiqueta|tag)\s+["'“”]?([a-zA-Z0-9áéíóúñ_-]+)["'“”]?/i);
      const isRem = /\b(quita|quitar|elimina|borrar)\b/.test(t);
      const val = /\b(valor|monto|precio|dolares|\$)\b/.test(t) ? extractMoney(raw) : null;
      const user = findMentionedRecord(db.usuariosApp || [], raw, u => [u.name]);
      return { tool: "update_deal", args: { deal: deal?.id || "", valor: val, responsable: user?.name || undefined, add_tag: tagM && !isRem ? tagM[1] : undefined, remove_tag: tagM && isRem ? tagM[1] : undefined } };
    }
  }

  // 14. CREACIÓN DE CUALQUIER ENTIDAD
  const isCreate = /\b(crea|crear|creame|nuevo|nueva|agrega|agregar|agregame|anade|anadir|registra|registrar|registrame|guarda|guardar|guardame|anota|anotar|anotame|programa|programar|agenda|agendar|agendame|recuerdame|recuerda|recordar|emite|emitir|factura|facturar|haz|hazme|genera|generar|sube|mete|pon|ponme)\b/.test(t);
  if (isCreate) {
    if (/\b(pipeline|embudo)\b/.test(t) && !/\b(negocio|deal|oportunidad|lead|en el pipeline|al pipeline)\b/.test(t)) {
      const m = raw.match(/(?:pipeline|embudo)\s+(?:llamado|llamada|de|para)?\s*(.+)$/i);
      return { tool: "create_pipeline", args: { nombre: cleanEntityName(m?.[1] || "") } };
    }
    if (/\b(gasto|egreso|pago operativo)\b/.test(t)) {
      const monto = extractMoney(raw);
      const descM = raw.match(/(?:en|de|por|concepto|descripcion)\s+([a-zA-Záéíóúñ\s]{3,})$/i);
      return { tool: "create_expense", args: { monto, categoria: descM?.[1]?.trim()?.split(" ")[0] || "Operativo", descripcion: descM?.[1]?.trim() || raw } };
    }
    if (/\b(factura|facturar|boleta|cobro)\b/.test(t)) {
      const contacto = findMentionedRecord(db.contactos || [], raw, c => [c.nombre]);
      const monto = extractMoney(raw) || 0;
      const conceptoM = raw.match(/(?:por|concepto|de)\s+([a-zA-Záéíóúñ\s]{3,}?)(?=\s+(?:por|de|\$|\d)|$)/i);
      return { tool: "create_invoice", args: { contacto: contacto?.id || "", monto, concepto: conceptoM?.[1]?.trim() || "Servicios profesionales" } };
    }
    if (/\b(plantilla)\b/.test(t)) {
      const nomM = raw.match(/(?:plantilla(?:\s+de\s+correo|\s+email)?)\s+(?:llamada|de)?\s*([^.,;]+?)(?=\s+(?:asunto|cuerpo|mensaje)|$)/i);
      const asuM = raw.match(/asunto\s*[:,-]?\s*([^.,;]+?)(?=\s+(?:cuerpo|mensaje|texto)|$)/i);
      const cueM = extractQuotedOrTrailing(raw, ["cuerpo", "mensaje", "texto"]);
      return { tool: "create_email_template", args: { nombre: nomM?.[1]?.trim() || "Nueva Plantilla", asunto: asuM?.[1]?.trim() || "", cuerpo: cueM } };
    }
    if (/\b(formulario|form)\b/.test(t) && !/\b(deal|negocio|oportunidad)\b/.test(t)) {
      const m = raw.match(/(?:formulario|form)\s+(?:llamado|de|para)?\s*(.+)$/i);
      return { tool: "create_marketing_asset", args: { kind: "form", nombre: cleanEntityName(m?.[1] || "") } };
    }
    if (/\b(landing|pagina web|sitio web)\b/.test(t) && !/\b(deal|negocio|oportunidad|empresa|contacto|producto)\b/.test(t)) {
      const m = raw.match(/(?:landing(?:\s+page)?|pagina web|sitio web)\s+(?:llamada|de|para)?\s*(.+)$/i);
      return { tool: "create_marketing_asset", args: { kind: "landing", nombre: cleanEntityName(m?.[1] || "") } };
    }
    if (/\b(producto|servicio|articulo|item)\b/.test(t) && !/\b(deal|negocio|oportunidad|empresa)\b/.test(t)) {
      const precio = extractMoney(raw) || 0;
      const m = raw.match(/(?:producto|servicio|articulo|item)\s+(?:llamado|de)?\s*(.+)$/i);
      return { tool: "create_product", args: { nombre: cleanEntityName(m?.[1] || ""), precio } };
    }
    if (/\b(nota|apunte)\b/.test(t) && !/\b(llamada|reunion|actividad)\b/.test(t)) {
      const contacto = findMentionedRecord(db.contactos || [], raw, c => [c.nombre]);
      const deal = findMentionedRecord(db.deals || [], raw, d => [d.titulo]);
      const texto = extractQuotedOrTrailing(raw, ["que diga", "diciendo", "contenido", "texto", "nota", "apunte"]) || raw.replace(/^.*?\b(?:nota|apunte)\b[:\s-]*/i, "").trim();
      return { tool: "create_note", args: { texto, contacto: contacto?.id || "", deal: deal?.id || "", fijada: /\b(fija|fijada|importante|destacada)\b/.test(t) } };
    }
    const hasPhoneCallWord = /\b(actividad|reunion|cita|visita)\b/.test(t) || (/\bllamada\b/.test(t) && !/\b(empresa|compania|organizacion|plantilla|landing|pagina|tarea|oportunidad|venta|nota|factura|cuenta)\s+llamada\b/.test(t));
    if (hasPhoneCallWord && !/\b(tarea|recuerdame|recordar|pendiente)\b/.test(t)) {
      const tipo = /\b(reunion|cita|visita)\b/.test(t) ? "reunion" : /\b(correo|email)\b/.test(t) ? "email" : "llamada";
      const contacto = findMentionedRecord(db.contactos || [], raw, c => [c.nombre]);
      const deal = findMentionedRecord(db.deals || [], raw, d => [d.titulo]);
      const notas = extractQuotedOrTrailing(raw, ["notas", "nota", "detalle", "detalles"]);
      const titulo = raw.replace(/^(?:crea|crear|registra|registrar|agrega|agregar|agenda|agendar|anota|anotar)\s+(?:una?\s+)?/i, "").trim();
      return { tool: "create_activity", args: { tipo, titulo: titulo.slice(0, 80), notas, contacto: contacto?.id || "", deal: deal?.id || "", fecha: extractDate(raw) } };
    }
    if (/\b(tarea|recordatorio|recuerdame|recuerda|pendiente|agendar|agendame|programar)\b/.test(t)) {
      const contacto = findMentionedRecord(db.contactos || [], raw, c => [c.nombre]);
      const deal = findMentionedRecord(db.deals || [], raw, d => [d.titulo]);
      const titulo = raw
        .replace(/^(?:crea|crear|creame|agrega|agregar|programa|programar|agenda|agendar|agendame|recuerdame|recuerda|recordar|pon|ponme|anota|anotar)\s+(?:una?\s+)?(?:nueva?\s+)?(?:tarea|recordatorio|pendiente)?\s*(?:para|de|que)?\s*/i, "")
        .replace(/\b(prioridad\s+(?:alta|media|baja)|urgente|hoy|mañana|manana|pasado mañana|pasado manana)\b/gi, "")
        .trim();
      return { tool: "create_task", args: { titulo, prioridad: extractPriority(raw), vencimiento: extractDate(raw), contacto: contacto?.id || "", deal: deal?.id || "" } };
    }
    if (/\b(deal|negocio|oportunidad|trato|venta)\b/.test(t)) {
      const contacto = findMentionedRecord(db.contactos || [], raw, c => [c.nombre]);
      const empresa = findMentionedRecord(db.empresas || [], raw, e => [e.nombre]);
      const pl = findMentionedRecord(db.pipelines || [], raw, p => [p.nombre]);
      const valor = extractMoney(raw) || 0;
      const m = raw.match(/(?:deal|negocio|oportunidad|trato|venta)\s+(?:llamado|llamada|titulado)?\s*(.+)$/i);
      const titulo = cleanEntityName(m?.[1] || "") || (contacto ? `Negocio ${contacto.nombre}` : "");
      return { tool: "create_deal", args: { titulo, valor, contacto: contacto?.id || "", empresa: empresa?.id || "", pipeline: pl?.id || "" } };
    }
    if (/\b(empresa|compania|organizacion|cuenta b2b)\b/.test(t)) {
      const m = raw.match(/(?:empresa|compañ[ií]a|organizaci[oó]n)\s+(?:llamada|llamado)?\s*(.+)$/i);
      const indM = raw.match(/(?:industria|sector|rubro)\s+([a-zA-Záéíóúñ\s]+?)(?=\s+(?:ingresos|sitio|web|con|$))/i);
      return { tool: "create_company", args: { nombre: cleanEntityName(m?.[1] || ""), industria: indM?.[1]?.trim() || "", ingresos: extractMoney(raw) || "" } };
    }
    if (/\b(contacto|cliente|lead|prospecto)\b/.test(t)) {
      const m = raw.match(/(?:contacto|cliente|lead|prospecto)\s+(?:llamado|llamada|de nombre)?\s*(.+)$/i);
      const empM = raw.match(/empresa\s+([a-zA-Záéíóúñ0-9\s]+?)(?=\s+(?:telefono|teléfono|correo|email|cargo|$))/i);
      return { tool: "create_contact", args: { nombre: cleanEntityName(m?.[1] || ""), telefono: extractPhone(raw), email: extractEmail(raw), empresa: empM?.[1]?.trim() || "" } };
    }
  }

  // 15. COTIZADOR Y TIMELINE
  if (/\b(cotiza|cotizar|cotizador|calculadora|simula|simular|simulador)\b/.test(t) && !/\b(iva|descuento|%|margen)\b/.test(t)) {
    return { tool: "show_quote_calc", args: {} };
  }
  if (/\b(hice hoy|actividad.*hoy|timeline|bitacora de hoy|que paso hoy)\b/.test(t)) {
    return { tool: "show_timeline", args: {} };
  }

  // 16. RANKINGS Y COMPARATIVAS
  if (/\b(mejor cliente|mejores clientes|top clientes|cliente principal|quien compra mas)\b/.test(t)) return { tool: "rankings_query", args: { kind: "top_clients" } };
  if (/\b(negocio mas grande|deal mas grande|mejor negocio|top deals|top negocios|oportunidades mas grandes)\b/.test(t)) return { tool: "rankings_query", args: { kind: "top_deals" } };
  if (/\b(por etapa|en cada etapa|etapa.*mas dinero|distribucion del embudo)\b/.test(t)) return { tool: "rankings_query", args: { kind: "by_stage" } };
  if (/\b(mejor vendedor|ranking.*vendedor|por vendedor|por asesor|por responsable|quien vende mas)\b/.test(t)) return { tool: "rankings_query", args: { kind: "by_rep" } };
  if (/\b(cuantos contactos|cuantas empresas|cuantos productos|cuantas facturas|cuantas automatizaciones|inventario|cuantos registros)\b/.test(t)) return { tool: "rankings_query", args: { kind: "counts" } };

  // 17. RADIOGRAFÍA 360° DE UN REGISTRO ESPECÍFICO ("háblame de Evelin", "cómo va TEST", "cuál es el teléfono de Evelin")
  if (/\b(hablame de|dime de|que sabemos de|info de|informacion de|como va|detalles de|radiografia|cual es el telefono|cual es el correo|en que etapa esta|cuanto vale|datos de)\b/.test(t)) {
    const c = findMentionedRecord(db.contactos || [], raw, x => [x.nombre]);
    if (c) return { tool: "dossier_360", args: { contacto_id: c.id } };
    const d = findMentionedRecord(db.deals || [], raw, x => [x.titulo]);
    if (d) return { tool: "dossier_360", args: { deal_id: d.id } };
    const e = findMentionedRecord(db.empresas || [], raw, x => [x.nombre]);
    if (e) return { tool: "dossier_360", args: { empresa_id: e.id } };
  }

  // 18. CONSULTAR TAREAS
  if (/\b(tareas|pendientes|que tengo que hacer|mi agenda)\b/.test(t) && /\b(que|cuales|cuantas|ver|lista|listar|muestra|muestrame|dime|tengo|pendientes|hoy|vencidas)\b/.test(t)) {
    const filter = /\bhoy\b/.test(t) ? "hoy" : /\bvencid/.test(t) ? "vencidas" : /\bcompletad/.test(t) ? "completadas" : "pendientes";
    return { tool: "list_tasks", args: { filter } };
  }

  // 19. FINANZAS
  if (/\b(finanzas|margen|rentabilidad|ganancia|ganancias|gastos|comisiones|cuanto hemos vendido|cuanto vendimos|cuanto llevo vendido)\b/.test(t)) {
    return { tool: "finance_summary", args: {} };
  }

  // 20. RESUMEN EJECUTIVO
  if (/\b(resumen|como vamos|como esta el negocio|como esta todo|estado del crm|estado general|metricas|kpis|analiza|analisis|rendimiento|embudo|cuantos negocios|cuantos deals|cuanto dinero|valor del pipeline|reporte general)\b/.test(t)) {
    return { tool: "executive_summary", args: {} };
  }

  // 21. NAVEGACIÓN
  if (/\b(abre|abrir|abreme|ir a|ve a|llevame|muestra|muestrame|quiero ver|entrar a|navegar|pasame a|perfil de|ficha de)\b/.test(t)) {
    const c = findMentionedRecord(db.contactos || [], raw, x => [x.nombre]);
    if (c && /\b(perfil|contacto|cliente|lead|ficha|abre|ver)\b/.test(t)) return { tool: "navigate", args: { open_contact: c.id } };
    const d = findMentionedRecord(db.deals || [], raw, x => [x.titulo]);
    if (d && /\b(deal|negocio|oportunidad|abre|ver)\b/.test(t)) return { tool: "navigate", args: { open_deal: d.id } };
    for (const mod of MODULE_ALIASES) {
      if (mod.keys.some(k => new RegExp(`\\b${k}\\b`).test(t))) return { tool: "navigate", args: { module: mod.id } };
    }
  }

  // 22. FALLBACK: BÚSQUEDA UNIVERSAL + RESPUESTA EJECUTIVA INTELIGENTE
  const cleanQuery = raw.replace(/^(?:busca|buscar|buscame|encuentra|quien es|datos de|info de|informacion de|dime sobre|que sabes de)\s+/i, "").trim();
  return { tool: "search_crm", args: { query: cleanQuery || raw } };
}

// ─── ORQUESTADOR PRINCIPAL 100% LOCAL (SIN IA EXTERNA) ───────────────────────
export async function runAssistantCommand(rawInput, ctx) {
  let workingCtx = { ...ctx, lastContext: { ...(ctx.lastContext || {}) } };
  const results = [];

  // 0. Calculadora financiera / IVA / porcentajes / márgenes antes de dividir
  const calc = tryFinancialCalculation(rawInput);
  if (calc) {
    return { results: [calc], lastContext: { ...workingCtx.lastContext, pendingSlot: null } };
  }

  const segments = splitCompoundCommands(rawInput);
  for (const seg of segments) {
    const intent = parseLocalIntent(seg, workingCtx.db, workingCtx.lastContext);
    const res = await executeTool(intent.tool, intent.args || {}, workingCtx);
    workingCtx.lastContext = {
      ...workingCtx.lastContext,
      ...(res.updatedContext || {}),
      pendingSlot: res.pendingSlot || null
    };
    results.push(res);
  }

  return { results, lastContext: workingCtx.lastContext };
}

// Catálogo base y utilidades de Plantillas de WhatsApp para equipos comerciales

export const WA_TEMPLATE_CATS = [
  "Primer Contacto",
  "Seguimiento",
  "Cotización / Propuesta",
  "Objeciones",
  "Cierre / Pago",
  "Post-venta"
];

export const WA_TEMPLATE_VARS = [
  { key: "{nombre}", label: "Nombre cliente" },
  { key: "{empresa}", label: "Empresa" },
  { key: "{vendedor}", label: "Tu nombre" },
  { key: "{telefono}", label: "Teléfono" }
];

export const DEFAULT_WA_TEMPLATES = [
  {
    slug_base: "saludo",
    titulo: "Bienvenida / Primer Contacto",
    atajo: "saludo",
    categoria: "Primer Contacto",
    mensaje:
      "Hola {nombre}, mucho gusto. Te saluda {vendedor}. Gracias por escribirnos, ¿en qué podemos ayudarte hoy?"
  },
  {
    slug_base: "calificar",
    titulo: "Calificación de Necesidad",
    atajo: "calificar",
    categoria: "Primer Contacto",
    mensaje:
      "Hola {nombre}, para recomendarte la mejor opción cuéntame brevemente qué objetivo buscas lograr y para cuándo te gustaría implementarlo."
  },
  {
    slug_base: "propuesta",
    titulo: "Envío de Cotización / Propuesta",
    atajo: "propuesta",
    categoria: "Cotización / Propuesta",
    mensaje:
      "Hola {nombre}, te comparto la propuesta que conversamos para {empresa}. Revísala con calma y avísame si deseas ajustar algún detalle o resolver alguna consulta."
  },
  {
    slug_base: "seguimiento",
    titulo: "Seguimiento Comercial (24–48h)",
    atajo: "seguimiento",
    categoria: "Seguimiento",
    mensaje:
      "Hola {nombre}, ¿cómo estás? Paso a hacer un breve seguimiento sobre la información que te envié. ¿Tuviste oportunidad de revisarla o quedó alguna duda?"
  },
  {
    slug_base: "reunion",
    titulo: "Agendar Llamada / Demo",
    atajo: "reunion",
    categoria: "Seguimiento",
    mensaje:
      "Hola {nombre}, me encantaría mostrarte cómo funciona en una llamada breve de 15 minutos. ¿Te queda mejor hoy en la tarde o mañana en la mañana?"
  },
  {
    slug_base: "precio",
    titulo: "Objeción: Presupuesto / Precio",
    atajo: "precio",
    categoria: "Objeciones",
    mensaje:
      "Entiendo totalmente {nombre}. Más que un gasto, nuestro enfoque es que te genere retorno real desde el inicio. Si gustas, podemos revisar una opción ajustada a tu presupuesto actual."
  },
  {
    slug_base: "pensarlo",
    titulo: "Objeción: «Lo voy a pensar»",
    atajo: "pensarlo",
    categoria: "Objeciones",
    mensaje:
      "Claro {nombre}, tómate el tiempo que necesites. Para ayudarte a evaluar mejor, ¿hay algún punto específico (precio, tiempos o alcance) que te genere duda y pueda aclararte ahora?"
  },
  {
    slug_base: "reactivar",
    titulo: "Reactivar Cliente Frío",
    atajo: "reactivar",
    categoria: "Seguimiento",
    mensaje:
      "Hola {nombre}, ¿qué tal todo? Hace unos días conversamos sobre tu proyecto y quería saber si siguen evaluándolo o si prefieres que lo retomemos más adelante."
  },
  {
    slug_base: "pago",
    titulo: "Confirmación y Datos de Pago",
    atajo: "pago",
    categoria: "Cierre / Pago",
    mensaje:
      "Excelente {nombre}, me alegra que avancemos. Te comparto los datos para realizar el pago y apenas nos envíes el comprobante activamos todo de inmediato."
  },
  {
    slug_base: "postventa",
    titulo: "Agradecimiento y Post-Venta",
    atajo: "postventa",
    categoria: "Post-venta",
    mensaje:
      "Hola {nombre}, muchas gracias por tu confianza. Quedo pendiente por este medio para acompañarte en todo lo que necesites en esta etapa. ¡Seguimos en contacto!"
  }
];

export const cleanShortcut = (raw) =>
  String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 24);

/**
 * Reemplaza variables dinámicas ({nombre}, {empresa}, {vendedor}, {telefono})
 * limpiando espacios/comas si algún dato falta o es solo un número telefónico.
 */
export function renderWaTemplate(templateText, ctx = {}) {
  let out = String(templateText || "");
  const rawNombre = String(ctx.nombre || "").trim();
  const isPhoneOnly = !rawNombre || /^[+\d\s()-]{6,}$/.test(rawNombre);
  const firstName = isPhoneOnly ? "" : rawNombre.split(/\s+/)[0];
  const empresa = String(ctx.empresa || "").trim();
  const vendedor = String(ctx.vendedor || "").trim();
  const telefono = String(ctx.telefono || "").trim();

  if (firstName) {
    out = out.replace(/\{nombre\}/gi, firstName);
  } else {
    out = out
      .replace(/\s+\{nombre\}/gi, "")
      .replace(/\{nombre\}/gi, "");
  }

  if (empresa) {
    out = out.replace(/\{empresa\}/gi, empresa);
  } else {
    out = out
      .replace(/\s+para\s+\{empresa\}/gi, "")
      .replace(/\s+de\s+\{empresa\}/gi, "")
      .replace(/\{empresa\}/gi, "tu empresa");
  }

  if (vendedor) {
    out = out.replace(/\{vendedor\}/gi, vendedor);
  } else {
    out = out
      .replace(/Te saluda \{vendedor\}\.\s*/gi, "")
      .replace(/\{vendedor\}/gi, "nuestro equipo");
  }

  out = out.replace(/\{telefono\}/gi, telefono || "");
  return out.replace(/\s+([,.;!?])/g, "$1").replace(/\s{2,}/g, " ").trim();
}

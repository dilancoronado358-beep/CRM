import { Fragment } from "react";
import { T } from "../theme";

const URL_REGEX = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/gi;
const TRAILING_PUNCT_REGEX = /[.,;:!?'"\])}]+$/;

function trimUrlAndPunctuation(rawUrl) {
  let url = rawUrl;
  let trailing = "";
  while (url.length > 0) {
    const m = url.match(TRAILING_PUNCT_REGEX);
    if (!m) break;
    const ch = url[url.length - 1];
    // Conservar ')' si forma parte de un par balanceado dentro de la URL
    if (ch === ")") {
      const opens = (url.match(/\(/g) || []).length;
      const closes = (url.match(/\)/g) || []).length;
      if (closes <= opens) break;
    }
    trailing = ch + trailing;
    url = url.slice(0, -1);
  }
  return { url, trailing };
}

function renderFormattedPlainSegment(segment, keyPrefix, formatWhatsApp) {
  if (!formatWhatsApp || !segment || !segment.includes("*")) {
    return segment;
  }
  // Convierte *negrita* estilo WhatsApp sin romper asteriscos sueltos ni saltos de línea
  const parts = segment.split(/(\*[^*\n]+\*)/g);
  return parts.map((p, idx) => {
    if (p.length > 2 && p.startsWith("*") && p.endsWith("*")) {
      return <strong key={`${keyPrefix}-b-${idx}`} style={{ fontWeight: 700 }}>{p.slice(1, -1)}</strong>;
    }
    return <Fragment key={`${keyPrefix}-t-${idx}`}>{p}</Fragment>;
  });
}

/**
 * Convierte URLs (https://, http://, www.) dentro de un texto en enlaces clicables seguros
 * que abren en nueva pestaña, y opcionalmente formatea *negritas* de WhatsApp.
 */
export function renderClickableText(rawText, { isMe = false, formatWhatsApp = true } = {}) {
  const text = typeof rawText === "object" && rawText !== null
    ? JSON.stringify(rawText)
    : String(rawText ?? "");
  if (!text) return "";

  const parts = text.split(URL_REGEX);
  const linkColor = isMe ? T.linkOnMe : T.link;

  return parts.map((part, idx) => {
    if (!part) return null;
    if (/^(https?:\/\/|www\.)/i.test(part)) {
      const { url, trailing } = trimUrlAndPunctuation(part);
      if (!url) return part;
      const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;
      return (
        <Fragment key={`u-${idx}`}>
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            style={{
              color: linkColor,
              textDecoration: "underline",
              textUnderlineOffset: "3px",
              textDecorationThickness: "1.25px",
              fontWeight: 500,
              wordBreak: "break-all",
              cursor: "pointer"
            }}
          >
            {url}
          </a>
          {trailing}
        </Fragment>
      );
    }
    return (
      <Fragment key={`s-${idx}`}>
        {renderFormattedPlainSegment(part, `p-${idx}`, formatWhatsApp)}
      </Fragment>
    );
  });
}

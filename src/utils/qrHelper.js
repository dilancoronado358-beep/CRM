/**
 * Utilidades para códigos QR corporativos (vía QRCodeStyling) y tarjetas vCard (.vcf).
 */

export function buildCardPublicUrl(slug) {
  if (typeof window === "undefined") return `#/card/${slug}`;
  return `${window.location.origin}${window.location.pathname}#/card/${encodeURIComponent(slug)}`;
}

export function buildCatalogPublicUrl(slug) {
  if (typeof window === "undefined") return `#/catalogo/${slug}`;
  return `${window.location.origin}${window.location.pathname}#/catalogo/${encodeURIComponent(slug)}`;
}

export function slugifyClean(str) {
  return String(str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 42);
}

export function renderStyledQr(containerEl, url, { size = 220, color = "#0F172A" } = {}) {
  if (!containerEl || !url) return null;
  containerEl.innerHTML = "";
  if (typeof window !== "undefined" && typeof window.QRCodeStyling === "function") {
    const qr = new window.QRCodeStyling({
      width: size,
      height: size,
      type: "canvas",
      data: url,
      margin: 8,
      dotsOptions: { color, type: "rounded" },
      cornersSquareOptions: { color, type: "extra-rounded" },
      cornersDotOptions: { color, type: "dot" },
      backgroundOptions: { color: "#FFFFFF" }
    });
    qr.append(containerEl);
    return qr;
  }
  const img = document.createElement("img");
  img.alt = "Código QR";
  img.width = size;
  img.height = size;
  img.style.borderRadius = "8px";
  img.src = `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&margin=12&data=${encodeURIComponent(url)}`;
  containerEl.appendChild(img);
  return null;
}

export function downloadQrPng(url, fileName = "codigo_qr", color = "#0F172A") {
  if (typeof window !== "undefined" && typeof window.QRCodeStyling === "function") {
    const qr = new window.QRCodeStyling({
      width: 600,
      height: 600,
      type: "canvas",
      data: url,
      margin: 24,
      dotsOptions: { color, type: "rounded" },
      cornersSquareOptions: { color, type: "extra-rounded" },
      cornersDotOptions: { color, type: "dot" },
      backgroundOptions: { color: "#FFFFFF" }
    });
    qr.download({ name: fileName, extension: "png" });
    return true;
  }
  window.open(`https://api.qrserver.com/v1/create-qr-code/?size=600x600&margin=16&data=${encodeURIComponent(url)}`, "_blank", "noopener,noreferrer");
  return false;
}

export function downloadVCardFile(card) {
  if (!card) return;
  const esc = (v) => String(v || "").replace(/\r?\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,").trim();
  const fullName = String(card.nombre || "Ejecutivo").trim();
  const parts = fullName.split(/\s+/);
  const first = parts[0] || fullName;
  const last = parts.slice(1).join(" ");
  const phone = String(card.telefono || "").trim();

  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:${esc(last)};${esc(first)};;;`,
    `FN:${esc(fullName)}`,
    card.empresa ? `ORG:${esc(card.empresa)}` : null,
    card.cargo ? `TITLE:${esc(card.cargo)}` : null,
    phone ? `TEL;TYPE=CELL,VOICE:${phone}` : null,
    card.email ? `EMAIL;TYPE=INTERNET,WORK:${esc(card.email)}` : null,
    card.sitio_web ? `URL:${esc(card.sitio_web)}` : null,
    card.ciudad ? `ADR;TYPE=WORK:;;${esc(card.ciudad)};;;;` : null,
    card.bio ? `NOTE:${esc(card.bio)}` : null,
    "END:VCARD"
  ].filter(Boolean);

  const blob = new Blob([lines.join("\r\n")], { type: "text/vcard;charset=utf-8" });
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = `${slugifyClean(fullName) || "contacto"}.vcf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
}

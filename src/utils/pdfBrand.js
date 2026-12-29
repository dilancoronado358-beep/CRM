// Carga y cachea el logotipo corporativo (/brand/logo-dark.png) en Base64 para incrustarlo en PDFs A4 formales.

let cachedLogoPromise = null;

export function loadCorporateLogo() {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (cachedLogoPromise) return cachedLogoPromise;

  cachedLogoPromise = new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth || img.width;
          canvas.height = img.naturalHeight || img.height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0);
          resolve({
            dataUrl: canvas.toDataURL("image/png"),
            width: canvas.width,
            height: canvas.height,
            ratio: canvas.width / Math.max(1, canvas.height)
          });
        } catch (_) {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = "/brand/logo-dark.png";
    } catch (_) {
      resolve(null);
    }
  });

  return cachedLogoPromise;
}

export const PDF_PALETTE = {
  ink: [15, 23, 42],        // #0F172A - Negro corporativo / pizarra oscuro
  inkSoft: [51, 65, 85],    // #334155 - Texto secundario formal
  muted: [100, 116, 139],   // #64748B - Etiquetas / encabezados pequeños
  border: [203, 213, 225],  // #CBD5E1 - Líneas divisorias finas
  borderSoft: [226, 232, 240], // #E2E8F0
  surface: [248, 250, 252], // #F8FAFC - Fondo sutil de secciones
  white: [255, 255, 255],
  emerald: [6, 95, 70],     // #065F46 - Verde institucional sobrio
  emeraldBg: [236, 253, 245], // #ECFDF5
  emeraldBorder: [167, 243, 208],
  red: [153, 27, 27]        // #991B1B - Rojo institucional sobrio
};

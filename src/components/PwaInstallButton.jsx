import { useState, useEffect } from "react";
import { T } from "../theme";
import { Ico, Modal, Btn } from "./ui";

const detectPlatform = () => {
  if (typeof navigator === "undefined") return { isIOS: false, isAndroid: false, isStandalone: false };
  const ua = navigator.userAgent || "";
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isStandalone = Boolean(
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.navigator?.standalone === true
  );
  return { isIOS, isAndroid, isStandalone };
};

export const usePwaInstall = () => {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [installed, setInstalled] = useState(() => detectPlatform().isStandalone);
  const [showGuide, setShowGuide] = useState(false);
  const { isIOS, isAndroid } = detectPlatform();

  useEffect(() => {
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    const onAppInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
      setShowGuide(false);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  const triggerInstall = async () => {
    if (deferredPrompt) {
      try {
        deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice?.outcome === "accepted") {
          setInstalled(true);
        }
        setDeferredPrompt(null);
        return;
      } catch (_) {}
    }
    setShowGuide(true);
  };

  return {
    installed,
    canNativeInstall: Boolean(deferredPrompt),
    isIOS,
    isAndroid,
    showGuide,
    setShowGuide,
    triggerInstall
  };
};

export const PwaInstallModal = ({ open, onClose, isIOS, isAndroid }) => {
  if (!open) return null;
  return (
    <Modal open={open} onClose={onClose} title="Instalar Ensing CRM" width={460}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: 12, borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}` }}>
          <img
            src="/icons/icon-192.png"
            alt="Ensing CRM"
            style={{ width: 44, height: 44, borderRadius: 10, border: `1px solid ${T.border}`, flexShrink: 0 }}
          />
          <div>
            <div style={{ fontSize: 14, fontWeight: 700, color: T.white }}>Ensing CRM App</div>
            <div style={{ fontSize: 12, color: T.whiteDim }}>Acceso directo en pantalla de inicio a pantalla completa, sin barras del navegador.</div>
          </div>
        </div>

        {isIOS ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13, color: T.whiteOff, lineHeight: 1.5 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em" }}>
              Pasos en iPhone / iPad (Safari o Chrome)
            </div>
            <div style={{ padding: "10px 12px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}` }}>
              <strong>1.</strong> Pulsa el botón <strong>Compartir</strong> (cuadro con flecha hacia arriba) en la barra inferior o superior del navegador.
            </div>
            <div style={{ padding: "10px 12px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}` }}>
              <strong>2.</strong> Desliza y toca <strong>«Agregar a pantalla de inicio»</strong> (Add to Home Screen).
            </div>
            <div style={{ padding: "10px 12px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}` }}>
              <strong>3.</strong> Pulsa <strong>«Agregar»</strong> arriba a la derecha. Quedará instalada como app nativa.
            </div>
          </div>
        ) : isAndroid ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13, color: T.whiteOff, lineHeight: 1.5 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em" }}>
              Pasos en Android (Google Chrome)
            </div>
            <div style={{ padding: "10px 12px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}` }}>
              <strong>1.</strong> Toca el menú <strong>⋮</strong> en la esquina superior derecha de Chrome.
            </div>
            <div style={{ padding: "10px 12px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}` }}>
              <strong>2.</strong> Selecciona <strong>«Instalar aplicación»</strong> o <strong>«Agregar a la pantalla principal»</strong>.
            </div>
            <div style={{ padding: "10px 12px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}` }}>
              <strong>3.</strong> Confirma en <strong>«Instalar»</strong>.
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13, color: T.whiteOff, lineHeight: 1.5 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em" }}>
              Pasos en PC (Google Chrome / Edge)
            </div>
            <div style={{ padding: "10px 12px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}` }}>
              <strong>1.</strong> Haz clic en el ícono de <strong>Instalar</strong> al final de la barra de direcciones de Chrome (o abre el menú <strong>⋮ → Guardar y compartir → Instalar Ensing CRM</strong>).
            </div>
            <div style={{ padding: "10px 12px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}` }}>
              <strong>2.</strong> Haz clic en <strong>«Instalar»</strong> para crear el acceso directo en tu escritorio y barra de tareas.
            </div>
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", paddingTop: 6 }}>
          <Btn variant="primario" size="sm" onClick={onClose}>Entendido</Btn>
        </div>
      </div>
    </Modal>
  );
};

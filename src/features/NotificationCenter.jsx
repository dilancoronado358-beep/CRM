import { useState, useMemo, useEffect } from "react";
import { T } from "../theme";
import { Ico } from "../components/ui";
import { sileo } from "../utils/sileo";
import {
  getReminderPrefs,
  saveReminderPrefs,
  getNotificationSupportInfo,
  requestBrowserNotificationPermission,
  playNotificationChime,
  showDeviceNotification
} from "../utils/reminderNotifications";

export const NotificationCenter = ({ db, guardarEnSupa, setModulo }) => {
  const [isOpen, setIsOpen] = useState(false);
  const user = db.usuario;
  const [prefs, setPrefs] = useState(() => getReminderPrefs(user));
  const [permInfo, setPermInfo] = useState(() => getNotificationSupportInfo());

  useEffect(() => {
    setPrefs(getReminderPrefs(user));
    setPermInfo(getNotificationSupportInfo());
  }, [user?.id, user?.org_id, isOpen]);

  useEffect(() => {
    const sync = (e) => {
      if (e.detail) setPrefs(e.detail);
      else setPrefs(getReminderPrefs(user));
    };
    window.addEventListener("crm-reminder-prefs-changed", sync);
    return () => window.removeEventListener("crm-reminder-prefs-changed", sync);
  }, [user?.id]);

  const notis = useMemo(() => {
    return (db.notificaciones || [])
      .filter(n => n.usuario_id === user?.id || !n.usuario_id)
      .sort((a, b) => new Date(b.creado) - new Date(a.creado));
  }, [db.notificaciones, user?.id]);

  const noLeidas = notis.filter(n => !n.leida).length;

  const marcarLeida = async (id) => {
    const n = notis.find(x => x.id === id);
    if (n) await guardarEnSupa("notificaciones", { ...n, leida: true });
  };

  const marcarTodasLeidas = async () => {
    for (const n of notis.filter(x => !n.leida)) {
      await guardarEnSupa("notificaciones", { ...n, leida: true });
    }
  };

  const toggleSound = (e) => {
    e.stopPropagation();
    const nextEnabled = !prefs.soundEnabled;
    const saved = saveReminderPrefs(user, { soundEnabled: nextEnabled });
    setPrefs(saved);
    if (nextEnabled) {
      playNotificationChime(saved.soundTone, saved.soundVolume);
    }
  };

  const activarNotificaciones = async (e) => {
    e.stopPropagation();
    const res = await requestBrowserNotificationPermission();
    setPermInfo(getNotificationSupportInfo());
    if (res.ok) {
      const saved = saveReminderPrefs(user, { pushNotif: true, soundEnabled: true });
      setPrefs(saved);
      await showDeviceNotification({
        title: "Recordatorios activados",
        body: "Ahora recibirás alertas con sonido en tu computadora o celular.",
        tag: "crm-welcome-notif",
        url: "tareas",
        prefs: saved,
        forceSound: true
      });
      sileo.success("Notificaciones activadas en este dispositivo");
    } else if (res.needsIOSInstall) {
      sileo.info("En iPhone instala primero la app desde Compartir → Agregar a pantalla de inicio para recibir notificaciones nativas.");
    } else if (res.permission === "denied") {
      sileo.error("Permiso bloqueado en el navegador. Actívalo desde el ícono del candado junto a la dirección web.");
    }
  };

  const probarAlerta = async (e) => {
    e.stopPropagation();
    const res = await showDeviceNotification({
      title: "Recordatorio Ensing CRM",
      body: "Así sonarán y se verán tus recordatorios de tareas y citas.",
      tag: `crm-test-${Date.now()}`,
      url: "tareas",
      prefs,
      forceSound: true
    });
    if (!res.nativeShown && permInfo.permission !== "granted") {
      sileo.info("Sonido reproducido. Activa el permiso del navegador para ver el aviso nativo del sistema.");
    }
  };

  const abrirConfigRecordatorios = () => {
    localStorage.setItem("config_active_tab", "recordatorios");
    setModulo("config");
    setIsOpen(false);
  };

  return (
    <div style={{ position: "relative" }}>
      <button onClick={() => setIsOpen(!isOpen)}
        aria-label="Notificaciones y recordatorios"
        title="Notificaciones y recordatorios"
        style={{ background: "transparent", border: "none", cursor: "pointer", position: "relative", padding: 8, display: "flex", alignItems: "center", color: noLeidas > 0 ? T.teal : T.whiteDim, transition: "transform .2s" }}
        onMouseEnter={e => e.currentTarget.style.transform = "scale(1.08)"}
        onMouseLeave={e => e.currentTarget.style.transform = "scale(1)"}>
        <Ico k="bell" size={19} />
        {noLeidas > 0 && (
          <div style={{ position: "absolute", top: 4, right: 4, background: T.red, color: "#fff", fontSize: 9, fontWeight: 900, minWidth: 16, height: 16, padding: "0 3px", borderRadius: 99, display: "flex", alignItems: "center", justifyContent: "center", border: `2px solid ${T.bg1}`, boxShadow: "0 2px 4px rgba(0,0,0,0.2)" }}>
            {noLeidas > 99 ? "99+" : noLeidas}
          </div>
        )}
      </button>

      {isOpen && (
        <>
          <div onClick={() => setIsOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 9998 }} />
          <div style={{ position: "absolute", top: 44, right: -8, width: "min(360px, calc(100vw - 24px))", background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 12, boxShadow: "0 14px 40px rgba(0,0,0,0.22)", zIndex: 9999, overflow: "hidden", animation: "slide-down 0.18s ease-out" }}>
            <div style={{ padding: "12px 14px", borderBottom: `1px solid ${T.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, background: T.bg1 }}>
              <div style={{ fontWeight: 700, fontSize: 13, color: T.white, display: "flex", alignItems: "center", gap: 7 }}>
                <Ico k="bell" size={14} style={{ color: T.white }} />
                <span>Notificaciones</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <button
                  type="button"
                  onClick={toggleSound}
                  title={prefs.soundEnabled ? "Silenciar sonido" : "Activar sonido"}
                  style={{ height: 26, width: 28, borderRadius: 6, border: `1px solid ${T.border}`, background: T.bg0, color: prefs.soundEnabled ? T.white : T.whiteDim, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
                >
                  <Ico k={prefs.soundEnabled ? "volume" : "volume-x"} size={13} />
                </button>
                <button
                  type="button"
                  onClick={probarAlerta}
                  title="Probar sonido y notificación"
                  style={{ height: 26, padding: "0 8px", borderRadius: 6, border: `1px solid ${T.border}`, background: T.bg0, color: T.white, fontSize: 11, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}
                >
                  Probar
                </button>
                {noLeidas > 0 && (
                  <button type="button" onClick={marcarTodasLeidas} style={{ background: "none", border: "none", color: T.teal, fontSize: 11, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
                    Leídas
                  </button>
                )}
              </div>
            </div>

            {permInfo.permission !== "granted" && (
              <div style={{ padding: "10px 14px", background: T.bg0, borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                <div style={{ fontSize: 11.5, color: T.whiteDim, lineHeight: 1.35 }}>
                  {permInfo.needsIOSInstall
                    ? "En iPhone, instala la app en Inicio para recibir alertas nativas."
                    : permInfo.permission === "denied"
                      ? "Permiso bloqueado en el navegador. Habilítalo en ajustes del sitio."
                      : "Activa las alertas para recibir recordatorios en tu PC o celular."}
                </div>
                {permInfo.supported && permInfo.permission !== "denied" && (
                  <button
                    type="button"
                    onClick={activarNotificaciones}
                    style={{ background: T.teal, color: T.btnText, border: "none", borderRadius: 6, padding: "6px 10px", fontSize: 11, fontWeight: 700, cursor: "pointer", flexShrink: 0, fontFamily: "inherit" }}
                  >
                    Activar
                  </button>
                )}
              </div>
            )}

            <div style={{ maxHeight: 360, overflowY: "auto", background: T.bg2 }}>
              {notis.length === 0 && <div style={{ padding: 36, textAlign: "center", color: T.whiteDim, fontSize: 12 }}>No tienes notificaciones pendientes.</div>}
              {notis.map(n => (
                <div key={n.id} onClick={() => { marcarLeida(n.id); if (n.url) setModulo(n.url); setIsOpen(false); }}
                  style={{ padding: "13px 16px", borderBottom: `1px solid ${T.border}`, cursor: "pointer", transition: "background .15s", background: n.leida ? "transparent" : T.bg1, borderLeft: `3px solid ${n.leida ? "transparent" : T.teal}` }}
                  onMouseEnter={e => e.currentTarget.style.background = T.bg3}
                  onMouseLeave={e => e.currentTarget.style.background = n.leida ? "transparent" : T.bg1}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginBottom: 3 }}>
                    <div style={{ fontWeight: 700, fontSize: 12, color: n.leida ? T.whiteDim : T.white }}>{n.titulo}</div>
                    <div style={{ fontSize: 10, color: T.whiteDim, flexShrink: 0 }}>{new Date(n.creado).toLocaleDateString()}</div>
                  </div>
                  <div style={{ fontSize: 12, color: n.leida ? T.whiteDim : T.whiteOff, lineHeight: 1.4 }}>{n.mensaje}</div>
                </div>
              ))}
            </div>

            <div style={{ padding: "10px 14px", borderTop: `1px solid ${T.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", background: T.bg1 }}>
              <button
                type="button"
                onClick={abrirConfigRecordatorios}
                style={{ background: "none", border: "none", color: T.white, fontSize: 11.5, fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6, fontFamily: "inherit", padding: 0 }}
              >
                <Ico k="cog" size={12} style={{ color: T.whiteDim }} /> Configurar recordatorios
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                style={{ background: "none", border: "none", color: T.whiteDim, fontSize: 11.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", padding: 0 }}
              >
                Cerrar
              </button>
            </div>
          </div>
        </>
      )}
      <style>{`@keyframes slide-down { from { opacity:0; transform:translateY(-8px); } to { opacity:1; transform:translateY(0); } }`}</style>
    </div>
  );
};

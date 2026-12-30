import { useState, useEffect, useRef } from "react";
import { T, THEMES, applyTheme, resolveThemeId } from "../theme";
import { Btn, Inp, Sel, Campo, Tarjeta, EncabezadoSeccion, Celda, CabeceraTabla, FilaTabla, Chip, Ico, Modal, ConfirmModal, IndSupa } from "../components/ui";
import { fdtm, uuid, uid, getApiUrl } from "../utils";
import { sb } from "../hooks/useSupaState";
import axios from "axios";
import { sileo } from "../utils/sileo";
import { checkPlanLimit, getPlanLimitError, PLAN_META, PLAN_LIMITS, getUsageStats } from "../utils/planes";
import { OrganizacionesAdmin } from "./OrganizacionesAdmin";
import { RenewalModal } from "../components/SubscriptionGuard";
import { evaluateOrgAccess, addDaysISO, PLANTILLAS_MENSAJE, DEFAULT_SUSCRIPCION, formatFechaES } from "../utils/suscripcion";
import { getAccessibleWhatsAppAccounts } from "../utils/whatsappAccess";
import { useIsMobile } from "../hooks/useIsMobile";
import {
  CHIME_PRESETS,
  getReminderPrefs,
  saveReminderPrefs,
  getNotificationSupportInfo,
  requestBrowserNotificationPermission,
  playNotificationChime,
  showDeviceNotification
} from "../utils/reminderNotifications";

// Importamos el cliente de web sockets para comunicarse con el bot local
import { io } from "socket.io-client";

// Helper para generar el código QR Estilizado usando qr-code-styling
const StyledQRCode = ({ raw_qr }) => {
  const ref = useRef(null);

  useEffect(() => {
    if (ref.current && raw_qr && window.QRCodeStyling) {
      ref.current.innerHTML = "";
      const qrCode = new window.QRCodeStyling({
        width: 280,
        height: 280,
        data: raw_qr,
        image: "/brand/symbol.png",
        dotsOptions: { color: "#000000", type: "rounded" },
        cornersSquareOptions: { color: "#00c8b6", type: "extra-rounded" },
        cornersDotOptions: { color: "#00c8b6", type: "dot" },
        imageOptions: { crossOrigin: "anonymous", margin: 10, imageSize: 0.4 }
      });
      qrCode.append(ref.current);
    }
  }, [raw_qr]);

  return <div ref={ref} />;
};

export const Configuracion = ({ db, setDb, guardarEnSupa, eliminarDeSupa, estadoSupa, esAdminGlobal, recargar }) => {
  const API_URL = getApiUrl(db);
  const isMobile = useIsMobile(900);

  const [tab, setTab] = useState(localStorage.getItem("config_active_tab") || "perfil");
  const [showWAModal, setShowWAModal] = useState(false);
  const socketRef = useRef(null);

  useEffect(() => {
    // Limpiar el puente de navegación para que no persista en recargas manuales
    localStorage.removeItem("config_active_tab");
    if (localStorage.getItem("config_open_new_wa") === "1") {
      localStorage.removeItem("config_open_new_wa");
      setTab("wa_channels");
      setShowWAModal(true);
    }
  }, []);

  const [fPerfil, setFPerfil] = useState({ name: db.usuario?.name || "", email: db.usuario?.email || "", idioma: db.usuario?.idioma || "es" });
  const profilePicRef = useRef(null);

  const handleProfilePicChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { sileo.error("La foto no debe superar 5MB."); return; }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const b64 = ev.target.result;

      const payload = {
        id: db.usuario.id,
        name: db.usuario.name,
        email: db.usuario.email,
        avatar: db.usuario.avatar,
        role: db.usuario.role,
        activo: db.usuario.activo,
        org_id: db.usuario.org_id,
        whatsappaccess: db.usuario.whatsappaccess,
        tema: db.usuario.tema,
        profilePic: b64
      };

      guardarEnSupa("usuariosApp", payload);
      setDb(d => ({ ...d, usuario: { ...d.usuario, profilePic: b64 } }));
    };
    reader.readAsDataURL(file);
    e.target.value = null;
  };

  const [fPassword, setFPassword] = useState({ nueva: "", confirmar: "" });
  const [cargandoPass, setCargandoPass] = useState(false);
  const [fEmail, setFEmail] = useState(db.email_accounts?.[0] || {
    email: "",
    password_hash: "",
    provider: "custom",
    smtp_host: "smtp.mailgun.org",
    smtp_port: 587,
    imap_host: "imap.mailgun.org",
    imap_port: 993
  });
  const [probandoEmail, setProbandoEmail] = useState(false);
  const orgIdInicial = db.usuario?.org_id || '00000000-0000-0000-0000-000000000001';
  const orgInicial = db.organizacion?.find(o => o.id === orgIdInicial);

  const [fEmpresa, setFEmpresa] = useState(orgInicial?.nombre || db.empresaConfigs?.nombre || "Mi Empresa CRM");
  const initialRawUrl = orgInicial?.config?.wa_server_url || orgInicial?.wa_server_url || db.api_settings?.[0]?.wa_server_url || "";
  const [fWaUrl, setFWaUrl] = useState(initialRawUrl && !initialRawUrl.includes("ngrok") ? initialRawUrl : getApiUrl(db));

  useEffect(() => {
    const orgId = db.usuario?.org_id || '00000000-0000-0000-0000-000000000001';
    const orgData = db.organizacion?.find(o => o.id === orgId);
    const empresaCfg = Array.isArray(db.empresaConfigs) ? db.empresaConfigs?.[0] : db.empresaConfigs;
    if (orgData?.nombre) setFEmpresa(orgData.nombre);
    else if (empresaCfg?.nombre && empresaCfg.nombre !== "Mi Empresa CRM") setFEmpresa(empresaCfg.nombre);
    const url = orgData?.config?.wa_server_url || orgData?.wa_server_url || db.api_settings?.[0]?.wa_server_url || "";
    if (url && !url.includes("ngrok")) setFWaUrl(url);
    else setFWaUrl(getApiUrl(db));
  }, [db.organizacion, db.empresaConfigs, db.api_settings, db.usuario?.org_id]);

  const [showUserModal, setShowUserModal] = useState(false);
  const [recordatorios, setRecordatorios] = useState(() => ({
    ...getReminderPrefs(db.usuario),
    ...(db.recordatorios || {})
  }));
  const [notifPermInfo, setNotifPermInfo] = useState(() => getNotificationSupportInfo());

  useEffect(() => {
    setRecordatorios(getReminderPrefs(db.usuario));
    setNotifPermInfo(getNotificationSupportInfo());
  }, [db.usuario?.id, db.usuario?.org_id]);

  const [fNuevoUser, setFNuevoUser] = useState({ name: "", email: "", password: "", role: "ventas" });
  const [cargandoUser, setCargandoUser] = useState(false);

  // Estados del Chatbot Local
  const [waQR, setWaQR] = useState("");
  const [waConnected, setWaConnected] = useState(false);

  // Estados API & Webhooks
  const [showWebhookModal, setShowWebhookModal] = useState(false);
  const [showOrgModal, setShowOrgModal] = useState(false);
  const [showDelEmailModal, setShowDelEmailModal] = useState(false);
  const [selectedEmailAcc, setSelectedEmailAcc] = useState(null);
  const [fWebhook, setFWebhook] = useState({ url: "", evento: "deal.ganado" });
  const [fOrg, setFOrg] = useState({ nombre: "", slug: "", plan: "estandar", modo: "prueba", dias_prueba: 7 });
  const [showRenewalModal, setShowRenewalModal] = useState(false);
  const [confirmDlg, setConfirmDlg] = useState(null);
  const [showSwitchModal, setShowSwitchModal] = useState(false);
  const [targetOrgId, setTargetOrgId] = useState(null);
  const [cargandoApi, setCargandoApi] = useState(false);
  const [cargandoOrg, setCargandoOrg] = useState(false);

  const confirmSwitch = (orgId) => {
    setTargetOrgId(orgId);
    setShowSwitchModal(true);
  };
  const [showUserListModal, setShowUserListModal] = useState(false);
  const [orgAuditada, setOrgAuditada] = useState(null);


  const [waInstancesStatus, setWaInstancesStatus] = useState({}); // { [accId]: { qr, ready } }
  const [showManualEmail, setShowManualEmail] = useState(false);
  const [showQRModal, setShowQRModal] = useState(false);
  const [currentAccountQR, setCurrentAccountQR] = useState(null);

  const [fWAAccount, setFWAAccount] = useState({
    nombre: "",
    acceso: "todos",
    provider: "wwebjs",
    meta_token: "",
    meta_phone_id: "",
    meta_verify_token: ""
  });
  const [metaStep, setMetaStep] = useState(1);
  const [verifyingMeta, setVerifyingMeta] = useState(false);
  const [metaEditAcc, setMetaEditAcc] = useState(null);
  const [fMetaEdit, setFMetaEdit] = useState({ meta_token: "", meta_phone_id: "", meta_verify_token: "" });
  const [metaTestPhone, setMetaTestPhone] = useState("");
  const [sendingMetaTest, setSendingMetaTest] = useState(false);

  useEffect(() => {
    const finalUrl = (fWaUrl && !fWaUrl.includes("ngrok")) ? fWaUrl : getApiUrl(db);
    socketRef.current = io(finalUrl, {
      transports: ['websocket', 'polling'],
      autoConnect: true
    });
    const socket = socketRef.current;

    const registerChannels = () => {
      if (db.usuario?.org_id) {
        socket.emit('join_org', db.usuario.org_id);
      }
      getAccessibleWhatsAppAccounts(db.whatsapp_accounts, db.usuario).forEach(acc => {
        socket.emit('get_whatsapp_status', { accountId: acc.id });
      });
    };

    socket.on('connect', registerChannels);
    registerChannels();

    socket.on('whatsapp_qr', ({ accountId, qr, raw_qr }) => {
      setWaInstancesStatus(prev => ({ ...prev, [accountId]: { ...prev[accountId], qr, raw_qr, ready: false, error: "" } }));
    });

    socket.on('whatsapp_ready', ({ accountId, numero, provider }) => {
      setWaInstancesStatus(prev => ({ ...prev, [accountId]: { ...prev[accountId], qr: "", raw_qr: "", ready: true, error: "", provider } }));
      setDb(prev => ({
        ...prev,
        whatsapp_accounts: (prev.whatsapp_accounts || []).map(a => a.id === accountId ? { ...a, estado: 'conectado', numero: numero || a.numero } : a)
      }));
    });

    socket.on('whatsapp_status', ({ accountId, ready, error, numero, provider }) => {
      setWaInstancesStatus(prev => ({ ...prev, [accountId]: { ...prev[accountId], ready: Boolean(ready), error: error || "", provider } }));
      if (ready && numero) {
        setDb(prev => ({
          ...prev,
          whatsapp_accounts: (prev.whatsapp_accounts || []).map(a => a.id === accountId ? { ...a, estado: 'conectado', numero } : a)
        }));
      }
    });

    socket.on('whatsapp_disconnected', ({ accountId, error }) => {
      setWaInstancesStatus(prev => ({ ...prev, [accountId]: { ...prev[accountId], ready: false, qr: "", error: error || "" } }));
    });

    // Pedir estado de todas las cuentas conocidas al montar
    if (socket.connected) registerChannels();

    return () => {
      if (socketRef.current) {
        socketRef.current.disconnect();
      }
    };
  }, [fWaUrl, db.usuario?.org_id]);


  useEffect(() => {
    const orgActual = db.organizacion?.find(o => o.id === db.usuario?.org_id);
    const globalUrl = orgActual?.wa_server_url;
    if (globalUrl && !fWaUrl) {
      setFWaUrl(globalUrl);
    }
  }, [db.usuario?.org_id, db.organizacion]);

  const vincularWA = (accountId) => {
    if (socketRef.current) {
      const acc = (db.whatsapp_accounts || []).find(a => a.id === accountId);
      setCurrentAccountQR(acc);
      setShowQRModal(true);
      socketRef.current.emit('init_whatsapp_account', { accountId, orgId: db.usuario?.org_id });
      socketRef.current.emit('get_whatsapp_status', { accountId });
      sileo.info("⏳ Inicializando canal... El QR aparecerá en breve.");
    }
  };

  const desvincularWA = (accountId) => {
    setConfirmDlg({
      title: "Desconectar canal de WhatsApp",
      description: "¿Deseas cerrar la sesión de WhatsApp en este canal? Podrás volver a vincularlo escaneando un nuevo código QR.",
      confirmText: "Desconectar",
      variant: "danger",
      onConfirm: () => {
        if (socketRef.current) {
          socketRef.current.emit('whatsapp_logout', { accountId });
        }
      }
    });
  };

  const agregarCuentaWA = async () => {
    if (!fWAAccount.nombre.trim()) return sileo.error("Nombre del canal requerido");

    // Evitar duplicados: verificar si ya existe un canal con el mismo nombre
    const nombreLower = fWAAccount.nombre.trim().toLowerCase();
    const yaExiste = (db.whatsapp_accounts || []).some(
      a => a.activo !== false && a.nombre?.toLowerCase() === nombreLower
    );
    if (yaExiste) return sileo.error(`Ya existe un canal llamado "${fWAAccount.nombre}". Usa un nombre diferente.`);

    let verifiedPhoneId = fWAAccount.meta_phone_id.trim();
    let verifiedNumero = null;
    let verifiedName = "";
    let autoResolvedWaba = false;

    if (fWAAccount.provider === 'meta') {
      if (!fWAAccount.meta_token.trim() || !verifiedPhoneId || !fWAAccount.meta_verify_token.trim()) {
        return sileo.error("Completa Access Token, Phone Number ID y Verify Token.");
      }
      setVerifyingMeta(true);
      try {
        const res = await fetch(`${getApiUrl(db)}/api/whatsapp/meta/verify`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            meta_token: fWAAccount.meta_token.trim(),
            meta_phone_id: verifiedPhoneId
          })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || "Meta rechazó las credenciales proporcionadas.");
        }
        verifiedPhoneId = data.phoneId;
        verifiedNumero = data.displayPhoneNumber || null;
        verifiedName = data.verifiedName || "";
        autoResolvedWaba = Boolean(data.autoResolvedFromWaba);
      } catch (err) {
        sileo.error(err.message || "No se pudo verificar la conexión con Meta API.");
        setVerifyingMeta(false);
        return;
      }
      setVerifyingMeta(false);
    }

    const nueva = {
      id: uuid(),
      org_id: db.usuario?.org_id,
      user_id: db.usuario?.id,
      nombre: fWAAccount.nombre.trim(),
      acceso: fWAAccount.acceso,
      provider: fWAAccount.provider,
      meta_token: fWAAccount.provider === 'meta' ? fWAAccount.meta_token.trim() : null,
      meta_phone_id: fWAAccount.provider === 'meta' ? verifiedPhoneId : null,
      meta_verify_token: fWAAccount.provider === 'meta' ? fWAAccount.meta_verify_token.trim() : null,
      numero: verifiedNumero,
      activo: true,
      estado: fWAAccount.provider === 'meta' ? 'conectado' : 'desconectado'
    };

    const { data: confirmado, error } = await guardarEnSupa("whatsapp_accounts", nueva);

    if (!error) {
      const accSaved = confirmado || nueva;
      window.emitCrmSync?.("crm_wa_account_updated", { action: "upsert", org_id: nueva.org_id, account: accSaved });
      setShowWAModal(false);
      if (fWAAccount.provider === 'meta') {
        socketRef.current?.emit('init_whatsapp_account', { accountId: accSaved.id, orgId: db.usuario?.org_id, force: true });
        setWaInstancesStatus(prev => ({ ...prev, [accSaved.id]: { ready: true, error: "", provider: "meta" } }));
        sileo.success(
          `Meta Cloud API verificado y conectado (${verifiedNumero || verifiedPhoneId}${verifiedName ? ` · ${verifiedName}` : ""})${autoResolvedWaba ? ". Phone Number ID resuelto automáticamente." : "."}`
        );
      } else {
        sileo.success("Canal creado. Ahora puedes vincularlo con código QR.");
      }
      setFWAAccount({ nombre: "", acceso: "todos", provider: "wwebjs", meta_token: "", meta_phone_id: "", meta_verify_token: "" });
      setMetaStep(1);
    } else {
      console.error("Error guardando cuenta WA:", error);
      sileo.error(`Error: ${error?.message || "No se pudo guardar el canal"}`);
    }
  };

  const abrirEditorMeta = (acc) => {
    setMetaEditAcc(acc);
    setFMetaEdit({
      meta_token: acc.meta_token || "",
      meta_phone_id: acc.meta_phone_id || "",
      meta_verify_token: acc.meta_verify_token || ""
    });
    setMetaTestPhone("");
  };

  const guardarYVerificarMetaEdit = async () => {
    if (!metaEditAcc) return;
    if (!fMetaEdit.meta_token.trim() || !fMetaEdit.meta_phone_id.trim()) {
      return sileo.error("Ingresa el Access Token y el Phone Number ID.");
    }
    setVerifyingMeta(true);
    try {
      const res = await fetch(`${getApiUrl(db)}/api/whatsapp/meta/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId: metaEditAcc.id,
          meta_token: fMetaEdit.meta_token.trim(),
          meta_phone_id: fMetaEdit.meta_phone_id.trim(),
          meta_verify_token: fMetaEdit.meta_verify_token.trim()
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Meta rechazó las credenciales.");

      const updated = {
        ...metaEditAcc,
        meta_token: fMetaEdit.meta_token.trim(),
        meta_phone_id: data.phoneId,
        meta_verify_token: fMetaEdit.meta_verify_token.trim() || metaEditAcc.meta_verify_token,
        numero: data.displayPhoneNumber || metaEditAcc.numero,
        estado: "conectado"
      };
      setDb(prev => ({
        ...prev,
        whatsapp_accounts: (prev.whatsapp_accounts || []).map(a => a.id === updated.id ? updated : a)
      }));
      setMetaEditAcc(updated);
      setFMetaEdit(f => ({ ...f, meta_phone_id: data.phoneId }));
      setWaInstancesStatus(prev => ({ ...prev, [updated.id]: { ready: true, error: "", provider: "meta" } }));
      window.emitCrmSync?.("crm_wa_account_updated", { action: "upsert", org_id: updated.org_id || db.usuario?.org_id, account: updated });
      sileo.success(`Conectado con Meta Cloud API (${data.displayPhoneNumber || data.phoneId}${data.verifiedName ? ` · ${data.verifiedName}` : ""}).`);
    } catch (err) {
      setWaInstancesStatus(prev => ({ ...prev, [metaEditAcc.id]: { ready: false, error: err.message, provider: "meta" } }));
      sileo.error(err.message);
    } finally {
      setVerifyingMeta(false);
    }
  };

  const enviarPruebaMetaTemplate = async () => {
    if (!metaEditAcc) return;
    const cleanPhone = metaTestPhone.replace(/\D/g, "");
    if (!cleanPhone || cleanPhone.length < 8) {
      return sileo.error("Ingresa un número de WhatsApp con código de país (ej. 593969930639).");
    }
    setSendingMetaTest(true);
    try {
      const res = await fetch(`${getApiUrl(db)}/api/whatsapp/meta/test-template`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId: metaEditAcc.id,
          to: cleanPhone,
          templateName: "hello_world",
          languageCode: "en_US"
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Meta no permitió el envío de prueba.");
      sileo.success(`Plantilla hello_world enviada a +${cleanPhone}. Revisa tu WhatsApp.`);
    } catch (err) {
      sileo.error(err.message);
    } finally {
      setSendingMetaTest(false);
    }
  };

  const eliminarWhatsAppAcc = (id) => {
    setConfirmDlg({
      title: "Eliminar canal de WhatsApp",
      description: "Esta acción desconectará y eliminará el canal y su historial de mensajes permanentemente de tu organización. ¿Deseas continuar?",
      confirmText: "Eliminar canal",
      variant: "danger",
      onConfirm: async () => {
        try { socketRef.current?.emit('whatsapp_logout', { accountId: id }); } catch (_) {}
        const { error } = await eliminarDeSupa("whatsapp_accounts", id);
        if (!error) {
          try { await sb.from("whatsapp_messages").delete().eq("account_id", id); } catch (_) {}
          setDb(prev => ({
            ...prev,
            whatsapp_accounts: (prev.whatsapp_accounts || []).filter(a => a.id !== id),
            whatsapp_messages: (prev.whatsapp_messages || []).filter(m => String(m.account_id) !== String(id))
          }));
          window.emitCrmSync?.("crm_wa_account_updated", { action: "delete", org_id: db.usuario?.org_id, id });
          sileo.success("Canal eliminado.");
        } else {
          sileo.error("Error al eliminar el canal: " + error?.message);
        }
      }
    });
  };


  useEffect(() => {
    const handleMessage = (e) => {
      if (e.data === "oauth_success") {
        sileo.success("Cuenta de correo vinculada correctamente.");
        if (recargar) {
          recargar();
        } else {
          sb.from("email_accounts").select("*").eq("user_id", db.usuario?.id)
            .then(({ data }) => {
              if (data) setDb(prev => ({ ...prev, email_accounts: data }));
            });
        }
      }
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [db.usuario?.id, recargar]);

  const handleConnectEmail = (provider) => {
    try {
      const apiBase = getApiUrl(db);
      const userId = db.usuario?.id;
      const orgId = db.usuario?.org_id;
      if (!userId) return sileo.error("No se detectó sesión de usuario.");

      const url = `${apiBase}/api/auth/${provider}?userId=${encodeURIComponent(userId)}&orgId=${encodeURIComponent(orgId || "")}`;
      const win = window.open(url, "Conectar Email", "width=600,height=700");
      if (!win) {
        sileo.error("Ventana bloqueada", { description: "Permite las ventanas emergentes (pop-ups) en tu navegador para iniciar sesión con tu cuenta de correo." });
      }
    } catch (e) {
      sileo.error("Error al abrir vinculación: " + e.message);
    }
  };

  const syncEmails = async (accountId) => {
    setProbandoEmail(true);
    try {
      const apiBase = getApiUrl(db);
      const resp = await fetch(`${apiBase}/api/email/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId })
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || data.error) throw new Error(data.error || `Error HTTP ${resp.status}`);
      if (recargar) await recargar();
      sileo.success("Correos sincronizados correctamente.");
    } catch (e) {
      sileo.error("Error al sincronizar correo", { description: e.message });
    } finally {
      setProbandoEmail(false);
    }
  };

  const handleEliminarEmailAcc = async () => {
    if (!selectedEmailAcc) return;
    try {
      await eliminarDeSupa("email_accounts", selectedEmailAcc.id);
      // Eliminar también los emails asociados a esta cuenta en Supabase para no dejar huérfanos
      await sb.from("emails").delete().eq("account_id", selectedEmailAcc.id);

      setDb(d => ({
        ...d,
        email_accounts: (d.email_accounts || []).filter(a => a.id !== selectedEmailAcc.id),
        emails: (d.emails || []).filter(e => e.account_id !== selectedEmailAcc.id)
      }));
      sileo.success("Cuenta de correo y sus correos desenlazados correctamente.");
      setShowDelEmailModal(false);
      setSelectedEmailAcc(null);
    } catch (e) {
      sileo.error("Error al eliminar la cuenta: " + e.message);
    }
  };

  const [conectando, setConectando] = useState(false);
  const [testResult, setTestResult] = useState(null);

  const probarConexionHttp = async () => {
    setConectando(true);
    setTestResult(null);
    try {
      const adminUrl = db.usuariosApp?.find(u => u.role === 'admin' && u.waServerUrl)?.waServerUrl;
      const url = fWaUrl || adminUrl;
      if (!url) throw new Error("No hay URL configurada.");
      const res = await fetch(`${url}/health`);
      const data = await res.json();
      if (data.status === 'ok') {
        setTestResult({ success: true, msg: "¡Conexión exitosa! El servidor está respondiendo." });
        try {
          const qrRes = await fetch(`${url}/qr`);
          if (qrRes.ok) {
            const qrData = await qrRes.json();
            if (qrData.qr) setWaQR(qrData.qr);
          }
        } catch (qrE) { console.log('QR no disponible por HTTP todavía'); }
        socketRef.current?.emit('get_whatsapp_status');
      } else {
        throw new Error("Respuesta inválida del servidor.");
      }
    } catch (e) {
      setTestResult({ success: false, msg: e.message === "Failed to fetch" ? "Error de Red/CORS: El servidor no permitió la conexión o el túnel está caído." : `Error: ${e.message}` });
    } finally {
      setConectando(false);
    }
  };

  const auditLogs = [
    { id: 1, action: "Login Exitoso", ip: "192.168.1.45", location: "Madrid, ES", time: new Date().toISOString() },
    { id: 2, action: "Pipeline Modificado", ip: "192.168.1.45", location: "Madrid, ES", time: new Date(Date.now() - 3600000).toISOString() },
    { id: 3, action: "Exportación Bloqueada", ip: "Unknown", location: "Beijing, CN", time: new Date(Date.now() - 86400000).toISOString(), threat: true },
  ];

  const guardarPerfil = async () => {
    if (!db.usuario?.id) {
      sileo.error("No se detectó un ID de usuario válido en tu sesión. Cierra sesión y vuelve a entrar.");
      return;
    }

    try {
      const newAvatar = (fPerfil.name || "U").split(" ").map(w => w[0]).join("").slice(0, 2).toUpperCase();
      const payload = {
        id: db.usuario.id,
        name: fPerfil.name,
        email: fPerfil.email,
        avatar: newAvatar,
        role: db.usuario.role,
        activo: db.usuario.activo,
        org_id: db.usuario.org_id,
        whatsappaccess: db.usuario.whatsappaccess,
        tema: db.usuario.tema,
        profilePic: db.usuario.profilePic
      };

      const { error } = await guardarEnSupa("usuariosApp", payload);

      if (!error) {
        setDb(d => ({ ...d, usuario: { ...d.usuario, ...payload } }));
        sileo.success("Perfil actualizado correctamente.");
      } else {
        sileo.error("Error al guardar perfil: " + error.message);
      }
    } catch (e) {
      sileo.error("Error al guardar perfil: " + e.message);
    }
  };


  const cambiarPassword = async () => {
    if (!fPassword.nueva || fPassword.nueva !== fPassword.confirmar) {
      sileo.error("Las contraseñas no coinciden o están vacías.");
      return;
    }
    if (fPassword.nueva.length < 6) {
      sileo.error("La contraseña debe tener al menos 6 caracteres.");
      return;
    }
    setCargandoPass(true);
    try {
      const { error } = await sb.auth.updateUser({ password: fPassword.nueva });
      if (error) throw error;
      setDb(d => ({
        ...d,
        usuariosApp: (d.usuariosApp || []).map(u =>
          u.email === db.usuario?.email ? { ...u, password: fPassword.nueva } : u
        )
      }));
      sileo.success("Contraseña actualizada exitosamente.");
      setFPassword({ nueva: "", confirmar: "" });
    } catch (err) {
      sileo.error("Error al cambiar la clave: " + err.message);
    } finally {
      setCargandoPass(false);
    }
  };

  const cambiarTema = (themeId) => {
    applyTheme(themeId);
    localStorage.setItem("crm_theme", themeId);

    const payload = {
      id: db.usuario.id,
      name: db.usuario.name,
      email: db.usuario.email,
      avatar: db.usuario.avatar,
      role: db.usuario.role,
      activo: db.usuario.activo,
      org_id: db.usuario.org_id,
      whatsappaccess: db.usuario.whatsappaccess,
      tema: themeId,
      profilePic: db.usuario.profilePic
    };

    guardarEnSupa("usuariosApp", payload);
    setDb(d => ({ ...d, usuario: { ...d.usuario, tema: themeId } }));
  };

  const guardarRecordatorios = () => {
    const saved = saveReminderPrefs(db.usuario, recordatorios);
    setRecordatorios(saved);
    setDb(d => ({ ...d, recordatorios: saved }));
    sileo.success("Configuración de recordatorios y sonido guardada.");
  };

  const activarNotifDispositivo = async () => {
    const res = await requestBrowserNotificationPermission();
    setNotifPermInfo(getNotificationSupportInfo());
    if (res.ok) {
      const saved = saveReminderPrefs(db.usuario, { ...recordatorios, pushNotif: true, soundEnabled: true });
      setRecordatorios(saved);
      setDb(d => ({ ...d, recordatorios: saved }));
      await showDeviceNotification({
        title: "Notificaciones activadas",
        body: "Recibirás recordatorios con sonido en este navegador y dispositivo.",
        tag: "crm-config-welcome",
        url: "tareas",
        prefs: saved,
        forceSound: true
      });
      sileo.success("Notificaciones activadas en este dispositivo.");
    } else if (res.needsIOSInstall) {
      sileo.info("En iPhone, instala la app con Compartir → Agregar a pantalla de inicio para recibir notificaciones nativas.");
    } else if (res.permission === "denied") {
      sileo.error("Permiso bloqueado en tu navegador. Habilítalo desde el candado de la barra de dirección.");
    }
  };

  const probarNotifRecordatorio = async () => {
    const saved = saveReminderPrefs(db.usuario, recordatorios);
    const res = await showDeviceNotification({
      title: "Recordatorio de prueba · Ensing CRM",
      body: "Así sonará y aparecerá cada recordatorio en tu computadora o celular.",
      tag: `crm-test-cfg-${Date.now()}`,
      url: "tareas",
      prefs: saved,
      forceSound: true
    });
    if (res.nativeShown) {
      sileo.success("Notificación enviada con sonido.");
    } else if (notifPermInfo.permission !== "granted") {
      sileo.info("Sonido reproducido. Haz clic en «Activar en este dispositivo» para recibir también la ventana del navegador.");
    }
  };

  const guardarEmpresa = async () => {
    try {
      const orgId = db.usuario?.org_id || '00000000-0000-0000-0000-000000000001';
      const orgActual = db.organizacion?.find(o => o.id === orgId) || { id: orgId, config: {} };

      const payloadOrg = {
        ...orgActual,
        id: orgId,
        nombre: fEmpresa || "Organización Principal",
        config: { ...(orgActual.config || {}), wa_server_url: fWaUrl }
      };

      const { error } = await guardarEnSupa("organizacion", payloadOrg);

      if (!error) {
        setDb(d => {
          const orgs = d.organizacion || [];
          const existe = orgs.some(o => o.id === orgId);
          const nuevasOrgs = existe ? orgs.map(o => o.id === orgId ? payloadOrg : o) : [...orgs, payloadOrg];
          return {
            ...d,
            organizacion: nuevasOrgs,
            empresaConfigs: { ...d.empresaConfigs, nombre: fEmpresa }
          };
        });
        sileo.success({ title: "Estructura sincronizada", description: "Cambios aplicados correctamente." });
      } else {
        sileo.error("Error guardando organización: " + error.message);
      }
    } catch (e) {
      sileo.error("Error al sincronizar tenant: " + e.message);
    }
  };

  const handleCrearUsuario = async () => {
    if (!fNuevoUser.name.trim() || !fNuevoUser.email.trim() || !fNuevoUser.password.trim()) {
      sileo.error("Completa todos los campos antes de continuar.");
      return;
    }
    if (fNuevoUser.password.length < 6) {
      sileo.error("La contraseña debe tener al menos 6 caracteres.");
      return;
    }
    // if (fNuevoUser.email.toLowerCase() === db.usuario?.email.toLowerCase()) {
    //   sileo.error("No puedes crear un usuario con tu mismo correo.");
    //   return;
    // }
    if (!db.usuario?.org_id) {
      sileo.error("Error: No se pudo identificar la organización activa.");
      return;
    }
    setCargandoUser(true);
    try {
      const initials = fNuevoUser.name.split(" ").map(w => w[0]).join("").slice(0, 2).toUpperCase();
      let newUser = null;

      // ── ESTRATEGIA 1: Servidor admin (no toca la sesión ni tiene límite de correos) ──
      let viaServer = false;
      try {
        const API_URL = getApiUrl(db);
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 12000);

        const res = await fetch(`${API_URL}/api/admin/create-user`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: fNuevoUser.name,
            email: fNuevoUser.email,
            password: fNuevoUser.password,
            role: fNuevoUser.role,
            org_id: db.usuario.org_id
          }),
          signal: controller.signal
        });
        clearTimeout(timeoutId);

        const result = await res.json();
        if (!res.ok) {
          if (result.code && result.code !== "MISSING_SERVICE_KEY") {
            const hardErr = new Error(result.error || "Error del servidor");
            hardErr.noFallback = true;
            throw hardErr;
          }
          throw new Error(result.error || "Error del servidor");
        }
        newUser = result.user;
        viaServer = true;
        if (newUser?.id) {
          setDb(prev => ({
            ...prev,
            usuariosApp: [...(prev.usuariosApp || []).filter(u => u.id !== newUser.id), newUser]
          }));
        }
      } catch (serverErr) {
        if (serverErr.noFallback) throw serverErr;
        // El servidor no está disponible o falta SUPA_SERVICE_ROLE_KEY — usar fallback
        console.warn("[Crear Usuario] Fallback a signUp:", serverErr.message);
      }

      // ── ESTRATEGIA 2 (fallback): signUp + restaurar sesión del admin ─────
      if (!viaServer) {
        // 1. Guardar tokens del admin ANTES de hacer signUp
        const { data: { session: adminSession } } = await sb.auth.getSession();

        // 2. Crear cuenta (esto momentáneamente cambia la sesión)
        const { data, error } = await sb.auth.signUp({
          email: fNuevoUser.email,
          password: fNuevoUser.password,
          options: { data: { name: fNuevoUser.name, role: fNuevoUser.role, org_id: db.usuario.org_id } }
        });
        if (error) {
          if (String(error.message || "").toLowerCase().includes("rate limit")) {
            throw new Error("Se alcanzó el límite temporal de creación de usuarios. Intenta nuevamente en unos minutos o contacta a soporte.");
          }
          throw error;
        }

        // 3. Restaurar INMEDIATAMENTE la sesión del administrador
        if (adminSession?.access_token && adminSession?.refresh_token) {
          await sb.auth.setSession({
            access_token: adminSession.access_token,
            refresh_token: adminSession.refresh_token
          });
        }

        // 4. Guardar perfil en usuariosApp
        newUser = {
          id: data.user?.id,
          name: fNuevoUser.name,
          email: fNuevoUser.email,
          role: fNuevoUser.role,
          avatar: initials,
          org_id: db.usuario.org_id,
          activo: true,
          created_at: new Date().toISOString()
        };
        const { error: sError } = await guardarEnSupa("usuariosApp", newUser);
        if (sError) throw new Error("Perfil no guardado: " + sError.message);
      }

      // ── ÉXITO ─────────────────────────────────────────────────────────────
      // Nota: No inyectamos newUser en db.usuariosApp aquí porque guardarEnSupa ya lo hace internamente.
      sileo.success({
        title: "✅ Usuario creado exitosamente",
        description: `${fNuevoUser.name} ya puede ingresar al CRM con su email y contraseña.`
      });
      setShowUserModal(false);
      setFNuevoUser({ name: "", email: "", password: "", role: "ventas" });

    } catch (err) {
      sileo.error("Error al crear usuario: " + err.message);
    } finally {
      setCargandoUser(false);
    }
  };

  const handleResetPasswordUser = (emailUsuario) => {
    setConfirmDlg({
      title: "Restablecer contraseña",
      description: `¿Enviar correo con enlace seguro de recuperación de contraseña a ${emailUsuario}?`,
      confirmText: "Enviar enlace",
      variant: "primary",
      onConfirm: async () => {
        try {
          const { error } = await sb.auth.resetPasswordForEmail(emailUsuario, {
            redirectTo: window.location.origin + window.location.pathname,
          });
          if (error) throw error;
          sileo.success(`Se enviaron las instrucciones al correo ${emailUsuario}`);
        } catch (err) {
          sileo.error("No se pudo enviar el correo de recuperación: " + err.message);
        }
      }
    });
  };

  const handleEliminarUsuario = (userId, userEmail) => {
    if (userEmail === db.usuario?.email) {
      sileo.error("No puedes eliminar tu propio usuario de administrador.");
      return;
    }
    setConfirmDlg({
      title: "Eliminar usuario",
      description: `Estás a punto de revocar permanentemente el acceso a ${userEmail}. ¿Deseas continuar?`,
      confirmText: "Eliminar usuario",
      variant: "danger",
      onConfirm: async () => {
        const { error } = await eliminarDeSupa("usuariosApp", userId);
        if (error) {
          sileo.error("No se pudo eliminar el usuario porque tiene registros vinculados (tareas, contactos, etc).");
        } else {
          sileo.success("Usuario eliminado del directorio.");
        }
      }
    });
  };

  const handleChangeRole = (userId, userEmail, newRole) => {
    if (userEmail === db.usuario?.email) {
      sileo.error("No puedes cambiar tu propio rol.");
      return;
    }
    const roleLabel = newRole === "admin" ? "Administrador (ADMIN)" : newRole === "manager" ? "Manager" : "Ventas";
    setConfirmDlg({
      title: "Cambiar nivel de acceso",
      description: `¿Deseas cambiar el rol de ${userEmail} a ${roleLabel}? Los permisos del usuario se actualizarán de inmediato.`,
      confirmText: "Cambiar rol",
      variant: "primary",
      onConfirm: async () => {
        const u = db.usuariosApp.find(x => x.id === userId);
        if (u) {
          const updatedU = { ...u, role: newRole };
          setDb(d => ({
            ...d,
            usuariosApp: d.usuariosApp.map(user => user.id === userId ? updatedU : user)
          }));
          await guardarEnSupa("usuariosApp", updatedU);
          window.emitCrmSync?.("crm_user_updated", { ...updatedU, org_id: updatedU.org_id || db.usuario?.org_id });
          sileo.success(`Rol de ${userEmail} actualizado a ${roleLabel}.`);
        }
      }
    });
  };

  const handleToggleWhatsApp = (userId) => {
    const u = db.usuariosApp.find(x => x.id === userId);
    if (u) {
      const updatedU = { ...u, whatsappAccess: !u.whatsappAccess };
      guardarEnSupa("usuariosApp", updatedU);
      window.emitCrmSync?.("crm_user_updated", { ...updatedU, org_id: updatedU.org_id || db.usuario?.org_id });
    }
  };

  const rotateApiToken = () => {
    const orgId = db.usuario?.org_id;
    if (!orgId) return sileo.error("Error: No se encontró organización vinculada.");
    setConfirmDlg({
      title: "Rotar secreto de API",
      description: "El token anterior dejará de funcionar inmediatamente en integraciones externas. ¿Deseas generar uno nuevo?",
      confirmText: "Rotar token",
      variant: "danger",
      onConfirm: async () => {
        setCargandoApi(true);
        const newToken = "sk_dev_" + Math.random().toString(36).substring(2, 11) + Math.random().toString(36).substring(2, 11);
        const payload = { id: "api_cfg_" + orgId, api_token: newToken, org_id: orgId, creado: new Date().toISOString() };
        try {
          await guardarEnSupa("api_settings", payload);
          setDb(d => ({ ...d, api_settings: [payload] }));
          sileo.success("Token rotado exitosamente.");
        } catch (e) {
          sileo.error("Error crítico: " + e.message);
        } finally {
          setCargandoApi(false);
        }
      }
    });
  };

  const copiarToken = () => {
    const token = db.api_settings?.[0]?.api_token || "";
    navigator.clipboard.writeText(token);
    sileo.success("Token copiado 📋");
  };

  const registrarWebhook = async () => {
    if (!fWebhook.url.startsWith("http")) return sileo.error("URL de webhook no válida.");
    const nuevo = { ...fWebhook, id: "wh_" + uid(), creado: new Date().toISOString(), activo: true };
    await guardarEnSupa("webhook_subscriptions", nuevo);
    setDb(d => ({ ...d, webhook_subscriptions: [...(d.webhook_subscriptions || []), nuevo] }));
    setShowWebhookModal(false);
    setFWebhook({ url: "", evento: "deal.ganado" });
  };

  const eliminarWebhook = (id) => {
    setConfirmDlg({
      title: "Eliminar webhook",
      description: "¿Deseas eliminar esta suscripción de webhook?",
      confirmText: "Eliminar",
      variant: "danger",
      onConfirm: async () => {
        await sb.from("webhook_subscriptions").delete().eq("id", id);
        setDb(d => ({ ...d, webhook_subscriptions: d.webhook_subscriptions.filter(w => w.id !== id) }));
        sileo.success("Webhook eliminado.");
      }
    });
  };

  const handleCrearOrg = async () => {
    if (!fOrg.nombre || !fOrg.slug) return sileo.error("Completa todos los campos");
    setCargandoOrg(true);
    const nuevaId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : uid();
    const modo = fOrg.modo || "prueba";
    const dias = Math.max(1, Number(fOrg.dias_prueba) || 7);
    const suscripcionInicial = modo === "ilimitada"
      ? { ...DEFAULT_SUSCRIPCION, activo: true, modo: "ilimitada", fecha_vencimiento: "", mostrar_banner: false }
      : {
          ...DEFAULT_SUSCRIPCION,
          activo: true,
          modo,
          fecha_vencimiento: addDaysISO(dias),
          bloquear_al_vencer: true,
          mostrar_banner: modo === "prueba",
          plantilla: modo === "prueba" ? "prueba" : "recordatorio",
          mensaje_banner: modo === "prueba" ? PLANTILLAS_MENSAJE.prueba.texto : ""
        };
    const nueva = {
      id: nuevaId,
      nombre: fOrg.nombre,
      slug: fOrg.slug,
      plan: fOrg.plan || "estandar",
      config: {
        slug: fOrg.slug,
        plan: fOrg.plan || "estandar",
        suscripcion: suscripcionInicial
      }
    };
    try {
      const { error } = await guardarEnSupa("organizacion", nueva);
      if (!error) {
        setShowOrgModal(false);
        setFOrg({ nombre: "", slug: "", plan: "estandar", modo: "prueba", dias_prueba: 7 });
        sileo.success("Organización creada correctamente.");
      } else {
        sileo.error("Error al crear: " + error.message);
      }
    } catch (e) {
      sileo.error("Error: " + e.message);
    } finally {
      setCargandoOrg(false);
    }
  };

  const handleEliminarOrg = (id, nombre) => {
    if (id === '00000000-0000-0000-0000-000000000001') return sileo.error("No se puede eliminar la principal.");
    setConfirmDlg({
      title: "Eliminar organización",
      description: `¿Deseas eliminar permanentemente la organización "${nombre}"?`,
      confirmText: "Eliminar organización",
      variant: "danger",
      onConfirm: async () => {
        setCargandoOrg(true);
        try {
          const { error } = await eliminarDeSupa("organizacion", id);
          if (error) {
            if (error.message.includes("foreign key constraint")) {
              throw new Error("No puedes borrar esta empresa porque aún tiene usuarios, contactos o datos vinculados. Debes vaciarla primero.");
            }
            throw error;
          }
          sileo.success("Organización eliminada permanentemente.");
        } catch (e) {
          sileo.error("Error: " + e.message);
        } finally {
          setCargandoOrg(false);
        }
      }
    });
  };

  const handleCambiarPlan = (orgId, nuevoPlan) => {
    setConfirmDlg({
      title: "Cambiar plan de organización",
      description: `¿Confirmas cambiar el plan de esta organización a ${nuevoPlan.toUpperCase()}?`,
      confirmText: "Actualizar plan",
      variant: "primary",
      onConfirm: async () => {
        try {
          const org = db.organizacion.find(o => o.id === orgId);
          if (org) {
            setDb(prev => ({ ...prev, organizacion: prev.organizacion.map(o => o.id === orgId ? { ...o, plan: nuevoPlan } : o) }));
            await guardarEnSupa("organizacion", { ...org, plan: nuevoPlan });
            sileo.success(`Plan actualizado a ${nuevoPlan.toUpperCase()}`);
          }
        } catch (e) {
          sileo.error("Error cambiando plan: " + e.message);
        }
      }
    });
  };

  const handleSwitchFinal = async () => {
    if (!targetOrgId) return;
    try {
      const userUpdate = { ...db.usuario, org_id: targetOrgId };
      const { error } = await guardarEnSupa("usuariosApp", userUpdate);
      if (!error) {
        sessionStorage.removeItem("crm_db_cache");
        localStorage.setItem("crm_usuario_activo", JSON.stringify(userUpdate));
        window.location.reload();
      }
    } catch (e) {
      sileo.error("Error: " + e.message);
    } finally {
      setShowSwitchModal(false);
    }
  };

  const [showCheckout, setShowCheckout] = useState(false);
  const [targetPlan, setTargetPlan] = useState(null);
  const [procesandoPago, setProcesandoPago] = useState(false);
  const [pagoExitoso, setPagoExitoso] = useState(false);
  const [cardData, setCardData] = useState({ numero: "", nombre: "", expiry: "", cvv: "" });

  const handleUpgrade = async () => {
    if (!targetPlan) return;
    setProcesandoPago(true);
    // Simulamos el proceso de pago (2.5s)
    await new Promise(r => setTimeout(r, 2500));
    try {
      const org = db.organizacion.find(o => o.id === db.usuario?.org_id);
      if (org) {
        const orgActualizada = { ...org, plan: targetPlan.id };
        await guardarEnSupa("organizacion", orgActualizada);
        setDb(prev => ({ ...prev, organizacion: prev.organizacion.map(o => o.id === org.id ? orgActualizada : o) }));
        setPagoExitoso(true);
        setTimeout(() => { setShowCheckout(false); setPagoExitoso(false); setProcesandoPago(false); setTargetPlan(null); setCardData({ numero: "", nombre: "", expiry: "", cvv: "" }); }, 3000);
        sileo.success({ title: `🎉 ¡Bienvenido a ${targetPlan.nombre}!`, description: "Tu plan fue activado. Los nuevos límites ya están disponibles." });
      }
    } catch (e) {
      sileo.error("Error al actualizar el plan: " + e.message);
      setProcesandoPago(false);
    }
  };

  const TABS = [
    { id: "perfil", label: "Mi Perfil", icon: "user" },
    { id: "apariencia", label: "Apariencia", icon: "star" },
    { id: "recordatorios", label: "Recordatorios", icon: "bell" },
    { id: "suscripcion", label: "Suscripción", icon: "credit-card" },
    esAdminGlobal && { id: "empresa", label: "Infraestructura", icon: "building" },
    { id: "usuarios", label: "Equipo & Accesos", icon: "users" },
    esAdminGlobal && { id: "organizaciones", label: "Organizaciones", icon: "grid" },
    { id: "email", label: "SMTP / IMAP", icon: "mail" },
    { id: "wa_channels", label: "Canales WhatsApp", icon: "phone" },
    { id: "chatbots", label: "Bot & Reglas", icon: "message" },
    { id: "security", label: "Seguridad", icon: "eye" },
    esAdminGlobal && { id: "supabase", label: "Conexión Supabase", icon: "database" },
    esAdminGlobal && { id: "avanzado", label: "Avanzado", icon: "cog" },
  ].filter(Boolean);

  const SQL_MIGRATION = `-- MIGRACIÓN MULTI-TENANCY CRM
DO $$ 
DECLARE 
    t TEXT;
    tablas TEXT[] := ARRAY['deals', 'tareas', 'campos_personalizados', 'contactos', 'whatsapp_messages', 'empresas', 'actividades', 'emails', 'email_accounts', 'notas', 'productos', 'plantillasEmail', 'automatizaciones', 'whatsapp_automations', 'finanzas_gastos', 'finanzas_comisiones', 'notificaciones', 'auditoria', 'api_settings', 'webhook_subscriptions', 'landing_pages', 'formularios_publicos', 'documentos', 'pipelines', 'usuariosApp'];
BEGIN 
    INSERT INTO public.organizacion (id, nombre, slug) VALUES ('00000000-0000-0000-0000-000000000001', 'Organización Principal', 'principal') ON CONFLICT DO NOTHING;
    FOREACH t IN ARRAY tablas LOOP
        EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS org_id UUID REFERENCES public.organizacion(id) DEFAULT ''00000000-0000-0000-0000-000000000001''', t);
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    END LOOP;
END $$;`;

  return (
    <div style={{ display: "flex", flexDirection: isMobile ? "column" : "row", gap: isMobile ? 12 : 32, alignItems: isMobile ? "stretch" : "flex-start", minHeight: isMobile ? "auto" : "80vh" }}>

      <div style={isMobile
        ? { width: "100%", display: "flex", flexDirection: "column", gap: 6, flexShrink: 0 }
        : { width: 240, display: "flex", flexDirection: "column", gap: 4, flexShrink: 0, position: "sticky", top: 0 }
      }>
        {!isMobile && <EncabezadoSeccion title="Ajustes CRM" sub="Administración Global" />}
        <div className={isMobile ? "crm-no-scrollbar" : ""} style={isMobile
          ? { display: "flex", gap: 6, overflowX: "auto", paddingBottom: 4, WebkitOverflowScrolling: "touch" }
          : { display: "flex", flexDirection: "column", gap: 4 }
        }>
          {TABS.map(opt => {
            const act = tab === opt.id;
            return (
              <button key={opt.id} onClick={() => setTab(opt.id)}
                style={{
                  display: "flex", alignItems: "center", gap: isMobile ? 7 : 12,
                  padding: isMobile ? "8px 12px" : "11px 14px",
                  borderRadius: 8,
                  border: isMobile ? `1px solid ${act ? T.teal : T.border}` : "none",
                  background: act ? (isMobile ? T.teal : T.tealSoft) : (isMobile ? T.bg1 : "transparent"),
                  color: act ? (isMobile ? T.btnText : T.teal) : T.whiteDim,
                  fontWeight: act ? 700 : 500,
                  fontSize: isMobile ? 12 : 13,
                  whiteSpace: "nowrap",
                  flexShrink: 0,
                  cursor: "pointer", transition: "all .2s", fontFamily: "inherit", textAlign: "left"
                }}>
                <Ico k={opt.icon} size={isMobile ? 14 : 16} />
                {opt.label}
                {!isMobile && act && <div style={{ marginLeft: "auto", width: 6, height: 6, borderRadius: "50%", background: T.teal, boxShadow: `0 0 10px ${T.teal}` }} />}
              </button>
            );
          })}
        </div>
      </div>

      <div style={{ flex: 1, minWidth: 0, width: "100%", maxWidth: 900, animation: "fadeIn .3s" }}>
        {tab === "apariencia" && (
          <Tarjeta style={{ padding: 28 }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: T.white, marginBottom: 4, display: "flex", alignItems: "center", gap: 8 }}>
              <Ico k="star" size={18} style={{ color: T.white }} /> Tema del Sistema
            </div>
            <div style={{ fontSize: 12.5, color: T.whiteDim, marginBottom: 22 }}>
              Selecciona el estilo visual corporativo del CRM.
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 16, maxWidth: 520 }}>
              {Object.values(THEMES).map(th => {
                const activeThemeId = resolveThemeId(db.usuario?.tema || localStorage.getItem("crm_theme") || "light");
                const isSel = activeThemeId === th.id;
                return (
                  <div
                    key={th.id}
                    onClick={() => cambiarTema(th.id)}
                    style={{
                      border: `1.5px solid ${isSel ? T.teal : T.borderHi}`,
                      borderRadius: 10,
                      overflow: "hidden",
                      cursor: "pointer",
                      transition: "border-color .15s, box-shadow .15s",
                      boxShadow: isSel ? "0 0 0 2px rgba(17,17,17,.08)" : "none",
                      background: T.bg1
                    }}
                  >
                    <div style={{ height: 68, background: th.bg0, display: "flex", padding: 10, gap: 6, borderBottom: `1px solid ${th.border}` }}>
                      <div style={{ width: 22, background: th.bg1, border: `1px solid ${th.border}`, borderRadius: 4 }} />
                      <div style={{ flex: 1, background: th.bg2, border: `1px solid ${th.border}`, borderRadius: 4 }} />
                    </div>
                    <div style={{ padding: "11px 14px", background: T.bg1, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: T.white }}>{th.label}</div>
                      {isSel && (
                        <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 99, background: T.teal, color: T.btnText }}>
                          Activo
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Tarjeta>
        )}

        {tab === "suscripcion" && (() => {
          const orgActual = db.organizacion?.find(o => o.id === db.usuario?.org_id);
          const planActualId = orgActual?.plan || orgActual?.config?.plan || "estandar";
          const planActual = PLAN_META[planActualId] || PLAN_META.estandar;
          const accessActual = orgActual ? evaluateOrgAccess(orgActual) : null;
          const usage = getUsageStats(db);
          const ORDEN_PLANES = ["estandar", "premium", "business"];
          const planActualIdx = ORDEN_PLANES.indexOf(planActualId);

          const UsageBar = ({ label, actual, limite, icon }) => {
            const pct = limite === Infinity ? 0 : Math.min(100, Math.round((actual / limite) * 100));
            const color = pct >= 90 ? "#EF4444" : pct >= 70 ? "#F59E0B" : "#111111";
            return (
              <div style={{ marginBottom: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: T.whiteDim }}>
                    <Ico k={icon} size={13} /> {label}
                  </div>
                  <span style={{ fontSize: 12, fontWeight: 700, color: pct >= 90 ? "#EF4444" : T.white, fontVariantNumeric: "tabular-nums" }}>
                    {actual} / {limite === Infinity ? "\u221e" : limite}
                  </span>
                </div>
                <div style={{ height: 5, background: T.bg2, borderRadius: 99, overflow: "hidden" }}>
                  <div style={{ height: "100%", width: limite === Infinity ? "0%" : `${pct}%`, background: color, borderRadius: 99, transition: "width .5s ease" }} />
                </div>
              </div>
            );
          };

          return (
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              <div style={{ padding: isMobile ? "16px" : "22px 24px", borderRadius: 8, background: T.bg1, border: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 16 }}>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                    <span style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".06em" }}>Plan Actual</span>
                    {accessActual && (
                      <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 4, background: accessActual.urgencia === "critica" ? "#FEF2F2" : T.bg0, color: accessActual.urgencia === "critica" ? "#B91C1C" : T.white, border: `1px solid ${accessActual.urgencia === "critica" ? "#FECACA" : T.border}` }}>
                        {accessActual.badgeTexto}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 22, fontWeight: 800, color: T.white, letterSpacing: "-0.02em" }}>{planActual.nombre}</div>
                  <div style={{ fontSize: 12.5, color: T.whiteDim, marginTop: 4 }}>{planActual.descripcion}</div>
                  {accessActual && !accessActual.isOwnerOrg && accessActual.sub.fecha_vencimiento && (
                    <div style={{ fontSize: 12, color: T.whiteOff, marginTop: 8 }}>
                      Vencimiento: <strong>{formatFechaES(accessActual.sub.fecha_vencimiento)}</strong>
                      {accessActual.diasRestantes !== null && accessActual.diasRestantes >= 0 ? ` (${accessActual.diasRestantes === 0 ? "vence hoy" : accessActual.diasRestantes === 1 ? "vence mañana" : `faltan ${accessActual.diasRestantes} días`})` : ""}
                    </div>
                  )}
                </div>
                <div style={{ textAlign: "right", display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 10 }}>
                  <div style={{ fontSize: 32, fontWeight: 800, color: T.white, fontVariantNumeric: "tabular-nums" }}>${planActual.precio}<span style={{ fontSize: 13, fontWeight: 500, color: T.whiteDim }}>/mes</span></div>
                  {accessActual && !accessActual.isOwnerOrg && (
                    <Btn variant="primario" size="sm" onClick={() => setShowRenewalModal(true)}>
                      Renovar / Cambiar plan
                    </Btn>
                  )}
                </div>
              </div>

              <Tarjeta style={{ padding: 22 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: T.white, marginBottom: 16, display: "flex", alignItems: "center", gap: 8 }}>
                  <Ico k="chart" size={16} style={{ color: T.teal }} /> Uso Actual de Recursos
                </div>
                <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 32px" }}>
                  <UsageBar label="Usuarios" actual={usage.usuarios?.actual || 0} limite={usage.usuarios?.limite || 10} icon="users" />
                  <UsageBar label="Canales WhatsApp" actual={usage.whatsapp?.actual || 0} limite={usage.whatsapp?.limite || 2} icon="phone" />
                  <UsageBar label="Contactos" actual={usage.contactos?.actual || 0} limite={usage.contactos?.limite || 500} icon="user" />
                  <UsageBar label="Pipelines" actual={usage.pipelines?.actual || 0} limite={usage.pipelines?.limite || 2} icon="funnel" />
                  <UsageBar label="Plantillas Email" actual={usage.plantillas?.actual || 0} limite={usage.plantillas?.limite || 10} icon="template" />
                  <UsageBar label="Formularios" actual={usage.formularios?.actual || 0} limite={usage.formularios?.limite || 10} icon="note" />
                </div>
              </Tarjeta>

              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: T.white, marginBottom: 4 }}>Planes Disponibles</div>
                <div style={{ fontSize: 12, color: T.whiteDim, marginBottom: 14 }}>Actualiza o renueva tu plan para ampliar los recursos de tu organización.</div>
                <div className="crm-grid-3-mobile-1" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 14 }}>
                  {ORDEN_PLANES.map((pid, idx) => {
                    const meta = PLAN_META[pid];
                    const esCurrent = pid === planActualId;
                    const esUpgrade = idx > planActualIdx;
                    return (
                      <div key={pid} style={{ borderRadius: 8, border: esCurrent ? `2px solid ${T.teal}` : `1px solid ${T.border}`, background: T.bg1, padding: 18, display: "flex", flexDirection: "column" }}>
                        <div style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".06em", marginBottom: 6 }}>{meta.nombre}</div>
                        <div style={{ fontSize: 26, fontWeight: 800, color: T.white, marginBottom: 4, fontVariantNumeric: "tabular-nums" }}>${meta.precio}<span style={{ fontSize: 12, fontWeight: 500, color: T.whiteDim }}>/mes</span></div>
                        <div style={{ fontSize: 12, color: T.whiteDim, marginBottom: 14, lineHeight: 1.5 }}>{meta.descripcion}</div>
                        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6, marginBottom: 16 }}>
                          {meta.features.map((f, i) => (
                            <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: f.disabled ? T.whiteDim : T.white, opacity: f.disabled ? 0.45 : 1 }}>
                              <Ico k={f.disabled ? "x" : "check_plain"} size={12} style={{ color: f.disabled ? T.whiteDim : T.teal, flexShrink: 0 }} />
                              {f.text}
                            </div>
                          ))}
                        </div>
                        <Btn
                          variant={esCurrent ? "secundario" : "primario"}
                          size="sm"
                          onClick={() => { if (!esCurrent) { setTargetPlan(meta); setShowCheckout(true); } else setShowRenewalModal(true); }}
                          style={{ justifyContent: "center" }}
                        >
                          {esCurrent ? "Renovar Plan Actual" : esUpgrade ? `Subir a ${meta.nombre}` : `Cambiar a ${meta.nombre}`}
                        </Btn>
                      </div>
                    );
                  })}
                </div>
              </div>
              <RenewalModal
                open={showRenewalModal}
                onClose={() => setShowRenewalModal(false)}
                org={orgActual}
                usuario={db.usuario}
                guardarEnSupa={guardarEnSupa}
                setDb={setDb}
              />
            </div>
          );
        })()}

        {tab === "wa_channels" && (
          <Tarjeta style={{ padding: isMobile ? 16 : 32 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 20, alignItems: "center", flexWrap: "wrap", gap: 10 }}>
              <div style={{ fontSize: 20, fontWeight: 800, color: T.white, display: "flex", alignItems: "center", gap: 10 }}>
                <Ico k="phone" size={24} style={{ color: "#25D366" }} /> Canales de WhatsApp Multi-User
              </div>
              <Btn onClick={() => {
                if (!checkPlanLimit(db, "whatsapp")) return sileo.error(getPlanLimitError("canales de WhatsApp"));
                setFWAAccount({ nombre: "", acceso: "todos", provider: "wwebjs", meta_token: "", meta_phone_id: "", meta_verify_token: "" }); setShowWAModal(true);
              }} style={{ background: "#25D366", color: "#000" }}>
                <Ico k="plus" size={16} /> Agregar Canal
              </Btn>
            </div>

            <p style={{ color: T.whiteDim, fontSize: 13, marginBottom: 24 }}>
              Vincula diferentes números de WhatsApp para tu equipo. Puedes definir si cada canal es de acceso general o personal.
            </p>

            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${T.border}` }}>
                  <th style={{ textAlign: "left", padding: 12, color: T.whiteDim, fontSize: 12 }}>Nombre del Canal</th>
                  <th style={{ textAlign: "left", padding: 12, color: T.whiteDim, fontSize: 12 }}>Visibilidad</th>
                  <th style={{ textAlign: "left", padding: 12, color: T.whiteDim, fontSize: 12 }}>Estado</th>
                  <th style={{ textAlign: "right", padding: 12, color: T.whiteDim, fontSize: 12 }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const cuentasVisibles = getAccessibleWhatsAppAccounts(db.whatsapp_accounts, db.usuario);
                  if (cuentasVisibles.length === 0) {
                    return <tr><td colSpan={4} style={{ padding: 40, textAlign: "center", color: T.whiteDim }}>No tienes canales de WhatsApp visibles. Agrega uno propio o solicita acceso a un canal público.</td></tr>;
                  }
                  return cuentasVisibles.map(acc => {
                    const status = waInstancesStatus[acc.id] || {};
                    const puedeGestionar = db.usuario?.role === "admin" || !acc.user_id || String(acc.user_id) === String(db.usuario?.id);
                    const toggleVisibilidad = async () => {
                      const nuevoAcceso = acc.acceso === 'todos' ? 'personal' : 'todos';
                      const updated = { ...acc, acceso: nuevoAcceso, user_id: acc.user_id || db.usuario?.id };
                      setDb(prev => ({ ...prev, whatsapp_accounts: (prev.whatsapp_accounts || []).map(a => a.id === acc.id ? updated : a) }));
                      await guardarEnSupa("whatsapp_accounts", updated);
                      window.emitCrmSync?.("crm_wa_account_updated", { action: "upsert", org_id: updated.org_id || db.usuario?.org_id, account: updated });
                      sileo.success(nuevoAcceso === 'todos' ? "Canal cambiado a Público (Todos)" : "Canal cambiado a Personal (Solo tú y admins)");
                    };
                    const isMeta = acc.provider === 'meta';
                    const isOnline = isMeta ? (status.ready === true || (status.ready !== false && acc.estado === 'conectado' && !status.error)) : (status.ready || acc.estado === 'conectado');
                    return (
                      <tr key={acc.id} style={{ borderBottom: `1px solid ${T.borderHi}` }}>
                        <Celda>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <span style={{ fontWeight: 700, color: T.white }}>{acc.nombre}</span>
                            <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 6px", borderRadius: 4, background: T.bg2, border: `1px solid ${T.border}`, color: T.whiteDim }}>
                              {isMeta ? "Meta Cloud API" : "WhatsApp QR"}
                            </span>
                          </div>
                          <div style={{ fontSize: 11, color: T.whiteDim, marginTop: 2 }}>
                            {acc.numero || (isMeta ? `Phone ID: ${acc.meta_phone_id || "Sin configurar"}` : "Número no vinculado")}
                          </div>
                        </Celda>
                        <Celda>
                          <button
                            type="button"
                            onClick={puedeGestionar ? toggleVisibilidad : undefined}
                            title={puedeGestionar ? "Clic para cambiar entre Público y Personal" : "Visibilidad configurada por el administrador"}
                            style={{ background: "transparent", border: "none", padding: 0, cursor: puedeGestionar ? "pointer" : "default" }}
                          >
                            <Chip
                              label={acc.acceso === 'todos' ? 'Público (Todos)' : 'Personal (Solo tú y admins)'}
                              color={acc.acceso === 'todos' ? T.teal : T.amber}
                              bg={acc.acceso === 'todos' ? T.tealSoft : T.amberS}
                            />
                          </button>
                        </Celda>
                        <Celda>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }} title={status.error || ""}>
                            <div style={{ width: 8, height: 8, borderRadius: "50%", background: isOnline ? T.green : T.red, boxShadow: isOnline ? `0 0 8px ${T.green}` : "none" }} />
                            <span style={{ fontSize: 12, color: status.error ? T.red : T.white }}>
                              {isOnline ? 'Conectado' : status.error ? 'Error de token / ID' : 'Desconectado'}
                            </span>
                          </div>
                        </Celda>
                        <Celda align="right">
                          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", alignItems: "center" }}>
                            {!isMeta && status.qr && !status.ready && acc.estado !== 'conectado' && (
                              <div
                                style={{ background: "#FFF", padding: 6, borderRadius: 10, cursor: "pointer", boxShadow: "0 4px 12px rgba(0,0,0,0.2)", transition: "all .2s" }}
                                onMouseEnter={e => e.currentTarget.style.transform = "scale(1.1)"}
                                onMouseLeave={e => e.currentTarget.style.transform = "scale(1)"}
                                onClick={() => { setCurrentAccountQR(acc); setShowQRModal(true); }}
                              >
                                <img src={status.qr} style={{ width: 44, height: 44, display: "block" }} title="Ampliar QR" />
                              </div>
                            )}
                            {puedeGestionar && (isMeta ? (
                              <Btn size="sm" variant="secundario" onClick={() => abrirEditorMeta(acc)} style={{ fontSize: 11.5, padding: "5px 10px" }}>
                                Configurar / Probar
                              </Btn>
                            ) : !status.ready ? (
                              <Btn size="sm" variant="fantasma" onClick={() => vincularWA(acc.id)} style={{ color: T.teal, fontWeight: 800 }}>
                                {status.qr ? 'Ver QR' : 'Vincular'}
                              </Btn>
                            ) : (
                              <Btn size="sm" variant="fantasma" onClick={() => desvincularWA(acc.id)} style={{ color: T.red }}>Desconectar</Btn>
                            ))}
                            {puedeGestionar && (
                              <Btn size="sm" variant="fantasma" onClick={() => eliminarWhatsAppAcc(acc.id)} style={{ color: T.whiteDim }}><Ico k="trash" size={14} /></Btn>
                            )}
                          </div>
                        </Celda>
                      </tr>
                    );
                  });
                })()}
              </tbody>
            </table>
          </Tarjeta>
        )}

        {tab === "chatbots" && (
          <Tarjeta style={{ padding: 32 }}>
            <div style={{ fontSize: 20, fontWeight: 800, color: T.white, marginBottom: 8, display: "flex", alignItems: "center", gap: 10 }}><Ico k="message" size={24} style={{ color: "#25D366" }} /> Reglas de Chatbot Multi-Canal</div>
            <div style={{ fontSize: 14, color: T.whiteDim, marginBottom: 28 }}>Configura respuestas automáticas o IA para tus canales de WhatsApp.</div>

            <div style={{ padding: 20, background: T.bg2, borderRadius: 12, border: `1px solid ${T.borderHi}`, marginBottom: 32 }}>
              <div style={{ fontSize: 13, color: T.white, fontWeight: 700, marginBottom: 12 }}>⚠️ Instrucciones Multi-Canal</div>
              <ul style={{ fontSize: 12, color: T.whiteDim, paddingLeft: 16, display: "flex", flexDirection: "column", gap: 8 }}>
                <li>Las reglas pueden ser <b>Globales</b> (aplican a todos los números) o <b>Específicas</b> a un canal.</li>
                <li>Si usas IA, asegúrate de tener configurada la API Key en Infraestructura.</li>
                <li>Los cambios se aplican de forma inmediata en el servidor.</li>
              </ul>
            </div>

            <p style={{ color: T.whiteDim, textAlign: "center", padding: 40 }}>Vaya a la sección de <b>WhatsApp</b> en el menú principal para configurar las reglas específicas por chat y disparar el robot.</p>
          </Tarjeta>
        )}

        {tab === "recordatorios" && (
          <Tarjeta style={{ padding: isMobile ? 16 : 28 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap", marginBottom: 20, paddingBottom: 16, borderBottom: `1px solid ${T.border}` }}>
              <div>
                <div style={{ fontSize: isMobile ? 17 : 20, fontWeight: 700, color: T.white, display: "flex", alignItems: "center", gap: 10 }}>
                  <Ico k="bell" size={20} style={{ color: T.white }} />
                  <span>Recordatorios y Notificaciones</span>
                </div>
                <div style={{ fontSize: 12.5, color: T.whiteDim, marginTop: 4 }}>
                  Recibe avisos nativos en el navegador (PC y celular) acompañados de un tono suave para tus citas, tareas y negocios.
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <span style={{
                  fontSize: 11,
                  fontWeight: 700,
                  padding: "4px 10px",
                  borderRadius: 99,
                  background: notifPermInfo.permission === "granted" ? T.greenS : T.bg0,
                  color: notifPermInfo.permission === "granted" ? T.green : T.whiteDim,
                  border: `1px solid ${notifPermInfo.permission === "granted" ? T.green : T.border}`
                }}>
                  {notifPermInfo.permission === "granted"
                    ? "Navegador autorizado"
                    : notifPermInfo.permission === "denied"
                      ? "Bloqueado en navegador"
                      : notifPermInfo.needsIOSInstall
                        ? "Instalar PWA en iPhone"
                        : "Sin permiso aún"}
                </span>
                {notifPermInfo.permission !== "granted" && notifPermInfo.supported && notifPermInfo.permission !== "denied" && (
                  <Btn size="sm" onClick={activarNotifDispositivo}>
                    <Ico k="bell" size={13} /> Activar en este dispositivo
                  </Btn>
                )}
                <Btn variant="secundario" size="sm" onClick={probarNotifRecordatorio}>
                  <Ico k="volume" size={13} /> Probar sonido y aviso
                </Btn>
              </div>
            </div>

            {notifPermInfo.needsIOSInstall && (
              <div style={{ marginBottom: 18, padding: "12px 14px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.borderHi}`, fontSize: 12, color: T.whiteDim, lineHeight: 1.5 }}>
                <strong style={{ color: T.white }}>Nota para iPhone / iPad:</strong> Safari en iOS requiere abrir Ensing CRM como app instalada para mostrar notificaciones del sistema. Toca el botón <strong>Compartir</strong> y elige <strong>Agregar a pantalla de inicio</strong>, luego abre la app y activa las notificaciones aquí.
              </div>
            )}

            <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 20 }}>
              {/* BLOQUE 1: SONIDO Y NOTIFICACIÓN DEL NAVEGADOR */}
              <div style={{ padding: 18, background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 10, display: "flex", flexDirection: "column", gap: 14 }}>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white, display: "flex", alignItems: "center", gap: 8 }}>
                  <Ico k="volume" size={15} style={{ color: T.whiteDim }} />
                  Sonido y Aviso del Dispositivo
                </div>

                <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 12.5, color: T.white, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={Boolean(recordatorios.pushNotif)}
                    onChange={async e => {
                      const checked = e.target.checked;
                      setRecordatorios(r => ({ ...r, pushNotif: checked }));
                      if (checked && notifPermInfo.permission === "default") {
                        await activarNotifDispositivo();
                      }
                    }}
                  />
                  <span>Mostrar notificación en el navegador (PC y celular)</span>
                </label>

                <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 12.5, color: T.white, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={recordatorios.soundEnabled !== false}
                    onChange={e => {
                      const on = e.target.checked;
                      setRecordatorios(r => ({ ...r, soundEnabled: on }));
                      if (on) playNotificationChime(recordatorios.soundTone || "cristal", recordatorios.soundVolume ?? 0.78);
                    }}
                  />
                  <span>Reproducir sonido agradable al llegar recordatorios</span>
                </label>

                <div>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em", marginBottom: 8 }}>
                    Tono de notificación (toca para escuchar)
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {CHIME_PRESETS.map(preset => {
                      const active = (recordatorios.soundTone || "cristal") === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            setRecordatorios(r => ({ ...r, soundTone: preset.id, soundEnabled: true }));
                            playNotificationChime(preset.id, recordatorios.soundVolume ?? 0.78);
                          }}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: 10,
                            padding: "9px 12px",
                            borderRadius: 7,
                            border: `1px solid ${active ? T.teal : T.border}`,
                            background: active ? T.bg1 : "transparent",
                            color: T.white,
                            cursor: "pointer",
                            textAlign: "left",
                            fontFamily: "inherit"
                          }}
                        >
                          <div>
                            <div style={{ fontSize: 12.5, fontWeight: 700, color: T.white }}>{preset.label}</div>
                            <div style={{ fontSize: 11, color: T.whiteDim }}>{preset.desc}</div>
                          </div>
                          <span style={{ fontSize: 11, fontWeight: 700, color: active ? T.teal : T.whiteDim, flexShrink: 0 }}>
                            {active ? "Activo" : "Escuchar"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, color: T.whiteDim, marginBottom: 4 }}>
                    <span>Volumen del tono</span>
                    <strong style={{ color: T.white }}>{Math.round((recordatorios.soundVolume ?? 0.78) * 100)}%</strong>
                  </div>
                  <input
                    type="range"
                    min="0.2"
                    max="1"
                    step="0.05"
                    value={recordatorios.soundVolume ?? 0.78}
                    onChange={e => setRecordatorios(r => ({ ...r, soundVolume: Number(e.target.value) }))}
                    onMouseUp={() => playNotificationChime(recordatorios.soundTone || "cristal", recordatorios.soundVolume ?? 0.78)}
                    onTouchEnd={() => playNotificationChime(recordatorios.soundTone || "cristal", recordatorios.soundVolume ?? 0.78)}
                    style={{ width: "100%", accentColor: T.teal, cursor: "pointer" }}
                  />
                </div>
              </div>

              {/* BLOQUE 2: REGLAS Y HORARIOS DE RECORDATORIOS */}
              <div style={{ padding: 18, background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 10, display: "flex", flexDirection: "column", gap: 14 }}>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white, display: "flex", alignItems: "center", gap: 8 }}>
                  <Ico k="clock" size={15} style={{ color: T.whiteDim }} />
                  Cuándo avisarme
                </div>

                <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <Campo label="Anticipación en citas / tareas">
                    <Sel
                      value={String(recordatorios.minutosAntes ?? 15)}
                      onChange={e => setRecordatorios(r => ({ ...r, minutosAntes: Number(e.target.value) }))}
                    >
                      <option value="0">Solo a la hora exacta</option>
                      <option value="5">5 minutos antes</option>
                      <option value="15">15 minutos antes</option>
                      <option value="30">30 minutos antes</option>
                      <option value="60">1 hora antes</option>
                    </Sel>
                  </Campo>
                  <Campo label="Hora resumen diario">
                    <Inp
                      type="time"
                      value={recordatorios.emailDigestHora || "09:00"}
                      onChange={e => setRecordatorios(r => ({ ...r, emailDigestHora: e.target.value }))}
                    />
                  </Campo>
                </div>

                <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <Campo label="Cierre próximo (días antes)">
                    <Inp
                      type="number"
                      min="1"
                      max="30"
                      value={recordatorios.dealCierraCercanoDias ?? 3}
                      onChange={e => setRecordatorios(r => ({ ...r, dealCierraCercanoDias: Math.max(1, +e.target.value || 1) }))}
                    />
                  </Campo>
                  <Campo label="Deal sin actividad (días)">
                    <Inp
                      type="number"
                      min="1"
                      max="60"
                      value={recordatorios.dealSinActividadDias ?? 7}
                      onChange={e => setRecordatorios(r => ({ ...r, dealSinActividadDias: Math.max(1, +e.target.value || 1) }))}
                    />
                  </Campo>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 9, paddingTop: 6, borderTop: `1px solid ${T.border}` }}>
                  <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 12.5, color: T.white, cursor: "pointer" }}>
                    <input type="checkbox" checked={recordatorios.alertaActividades !== false} onChange={e => setRecordatorios(r => ({ ...r, alertaActividades: e.target.checked }))} />
                    <span>Recordatorios de actividades, llamadas y citas</span>
                  </label>
                  <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 12.5, color: T.white, cursor: "pointer" }}>
                    <input type="checkbox" checked={recordatorios.alertaTareaVencida !== false} onChange={e => setRecordatorios(r => ({ ...r, alertaTareaVencida: e.target.checked }))} />
                    <span>Recordatorios de tareas programadas y vencidas</span>
                  </label>
                  <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 12.5, color: T.white, cursor: "pointer" }}>
                    <input type="checkbox" checked={recordatorios.alertaDealsCierre !== false} onChange={e => setRecordatorios(r => ({ ...r, alertaDealsCierre: e.target.checked }))} />
                    <span>Avisos de cierres próximos de oportunidades</span>
                  </label>
                  <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 12.5, color: T.white, cursor: "pointer" }}>
                    <input type="checkbox" checked={recordatorios.alertaNuevasNotif !== false} onChange={e => setRecordatorios(r => ({ ...r, alertaNuevasNotif: e.target.checked }))} />
                    <span>Sonar al recibir leads asignados o automatizaciones</span>
                  </label>
                  <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 12.5, color: T.white, cursor: "pointer" }}>
                    <input type="checkbox" checked={recordatorios.alertaWhatsApp !== false} onChange={e => setRecordatorios(r => ({ ...r, alertaWhatsApp: e.target.checked }))} />
                    <span>Aviso sonoro y en segundo plano para WhatsApp</span>
                  </label>
                </div>
              </div>
            </div>

            <Btn onClick={guardarRecordatorios} full style={{ padding: "12px 16px" }}>
              <Ico k="check" size={15} /> Guardar Preferencias de Recordatorios
            </Btn>
          </Tarjeta>
        )}

        {tab === "perfil" && (
          <Tarjeta style={{ padding: isMobile ? 16 : 32 }}>
            <div style={{ fontSize: isMobile ? 17 : 20, fontWeight: 800, color: T.white, marginBottom: 20, display: "flex", alignItems: "center", gap: 10 }}><Ico k="user" size={22} style={{ color: T.teal }} /> Preferencias de Cuenta</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
              <div style={{ display: "flex", gap: 18, padding: isMobile ? 16 : 24, background: T.bg2, borderRadius: 16, border: `1px solid ${T.borderHi}`, alignItems: "center", flexWrap: "wrap" }}>
                <input type="file" ref={profilePicRef} accept="image/*" style={{ display: "none" }} onChange={handleProfilePicChange} />
                <div style={{ position: "relative", cursor: "pointer" }} onClick={() => profilePicRef.current?.click()}>
                  {db.usuario?.profilePic ? <img src={db.usuario.profilePic} style={{ width: 100, height: 100, borderRadius: "50%", objectFit: "cover", border: `3px solid ${T.teal}` }} /> : <div style={{ width: 100, height: 100, borderRadius: "50%", background: T.tealSoft, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 32, fontWeight: 800, color: T.teal }}>{fPerfil.name?.[0]}</div>}
                  <div style={{ position: "absolute", bottom: 4, right: 4, width: 28, height: 28, background: T.teal, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", border: `2px solid ${T.bg2}` }}><Ico k="edit" size={14} style={{ color: T.btnText }} /></div>
                </div>
                <div>
                  <div style={{ fontWeight: 800, color: T.white, fontSize: 18 }}>Avatar Personal</div>
                  <div style={{ fontSize: 13, color: T.whiteDim, marginTop: 4 }}>Haz clic para actualizar tu foto de perfil. Máximo 5MB.</div>
                </div>
              </div>
              <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
                <Campo label="Nombre Completo"><Inp value={fPerfil.name} onChange={e => setFPerfil({ ...fPerfil, name: e.target.value })} style={{ fontSize: 15 }} /></Campo>
                <Campo label="Email"><Inp value={fPerfil.email} disabled style={{ fontSize: 15 }} /></Campo>
              </div>
              <Btn onClick={guardarPerfil}>Guardar Perfil</Btn>

              <div style={{ marginTop: 10, paddingTop: 24, borderTop: `1px solid ${T.borderHi}` }}>
                <div style={{ fontWeight: 800, color: T.white, marginBottom: 16, fontSize: 18 }}>Seguridad de Acceso</div>
                <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
                  <Campo label="Nueva Contraseña"><Inp type="password" value={fPassword.nueva} onChange={e => setFPassword({ ...fPassword, nueva: e.target.value })} style={{ fontSize: 15 }} /></Campo>
                  <Campo label="Confirmar"><Inp type="password" value={fPassword.confirmar} onChange={e => setFPassword({ ...fPassword, confirmar: e.target.value })} style={{ fontSize: 15 }} /></Campo>
                </div>
                <Btn onClick={cambiarPassword} style={{ marginTop: 12, background: T.amber, color: "#000", border: 'none', fontWeight: 800 }}>Actualizar Credenciales</Btn>
              </div>
            </div>
          </Tarjeta>
        )}

        {/* ESTRUCTURA INFRAESTRUCTURA RESTAURADA */}
        {tab === "empresa" && esAdminGlobal && (
          <Tarjeta style={{ padding: 32 }}>
            <div style={{ fontSize: 20, fontWeight: 800, color: T.white, marginBottom: 24, display: "flex", alignItems: "center", gap: 10 }}><Ico k="building" size={24} style={{ color: T.teal }} /> Tenant & Infraestructura</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
              <Campo label="Tenant Name"><Inp value={fEmpresa} onChange={e => setFEmpresa(e.target.value)} style={{ fontSize: 15 }} /></Campo>
              <Campo label="WhatsApp Core URL (Cloudflare Tunnel)"><Inp value={fWaUrl} onChange={e => setFWaUrl(e.target.value)} placeholder="https://..." style={{ fontSize: 15 }} /></Campo>
              <div style={{ padding: 20, background: T.tealSoft, borderRadius: 14, border: `1px solid ${T.tealSoft}` }}>
                <div style={{ fontWeight: 800, color: T.teal, fontSize: 13, display: "flex", alignItems: "center", gap: 8 }}><Ico k="check" size={14} /> 99.99% Enterprise SLA Active</div>
                <div style={{ fontSize: 12, color: T.whiteOff, marginTop: 4 }}>Clúster dedicado de base de datos y memoria caché para esta instancia regionalizada.</div>
              </div>
              <Btn onClick={guardarEmpresa} full>Synchronize Tenant</Btn>
            </div>
          </Tarjeta>
        )}

        {tab === "organizaciones" && esAdminGlobal && (
          <OrganizacionesAdmin
            db={db}
            setDb={setDb}
            guardarEnSupa={guardarEnSupa}
            onOpenNuevaOrg={() => setShowOrgModal(true)}
            onAuditarOrg={(org) => { setOrgAuditada(org); setShowUserListModal(true); }}
            onSwitchOrg={(id) => confirmSwitch(id)}
            onEliminarOrg={(id, nombre) => handleEliminarOrg(id, nombre)}
            onCambiarPlan={(id, plan) => handleCambiarPlan(id, plan)}
            sqlMigration={SQL_MIGRATION}
          />
        )}

        {tab === "usuarios" && (
          <Tarjeta style={{ padding: isMobile ? 16 : 32 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 24, alignItems: "center", flexWrap: "wrap", gap: 12 }}>
              <div>
                <div style={{ fontSize: isMobile ? 17 : 20, fontWeight: 800, color: T.white, display: "flex", alignItems: "center", gap: 10 }}><Ico k="users" size={22} style={{ color: T.teal }} /> Identity & Access (IAM)</div>
                <div style={{ fontSize: 13, color: T.whiteDim, marginTop: 4 }}>Control de roles segmentado por organización (RBAC).</div>
              </div>
              <Btn onClick={() => {
                if (!checkPlanLimit(db, "usuarios")) return sileo.error(getPlanLimitError("usuarios"));
                setShowUserModal(true);
              }} style={{ background: T.teal, color: T.btnText }}><Ico k="plus" size={16} /> Provisionar</Btn>
            </div>
            <div className="crm-scroll-x" style={{ borderRadius: 14, border: `1px solid ${T.borderHi}` }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <CabeceraTabla cols={["Colaborador / Email", "Jerarquía (Rol)", "WA", "Health", ""]} />
                <tbody>
                  {(db.usuariosApp || []).filter(u => u.org_id === db.usuario?.org_id).map(u => {
                    const org = db.organizacion?.find(o => o.id === u.org_id);
                    return (
                      <FilaTabla key={u.id}>
                        <Celda>
                          <div style={{ fontWeight: 800, color: T.white }}>{u.name}</div>
                          <div style={{ fontSize: 11, color: T.whiteDim }}>{u.email}</div>
                          {esAdminGlobal && <div style={{ fontSize: 10, color: T.teal, fontWeight: 800, marginTop: 4, textTransform: "uppercase" }}>🏢 {org?.nombre || "N/A"}</div>}
                        </Celda>
                        <Celda>
                          <select value={u.role} onChange={e => handleChangeRole(u.id, u.email, e.target.value)} style={{ background: T.bg2, color: T.white, border: `1px solid ${T.borderHi}`, padding: "6px 12px", borderRadius: 8, fontSize: 12, fontWeight: 700 }}>
                            <option value="ventas">VENTAS</option><option value="manager">MANAGER</option><option value="admin">ADMIN</option>
                          </select>
                        </Celda>
                        <Celda>
                          <button onClick={() => handleToggleWhatsApp(u.id)} style={{ background: "transparent", border: "none", color: u.whatsappAccess ? "#25D366" : T.whiteDim, cursor: 'pointer', transition: 'all .2s', transform: u.whatsappAccess ? 'scale(1.2)' : 'scale(1)' }}>
                            <Ico k="message" size={22} />
                          </button>
                        </Celda>
                        <Celda>{u.activo ? <div style={{ display: "flex", gap: 6, alignItems: "center", color: T.green, fontSize: 12, fontWeight: 800 }}><div style={{ width: 8, height: 8, background: T.green, borderRadius: "50%", boxShadow: `0 0 8px ${T.green}` }} /> Online</div> : <div style={{ color: T.red, fontWeight: 800, fontSize: 12 }}>Revoked</div>}</Celda>
                        <Celda>
                          <div style={{ display: "flex", gap: 8 }}>
                            <Btn variant="fantasma" size="sm" onClick={() => handleResetPasswordUser(u.email)} title="Reset Password"><Ico k="key" size={16} /></Btn>
                            <Btn variant="fantasma" size="sm" onClick={() => handleEliminarUsuario(u.id, u.email)} style={{ color: T.red }} title="Delete"><Ico k="trash" size={16} /></Btn>
                          </div>
                        </Celda>
                      </FilaTabla>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Tarjeta>
        )}

        {tab === "email" && (
          <Tarjeta style={{ padding: isMobile ? 16 : 24 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 20, paddingBottom: 14, borderBottom: `1px solid ${T.border}` }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ width: 32, height: 32, borderRadius: 6, background: T.teal, color: T.btnText, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <Ico k="mail" size={16} />
                </div>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: T.white, letterSpacing: "-0.01em" }}>Cuentas de Correo</div>
                  <div style={{ fontSize: 11.5, color: T.whiteDim }}>Envío, recepción y sincronización de calendario en tiempo real</div>
                </div>
              </div>
              {(db.email_accounts?.length > 0) && (
                <Btn variant="secundario" size="sm" onClick={() => {
                  if (!checkPlanLimit(db, "emails")) return sileo.error(getPlanLimitError("cuentas de correo por usuario"));
                  setShowManualEmail(true);
                }}>
                  <Ico k="plus" size={13} /> SMTP / IMAP
                </Btn>
              )}
            </div>

            {(() => {
              const GoogleSvg = ({ size = 22 }) => (
                <svg viewBox="0 0 48 48" width={size} height={size}>
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
              );
              const MicrosoftSvg = ({ size = 21 }) => (
                <svg viewBox="0 0 23 23" width={size} height={size}>
                  <rect fill="#F25022" x="1" y="1" width="10" height="10" />
                  <rect fill="#7FBA00" x="12" y="1" width="10" height="10" />
                  <rect fill="#00A4EF" x="1" y="12" width="10" height="10" />
                  <rect fill="#FFB900" x="12" y="12" width="10" height="10" />
                </svg>
              );

              if (db.email_accounts && db.email_accounts.length > 0) {
                return (
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    {db.email_accounts.map(acc => {
                      const isGoogle = acc.provider === 'google' || acc.smtp_host?.includes('gmail');
                      const isMS = acc.provider === 'azure' || acc.smtp_host?.includes('outlook') || acc.smtp_host?.includes('office365');
                      const providerLabel = isGoogle ? 'Google Workspace' : isMS ? 'Microsoft 365 / Outlook' : 'SMTP / IMAP';
                      return (
                        <div key={acc.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10, padding: "12px 14px", background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                            <div style={{ width: 38, height: 38, borderRadius: 8, background: T.bg1, border: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                              {isGoogle ? <GoogleSvg size={20} /> : isMS ? <MicrosoftSvg size={19} /> : <Ico k="mail" size={17} style={{ color: T.white }} />}
                            </div>
                            <div>
                              <div style={{ fontWeight: 600, color: T.white, fontSize: 13.5 }}>{acc.email}</div>
                              <div style={{ fontSize: 11, color: T.whiteDim, marginTop: 2, display: "flex", alignItems: "center", gap: 6 }}>
                                <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#10B981" }} />
                                <span>{providerLabel}</span>
                                {acc.last_sync && <span>· Sync: {new Date(acc.last_sync).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' })}</span>}
                              </div>
                            </div>
                          </div>
                          <div style={{ display: "flex", gap: 6 }}>
                            <Btn variant="secundario" size="sm" onClick={() => syncEmails(acc.id)} disabled={probandoEmail}>
                              <Ico k="refresh" size={13} /> {probandoEmail ? "Sincronizando..." : "Sincronizar"}
                            </Btn>
                            <Btn variant="fantasma" size="sm" onClick={() => { setSelectedEmailAcc(acc); setShowDelEmailModal(true); }} style={{ color: T.red }}>
                              <Ico k="trash" size={13} />
                            </Btn>
                          </div>
                        </div>
                      );
                    })}

                    <div style={{ marginTop: 8, paddingTop: 16, borderTop: `1px solid ${T.border}` }}>
                      <div style={{ fontSize: 11.5, fontWeight: 600, color: T.whiteDim, marginBottom: 10 }}>Agregar otra cuenta</div>
                      <div className="crm-grid-3-mobile-1" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
                        <div onClick={() => {
                          if (!checkPlanLimit(db, "emails")) return sileo.error(getPlanLimitError("cuentas de correo por usuario"));
                          handleConnectEmail('google');
                        }} style={{ cursor: "pointer", padding: "12px 14px", background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8, display: "flex", alignItems: "center", gap: 10, transition: "border-color .15s" }}
                          onMouseEnter={e => e.currentTarget.style.borderColor = T.teal}
                          onMouseLeave={e => e.currentTarget.style.borderColor = T.border}>
                          <div style={{ width: 34, height: 34, borderRadius: 6, background: T.bg1, border: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                            <GoogleSvg size={18} />
                          </div>
                          <div>
                            <div style={{ fontWeight: 600, color: T.white, fontSize: 12.5 }}>Google Workspace</div>
                            <div style={{ fontSize: 11, color: T.whiteDim }}>Gmail / Google</div>
                          </div>
                        </div>
                        <div onClick={() => {
                          if (!checkPlanLimit(db, "emails")) return sileo.error(getPlanLimitError("cuentas de correo por usuario"));
                          handleConnectEmail('azure');
                        }} style={{ cursor: "pointer", padding: "12px 14px", background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8, display: "flex", alignItems: "center", gap: 10, transition: "border-color .15s" }}
                          onMouseEnter={e => e.currentTarget.style.borderColor = T.teal}
                          onMouseLeave={e => e.currentTarget.style.borderColor = T.border}>
                          <div style={{ width: 34, height: 34, borderRadius: 6, background: T.bg1, border: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                            <MicrosoftSvg size={17} />
                          </div>
                          <div>
                            <div style={{ fontWeight: 600, color: T.white, fontSize: 12.5 }}>Microsoft 365</div>
                            <div style={{ fontSize: 11, color: T.whiteDim }}>Outlook / Office</div>
                          </div>
                        </div>
                        <div onClick={() => {
                          if (!checkPlanLimit(db, "emails")) return sileo.error(getPlanLimitError("cuentas de correo por usuario"));
                          setShowManualEmail(true);
                        }} style={{ cursor: "pointer", padding: "12px 14px", background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8, display: "flex", alignItems: "center", gap: 10, transition: "border-color .15s" }}
                          onMouseEnter={e => e.currentTarget.style.borderColor = T.teal}
                          onMouseLeave={e => e.currentTarget.style.borderColor = T.border}>
                          <div style={{ width: 34, height: 34, borderRadius: 6, background: T.bg1, border: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, color: T.white }}>
                            <Ico k="mail" size={16} />
                          </div>
                          <div>
                            <div style={{ fontWeight: 600, color: T.white, fontSize: 12.5 }}>SMTP / IMAP</div>
                            <div style={{ fontSize: 11, color: T.whiteDim }}>Servidor propio</div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              }

              return (
                <div>
                  <div style={{ fontSize: 12.5, color: T.whiteDim, marginBottom: 16 }}>
                    Selecciona tu proveedor para enviar y recibir correos directamente desde el CRM.
                  </div>
                  <div className="crm-grid-3-mobile-1" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12 }}>
                    <div onClick={() => {
                      if (!checkPlanLimit(db, "emails")) return sileo.error(getPlanLimitError("cuentas de correo por usuario"));
                      handleConnectEmail('google');
                    }} style={{ cursor: "pointer", padding: "22px 18px", background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8, display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 10, transition: "border-color .15s" }}
                      onMouseEnter={e => e.currentTarget.style.borderColor = T.teal}
                      onMouseLeave={e => e.currentTarget.style.borderColor = T.border}>
                      <div style={{ width: 46, height: 46, borderRadius: 8, background: T.bg1, border: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <GoogleSvg size={24} />
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, color: T.white, fontSize: 14 }}>Google Workspace</div>
                        <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 3 }}>Gmail y Google Calendar</div>
                      </div>
                    </div>

                    <div onClick={() => {
                      if (!checkPlanLimit(db, "emails")) return sileo.error(getPlanLimitError("cuentas de correo por usuario"));
                      handleConnectEmail('azure');
                    }} style={{ cursor: "pointer", padding: "22px 18px", background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8, display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 10, transition: "border-color .15s" }}
                      onMouseEnter={e => e.currentTarget.style.borderColor = T.teal}
                      onMouseLeave={e => e.currentTarget.style.borderColor = T.border}>
                      <div style={{ width: 46, height: 46, borderRadius: 8, background: T.bg1, border: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <MicrosoftSvg size={22} />
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, color: T.white, fontSize: 14 }}>Microsoft 365 / Outlook</div>
                        <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 3 }}>Cuentas empresa y personales</div>
                      </div>
                    </div>

                    <div onClick={() => {
                      if (!checkPlanLimit(db, "emails")) return sileo.error(getPlanLimitError("cuentas de correo por usuario"));
                      setShowManualEmail(true);
                    }} style={{ cursor: "pointer", padding: "22px 18px", background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8, display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 10, transition: "border-color .15s" }}
                      onMouseEnter={e => e.currentTarget.style.borderColor = T.teal}
                      onMouseLeave={e => e.currentTarget.style.borderColor = T.border}>
                      <div style={{ width: 46, height: 46, borderRadius: 8, background: T.bg1, border: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "center", color: T.white }}>
                        <Ico k="mail" size={22} />
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, color: T.white, fontSize: 14 }}>SMTP / IMAP</div>
                        <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 3 }}>Servidor corporativo propio</div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}
          </Tarjeta>
        )}

        {tab === "api" && (
          <Tarjeta style={{ padding: 32 }}>
            <div style={{ fontSize: 20, fontWeight: 800, color: T.white, marginBottom: 8, display: "flex", alignItems: "center", gap: 10 }}><Ico k="code" size={24} style={{ color: T.teal }} /> API Control & Webhooks</div>
            <div style={{ fontSize: 14, color: T.whiteDim, marginBottom: 28 }}>Puerta de enlace segura para integraciones programáticas con Zapier, Make, etc.</div>
            <div style={{ padding: 24, background: T.bg2, border: `1px solid ${T.tealSoft}`, borderRadius: 16 }}>
              <div style={{ fontSize: 12, color: T.teal, fontWeight: 800, marginBottom: 12, textTransform: "uppercase", letterSpacing: 1 }}>Private Bearer Auth Token (v2.0)</div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <Inp value={db.api_settings?.[0]?.api_token || "Token no configurado..."} readOnly style={{ flex: 1, fontFamily: "monospace", color: T.teal, background: T.bg1, fontSize: 14 }} />
                <Btn variant="secundario" onClick={copiarToken} style={{ minWidth: 80 }}>Copy</Btn>
                <Btn variant="peligro" onClick={rotateApiToken} disabled={cargandoApi} style={{ minWidth: 100 }}>Rotate Access</Btn>
              </div>
            </div>
          </Tarjeta>
        )}

        {tab === "chatbots" && (
          <Tarjeta style={{ padding: 32 }}>
            <div style={{ fontSize: 20, fontWeight: 800, color: T.white, marginBottom: 24, display: "flex", alignItems: "center", gap: 10 }}><Ico k="message" size={24} style={{ color: T.teal }} /> Omnicanalidad & Chatbots</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
              <div style={{ background: T.bg2, borderRadius: 16, border: `1px solid ${T.borderHi}`, display: "flex", overflow: "hidden" }}>
                <div style={{ width: 140, background: "#25D36615", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 24 }}>
                  <img src="https://upload.wikimedia.org/wikipedia/commons/6/6b/WhatsApp.svg" style={{ width: 56, marginBottom: 12 }} />
                  <div style={{ fontSize: 14, fontWeight: 800, color: "#25D366" }}>WhatsApp</div>
                </div>
                <div style={{ flex: 1, padding: 24 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                    <div>
                      <div style={{ fontWeight: 800, color: T.white, fontSize: 18 }}>WhatsApp API Bridge</div>
                      <div style={{ fontSize: 12, color: T.whiteDim, marginTop: 4 }}>Gateway local conectado a este Tenant.</div>
                    </div>
                    <Chip label={waConnected ? "Online" : "Offline"} color={waConnected ? T.green : T.whiteOff} />
                  </div>

                  <details style={{ marginTop: 20, background: T.bg1, borderRadius: 10, padding: "12px 16px", border: `1px solid ${T.borderHi}` }}>
                    <summary style={{ fontSize: 13, color: T.teal, fontWeight: 700, cursor: "pointer" }}>Ver diagnóstico de conexión</summary>
                    <div style={{ marginTop: 12, fontSize: 11, color: T.whiteDim, fontFamily: "monospace" }}>
                      Host: {fWaUrl || getApiUrl(db)}
                      <br />Protocol: WebSocket (Socket.io)
                      <div style={{ marginTop: 8, color: T.amber }}>🔗 Asegúrate de que tu túnel Cloudflare esté corriendo correctamente.</div>
                    </div>
                  </details>

                  {waQR && !waConnected && (
                    <div style={{ textAlign: "center", marginTop: 24, padding: 20, background: "#FFF", borderRadius: 16 }}>
                      <div style={{ fontSize: 14, color: "#000", fontWeight: 800, marginBottom: 16 }}>Escanea este código:</div>
                      <img src={waQR} style={{ width: 180 }} />
                    </div>
                  )}

                  <div style={{ display: "flex", gap: 12, marginTop: 24 }}>
                    <Btn onClick={probarConexionHttp} disabled={conectando} style={{ background: "#25D366", color: "#000", border: 'none' }}>{conectando ? "Diagnosticando..." : (waQR ? "Regenerar QR" : "Vincular con QR")}</Btn>
                    <Btn variant="secundario" onClick={guardarEmpresa}>Sync Infrastructure</Btn>
                  </div>
                </div>
              </div>

              <div style={{ background: T.bg2, borderRadius: 16, border: `1px solid ${T.borderHi}`, display: "flex", overflow: "hidden" }}>
                <div style={{ width: 140, background: "#0088cc15", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 24 }}>
                  <img src="https://upload.wikimedia.org/wikipedia/commons/8/82/Telegram_logo.svg" style={{ width: 56, marginBottom: 12 }} />
                  <div style={{ fontSize: 14, fontWeight: 800, color: "#0088cc" }}>Telegram</div>
                </div>
                <div style={{ flex: 1, padding: 32 }}>
                  <div style={{ fontWeight: 800, color: T.white, fontSize: 18 }}>Telegram Bot Framework</div>
                  <div style={{ fontSize: 13, color: T.whiteDim, marginTop: 8 }}>Vincula tu token de BotFather para interactuar desde el CRM.</div>
                  <Btn variant="fantasma" style={{ marginTop: 16, color: "#0088cc", borderColor: "#0088cc" }}>Configurar Bot</Btn>
                </div>
              </div>
            </div>
          </Tarjeta>
        )}

        {tab === "security" && (
          <Tarjeta style={{ padding: 32 }}>
            <div style={{ fontSize: 20, fontWeight: 800, color: T.white, marginBottom: 8, display: "flex", alignItems: "center", gap: 10 }}><Ico k="eye" size={24} style={{ color: T.amber }} /> Security Operations Center (SOC)</div>
            <div style={{ marginBottom: 24, fontSize: 14, color: T.whiteDim }}>Logs de auditoría global y monitorización de amenazas (Últimas 24h).</div>
            <div className="crm-scroll-x" style={{ borderRadius: 14, border: `1px solid ${T.borderHi}` }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, fontFamily: "monospace" }}>
                <CabeceraTabla cols={["Time (UTC)", "Nivel", "Evento Administrativo", "Ubicación / IP"]} />
                <tbody>
                  {auditLogs.map(l => (
                    <FilaTabla key={l.id}>
                      <Celda style={{ color: T.whiteDim }}>{fdtm(l.time)}</Celda>
                      <Celda>{l.threat ? <Chip label="HIGH" color={T.red} /> : <Chip label="INFO" color={T.teal} />}</Celda>
                      <Celda style={{ color: l.threat ? T.red : T.white, fontWeight: 800 }}>{l.action}</Celda>
                      <Celda>{l.location} ({l.ip})</Celda>
                    </FilaTabla>
                  ))}
                </tbody>
              </table>
            </div>
          </Tarjeta>
        )}

        {tab === "supabase" && esAdminGlobal && (
          <Tarjeta style={{ padding: 32 }}>
            <div style={{ fontSize: 20, fontWeight: 800, color: T.white, marginBottom: 24, display: "flex", alignItems: "center", gap: 10 }}><Ico k="database" size={24} style={{ color: T.teal }} /> Conexión con Supabase Cloud</div>
            <IndSupa estado={estadoSupa} />
          </Tarjeta>
        )}

        {tab === "avanzado" && esAdminGlobal && (
          <Tarjeta style={{ padding: 32, border: `1px solid rgba(239, 68, 68, 0.3)` }}>
            <div style={{ fontSize: 20, fontWeight: 800, color: T.red, display: "flex", alignItems: "center", gap: 10 }}><Ico k="cog" size={24} /> Opciones de Root / Recuperación</div>
            <div style={{ marginTop: 24, padding: 24, background: "rgba(239, 68, 68, 0.05)", borderRadius: 16, border: "1px solid rgba(239, 68, 68, 0.15)" }}>
              <div style={{ fontWeight: 800, color: T.red, fontSize: 18 }}>Wipe Cluster Cache</div>
              <div style={{ fontSize: 13, color: T.whiteOff, margin: "12px 0 24px" }}>Esta acción purga todos los datos locales (IndexedDB) forzando una sincronización inmediata desde la nube en el próximo reinicio. Útil si detectas corrupción de datos persistente.</div>
              <Btn variant="peligro" onClick={() => setConfirmDlg({
                title: "Vaciar caché local",
                description: "¿Estás seguro de vaciar la caché local y recargar el CRM desde cero?",
                confirmText: "Vaciar y recargar",
                variant: "danger",
                onConfirm: () => { localStorage.clear(); window.location.reload(); }
              })} style={{ fontWeight: 700 }}>Vaciar caché local y recargar</Btn>
            </div>
          </Tarjeta>
        )}
      </div>

      <Modal open={showUserModal} onClose={() => { setShowUserModal(false); setFNuevoUser({ name: "", email: "", password: "", role: "ventas" }); }} title="Crear Nuevo Usuario CRM" width={480}>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>

          {/* Info banner */}
          <div style={{ background: T.bg2, border: `1px solid ${T.border}`, borderRadius: 8, padding: "11px 14px", display: "flex", alignItems: "flex-start", gap: 10 }}>
            <Ico k="shield" size={15} style={{ color: T.white, marginTop: 1, flexShrink: 0 }} />
            <div style={{ fontSize: 12, color: T.whiteDim, lineHeight: 1.55 }}>
              El usuario quedará activo de inmediato sin necesidad de confirmar correo y podrá ingresar al CRM con las credenciales que aquí definas.
            </div>
          </div>

          <Campo label="Nombre Completo">
            <Inp
              value={fNuevoUser.name}
              onChange={e => setFNuevoUser({ ...fNuevoUser, name: e.target.value })}
              placeholder="Ej: María García"
              style={{ fontSize: 14 }}
            />
          </Campo>

          <Campo label="Email de Acceso">
            <Inp
              type="email"
              value={fNuevoUser.email}
              onChange={e => setFNuevoUser({ ...fNuevoUser, email: e.target.value })}
              placeholder="correo@empresa.com"
              style={{ fontSize: 14 }}
            />
          </Campo>

          <Campo label="Contraseña Inicial">
            <Inp
              type="password"
              value={fNuevoUser.password}
              onChange={e => setFNuevoUser({ ...fNuevoUser, password: e.target.value })}
              placeholder="Mínimo 6 caracteres"
              style={{ fontSize: 14 }}
            />
          </Campo>

          <Campo label="Rol en el CRM">
            <Sel
              value={fNuevoUser.role}
              onChange={e => setFNuevoUser({ ...fNuevoUser, role: e.target.value })}
              style={{ height: 42 }}>
              <option value="admin">Administrador — Acceso total</option>
              <option value="manager">Manager — Gestión comercial</option>
              <option value="ventas">Ventas — Solo ve canales públicos o propios</option>
            </Sel>
          </Campo>

          <Btn
            onClick={handleCrearUsuario}
            disabled={cargandoUser || !fNuevoUser.name || !fNuevoUser.email || !fNuevoUser.password}
            full
            style={{ marginTop: 8, padding: 14, fontWeight: 800, fontSize: 14 }}>
            {cargandoUser ? "Creando usuario..." : "✅ Crear Usuario"}
          </Btn>
        </div>
      </Modal>

      <Modal open={showOrgModal} onClose={() => setShowOrgModal(false)} title="Registrar Nueva Organización" width={500}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Campo label="Nombre de la Organización">
            <Inp
              value={fOrg.nombre}
              onChange={e => {
                const val = e.target.value;
                setFOrg(p => ({ ...p, nombre: val, slug: val.toLowerCase().trim().replace(/[\s\W-]+/g, '-') }));
              }}
              placeholder="Ej. Constructora Norte S.A."
            />
          </Campo>
          <Campo label="Identificador Único (Slug)">
            <Inp value={fOrg.slug} onChange={e => setFOrg(p => ({ ...p, slug: e.target.value }))} disabled />
          </Campo>
          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Plan inicial">
              <Sel value={fOrg.plan || "estandar"} onChange={e => setFOrg(p => ({ ...p, plan: e.target.value }))}>
                <option value="estandar">Estándar ($79/mes)</option>
                <option value="premium">Premium ($200/mes)</option>
                <option value="business">Business ($375/mes)</option>
              </Sel>
            </Campo>
            <Campo label="Tipo de licencia">
              <Sel value={fOrg.modo || "prueba"} onChange={e => setFOrg(p => ({ ...p, modo: e.target.value, dias_prueba: e.target.value === "suscripcion" ? 30 : 7 }))}>
                <option value="prueba">Período de prueba</option>
                <option value="suscripcion">Suscripción activa</option>
                <option value="ilimitada">Ilimitada</option>
              </Sel>
            </Campo>
          </div>
          {fOrg.modo !== "ilimitada" && (
            <Campo label={fOrg.modo === "prueba" ? "Días de prueba (luego se bloquea automáticamente)" : "Duración inicial en días"}>
              <Inp type="number" min={1} max={365} value={fOrg.dias_prueba ?? 7} onChange={e => setFOrg(p => ({ ...p, dias_prueba: Number(e.target.value) || 7 }))} />
            </Campo>
          )}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" size="sm" onClick={() => setShowOrgModal(false)}>Cancelar</Btn>
            <Btn variant="primario" size="sm" onClick={handleCrearOrg} disabled={cargandoOrg || !fOrg.nombre}>
              {cargandoOrg ? "Creando..." : "Crear Organización"}
            </Btn>
          </div>
        </div>
      </Modal>

      {showSwitchModal && (
        <ConfirmModal open onConfirm={handleSwitchFinal} onClose={() => setShowSwitchModal(false)} title="Cambiar Instancia de Trabajo" />
      )}

      {showManualEmail && (
        <Modal open onClose={() => setShowManualEmail(false)} title="Agregar Cuenta de Correo (SMTP/IMAP)" width={520}>
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>

            {/* Info */}
            <div style={{ background: `${T.teal}12`, border: `1px solid ${T.teal}30`, borderRadius: 12, padding: "10px 14px", fontSize: 12, color: T.whiteDim, lineHeight: 1.6 }}>
              💡 Para Gmail usa <b>smtp.gmail.com</b> (puerto 587) y activa "Contraseñas de aplicación" en tu cuenta de Google. Para Outlook usa <b>smtp.office365.com</b>.
            </div>

            <Campo label="Correo electrónico">
              <Inp
                type="email"
                value={fEmail.email}
                onChange={e => setFEmail({ ...fEmail, email: e.target.value })}
                placeholder="tucorreo@empresa.com"
              />
            </Campo>

            <Campo label="Contraseña de aplicación">
              <Inp
                type="password"
                value={fEmail.password_hash}
                onChange={e => setFEmail({ ...fEmail, password_hash: e.target.value })}
                placeholder="Contraseña o App Password"
              />
            </Campo>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 100px", gap: 12 }}>
              <Campo label="Host SMTP (envío)">
                <Inp value={fEmail.smtp_host} onChange={e => setFEmail({ ...fEmail, smtp_host: e.target.value })} placeholder="smtp.gmail.com" />
              </Campo>
              <Campo label="Puerto">
                <Inp type="number" value={fEmail.smtp_port} onChange={e => setFEmail({ ...fEmail, smtp_port: +e.target.value })} />
              </Campo>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 100px", gap: 12 }}>
              <Campo label="Host IMAP (recepción)">
                <Inp value={fEmail.imap_host} onChange={e => setFEmail({ ...fEmail, imap_host: e.target.value })} placeholder="imap.gmail.com" />
              </Campo>
              <Campo label="Puerto">
                <Inp type="number" value={fEmail.imap_port} onChange={e => setFEmail({ ...fEmail, imap_port: +e.target.value })} />
              </Campo>
            </div>

            <Btn
              onClick={async () => {
                if (!fEmail.email || !fEmail.password_hash) {
                  sileo.error("El email y la contraseña son obligatorios.");
                  return;
                }
                // Verificar si ya existe una cuenta con ese email
                const existente = (db.email_accounts || []).find(a => a.email === fEmail.email);
                const payload = {
                  ...fEmail,
                  id: existente?.id || uuid(),
                  user_id: db.usuario?.id,
                  org_id: db.usuario?.org_id,
                  provider: fEmail.provider || "custom",
                  active: true,
                  creado: existente?.creado || new Date().toISOString(),
                };
                const { data: saved, error } = await guardarEnSupa("email_accounts", payload);
                if (error) {
                  sileo.error("Error al guardar: " + error.message);
                  return;
                }
                const registroGuardado = saved || payload;
                // Actualizar estado local inmediatamente
                setDb(d => {
                  const lista = d.email_accounts || [];
                  const idx = lista.findIndex(a => a.id === registroGuardado.id);
                  return {
                    ...d,
                    email_accounts: idx >= 0
                      ? lista.map(a => a.id === registroGuardado.id ? registroGuardado : a)
                      : [...lista, registroGuardado]
                  };
                });
                sileo.success({ title: "✅ Cuenta guardada", description: `${fEmail.email} ya aparece en tu configuración de correo.` });
                setShowManualEmail(false);
                // Resetear para próxima cuenta
                setFEmail({ email: "", password_hash: "", provider: "custom", smtp_host: "smtp.gmail.com", smtp_port: 587, imap_host: "imap.gmail.com", imap_port: 993 });
              }}
              full
              style={{ marginTop: 8, padding: 14, fontWeight: 800 }}>
              💾 Guardar cuenta de correo
            </Btn>
          </div>
        </Modal>
      )}


      {showUserListModal && orgAuditada && (
        <Modal open title={`Panel de Auditoría: ${orgAuditada.nombre}`} onClose={() => setShowUserListModal(false)} width={640}>
          <div style={{ marginBottom: 20, fontSize: 13, color: T.whiteDim }}>Lista oficial de colaboradores vinculados a este tenant.</div>
          <div className="crm-scroll-x" style={{ borderRadius: 14, border: `1px solid ${T.borderHi}` }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <CabeceraTabla cols={["Colaborador", "Nivel", "Estado Global"]} />
              <tbody>
                {(db.usuariosApp || []).filter(u => u.org_id === orgAuditada.id).map(u => (
                  <FilaTabla key={u.id}>
                    <Celda>
                      <div style={{ fontWeight: 800, color: T.white }}>{u.name}</div>
                      <div style={{ fontSize: 11, color: T.whiteDim }}>{u.email}</div>
                    </Celda>
                    <Celda><Chip label={u.role.toUpperCase()} /></Celda>
                    <Celda>
                      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                        <div style={{ width: 8, height: 8, background: u.activo ? T.green : T.red, borderRadius: "50%" }} />
                        <span style={{ fontSize: 12, fontWeight: 700 }}>{u.activo ? "AUTORIZADO" : "BLOQUEADO"}</span>
                      </div>
                    </Celda>
                  </FilaTabla>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 32, display: "flex", justifyContent: "flex-end" }}>
            <Btn onClick={() => setShowUserListModal(false)}>Cerrar Auditoría</Btn>
          </div>
        </Modal>
      )}

      <Modal open={showWAModal} onClose={() => { setShowWAModal(false); setMetaStep(1); }} title={fWAAccount.provider === 'meta' && metaStep > 1 ? `Configurar Meta (Paso ${metaStep}/3)` : "Agregar Nuevo Canal de WhatsApp"}>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {fWAAccount.provider !== 'meta' || metaStep === 1 ? (
            <>
              <Campo label="Proveedor del Servicio">
                <Sel value={fWAAccount.provider} onChange={e => { setFWAAccount({ ...fWAAccount, provider: e.target.value }); setMetaStep(1); }}>
                  <div value="wwebjs">📲 WhatsApp Web (Escanear QR)</div>
                  <div value="meta">🏢 API Oficial de Meta (Cloud API)</div>
                </Sel>
              </Campo>

              <Campo label="Nombre del Canal (Ej: Ventas, Soporte)">
                <Inp placeholder="Canal..." value={fWAAccount.nombre} onChange={e => setFWAAccount({ ...fWAAccount, nombre: e.target.value })} />
              </Campo>

              <Campo label="Nivel de Acceso">
                <Sel value={fWAAccount.acceso} onChange={e => setFWAAccount({ ...fWAAccount, acceso: e.target.value })}>
                  <div value="todos">Público (Todos pueden ver los chats)</div>
                  <div value="personal">Personal (Solo tú y admins)</div>
                </Sel>
              </Campo>

              {fWAAccount.provider === 'meta' && (
                <div style={{ padding: 16, background: T.tealSoft, borderRadius: 12, border: `1px solid ${T.teal}40`, marginTop: 8 }}>
                  <h4 style={{ margin: "0 0 8px 0", color: T.white, display: "flex", alignItems: "center", gap: 8 }}>
                    <Ico k="check-circle" size={18} color={T.teal} /> Conexión Segura (Recomendada)
                  </h4>
                  <p style={{ margin: 0, fontSize: 13, color: T.whiteDim, lineHeight: 1.5 }}>
                    Para conectar la API Oficial, te guiaremos en 3 sencillos pasos. Primero, necesitarás crear una app en el portal de desarrolladores de Facebook.
                  </p>
                  <div style={{ marginTop: 16, display: "flex", justifyContent: "flex-end" }}>
                    <Btn variant="primario" onClick={() => setMetaStep(2)}>Siguiente Paso ➡️</Btn>
                  </div>
                </div>
              )}

              {fWAAccount.provider === 'wwebjs' && (
                <>
                  <div style={{ padding: 12, background: T.bg2, border: `1px solid ${T.whiteDim}30`, borderRadius: 8, fontSize: 12, color: T.whiteDim, lineHeight: 1.5 }}>
                    ⚠️ <strong>Ojo:</strong> El código QR es ideal para trabajos rápidos o pruebas, pero <strong>no es seguro/estable para automatización intensiva</strong>.
                  </div>
                  <Btn onClick={agregarCuentaWA} full style={{ marginTop: 8 }}>Crear Canal</Btn>
                </>
              )}
            </>
          ) : metaStep === 2 ? (
            <>
              <div style={{ background: T.bg2, borderRadius: 12, padding: 16, border: `1px solid ${T.whiteDim}20` }}>
                <p style={{ margin: "0 0 16px 0", fontSize: 13, color: T.whiteDim, lineHeight: 1.5 }}>
                  1. Ve a <a href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer" style={{ color: T.teal, textDecoration: "none", fontWeight: "bold" }}>Meta for Developers</a>.<br />
                  2. Crea una App tipo <b>Negocios</b>, añade WhatsApp, y copia aquí tus credenciales:
                </p>

                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <Campo label="Access Token (Temporal o Permanente)">
                    <Inp placeholder="EAA..." value={fWAAccount.meta_token} onChange={e => setFWAAccount({ ...fWAAccount, meta_token: e.target.value })} />
                  </Campo>
                  <Campo label="Phone Number ID (Identificador de número de teléfono)">
                    <Inp placeholder="Ej: 1577628928767895" value={fWAAccount.meta_phone_id} onChange={e => setFWAAccount({ ...fWAAccount, meta_phone_id: e.target.value })} />
                  </Campo>
                  <Campo label="Verify Token para el Webhook (contraseña a tu elección)">
                    <Inp placeholder="Ej: mi_empresa_2026" value={fWAAccount.meta_verify_token} onChange={e => setFWAAccount({ ...fWAAccount, meta_verify_token: e.target.value })} />
                  </Campo>
                </div>
              </div>
              <div style={{ display: "flex", gap: 12, marginTop: 8 }}>
                <Btn variant="secundario" onClick={() => setMetaStep(1)} full>Atrás</Btn>
                <Btn variant="primario" onClick={() => {
                  if (!fWAAccount.meta_token || !fWAAccount.meta_phone_id || !fWAAccount.meta_verify_token) {
                    return sileo.error("Completa todos los campos para continuar.");
                  }
                  setMetaStep(3);
                }} full>Siguiente ➡️</Btn>
              </div>
            </>
          ) : (
            <>
              <div style={{ background: T.tealSoft, borderRadius: 12, padding: 16, border: `1px solid ${T.teal}40`, textAlign: "center" }}>
                <Ico k="bell" size={40} color={T.teal} style={{ marginBottom: 12 }} />
                <h3 style={{ margin: "0 0 8px 0", color: T.white }}>¡Último Paso! Activar Webhook</h3>
                <p style={{ margin: "0 0 16px 0", fontSize: 13, color: T.whiteDim, lineHeight: 1.5 }}>
                  En el panel de Meta, ve a la sección <b>Configuración &gt; Webhooks</b>. Dale a editar e ingresa la siguiente URL y el Token que inventaste:
                </p>

                <div style={{ background: "#000", padding: "12px 16px", borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
                  <span style={{ fontFamily: "monospace", color: T.teal, fontSize: 14 }}>{getApiUrl(db)}/webhook/meta</span>
                  <button onClick={() => { navigator.clipboard.writeText(`${getApiUrl(db)}/webhook/meta`); sileo.info("URL copiada"); }} style={{ background: "none", border: "none", color: T.whiteDim, cursor: "pointer" }} title="Copiar"><Ico k="copy" size={16} /></button>
                </div>

                <p style={{ margin: 0, fontSize: 12, color: T.whiteDim }}>
                  Asegúrate de suscribirte al evento <b>"messages"</b>. Luego haz clic abajo para finalizar en el CRM.
                </p>
              </div>

              <div style={{ display: "flex", gap: 12, marginTop: 8 }}>
                <Btn variant="secundario" onClick={() => setMetaStep(2)} full disabled={verifyingMeta}>Atrás</Btn>
                <Btn variant="primario" onClick={agregarCuentaWA} full disabled={verifyingMeta} style={{ background: T.teal, color: T.btnText }}>
                  {verifyingMeta ? "Verificando con Meta..." : "Verificar y Conectar"}
                </Btn>
              </div>
            </>
          )}
        </div>
      </Modal>

      {metaEditAcc && (
        <Modal open onClose={() => setMetaEditAcc(null)} title={`Meta Cloud API — ${metaEditAcc.nombre}`} width={560}>
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div style={{ padding: "10px 14px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: T.white }}>
                  Número vinculado: {metaEditAcc.numero || "Pendiente de verificar"}
                </div>
                <div style={{ fontSize: 11.5, color: waInstancesStatus[metaEditAcc.id]?.error ? T.red : T.whiteDim, marginTop: 2 }}>
                  {waInstancesStatus[metaEditAcc.id]?.error
                    ? waInstancesStatus[metaEditAcc.id].error
                    : "API Oficial de WhatsApp Business (Graph v21.0)"}
                </div>
              </div>
              <span style={{
                fontSize: 11, fontWeight: 700, padding: "3px 9px", borderRadius: 99,
                background: waInstancesStatus[metaEditAcc.id]?.ready ? T.greenS : T.redS,
                color: waInstancesStatus[metaEditAcc.id]?.ready ? T.green : T.red,
                flexShrink: 0
              }}>
                {waInstancesStatus[metaEditAcc.id]?.ready ? "En línea" : "Sin verificar"}
              </span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <Campo label="Access Token de Meta">
                <Inp
                  value={fMetaEdit.meta_token}
                  onChange={e => setFMetaEdit(f => ({ ...f, meta_token: e.target.value }))}
                  placeholder="EAA..."
                />
              </Campo>
              <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <Campo label="Phone Number ID">
                  <Inp
                    value={fMetaEdit.meta_phone_id}
                    onChange={e => setFMetaEdit(f => ({ ...f, meta_phone_id: e.target.value }))}
                    placeholder="Ej: 1577628928767895"
                  />
                </Campo>
                <Campo label="Verify Token (Webhook)">
                  <Inp
                    value={fMetaEdit.meta_verify_token}
                    onChange={e => setFMetaEdit(f => ({ ...f, meta_verify_token: e.target.value }))}
                    placeholder="Dilan_1997"
                  />
                </Campo>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <Btn variant="primario" size="sm" onClick={guardarYVerificarMetaEdit} disabled={verifyingMeta}>
                  {verifyingMeta ? "Verificando con Meta..." : "Verificar y Guardar Credenciales"}
                </Btn>
              </div>
            </div>

            <div style={{ padding: 12, borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em" }}>
                Webhook para recibir mensajes entrantes en tiempo real
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <Inp readOnly value={`${getApiUrl(db)}/webhook/meta`} style={{ fontFamily: "monospace", fontSize: 12 }} />
                <Btn
                  variant="secundario"
                  size="sm"
                  onClick={() => { navigator.clipboard.writeText(`${getApiUrl(db)}/webhook/meta`); sileo.success("URL de Webhook copiada"); }}
                >
                  Copiar URL
                </Btn>
              </div>
              <div style={{ fontSize: 11.5, color: T.whiteDim, lineHeight: 1.45 }}>
                En <strong>Meta Developers → WhatsApp → Configuración → Webhook</strong> pega esta URL, escribe tu <strong>Verify Token</strong> (<code>{fMetaEdit.meta_verify_token || metaEditAcc.meta_verify_token}</code>) y suscríbete al campo <strong>messages</strong>.
              </div>
            </div>

            <div style={{ padding: 12, borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em" }}>
                Prueba rápida de envío (Plantilla hello_world)
              </div>
              <div style={{ fontSize: 11.5, color: T.whiteDim, lineHeight: 1.45 }}>
                Con números de prueba de Meta, agrega primero tu teléfono en la lista <strong>"Para"</strong> de Meta Developers y envía una plantilla para iniciar la ventana de 24h.
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <Inp
                  value={metaTestPhone}
                  onChange={e => setMetaTestPhone(e.target.value)}
                  placeholder="Ej: 593969930639"
                />
                <Btn variant="primario" size="sm" onClick={enviarPruebaMetaTemplate} disabled={sendingMetaTest} style={{ whiteSpace: "nowrap" }}>
                  {sendingMetaTest ? "Enviando..." : "Enviar prueba"}
                </Btn>
              </div>
            </div>
          </div>
        </Modal>
      )}

      <Modal open={showQRModal} onClose={() => setShowQRModal(false)} title={`Vincular: ${currentAccountQR?.nombre || 'Canal'}`}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 24, padding: "10px 0" }}>
          <p style={{ color: T.whiteDim, textAlign: "center", fontSize: 14 }}>
            Abre WhatsApp en tu teléfono, ve a Dispositivos Vinculados y escanea este código.
          </p>

          <div style={{ background: "#FFF", padding: 20, borderRadius: 24, boxShadow: "0 20px 50px rgba(0,0,0,0.5)", position: "relative" }}>
            {currentAccountQR && waInstancesStatus[currentAccountQR.id]?.qr ? (
              <StyledQRCode raw_qr={waInstancesStatus[currentAccountQR.id].raw_qr} />
            ) : (
              <div style={{ width: 280, height: 280, display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 16 }}>
                <div style={{ width: 40, height: 40, border: `4px solid ${T.bg3}`, borderTopColor: T.teal, borderRadius: "50%", animation: "spin 1s linear infinite" }} />
                <span style={{ color: "#000", fontWeight: 800, fontSize: 13 }}>Generando código QR...</span>
              </div>
            )}
          </div>

          <div style={{ display: "flex", gap: 12, width: "100%", marginTop: 12 }}>
            <Btn variant="secundario" full onClick={() => setShowQRModal(false)}>Cerrar</Btn>
            <Btn variant="primario" full onClick={() => vincularWA(currentAccountQR?.id)}>Regenerar QR</Btn>
          </div>
        </div>
      </Modal>

      {confirmDlg && (
        <ConfirmModal
          open
          onClose={() => setConfirmDlg(null)}
          onConfirm={confirmDlg.onConfirm}
          title={confirmDlg.title}
          description={confirmDlg.description}
          confirmText={confirmDlg.confirmText}
          variant={confirmDlg.variant || "primary"}
        />
      )}

      {showDelEmailModal && (
        <ConfirmModal
          open
          onConfirm={handleEliminarEmailAcc}
          onClose={() => { setShowDelEmailModal(false); setSelectedEmailAcc(null); }}
          title={`¿Eliminar configuración de correo para ${selectedEmailAcc?.email}?`}
        />
      )}

      {showCheckout && targetPlan && (
        <Modal open onClose={() => { if (!procesandoPago) { setShowCheckout(false); setTargetPlan(null); setPagoExitoso(false); } }} title="" width={480}>
          <div style={{ textAlign: "center" }}>
            {pagoExitoso ? (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 16, padding: "20px 0" }}>
                <div style={{ width: 72, height: 72, borderRadius: "50%", background: `${targetPlan.color}20`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 36 }}>🎉</div>
                <div style={{ fontSize: 22, fontWeight: 900, color: T.white }}>¡Pago Exitoso!</div>
                <div style={{ fontSize: 14, color: T.whiteDim }}>Tu plan <b style={{ color: targetPlan.color }}>{targetPlan.nombre}</b> fue activado. Los nuevos límites ya están disponibles.</div>
              </div>
            ) : (
              <>
                <div style={{ display: "inline-flex", alignItems: "center", gap: 10, background: `${targetPlan.color}15`, border: `1px solid ${targetPlan.color}40`, borderRadius: 16, padding: "10px 20px", marginBottom: 16 }}>
                  <span style={{ fontSize: 18, fontWeight: 900, color: targetPlan.color }}>{targetPlan.nombre}</span>
                  <span style={{ fontSize: 13, color: T.whiteDim }}>— ${targetPlan.precio}/mes</span>
                </div>
                <div style={{ fontSize: 13, color: T.whiteDim, marginBottom: 20 }}>Introduce los datos de tu tarjeta para activar el plan.</div>
                <div style={{ background: "#0d1117", border: "1px solid #21262d", borderRadius: 16, padding: 20, textAlign: "left", display: "flex", flexDirection: "column", gap: 14 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontSize: 11, fontWeight: 800, color: "#8b949e", textTransform: "uppercase", letterSpacing: 1 }}>Pago Seguro</span>
                    <div style={{ display: "flex", gap: 6 }}>
                      {["VISA", "MC", "AMEX"].map(b => <span key={b} style={{ fontSize: 10, fontWeight: 700, color: "#8b949e", background: "#21262d", borderRadius: 4, padding: "2px 6px" }}>{b}</span>)}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: 11, color: "#8b949e", marginBottom: 5, fontWeight: 600 }}>NÚMERO DE TARJETA</div>
                    <input value={cardData.numero} onChange={e => setCardData(p => ({ ...p, numero: e.target.value.replace(/\D/g, "").slice(0, 16).replace(/(.{4})/g, "$1 ").trim() }))} placeholder="1234 5678 9012 3456" style={{ width: "100%", background: "#161b22", border: "1px solid #30363d", borderRadius: 10, padding: "11px 14px", fontSize: 15, color: "#f0f6fc", outline: "none", fontFamily: "monospace", boxSizing: "border-box" }} />
                  </div>
                  <div>
                    <div style={{ fontSize: 11, color: "#8b949e", marginBottom: 5, fontWeight: 600 }}>NOMBRE EN LA TARJETA</div>
                    <input value={cardData.nombre} onChange={e => setCardData(p => ({ ...p, nombre: e.target.value }))} placeholder="JUAN PÉREZ" style={{ width: "100%", background: "#161b22", border: "1px solid #30363d", borderRadius: 10, padding: "11px 14px", fontSize: 14, color: "#f0f6fc", outline: "none", fontFamily: "inherit", boxSizing: "border-box" }} />
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                    <div>
                      <div style={{ fontSize: 11, color: "#8b949e", marginBottom: 5, fontWeight: 600 }}>EXPIRACIÓN</div>
                      <input value={cardData.expiry} onChange={e => { let v = e.target.value.replace(/\D/g, "").slice(0, 4); if (v.length > 2) v = v.slice(0, 2) + "/" + v.slice(2); setCardData(p => ({ ...p, expiry: v })); }} placeholder="MM/AA" style={{ width: "100%", background: "#161b22", border: "1px solid #30363d", borderRadius: 10, padding: "11px 14px", fontSize: 14, color: "#f0f6fc", outline: "none", fontFamily: "monospace", boxSizing: "border-box" }} />
                    </div>
                    <div>
                      <div style={{ fontSize: 11, color: "#8b949e", marginBottom: 5, fontWeight: 600 }}>CVV</div>
                      <input value={cardData.cvv} onChange={e => setCardData(p => ({ ...p, cvv: e.target.value.replace(/\D/g, "").slice(0, 4) }))} placeholder="•••" type="password" style={{ width: "100%", background: "#161b22", border: "1px solid #30363d", borderRadius: 10, padding: "11px 14px", fontSize: 14, color: "#f0f6fc", outline: "none", fontFamily: "monospace", boxSizing: "border-box" }} />
                    </div>
                  </div>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 16, padding: "12px 16px", background: T.bg2, borderRadius: 12 }}>
                  <span style={{ fontSize: 13, color: T.whiteDim }}>Total hoy:</span>
                  <span style={{ fontSize: 20, fontWeight: 900, color: targetPlan.color }}>${targetPlan.precio}/mes</span>
                </div>
                <button onClick={handleUpgrade} disabled={procesandoPago || !cardData.numero || !cardData.nombre || !cardData.expiry || !cardData.cvv}
                  style={{ marginTop: 14, width: "100%", padding: "15px", borderRadius: 14, border: "none", fontFamily: "inherit", fontWeight: 900, fontSize: 15, cursor: procesandoPago ? "wait" : "pointer", background: procesandoPago ? T.bg2 : `linear-gradient(135deg, ${targetPlan.color}, ${targetPlan.color}cc)`, color: procesandoPago ? T.whiteDim : "#000", transition: "all .3s", display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }}>
                  {procesandoPago
                    ? <><div style={{ width: 18, height: 18, border: "3px solid rgba(255,255,255,0.2)", borderTopColor: "#fff", borderRadius: "50%", animation: "spin 1s linear infinite" }} /> Procesando pago...</>
                    : <>🔒 Activar Plan {targetPlan.nombre}</>}
                </button>
                <div style={{ fontSize: 11, color: T.whiteDim, marginTop: 10 }}>🔐 Transacción cifrada con TLS 1.3 · Datos seguros</div>
              </>
            )}
          </div>
        </Modal>
      )}

    </div>
  );
};


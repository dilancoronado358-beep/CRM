import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { T } from "../theme";
import { Btn, Inp, Modal, Ico } from "./ui";
import { PLAN_META } from "../utils/planes";
import { buildRenewalWhatsappUrl, getOrgSubscription, formatFechaES } from "../utils/suscripcion";
import { sileo as toast } from "../utils/sileo";

export function RenewalModal({ open, onClose, org, usuario, guardarEnSupa, setDb }) {
  const currentPlan = org?.plan || org?.config?.plan || "estandar";
  const [selPlan, setSelPlan] = useState(currentPlan === "estandar" ? "premium" : currentPlan);
  const [periodo, setPeriodo] = useState("mensual"); // "mensual" | "anual"
  const [nota, setNota] = useState("");
  const [enviando, setEnviando] = useState(false);

  if (!open || !org) return null;

  const meta = PLAN_META[selPlan] || PLAN_META.estandar;
  const total = periodo === "anual" ? Math.round(meta.precio * 12 * 0.85) : meta.precio;
  const externalUrl = buildRenewalWhatsappUrl(org, meta.nombre, periodo === "anual" ? "Anual (-15%)" : "Mensual");
  const hasCustomPayLink = /^https?:\/\//i.test((org?.config?.suscripcion?.url_renovacion || "").trim());

  const handleEnviarSolicitud = async () => {
    setEnviando(true);
    try {
      const prevSub = getOrgSubscription(org);
      const solicitud = {
        fecha: new Date().toISOString(),
        plan: selPlan,
        plan_nombre: meta.nombre,
        periodo,
        monto: total,
        nota: nota.trim(),
        usuario: usuario?.name || "Usuario",
        email: usuario?.email || "",
        estado: "pendiente"
      };
      const updatedOrg = {
        ...org,
        config: {
          ...(org.config || {}),
          suscripcion: {
            ...prevSub,
            solicitud_renovacion: solicitud
          }
        }
      };
      if (setDb) {
        setDb(d => ({
          ...d,
          organizacion: (d.organizacion || []).map(o => o.id === org.id ? updatedOrg : o)
        }));
      }
      if (guardarEnSupa) {
        await guardarEnSupa("organizacion", updatedOrg);
      }
      toast.success("Solicitud de renovación enviada. El administrador activará tu cuenta al confirmar.");
      setNota("");
      onClose?.();
    } catch (e) {
      toast.error("No se pudo enviar la solicitud: " + e.message);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Renovar Suscripción" width={540} zIndex={98000}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ fontSize: 12.5, color: T.whiteDim, lineHeight: 1.5 }}>
          Organización: <strong style={{ color: T.white }}>{org.nombre}</strong>. Elige el plan y ciclo de facturación para renovar o reactivar tu acceso.
        </div>

        {/* SELECTOR DE CICLO */}
        <div style={{ display: "inline-flex", background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6, padding: 3, alignSelf: "flex-start" }}>
          {[
            { id: "mensual", label: "Mensual" },
            { id: "anual", label: "Anual (15% desc.)" }
          ].map(c => (
            <button
              key={c.id}
              type="button"
              onClick={() => setPeriodo(c.id)}
              style={{
                padding: "5px 12px", fontSize: 12, fontWeight: 600, borderRadius: 4, border: "none", cursor: "pointer",
                background: periodo === c.id ? T.teal : "transparent",
                color: periodo === c.id ? T.btnText : T.whiteDim
              }}
            >
              {c.label}
            </button>
          ))}
        </div>

        {/* PLANES */}
        <div className="crm-grid-3-mobile-1" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
          {["estandar", "premium", "business"].map(pid => {
            const p = PLAN_META[pid];
            const active = selPlan === pid;
            const precioDisplay = periodo === "anual" ? Math.round(p.precio * 0.85) : p.precio;
            return (
              <div
                key={pid}
                onClick={() => setSelPlan(pid)}
                style={{
                  cursor: "pointer",
                  padding: "12px 14px",
                  borderRadius: 8,
                  border: active ? `2px solid ${T.teal}` : `1px solid ${T.border}`,
                  background: active ? T.bg1 : T.bg0,
                  display: "flex",
                  flexDirection: "column",
                  gap: 4
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".04em", color: active ? T.white : T.whiteDim }}>{p.nombre}</div>
                <div style={{ fontSize: 20, fontWeight: 800, color: T.white, fontVariantNumeric: "tabular-nums" }}>
                  ${precioDisplay}<span style={{ fontSize: 11, fontWeight: 500, color: T.whiteDim }}>/mes</span>
                </div>
                <div style={{ fontSize: 11, color: T.whiteDim }}>
                  {pid === "business" ? "Todo ilimitado" : pid === "premium" ? "20 usuarios · IA" : "10 usuarios"}
                </div>
              </div>
            );
          })}
        </div>

        {/* RESUMEN */}
        <div style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8, padding: "10px 14px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: T.white }}>Plan {meta.nombre} · {periodo === "anual" ? "Facturación anual" : "Facturación mensual"}</div>
            <div style={{ fontSize: 11, color: T.whiteDim }}>Activación inmediata al confirmar pago</div>
          </div>
          <div style={{ fontSize: 18, fontWeight: 800, color: T.white, fontVariantNumeric: "tabular-nums" }}>${total} USD</div>
        </div>

        <div>
          <label style={{ fontSize: 11, fontWeight: 600, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".04em", display: "block", marginBottom: 5 }}>
            Referencia de pago o comentario (opcional)
          </label>
          <Inp value={nota} onChange={e => setNota(e.target.value)} placeholder="Ej. Transferencia #481920 o solicitar factura" />
        </div>

        <div style={{ display: "flex", gap: 8, paddingTop: 10, borderTop: `1px solid ${T.border}`, flexWrap: "wrap", justifyContent: "flex-end" }}>
          <Btn variant="secundario" size="sm" onClick={() => window.open(externalUrl, "_blank", "noopener,noreferrer")}>
            <Ico k="link" size={13} /> {hasCustomPayLink ? "Ir al enlace de pago" : "Renovar por WhatsApp"}
          </Btn>
          <Btn variant="primario" size="sm" onClick={handleEnviarSolicitud} disabled={enviando}>
            {enviando ? "Enviando..." : "Enviar solicitud de renovación"}
          </Btn>
        </div>
      </div>
    </Modal>
  );
}

export function SubscriptionBanner({ org, access, isOwnerAuditing, onOpenRenewal, onPreviewLock, onReturnOwner, isPreview = false }) {
  const isTrial = access?.sub?.modo === "prueba";
  const dismissStorageKey = org?.id ? `crm_banner_dismissed_${org.id}` : "";
  const bannerSignature = `${org?.id || ""}|${access?.sub?.modo || ""}|${access?.sub?.banner_version || 0}|${access?.textoBanner || ""}`;

  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (isPreview || !access?.mostrarBanner) {
      setDismissed(false);
      return;
    }
    // Si es período de PRUEBA: debe mostrarse SIEMPRE que el usuario entre al sistema
    // (solo se oculta en memoria durante la visita actual si pulsa la X).
    if (isTrial) {
      setDismissed(false);
      return;
    }
    // Si ya es SUSCRIPCIÓN (o ilimitada): respetar si el usuario ya cerró este aviso
    try {
      const savedSig = dismissStorageKey ? localStorage.getItem(dismissStorageKey) : "";
      setDismissed(Boolean(savedSig && savedSig === bannerSignature));
    } catch (_) {
      setDismissed(false);
    }
  }, [bannerSignature, access?.mostrarBanner, isTrial, isPreview, dismissStorageKey]);

  if (!org || !access) return null;

  const handleDismiss = () => {
    if (isPreview) return;
    setDismissed(true);
    if (!isTrial && dismissStorageKey) {
      try { localStorage.setItem(dismissStorageKey, bannerSignature); } catch (_) {}
    }
  };

  // Si es el dueño auditando una organización que está bloqueada o en aviso
  if (isOwnerAuditing && access.bloqueada) {
    return (
      <div style={{
        padding: "8px 20px",
        background: "#111111",
        color: "#FFFFFF",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        fontSize: 12,
        flexShrink: 0,
        borderBottom: "1px solid #27272A"
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          <span style={{ background: "#DC2626", color: "#FFFFFF", fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 4, letterSpacing: ".04em", flexShrink: 0 }}>
            BLOQUEADA PARA CLIENTES
          </span>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            Estás auditando <strong>{org.nombre}</strong> como propietario. Sus usuarios ven la pantalla de bloqueo ({access.badgeTexto}).
          </span>
        </div>
        <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
          <button
            type="button"
            onClick={onPreviewLock}
            style={{ background: "rgba(255,255,255,0.12)", color: "#FFFFFF", border: "1px solid rgba(255,255,255,0.25)", borderRadius: 5, padding: "4px 10px", fontSize: 11.5, fontWeight: 600, cursor: "pointer" }}
          >
            Ver pantalla de bloqueo
          </button>
          <button
            type="button"
            onClick={onReturnOwner}
            style={{ background: "#FFFFFF", color: "#111111", border: "none", borderRadius: 5, padding: "4px 10px", fontSize: 11.5, fontWeight: 700, cursor: "pointer" }}
          >
            Volver a Ensing Principal
          </button>
        </div>
      </div>
    );
  }

  if (!access.mostrarBanner || dismissed) {
    if (isOwnerAuditing && !isPreview) {
      return (
        <div style={{
          padding: "6px 20px",
          background: "#111111",
          color: "#FFFFFF",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          fontSize: 12,
          flexShrink: 0,
          borderBottom: "1px solid #27272A"
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <span style={{ background: "#27272A", color: "#FFFFFF", fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 4, letterSpacing: ".04em" }}>
              MODO AUDITORÍA
            </span>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              Auditando <strong>{org.nombre}</strong> ({access.badgeTexto}{!access.mostrarBanner ? " · Aviso oculto para clientes" : ""})
            </span>
          </div>
          <button
            type="button"
            onClick={onReturnOwner}
            style={{ background: "#FFFFFF", color: "#111111", border: "none", borderRadius: 5, padding: "4px 10px", fontSize: 11.5, fontWeight: 700, cursor: "pointer", flexShrink: 0 }}
          >
            Salir de auditoría
          </button>
        </div>
      );
    }
    return null;
  }

  const isCritical = access.urgencia === "critica";
  const isHigh = access.urgencia === "alta";
  const pillBg = isCritical ? "#B91C1C" : isHigh ? "#B45309" : "#111111";
  const barBg = isCritical ? "#FEF2F2" : isHigh ? "#FFFBEB" : "#F8FAFC";
  const barBorder = isCritical ? "#FECACA" : isHigh ? "#FDE68A" : T.border;
  const textColor = isCritical ? "#7F1D1D" : isHigh ? "#78350F" : "#111827";

  return (
    <div style={{
      padding: "8px 14px",
      background: barBg,
      borderBottom: `1px solid ${barBorder}`,
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      flexWrap: "wrap",
      gap: "8px 12px",
      fontSize: 12,
      color: textColor,
      flexShrink: 0
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flex: "1 1 220px", flexWrap: "wrap" }}>
        <span style={{
          background: pillBg,
          color: "#FFFFFF",
          fontSize: 10,
          fontWeight: 700,
          padding: "2px 8px",
          borderRadius: 4,
          letterSpacing: ".04em",
          textTransform: "uppercase",
          flexShrink: 0
        }}>
          {access.badgeTexto}
        </span>
        <span style={{ fontWeight: 500, lineHeight: 1.4 }}>{access.textoBanner}</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
        {access.sub.permitir_renovacion && (
          <button
            type="button"
            onClick={onOpenRenewal}
            style={{
              background: "#111111",
              color: "#FFFFFF",
              border: "none",
              borderRadius: 6,
              padding: "5px 12px",
              fontSize: 11.5,
              fontWeight: 600,
              cursor: "pointer",
              whiteSpace: "nowrap"
            }}
          >
            Renovar suscripción
          </button>
        )}
        {isOwnerAuditing && (
          <button
            type="button"
            onClick={onReturnOwner}
            style={{
              background: "transparent",
              color: textColor,
              border: `1px solid ${barBorder}`,
              borderRadius: 6,
              padding: "4px 10px",
              fontSize: 11,
              fontWeight: 600,
              cursor: "pointer"
            }}
          >
            Salir de auditoría
          </button>
        )}
        {!isPreview && (
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Ocultar aviso"
            title={isTrial ? "Ocultar aviso por esta sesión" : "Cerrar aviso"}
            style={{
              width: 24,
              height: 24,
              borderRadius: 5,
              border: "none",
              background: "transparent",
              color: textColor,
              opacity: 0.65,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              padding: 0,
              flexShrink: 0,
              transition: "opacity .15s, background .15s"
            }}
            onMouseEnter={e => { e.currentTarget.style.opacity = "1"; e.currentTarget.style.background = "rgba(0,0,0,0.06)"; }}
            onMouseLeave={e => { e.currentTarget.style.opacity = "0.65"; e.currentTarget.style.background = "transparent"; }}
          >
            <Ico k="x" size={13} />
          </button>
        )}
      </div>
    </div>
  );
}

export function SubscriptionLockScreen({ org, access, usuario, logoUrl, previewMode = false, onClosePreview, onLogout, guardarEnSupa, setDb }) {
  const [showRenewal, setShowRenewal] = useState(false);

  if (!org || !access) return null;

  const titulo =
    access.motivoBloqueo === "desactivada"
      ? "Cuenta temporalmente desactivada"
      : access.motivoBloqueo === "prueba_vencida"
        ? "Tu período de prueba ha finalizado"
        : "Tu suscripción ha vencido";

  const solicitud = access.sub?.solicitud_renovacion;
  const renewalUrl = buildRenewalWhatsappUrl(org, access.planNombre, "Mensual");

  return createPortal(
    <div style={{
      position: "fixed",
      inset: 0,
      zIndex: 95000,
      background: "#F4F5F7",
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      padding: 20,
      color: "#111827"
    }}>
      {previewMode && (
        <div style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          background: "#111111",
          color: "#FFFFFF",
          padding: "10px 20px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          fontSize: 12.5
        }}>
          <span><strong>Vista previa (Modo Dueño):</strong> Así verán el CRM los usuarios de <strong>{org.nombre}</strong> cuando esté bloqueado.</span>
          <button
            type="button"
            onClick={onClosePreview}
            style={{ background: "#FFFFFF", color: "#111111", border: "none", borderRadius: 6, padding: "5px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
          >
            Cerrar vista previa
          </button>
        </div>
      )}

      <div style={{
        width: "100%",
        maxWidth: 500,
        background: "#FFFFFF",
        border: "1px solid #E5E7EB",
        borderRadius: 10,
        padding: "32px 30px",
        boxShadow: "0 12px 32px rgba(0,0,0,0.06)",
        display: "flex",
        flexDirection: "column",
        gap: 18
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingBottom: 16, borderBottom: "1px solid #E5E7EB" }}>
          <img src={logoUrl || "/brand/logo-dark.png"} alt="Ensing CRM" style={{ height: 30, width: "auto", objectFit: "contain" }} />
          <span style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            fontSize: 11,
            fontWeight: 700,
            color: "#B91C1C",
            background: "#FEF2F2",
            border: "1px solid #FECACA",
            borderRadius: 5,
            padding: "3px 9px",
            textTransform: "uppercase",
            letterSpacing: ".04em"
          }}>
            <Ico k="lock" size={12} /> Acceso restringido
          </span>
        </div>

        <div>
          <h2 style={{ margin: "0 0 8px", fontSize: 20, fontWeight: 800, color: "#111111", letterSpacing: "-0.02em" }}>
            {titulo}
          </h2>
          <p style={{ margin: 0, fontSize: 13.5, color: "#4B5563", lineHeight: 1.6 }}>
            {access.textoBloqueo}
          </p>
        </div>

        <div style={{ background: "#F9FAFB", border: "1px solid #E5E7EB", borderRadius: 8, padding: "12px 14px", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, fontSize: 12 }}>
          <div>
            <div style={{ color: "#6B7280", fontSize: 11 }}>Organización</div>
            <div style={{ fontWeight: 700, color: "#111111", marginTop: 2 }}>{org.nombre}</div>
          </div>
          <div>
            <div style={{ color: "#6B7280", fontSize: 11 }}>Plan actual</div>
            <div style={{ fontWeight: 700, color: "#111111", marginTop: 2 }}>{access.planNombre}</div>
          </div>
          {access.sub?.fecha_vencimiento && (
            <div>
              <div style={{ color: "#6B7280", fontSize: 11 }}>Fecha de vencimiento</div>
              <div style={{ fontWeight: 700, color: "#B91C1C", marginTop: 2 }}>{formatFechaES(access.sub.fecha_vencimiento)}</div>
            </div>
          )}
          <div>
            <div style={{ color: "#6B7280", fontSize: 11 }}>Estado de tus datos</div>
            <div style={{ fontWeight: 600, color: "#059669", marginTop: 2 }}>Respaldados e intactos</div>
          </div>
        </div>

        {solicitud?.estado === "pendiente" && (
          <div style={{ background: "#FFFBEB", border: "1px solid #FDE68A", borderRadius: 8, padding: "10px 12px", fontSize: 12, color: "#92400E", lineHeight: 1.5 }}>
            <strong>Solicitud de renovación recibida:</strong> Plan {solicitud.plan_nombre || solicitud.plan} ({solicitud.periodo}) enviada el {new Date(solicitud.fecha).toLocaleDateString("es-EC")}. El administrador reactivará tu acceso en breve.
          </div>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 4 }}>
          {access.sub?.permitir_renovacion && (
            <button
              type="button"
              onClick={() => setShowRenewal(true)}
              style={{
                width: "100%",
                height: 40,
                background: "#111111",
                color: "#FFFFFF",
                border: "none",
                borderRadius: 6,
                fontSize: 13,
                fontWeight: 700,
                cursor: "pointer"
              }}
            >
              Renovar suscripción ahora
            </button>
          )}
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              onClick={() => window.open(renewalUrl, "_blank", "noopener,noreferrer")}
              style={{
                flex: 1,
                height: 36,
                background: "#FFFFFF",
                color: "#111111",
                border: "1px solid #D1D5DB",
                borderRadius: 6,
                fontSize: 12.5,
                fontWeight: 600,
                cursor: "pointer"
              }}
            >
              Contactar soporte
            </button>
            {!previewMode && onLogout && (
              <button
                type="button"
                onClick={onLogout}
                style={{
                  height: 36,
                  padding: "0 14px",
                  background: "#FFFFFF",
                  color: "#6B7280",
                  border: "1px solid #D1D5DB",
                  borderRadius: 6,
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: "pointer"
                }}
              >
                Cerrar sesión
              </button>
            )}
          </div>
        </div>
      </div>

      <RenewalModal
        open={showRenewal}
        onClose={() => setShowRenewal(false)}
        org={org}
        usuario={usuario}
        guardarEnSupa={guardarEnSupa}
        setDb={setDb}
      />
    </div>,
    document.body
  );
}

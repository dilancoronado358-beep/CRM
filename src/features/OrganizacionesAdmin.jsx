import { useState } from "react";
import { T } from "../theme";
import { Btn, Inp, Campo, Modal, Ico } from "../components/ui";
import {
  OWNER_ORG_ID,
  PLANTILLAS_MENSAJE,
  DEFAULT_SUSCRIPCION,
  addDaysISO,
  evaluateOrgAccess,
  getOrgSubscription,
  formatFechaES
} from "../utils/suscripcion";
import { SubscriptionBanner, SubscriptionLockScreen } from "../components/SubscriptionGuard";
import { sileo } from "../utils/sileo";

function ToggleSwitch({ checked, onChange, disabled = false, label }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      title={label}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        background: "transparent",
        border: "none",
        outline: "none",
        padding: 0,
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.45 : 1
      }}
    >
      <span style={{
        width: 36,
        height: 20,
        borderRadius: 99,
        background: checked ? T.teal : "#D1D5DB",
        position: "relative",
        transition: "background .15s ease",
        display: "inline-block",
        flexShrink: 0
      }}>
        <span style={{
          width: 14,
          height: 14,
          borderRadius: "50%",
          background: "#FFFFFF",
          position: "absolute",
          top: 3,
          left: checked ? 19 : 3,
          transition: "left .15s ease",
          boxShadow: "0 1px 2px rgba(0,0,0,0.2)"
        }} />
      </span>
      {label && <span style={{ fontSize: 12, fontWeight: 600, color: T.white }}>{label}</span>}
    </button>
  );
}

export function OrganizacionesAdmin({
  db,
  setDb,
  guardarEnSupa,
  onOpenNuevaOrg,
  onAuditarOrg,
  onSwitchOrg,
  onEliminarOrg,
  onCambiarPlan,
  sqlMigration
}) {
  const orgs = db.organizacion || [];
  const [editOrg, setEditOrg] = useState(null);
  const [formSub, setFormSub] = useState({ ...DEFAULT_SUSCRIPCION });
  const [formPlan, setFormPlan] = useState("estandar");
  const [guardando, setGuardando] = useState(false);
  const [previewLock, setPreviewLock] = useState(false);

  const persistOrgUpdate = async (org, nextSub, nextPlan = null, toastMsg = "Configuración guardada") => {
    const planFinal = nextPlan || org.plan || org.config?.plan || "estandar";
    const updated = {
      ...org,
      plan: planFinal,
      config: {
        ...(org.config || {}),
        plan: planFinal,
        suscripcion: nextSub
      }
    };
    setDb(prev => ({
      ...prev,
      organizacion: (prev.organizacion || []).map(o => o.id === org.id ? updated : o)
    }));
    const { error } = await guardarEnSupa("organizacion", updated);
    if (error) {
      sileo.error("Error guardando: " + error.message);
      return false;
    }
    window.emitCrmSync?.("crm_org_updated", { org: updated });
    if (toastMsg) sileo.success(toastMsg);
    return true;
  };

  const openConfigModal = (org) => {
    setEditOrg(org);
    setFormSub(getOrgSubscription(org));
    setFormPlan(org.plan || org.config?.plan || "estandar");
  };

  const handleToggleAcceso = async (org, nextActivo) => {
    if (org.id === OWNER_ORG_ID) return;
    const sub = getOrgSubscription(org);
    await persistOrgUpdate(
      org,
      { ...sub, activo: nextActivo },
      null,
      nextActivo ? `Acceso activado para ${org.nombre}` : `Acceso bloqueado para ${org.nombre}`
    );
  };

  const handleToggleBanner = async (org, nextBanner) => {
    if (org.id === OWNER_ORG_ID) return;
    const sub = getOrgSubscription(org);
    await persistOrgUpdate(
      org,
      {
        ...sub,
        mostrar_banner: nextBanner,
        banner_version: nextBanner ? Date.now() : (sub.banner_version || 1)
      },
      null,
      nextBanner ? `Aviso activado en ${org.nombre}` : `Aviso ocultado en ${org.nombre}`
    );
  };

  const handleRenovarRapido = async (org, dias = 30) => {
    if (org.id === OWNER_ORG_ID) return;
    const sub = getOrgSubscription(org);
    const ev = evaluateOrgAccess(org);
    const baseFecha = (ev.diasRestantes !== null && ev.diasRestantes > 0) ? sub.fecha_vencimiento : "";
    const nuevaFecha = addDaysISO(dias, baseFecha);
    const planSolicitado = sub.solicitud_renovacion?.estado === "pendiente" ? sub.solicitud_renovacion.plan : null;

    const nextSub = {
      ...sub,
      activo: true,
      modo: "suscripcion",
      mostrar_banner: false,
      fecha_vencimiento: nuevaFecha,
      bloquear_al_vencer: true,
      solicitud_renovacion: sub.solicitud_renovacion
        ? { ...sub.solicitud_renovacion, estado: "aprobada", aprobada_el: new Date().toISOString() }
        : null
    };
    const ok = await persistOrgUpdate(
      org,
      nextSub,
      planSolicitado || undefined,
      `${org.nombre} renovada hasta el ${formatFechaES(nuevaFecha)}`
    );
    if (ok && editOrg?.id === org.id) {
      setFormSub(nextSub);
      if (planSolicitado) setFormPlan(planSolicitado);
    }
  };

  const handleGuardarModal = async () => {
    if (!editOrg) return;
    setGuardando(true);
    try {
      const nextSub = {
        ...formSub,
        banner_version: formSub.mostrar_banner ? Date.now() : (formSub.banner_version || 1)
      };
      const ok = await persistOrgUpdate(editOrg, nextSub, formPlan, `Licencia y avisos actualizados para ${editOrg.nombre}`);
      if (ok) setEditOrg(null);
    } finally {
      setGuardando(false);
    }
  };

  const applyPreset = (type) => {
    if (type === "trial7") {
      setFormSub(s => ({
        ...s,
        activo: true,
        modo: "prueba",
        fecha_vencimiento: addDaysISO(7),
        bloquear_al_vencer: true,
        mostrar_banner: true,
        plantilla: "prueba",
        mensaje_banner: PLANTILLAS_MENSAJE.prueba.texto
      }));
    } else if (type === "trial14") {
      setFormSub(s => ({
        ...s,
        activo: true,
        modo: "prueba",
        fecha_vencimiento: addDaysISO(14),
        bloquear_al_vencer: true,
        mostrar_banner: true,
        plantilla: "prueba",
        mensaje_banner: PLANTILLAS_MENSAJE.prueba.texto
      }));
    } else if (type === "sub30") {
      setFormSub(s => ({
        ...s,
        activo: true,
        modo: "suscripcion",
        mostrar_banner: false,
        fecha_vencimiento: addDaysISO(30),
        bloquear_al_vencer: true
      }));
    } else if (type === "sub90") {
      setFormSub(s => ({
        ...s,
        activo: true,
        modo: "suscripcion",
        mostrar_banner: false,
        fecha_vencimiento: addDaysISO(90),
        bloquear_al_vencer: true
      }));
    } else if (type === "sub365") {
      setFormSub(s => ({
        ...s,
        activo: true,
        modo: "suscripcion",
        mostrar_banner: false,
        fecha_vencimiento: addDaysISO(365),
        bloquear_al_vencer: true
      }));
    } else if (type === "tomorrow") {
      setFormSub(s => ({
        ...s,
        activo: true,
        modo: "suscripcion",
        fecha_vencimiento: addDaysISO(1),
        bloquear_al_vencer: true,
        mostrar_banner: true,
        plantilla: "manana",
        mensaje_banner: PLANTILLAS_MENSAJE.manana.texto
      }));
    } else if (type === "expireNow") {
      setFormSub(s => ({
        ...s,
        activo: true,
        modo: s.modo === "ilimitada" ? "prueba" : s.modo,
        fecha_vencimiento: addDaysISO(-1),
        bloquear_al_vencer: true
      }));
    }
  };

  // KPIs
  const evaluations = orgs.map(o => ({ org: o, ev: evaluateOrgAccess(o) }));
  const totalOrgs = orgs.length;
  const activasCount = evaluations.filter(x => !x.ev.bloqueada).length;
  const enPruebaOPorVencer = evaluations.filter(x => !x.ev.isOwnerOrg && !x.ev.bloqueada && (x.ev.sub.modo === "prueba" || (x.ev.diasRestantes !== null && x.ev.diasRestantes <= 5))).length;
  const bloqueadasCount = evaluations.filter(x => x.ev.bloqueada).length;
  const solicitudesPendientes = evaluations.filter(x => x.ev.sub.solicitud_renovacion?.estado === "pendiente").length;

  // Vista previa en vivo del modal
  const previewOrgObj = editOrg ? {
    ...editOrg,
    plan: formPlan,
    config: { ...(editOrg.config || {}), plan: formPlan, suscripcion: formSub }
  } : null;
  const previewEval = previewOrgObj ? evaluateOrgAccess(previewOrgObj) : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* HEADER + KPIs */}
      <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, padding: "20px 22px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, paddingBottom: 16, borderBottom: `1px solid ${T.border}`, marginBottom: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 36, height: 36, borderRadius: 8, background: T.teal, color: T.btnText, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Ico k="grid" size={17} />
            </div>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700, color: T.white, letterSpacing: "-0.01em" }}>Panel de Organizaciones, Licencias y Avisos</div>
              <div style={{ fontSize: 12, color: T.whiteDim }}>Control central de días de prueba, vencimientos, bloqueos automáticos, avisos y renovaciones</div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {sqlMigration && (
              <Btn variant="secundario" size="sm" onClick={() => { navigator.clipboard?.writeText(sqlMigration); sileo.success("Script SQL copiado."); }}>
                SQL Multi-Tenant
              </Btn>
            )}
            <Btn variant="primario" size="sm" onClick={onOpenNuevaOrg}>
              <Ico k="plus" size={13} /> Nueva Organización
            </Btn>
          </div>
        </div>

        <div className="crm-grid-4-mobile-2" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 10 }}>
          {[
            { label: "Total Organizaciones", val: totalOrgs, note: "Tenants registrados" },
            { label: "Activas", val: activasCount, note: "Con acceso habilitado" },
            { label: "Prueba / Por vencer", val: enPruebaOPorVencer, note: "Trial o ≤ 5 días" },
            { label: "Bloqueadas / Solicitudes", val: `${bloqueadasCount}${solicitudesPendientes > 0 ? ` · ${solicitudesPendientes} sol.` : ""}`, note: solicitudesPendientes > 0 ? "Renovaciones pendientes" : "Suspendidas o vencidas" }
          ].map((k, idx) => (
            <div key={idx} style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8, padding: "12px 14px" }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".04em" }}>{k.label}</div>
              <div style={{ fontSize: 22, fontWeight: 800, color: T.white, marginTop: 4, fontVariantNumeric: "tabular-nums" }}>{k.val}</div>
              <div style={{ fontSize: 11, color: T.whiteDim, marginTop: 2 }}>{k.note}</div>
            </div>
          ))}
        </div>
      </div>

      {/* TABLA DE ORGANIZACIONES */}
      <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, overflow: "hidden" }}>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
            <thead>
              <tr style={{ background: T.bg0, borderBottom: `1px solid ${T.border}` }}>
                {["Organización", "Plan", "Licencia / Vencimiento", "Aviso / Mensaje", "Acceso", "Acciones"].map(col => (
                  <th key={col} style={{ textAlign: "left", padding: "11px 14px", fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".04em", whiteSpace: "nowrap" }}>
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {evaluations.map(({ org, ev }) => {
                const isOwner = ev.isOwnerOrg;
                const usersCount = (db.usuariosApp || []).filter(u => u.org_id === org.id).length;
                const solicitud = ev.sub.solicitud_renovacion?.estado === "pendiente" ? ev.sub.solicitud_renovacion : null;

                const badgeColors = isOwner
                  ? { bg: "#111111", color: "#FFFFFF" }
                  : ev.bloqueada
                    ? { bg: "#FEF2F2", color: "#B91C1C", border: "#FECACA" }
                    : ev.urgencia === "critica"
                      ? { bg: "#FEF2F2", color: "#B91C1C", border: "#FECACA" }
                      : ev.urgencia === "alta" || ev.sub.modo === "prueba"
                        ? { bg: "#FFFBEB", color: "#B45309", border: "#FDE68A" }
                        : { bg: "#ECFDF5", color: "#047857", border: "#A7F3D0" };

                return (
                  <tr key={org.id} style={{ borderBottom: `1px solid ${T.border}` }}>
                    {/* ORGANIZACIÓN */}
                    <td style={{ padding: "12px 14px", minWidth: 190 }}>
                      <div style={{ fontWeight: 700, color: T.white, fontSize: 13 }}>{org.nombre}</div>
                      <div style={{ fontSize: 11, color: T.whiteDim, marginTop: 2 }}>
                        {org.slug || "org"} · {usersCount} usuario{usersCount === 1 ? "" : "s"}
                      </div>
                      {solicitud && (
                        <div style={{ marginTop: 5, display: "inline-flex", alignItems: "center", gap: 5, background: "#FFFBEB", border: "1px solid #FDE68A", color: "#92400E", borderRadius: 4, padding: "2px 7px", fontSize: 10.5, fontWeight: 700 }}>
                          Renovación solicitada: {solicitud.plan_nombre || solicitud.plan}
                        </div>
                      )}
                    </td>

                    {/* PLAN */}
                    <td style={{ padding: "12px 14px" }}>
                      <select
                        value={isOwner ? "business" : (org.plan || org.config?.plan || "estandar")}
                        onChange={e => onCambiarPlan(org.id, e.target.value)}
                        disabled={isOwner}
                        style={{
                          background: T.bg0,
                          color: T.white,
                          border: `1px solid ${T.border}`,
                          borderRadius: 6,
                          padding: "5px 8px",
                          fontSize: 11.5,
                          fontWeight: 600,
                          cursor: isOwner ? "not-allowed" : "pointer"
                        }}
                      >
                        <option value="estandar">Estándar ($79)</option>
                        <option value="premium">Premium ($200)</option>
                        <option value="business">Business ($375)</option>
                      </select>
                    </td>

                    {/* LICENCIA Y VENCIMIENTO */}
                    <td style={{ padding: "12px 14px", minWidth: 160 }}>
                      <span style={{
                        display: "inline-block",
                        fontSize: 11,
                        fontWeight: 700,
                        padding: "3px 8px",
                        borderRadius: 5,
                        background: badgeColors.bg,
                        color: badgeColors.color,
                        border: badgeColors.border ? `1px solid ${badgeColors.border}` : "none"
                      }}>
                        {ev.badgeTexto}
                      </span>
                      {!isOwner && (
                        <div style={{ fontSize: 11, color: T.whiteDim, marginTop: 4 }}>
                          {ev.sub.modo === "ilimitada"
                            ? "Sin vencimiento"
                            : ev.sub.fecha_vencimiento
                              ? `Vence: ${formatFechaES(ev.sub.fecha_vencimiento)}${ev.sub.bloquear_al_vencer ? " · Auto-bloqueo" : ""}`
                              : "Sin fecha asignada"}
                        </div>
                      )}
                    </td>

                    {/* AVISO / MENSAJE */}
                    <td style={{ padding: "12px 14px", maxWidth: 240 }}>
                      {isOwner ? (
                        <span style={{ fontSize: 11.5, color: T.whiteDim }}>Cuenta del propietario</span>
                      ) : (
                        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                          <ToggleSwitch
                            checked={ev.sub.mostrar_banner}
                            onChange={v => handleToggleBanner(org, v)}
                            label={ev.sub.mostrar_banner ? "Aviso visible" : "Aviso oculto"}
                          />
                          <div style={{ fontSize: 11, color: T.whiteDim, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 220 }} title={ev.mostrarBanner ? ev.textoBanner : "Sin aviso activo"}>
                            {ev.mostrarBanner ? ev.textoBanner : "Sin aviso activo"}
                          </div>
                        </div>
                      )}
                    </td>

                    {/* ACTIVADOR / DESACTIVADOR DE ACCESO */}
                    <td style={{ padding: "12px 14px", whiteSpace: "nowrap" }}>
                      {isOwner ? (
                        <span style={{ fontSize: 11.5, fontWeight: 700, color: "#047857" }}>Siempre activo</span>
                      ) : (
                        <ToggleSwitch
                          checked={ev.sub.activo !== false}
                          onChange={v => handleToggleAcceso(org, v)}
                          label={ev.sub.activo !== false ? "Activo" : "Desactivado"}
                        />
                      )}
                    </td>

                    {/* ACCIONES */}
                    <td style={{ padding: "12px 14px", whiteSpace: "nowrap" }}>
                      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                        {!isOwner && (
                          <>
                            <Btn variant="primario" size="sm" onClick={() => openConfigModal(org)} style={{ padding: "5px 10px", fontSize: 11.5 }}>
                              Licencia y Avisos
                            </Btn>
                            <Btn variant="secundario" size="sm" onClick={() => handleRenovarRapido(org, 30)} style={{ padding: "5px 9px", fontSize: 11.5 }} title="Reactivar y extender +30 días">
                              {solicitud ? "Aprobar +30d" : "+30d"}
                            </Btn>
                          </>
                        )}
                        <Btn variant="secundario" size="sm" onClick={() => onAuditarOrg(org)} style={{ padding: "5px 8px" }} title="Ver colaboradores">
                          <Ico k="users" size={13} />
                        </Btn>
                        <Btn
                          variant="secundario"
                          size="sm"
                          onClick={() => {
                            if (db.usuario?.id && db.usuario?.org_id === OWNER_ORG_ID) {
                              localStorage.setItem("crm_owner_id", db.usuario.id);
                            }
                            onSwitchOrg(org.id);
                          }}
                          style={{ padding: "5px 8px", color: org.id === db.usuario?.org_id ? "#047857" : T.white }}
                          title={org.id === db.usuario?.org_id ? "Organización actual" : "Entrar a auditar esta organización"}
                        >
                          <Ico k={org.id === db.usuario?.org_id ? "check" : "lightning"} size={13} />
                        </Btn>
                        {!isOwner && (
                          <Btn variant="secundario" size="sm" onClick={() => onEliminarOrg(org.id, org.nombre)} style={{ padding: "5px 8px", color: T.red }} title="Eliminar organización">
                            <Ico k="trash" size={13} />
                          </Btn>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {orgs.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ padding: 32, textAlign: "center", color: T.whiteDim }}>
                    No hay organizaciones registradas.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL CONTROL COMPLETO DE LICENCIA, PRUEBA Y MENSAJES */}
      {editOrg && (
        <Modal
          open
          onClose={() => setEditOrg(null)}
          title={`Licencia, Días de Prueba y Avisos — ${editOrg.nombre}`}
          width={860}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {/* SOLICITUD DE RENOVACIÓN PENDIENTE */}
            {formSub.solicitud_renovacion?.estado === "pendiente" && (
              <div style={{ background: "#FFFBEB", border: "1px solid #FDE68A", borderRadius: 8, padding: "12px 14px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
                <div style={{ fontSize: 12, color: "#78350F", lineHeight: 1.45 }}>
                  <strong>Solicitud de renovación pendiente:</strong> {formSub.solicitud_renovacion.usuario} ({formSub.solicitud_renovacion.email}) solicitó el plan <strong>{formSub.solicitud_renovacion.plan_nombre || formSub.solicitud_renovacion.plan}</strong> ({formSub.solicitud_renovacion.periodo} · ${formSub.solicitud_renovacion.monto} USD).
                  {formSub.solicitud_renovacion.nota ? ` Nota: "${formSub.solicitud_renovacion.nota}"` : ""}
                </div>
                <Btn variant="primario" size="sm" onClick={() => handleRenovarRapido(editOrg, formSub.solicitud_renovacion.periodo === "anual" ? 365 : 30)} style={{ flexShrink: 0 }}>
                  Aprobar y Activar
                </Btn>
              </div>
            )}

            <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1.15fr", gap: 18, alignItems: "start" }}>
              {/* COLUMNA IZQUIERDA: ACTIVADORES, PLAN Y TIEMPO */}
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8, padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: T.white, textTransform: "uppercase", letterSpacing: ".04em" }}>
                    Activadores de Control
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <div style={{ fontSize: 12.5, fontWeight: 600, color: T.white }}>Acceso al CRM</div>
                      <div style={{ fontSize: 11, color: T.whiteDim }}>Apágalo para bloquear esta organización al instante</div>
                    </div>
                    <ToggleSwitch checked={formSub.activo !== false} onChange={v => setFormSub(s => ({ ...s, activo: v }))} />
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
                    <div>
                      <div style={{ fontSize: 12.5, fontWeight: 600, color: T.white }}>Auto-bloqueo al vencer</div>
                      <div style={{ fontSize: 11, color: T.whiteDim }}>Bloquea automáticamente al pasar la fecha límite</div>
                    </div>
                    <ToggleSwitch checked={formSub.bloquear_al_vencer !== false} onChange={v => setFormSub(s => ({ ...s, bloquear_al_vencer: v }))} />
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
                    <div>
                      <div style={{ fontSize: 12.5, fontWeight: 600, color: T.white }}>Mostrar banner de aviso</div>
                      <div style={{ fontSize: 11, color: T.whiteDim }}>Muestra el mensaje en la parte superior del CRM</div>
                    </div>
                    <ToggleSwitch checked={Boolean(formSub.mostrar_banner)} onChange={v => setFormSub(s => ({ ...s, mostrar_banner: v }))} />
                  </div>
                </div>

                <div style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8, padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: T.white, textTransform: "uppercase", letterSpacing: ".04em" }}>
                    Tipo de Licencia y Fecha Límite
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
                    {[
                      { id: "prueba", label: "Prueba" },
                      { id: "suscripcion", label: "Suscripción" },
                      { id: "ilimitada", label: "Ilimitada" }
                    ].map(m => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setFormSub(s => ({
                          ...s,
                          modo: m.id,
                          mostrar_banner: m.id === "prueba" ? true : false
                        }))}
                        style={{
                          padding: "7px 8px",
                          fontSize: 12,
                          fontWeight: 600,
                          borderRadius: 6,
                          cursor: "pointer",
                          border: `1px solid ${formSub.modo === m.id ? T.teal : T.border}`,
                          background: formSub.modo === m.id ? T.teal : T.bg1,
                          color: formSub.modo === m.id ? T.btnText : T.white
                        }}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    <Campo label="Plan asignado">
                      <select
                        value={formPlan}
                        onChange={e => setFormPlan(e.target.value)}
                        style={{ width: "100%", height: 34, background: T.bg1, color: T.white, border: `1px solid ${T.border}`, borderRadius: 6, padding: "0 10px", fontSize: 12.5 }}
                      >
                        <option value="estandar">Estándar ($79/mes)</option>
                        <option value="premium">Premium ($200/mes)</option>
                        <option value="business">Business ($375/mes)</option>
                      </select>
                    </Campo>
                    <Campo label="Avisar desde (días antes)">
                      <Inp
                        type="number"
                        min={0}
                        max={60}
                        value={formSub.dias_aviso}
                        onChange={e => setFormSub(s => ({ ...s, dias_aviso: Math.max(0, Number(e.target.value) || 0) }))}
                        style={{ height: 34 }}
                      />
                    </Campo>
                  </div>

                  {formSub.modo !== "ilimitada" && (
                    <>
                      <Campo label="Fecha de vencimiento">
                        <Inp
                          type="date"
                          value={formSub.fecha_vencimiento || ""}
                          onChange={e => setFormSub(s => ({ ...s, fecha_vencimiento: e.target.value }))}
                          style={{ height: 34 }}
                        />
                      </Campo>

                      <div>
                        <div style={{ fontSize: 11, fontWeight: 600, color: T.whiteDim, marginBottom: 6 }}>Accesos rápidos de tiempo</div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                          {[
                            { id: "trial7", label: "+7d prueba" },
                            { id: "trial14", label: "+14d prueba" },
                            { id: "sub30", label: "+30 días" },
                            { id: "sub90", label: "+90 días" },
                            { id: "sub365", label: "+1 año" },
                            { id: "tomorrow", label: "Vence mañana" },
                            { id: "expireNow", label: "Vencer ahora", danger: true }
                          ].map(btn => (
                            <button
                              key={btn.id}
                              type="button"
                              onClick={() => applyPreset(btn.id)}
                              style={{
                                padding: "4px 9px",
                                fontSize: 11,
                                fontWeight: 600,
                                borderRadius: 5,
                                cursor: "pointer",
                                background: btn.danger ? "#FEF2F2" : T.bg1,
                                color: btn.danger ? "#B91C1C" : T.white,
                                border: `1px solid ${btn.danger ? "#FECACA" : T.border}`
                              }}
                            >
                              {btn.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* COLUMNA DERECHA: MENSAJES Y RENOVACIÓN */}
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8, padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div style={{ fontSize: 11.5, fontWeight: 700, color: T.white, textTransform: "uppercase", letterSpacing: ".04em" }}>
                      Mensajes Personalizados
                    </div>
                    <div style={{ display: "flex", gap: 4 }}>
                      {["prueba", "manana", "recordatorio"].map(pid => (
                        <button
                          key={pid}
                          type="button"
                          onClick={() => setFormSub(s => ({ ...s, plantilla: pid, mostrar_banner: true, mensaje_banner: PLANTILLAS_MENSAJE[pid].texto }))}
                          style={{
                            padding: "3px 8px",
                            fontSize: 10.5,
                            fontWeight: 600,
                            borderRadius: 4,
                            cursor: "pointer",
                            background: T.bg1,
                            color: T.white,
                            border: `1px solid ${T.border}`
                          }}
                        >
                          {PLANTILLAS_MENSAJE[pid].label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label style={{ fontSize: 11, fontWeight: 600, color: T.whiteDim, display: "block", marginBottom: 4 }}>
                      Mensaje del banner superior (variables: <code>{"{dias}"}</code>, <code>{"{fecha}"}</code>, <code>{"{plan}"}</code>, <code>{"{empresa}"}</code>)
                    </label>
                    <textarea
                      rows={3}
                      value={formSub.mensaje_banner || ""}
                      onChange={e => setFormSub(s => ({ ...s, mensaje_banner: e.target.value, plantilla: "personalizado" }))}
                      placeholder="Déjalo vacío para texto automático según los días restantes, o escribe tu aviso personalizado..."
                      style={{
                        width: "100%",
                        background: T.bg1,
                        color: T.white,
                        border: `1px solid ${T.border}`,
                        borderRadius: 6,
                        padding: "8px 10px",
                        fontSize: 12.5,
                        fontFamily: "inherit",
                        resize: "vertical",
                        boxSizing: "border-box"
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ fontSize: 11, fontWeight: 600, color: T.whiteDim, display: "block", marginBottom: 4 }}>
                      Mensaje cuando la cuenta esté bloqueada o vencida
                    </label>
                    <textarea
                      rows={2}
                      value={formSub.mensaje_bloqueo || ""}
                      onChange={e => setFormSub(s => ({ ...s, mensaje_bloqueo: e.target.value }))}
                      style={{
                        width: "100%",
                        background: T.bg1,
                        color: T.white,
                        border: `1px solid ${T.border}`,
                        borderRadius: 6,
                        padding: "8px 10px",
                        fontSize: 12.5,
                        fontFamily: "inherit",
                        resize: "vertical",
                        boxSizing: "border-box"
                      }}
                    />
                  </div>
                </div>

                <div style={{ background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8, padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <div style={{ fontSize: 12.5, fontWeight: 600, color: T.white }}>Permitir botón de renovación</div>
                      <div style={{ fontSize: 11, color: T.whiteDim }}>Habilita «Renovar suscripción» en el banner y pantalla bloqueada</div>
                    </div>
                    <ToggleSwitch checked={formSub.permitir_renovacion !== false} onChange={v => setFormSub(s => ({ ...s, permitir_renovacion: v }))} />
                  </div>
                  <Campo label="Enlace de pago o número WhatsApp para renovar (opcional)">
                    <Inp
                      value={formSub.url_renovacion || ""}
                      onChange={e => setFormSub(s => ({ ...s, url_renovacion: e.target.value }))}
                      placeholder="https://... o 593990430890 (por defecto WhatsApp soporte)"
                      style={{ height: 34, fontSize: 12 }}
                    />
                  </Campo>
                </div>
              </div>
            </div>

            {/* VISTA PREVIA EN VIVO */}
            {previewEval && (
              <div style={{ border: `1px solid ${T.border}`, borderRadius: 8, overflow: "hidden" }}>
                <div style={{ background: T.bg0, padding: "7px 12px", borderBottom: `1px solid ${T.border}`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".04em" }}>
                    Vista previa en vivo ({previewEval.bloqueada ? "Estado: BLOQUEADA" : previewEval.mostrarBanner ? "Estado: Con aviso superior" : "Estado: Activa sin aviso"})
                  </span>
                  <Btn variant="secundario" size="sm" onClick={() => setPreviewLock(true)} style={{ padding: "3px 9px", fontSize: 11 }}>
                    Previsualizar pantalla de bloqueo
                  </Btn>
                </div>
                {previewEval.mostrarBanner ? (
                  <SubscriptionBanner
                    org={previewOrgObj}
                    access={previewEval}
                    isOwnerAuditing={false}
                    isPreview
                    onOpenRenewal={() => sileo.info("Así abre el cliente la ventana de renovación.")}
                  />
                ) : (
                  <div style={{ padding: "10px 14px", fontSize: 12, color: T.whiteDim, background: T.bg1 }}>
                    {previewEval.bloqueada
                      ? `Al iniciar sesión, los usuarios de ${editOrg.nombre} verán directamente la pantalla de bloqueo (${previewEval.badgeTexto}).`
                      : "Actualmente no se mostrará banner superior (activa «Mostrar banner de aviso» para mostrarlo a esta organización)."}
                  </div>
                )}
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
              <Btn variant="secundario" size="sm" onClick={() => setEditOrg(null)}>Cancelar</Btn>
              <Btn variant="primario" size="sm" onClick={handleGuardarModal} disabled={guardando}>
                {guardando ? "Guardando..." : "Guardar configuración"}
              </Btn>
            </div>
          </div>
        </Modal>
      )}

      {/* PREVIEW PANTALLA DE BLOQUEO */}
      {previewLock && previewOrgObj && previewEval && (
        <SubscriptionLockScreen
          org={previewOrgObj}
          access={{
            ...previewEval,
            bloqueada: true,
            motivoBloqueo: previewEval.motivoBloqueo || (formSub.modo === "prueba" ? "prueba_vencida" : "suscripcion_vencida")
          }}
          usuario={db.usuario}
          previewMode
          onClosePreview={() => setPreviewLock(false)}
          guardarEnSupa={guardarEnSupa}
          setDb={setDb}
        />
      )}
    </div>
  );
}

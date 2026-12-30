import { useState, useMemo, useRef } from "react";
import { T } from "../theme";
import { uid, money, fdate, getApiUrl } from "../utils";
import { Btn, Inp, Sel, Campo, Modal, Tarjeta, EncabezadoSeccion, Ico, Vacio } from "../components/ui";
import { sileo } from "../utils/sileo";
import { canConfigureLeadSettings } from "../utils/customFields";
import { DEFAULT_BANK_DETAILS, buildCobroLink } from "./CobroPublico";
import { getAccessibleWhatsAppAccounts } from "../utils/whatsappAccess";

const TIPOS_ACTIVO = [
  { id: "dominio", label: "Dominio Web" },
  { id: "hosting", label: "Hosting / VPS" },
  { id: "ssl", label: "Certificado SSL" },
  { id: "correo", label: "Correo Corporativo" },
  { id: "licencia", label: "Licencia Software" },
  { id: "acceso", label: "Acceso / Credencial" }
];

const daysUntil = (ymd) => {
  if (!ymd) return 9999;
  const target = new Date(String(ymd).slice(0, 10) + "T00:00:00");
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (isNaN(target.getTime())) return 9999;
  return Math.round((target.getTime() - today.getTime()) / 86400000);
};

const addYearsYmd = (ymd, years = 1) => {
  const base = ymd ? new Date(String(ymd).slice(0, 10) + "T12:00:00") : new Date();
  if (isNaN(base.getTime())) return new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
  base.setFullYear(base.getFullYear() + years);
  return base.toISOString().slice(0, 10);
};

export const ActivosClientes = ({ db, guardarEnSupa, eliminarDeSupa, setModulo }) => {
  const canViewSecrets = canConfigureLeadSettings(db.usuario);
  const orgActual = (db.organizacion || []).find(o => o.id === db.usuario?.org_id) || (db.organizacion || [])[0];
  const orgName = orgActual?.nombre || db.empresaConfigs?.nombre || "Ensing";
  const bankDetails = useMemo(
    () => ({ ...DEFAULT_BANK_DETAILS, ...(orgActual?.config?.datos_bancarios || {}) }),
    [orgActual]
  );

  const activos = useMemo(
    () => (db.activos_clientes || []).slice().sort((a, b) => daysUntil(a.fecha_vencimiento) - daysUntil(b.fecha_vencimiento)),
    [db.activos_clientes]
  );

  const waAccs = useMemo(
    () => getAccessibleWhatsAppAccounts(db.whatsapp_accounts, db.usuario),
    [db.whatsapp_accounts, db.usuario]
  );

  const [filtroTipo, setFiltroTipo] = useState("todos");
  const [filtroEstado, setFiltroEstado] = useState("todos"); // todos | por_vencer | vencidos
  const [busqueda, setBusqueda] = useState("");
  const [revealedIds, setRevealedIds] = useState({});
  const [showModal, setShowModal] = useState(false);
  const [editId, setEditId] = useState(null);
  const [waModal, setWaModal] = useState(null);
  const [sendingWa, setSendingWa] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const defaultForm = () => ({
    contacto_id: "",
    cliente_nombre: "",
    cliente_telefono: "",
    tipo: "dominio",
    nombre: "",
    proveedor: "",
    url: "",
    usuario: "",
    secreto: "",
    costo_renovacion: 0,
    fecha_vencimiento: addYearsYmd(new Date().toISOString().slice(0, 10), 1),
    auto_renovar: false,
    notas: ""
  });

  const [form, setForm] = useState(defaultForm);

  const kpis = useMemo(() => {
    const porVencer = activos.filter(a => { const d = daysUntil(a.fecha_vencimiento); return d >= 0 && d <= 30; }).length;
    const vencidos = activos.filter(a => daysUntil(a.fecha_vencimiento) < 0).length;
    const totalRenov = activos.reduce((s, a) => s + (Number(a.costo_renovacion) || 0), 0);
    return { total: activos.length, porVencer, vencidos, totalRenov };
  }, [activos]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return activos.filter(a => {
      if (filtroTipo !== "todos" && a.tipo !== filtroTipo) return false;
      const d = daysUntil(a.fecha_vencimiento);
      if (filtroEstado === "por_vencer" && !(d >= 0 && d <= 30)) return false;
      if (filtroEstado === "vencidos" && !(d < 0)) return false;
      if (!q) return true;
      return [a.nombre, a.cliente_nombre, a.proveedor, a.url, a.usuario].some(v => String(v || "").toLowerCase().includes(q));
    });
  }, [activos, filtroTipo, filtroEstado, busqueda]);

  const abrirCrear = () => {
    setEditId(null);
    setForm(defaultForm());
    setShowModal(true);
  };

  const abrirEditar = (a) => {
    setEditId(a.id);
    setForm({
      contacto_id: a.contacto_id || "",
      cliente_nombre: a.cliente_nombre || "",
      cliente_telefono: a.cliente_telefono || "",
      tipo: a.tipo || "dominio",
      nombre: a.nombre || "",
      proveedor: a.proveedor || "",
      url: a.url || "",
      usuario: a.usuario || "",
      secreto: a.secreto || "",
      costo_renovacion: Number(a.costo_renovacion) || 0,
      fecha_vencimiento: a.fecha_vencimiento || "",
      auto_renovar: Boolean(a.auto_renovar),
      notas: a.notas || ""
    });
    setShowModal(true);
  };

  const guardarActivo = async () => {
    if (savingRef.current) return;
    if (!form.nombre.trim() || !form.cliente_nombre.trim()) {
      return sileo.error("Indica el cliente y el nombre del activo (ej. dominio o servidor).");
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const existing = activos.find(x => x.id === editId);
      const rec = {
        ...(existing || {}),
        id: editId || ("ast_" + uid()),
        contacto_id: form.contacto_id || null,
        cliente_nombre: form.cliente_nombre.trim(),
        cliente_telefono: form.cliente_telefono.trim(),
        tipo: form.tipo || "dominio",
        nombre: form.nombre.trim(),
        proveedor: form.proveedor.trim(),
        url: form.url.trim(),
        usuario: form.usuario.trim(),
        secreto: form.secreto,
        costo_renovacion: Number(form.costo_renovacion) || 0,
        fecha_vencimiento: form.fecha_vencimiento || "",
        auto_renovar: Boolean(form.auto_renovar),
        notas: form.notas.trim(),
        creado: existing?.creado || new Date().toISOString()
      };
      const { error } = await guardarEnSupa("activos_clientes", rec);
      if (!error) {
        sileo.success(editId ? "Activo actualizado" : "Activo registrado en bóveda");
        setShowModal(false);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const marcarRenovado = async (a) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const nextDate = addYearsYmd(a.fecha_vencimiento || new Date().toISOString().slice(0, 10), 1);
      const { error } = await guardarEnSupa("activos_clientes", {
        ...a,
        fecha_vencimiento: nextDate,
        ultima_renovacion: new Date().toISOString().slice(0, 10)
      });
      if (!error) sileo.success(`Renovado hasta el ${fdate(nextDate)}`);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const abrirWaRenovacion = (a, cobroUrl = "") => {
    const activeWa = waAccs.find(x => x.estado === "conectado" || x.ready) || waAccs[0];
    const tipoLabel = TIPOS_ACTIVO.find(t => t.id === a.tipo)?.label || "Servicio";
    const d = daysUntil(a.fecha_vencimiento);
    const cuando = d < 0 ? `venció el ${fdate(a.fecha_vencimiento)}` : `vence el ${fdate(a.fecha_vencimiento)} (en ${d} días)`;
    setWaModal({
      title: `Aviso de Renovación · ${a.cliente_nombre}`,
      phone: a.cliente_telefono || "",
      accountId: activeWa?.id || "",
      texto: `Estimado/a ${a.cliente_nombre}, le recordamos oportunamente que su *${tipoLabel}* (*${a.nombre}*) ${cuando}.${Number(a.costo_renovacion) > 0 ? `\n\nImporte de renovación anual: *${money(a.costo_renovacion)}*` : ""}${cobroUrl ? `\n\nPuede consultar los datos bancarios y adjuntar su comprobante aquí:\n${cobroUrl}` : ""}\n\nQuedamos a su disposición para mantener su servicio activo sin interrupciones.\nAtentamente, ${orgName}.`
    });
  };

  const generarCobroRenovacion = async (a) => {
    if (savingRef.current) return;
    const monto = Number(a.costo_renovacion) || 0;
    if (!(monto > 0)) return sileo.error("Define primero un costo de renovación mayor a $0 editando este activo.");
    savingRef.current = true;
    setSaving(true);
    try {
      const token = "pay" + uid();
      const tipoLabel = TIPOS_ACTIVO.find(t => t.id === a.tipo)?.label || "Servicio";
      const rec = {
        id: "plk" + uid(),
        token,
        contacto_id: a.contacto_id || null,
        cliente_nombre: a.cliente_nombre,
        cliente_telefono: a.cliente_telefono || "",
        cliente_email: "",
        concepto: `Renovación ${tipoLabel}: ${a.nombre}`,
        monto,
        fecha_vencimiento: a.fecha_vencimiento || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
        empresa_emisora: orgName,
        datos_bancarios: { ...bankDetails },
        estado: "pendiente",
        creado: new Date().toISOString()
      };
      const { error } = await guardarEnSupa("enlaces_cobro", rec);
      if (!error) {
        const url = buildCobroLink(token);
        abrirWaRenovacion(a, url);
        sileo.success("Enlace de cobro de renovación generado");
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const confirmarWa = async () => {
    if (!waModal) return;
    const cleanPhone = String(waModal.phone || "").trim();
    const cleanText = String(waModal.texto || "").trim();
    if (!cleanText) return sileo.error("Escribe el mensaje.");
    const chosenAcc = waAccs.find(a => String(a.id) === String(waModal.accountId)) || waAccs[0];
    if (chosenAcc && cleanPhone) {
      setSendingWa(true);
      try {
        const r = await fetch(`${getApiUrl(db)}/api/whatsapp/send`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            accountId: chosenAcc.id,
            phone: cleanPhone,
            text: cleanText,
            org_id: db.usuario?.org_id
          })
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) {
          sileo.success("Aviso de renovación enviado por WhatsApp");
          setWaModal(null);
          return;
        }
      } catch (_) {}
      finally { setSendingWa(false); }
    }
    const digits = cleanPhone.replace(/\D/g, "");
    window.open(digits ? `https://wa.me/${digits}?text=${encodeURIComponent(cleanText)}` : `https://wa.me/?text=${encodeURIComponent(cleanText)}`, "_blank", "noopener,noreferrer");
    setWaModal(null);
  };

  const copyField = async (val, label) => {
    try { await navigator.clipboard.writeText(val); sileo.success(`${label} copiado`); }
    catch (_) { window.prompt(`Copia ${label}:`, val); }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <EncabezadoSeccion
        title="Bóveda de Activos & Renovaciones"
        sub="Control centralizado de dominios, servidores, certificados SSL, licencias y accesos con alertas de vencimiento"
        actions={
          <Btn size="sm" onClick={abrirCrear}>
            <Ico k="plus" size={13} /> Nuevo Activo
          </Btn>
        }
      />

      {/* KPIs */}
      <div className="crm-grid-4-mobile-2" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
        {[
          { label: "Activos Registrados", val: kpis.total, color: T.white },
          { label: "Vencen en ≤ 30 días", val: kpis.porVencer, color: kpis.porVencer > 0 ? T.amber : T.whiteDim },
          { label: "Vencidos", val: kpis.vencidos, color: kpis.vencidos > 0 ? T.red : T.whiteDim },
          { label: "Cartera Renovaciones", val: money(kpis.totalRenov), color: T.green }
        ].map((k, i) => (
          <Tarjeta key={i} style={{ padding: "14px 16px", background: T.bg1 }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".04em" }}>{k.label}</div>
            <div style={{ fontSize: 21, fontWeight: 800, color: k.color, marginTop: 4, fontVariantNumeric: "tabular-nums" }}>{k.val}</div>
          </Tarjeta>
        ))}
      </div>

      {/* FILTROS */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {[
            { id: "todos", label: "Todos" },
            { id: "por_vencer", label: `Por vencer (${kpis.porVencer})` },
            { id: "vencidos", label: `Vencidos (${kpis.vencidos})` }
          ].map(f => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFiltroEstado(f.id)}
              style={{
                padding: "6px 12px", borderRadius: 5, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
                background: filtroEstado === f.id ? T.teal : T.bg1,
                color: filtroEstado === f.id ? T.btnText : T.whiteOff,
                border: `1px solid ${filtroEstado === f.id ? T.teal : T.border}`
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ width: 165 }}>
            <Sel value={filtroTipo} onChange={e => setFiltroTipo(e.target.value)}>
              <option value="todos">Todos los tipos</option>
              {TIPOS_ACTIVO.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
            </Sel>
          </div>
          <div style={{ width: 220 }}>
            <Inp value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar dominio, proveedor, cliente..." />
          </div>
        </div>
      </div>

      {/* TABLA / TARJETAS DE ACTIVOS */}
      {filtrados.length === 0 ? (
        <Tarjeta style={{ padding: 38, textAlign: "center" }}>
          <Vacio text="Aún no hay activos registrados. Guarda dominios (ej. ensing.lat), servidores VPS, correos y licencias para recibir alertas antes de cada vencimiento." />
          <div style={{ marginTop: 14 }}>
            <Btn size="sm" onClick={abrirCrear}><Ico k="plus" size={13} /> Registrar primer Activo</Btn>
          </div>
        </Tarjeta>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {filtrados.map(a => {
            const d = daysUntil(a.fecha_vencimiento);
            const tipoLabel = TIPOS_ACTIVO.find(t => t.id === a.tipo)?.label || a.tipo;
            const revealed = Boolean(revealedIds[a.id]);
            const badge = !a.fecha_vencimiento
              ? { txt: "Sin vencimiento", bg: T.bg2, color: T.whiteDim, border: T.border }
              : d < 0
                ? { txt: `VENCIDO (${Math.abs(d)}d)`, bg: T.redS, color: T.red, border: T.red }
                : d <= 15
                  ? { txt: `VENCE EN ${d} DÍAS`, bg: T.redS, color: T.red, border: T.red }
                  : d <= 30
                    ? { txt: `VENCE EN ${d} DÍAS`, bg: T.amberS, color: T.amber, border: T.amber }
                    : { txt: `VIGENTE (${fdate(a.fecha_vencimiento)})`, bg: T.greenS, color: T.green, border: T.green };

            return (
              <Tarjeta key={a.id} style={{ padding: 16, background: T.bg1, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 4, background: T.bg2, color: T.whiteOff, border: `1px solid ${T.border}`, textTransform: "uppercase" }}>
                        {tipoLabel}
                      </span>
                      <span style={{ fontSize: 14.5, fontWeight: 800, color: T.white }}>{a.nombre}</span>
                      <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 4, background: badge.bg, color: badge.color, border: `1px solid ${badge.border}` }}>
                        {badge.txt}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: T.whiteOff, marginTop: 3 }}>
                      Cliente: <strong>{a.cliente_nombre}</strong>
                      {a.proveedor ? ` · Proveedor: ${a.proveedor}` : ""}
                      {a.url ? (
                        <>
                          {" · "}
                          <a href={a.url.startsWith("http") ? a.url : `https://${a.url}`} target="_blank" rel="noreferrer" style={{ color: T.teal, textDecoration: "underline" }}>
                            {a.url}
                          </a>
                        </>
                      ) : null}
                    </div>
                  </div>
                  {Number(a.costo_renovacion) > 0 && (
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontSize: 10, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase" }}>Renovación</div>
                      <div style={{ fontSize: 16, fontWeight: 800, color: T.white, fontVariantNumeric: "tabular-nums" }}>{money(a.costo_renovacion)}</div>
                    </div>
                  )}
                </div>

                {/* CREDENCIALES ENMASCARADAS */}
                {(a.usuario || a.secreto) && (
                  <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center", padding: "9px 12px", borderRadius: 6, background: T.bg0, border: `1px solid ${T.border}`, fontSize: 12 }}>
                    {a.usuario && (
                      <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <span style={{ color: T.whiteDim, fontWeight: 600 }}>Usuario:</span>
                        <code style={{ color: T.white, fontWeight: 700 }}>{a.usuario}</code>
                        <button type="button" onClick={() => copyField(a.usuario, "Usuario")} style={{ background: "none", border: "none", color: T.whiteDim, cursor: "pointer", padding: 2 }} title="Copiar usuario">
                          <Ico k="copy" size={12} />
                        </button>
                      </div>
                    )}
                    {a.secreto && (
                      <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <span style={{ color: T.whiteDim, fontWeight: 600 }}>Clave / Token:</span>
                        {canViewSecrets ? (
                          <>
                            <code style={{ color: T.white, fontWeight: 700 }}>{revealed ? a.secreto : "••••••••••••"}</code>
                            <button type="button" onClick={() => setRevealedIds(p => ({ ...p, [a.id]: !p[a.id] }))} style={{ background: "none", border: "none", color: T.whiteDim, cursor: "pointer", padding: 2 }} title={revealed ? "Ocultar" : "Mostrar"}>
                              <Ico k={revealed ? "eyeOff" : "eye"} size={12} />
                            </button>
                            <button type="button" onClick={() => copyField(a.secreto, "Contraseña / Token")} style={{ background: "none", border: "none", color: T.whiteDim, cursor: "pointer", padding: 2 }} title="Copiar clave">
                              <Ico k="copy" size={12} />
                            </button>
                          </>
                        ) : (
                          <span style={{ color: T.whiteDim, fontStyle: "italic" }}>Restringido (Solo Admin / Manager)</span>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  <Btn size="sm" onClick={() => abrirWaRenovacion(a)}>
                    <Ico k="phone" size={12} /> Avisar Renovación WA
                  </Btn>
                  {Number(a.costo_renovacion) > 0 && (
                    <Btn size="sm" variant="secundario" onClick={() => generarCobroRenovacion(a)}>
                      <Ico k="credit-card" size={12} /> Cobrar Renovación
                    </Btn>
                  )}
                  <Btn size="sm" variant="secundario" onClick={() => marcarRenovado(a)}>
                    <Ico k="check" size={12} /> Marcar Renovado (+1 año)
                  </Btn>
                  <Btn size="sm" variant="secundario" onClick={() => abrirEditar(a)}>
                    <Ico k="edit" size={12} /> Editar
                  </Btn>
                  {eliminarDeSupa && (
                    <Btn size="sm" variant="fantasma" onClick={() => { if (confirm(`¿Eliminar el activo "${a.nombre}"?`)) eliminarDeSupa("activos_clientes", a.id); }} style={{ color: T.red, marginLeft: "auto" }}>
                      <Ico k="trash" size={12} />
                    </Btn>
                  )}
                </div>
              </Tarjeta>
            );
          })}
        </div>
      )}

      {/* MODAL CREAR / EDITAR ACTIVO */}
      <Modal open={showModal} onClose={() => setShowModal(false)} title={editId ? "Editar Activo / Credencial" : "Registrar Activo de Cliente"} width={620}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {(db.contactos || []).length > 0 && (
            <Campo label="Vincular a Cliente (opcional)">
              <Sel
                value={form.contacto_id}
                onChange={e => {
                  const ct = (db.contactos || []).find(c => c.id === e.target.value);
                  setForm(p => ({
                    ...p,
                    contacto_id: e.target.value,
                    cliente_nombre: ct?.nombre || p.cliente_nombre,
                    cliente_telefono: ct?.telefono || p.cliente_telefono
                  }));
                }}
              >
                <option value="">— Elegir cliente —</option>
                {(db.contactos || []).map(c => <option key={c.id} value={c.id}>{c.nombre} {c.empresa ? `(${c.empresa})` : ""}</option>)}
              </Sel>
            </Campo>
          )}

          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Cliente / Propietario *">
              <Inp value={form.cliente_nombre} onChange={e => setForm(p => ({ ...p, cliente_nombre: e.target.value }))} placeholder="Nombre o empresa" />
            </Campo>
            <Campo label="WhatsApp del Cliente">
              <Inp value={form.cliente_telefono} onChange={e => setForm(p => ({ ...p, cliente_telefono: e.target.value }))} placeholder="+593 99..." />
            </Campo>
          </div>

          <div className="crm-grid-3-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1.3fr 1fr", gap: 10 }}>
            <Campo label="Tipo de Activo">
              <Sel value={form.tipo} onChange={e => setForm(p => ({ ...p, tipo: e.target.value }))}>
                {TIPOS_ACTIVO.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
              </Sel>
            </Campo>
            <Campo label="Nombre / Dominio *">
              <Inp value={form.nombre} onChange={e => setForm(p => ({ ...p, nombre: e.target.value }))} placeholder="Ej. ensing.lat / VPS Kamatera" />
            </Campo>
            <Campo label="Proveedor">
              <Inp value={form.proveedor} onChange={e => setForm(p => ({ ...p, proveedor: e.target.value }))} placeholder="Spaceship, Hostinger..." />
            </Campo>
          </div>

          <div className="crm-grid-3-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr 1fr", gap: 10 }}>
            <Campo label="URL de acceso / Panel">
              <Inp value={form.url} onChange={e => setForm(p => ({ ...p, url: e.target.value }))} placeholder="https://..." />
            </Campo>
            <Campo label="Costo Renovación ($)">
              <Inp type="number" value={form.costo_renovacion} onChange={e => setForm(p => ({ ...p, costo_renovacion: Number(e.target.value) || 0 }))} />
            </Campo>
            <Campo label="Fecha de Vencimiento">
              <Inp type="date" value={form.fecha_vencimiento} onChange={e => setForm(p => ({ ...p, fecha_vencimiento: e.target.value }))} />
            </Campo>
          </div>

          {canViewSecrets && (
            <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <Campo label="Usuario / Correo de acceso">
                <Inp value={form.usuario} onChange={e => setForm(p => ({ ...p, usuario: e.target.value }))} placeholder="admin@..." />
              </Campo>
              <Campo label="Contraseña / API Token (oculta)">
                <Inp type="password" value={form.secreto} onChange={e => setForm(p => ({ ...p, secreto: e.target.value }))} placeholder="••••••••" />
              </Campo>
            </div>
          )}

          <Campo label="Notas técnicas">
            <Inp rows={2} value={form.notas} onChange={e => setForm(p => ({ ...p, notas: e.target.value }))} placeholder="DNS, registros, observaciones de renovación..." />
          </Campo>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" onClick={() => setShowModal(false)} disabled={saving}>Cancelar</Btn>
            <Btn onClick={guardarActivo} disabled={saving}>{saving ? "Guardando..." : (editId ? "Guardar Cambios" : "Registrar Activo")}</Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL WHATSAPP */}
      <Modal open={!!waModal} onClose={() => { if (!sendingWa) setWaModal(null); }} title={waModal?.title || "Aviso de Renovación"} width={540}>
        {waModal && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: waAccs.length > 0 ? "1fr 1fr" : "1fr", gap: 10 }}>
              {waAccs.length > 0 && (
                <Campo label="Línea WhatsApp">
                  <Sel value={waModal.accountId} onChange={e => setWaModal(p => ({ ...p, accountId: e.target.value }))}>
                    {waAccs.map(a => <option key={a.id} value={a.id}>{a.nombre || a.id}</option>)}
                  </Sel>
                </Campo>
              )}
              <Campo label="Número destino">
                <Inp value={waModal.phone} onChange={e => setWaModal(p => ({ ...p, phone: e.target.value }))} />
              </Campo>
            </div>
            <Campo label="Mensaje">
              <Inp rows={8} value={waModal.texto} onChange={e => setWaModal(p => ({ ...p, texto: e.target.value }))} style={{ minHeight: 165 }} />
            </Campo>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
              <Btn variant="secundario" onClick={() => setWaModal(null)}>Cancelar</Btn>
              <Btn onClick={confirmarWa} disabled={sendingWa}>
                <Ico k="send" size={13} /> {sendingWa ? "Enviando..." : "Confirmar y Enviar"}
              </Btn>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

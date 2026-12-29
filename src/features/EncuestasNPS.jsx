import { useState, useMemo } from "react";
import { T } from "../theme";
import { uid, fdate, getApiUrl } from "../utils";
import { Btn, Inp, Sel, Campo, Modal, Tarjeta, EncabezadoSeccion, Ico, Vacio, KPI } from "../components/ui";
import { sileo } from "../utils/sileo";
import { getAccessibleWhatsAppAccounts } from "../utils/whatsappAccess";

export const buildSurveyLink = (token) => {
  if (typeof window === "undefined") return `#/encuesta/${token}`;
  return `${window.location.origin}${window.location.pathname}#/encuesta/${token}`;
};

export const EncuestasNPS = ({ db, guardarEnSupa, eliminarDeSupa }) => {
  const [showNew, setShowNew] = useState(false);
  const [showGoogleCfg, setShowGoogleCfg] = useState(false);
  const [waModal, setWaModal] = useState(null);
  const [sendingWa, setSendingWa] = useState(false);

  const myOrgId = db.usuario?.org_id;
  const orgActual = (db.organizacion || []).find(o => o.id === myOrgId) || (db.organizacion || [])[0] || null;
  const orgName = orgActual?.nombre || db.empresaConfigs?.nombre || "Ensing";
  const googleReviewUrl = orgActual?.config?.google_review_url || "";
  const [googleUrlDraft, setGoogleUrlDraft] = useState(googleReviewUrl);

  const waAccs = useMemo(
    () => getAccessibleWhatsAppAccounts(db.whatsapp_accounts, db.usuario),
    [db.whatsapp_accounts, db.usuario]
  );

  const [form, setForm] = useState({
    contacto_id: "",
    deal_id: "",
    cliente_nombre: "",
    cliente_telefono: "",
    servicio: ""
  });

  const surveys = useMemo(
    () => (db.encuestas_nps || []).slice().sort((a, b) => new Date(b.creado || 0) - new Date(a.creado || 0)),
    [db.encuestas_nps]
  );

  const respondidas = surveys.filter(s => s.respondida && Number(s.rating) > 0);
  const promedio = respondidas.length > 0
    ? (respondidas.reduce((sum, s) => sum + Number(s.rating), 0) / respondidas.length).toFixed(1)
    : "—";
  const promotores = respondidas.filter(s => Number(s.rating) >= 4).length;
  const alertas = respondidas.filter(s => Number(s.rating) <= 3).length;

  const guardarGoogleUrl = async () => {
    if (!orgActual) return;
    const { error } = await guardarEnSupa("organizacion", {
      ...orgActual,
      config: { ...(orgActual.config || {}), google_review_url: googleUrlDraft.trim() }
    });
    if (!error) {
      sileo.success("Enlace de reseñas de Google guardado");
      setShowGoogleCfg(false);
    }
  };

  const crearEncuesta = async () => {
    if (!form.cliente_nombre.trim()) return sileo.error("Indica el nombre del cliente.");
    const token = "enc" + uid();
    const rec = {
      id: "nps" + uid(),
      token,
      contacto_id: form.contacto_id || null,
      deal_id: form.deal_id || null,
      cliente_nombre: form.cliente_nombre.trim(),
      cliente_telefono: form.cliente_telefono.trim(),
      servicio: form.servicio.trim() || "Servicio prestado",
      empresa_emisora: orgName,
      google_review_url: googleReviewUrl,
      vendedor_id: db.usuario?.id || "",
      respondida: false,
      rating: 0,
      comentario: "",
      creado: new Date().toISOString()
    };
    const { error } = await guardarEnSupa("encuestas_nps", rec);
    if (!error) {
      sileo.success("Encuesta creada y lista para enviar");
      setShowNew(false);
      setForm({ contacto_id: "", deal_id: "", cliente_nombre: "", cliente_telefono: "", servicio: "" });
      abrirWaModal(rec);
    }
  };

  const abrirWaModal = (s) => {
    const link = buildSurveyLink(s.token || s.id);
    const activeWa = waAccs.find(a => a.estado === "conectado" || a.ready) || waAccs[0];
    setWaModal({
      survey: s,
      phone: s.cliente_telefono || "",
      accountId: activeWa?.id || "",
      texto: `Hola ${s.cliente_nombre} 😊 Muchas gracias por confiar en *${orgName}* para *${s.servicio}*.\n\n¿Nos ayudarías calificándonos en 10 segundos? Tu opinión nos importa muchísimo:\n${link}`
    });
  };

  const confirmarWa = async () => {
    if (!waModal) return;
    const cleanPhone = String(waModal.phone || "").trim();
    const cleanText = String(waModal.texto || "").trim();
    if (!cleanText) return sileo.error("Escribe un mensaje.");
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
            dealId: waModal.survey?.deal_id || null,
            org_id: db.usuario?.org_id
          })
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) {
          sileo.success("Encuesta enviada por WhatsApp");
          setWaModal(null);
          return;
        }
      } catch (_) {}
      finally {
        setSendingWa(false);
      }
    }
    const digits = cleanPhone.replace(/\D/g, "");
    window.open(digits ? `https://wa.me/${digits}?text=${encodeURIComponent(cleanText)}` : `https://wa.me/?text=${encodeURIComponent(cleanText)}`, "_blank", "noopener,noreferrer");
    setWaModal(null);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <EncabezadoSeccion
        title="Encuestas de Satisfacción y Reseñas Google"
        sub="Si el cliente califica 4–5 ★ lo dirige a dejar reseña en Google; si califica 1–3 ★ te alerta en privado"
        actions={
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Btn variant="secundario" onClick={() => { setGoogleUrlDraft(googleReviewUrl); setShowGoogleCfg(true); }}>
              <Ico k="star" size={14} /> {googleReviewUrl ? "Editar Google Reviews" : "Configurar Google Reviews"}
            </Btn>
            <Btn onClick={() => setShowNew(true)}>
              <Ico k="plus" size={14} /> Nueva Encuesta
            </Btn>
          </div>
        }
      />

      {/* KPIS */}
      <div className="crm-grid-4-mobile-2" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
        <KPI label="Calificación Promedio" value={promedio === "—" ? "—" : `★ ${promedio} / 5`} color={T.amber} icon="star" />
        <KPI label="Respondidas" value={`${respondidas.length} / ${surveys.length}`} color={T.white} icon="check" />
        <KPI label="Promotores (4–5 ★)" value={promotores} sub="Listos para Google Reviews" color={T.green} icon="trend" />
        <KPI label="Alertas (1–3 ★)" value={alertas} sub="Atención prioritaria" color={alertas > 0 ? T.red : T.whiteDim} icon="bell" />
      </div>

      {!googleReviewUrl && (
        <div style={{ padding: "11px 14px", borderRadius: 8, background: T.bg1, border: `1px solid ${T.amber}60`, fontSize: 12.5, color: T.whiteOff, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span>Tip: Configura tu enlace de reseñas de Google Business para que los clientes con 4 y 5 estrellas te dejen reseñas públicas automáticamente.</span>
          <Btn size="sm" variant="secundario" onClick={() => { setGoogleUrlDraft(""); setShowGoogleCfg(true); }}>Configurar ahora</Btn>
        </div>
      )}

      {/* LISTADO DE ENCUESTAS */}
      {surveys.length === 0 ? (
        <Tarjeta style={{ padding: 36, textAlign: "center" }}>
          <Vacio text="Aún no has enviado encuestas de satisfacción. Crea la primera después de entregar un proyecto o venta." />
        </Tarjeta>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {surveys.map(s => {
            const r = Number(s.rating) || 0;
            const isLow = s.respondida && r <= 3;
            const isHigh = s.respondida && r >= 4;
            return (
              <Tarjeta key={s.id} style={{ padding: 15, background: T.bg1, border: `1px solid ${isLow ? T.red + "60" : isHigh ? T.green + "50" : T.border}`, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ fontSize: 14.5, fontWeight: 700, color: T.white }}>{s.cliente_nombre}</span>
                      <span style={{
                        fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 99,
                        background: isHigh ? T.greenS : isLow ? T.redS : T.bg2,
                        color: isHigh ? T.green : isLow ? T.red : T.whiteDim,
                        border: `1px solid ${isHigh ? T.green : isLow ? T.red : T.border}`
                      }}>
                        {s.respondida ? `${"★".repeat(r)}${"☆".repeat(5 - r)} (${r}/5)` : "Pendiente de respuesta"}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: T.whiteDim, marginTop: 3 }}>
                      {s.servicio} · Creada {fdate(s.creado)}{s.fecha_respuesta ? ` · Respondida ${fdate(s.fecha_respuesta)}` : ""}
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {!s.respondida && (
                      <Btn size="sm" onClick={() => abrirWaModal(s)} style={{ height: 28, fontSize: 11.5 }}>
                        <Ico k="phone" size={12} /> WhatsApp
                      </Btn>
                    )}
                    <Btn size="sm" variant="secundario" onClick={async () => {
                      const u = buildSurveyLink(s.token || s.id);
                      try { await navigator.clipboard.writeText(u); sileo.success("Enlace copiado"); } catch (_) {}
                    }} style={{ height: 28, fontSize: 11.5 }}>
                      <Ico k="copy" size={12} /> Link
                    </Btn>
                    <Btn size="sm" variant="secundario" onClick={() => window.open(buildSurveyLink(s.token || s.id), "_blank")} style={{ height: 28, fontSize: 11.5 }}>
                      <Ico k="eye" size={12} /> Ver
                    </Btn>
                    {eliminarDeSupa && (
                      <Btn size="sm" variant="fantasma" onClick={() => eliminarDeSupa("encuestas_nps", s.id)} style={{ height: 28, color: T.red }}>
                        <Ico k="trash" size={12} />
                      </Btn>
                    )}
                  </div>
                </div>

                {s.comentario && (
                  <div style={{ padding: "10px 12px", borderRadius: 7, background: T.bg0, border: `1px solid ${T.border}`, fontSize: 12.5, color: T.whiteOff, fontStyle: "italic" }}>
                    "{s.comentario}"
                  </div>
                )}
              </Tarjeta>
            );
          })}
        </div>
      )}

      {/* MODAL NUEVA ENCUESTA */}
      <Modal open={showNew} onClose={() => setShowNew(false)} title="Nueva Encuesta de Satisfacción" width={480}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {(db.deals || []).length > 0 && (
            <Campo label="Vincular a un Deal / Proyecto (opcional)">
              <Sel value={form.deal_id} onChange={e => {
                const dl = (db.deals || []).find(d => d.id === e.target.value);
                const ct = dl ? (db.contactos || []).find(c => c.id === dl.contacto_id) : null;
                setForm(p => ({
                  ...p,
                  deal_id: e.target.value,
                  contacto_id: ct?.id || p.contacto_id,
                  cliente_nombre: ct?.nombre || p.cliente_nombre || dl?.titulo || "",
                  cliente_telefono: ct?.telefono || p.cliente_telefono,
                  servicio: dl?.titulo || p.servicio
                }));
              }}>
                <option value="">— Seleccionar Deal —</option>
                {(db.deals || []).map(d => <option key={d.id} value={d.id}>{d.titulo}</option>)}
              </Sel>
            </Campo>
          )}
          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Nombre del cliente *">
              <Inp value={form.cliente_nombre} onChange={e => setForm(p => ({ ...p, cliente_nombre: e.target.value }))} placeholder="Ej: Klever Moreno" />
            </Campo>
            <Campo label="WhatsApp del cliente">
              <Inp value={form.cliente_telefono} onChange={e => setForm(p => ({ ...p, cliente_telefono: e.target.value }))} placeholder="+593 99..." />
            </Campo>
          </div>
          <Campo label="Servicio / Proyecto evaluado">
            <Inp value={form.servicio} onChange={e => setForm(p => ({ ...p, servicio: e.target.value }))} placeholder="Ej: Facturación Electrónica / Página Web" />
          </Campo>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" onClick={() => setShowNew(false)}>Cancelar</Btn>
            <Btn onClick={crearEncuesta}>Crear y Enviar</Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL GOOGLE REVIEWS */}
      <Modal open={showGoogleCfg} onClose={() => setShowGoogleCfg(false)} title="Enlace de Reseñas de Google Business" width={480}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ fontSize: 12.5, color: T.whiteDim, lineHeight: 1.5 }}>
            Pega aquí el enlace directo de reseñas de tu perfil de Google Maps / Google Business (ej. `https://g.page/r/.../review`). Solo se mostrará automáticamente a los clientes que te califiquen con **4 o 5 estrellas**.
          </div>
          <Campo label="URL de Google Reviews">
            <Inp value={googleUrlDraft} onChange={e => setGoogleUrlDraft(e.target.value)} placeholder="https://g.page/r/tu-negocio/review" />
          </Campo>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" onClick={() => setShowGoogleCfg(false)}>Cancelar</Btn>
            <Btn onClick={guardarGoogleUrl}>Guardar Enlace</Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL CONFIRMAR WHATSAPP */}
      <Modal open={Boolean(waModal)} onClose={() => { if (!sendingWa) setWaModal(null); }} title="Confirmar envío de encuesta por WhatsApp" width={460}>
        {waModal && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {waAccs.length > 0 && (
              <Campo label="Enviar desde línea de WhatsApp">
                <Sel value={waModal.accountId} onChange={e => setWaModal(p => ({ ...p, accountId: e.target.value }))}>
                  {waAccs.map(a => <option key={a.id} value={a.id}>{a.nombre || a.phone || a.id}</option>)}
                </Sel>
              </Campo>
            )}
            <Campo label="Número de destino">
              <Inp value={waModal.phone} onChange={e => setWaModal(p => ({ ...p, phone: e.target.value }))} placeholder="+593 99 123 4567" />
            </Campo>
            <Campo label="Mensaje">
              <Inp rows={4} value={waModal.texto} onChange={e => setWaModal(p => ({ ...p, texto: e.target.value }))} />
            </Campo>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 6, borderTop: `1px solid ${T.border}` }}>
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

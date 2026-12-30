import { useState, useMemo, useRef, useEffect } from "react";
import { T } from "../theme";
import { uid, getApiUrl } from "../utils";
import { Btn, Inp, Sel, Campo, Modal, Tarjeta, EncabezadoSeccion, Ico, Vacio } from "../components/ui";
import { sileo } from "../utils/sileo";
import { getAccessibleWhatsAppAccounts } from "../utils/whatsappAccess";
import { buildCardPublicUrl, slugifyClean, renderStyledQr, downloadQrPng } from "../utils/qrHelper";

const THEMES = {
  oscuro: { label: "Oscuro Ejecutivo", bg: "#0F172A", accent: "#0F172A", text: "#FFFFFF" },
  claro: { label: "Blanco Corporativo", bg: "#FFFFFF", accent: "#111827", text: "#0F172A" },
  grafito: { label: "Grafito Premium", bg: "#18181B", accent: "#27272A", text: "#FFFFFF" }
};

function compressAvatar(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Error leyendo foto"));
    reader.onload = (ev) => {
      const img = new Image();
      img.onerror = () => reject(new Error("Imagen inválida"));
      img.onload = () => {
        const size = 360;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL("image/jpeg", 0.8));
      };
      img.src = ev.target?.result;
    };
    reader.readAsDataURL(file);
  });
}

function QrBox({ url, size = 210 }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current && url) {
      renderStyledQr(ref.current, url, { size, color: "#0F172A" });
    }
  }, [url, size]);
  return (
    <div style={{ display: "inline-flex", padding: 12, borderRadius: 12, background: "#FFFFFF", border: `1px solid ${T.border}` }}>
      <div ref={ref} style={{ width: size, height: size, display: "flex", alignItems: "center", justifyContent: "center" }} />
    </div>
  );
}

export const TarjetasDigitales = ({ db, guardarEnSupa, eliminarDeSupa }) => {
  const [showModal, setShowModal] = useState(false);
  const [qrModalCard, setQrModalCard] = useState(null);
  const [waModal, setWaModal] = useState(null);
  const [sendingWa, setSendingWa] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const orgActual = (db.organizacion || []).find(o => o.id === db.usuario?.org_id) || (db.organizacion || [])[0];
  const orgName = orgActual?.nombre || db.empresaConfigs?.nombre || "Ensing";

  const waAccs = useMemo(
    () => getAccessibleWhatsAppAccounts(db.whatsapp_accounts, db.usuario),
    [db.whatsapp_accounts, db.usuario]
  );

  const cards = useMemo(
    () => (db.tarjetas_digitales || []).slice().sort((a, b) => new Date(b.creado || 0) - new Date(a.creado || 0)),
    [db.tarjetas_digitales]
  );

  const myCardExists = useMemo(
    () => cards.some(c => String(c.usuario_id || "") === String(db.usuario?.id || "")),
    [cards, db.usuario?.id]
  );

  const defaultForm = (prefillUser = null) => {
    const u = prefillUser || db.usuario || {};
    const roleLabel = u.role === "admin" ? "Director / Administrador" : u.role === "manager" ? "Gerente Comercial" : "Ejecutivo Comercial";
    const firstBooking = (db.booking_links || [])[0];
    const firstCatalog = (db.catalogos_publicos || [])[0];
    const firstPipe = (db.pipelines || [])[0];
    return {
      id: null,
      usuario_id: u.id || "",
      slug: slugifyClean(u.name || "ejecutivo") + "-" + uid().slice(0, 3),
      nombre: u.name || "",
      cargo: roleLabel,
      empresa: orgName,
      bio: `Asesoría corporativa y soluciones tecnológicas en ${orgName}.`,
      telefono: u.telefono || "",
      email: u.email || "",
      sitio_web: orgActual?.config?.sitio_web || "",
      ciudad: "Ecuador",
      foto: u.profilePic || "",
      tema: "oscuro",
      booking_slug: firstBooking?.slug || "",
      catalog_slug: firstCatalog?.slug || "",
      pipeline_id: firstPipe?.id || "",
      etapa_id: firstPipe?.etapas?.[0]?.id || "",
      mostrar_formulario: true,
      activa: true
    };
  };

  const [form, setForm] = useState(() => defaultForm());

  const abrirCrear = (userObj = null) => {
    setForm(defaultForm(userObj));
    setShowModal(true);
  };

  const abrirEditar = (c) => {
    setForm({
      ...defaultForm(),
      ...c
    });
    setShowModal(true);
  };

  const handlePhotoUpload = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    try {
      const dataUrl = await compressAvatar(f);
      setForm(p => ({ ...p, foto: dataUrl }));
    } catch (err) {
      sileo.error(err?.message || "No se pudo cargar la foto.");
    }
  };

  const guardarTarjeta = async () => {
    if (savingRef.current) return;
    if (!form.nombre.trim()) return sileo.error("Indica el nombre del ejecutivo.");
    const cleanSlug = slugifyClean(form.slug || form.nombre) || ("card-" + uid().slice(0, 5));
    const dupSlug = cards.find(c => c.slug === cleanSlug && c.id !== form.id);
    if (dupSlug) return sileo.error(`El enlace "${cleanSlug}" ya está en uso por otra tarjeta.`);

    savingRef.current = true;
    setSaving(true);
    try {
      const existing = form.id ? cards.find(c => c.id === form.id) : null;
      const rec = {
        ...(existing || {}),
        ...form,
        id: existing?.id || ("crd_" + uid()),
        slug: cleanSlug,
        nombre: form.nombre.trim(),
        cargo: form.cargo.trim(),
        empresa: form.empresa.trim() || orgName,
        telefono: form.telefono.trim(),
        email: form.email.trim(),
        creado: existing?.creado || new Date().toISOString()
      };
      const { error } = await guardarEnSupa("tarjetas_digitales", rec);
      if (!error) {
        sileo.success(existing ? "Tarjeta digital actualizada" : "Tarjeta digital creada y publicada");
        setShowModal(false);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const copiarFirmaCorreo = async (c) => {
    const url = buildCardPublicUrl(c.slug || c.id);
    const html = `${c.nombre} | ${c.cargo || ""}\n${c.empresa || orgName}\n${[c.telefono, c.email].filter(Boolean).join(" · ")}\nTarjeta Digital y Contacto: ${url}`;
    try {
      await navigator.clipboard.writeText(html);
      sileo.success("Firma corporativa copiada al portapapeles");
    } catch (_) {
      window.prompt("Copia tu firma:", html);
    }
  };

  const abrirWaCard = (c) => {
    const url = buildCardPublicUrl(c.slug || c.id);
    const activeWa = waAccs.find(a => a.estado === "conectado" || a.ready) || waAccs[0];
    setWaModal({
      title: `Compartir Tarjeta Digital · ${c.nombre}`,
      phone: "",
      accountId: activeWa?.id || "",
      texto: `Hola, le comparto la tarjeta digital corporativa de *${c.nombre}* (${c.cargo || "Ejecutivo"} · ${c.empresa || orgName}).\n\nDesde aquí puede guardar el contacto en su teléfono en 1 clic, agendar una reunión o solicitar una cotización:\n${url}`
    });
  };

  const confirmarWa = async () => {
    if (!waModal) return;
    const cleanPhone = String(waModal.phone || "").trim();
    const cleanText = String(waModal.texto || "").trim();
    const chosenAcc = waAccs.find(a => String(a.id) === String(waModal.accountId)) || waAccs[0];
    if (chosenAcc && cleanPhone) {
      setSendingWa(true);
      try {
        const r = await fetch(`${getApiUrl(db)}/api/whatsapp/send`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accountId: chosenAcc.id, phone: cleanPhone, text: cleanText, org_id: db.usuario?.org_id })
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) {
          sileo.success("Tarjeta enviada por WhatsApp");
          setWaModal(null);
          return;
        }
      } catch (_) {}
      finally {
        setSendingWa(false);
      }
    }
    const digits = cleanPhone.replace(/\D/g, "");
    window.open(
      digits ? `https://wa.me/${digits}?text=${encodeURIComponent(cleanText)}` : `https://wa.me/?text=${encodeURIComponent(cleanText)}`,
      "_blank",
      "noopener,noreferrer"
    );
    setWaModal(null);
  };

  const selectedPipeline = (db.pipelines || []).find(p => p.id === form.pipeline_id);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <EncabezadoSeccion
        title="Tarjetas Digitales Corporativas (QR & vCard)"
        sub="Cada ejecutivo comparte su tarjeta profesional con código QR, guardado automático en el celular (.vcf) y captura directa de prospectos"
        actions={
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {!myCardExists && (
              <Btn size="sm" onClick={() => abrirCrear(db.usuario)}>
                <Ico k="qr" size={13} /> Crear mi Tarjeta Digital
              </Btn>
            )}
            <Btn size="sm" variant={myCardExists ? "primario" : "secundario"} onClick={() => abrirCrear()}>
              <Ico k="plus" size={14} /> Nueva Tarjeta
            </Btn>
          </div>
        }
      />

      {cards.length === 0 ? (
        <Tarjeta style={{ padding: 40, textAlign: "center", background: T.bg1 }}>
          <Vacio text="Aún no has creado tarjetas digitales para tu equipo. Crea la tuya en 10 segundos y obtén su código QR para reuniones y firmas de correo." />
          <div style={{ marginTop: 14 }}>
            <Btn onClick={() => abrirCrear(db.usuario)}><Ico k="qr" size={14} /> Crear mi Tarjeta Digital</Btn>
          </div>
        </Tarjeta>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(330px, 1fr))", gap: 14 }}>
          {cards.map(c => {
            const url = buildCardPublicUrl(c.slug || c.id);
            const th = THEMES[c.tema] || THEMES.oscuro;
            const initials = String(c.nombre || "E").split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase();
            return (
              <Tarjeta key={c.id} style={{ padding: 0, overflow: "hidden", background: T.bg1, display: "flex", flexDirection: "column" }}>
                {/* Mini preview ejecutiva */}
                <div style={{ background: th.bg, color: th.text, padding: "18px 18px 16px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", gap: 14 }}>
                  {c.foto ? (
                    <img src={c.foto} alt={c.nombre} style={{ width: 54, height: 54, borderRadius: "50%", objectFit: "cover", border: "2px solid rgba(255,255,255,0.25)", flexShrink: 0 }} />
                  ) : (
                    <div style={{ width: 54, height: 54, borderRadius: "50%", background: th.bg === "#FFFFFF" ? "#0F172A" : "rgba(255,255,255,0.14)", color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 17, flexShrink: 0 }}>
                      {initials}
                    </div>
                  )}
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 15.5, fontWeight: 800, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.nombre}</div>
                    <div style={{ fontSize: 12, opacity: 0.78, marginTop: 2 }}>{c.cargo || "Ejecutivo"}</div>
                    <div style={{ fontSize: 11, opacity: 0.65, marginTop: 1 }}>{c.empresa || orgName}</div>
                  </div>
                </div>

                {/* Detalles y acciones */}
                <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10, flex: 1 }}>
                  <div style={{ fontSize: 12, color: T.whiteDim, display: "flex", flexDirection: "column", gap: 3 }}>
                    {c.telefono && <span>WhatsApp / Tel: <strong style={{ color: T.whiteOff }}>{c.telefono}</strong></span>}
                    {c.email && <span>Correo: <strong style={{ color: T.whiteOff }}>{c.email}</strong></span>}
                    <span style={{ fontSize: 11, fontFamily: "monospace", color: T.whiteDim, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      #/card/{c.slug}
                    </span>
                  </div>

                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: "auto", paddingTop: 6, borderTop: `1px solid ${T.border}` }}>
                    <Btn size="sm" onClick={() => setQrModalCard(c)}>
                      <Ico k="qr" size={12} /> Ver QR
                    </Btn>
                    <Btn size="sm" variant="secundario" onClick={() => window.open(url, "_blank")}>
                      <Ico k="eye" size={12} /> Abrir
                    </Btn>
                    <Btn size="sm" variant="secundario" onClick={async () => {
                      try { await navigator.clipboard.writeText(url); sileo.success("Enlace copiado"); } catch (_) { window.prompt("Copia el enlace:", url); }
                    }}>
                      <Ico k="copy" size={12} /> Link
                    </Btn>
                    <Btn size="sm" variant="secundario" onClick={() => abrirWaCard(c)}>
                      <Ico k="phone" size={12} /> WA
                    </Btn>
                    <Btn size="sm" variant="secundario" onClick={() => copiarFirmaCorreo(c)} title="Copiar firma para correo">
                      <Ico k="mail" size={12} />
                    </Btn>
                    <Btn size="sm" variant="secundario" onClick={() => abrirEditar(c)}>
                      <Ico k="edit" size={12} />
                    </Btn>
                    {eliminarDeSupa && (
                      <Btn size="sm" variant="fantasma" style={{ color: T.red, marginLeft: "auto" }} onClick={() => {
                        if (confirm(`¿Eliminar la tarjeta digital de ${c.nombre}?`)) eliminarDeSupa("tarjetas_digitales", c.id);
                      }}>
                        <Ico k="trash" size={12} />
                      </Btn>
                    )}
                  </div>
                </div>
              </Tarjeta>
            );
          })}
        </div>
      )}

      {/* MODAL CREAR / EDITAR TARJETA */}
      <Modal open={showModal} onClose={() => setShowModal(false)} title={form.id ? "Editar Tarjeta Digital" : "Nueva Tarjeta Digital Corporativa"} width={620}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, padding: 12, borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}` }}>
            {form.foto ? (
              <img src={form.foto} alt="Foto" style={{ width: 58, height: 58, borderRadius: "50%", objectFit: "cover" }} />
            ) : (
              <div style={{ width: 58, height: 58, borderRadius: "50%", background: T.bg2, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, color: T.white }}>
                {(form.nombre || "E").slice(0, 2).toUpperCase()}
              </div>
            )}
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: T.white }}>Foto del Ejecutivo</div>
              <div style={{ fontSize: 11.5, color: T.whiteDim }}>Se recorta automáticamente en formato cuadrado profesional.</div>
            </div>
            <label style={{ padding: "7px 12px", borderRadius: 7, background: T.bg2, border: `1px solid ${T.border}`, fontSize: 12, fontWeight: 700, color: T.white, cursor: "pointer" }}>
              Cambiar foto
              <input type="file" accept="image/*" onChange={handlePhotoUpload} style={{ display: "none" }} />
            </label>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Nombre Completo *">
              <Inp value={form.nombre} onChange={e => setForm(p => ({ ...p, nombre: e.target.value }))} placeholder="Ej. Dilan Coronado" />
            </Campo>
            <Campo label="Cargo / Puesto">
              <Inp value={form.cargo} onChange={e => setForm(p => ({ ...p, cargo: e.target.value }))} placeholder="Director Comercial" />
            </Campo>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Empresa">
              <Inp value={form.empresa} onChange={e => setForm(p => ({ ...p, empresa: e.target.value }))} />
            </Campo>
            <Campo label="Enlace personalizado (slug) *">
              <Inp value={form.slug} onChange={e => setForm(p => ({ ...p, slug: e.target.value }))} placeholder="dilan-coronado" />
            </Campo>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="WhatsApp / Teléfono">
              <Inp value={form.telefono} onChange={e => setForm(p => ({ ...p, telefono: e.target.value }))} placeholder="+593 99 123 4567" />
            </Campo>
            <Campo label="Correo corporativo">
              <Inp value={form.email} onChange={e => setForm(p => ({ ...p, email: e.target.value }))} placeholder="nombre@ensing.lat" />
            </Campo>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Sitio Web (opcional)">
              <Inp value={form.sitio_web} onChange={e => setForm(p => ({ ...p, sitio_web: e.target.value }))} placeholder="https://ensing.lat" />
            </Campo>
            <Campo label="Ciudad / Ubicación">
              <Inp value={form.ciudad} onChange={e => setForm(p => ({ ...p, ciudad: e.target.value }))} placeholder="Quito, Ecuador" />
            </Campo>
          </div>

          <Campo label="Presentación breve">
            <Inp value={form.bio} onChange={e => setForm(p => ({ ...p, bio: e.target.value }))} placeholder="Especialistas en seguridad electrónica y desarrollo de software..." />
          </Campo>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
            <Campo label="Estilo visual">
              <Sel value={form.tema} onChange={e => setForm(p => ({ ...p, tema: e.target.value }))}>
                {Object.entries(THEMES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </Sel>
            </Campo>
            <Campo label="Agenda de Citas vinculada">
              <Sel value={form.booking_slug} onChange={e => setForm(p => ({ ...p, booking_slug: e.target.value }))}>
                <option value="">— Ninguna —</option>
                {(db.booking_links || []).map(b => <option key={b.id} value={b.slug}>{b.titulo}</option>)}
              </Sel>
            </Campo>
            <Campo label="Catálogo Público vinculado">
              <Sel value={form.catalog_slug} onChange={e => setForm(p => ({ ...p, catalog_slug: e.target.value }))}>
                <option value="">— Ninguno —</option>
                {(db.catalogos_publicos || []).map(cat => <option key={cat.id} value={cat.slug}>{cat.titulo}</option>)}
              </Sel>
            </Campo>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Pipeline para solicitudes recibidas">
              <Sel value={form.pipeline_id} onChange={e => {
                const pl = (db.pipelines || []).find(x => x.id === e.target.value);
                setForm(p => ({ ...p, pipeline_id: e.target.value, etapa_id: pl?.etapas?.[0]?.id || "" }));
              }}>
                <option value="">Pipeline principal</option>
                {(db.pipelines || []).map(pl => <option key={pl.id} value={pl.id}>{pl.nombre}</option>)}
              </Sel>
            </Campo>
            <Campo label="Etapa inicial">
              <Sel value={form.etapa_id} onChange={e => setForm(p => ({ ...p, etapa_id: e.target.value }))}>
                {(selectedPipeline?.etapas || []).map(et => <option key={et.id} value={et.id}>{et.nombre}</option>)}
              </Sel>
            </Campo>
          </div>

          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: T.whiteOff, cursor: "pointer" }}>
            <input type="checkbox" checked={form.mostrar_formulario !== false} onChange={e => setForm(p => ({ ...p, mostrar_formulario: e.target.checked }))} style={{ width: 15, height: 15, accentColor: T.teal }} />
            Mostrar formulario rápido "Solicitar Cotización" (crea Lead automático asignado a este ejecutivo)
          </label>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 6 }}>
            <Btn variant="secundario" onClick={() => setShowModal(false)}>Cancelar</Btn>
            <Btn onClick={guardarTarjeta} disabled={saving}>{saving ? "Guardando..." : form.id ? "Guardar Cambios" : "Publicar Tarjeta"}</Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL CÓDIGO QR */}
      <Modal open={Boolean(qrModalCard)} onClose={() => setQrModalCard(null)} title={`Código QR · ${qrModalCard?.nombre || ""}`} width={420}>
        {qrModalCard && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, textAlign: "center" }}>
            <QrBox url={buildCardPublicUrl(qrModalCard.slug || qrModalCard.id)} size={230} />
            <div>
              <div style={{ fontSize: 15, fontWeight: 800, color: T.white }}>{qrModalCard.nombre}</div>
              <div style={{ fontSize: 12, color: T.whiteDim }}>{qrModalCard.cargo} · {qrModalCard.empresa || orgName}</div>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
              <Btn size="sm" onClick={() => downloadQrPng(buildCardPublicUrl(qrModalCard.slug || qrModalCard.id), `QR_${slugifyClean(qrModalCard.nombre)}`)}>
                <Ico k="download" size={13} /> Descargar QR PNG
              </Btn>
              <Btn size="sm" variant="secundario" onClick={async () => {
                const u = buildCardPublicUrl(qrModalCard.slug || qrModalCard.id);
                try { await navigator.clipboard.writeText(u); sileo.success("Enlace copiado"); } catch (_) {}
              }}>
                <Ico k="copy" size={13} /> Copiar Enlace
              </Btn>
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL WHATSAPP */}
      <Modal open={Boolean(waModal)} onClose={() => setWaModal(null)} title={waModal?.title || "Compartir por WhatsApp"} width={500}>
        {waModal && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {waAccs.length > 0 && (
              <Campo label="Cuenta WhatsApp">
                <Sel value={waModal.accountId} onChange={e => setWaModal(m => ({ ...m, accountId: e.target.value }))}>
                  {waAccs.map(a => <option key={a.id} value={a.id}>{a.nombre || a.phone || a.id}</option>)}
                </Sel>
              </Campo>
            )}
            <Campo label="Teléfono destinatario (opcional para abrir WA Web)">
              <Inp value={waModal.phone} onChange={e => setWaModal(m => ({ ...m, phone: e.target.value }))} placeholder="+593 9..." />
            </Campo>
            <Campo label="Mensaje">
              <textarea rows={6} value={waModal.texto} onChange={e => setWaModal(m => ({ ...m, texto: e.target.value }))} style={{ width: "100%", boxSizing: "border-box", padding: 10, borderRadius: 8, border: `1px solid ${T.border}`, background: T.bg0, color: T.white, fontSize: 12.5, fontFamily: "inherit" }} />
            </Campo>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Btn variant="secundario" onClick={() => setWaModal(null)}>Cancelar</Btn>
              <Btn onClick={confirmarWa} disabled={sendingWa}>{sendingWa ? "Enviando..." : "Enviar"}</Btn>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

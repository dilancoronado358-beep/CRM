import { useState, useMemo, useRef, useEffect } from "react";
import { T } from "../theme";
import { uid, money, getApiUrl } from "../utils";
import { Btn, Inp, Sel, Campo, Modal, Tarjeta, EncabezadoSeccion, Ico, Vacio } from "../components/ui";
import { sileo } from "../utils/sileo";
import { getAccessibleWhatsAppAccounts } from "../utils/whatsappAccess";
import { buildCatalogPublicUrl, slugifyClean, renderStyledQr, downloadQrPng } from "../utils/qrHelper";

function compressItemImg(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Error leyendo imagen"));
    reader.onload = (ev) => {
      const img = new Image();
      img.onerror = () => reject(new Error("Imagen inválida"));
      img.onload = () => {
        const scale = Math.min(1, 640 / Math.max(img.width || 1, img.height || 1));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.76));
      };
      img.src = ev.target?.result;
    };
    reader.readAsDataURL(file);
  });
}

function CatalogQr({ url }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current && url) renderStyledQr(ref.current, url, { size: 220, color: "#0F172A" });
  }, [url]);
  return (
    <div style={{ display: "inline-flex", padding: 12, borderRadius: 12, background: "#FFFFFF", border: `1px solid ${T.border}` }}>
      <div ref={ref} style={{ width: 220, height: 220 }} />
    </div>
  );
}

export const CatalogoPublicoAdmin = ({ db, guardarEnSupa, eliminarDeSupa }) => {
  const [showModal, setShowModal] = useState(false);
  const [qrCatalog, setQrCatalog] = useState(null);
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

  const catalogos = useMemo(
    () => (db.catalogos_publicos || []).slice().sort((a, b) => new Date(b.creado || 0) - new Date(a.creado || 0)),
    [db.catalogos_publicos]
  );

  const defaultForm = () => {
    const firstPipe = (db.pipelines || [])[0];
    return {
      id: null,
      titulo: `Catálogo de Soluciones ${orgName}`,
      subtitulo: "Selecciona los servicios o soluciones que necesitas y recibe tu cotización formal inmediata.",
      slug: slugifyClean(orgName) + "-" + uid().slice(0, 3),
      empresa: orgName,
      whatsapp: db.usuario?.telefono || "",
      responsable: db.usuario?.name || "",
      responsable_id: db.usuario?.id || "",
      pipeline_id: firstPipe?.id || "",
      etapa_id: firstPipe?.etapas?.[0]?.id || "",
      mostrar_precios: true,
      activo: true,
      items: []
    };
  };

  const [form, setForm] = useState(defaultForm);
  const [newItem, setNewItem] = useState({ nombre: "", categoria: "Servicios", descripcion: "", precio: 0, mostrar_precio: true, destacado: "", imagen: "" });

  const abrirNuevo = () => {
    const f = defaultForm();
    // Pre-poblar desde productos activos si existen
    const prods = (db.productos || []).filter(p => p && p.activo !== false).slice(0, 20);
    f.items = prods.map(p => ({
      id: "ci_" + uid(),
      producto_id: p.id,
      nombre: p.nombre || "Servicio",
      categoria: p.categoria || "Servicios",
      descripcion: p.descripcion || "",
      precio: Number(p.precio) || 0,
      mostrar_precio: Number(p.precio) > 0,
      destacado: "",
      imagen: ""
    }));
    setForm(f);
    setShowModal(true);
  };

  const abrirEditar = (cat) => {
    setForm({ ...defaultForm(), ...cat, items: Array.isArray(cat.items) ? cat.items : [] });
    setShowModal(true);
  };

  const importarDesdeProductos = () => {
    const existingIds = new Set((form.items || []).map(i => i.producto_id).filter(Boolean));
    const existingNames = new Set((form.items || []).map(i => String(i.nombre || "").toLowerCase()));
    const toAdd = (db.productos || [])
      .filter(p => p && p.activo !== false && !existingIds.has(p.id) && !existingNames.has(String(p.nombre || "").toLowerCase()))
      .map(p => ({
        id: "ci_" + uid(),
        producto_id: p.id,
        nombre: p.nombre || "Servicio",
        categoria: p.categoria || "Servicios",
        descripcion: p.descripcion || "",
        precio: Number(p.precio) || 0,
        mostrar_precio: Number(p.precio) > 0,
        destacado: "",
        imagen: ""
      }));
    if (toAdd.length === 0) return sileo.info("Todos tus productos activos ya están en este catálogo.");
    setForm(f => ({ ...f, items: [...(f.items || []), ...toAdd] }));
    sileo.success(`${toAdd.length} producto(s) importados del catálogo`);
  };

  const agregarItemManual = () => {
    if (!newItem.nombre.trim()) return sileo.error("Indica el nombre del servicio o producto.");
    const item = {
      id: "ci_" + uid(),
      nombre: newItem.nombre.trim(),
      categoria: newItem.categoria.trim() || "Servicios",
      descripcion: newItem.descripcion.trim(),
      precio: Math.max(0, Number(newItem.precio) || 0),
      mostrar_precio: Boolean(newItem.mostrar_precio),
      destacado: newItem.destacado.trim(),
      imagen: newItem.imagen || ""
    };
    setForm(f => ({ ...f, items: [...(f.items || []), item] }));
    setNewItem({ nombre: "", categoria: "Servicios", descripcion: "", precio: 0, mostrar_precio: true, destacado: "", imagen: "" });
  };

  const handleUploadNewItemImg = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const dataUrl = await compressItemImg(file);
      setNewItem(p => ({ ...p, imagen: dataUrl }));
    } catch (err) {
      sileo.error(err?.message || "Error procesando imagen");
    }
  };

  const guardarCatalogo = async () => {
    if (savingRef.current) return;
    if (!form.titulo.trim()) return sileo.error("Indica un título para el catálogo.");
    if ((form.items || []).length === 0) return sileo.error("Agrega al menos un servicio o producto al catálogo.");
    const cleanSlug = slugifyClean(form.slug || form.titulo) || ("cat-" + uid().slice(0, 5));
    const dup = catalogos.find(c => c.slug === cleanSlug && c.id !== form.id);
    if (dup) return sileo.error(`El enlace "${cleanSlug}" ya está ocupado por otro catálogo.`);

    savingRef.current = true;
    setSaving(true);
    try {
      const existing = form.id ? catalogos.find(c => c.id === form.id) : null;
      const rec = {
        ...(existing || {}),
        ...form,
        id: existing?.id || ("cat_" + uid()),
        slug: cleanSlug,
        titulo: form.titulo.trim(),
        subtitulo: form.subtitulo.trim(),
        empresa: form.empresa.trim() || orgName,
        whatsapp: form.whatsapp.trim(),
        items: form.items,
        creado: existing?.creado || new Date().toISOString()
      };
      const { error } = await guardarEnSupa("catalogos_publicos", rec);
      if (!error) {
        sileo.success(existing ? "Catálogo público actualizado" : "Catálogo público publicado");
        setShowModal(false);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const abrirWaCatalogo = (cat) => {
    const url = buildCatalogPublicUrl(cat.slug || cat.id);
    const activeWa = waAccs.find(a => a.estado === "conectado" || a.ready) || waAccs[0];
    setWaModal({
      title: `Compartir Catálogo · ${cat.titulo}`,
      phone: "",
      accountId: activeWa?.id || "",
      texto: `Hola, le compartimos nuestro *${cat.titulo}*.\n\nPuede revisar nuestras soluciones, seleccionar los servicios de su interés y solicitar una cotización inmediata aquí:\n${url}`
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
          sileo.success("Catálogo enviado por WhatsApp");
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

  const selectedPipe = (db.pipelines || []).find(p => p.id === form.pipeline_id);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <EncabezadoSeccion
        title="Catálogo y Cotizador Web Público"
        sub="Comparte una vitrina ejecutiva donde tus clientes eligen servicios o paquetes y envían su solicitud directa a tu Pipeline"
        actions={
          <Btn size="sm" onClick={abrirNuevo}>
            <Ico k="plus" size={14} /> Nuevo Catálogo Público
          </Btn>
        }
      />

      {catalogos.length === 0 ? (
        <Tarjeta style={{ padding: 40, textAlign: "center", background: T.bg1 }}>
          <Vacio text="Aún no has publicado un catálogo interactivo. Crea uno a partir de tus productos actuales y compártelo por WhatsApp o redes sociales." />
          <div style={{ marginTop: 14 }}>
            <Btn onClick={abrirNuevo}><Ico k="store" size={14} /> Crear primer Catálogo Público</Btn>
          </div>
        </Tarjeta>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))", gap: 14 }}>
          {catalogos.map(cat => {
            const url = buildCatalogPublicUrl(cat.slug || cat.id);
            const catsCount = new Set((cat.items || []).map(i => i.categoria).filter(Boolean)).size;
            return (
              <Tarjeta key={cat.id} style={{ padding: 16, background: T.bg1, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                  <div>
                    <div style={{ fontSize: 15.5, fontWeight: 800, color: T.white }}>{cat.titulo}</div>
                    <div style={{ fontSize: 12, color: T.whiteDim, marginTop: 2 }}>{cat.subtitulo}</div>
                  </div>
                  <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 99, background: T.bg2, color: T.whiteOff, whiteSpace: "nowrap" }}>
                    {(cat.items || []).length} ítems
                  </span>
                </div>

                <div style={{ fontSize: 11.5, color: T.whiteDim }}>
                  {catsCount} categoría{catsCount === 1 ? "" : "s"} · {cat.mostrar_precios !== false ? "Con precios visibles" : "Modo cotizar precio"} · <span style={{ fontFamily: "monospace" }}>#/catalogo/{cat.slug}</span>
                </div>

                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: "auto", paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
                  <Btn size="sm" onClick={() => window.open(url, "_blank")}><Ico k="eye" size={12} /> Abrir</Btn>
                  <Btn size="sm" variant="secundario" onClick={async () => {
                    try { await navigator.clipboard.writeText(url); sileo.success("Enlace del catálogo copiado"); } catch (_) { window.prompt("Copia el enlace:", url); }
                  }}><Ico k="copy" size={12} /> Copiar Link</Btn>
                  <Btn size="sm" variant="secundario" onClick={() => setQrCatalog(cat)}><Ico k="qr" size={12} /> QR</Btn>
                  <Btn size="sm" variant="secundario" onClick={() => abrirWaCatalogo(cat)}><Ico k="phone" size={12} /> WA</Btn>
                  <Btn size="sm" variant="secundario" onClick={() => abrirEditar(cat)}><Ico k="edit" size={12} /></Btn>
                  {eliminarDeSupa && (
                    <Btn size="sm" variant="fantasma" style={{ color: T.red, marginLeft: "auto" }} onClick={() => {
                      if (confirm(`¿Eliminar el catálogo "${cat.titulo}"?`)) eliminarDeSupa("catalogos_publicos", cat.id);
                    }}><Ico k="trash" size={12} /></Btn>
                  )}
                </div>
              </Tarjeta>
            );
          })}
        </div>
      )}

      {/* MODAL EDITOR DE CATÁLOGO */}
      <Modal open={showModal} onClose={() => setShowModal(false)} title={form.id ? "Editar Catálogo Público" : "Nuevo Catálogo / Cotizador Web"} width={740}>
        <div style={{ display: "flex", flexDirection: "column", gap: 13 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 10 }}>
            <Campo label="Título del Catálogo *">
              <Inp value={form.titulo} onChange={e => setForm(p => ({ ...p, titulo: e.target.value }))} />
            </Campo>
            <Campo label="Enlace público (slug) *">
              <Inp value={form.slug} onChange={e => setForm(p => ({ ...p, slug: e.target.value }))} placeholder="soluciones-ensing" />
            </Campo>
          </div>

          <Campo label="Descripción / Subtítulo corporativo">
            <Inp value={form.subtitulo} onChange={e => setForm(p => ({ ...p, subtitulo: e.target.value }))} />
          </Campo>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
            <Campo label="WhatsApp comercial">
              <Inp value={form.whatsapp} onChange={e => setForm(p => ({ ...p, whatsapp: e.target.value }))} placeholder="+593 9..." />
            </Campo>
            <Campo label="Pipeline destino">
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
                {(selectedPipe?.etapas || []).map(et => <option key={et.id} value={et.id}>{et.nombre}</option>)}
              </Sel>
            </Campo>
          </div>

          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: T.whiteOff, cursor: "pointer" }}>
            <input type="checkbox" checked={form.mostrar_precios !== false} onChange={e => setForm(p => ({ ...p, mostrar_precios: e.target.checked }))} style={{ width: 15, height: 15, accentColor: T.teal }} />
            Mostrar precios en el catálogo público (si lo desactivas, todos mostrarán "Solicitar cotización")
          </label>

          {/* ÍTEMS DEL CATÁLOGO */}
          <div style={{ padding: 12, borderRadius: 9, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <strong style={{ fontSize: 13, color: T.white }}>Servicios / Productos incluidos ({(form.items || []).length})</strong>
              <Btn size="sm" variant="secundario" onClick={importarDesdeProductos}>
                <Ico k="download" size={12} /> Importar desde Catálogo CRM
              </Btn>
            </div>

            {(form.items || []).length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 210, overflowY: "auto" }}>
                {(form.items || []).map(it => (
                  <div key={it.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 7, background: T.bg1, border: `1px solid ${T.border}` }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flex: 1 }}>
                      {it.imagen && <img src={it.imagen} alt={it.nombre} style={{ width: 38, height: 38, borderRadius: 6, objectFit: "cover", flexShrink: 0 }} />}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: T.white }}>{it.nombre} {it.destacado ? `· ${it.destacado}` : ""}</div>
                        <div style={{ fontSize: 11, color: T.whiteDim }}>{it.categoria} · {it.mostrar_precio !== false && Number(it.precio) > 0 ? money(it.precio) : "Bajo cotización"}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setForm(f => ({ ...f, items: f.items.filter(x => x.id !== it.id) }))}
                      style={{ background: "none", border: "none", color: T.red, cursor: "pointer", padding: 4 }}
                    >
                      <Ico k="trash" size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Agregar nuevo ítem manual */}
            <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr 110px", gap: 6, paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
              <Inp value={newItem.nombre} onChange={e => setNewItem(p => ({ ...p, nombre: e.target.value }))} placeholder="Nombre servicio / paquete *" />
              <Inp value={newItem.categoria} onChange={e => setNewItem(p => ({ ...p, categoria: e.target.value }))} placeholder="Categoría (ej. CCTV, Software)" />
              <Inp type="number" min={0} value={newItem.precio} onChange={e => setNewItem(p => ({ ...p, precio: e.target.value }))} placeholder="Precio $" />
              <Inp value={newItem.descripcion} onChange={e => setNewItem(p => ({ ...p, descripcion: e.target.value }))} placeholder="Descripción breve y beneficios incluidos..." style={{ gridColumn: "1 / 3" }} />
              <Inp value={newItem.destacado} onChange={e => setNewItem(p => ({ ...p, destacado: e.target.value }))} placeholder="Etiqueta (ej. Popular)" />
              <div style={{ gridColumn: "1 / -1", display: "flex", gap: 8, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
                <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  <label style={{ padding: "5px 10px", borderRadius: 6, background: T.bg2, border: `1px solid ${T.border}`, fontSize: 11.5, fontWeight: 600, color: T.white, cursor: "pointer" }}>
                    {newItem.imagen ? "Imagen cargada (Cambiar)" : "Subir foto opcional"}
                    <input type="file" accept="image/*" onChange={handleUploadNewItemImg} style={{ display: "none" }} />
                  </label>
                  <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11.5, color: T.whiteDim, cursor: "pointer" }}>
                    <input type="checkbox" checked={newItem.mostrar_precio} onChange={e => setNewItem(p => ({ ...p, mostrar_precio: e.target.checked }))} />
                    Mostrar precio
                  </label>
                </div>
                <Btn size="sm" variant="secundario" onClick={agregarItemManual}>
                  <Ico k="plus" size={12} /> Agregar al catálogo
                </Btn>
              </div>
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <Btn variant="secundario" onClick={() => setShowModal(false)}>Cancelar</Btn>
            <Btn onClick={guardarCatalogo} disabled={saving}>{saving ? "Guardando..." : form.id ? "Guardar Cambios" : "Publicar Catálogo"}</Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL QR */}
      <Modal open={Boolean(qrCatalog)} onClose={() => setQrCatalog(null)} title={`Código QR · ${qrCatalog?.titulo || ""}`} width={400}>
        {qrCatalog && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, textAlign: "center" }}>
            <CatalogQr url={buildCatalogPublicUrl(qrCatalog.slug || qrCatalog.id)} />
            <Btn size="sm" onClick={() => downloadQrPng(buildCatalogPublicUrl(qrCatalog.slug || qrCatalog.id), `QR_Catalogo_${slugifyClean(qrCatalog.slug || qrCatalog.titulo)}`)}>
              <Ico k="download" size={13} /> Descargar QR PNG
            </Btn>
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
            <Campo label="Teléfono destinatario">
              <Inp value={waModal.phone} onChange={e => setWaModal(m => ({ ...m, phone: e.target.value }))} placeholder="+593 9..." />
            </Campo>
            <Campo label="Mensaje">
              <textarea rows={5} value={waModal.texto} onChange={e => setWaModal(m => ({ ...m, texto: e.target.value }))} style={{ width: "100%", boxSizing: "border-box", padding: 10, borderRadius: 8, border: `1px solid ${T.border}`, background: T.bg0, color: T.white, fontSize: 12.5, fontFamily: "inherit" }} />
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

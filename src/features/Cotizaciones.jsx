import { useState, useMemo } from "react";
import { T } from "../theme";
import { money, uid, fdate, getApiUrl } from "../utils";
import { Btn, Ico, Tarjeta, Modal, Inp, Sel, Campo, EncabezadoSeccion, Vacio } from "../components/ui";
import { sileo } from "../utils/sileo";
import { getAccessibleWhatsAppAccounts } from "../utils/whatsappAccess";
import { downloadProposalPdf } from "../utils/proposalPdf";
import { useIsMobile } from "../hooks/useIsMobile";

export const buildPropuestaLink = (token) => {
  if (typeof window === "undefined") return `#/propuesta/${token}`;
  return `${window.location.origin}${window.location.pathname}#/propuesta/${token}`;
};

export const Cotizaciones = ({ db, deal = null, guardarEnSupa, eliminarDeSupa }) => {
  const isMobile = useIsMobile(820);
  const embedded = Boolean(deal);
  const [showForm, setShowForm] = useState(false);
  const [filterEstado, setFilterEstado] = useState("todas");
  const [sendingWaId, setSendingWaId] = useState(null);
  const [waConfirm, setWaConfirm] = useState(null);

  const waAccs = useMemo(
    () => getAccessibleWhatsAppAccounts(db.whatsapp_accounts, db.usuario),
    [db.whatsapp_accounts, db.usuario]
  );

  const orgActual = (db.organizacion || []).find(o => o.id === db.usuario?.org_id);
  const orgName = orgActual?.nombre || db.empresaConfigs?.nombre || "Ensing CRM";

  const makeDefaultCot = (targetDeal = deal) => ({
    numero: `COT-${Math.floor(1000 + Math.random() * 9000)}`,
    deal_id: targetDeal?.id || "",
    fecha: new Date().toISOString().slice(0, 10),
    validez_dias: 15,
    descuento_pct: 0,
    impuesto_pct: 0,
    notas: "Gracias por su confianza. Al aceptar y firmar esta propuesta iniciaremos de inmediato.",
    items: targetDeal?.valor > 0
      ? [{ desc: targetDeal.titulo || "Servicio profesional", qty: 1, precio: Number(targetDeal.valor) || 0 }]
      : [{ desc: "", qty: 1, precio: 0 }]
  });

  const [nuevaCot, setNuevaCot] = useState(() => makeDefaultCot(deal));

  const cotsList = useMemo(() => {
    return (db.cotizaciones || [])
      .filter(c => c && (!deal || c.deal_id === deal.id))
      .filter(c => {
        if (filterEstado === "todas") return true;
        if (filterEstado === "aceptada") return c.estado === "aceptada";
        return c.estado !== "aceptada";
      })
      .sort((a, b) => new Date(b.creado || b.fecha || 0) - new Date(a.creado || a.fecha || 0));
  }, [db.cotizaciones, deal?.id, filterEstado]);

  const calcTotals = (items, descPct = 0, impPct = 0) => {
    const subtotal = (items || []).reduce((s, it) => s + (Number(it.qty || 0) * Number(it.precio || 0)), 0);
    const descuento = subtotal * (Math.max(0, Math.min(100, Number(descPct) || 0)) / 100);
    const base = Math.max(0, subtotal - descuento);
    const impuesto = base * (Math.max(0, Math.min(100, Number(impPct) || 0)) / 100);
    return { subtotal, descuento, impuesto, total: Math.round((base + impuesto) * 100) / 100 };
  };

  const totalsPreview = calcTotals(nuevaCot.items, nuevaCot.descuento_pct, nuevaCot.impuesto_pct);

  const agregarItem = () => {
    setNuevaCot(prev => ({ ...prev, items: [...prev.items, { desc: "", qty: 1, precio: 0 }] }));
  };

  const agregarDesdeCatalogo = (prodId) => {
    const prod = (db.productos || []).find(p => p.id === prodId);
    if (!prod) return;
    setNuevaCot(prev => {
      const cleaned = prev.items.filter(it => it.desc.trim() !== "" || Number(it.precio) > 0);
      return {
        ...prev,
        items: [...cleaned, { desc: prod.nombre || prod.titulo || "Producto", qty: 1, precio: Number(prod.precio) || 0 }]
      };
    });
  };

  const updateItem = (idx, key, val) => {
    setNuevaCot(prev => ({
      ...prev,
      items: prev.items.map((it, i) => i === idx ? { ...it, [key]: val } : it)
    }));
  };

  const quitarItem = (idx) => {
    setNuevaCot(prev => ({
      ...prev,
      items: prev.items.length > 1 ? prev.items.filter((_, i) => i !== idx) : prev.items
    }));
  };

  const guardar = async () => {
    const validItems = nuevaCot.items.filter(it => it.desc.trim() !== "");
    if (validItems.length === 0) return sileo.error("Agrega al menos un ítem con descripción.");

    const linkedDeal = deal || (db.deals || []).find(d => d.id === nuevaCot.deal_id) || null;
    const linkedContact = linkedDeal ? (db.contactos || []).find(c => c.id === linkedDeal.contacto_id) : null;
    const t = calcTotals(validItems, nuevaCot.descuento_pct, nuevaCot.impuesto_pct);
    const token = "p" + uid();

    const final = {
      id: "cot" + uid(),
      token,
      numero: nuevaCot.numero.trim() || `COT-${Math.floor(1000 + Math.random() * 9000)}`,
      deal_id: linkedDeal?.id || null,
      deal_titulo: linkedDeal?.titulo || "",
      pipeline_id: linkedDeal?.pipeline_id || null,
      contacto_id: linkedContact?.id || null,
      cliente_nombre: linkedContact?.nombre || linkedDeal?.titulo || "Cliente",
      cliente_email: linkedContact?.email || "",
      cliente_telefono: linkedContact?.telefono || "",
      empresa_emisora: orgName,
      vendedor_id: db.usuario?.id || "",
      vendedor_nombre: db.usuario?.name || "Ejecutivo",
      fecha: nuevaCot.fecha,
      validez_dias: Number(nuevaCot.validez_dias) || 15,
      descuento_pct: Number(nuevaCot.descuento_pct) || 0,
      impuesto_pct: Number(nuevaCot.impuesto_pct) || 0,
      notas: nuevaCot.notas || "",
      items: validItems,
      subtotal: t.subtotal,
      descuento: t.descuento,
      impuesto: t.impuesto,
      total: t.total,
      estado: "enviada",
      creado: new Date().toISOString()
    };

    const { error } = await guardarEnSupa("cotizaciones", final);
    if (!error) {
      sileo.success("Propuesta creada y lista para compartir");
      setShowForm(false);
      setNuevaCot(makeDefaultCot(deal));
    }
  };

  const copiarLink = async (c) => {
    const url = buildPropuestaLink(c.token || c.id);
    try {
      await navigator.clipboard.writeText(url);
      sileo.success("Enlace copiado al portapapeles");
    } catch (_) {
      window.prompt("Copia el enlace de la propuesta:", url);
    }
  };

  const abrirConfirmacionWhatsApp = (c) => {
    const url = buildPropuestaLink(c.token || c.id);
    const linkedDeal = (db.deals || []).find(d => d.id === c.deal_id) || deal;
    const contact = (db.contactos || []).find(ct => ct.id === (c.contacto_id || linkedDeal?.contacto_id));
    const phone = c.cliente_telefono || contact?.telefono || "";
    const clienteNombre = c.cliente_nombre || contact?.nombre || "Cliente";
    const texto = `Hola ${clienteNombre}, te comparto tu propuesta *${c.numero}* por *${money(c.total)}*.\n\nPuedes revisarla, aceptarla y firmarla en 1 clic aquí:\n${url}`;
    const activeWa = waAccs.find(a => a.estado === "conectado" || a.ready) || waAccs[0];

    setWaConfirm({
      cot: c,
      clienteNombre,
      phone,
      accountId: activeWa?.id || "",
      texto
    });
  };

  const confirmarEnvioWhatsApp = async () => {
    if (!waConfirm?.cot) return;
    const { cot: c, clienteNombre, phone, accountId, texto } = waConfirm;
    const cleanPhone = String(phone || "").trim();
    const cleanText = String(texto || "").trim();
    if (!cleanText) return sileo.error("El mensaje no puede estar vacío.");

    const chosenAcc = waAccs.find(a => String(a.id) === String(accountId))
      || waAccs.find(a => a.estado === "conectado" || a.ready)
      || waAccs[0];

    if (chosenAcc && cleanPhone) {
      setSendingWaId(c.id);
      try {
        const res = await fetch(`${getApiUrl(db)}/api/whatsapp/send`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            accountId: chosenAcc.id,
            phone: cleanPhone,
            text: cleanText,
            dealId: c.deal_id || null,
            org_id: db.usuario?.org_id
          })
        });
        const j = await res.json().catch(() => ({}));
        if (res.ok && j.ok) {
          sileo.success(`Propuesta enviada por WhatsApp a ${clienteNombre}`);
          if (c.estado === "borrador") {
            guardarEnSupa("cotizaciones", { ...c, estado: "enviada" }).catch(() => {});
          }
          setWaConfirm(null);
          return;
        }
        sileo.error(j.error || "No se pudo enviar por el CRM. Se abrirá WhatsApp Web.");
      } catch (_) {
        sileo.error("Error de conexión con WhatsApp del CRM. Se abrirá WhatsApp Web.");
      } finally {
        setSendingWaId(null);
      }
    }

    // Fallback instantáneo: abrir WhatsApp Web / App con mensaje prellenado
    const cleanNum = cleanPhone.replace(/\D/g, "");
    const waUrl = cleanNum
      ? `https://wa.me/${cleanNum}?text=${encodeURIComponent(cleanText)}`
      : `https://wa.me/?text=${encodeURIComponent(cleanText)}`;
    window.open(waUrl, "_blank", "noopener,noreferrer");
    setWaConfirm(null);
  };

  const imprimir = (c) => {
    try {
      downloadProposalPdf(c, orgName);
      sileo.success(`PDF ${c.numero} descargado`);
    } catch (e) {
      sileo.error("No se pudo generar el PDF: " + (e?.message || e));
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: embedded ? 12 : 16, padding: embedded ? 14 : 0 }}>
      {!embedded ? (
        <EncabezadoSeccion
          title="Propuestas y Cotizaciones"
          sub="Envía propuestas interactivas por WhatsApp con firma en 1 clic y cierre automático"
          actions={
            <Btn onClick={() => { setNuevaCot(makeDefaultCot(null)); setShowForm(true); }}>
              <Ico k="plus" size={14} /> Nueva Propuesta
            </Btn>
          }
        />
      ) : (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: T.white, textTransform: "uppercase", letterSpacing: ".05em" }}>
            Propuestas Interactivas ({cotsList.length})
          </div>
          <Btn size="sm" onClick={() => { setNuevaCot(makeDefaultCot(deal)); setShowForm(true); }} style={{ height: 28, fontSize: 11.5 }}>
            <Ico k="plus" size={12} /> Nueva Propuesta
          </Btn>
        </div>
      )}

      {!embedded && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {[
            { id: "todas", label: `Todas (${(db.cotizaciones || []).length})` },
            { id: "pendiente", label: `Pendientes (${(db.cotizaciones || []).filter(c => c.estado !== "aceptada").length})` },
            { id: "aceptada", label: `Aceptadas (${(db.cotizaciones || []).filter(c => c.estado === "aceptada").length})` }
          ].map(f => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilterEstado(f.id)}
              style={{
                padding: "6px 12px", borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: "pointer",
                border: `1px solid ${filterEstado === f.id ? T.teal : T.border}`,
                background: filterEstado === f.id ? T.teal : T.bg1,
                color: filterEstado === f.id ? T.btnText : T.whiteDim,
                fontFamily: "inherit"
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {cotsList.map(c => {
          const aceptada = c.estado === "aceptada";
          return (
            <Tarjeta key={c.id} style={{ padding: embedded ? 12 : 16, background: embedded ? T.bg0 : T.bg1, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ fontWeight: 700, fontSize: 13.5, color: T.white }}>{c.numero}</span>
                    <span style={{
                      fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 99, textTransform: "uppercase",
                      background: aceptada ? T.greenS : T.bg2,
                      color: aceptada ? T.green : T.whiteDim,
                      border: `1px solid ${aceptada ? T.green : T.border}`
                    }}>
                      {aceptada ? "✓ Aceptada y Firmada" : "Pendiente de firma"}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: T.whiteDim, marginTop: 3 }}>
                    {c.cliente_nombre || "Cliente"}{c.deal_titulo ? ` · ${c.deal_titulo}` : ""} · {fdate(c.fecha)} · {(c.items || []).length} ítems
                  </div>
                </div>
                <div style={{ fontSize: 17, fontWeight: 800, color: aceptada ? T.green : T.white, fontVariantNumeric: "tabular-nums" }}>
                  {money(c.total)}
                </div>
              </div>

              {aceptada && c.firma_img && (
                <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 10px", borderRadius: 7, background: T.greenS, border: `1px solid ${T.green}40` }}>
                  <img src={c.firma_img} alt="Firma" style={{ height: 34, background: "#fff", borderRadius: 4, padding: 2 }} />
                  <div style={{ fontSize: 11.5, color: T.white }}>
                    Firmado por <strong>{c.firmado_por || c.cliente_nombre}</strong> · {fdate(c.fecha_firma)}
                  </div>
                </div>
              )}

              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                <Btn size="sm" onClick={() => abrirConfirmacionWhatsApp(c)} disabled={sendingWaId === c.id} style={{ height: 28, fontSize: 11.5 }}>
                  <Ico k="phone" size={12} /> {sendingWaId === c.id ? "Enviando..." : "WhatsApp"}
                </Btn>
                <Btn variant="secundario" size="sm" onClick={() => copiarLink(c)} style={{ height: 28, fontSize: 11.5 }}>
                  <Ico k="copy" size={12} /> Copiar Link
                </Btn>
                <Btn variant="secundario" size="sm" onClick={() => window.open(buildPropuestaLink(c.token || c.id), "_blank")} style={{ height: 28, fontSize: 11.5 }}>
                  <Ico k="eye" size={12} /> Ver
                </Btn>
                <Btn variant="secundario" size="sm" onClick={() => imprimir(c)} style={{ height: 28, fontSize: 11.5 }}>
                  <Ico k="download" size={12} /> PDF
                </Btn>
                {eliminarDeSupa && (
                  <Btn variant="fantasma" size="sm" onClick={() => { if (confirm(`¿Eliminar propuesta ${c.numero}?`)) eliminarDeSupa("cotizaciones", c.id); }} style={{ height: 28, color: T.red, marginLeft: "auto" }}>
                    <Ico k="trash" size={12} />
                  </Btn>
                )}
              </div>
            </Tarjeta>
          );
        })}
        {cotsList.length === 0 && (
          <Vacio text="Aún no hay propuestas creadas. Genera una para enviarla por WhatsApp y cerrarla en 1 clic." />
        )}
      </div>

      <Modal open={showForm} onClose={() => setShowForm(false)} title="Nueva Propuesta Interactiva" width={600}>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Número">
              <Inp value={nuevaCot.numero} onChange={e => setNuevaCot(p => ({ ...p, numero: e.target.value }))} />
            </Campo>
            <Campo label="Fecha">
              <Inp type="date" value={nuevaCot.fecha} onChange={e => setNuevaCot(p => ({ ...p, fecha: e.target.value }))} />
            </Campo>
          </div>

          {!embedded && (
            <Campo label="Negocio / Lead vinculado (al firmarse pasará a Ganado)">
              <Sel
                value={nuevaCot.deal_id}
                onChange={e => {
                  const picked = (db.deals || []).find(d => d.id === e.target.value);
                  setNuevaCot(p => ({
                    ...p,
                    deal_id: e.target.value,
                    items: (picked && p.items.length === 1 && !p.items[0].desc)
                      ? [{ desc: picked.titulo, qty: 1, precio: Number(picked.valor) || 0 }]
                      : p.items
                  }));
                }}
              >
                <option value="">— Seleccionar Lead (recomendado) —</option>
                {(db.deals || []).map(d => (
                  <option key={d.id} value={d.id}>{d.titulo} ({money(d.valor || 0)})</option>
                ))}
              </Sel>
            </Campo>
          )}

          {/* ITEMS + SELECTOR RÁPIDO DE CATÁLOGO */}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase" }}>Conceptos / Productos</span>
              {(db.productos || []).length > 0 && (
                <select
                  value=""
                  onChange={e => { if (e.target.value) agregarDesdeCatalogo(e.target.value); }}
                  style={{ height: 28, borderRadius: 6, border: `1px solid ${T.borderHi}`, background: T.bg0, color: T.white, fontSize: 11.5, padding: "0 8px", fontFamily: "inherit" }}
                >
                  <option value="">+ Agregar desde catálogo...</option>
                  {(db.productos || []).map(p => (
                    <option key={p.id} value={p.id}>{p.nombre} ({money(p.precio || 0)})</option>
                  ))}
                </select>
              )}
            </div>

            {nuevaCot.items.map((it, i) => (
              <div key={i} style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 64px 86px 26px" : "2fr 70px 100px 28px", gap: 6, alignItems: "center" }}>
                <Inp placeholder="Descripción del servicio/producto" value={it.desc} onChange={e => updateItem(i, "desc", e.target.value)} />
                <Inp type="number" min="1" placeholder="Cant." value={it.qty} onChange={e => updateItem(i, "qty", +e.target.value)} />
                <Inp type="number" min="0" placeholder="Precio $" value={it.precio} onChange={e => updateItem(i, "precio", +e.target.value)} />
                <button type="button" onClick={() => quitarItem(i)} style={{ background: "none", border: "none", color: T.red, cursor: "pointer", padding: 4 }}>
                  <Ico k="trash" size={13} />
                </button>
              </div>
            ))}
            <div>
              <Btn variant="secundario" size="sm" onClick={agregarItem}>
                <Ico k="plus" size={12} /> Agregar línea
              </Btn>
            </div>
          </div>

          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
            <Campo label="Descuento (%)">
              <Inp type="number" min="0" max="100" value={nuevaCot.descuento_pct} onChange={e => setNuevaCot(p => ({ ...p, descuento_pct: +e.target.value }))} />
            </Campo>
            <Campo label="IVA / Impuesto (%)">
              <Inp type="number" min="0" max="100" value={nuevaCot.impuesto_pct} onChange={e => setNuevaCot(p => ({ ...p, impuesto_pct: +e.target.value }))} />
            </Campo>
            <Campo label="Validez (días)">
              <Inp type="number" min="1" value={nuevaCot.validez_dias} onChange={e => setNuevaCot(p => ({ ...p, validez_dias: +e.target.value }))} />
            </Campo>
          </div>

          <Campo label="Condiciones / Notas para el cliente">
            <Inp rows={2} value={nuevaCot.notas} onChange={e => setNuevaCot(p => ({ ...p, notas: e.target.value }))} />
          </Campo>

          <div style={{ padding: 14, background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 8, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ fontSize: 12, color: T.whiteDim }}>
              <div>Subtotal: {money(totalsPreview.subtotal)}</div>
              {totalsPreview.descuento > 0 && <div>Descuento: -{money(totalsPreview.descuento)}</div>}
              {totalsPreview.impuesto > 0 && <div>Impuesto: +{money(totalsPreview.impuesto)}</div>}
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase" }}>Total Propuesta</div>
              <div style={{ fontSize: 22, fontWeight: 800, color: T.green, fontVariantNumeric: "tabular-nums" }}>{money(totalsPreview.total)}</div>
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 6, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" onClick={() => setShowForm(false)}>Cancelar</Btn>
            <Btn onClick={guardar}>Generar Propuesta Compartible</Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL DE CONFIRMACIÓN ANTES DE ENVIAR POR WHATSAPP */}
      <Modal
        open={Boolean(waConfirm)}
        onClose={() => { if (!sendingWaId) setWaConfirm(null); }}
        title="Confirmar envío por WhatsApp"
        width={480}
      >
        {waConfirm && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ padding: "12px 14px", borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, color: T.white }}>{waConfirm.cot.numero} · {waConfirm.clienteNombre}</div>
                <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 2 }}>
                  {waConfirm.cot.deal_titulo || `${(waConfirm.cot.items || []).length} ítems`}
                </div>
              </div>
              <div style={{ fontSize: 16, fontWeight: 800, color: T.green, fontVariantNumeric: "tabular-nums" }}>
                {money(waConfirm.cot.total)}
              </div>
            </div>

            {waAccs.length > 0 ? (
              <Campo label="Enviar desde línea de WhatsApp">
                <Sel value={waConfirm.accountId} onChange={e => setWaConfirm(p => ({ ...p, accountId: e.target.value }))}>
                  {waAccs.map(acc => (
                    <option key={acc.id} value={acc.id}>
                      {acc.nombre || acc.phone || acc.id} {acc.estado === "conectado" || acc.ready ? "(Conectada)" : "(Desconectada)"}
                    </option>
                  ))}
                </Sel>
              </Campo>
            ) : (
              <div style={{ padding: "9px 12px", borderRadius: 7, background: T.bg2, border: `1px solid ${T.border}`, fontSize: 12, color: T.whiteDim }}>
                No hay una cuenta de WhatsApp conectada en el CRM; al confirmar se abrirá WhatsApp Web / App con el mensaje listo.
              </div>
            )}

            <Campo label="Número de WhatsApp destino">
              <Inp
                value={waConfirm.phone}
                onChange={e => setWaConfirm(p => ({ ...p, phone: e.target.value }))}
                placeholder="Ej. +593 99 123 4567"
              />
            </Campo>

            <Campo label="Mensaje que recibirá el cliente (puedes editarlo)">
              <Inp
                rows={5}
                value={waConfirm.texto}
                onChange={e => setWaConfirm(p => ({ ...p, texto: e.target.value }))}
              />
            </Campo>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
              <Btn variant="secundario" onClick={() => setWaConfirm(null)} disabled={Boolean(sendingWaId)}>
                Cancelar
              </Btn>
              <Btn onClick={confirmarEnvioWhatsApp} disabled={Boolean(sendingWaId)}>
                <Ico k="send" size={13} /> {sendingWaId ? "Enviando..." : "Confirmar y Enviar"}
              </Btn>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

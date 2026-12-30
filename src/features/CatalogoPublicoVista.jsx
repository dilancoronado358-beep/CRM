import { useState, useEffect, useMemo } from "react";
import { uid, money } from "../utils";
import { sb } from "../hooks/useSupaState";
import { Ico } from "../components/ui";
import { Toaster } from "sileo";
import { sileo as toast } from "../utils/sileo";

/**
 * Vista Pública de Catálogo y Cotizador Interactivo (#/catalogo/{slug})
 * El cliente selecciona servicios/paquetes, visualiza su estimado y envía su solicitud
 * creando Contacto + Lead en Pipeline + Notificación automáticamente.
 */
export function CatalogoPublicoVista({ slug }) {
  const [catalog, setCatalog] = useState(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [activeCat, setActiveCat] = useState("Todas");
  const [cart, setCart] = useState({}); // { [itemId]: qty }
  const [showCheckout, setShowCheckout] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedInfo, setSubmittedInfo] = useState(null);
  const [form, setForm] = useState({ nombre: "", empresa: "", cedula: "", telefono: "", email: "", notas: "" });

  useEffect(() => {
    const load = async () => {
      if (!slug) { setLoading(false); return; }
      setLoading(true);
      try {
        const cleanSlug = decodeURIComponent(slug).split("?")[0];
        let found = null;
        const { data } = await sb.from("landing_pages").select("*").eq("slug", `cat-${cleanSlug}`).limit(1);
        found = data?.[0] || null;
        if (!found) {
          const { data: byId } = await sb.from("landing_pages").select("*").eq("id", cleanSlug).limit(1);
          found = byId?.[0] || null;
        }
        if (found) {
          setCatalog({
            ...(found.config || {}),
            id: found.id,
            org_id: found.org_id || found.config?.org_id || found.config?.__org_id,
            items: Array.isArray(found.config?.items) ? found.config.items : []
          });
        }
      } catch (e) {
        console.error("Error cargando catálogo público:", e);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [slug]);

  const items = useMemo(() => (Array.isArray(catalog?.items) ? catalog.items : []), [catalog]);

  const categories = useMemo(() => {
    const set = new Set(["Todas"]);
    items.forEach(i => { if (i?.categoria) set.add(i.categoria); });
    return Array.from(set);
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(it => {
      if (activeCat !== "Todas" && it.categoria !== activeCat) return false;
      if (!q) return true;
      return `${it.nombre || ""} ${it.descripcion || ""} ${it.categoria || ""}`.toLowerCase().includes(q);
    });
  }, [items, activeCat, search]);

  const selectedEntries = useMemo(() => {
    return items
      .filter(it => (cart[it.id] || 0) > 0)
      .map(it => ({ item: it, qty: cart[it.id] }));
  }, [items, cart]);

  const totalUnits = selectedEntries.reduce((s, e) => s + e.qty, 0);
  const totalEstimado = selectedEntries.reduce((s, e) => {
    const showP = catalog?.mostrar_precios !== false && e.item.mostrar_precio !== false && Number(e.item.precio) > 0;
    return s + (showP ? Number(e.item.precio) * e.qty : 0);
  }, 0);

  const adjustQty = (itemId, delta) => {
    setCart(prev => {
      const next = Math.max(0, (prev[itemId] || 0) + delta);
      const copy = { ...prev };
      if (next === 0) delete copy[itemId];
      else copy[itemId] = next;
      return copy;
    });
  };

  const enviarSolicitud = async (e) => {
    e.preventDefault();
    if (!form.nombre.trim()) return toast.error("Indica tu nombre completo.");
    if (!form.telefono.trim() && !form.email.trim()) return toast.error("Indica tu WhatsApp o correo.");
    if (selectedEntries.length === 0 || !catalog) return toast.error("Selecciona al menos un servicio.");

    setSubmitting(true);
    try {
      const orgId = catalog.org_id;
      const nowIso = new Date().toISOString();
      const summaryLines = selectedEntries.map(({ item, qty }) => {
        const showP = catalog.mostrar_precios !== false && item.mostrar_precio !== false && Number(item.precio) > 0;
        return `• ${qty}x ${item.nombre}${showP ? ` (${money(Number(item.precio) * qty)})` : " (A cotizar)"}`;
      });
      const fullDetalle = [
        `Solicitud desde Catálogo Público: ${catalog.titulo}`,
        ...summaryLines,
        totalEstimado > 0 ? `Total estimado: ${money(totalEstimado)}` : null,
        form.notas.trim() ? `Comentarios del cliente: ${form.notas.trim()}` : null
      ].filter(Boolean).join("\n");

      let contactoId = null;
      try {
        const cid = "c" + uid();
        const { error: cErr } = await sb.from("contactos").insert({
          id: cid,
          org_id: orgId,
          nombre: form.nombre.trim(),
          empresa: form.empresa.trim(),
          telefono: form.telefono.trim(),
          email: form.email.trim(),
          estado: "lead",
          fuente: "Catálogo Público",
          valor: totalEstimado,
          notas: fullDetalle,
          custom_fields: form.cedula.trim() ? { cedula: form.cedula.trim() } : undefined,
          creado: nowIso
        });
        if (!cErr) contactoId = cid;
      } catch (_) {}

      try {
        let plId = catalog.pipeline_id;
        let etId = catalog.etapa_id;
        if (!plId && orgId) {
          const { data: pls } = await sb.from("pipelines").select("id, etapas").eq("org_id", orgId).limit(1);
          if (pls?.[0]) {
            plId = pls[0].id;
            etId = pls[0].etapas?.[0]?.id || "";
          }
        }
        await sb.from("deals").insert({
          id: "d" + uid(),
          org_id: orgId,
          titulo: `Cotización Catálogo · ${form.nombre.trim()} (${selectedEntries.length} ítems)`,
          contacto_id: contactoId,
          pipeline_id: plId || null,
          etapa_id: etId || null,
          valor: totalEstimado,
          responsable: catalog.responsable || "",
          notas: fullDetalle,
          creado: nowIso
        });
      } catch (_) {}

      try {
        if (catalog.responsable_id) {
          await sb.from("notificaciones").insert({
            id: "ntf_" + uid(),
            org_id: orgId,
            usuario_id: catalog.responsable_id,
            titulo: "Nueva solicitud desde Catálogo Público",
            mensaje: `${form.nombre.trim()} seleccionó ${totalUnits} servicio(s)${totalEstimado > 0 ? ` por ${money(totalEstimado)}` : ""}.`,
            tipo: "info",
            url: "pipeline",
            leida: false,
            creado: nowIso
          });
        }
      } catch (_) {}

      setSubmittedInfo({ cliente: form.nombre.trim(), lines: summaryLines, total: totalEstimado });
      setShowCheckout(false);
      setCart({});
      toast.success("Solicitud registrada correctamente");
    } catch (_) {
      toast.error("No se pudo enviar la solicitud. Intenta nuevamente.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#F8FAFC", color: "#0F172A", fontFamily: "system-ui, sans-serif" }}>
        Cargando catálogo corporativo...
      </div>
    );
  }

  if (!catalog) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#F8FAFC", color: "#334155", padding: 24, fontFamily: "system-ui, sans-serif", textAlign: "center" }}>
        <div>
          <h2 style={{ margin: "0 0 8px", color: "#0F172A" }}>Catálogo no disponible</h2>
          <p style={{ margin: 0, fontSize: 14 }}>Verifica el enlace o comunícate con tu asesor comercial.</p>
        </div>
      </div>
    );
  }

  const waDigits = String(catalog.whatsapp || "").replace(/\D/g, "");

  return (
    <div style={{ minHeight: "100vh", background: "#F8FAFC", color: "#0F172A", fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif", paddingBottom: totalUnits > 0 ? 100 : 48 }}>
      <Toaster position="top-center" />

      {/* CABECERA EJECUTIVA */}
      <header style={{ background: "#0F172A", color: "#FFFFFF", padding: "30px 20px 28px" }}>
        <div style={{ maxWidth: 1080, margin: "0 auto", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", opacity: 0.72 }}>{catalog.empresa || "ENSING"}</div>
            <h1 style={{ margin: "6px 0 0", fontSize: 26, fontWeight: 800, letterSpacing: "-0.02em" }}>{catalog.titulo}</h1>
            {catalog.subtitulo && <p style={{ margin: "6px 0 0", fontSize: 13.5, opacity: 0.82, maxWidth: 640 }}>{catalog.subtitulo}</p>}
          </div>
          {waDigits && (
            <a
              href={`https://wa.me/${waDigits}?text=${encodeURIComponent(`Hola, estoy revisando el ${catalog.titulo} y deseo asesoría.`)}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{ padding: "10px 16px", borderRadius: 9, background: "#15803D", color: "#FFFFFF", textDecoration: "none", fontSize: 13, fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 7 }}
            >
              <Ico k="phone" size={14} /> Asesoría por WhatsApp
            </a>
          )}
        </div>
      </header>

      <main style={{ maxWidth: 1080, margin: "0 auto", padding: "22px 18px" }}>
        {/* CONFIRMACIÓN TRAS ENVIAR */}
        {submittedInfo && (
          <div style={{ marginBottom: 22, padding: 20, borderRadius: 12, background: "#ECFDF5", border: "1px solid #A7F3D0", color: "#065F46" }}>
            <div style={{ fontSize: 17, fontWeight: 800 }}>Solicitud recibida correctamente</div>
            <div style={{ fontSize: 13.5, marginTop: 4 }}>Gracias, {submittedInfo.cliente}. Un asesor de {catalog.empresa || "nuestro equipo"} preparará tu propuesta formal con el siguiente detalle:</div>
            <ul style={{ margin: "10px 0", paddingLeft: 18, fontSize: 13 }}>
              {submittedInfo.lines.map((l, idx) => <li key={idx}>{l.replace(/^•\s*/, "")}</li>)}
            </ul>
            {submittedInfo.total > 0 && <div style={{ fontSize: 14, fontWeight: 800 }}>Total referencial: {money(submittedInfo.total)}</div>}
            {waDigits && (
              <div style={{ marginTop: 12 }}>
                <a
                  href={`https://wa.me/${waDigits}?text=${encodeURIComponent(`Hola, soy ${submittedInfo.cliente}. Acabo de enviar una solicitud desde el catálogo:\n${submittedInfo.lines.join("\n")}${submittedInfo.total > 0 ? `\nTotal estimado: ${money(submittedInfo.total)}` : ""}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "10px 16px", borderRadius: 9, background: "#15803D", color: "#FFFFFF", textDecoration: "none", fontSize: 13, fontWeight: 700 }}
                >
                  <Ico k="phone" size={14} /> Enviar copia por WhatsApp ahora
                </a>
              </div>
            )}
          </div>
        )}

        {/* BUSCADOR Y CATEGORÍAS */}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", marginBottom: 18 }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {categories.map(cat => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCat(cat)}
                style={{
                  padding: "7px 14px", borderRadius: 99, fontSize: 12.5, fontWeight: 700, cursor: "pointer",
                  background: activeCat === cat ? "#0F172A" : "#FFFFFF",
                  color: activeCat === cat ? "#FFFFFF" : "#334155",
                  border: `1px solid ${activeCat === cat ? "#0F172A" : "#CBD5E1"}`
                }}
              >
                {cat}
              </button>
            ))}
          </div>
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Buscar servicio o paquete..."
            style={{ padding: "9px 14px", borderRadius: 9, border: "1px solid #CBD5E1", background: "#FFFFFF", fontSize: 13, width: 240, maxWidth: "100%" }}
          />
        </div>

        {/* GRILLA DE SERVICIOS / PRODUCTOS */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(290px, 1fr))", gap: 16 }}>
          {filteredItems.map(it => {
            const qty = cart[it.id] || 0;
            const showPrice = catalog.mostrar_precios !== false && it.mostrar_precio !== false && Number(it.precio) > 0;
            return (
              <div
                key={it.id}
                style={{
                  background: "#FFFFFF", borderRadius: 12, overflow: "hidden",
                  border: qty > 0 ? "2px solid #0F172A" : "1px solid #E2E8F0",
                  display: "flex", flexDirection: "column", boxShadow: "0 4px 16px rgba(15,23,42,0.04)"
                }}
              >
                {it.imagen && (
                  <img src={it.imagen} alt={it.nombre} style={{ width: "100%", height: 165, objectFit: "cover", display: "block" }} />
                )}
                <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 8, flex: 1 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                    <span style={{ fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".05em", color: "#64748B" }}>{it.categoria || "Servicio"}</span>
                    {it.destacado && (
                      <span style={{ fontSize: 10, fontWeight: 800, padding: "2px 8px", borderRadius: 99, background: "#0F172A", color: "#FFFFFF" }}>{it.destacado}</span>
                    )}
                  </div>
                  <div style={{ fontSize: 16, fontWeight: 800, color: "#0F172A" }}>{it.nombre}</div>
                  {it.descripcion && (
                    <div style={{ fontSize: 12.5, color: "#475569", lineHeight: 1.5, flex: 1 }}>{it.descripcion}</div>
                  )}

                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 12, marginTop: "auto", borderTop: "1px solid #F1F5F9" }}>
                    <div style={{ fontSize: 17, fontWeight: 800, color: "#0F172A", fontVariantNumeric: "tabular-nums" }}>
                      {showPrice ? money(it.precio) : "A cotizar"}
                    </div>

                    {qty === 0 ? (
                      <button
                        type="button"
                        onClick={() => adjustQty(it.id, 1)}
                        style={{ padding: "8px 14px", borderRadius: 8, border: "none", background: "#0F172A", color: "#FFFFFF", fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}
                      >
                        + Agregar
                      </button>
                    ) : (
                      <div style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "#F1F5F9", borderRadius: 8, padding: "4px 6px" }}>
                        <button type="button" onClick={() => adjustQty(it.id, -1)} style={{ width: 26, height: 26, borderRadius: 6, border: "1px solid #CBD5E1", background: "#FFFFFF", fontWeight: 800, cursor: "pointer" }}>-</button>
                        <span style={{ minWidth: 20, textAlign: "center", fontWeight: 800, fontSize: 13 }}>{qty}</span>
                        <button type="button" onClick={() => adjustQty(it.id, 1)} style={{ width: 26, height: 26, borderRadius: 6, border: "none", background: "#0F172A", color: "#FFFFFF", fontWeight: 800, cursor: "pointer" }}>+</button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </main>

      {/* BARRA INFERIOR DE RESUMEN */}
      {totalUnits > 0 && (
        <div style={{
          position: "fixed", bottom: 0, left: 0, right: 0, background: "#0F172A", color: "#FFFFFF",
          padding: "14px 20px", boxShadow: "0 -10px 30px rgba(15,23,42,0.22)", zIndex: 50
        }}>
          <div style={{ maxWidth: 1080, margin: "0 auto", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <div>
              <div style={{ fontSize: 12, opacity: 0.75 }}>{totalUnits} servicio{totalUnits === 1 ? "" : "s"} seleccionado{totalUnits === 1 ? "" : "s"}</div>
              <div style={{ fontSize: 18, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
                {totalEstimado > 0 ? `Estimado: ${money(totalEstimado)}` : "Cotización a medida"}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowCheckout(true)}
              style={{ padding: "11px 22px", borderRadius: 9, border: "none", background: "#FFFFFF", color: "#0F172A", fontSize: 13.5, fontWeight: 800, cursor: "pointer" }}
            >
              Solicitar Cotización →
            </button>
          </div>
        </div>
      )}

      {/* MODAL SOLICITUD FINAL */}
      {showCheckout && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, zIndex: 100 }}>
          <div style={{ width: "100%", maxWidth: 500, background: "#FFFFFF", borderRadius: 14, padding: 22, maxHeight: "90vh", overflowY: "auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>Finalizar Solicitud de Cotización</h3>
              <button type="button" onClick={() => setShowCheckout(false)} style={{ background: "none", border: "none", fontSize: 20, cursor: "pointer", color: "#64748B" }}>×</button>
            </div>

            <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 8, padding: 12, marginBottom: 14, fontSize: 12.5 }}>
              {selectedEntries.map(({ item, qty }) => (
                <div key={item.id} style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                  <span><strong>{qty}x</strong> {item.nombre}</span>
                  <span>{catalog.mostrar_precios !== false && item.mostrar_precio !== false && Number(item.precio) > 0 ? money(Number(item.precio) * qty) : "Cotizar"}</span>
                </div>
              ))}
              {totalEstimado > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between", paddingTop: 6, marginTop: 6, borderTop: "1px solid #CBD5E1", fontWeight: 800 }}>
                  <span>Total estimado</span>
                  <span>{money(totalEstimado)}</span>
                </div>
              )}
            </div>

            <form onSubmit={enviarSolicitud} style={{ display: "flex", flexDirection: "column", gap: 9 }}>
              <input required value={form.nombre} onChange={e => setForm(p => ({ ...p, nombre: e.target.value }))} placeholder="Tu nombre completo *" style={{ padding: "10px 12px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 13 }} />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <input value={form.empresa} onChange={e => setForm(p => ({ ...p, empresa: e.target.value }))} placeholder="Empresa (opcional)" style={{ padding: "10px 12px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 13 }} />
                <input value={form.cedula} onChange={e => setForm(p => ({ ...p, cedula: e.target.value }))} placeholder="Cédula / RUC (opcional)" style={{ padding: "10px 12px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 13 }} />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <input value={form.telefono} onChange={e => setForm(p => ({ ...p, telefono: e.target.value }))} placeholder="WhatsApp *" style={{ padding: "10px 12px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 13 }} />
                <input type="email" value={form.email} onChange={e => setForm(p => ({ ...p, email: e.target.value }))} placeholder="Correo electrónico" style={{ padding: "10px 12px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 13 }} />
              </div>
              <textarea rows={3} value={form.notas} onChange={e => setForm(p => ({ ...p, notas: e.target.value }))} placeholder="Comentarios adicionales, ciudad o plazo deseado..." style={{ padding: "10px 12px", borderRadius: 8, border: "1px solid #CBD5E1", fontSize: 13, fontFamily: "inherit" }} />
              <button
                type="submit"
                disabled={submitting}
                style={{ marginTop: 4, padding: "12px 16px", borderRadius: 9, border: "none", background: "#0F172A", color: "#FFFFFF", fontSize: 13.5, fontWeight: 800, cursor: "pointer" }}
              >
                {submitting ? "Enviando solicitud..." : "Confirmar Solicitud"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

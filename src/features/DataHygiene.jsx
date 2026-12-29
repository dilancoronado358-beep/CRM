import { useState, useMemo } from "react";
import { T } from "../theme";
import { Ico, Btn, Tarjeta, EncabezadoSeccion } from "../components/ui";
import { sileo } from "../utils/sileo";
import { exportToExcel } from "../utils/export";
import { normalizePhoneEC } from "../components/BulkImport";

export const detectDuplicateGroups = (contactos = []) => {
  const buckets = new Map();
  const addBucket = (key, label, contact) => {
    if (!buckets.has(key)) buckets.set(key, { key, label, items: new Map() });
    buckets.get(key).items.set(contact.id, contact);
  };

  (contactos || []).forEach(c => {
    if (!c?.id) return;
    // 1. Teléfono por últimos 9 dígitos (detecta 0996947760, 593996947760 y +593 99 694 7760 como iguales)
    const tail = String(c.telefono || "").replace(/\D/g, "").slice(-9);
    if (tail.length >= 8) {
      addBucket(`tel:${tail}`, `Teléfono (...${tail})`, c);
    }
    // 2. Email exacto
    const mail = String(c.email || "").trim().toLowerCase();
    if (mail && mail.includes("@")) {
      addBucket(`mail:${mail}`, `Email (${mail})`, c);
    }
  });

  const seenGroups = new Set();
  const groups = [];
  buckets.forEach(b => {
    const arr = Array.from(b.items.values());
    if (arr.length > 1) {
      const sig = arr.map(x => x.id).sort().join("|");
      if (!seenGroups.has(sig)) {
        seenGroups.add(sig);
        groups.push({ key: b.key, label: b.label, matching: arr });
      }
    }
  });

  return groups;
};

export function DataHygiene({ db, setDb, guardarEnSupa, eliminarDeSupa }) {
  const [loading, setLoading] = useState(false);
  const [primaryChoice, setPrimaryChoice] = useState({}); // { groupKey: contactId }

  const duplicados = useMemo(() => detectDuplicateGroups(db.contactos || []), [db.contactos]);

  const fusionarGrupo = async (grp, skipConfirm = false) => {
    const matching = grp.matching;
    if (matching.length < 2) return;
    if (!skipConfirm && !confirm(`¿Fusionar ${matching.length} contactos en uno solo? Se combinarán todos sus datos, notas, etiquetas y negocios sin perder información.`)) {
      return;
    }

    const chosenId = primaryChoice[grp.key] || matching[0].id;
    const principal = matching.find(c => c.id === chosenId) || matching[0];
    const obsoletos = matching.filter(c => c.id !== principal.id);

    // Combinar campos faltantes, etiquetas y notas
    const mergedTags = Array.from(new Set([
      ...(Array.isArray(principal.etiquetas) ? principal.etiquetas : []),
      ...obsoletos.flatMap(o => (Array.isArray(o.etiquetas) ? o.etiquetas : []))
    ].filter(Boolean)));

    const mergedNotes = Array.from(new Set([
      principal.notas,
      ...obsoletos.map(o => o.notas)
    ].map(s => String(s || "").trim()).filter(Boolean))).join("\n---\n");

    const mergedPrincipal = {
      ...principal,
      email: principal.email || obsoletos.find(o => o.email)?.email || "",
      telefono: principal.telefono || obsoletos.find(o => o.telefono)?.telefono || "",
      empresa: principal.empresa || obsoletos.find(o => o.empresa)?.empresa || "",
      cargo: principal.cargo || obsoletos.find(o => o.cargo)?.cargo || "",
      valor: Math.max(Number(principal.valor) || 0, ...obsoletos.map(o => Number(o.valor) || 0)),
      score: Math.max(Number(principal.score) || 0, ...obsoletos.map(o => Number(o.score) || 0)),
      etiquetas: mergedTags,
      notas: mergedNotes
    };

    await guardarEnSupa("contactos", mergedPrincipal);

    for (const obs of obsoletos) {
      // Migrar deals, tareas, actividades, cotizaciones, portales y cobros al principal
      const relTables = [
        ["deals", db.deals || []],
        ["tareas", db.tareas || []],
        ["actividades", db.actividades || []],
        ["cotizaciones", db.cotizaciones || []],
        ["client_portals", db.client_portals || []],
        ["cobros_recurrentes", db.cobros_recurrentes || []]
      ];
      for (const [tbl, rows] of relTables) {
        const linked = rows.filter(r => r && r.contacto_id === obs.id);
        for (const row of linked) {
          await guardarEnSupa(tbl, { ...row, contacto_id: principal.id });
        }
      }
      await eliminarDeSupa("contactos", obs.id);
    }
  };

  const handleFusionarUno = async (grp) => {
    setLoading(true);
    try {
      await fusionarGrupo(grp, false);
      sileo.success("Contactos fusionados sin pérdida de datos");
    } catch (e) {
      console.error("Error fusionando:", e);
      sileo.error("No se pudo completar la fusión.");
    } finally {
      setLoading(false);
    }
  };

  const handleFusionarTodos = async () => {
    if (duplicados.length === 0) return;
    if (!confirm(`¿Fusionar automáticamente los ${duplicados.length} grupos de contactos duplicados?`)) return;
    setLoading(true);
    try {
      for (const grp of duplicados) {
        await fusionarGrupo(grp, true);
      }
      sileo.success(`${duplicados.length} grupos fusionados correctamente`);
    } catch (e) {
      sileo.error("Error durante la fusión masiva.");
    } finally {
      setLoading(false);
    }
  };

  const normalizarTodosTelefonos = async () => {
    const toFix = (db.contactos || []).filter(c => {
      if (!c.telefono) return false;
      const clean = normalizePhoneEC(c.telefono, "+593");
      return clean && clean !== c.telefono;
    });
    if (toFix.length === 0) return sileo.info("Todos los teléfonos ya están normalizados.");
    if (!confirm(`¿Normalizar ${toFix.length} teléfonos al formato internacional (+593...)?`)) return;
    setLoading(true);
    try {
      const updated = toFix.map(c => ({ ...c, telefono: normalizePhoneEC(c.telefono, "+593") }));
      await guardarEnSupa("contactos", updated);
      sileo.success(`${updated.length} teléfonos normalizados (+593)`);
    } finally {
      setLoading(false);
    }
  };

  const normalizarEmails = async () => {
    const toFix = (db.contactos || []).filter(c => {
      if (!c.email) return false;
      const clean = String(c.email).trim().toLowerCase();
      return clean !== c.email;
    });
    if (toFix.length === 0) return sileo.info("Todos los correos ya están limpios y en minúsculas.");
    setLoading(true);
    try {
      const updated = toFix.map(c => ({ ...c, email: String(c.email).trim().toLowerCase() }));
      await guardarEnSupa("contactos", updated);
      sileo.success(`${updated.length} correos normalizados`);
    } finally {
      setLoading(false);
    }
  };

  const exportarBaseLimpia = () => {
    const rows = (db.contactos || []).map(c => ({
      Nombre: c.nombre || "",
      Teléfono: c.telefono || "",
      Email: c.email || "",
      Empresa: c.empresa || "",
      Cargo: c.cargo || "",
      Estado: c.estado || "",
      Fuente: c.fuente || "",
      Valor: c.valor || 0,
      Etiquetas: Array.isArray(c.etiquetas) ? c.etiquetas.join(", ") : "",
      Notas: c.notas || ""
    }));
    exportToExcel(rows, `contactos_limpios_${new Date().toISOString().slice(0, 10)}`, "Contactos");
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <EncabezadoSeccion
        title="Limpieza de Datos & Detector de Duplicados"
        sub="Detecta teléfonos repetidos (aunque tengan diferente formato), fusiona sin perder historial y normaliza tu cartera"
        actions={
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Btn variant="secundario" size="sm" onClick={exportarBaseLimpia}>
              <Ico k="download" size={13} /> Exportar Excel (.xlsx)
            </Btn>
            {duplicados.length > 0 && (
              <Btn size="sm" onClick={handleFusionarTodos} disabled={loading}>
                <Ico k="check" size={13} /> Fusionar Todos ({duplicados.length})
              </Btn>
            )}
          </div>
        }
      />

      <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 330px", gap: 18, alignItems: "start" }}>
        <Tarjeta title={`Duplicados Detectados (${duplicados.length})`} style={{ padding: 20 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {duplicados.length === 0 ? (
              <div style={{ textAlign: "center", padding: 36, color: T.whiteDim }}>
                <Ico k="check" size={44} style={{ color: T.green, opacity: 0.4, marginBottom: 12 }} />
                <div style={{ fontSize: 14, fontWeight: 700, color: T.white }}>Base de datos limpia</div>
                <div style={{ fontSize: 12.5, marginTop: 4 }}>No se encontraron contactos duplicados por teléfono ni correo electrónico.</div>
              </div>
            ) : (
              duplicados.map((grp) => {
                const selectedPrincipal = primaryChoice[grp.key] || grp.matching[0].id;
                return (
                  <div key={grp.key} style={{ padding: 16, background: T.bg0, borderRadius: 10, border: `1px solid ${T.borderHi}` }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
                      <div>
                        <div style={{ fontWeight: 800, color: T.white, fontSize: 13.5 }}>Coincidencia por: <span style={{ color: T.teal }}>{grp.label}</span></div>
                        <div style={{ fontSize: 11.5, color: T.whiteDim }}>Elige cuál conservar como principal; los datos faltantes y deals se combinarán automáticamente.</div>
                      </div>
                      <Btn onClick={() => handleFusionarUno(grp)} size="sm" disabled={loading}>
                        Fusionar ({grp.matching.length})
                      </Btn>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                      {grp.matching.map(c => {
                        const dealsCount = (db.deals || []).filter(d => d.contacto_id === c.id).length;
                        const isMain = selectedPrincipal === c.id;
                        return (
                          <label
                            key={c.id}
                            style={{
                              display: "flex", alignItems: "center", gap: 10, fontSize: 12.5,
                              background: T.bg1, padding: "9px 12px", borderRadius: 8,
                              border: `1px solid ${isMain ? T.teal : T.border}`, cursor: "pointer"
                            }}
                          >
                            <input
                              type="radio"
                              name={`main_${grp.key}`}
                              checked={isMain}
                              onChange={() => setPrimaryChoice(p => ({ ...p, [grp.key]: c.id }))}
                              style={{ accentColor: T.teal }}
                            />
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontWeight: 700, color: T.white }}>
                                {c.nombre} {isMain && <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 4, background: T.tealSoft, color: T.teal, marginLeft: 6 }}>PRINCIPAL</span>}
                              </div>
                              <div style={{ fontSize: 11.5, color: T.whiteDim }}>
                                {[c.telefono, c.email, c.empresa].filter(Boolean).join(" · ") || "Sin datos extra"}
                              </div>
                            </div>
                            <span style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, flexShrink: 0 }}>
                              {dealsCount} deals
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </Tarjeta>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <Tarjeta title="Salud de tu Cartera" style={{ padding: 18 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                <span style={{ color: T.whiteDim }}>Total Contactos</span>
                <span style={{ color: T.white, fontWeight: 800 }}>{db.contactos?.length || 0}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                <span style={{ color: T.whiteDim }}>Grupos Duplicados</span>
                <span style={{ color: duplicados.length > 0 ? T.red : T.green, fontWeight: 800 }}>{duplicados.length}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                <span style={{ color: T.whiteDim }}>Sin Email</span>
                <span style={{ color: T.amber, fontWeight: 700 }}>{(db.contactos || []).filter(c => !c.email).length}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                <span style={{ color: T.whiteDim }}>Sin Teléfono</span>
                <span style={{ color: T.red, fontWeight: 700 }}>{(db.contactos || []).filter(c => !c.telefono).length}</span>
              </div>
            </div>
          </Tarjeta>

          <Tarjeta title="Acciones de Limpieza Rápida" style={{ padding: 18 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <Btn variant="secundario" full size="sm" onClick={normalizarTodosTelefonos} disabled={loading} style={{ justifyContent: "flex-start" }}>
                <Ico k="phone" size={13} /> Normalizar teléfonos a +593
              </Btn>
              <Btn variant="secundario" full size="sm" onClick={normalizarEmails} disabled={loading} style={{ justifyContent: "flex-start" }}>
                <Ico k="mail" size={13} /> Limpiar correos (minúsculas)
              </Btn>
              <Btn variant="secundario" full size="sm" onClick={exportarBaseLimpia} style={{ justifyContent: "flex-start" }}>
                <Ico k="download" size={13} /> Descargar respaldo Excel (.xlsx)
              </Btn>
            </div>
          </Tarjeta>
        </div>
      </div>
    </div>
  );
}

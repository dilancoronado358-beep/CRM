import { useState, useMemo } from "react";
import * as XLSX from "xlsx";
import { T } from "../theme";
import { Btn, Inp, Sel, Tarjeta, EncabezadoSeccion, Ico, Vacio } from "../components/ui";
import { sileo } from "../utils/sileo";
import { AUDIT_TABLE_META } from "../utils/auditHelper";
import { buildExportDatasets, downloadExcelModule, downloadOrganizationBackupJson } from "../utils/exportBackup";

const ACTION_STYLES = {
  crear: { label: "Creación", color: "#15803D", bg: "rgba(21,128,61,0.12)" },
  editar: { label: "Edición", color: "#2563EB", bg: "rgba(37,99,235,0.10)" },
  mover_etapa: { label: "Cambio de etapa", color: "#7C3AED", bg: "rgba(124,58,237,0.10)" },
  aprobar_pago: { label: "Pago aprobado", color: "#047857", bg: "rgba(4,120,87,0.12)" },
  rechazar_pago: { label: "Pago rechazado", color: "#D97706", bg: "rgba(217,119,6,0.12)" },
  completar_ot: { label: "Orden completada", color: "#0F766E", bg: "rgba(15,118,110,0.12)" },
  eliminar: { label: "Eliminación", color: "#DC2626", bg: "rgba(220,38,38,0.10)" },
  restaurar: { label: "Restauración", color: "#0284C7", bg: "rgba(2,132,199,0.12)" }
};

const formatDateTime = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString("es-EC", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
};

const daysRemaining = (expIso) => {
  if (!expIso) return 30;
  const diff = Math.ceil((new Date(expIso).getTime() - Date.now()) / 86400000);
  return Math.max(0, Number.isNaN(diff) ? 30 : diff);
};

export const AuditoriaRespaldos = ({ db, guardarEnSupa, eliminarDeSupa }) => {
  const [tab, setTab] = useState("bitacora"); // "bitacora" | "papelera" | "respaldos"
  const [search, setSearch] = useState("");
  const [filterUser, setFilterUser] = useState("todos");
  const [filterTable, setFilterTable] = useState("todos");
  const [filterAction, setFilterAction] = useState("todos");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [trashTableFilter, setTrashTableFilter] = useState("todos");
  const [busyId, setBusyId] = useState(null);
  const [emptyingTrash, setEmptyingTrash] = useState(false);
  const [lastBackup, setLastBackup] = useState(() => {
    try { return JSON.parse(localStorage.getItem("crm_last_backup_meta") || "null"); } catch (_) { return null; }
  });

  const orgActual = (db.organizacion || []).find(o => o.id === db.usuario?.org_id) || (db.organizacion || [])[0];
  const orgName = orgActual?.nombre || db.empresaConfigs?.nombre || "Ensing";

  // Consolidar eventos de auditoría (buckets modernos + historial heredado de deals)
  const allEvents = useMemo(() => {
    const out = [];
    const seen = new Set();

    (db.audit_logs || []).forEach(bucket => {
      const list = Array.isArray(bucket?.entries) ? bucket.entries : [];
      list.forEach(ev => {
        if (!ev || !ev.id || seen.has(ev.id)) return;
        seen.add(ev.id);
        out.push(ev);
      });
    });

    (db.auditoria || []).forEach(leg => {
      if (!leg || !leg.id || seen.has(leg.id)) return;
      seen.add(leg.id);
      const isStage = String(leg.campo || "").toLowerCase() === "etapa";
      out.push({
        id: leg.id,
        accion: isStage ? "mover_etapa" : "editar",
        tabla: leg.entidad_tipo === "deal" ? "deals" : (leg.entidad_tipo || "deals"),
        registro_id: String(leg.entidad_id || ""),
        titulo: `${leg.entidad_tipo || "Registro"} #${String(leg.entidad_id || "").slice(-6)}`,
        subtitulo: "",
        detalles: leg.campo
          ? [{ campo: leg.campo, antes: leg.valor_anterior || "—", despues: leg.valor_nuevo || "—" }]
          : [],
        usuario_id: String(leg.usuario_id || ""),
        usuario_nombre: leg.usuario_nombre || "Usuario",
        usuario_rol: "",
        creado: leg.creado || ""
      });
    });

    return out.sort((a, b) => new Date(b.creado || 0).getTime() - new Date(a.creado || 0).getTime());
  }, [db.audit_logs, db.auditoria]);

  const uniqueUsers = useMemo(() => {
    const s = new Set();
    allEvents.forEach(e => { if (e.usuario_nombre) s.add(e.usuario_nombre); });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [allEvents]);

  const uniqueTables = useMemo(() => {
    const s = new Set();
    allEvents.forEach(e => { if (e.tabla) s.add(e.tabla); });
    return Array.from(s).sort((a, b) => (AUDIT_TABLE_META[a]?.label || a).localeCompare(AUDIT_TABLE_META[b]?.label || b));
  }, [allEvents]);

  const filteredEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allEvents.filter(ev => {
      if (filterUser !== "todos" && ev.usuario_nombre !== filterUser) return false;
      if (filterTable !== "todos" && ev.tabla !== filterTable) return false;
      if (filterAction !== "todos" && ev.accion !== filterAction) return false;
      const ymd = String(ev.creado || "").slice(0, 10);
      if (dateFrom && ymd && ymd < dateFrom) return false;
      if (dateTo && ymd && ymd > dateTo) return false;
      if (!q) return true;
      const detStr = (ev.detalles || []).map(d => `${d.campo} ${d.antes} ${d.despues}`).join(" ");
      const hay = [
        ev.titulo, ev.subtitulo, ev.usuario_nombre,
        AUDIT_TABLE_META[ev.tabla]?.label || ev.tabla,
        ACTION_STYLES[ev.accion]?.label || ev.accion,
        detStr
      ].filter(Boolean).join(" ").toLowerCase();
      return hay.includes(q);
    });
  }, [allEvents, search, filterUser, filterTable, filterAction, dateFrom, dateTo]);

  const trashItems = useMemo(
    () => (db.papelera || []).slice().sort((a, b) => new Date(b.eliminado_en || b.creado || 0) - new Date(a.eliminado_en || a.creado || 0)),
    [db.papelera]
  );

  const trashTables = useMemo(() => {
    const s = new Set();
    trashItems.forEach(t => { if (t?.tabla) s.add(t.tabla); });
    return Array.from(s).sort();
  }, [trashItems]);

  const filteredTrash = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trashItems.filter(it => {
      if (trashTableFilter !== "todos" && it.tabla !== trashTableFilter) return false;
      if (!q) return true;
      const hay = [it.titulo, it.subtitulo, it.tabla_label, it.eliminado_por_nombre].filter(Boolean).join(" ").toLowerCase();
      return hay.includes(q);
    });
  }, [trashItems, trashTableFilter, search]);

  const exportCounts = useMemo(() => {
    const ds = buildExportDatasets(db, { desde: dateFrom, hasta: dateTo });
    return {
      contactos: ds.contactos.length,
      deals: ds.deals.length,
      enlacesCobro: ds.enlacesCobro.length,
      cuotasPlanes: ds.cuotasPlanes.length,
      ordenesTrabajo: ds.ordenesTrabajo.length,
      proyectos: ds.proyectos.length,
      finanzas: ds.finanzas.length,
      tickets: ds.tickets.length,
      activos: ds.activos.length
    };
  }, [db, dateFrom, dateTo]);

  // Seguridad de acceso solo administrador (después de todos los Hooks)
  if (db.usuario?.role !== "admin") {
    return (
      <Tarjeta style={{ padding: 36, textAlign: "center" }}>
        <Vacio text="Esta sección de Auditoría, Papelera de Reciclaje y Respaldos Corporativos está reservada exclusivamente para Administradores." />
      </Tarjeta>
    );
  }

  const restaurarItem = async (trashItem) => {
    if (!trashItem || !trashItem.tabla || !trashItem.datos || busyId) return;
    setBusyId(trashItem.id);
    try {
      const { error } = await guardarEnSupa(trashItem.tabla, trashItem.datos, { auditAction: "restaurar" });
      if (error) return;
      await eliminarDeSupa("papelera", trashItem.id, { permanent: true, skipAudit: true });
      sileo.success(`"${trashItem.titulo}" restaurado en ${trashItem.tabla_label || trashItem.tabla}`);
    } finally {
      setBusyId(null);
    }
  };

  const eliminarDefinitivo = async (trashItem) => {
    if (!trashItem || busyId) return;
    if (!confirm(`¿Eliminar definitivamente "${trashItem.titulo}"?\n\nEsta acción no se puede deshacer.`)) return;
    setBusyId(trashItem.id);
    try {
      await eliminarDeSupa("papelera", trashItem.id, { permanent: true, skipAudit: true });
      sileo.success("Elemento eliminado definitivamente");
    } finally {
      setBusyId(null);
    }
  };

  const vaciarPapelera = async () => {
    if (trashItems.length === 0 || emptyingTrash) return;
    if (!confirm(`¿Vaciar definitivamente los ${trashItems.length} elementos de la papelera?\n\nEsta acción no se puede deshacer.`)) return;
    setEmptyingTrash(true);
    try {
      for (const item of trashItems) {
        await eliminarDeSupa("papelera", item.id, { permanent: true, skipAudit: true });
      }
      sileo.success("Papelera vaciada correctamente");
    } finally {
      setEmptyingTrash(false);
    }
  };

  const exportarBitacoraExcel = () => {
    const rows = filteredEvents.map(ev => ({
      "Fecha y Hora": formatDateTime(ev.creado),
      Usuario: ev.usuario_nombre || "",
      Rol: ev.usuario_rol || "",
      Acción: ACTION_STYLES[ev.accion]?.label || ev.accion,
      Módulo: AUDIT_TABLE_META[ev.tabla]?.label || ev.tabla,
      Registro: ev.titulo || "",
      Resumen: ev.subtitulo || "",
      "Cambios Realizados": (ev.detalles || []).map(d => `${d.campo}: ${d.antes} -> ${d.despues}`).join(" | ")
    }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ Estado: "Sin eventos" }]);
    ws["!cols"] = [{ wch: 20 }, { wch: 22 }, { wch: 12 }, { wch: 18 }, { wch: 22 }, { wch: 30 }, { wch: 28 }, { wch: 46 }];
    XLSX.utils.book_append_sheet(wb, ws, "Bitacora_Auditoria");
    XLSX.writeFile(wb, `Auditoria_${orgName.replace(/[^a-zA-Z0-9_-]/g, "_")}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    sileo.success(`Bitácora exportada (${rows.length} eventos)`);
  };

  const handleExportModule = (key, label) => {
    const count = downloadExcelModule(db, key, { desde: dateFrom, hasta: dateTo, orgName });
    sileo.success(`Excel de ${label} descargado (${count} registros)`);
  };

  const handleDownloadFullBackup = () => {
    const res = downloadOrganizationBackupJson(db, orgName);
    setLastBackup({ fecha: res.generado_en, total: res.total_registros, usuario: res.generado_por });
    sileo.success(`Respaldo completo descargado (${res.total_registros} registros)`);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <EncabezadoSeccion
        title="Auditoría, Papelera y Respaldos"
        sub="Control de trazabilidad por usuario, recuperación de registros eliminados y exportación corporativa a Excel"
        actions={
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Btn size="sm" variant="secundario" onClick={() => handleExportModule("todo", "Reporte Completo")}>
              <Ico k="download" size={13} /> Exportar Todo a Excel
            </Btn>
            <Btn size="sm" onClick={handleDownloadFullBackup}>
              <Ico k="database" size={13} /> Respaldo Completo (.json)
            </Btn>
          </div>
        }
      />

      {/* KPIs */}
      <div className="crm-grid-4-mobile-2" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
        {[
          { label: "Eventos en Bitácora", val: allEvents.length, color: T.white },
          { label: "Eliminaciones Recientes", val: allEvents.filter(e => e.accion === "eliminar").length, color: T.red },
          { label: "En Papelera (Recuperables)", val: trashItems.length, color: trashItems.length > 0 ? T.amber : T.green },
          { label: "Último Respaldo", val: lastBackup ? formatDateTime(lastBackup.fecha).split(",")[0] : "Pendiente", color: lastBackup ? T.green : T.whiteDim }
        ].map((k, i) => (
          <Tarjeta key={i} style={{ padding: "14px 16px", background: T.bg1 }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase" }}>{k.label}</div>
            <div style={{ fontSize: 21, fontWeight: 800, color: k.color, marginTop: 4, fontVariantNumeric: "tabular-nums" }}>{k.val}</div>
          </Tarjeta>
        ))}
      </div>

      {/* TABS */}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {[
          { id: "bitacora", label: `Bitácora de Auditoría (${allEvents.length})`, icon: "shield" },
          { id: "papelera", label: `Papelera de Reciclaje (${trashItems.length})`, icon: "trash", badge: trashItems.length },
          { id: "respaldos", label: "Exportación Excel & Respaldos", icon: "download" }
        ].map(t => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            style={{
              display: "inline-flex", alignItems: "center", gap: 7,
              padding: "8px 14px", borderRadius: 8, fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
              background: tab === t.id ? T.teal : T.bg1,
              color: tab === t.id ? T.btnText : T.whiteOff,
              border: `1px solid ${tab === t.id ? T.teal : T.border}`
            }}
          >
            <Ico k={t.icon} size={13} /> {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: BITÁCORA DE AUDITORÍA */}
      {tab === "bitacora" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <div style={{ flex: 1, minWidth: 210, position: "relative" }}>
              <Ico k="search" size={14} style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", color: T.whiteDim, pointerEvents: "none" }} />
              <Inp value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar por usuario, registro, campo cambiado..." style={{ paddingLeft: 32 }} />
            </div>
            <Sel value={filterUser} onChange={e => setFilterUser(e.target.value)} style={{ width: 165 }}>
              <option value="todos">Todos los usuarios</option>
              {uniqueUsers.map(u => <option key={u} value={u}>{u}</option>)}
            </Sel>
            <Sel value={filterTable} onChange={e => setFilterTable(e.target.value)} style={{ width: 175 }}>
              <option value="todos">Todos los módulos</option>
              {uniqueTables.map(tb => <option key={tb} value={tb}>{AUDIT_TABLE_META[tb]?.label || tb}</option>)}
            </Sel>
            <Sel value={filterAction} onChange={e => setFilterAction(e.target.value)} style={{ width: 160 }}>
              <option value="todos">Todas las acciones</option>
              {Object.entries(ACTION_STYLES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </Sel>
            <Inp type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} style={{ width: 140 }} title="Desde" />
            <Inp type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} style={{ width: 140 }} title="Hasta" />
            <Btn size="sm" variant="secundario" onClick={exportarBitacoraExcel}>
              <Ico k="download" size={12} /> Excel
            </Btn>
          </div>

          {filteredEvents.length === 0 ? (
            <Tarjeta style={{ padding: 36, textAlign: "center" }}>
              <Vacio text={allEvents.length === 0 ? "Aún no hay movimientos registrados. Desde ahora cada creación, edición, cambio de etapa, aprobación de pago o eliminación quedará registrada aquí automáticamente." : "No hay eventos que coincidan con los filtros aplicados."} />
            </Tarjeta>
          ) : (
            <Tarjeta style={{ padding: 0, overflow: "hidden", background: T.bg1 }}>
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                  <thead>
                    <tr style={{ background: T.bg0, borderBottom: `1px solid ${T.border}`, color: T.whiteDim, fontSize: 10.5, textTransform: "uppercase", letterSpacing: ".04em" }}>
                      <th style={{ padding: "10px 12px", textAlign: "left" }}>Fecha y Hora</th>
                      <th style={{ padding: "10px 12px", textAlign: "left" }}>Usuario</th>
                      <th style={{ padding: "10px 12px", textAlign: "left" }}>Acción</th>
                      <th style={{ padding: "10px 12px", textAlign: "left" }}>Módulo</th>
                      <th style={{ padding: "10px 12px", textAlign: "left" }}>Registro y Detalle</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredEvents.slice(0, 150).map((ev, idx) => {
                      const st = ACTION_STYLES[ev.accion] || ACTION_STYLES.editar;
                      return (
                        <tr key={ev.id || idx} style={{ borderBottom: `1px solid ${T.border}` }}>
                          <td style={{ padding: "10px 12px", whiteSpace: "nowrap", color: T.whiteDim, fontSize: 11.5 }}>{formatDateTime(ev.creado)}</td>
                          <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>
                            <div style={{ fontWeight: 700, color: T.white }}>{ev.usuario_nombre || "Usuario"}</div>
                            {ev.usuario_rol && <div style={{ fontSize: 10.5, color: T.whiteDim, textTransform: "capitalize" }}>{ev.usuario_rol}</div>}
                          </td>
                          <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>
                            <span style={{ fontSize: 11, fontWeight: 700, padding: "3px 8px", borderRadius: 99, color: st.color, background: st.bg }}>
                              {st.label}
                            </span>
                          </td>
                          <td style={{ padding: "10px 12px", whiteSpace: "nowrap", color: T.whiteOff, fontWeight: 600 }}>
                            {AUDIT_TABLE_META[ev.tabla]?.label || ev.tabla}
                          </td>
                          <td style={{ padding: "10px 12px" }}>
                            <div style={{ fontWeight: 700, color: T.white }}>{ev.titulo}</div>
                            {ev.subtitulo && <div style={{ fontSize: 11.5, color: T.whiteDim }}>{ev.subtitulo}</div>}
                            {Array.isArray(ev.detalles) && ev.detalles.length > 0 && (
                              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 5 }}>
                                {ev.detalles.map((d, di) => (
                                  <span key={di} style={{ fontSize: 11, padding: "2px 7px", borderRadius: 5, background: T.bg0, border: `1px solid ${T.border}`, color: T.whiteOff }}>
                                    <strong>{d.campo}:</strong> {d.antes} → {d.despues}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {filteredEvents.length > 150 && (
                <div style={{ padding: "10px 14px", fontSize: 11.5, color: T.whiteDim, borderTop: `1px solid ${T.border}` }}>
                  Mostrando los 150 eventos más recientes de {filteredEvents.length}. Usa los filtros o exporta a Excel para ver el historial completo.
                </div>
              )}
            </Tarjeta>
          )}
        </div>
      )}

      {/* TAB 2: PAPELERA DE RECICLAJE */}
      {tab === "papelera" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", gap: 8, flex: 1, minWidth: 260, flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: 200, position: "relative" }}>
                <Ico k="search" size={14} style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", color: T.whiteDim, pointerEvents: "none" }} />
                <Inp value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar en papelera por nombre, cliente o usuario..." style={{ paddingLeft: 32 }} />
              </div>
              <Sel value={trashTableFilter} onChange={e => setTrashTableFilter(e.target.value)} style={{ width: 190 }}>
                <option value="todos">Todos los módulos</option>
                {trashTables.map(tb => <option key={tb} value={tb}>{AUDIT_TABLE_META[tb]?.label || tb}</option>)}
              </Sel>
            </div>
            {trashItems.length > 0 && (
              <Btn size="sm" variant="peligro" onClick={vaciarPapelera} disabled={emptyingTrash}>
                <Ico k="trash" size={12} /> {emptyingTrash ? "Vaciando..." : `Vaciar papelera (${trashItems.length})`}
              </Btn>
            )}
          </div>

          {filteredTrash.length === 0 ? (
            <Tarjeta style={{ padding: 36, textAlign: "center" }}>
              <Vacio text={trashItems.length === 0 ? "La papelera está vacía. Cuando alguien elimine un lead, contacto, enlace de cobro, cotización, orden de trabajo o proyecto, se guardará aquí para restaurarlo en 1 clic." : "No hay elementos en la papelera para este filtro."} />
            </Tarjeta>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {filteredTrash.map(item => (
                <Tarjeta key={item.id} style={{ padding: 14, background: T.bg1, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 230, flex: 1 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 99, background: T.bg2, color: T.whiteOff }}>
                        {item.tabla_label || AUDIT_TABLE_META[item.tabla]?.label || item.tabla}
                      </span>
                      <strong style={{ fontSize: 14, color: T.white }}>{item.titulo}</strong>
                    </div>
                    {item.subtitulo && <div style={{ fontSize: 12, color: T.whiteOff }}>{item.subtitulo}</div>}
                    <div style={{ fontSize: 11.5, color: T.whiteDim }}>
                      Eliminado por <strong>{item.eliminado_por_nombre || "Usuario"}</strong> el {formatDateTime(item.eliminado_en || item.creado)} · Retención: {daysRemaining(item.expira_en)} días restantes
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <Btn size="sm" onClick={() => restaurarItem(item)} disabled={busyId === item.id}>
                      <Ico k="rotate" size={12} /> {busyId === item.id ? "Restaurando..." : "Restaurar"}
                    </Btn>
                    <Btn size="sm" variant="fantasma" style={{ color: T.red }} onClick={() => eliminarDefinitivo(item)} disabled={busyId === item.id}>
                      <Ico k="trash" size={12} /> Borrar definitivo
                    </Btn>
                  </div>
                </Tarjeta>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: EXPORTACIÓN EXCEL Y RESPALDOS CORPORATIVOS */}
      {tab === "respaldos" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Tarjeta style={{ padding: 16, background: T.bg1, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <div>
              <div style={{ fontSize: 14, fontWeight: 800, color: T.white }}>Filtro de fechas para exportación a Excel</div>
              <div style={{ fontSize: 12, color: T.whiteDim, marginTop: 2 }}>Deja las fechas vacías para exportar todo el histórico o define un rango específico.</div>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <Inp type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} style={{ width: 145 }} />
              <span style={{ fontSize: 12, color: T.whiteDim }}>a</span>
              <Inp type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} style={{ width: 145 }} />
              {(dateFrom || dateTo) && (
                <Btn size="sm" variant="secundario" onClick={() => { setDateFrom(""); setDateTo(""); }}>Todo</Btn>
              )}
            </div>
          </Tarjeta>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 12 }}>
            {[
              { key: "contactos", label: "Directorio de Contactos", count: exportCounts.contactos, desc: "Nombre, cédula/RUC, teléfono, correo, empresa y fuente" },
              { key: "deals", label: "Leads y Oportunidades", count: exportCounts.deals, desc: "Pipeline, etapa, valor USD, responsable y fecha de cierre" },
              { key: "enlacesCobro", label: "Enlaces de Cobro y Pagos", count: exportCounts.enlacesCobro, desc: "Cliente, cédula, monto, estado, referencia bancaria y aprobación" },
              { key: "cuotasPlanes", label: "Planes de Pago y Cuotas", count: exportCounts.cuotasPlanes, desc: "Detalle por cuota, vencimientos, montos y fechas de pago" },
              { key: "ordenesTrabajo", label: "Órdenes de Trabajo", count: exportCounts.ordenesTrabajo, desc: "Código OT, técnico, duración en sitio, equipos y firma" },
              { key: "proyectos", label: "Proyectos y Entregas", count: exportCounts.proyectos, desc: "Avance porcentual, estado, responsable y fecha estimada" },
              { key: "finanzas", label: "Finanzas y Gastos", count: exportCounts.finanzas, desc: "Movimientos, categoría, monto USD y responsable" },
              { key: "tickets", label: "Tickets y Soporte", count: exportCounts.tickets, desc: "Número, asunto, cliente, prioridad y estado" },
              { key: "activos", label: "Activos y Renovaciones", count: exportCounts.activos, desc: "Dominios, hosting, licencias, costos y vencimientos" }
            ].map(card => (
              <Tarjeta key={card.key} style={{ padding: 15, background: T.bg1, display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong style={{ fontSize: 13.5, color: T.white }}>{card.label}</strong>
                  <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 99, background: T.bg2, color: T.whiteOff }}>
                    {card.count}
                  </span>
                </div>
                <div style={{ fontSize: 11.5, color: T.whiteDim, lineHeight: 1.45, flex: 1 }}>{card.desc}</div>
                <Btn size="sm" variant="secundario" onClick={() => handleExportModule(card.key, card.label)} style={{ marginTop: 4 }}>
                  <Ico k="download" size={12} /> Descargar .xlsx
                </Btn>
              </Tarjeta>
            ))}
          </div>

          <Tarjeta style={{ padding: 18, background: T.bg1, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
            <div style={{ maxWidth: 620 }}>
              <div style={{ fontSize: 15, fontWeight: 800, color: T.white }}>Respaldo Integral de la Organización</div>
              <div style={{ fontSize: 12.5, color: T.whiteDim, marginTop: 3, lineHeight: 1.5 }}>
                Descarga una copia completa en formato JSON estructurado con las 32 tablas de tu empresa ({orgName}), ideal para custodia externa mensual o auditorías contables.
                {lastBackup && (
                  <div style={{ marginTop: 4, color: T.green, fontWeight: 600 }}>
                    Último respaldo generado el {formatDateTime(lastBackup.fecha)} por {lastBackup.usuario} ({lastBackup.total} registros).
                  </div>
                )}
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Btn variant="secundario" onClick={() => handleExportModule("todo", "Reporte Completo")}>
                <Ico k="download" size={13} /> Excel Multi-Hoja Completo
              </Btn>
              <Btn onClick={handleDownloadFullBackup}>
                <Ico k="database" size={13} /> Descargar Respaldo (.json)
              </Btn>
            </div>
          </Tarjeta>
        </div>
      )}
    </div>
  );
};

import { useState } from "react";
import { T } from "../theme";
import { uid, money } from "../utils";
import { Btn, Inp, Sel, Campo, Tarjeta, BuscadorBar, Vacio, EncabezadoSeccion, ControlSegmentado, Ico, MenuDatos, CabeceraTabla, FilaTabla, Celda } from "../components/ui";
import { BulkImport } from "../components/BulkImport";
import { sileo } from "../utils/sileo";
import { exportToExcel } from "../utils/export";

const formatIngresos = (val) => {
  if (val === undefined || val === null || val === "") return "—";
  const str = String(val).trim();
  if (/^\d+(\.\d+)?$/.test(str)) return money(Number(str));
  return str;
};

const FormEmpresa = ({ init = {}, onGuardar, onCancelar }) => {
  const [f, setF] = useState({
    nombre: init.nombre || "",
    industria: init.industria || "Servicios",
    tamaño: init.tamaño || "1-10",
    sitio: init.sitio || "",
    ingresos: init.ingresos != null ? String(init.ingresos) : "",
    ciudad: init.ciudad || ""
  });
  const s = k => e => setF(p => ({ ...p, [k]: e.target.value }));
  return (
    <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
      <Campo label="Nombre de Empresa *">
        <Inp value={f.nombre} onChange={s("nombre")} placeholder="Ej. Corporación Acme S.A." />
      </Campo>
      <Campo label="Industria">
        <Sel value={f.industria} onChange={s("industria")}>
          <option value="SaaS">SaaS</option>
          <option value="Retail">Retail</option>
          <option value="Fintech">Fintech</option>
          <option value="Salud">Salud</option>
          <option value="Manufactura">Manufactura</option>
          <option value="Servicios">Servicios</option>
          <option value="Consultoría">Consultoría</option>
          <option value="Otra">Otra</option>
        </Sel>
      </Campo>
      <Campo label="Tamaño (empleados)">
        <Sel value={f.tamaño} onChange={s("tamaño")}>
          <option value="1-10">1-10</option>
          <option value="11-50">11-50</option>
          <option value="51-200">51-200</option>
          <option value="201-500">201-500</option>
          <option value="500-1000">500-1000</option>
          <option value="1000+">1000+</option>
        </Sel>
      </Campo>
      <Campo label="Sitio Web">
        <Inp value={f.sitio} onChange={s("sitio")} placeholder="www.empresa.com" />
      </Campo>
      <Campo label="Ingresos Anuales ($)">
        <Inp value={f.ingresos} onChange={s("ingresos")} placeholder="Ej. 250000" />
      </Campo>
      <Campo label="Sede / Ciudad">
        <Inp value={f.ciudad} onChange={s("ciudad")} placeholder="Ciudad, País" />
      </Campo>
      <div style={{ gridColumn: "span 2", display: "flex", gap: 10, justifyContent: "flex-end", paddingTop: 12, borderTop: `1px solid ${T.border}` }}>
        <Btn variant="secundario" size="sm" onClick={onCancelar}>Cancelar</Btn>
        <Btn variant="primario" size="sm" onClick={() => {
          if (!f.nombre.trim()) return;
          onGuardar({
            ...f,
            logo: f.nombre.split(" ").filter(Boolean).map(w => w[0]).join("").slice(0, 2).toUpperCase()
          });
        }}>Guardar Empresa</Btn>
      </div>
    </div>
  );
};

export const Empresas = ({ db, setDb, guardarEnSupa, eliminarDeSupa }) => {
  const [busqueda, setBusqueda] = useState("");
  const [vista, setVista] = useState("lista");
  const [showForm, setShowForm] = useState(false);
  const [editando, setEditando] = useState(null);
  const [showImport, setShowImport] = useState(false);

  const filtrados = (db.empresas || []).filter(e =>
    [e.nombre, e.industria, e.sitio, e.ciudad].some(v => v?.toLowerCase().includes(busqueda.toLowerCase()))
  );

  const guardar = async f => {
    const isEdit = !!editando;
    const registro = isEdit
      ? { ...editando, ...f }
      : { ...f, id: "co" + uid(), color: "#111111", contactos: [], deals: [] };

    setDb(d => ({
      ...d,
      empresas: isEdit
        ? (d.empresas || []).map(e => e.id === registro.id ? registro : e)
        : [registro, ...(d.empresas || [])]
    }));
    setShowForm(false);
    setEditando(null);

    const res = await guardarEnSupa("empresas", registro);
    if (!res?.error) {
      sileo.success(isEdit ? "Empresa actualizada correctamente" : "Empresa creada correctamente");
    }
  };

  const eliminar = async id => {
    if (!confirm("¿Eliminar empresa? Esto NO elimina sus contactos.")) return;
    setDb(d => ({ ...d, empresas: d.empresas.filter(e => e.id !== id) }));
    await eliminarDeSupa("empresas", id);
  };

  const handleBulkImport = async (data) => {
    const nuevasEmpresas = data.map(item => {
      const nombre = item.nombre || item.name || "Empresa Sin Nombre";
      return {
        id: "co" + uid(),
        nombre,
        industria: item.industria || item.industry || "Otra",
        tamaño: item.tamaño || item.size || "1-10",
        sitio: item.sitio_web || item.website || "",
        ingresos: item.ingresos || item.revenue || "",
        ciudad: item.ciudad || item.city || "",
        color: "#111111",
        logo: nombre.split(" ").filter(Boolean).map(w => w[0]).join("").slice(0, 2).toUpperCase(),
        contactos: [],
        deals: []
      };
    });

    setDb(d => ({ ...d, empresas: [...nuevasEmpresas, ...d.empresas] }));
    await guardarEnSupa("empresas", nuevasEmpresas);
    sileo.success(`${nuevasEmpresas.length} empresas importadas correctamente`);
  };

  const handleExport = () => {
    const data = filtrados.map(e => ({
      Nombre: e.nombre,
      Industria: e.industria,
      Tamaño: e.tamaño,
      "Sitio Web": e.sitio,
      Ingresos: e.ingresos,
      Ciudad: e.ciudad,
      Contactos: (db.contactos || []).filter(c => c.empresa === e.nombre).length,
      Negocios: (db.deals || []).filter(d => d.empresa_id === e.id).length
    }));
    exportToExcel(data, "empresas", "Empresas");
  };

  if (showForm) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, paddingBottom: 12, borderBottom: `1px solid ${T.border}` }}>
          <Btn variant="secundario" size="sm" onClick={() => { setShowForm(false); setEditando(null); }}>
            <Ico k="arrow" size={13} style={{ transform: "rotate(180deg)" }} /> Volver
          </Btn>
          <div>
            <div style={{ fontSize: 10.5, color: T.whiteDim, fontWeight: 500 }}>Directorio de Empresas / {editando ? "Editar" : "Nueva"}</div>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: T.white, letterSpacing: "-0.02em" }}>{editando ? editando.nombre : "Nueva Empresa"}</h2>
          </div>
        </div>
        <Tarjeta style={{ maxWidth: 640, padding: 18 }}>
          <FormEmpresa init={editando || {}} onGuardar={guardar} onCancelar={() => { setShowForm(false); setEditando(null); }} />
        </Tarjeta>
      </div>
    );
  }

  return (
    <div>
      <EncabezadoSeccion
        title="Directorio de Empresas"
        sub={`${(db.empresas || []).length} organizaciones registradas`}
        actions={
          <div style={{ display: "flex", gap: 8 }}>
            <MenuDatos onImport={() => setShowImport(true)} onExport={handleExport} />
            <Btn size="sm" onClick={() => { setEditando(null); setShowForm(true); }}><Ico k="plus" size={13} /> Nueva Empresa</Btn>
          </div>
        }
      />

      <div style={{ display: "flex", gap: 10, marginBottom: 16, alignItems: "center" }}>
        <BuscadorBar value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar empresas por nombre, industria o ciudad..." />
        <ControlSegmentado
          value={vista}
          onChange={setVista}
          options={[
            { value: "lista", label: "Tabla", icon: "list" },
            { value: "tarjetas", label: "Tarjetas", icon: "grid" }
          ]}
        />
      </div>

      {filtrados.length === 0 ? (
        <Vacio text="No se encontraron empresas con esos criterios." />
      ) : vista === "lista" ? (
        <Tarjeta style={{ padding: 0, overflow: "hidden" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <CabeceraTabla cols={["Empresa", "Industria", "Tamaño", "Ingresos Anuales", "Sede", "Contactos", "Deals", ""]} />
            <tbody>
              {filtrados.map(emp => {
                const nContactos = (db.contactos || []).filter(c => c.empresa === emp.nombre).length;
                const nDeals = (db.deals || []).filter(d => d.empresa_id === emp.id).length;
                return (
                  <FilaTabla key={emp.id}>
                    <Celda>
                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <div style={{ width: 30, height: 30, borderRadius: 6, background: T.bg2, border: `1px solid ${T.borderHi}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, color: T.white, flexShrink: 0 }}>
                          {emp.logo || emp.nombre?.slice(0, 2).toUpperCase()}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 600, color: T.white }}>{emp.nombre}</div>
                          {emp.sitio && (
                            <a href={emp.sitio.startsWith("http") ? emp.sitio : `https://${emp.sitio}`} target="_blank" rel="noreferrer" style={{ fontSize: 11, color: T.whiteDim, textDecoration: "none" }}>
                              {emp.sitio}
                            </a>
                          )}
                        </div>
                      </div>
                    </Celda>
                    <Celda><span style={{ fontSize: 12.5, color: T.whiteOff }}>{emp.industria || "—"}</span></Celda>
                    <Celda><span style={{ fontSize: 12.5, color: T.whiteDim }}>{emp.tamaño || "—"}</span></Celda>
                    <Celda><span style={{ fontSize: 12.5, fontWeight: 600, color: T.white, fontVariantNumeric: "tabular-nums" }}>{formatIngresos(emp.ingresos)}</span></Celda>
                    <Celda><span style={{ fontSize: 12.5, color: T.whiteDim }}>{emp.ciudad || "—"}</span></Celda>
                    <Celda><span style={{ fontSize: 12.5, fontWeight: 600, color: T.white, fontVariantNumeric: "tabular-nums" }}>{nContactos}</span></Celda>
                    <Celda><span style={{ fontSize: 12.5, fontWeight: 600, color: T.white, fontVariantNumeric: "tabular-nums" }}>{nDeals}</span></Celda>
                    <Celda style={{ textAlign: "right" }}>
                      <div style={{ display: "inline-flex", gap: 4 }}>
                        <button onClick={() => { setEditando(emp); setShowForm(true); }} title="Editar" style={{ width: 28, height: 28, borderRadius: 5, border: `1px solid ${T.border}`, background: T.bg1, color: T.whiteDim, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                          <Ico k="edit" size={12} />
                        </button>
                        <button onClick={() => eliminar(emp.id)} title="Eliminar" style={{ width: 28, height: 28, borderRadius: 5, border: `1px solid ${T.border}`, background: T.bg1, color: T.red, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                          <Ico k="trash" size={12} />
                        </button>
                      </div>
                    </Celda>
                  </FilaTabla>
                );
              })}
            </tbody>
          </table>
        </Tarjeta>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(280px,1fr))", gap: 12 }}>
          {filtrados.map(emp => {
            const nContactos = (db.contactos || []).filter(c => c.empresa === emp.nombre).length;
            const nDeals = (db.deals || []).filter(d => d.empresa_id === emp.id).length;
            return (
              <div
                key={emp.id}
                style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 8, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 12, transition: "border-color .15s" }}
                onMouseEnter={e => { e.currentTarget.style.borderColor = T.teal; }}
                onMouseLeave={e => { e.currentTarget.style.borderColor = T.border; }}
              >
                <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  <div style={{ width: 34, height: 34, borderRadius: 6, background: T.bg2, border: `1px solid ${T.borderHi}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, color: T.white, flexShrink: 0 }}>
                    {emp.logo || emp.nombre?.slice(0, 2).toUpperCase()}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 600, color: T.white, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{emp.nombre}</div>
                    <div style={{ fontSize: 11.5, color: T.whiteDim, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{emp.sitio || emp.industria || "Sin sitio web"}</div>
                  </div>
                  <div style={{ display: "flex", gap: 4 }}>
                    <button onClick={() => { setEditando(emp); setShowForm(true); }} title="Editar" style={{ width: 26, height: 26, borderRadius: 5, border: `1px solid ${T.border}`, background: T.bg0, color: T.whiteDim, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <Ico k="edit" size={12} />
                    </button>
                    <button onClick={() => eliminar(emp.id)} title="Eliminar" style={{ width: 26, height: 26, borderRadius: 5, border: `1px solid ${T.border}`, background: T.bg0, color: T.red, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <Ico k="trash" size={12} />
                    </button>
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px 12px", fontSize: 12 }}>
                  <div><span style={{ color: T.whiteFade }}>Industria:</span> <span style={{ color: T.whiteOff, fontWeight: 500 }}>{emp.industria || "—"}</span></div>
                  <div><span style={{ color: T.whiteFade }}>Tamaño:</span> <span style={{ color: T.whiteOff, fontWeight: 500 }}>{emp.tamaño || "—"}</span></div>
                  <div><span style={{ color: T.whiteFade }}>Ingresos:</span> <span style={{ color: T.white, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{formatIngresos(emp.ingresos)}</span></div>
                  <div><span style={{ color: T.whiteFade }}>Sede:</span> <span style={{ color: T.whiteOff, fontWeight: 500 }}>{emp.ciudad || "—"}</span></div>
                </div>

                <div style={{ display: "flex", borderTop: `1px solid ${T.border}`, paddingTop: 10, marginTop: "auto" }}>
                  <div style={{ flex: 1, display: "flex", alignItems: "baseline", gap: 6, borderRight: `1px solid ${T.border}`, paddingRight: 10 }}>
                    <span style={{ fontSize: 15, fontWeight: 700, color: T.white, fontVariantNumeric: "tabular-nums" }}>{nContactos}</span>
                    <span style={{ fontSize: 10.5, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".04em" }}>Contactos</span>
                  </div>
                  <div style={{ flex: 1, display: "flex", alignItems: "baseline", gap: 6, paddingLeft: 12 }}>
                    <span style={{ fontSize: 15, fontWeight: 700, color: T.white, fontVariantNumeric: "tabular-nums" }}>{nDeals}</span>
                    <span style={{ fontSize: 10.5, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".04em" }}>Deals</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <BulkImport open={showImport} onClose={() => setShowImport(false)} onImport={handleBulkImport} type="empresas" />
    </div>
  );
};

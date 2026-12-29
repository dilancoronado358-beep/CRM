import { useState, useRef, useMemo } from "react";
import * as XLSX from "xlsx";
import { T } from "../theme";
import { Btn, Ico, Modal, Sel, Inp } from "./ui";
import { sileo } from "../utils/sileo";

export const normalizePhoneEC = (raw, defaultPrefix = "+593") => {
  if (raw === null || raw === undefined) return "";
  const str = String(raw).trim();
  if (!str) return "";
  const digits = str.replace(/\D/g, "");
  if (!digits) return "";
  const prefDigits = String(defaultPrefix || "+593").replace(/\D/g, "") || "593";
  if (str.startsWith("+") && digits.length >= 10) return `+${digits}`;
  if (digits.startsWith(prefDigits) && digits.length >= prefDigits.length + 8) return `+${digits}`;
  if (digits.startsWith("0") && digits.length === 10) return `+${prefDigits}${digits.slice(1)}`;
  if (digits.length === 9 && digits.startsWith("9")) return `+${prefDigits}${digits}`;
  return str.startsWith("+") ? `+${digits}` : `+${digits}`;
};

const FIELD_DEFS = {
  contactos: [
    { key: "nombre", label: "Nombre *", aliases: ["nombre", "nombres", "name", "cliente", "contacto", "full_name", "razon_social"] },
    { key: "telefono", label: "Teléfono / WhatsApp", aliases: ["telefono", "tel", "celular", "movil", "whatsapp", "phone", "numero", "cel"] },
    { key: "email", label: "Email", aliases: ["email", "correo", "correo_electronico", "mail", "e_mail"] },
    { key: "empresa", label: "Empresa", aliases: ["empresa", "compania", "company", "negocio", "organizacion"] },
    { key: "cargo", label: "Cargo", aliases: ["cargo", "puesto", "role", "titulo_cargo"] },
    { key: "estado", label: "Estado", aliases: ["estado", "status", "tipo"] },
    { key: "fuente", label: "Fuente", aliases: ["fuente", "origen", "source", "canal"] },
    { key: "valor", label: "Valor ($)", aliases: ["valor", "monto", "presupuesto", "value"] },
    { key: "score", label: "Score", aliases: ["score", "puntaje", "calificacion"] },
    { key: "etiquetas", label: "Etiquetas", aliases: ["etiquetas", "tags", "categoria"] },
    { key: "notas", label: "Notas", aliases: ["notas", "observaciones", "comentarios", "notes", "detalle"] }
  ],
  empresas: [
    { key: "nombre", label: "Nombre *", aliases: ["nombre", "empresa", "name", "razon_social"] },
    { key: "industria", label: "Industria", aliases: ["industria", "sector", "rubro"] },
    { key: "tamano", label: "Tamaño", aliases: ["tamano", "empleados", "size"] },
    { key: "sitio_web", label: "Sitio Web", aliases: ["sitio_web", "web", "website", "url"] },
    { key: "ingresos", label: "Ingresos", aliases: ["ingresos", "facturacion", "revenue"] },
    { key: "ciudad", label: "Ciudad", aliases: ["ciudad", "ubicacion", "city", "pais"] }
  ],
  deals: [
    { key: "titulo", label: "Título *", aliases: ["titulo", "negocio", "oportunidad", "title", "deal", "nombre"] },
    { key: "valor", label: "Valor ($)", aliases: ["valor", "monto", "precio", "value"] },
    { key: "probabilidad", label: "Probabilidad", aliases: ["probabilidad", "prob"] },
    { key: "fecha_cierre", label: "Fecha Cierre", aliases: ["fecha_cierre", "cierre", "fecha"] },
    { key: "contacto", label: "Contacto", aliases: ["contacto", "cliente"] },
    { key: "empresa", label: "Empresa", aliases: ["empresa", "compania"] },
    { key: "responsable", label: "Responsable", aliases: ["responsable", "vendedor", "asesor"] },
    { key: "etiquetas", label: "Etiquetas", aliases: ["etiquetas", "tags"] },
    { key: "notas", label: "Notas", aliases: ["notas", "observaciones", "notes"] }
  ]
};

const normHeader = (h) =>
  String(h || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");

export const BulkImport = ({ open, onClose, onImport, type = "contactos", existingContacts = [], pipelines = [] }) => {
  const [data, setData] = useState([]);
  const [headers, setHeaders] = useState([]);
  const [colMap, setColMap] = useState({}); // { colIndex: targetFieldKey | "" }
  const [loading, setLoading] = useState(false);
  const [normPhones, setNormPhones] = useState(true);
  const [countryPrefix, setCountryPrefix] = useState("+593");
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [createDeals, setCreateDeals] = useState(false);
  const [targetPipelineId, setTargetPipelineId] = useState(pipelines[0]?.id || "");
  const [targetEtapaId, setTargetEtapaId] = useState(pipelines[0]?.etapas?.[0]?.id || "");
  const fileInputRef = useRef(null);

  const fields = FIELD_DEFS[type] || FIELD_DEFS.contactos;

  const getTemplateConfig = () => {
    if (type === "contactos") return {
      name: "Plantilla_Contactos.xlsx",
      cols: ["Nombre", "Email", "Teléfono", "Empresa", "Cargo", "Estado", "Fuente", "Valor", "Score", "Etiquetas", "Notas"]
    };
    if (type === "empresas") return {
      name: "Plantilla_Empresas.xlsx",
      cols: ["Nombre", "Industria", "Tamaño", "Sitio Web", "Ingresos", "Ciudad"]
    };
    if (type === "deals") return {
      name: "Plantilla_Negociaciones.xlsx",
      cols: ["Título", "Valor", "Probabilidad", "Fecha Cierre", "Contacto", "Empresa", "Responsable", "Etiquetas", "Notas"]
    };
    return { name: "Plantilla.xlsx", cols: [] };
  };

  const downloadTemplate = () => {
    const config = getTemplateConfig();
    const sampleRow = type === "contactos"
      ? ["María López", "maria@empresa.com", "0991234567", "Comercial Andina", "Gerente", "lead", "Excel", 500, 70, "vip", "Cliente interesado"]
      : [];
    const aoa = sampleRow.length ? [config.cols, sampleRow] : [config.cols];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Plantilla");
    XLSX.writeFile(wb, config.name);
  };

  const autoMapHeaders = (hdrs) => {
    const nextMap = {};
    const used = new Set();
    hdrs.forEach((h, idx) => {
      const n = normHeader(h);
      const match = fields.find(f => !used.has(f.key) && (f.key === n || f.aliases.some(a => n === a || n.includes(a))));
      if (match) {
        nextMap[idx] = match.key;
        used.add(match.key);
      } else {
        nextMap[idx] = "";
      }
    });
    return nextMap;
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setLoading(true);
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const ab = evt.target.result;
        const wb = XLSX.read(ab, { type: "array" });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        const rawData = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });

        if (rawData.length > 0) {
          const hdrs = rawData[0].map((h, idx) => String(h || `Columna ${idx + 1}`).trim());
          const rows = rawData.slice(1).filter(r => Array.isArray(r) && r.some(cell => String(cell ?? "").trim() !== ""));
          setHeaders(hdrs);
          setColMap(autoMapHeaders(hdrs));
          setData(rows);
          if (pipelines.length > 0 && !targetPipelineId) {
            setTargetPipelineId(pipelines[0].id);
            setTargetEtapaId(pipelines[0].etapas?.[0]?.id || "");
          }
        } else {
          sileo.warning("El archivo está vacío.");
        }
      } catch (err) {
        sileo.error("Error al leer el archivo: " + err.message);
      } finally {
        setLoading(false);
        e.target.value = "";
      }
    };
    reader.readAsArrayBuffer(file);
  };

  // Pre-evaluar filas limpias y detección de duplicados en vivo
  const previewResult = useMemo(() => {
    const existingPhones = new Set();
    const existingEmails = new Set();
    if (type === "contactos") {
      (existingContacts || []).forEach(c => {
        const tail = String(c.telefono || "").replace(/\D/g, "").slice(-9);
        if (tail.length >= 8) existingPhones.add(tail);
        const em = String(c.email || "").trim().toLowerCase();
        if (em) existingEmails.add(em);
      });
    }

    const seenPhones = new Set();
    const seenEmails = new Set();
    const cleanRows = [];
    let dupCount = 0;

    data.forEach(row => {
      const obj = {};
      headers.forEach((_, idx) => {
        const fieldKey = colMap[idx];
        if (!fieldKey) return;
        let val = row[idx];
        if (val === undefined || val === null) val = "";
        if (fieldKey === "telefono" && normPhones && type === "contactos") {
          val = normalizePhoneEC(val, countryPrefix);
        } else if (fieldKey === "email") {
          val = String(val).trim().toLowerCase();
        } else {
          val = typeof val === "string" ? val.trim() : val;
        }
        obj[fieldKey] = val;
      });

      if (type === "contactos" && skipDuplicates) {
        const tail = String(obj.telefono || "").replace(/\D/g, "").slice(-9);
        const em = String(obj.email || "").trim().toLowerCase();
        const isDup =
          (tail.length >= 8 && (existingPhones.has(tail) || seenPhones.has(tail))) ||
          (em && (existingEmails.has(em) || seenEmails.has(em)));
        if (isDup) {
          dupCount += 1;
          return;
        }
        if (tail.length >= 8) seenPhones.add(tail);
        if (em) seenEmails.add(em);
      }

      cleanRows.push(obj);
    });

    return { cleanRows, dupCount };
  }, [data, headers, colMap, normPhones, countryPrefix, skipDuplicates, existingContacts, type]);

  const confirmImport = () => {
    if (previewResult.cleanRows.length === 0) {
      return sileo.warning("No quedaron filas nuevas para importar (todas eran duplicadas o no mapeaste columnas).");
    }
    const meta = createDeals && targetPipelineId
      ? { createDeals: true, pipeline_id: targetPipelineId, etapa_id: targetEtapaId, skippedDuplicates: previewResult.dupCount }
      : { createDeals: false, skippedDuplicates: previewResult.dupCount };
    onImport(previewResult.cleanRows, meta);
    setData([]);
    setHeaders([]);
    setColMap({});
    onClose();
  };

  const plSel = pipelines.find(p => p.id === targetPipelineId) || pipelines[0];

  return (
    <Modal open={open} onClose={onClose} title={`Importador Inteligente Excel / CSV: ${type.toUpperCase()}`} width={860}>
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        {!data.length ? (
          <div style={{ textAlign: "center", padding: "24px 12px" }}>
            <div
              onClick={() => fileInputRef.current?.click()}
              style={{ border: `2px dashed ${T.borderHi}`, borderRadius: 14, padding: 48, cursor: "pointer", transition: "all .2s", background: T.bg0 }}
              onMouseEnter={e => e.currentTarget.style.borderColor = T.teal}
              onMouseLeave={e => e.currentTarget.style.borderColor = T.borderHi}
            >
              <Ico k="upload" size={42} style={{ color: T.whiteFade, marginBottom: 12 }} />
              <div style={{ fontSize: 15.5, fontWeight: 700, color: T.white, marginBottom: 6 }}>
                {loading ? "Leyendo archivo..." : "Haz clic para subir tu Excel (.xlsx, .xls) o CSV"}
              </div>
              <div style={{ fontSize: 12.5, color: T.whiteDim }}>
                No importa cómo se llamen tus columnas: podrás mapearlas en el siguiente paso y limpiaremos teléfonos y duplicados automáticamente.
              </div>
              <input type="file" ref={fileInputRef} onChange={handleFileUpload} style={{ display: "none" }} accept=".xlsx, .xls, .csv" />
            </div>

            <div style={{ marginTop: 18, padding: 16, background: T.bg2, borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
              <div style={{ textAlign: "left" }}>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: T.white }}>¿Prefieres empezar con nuestra plantilla?</div>
                <div style={{ fontSize: 12, color: T.whiteDim }}>Incluye un ejemplo listo para llenar en Excel.</div>
              </div>
              <Btn onClick={downloadTemplate} variant="secundario" size="sm"><Ico k="download" size={14} /> Descargar Plantilla (.xlsx)</Btn>
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <div>
                <div style={{ fontSize: 14.5, fontWeight: 800, color: T.white }}>
                  Mapeo de Columnas ({data.length} filas leídas)
                </div>
                <div style={{ fontSize: 12, color: T.whiteDim }}>
                  Se importarán <strong style={{ color: T.green }}>{previewResult.cleanRows.length} registros nuevos</strong>
                  {previewResult.dupCount > 0 ? <> · <strong style={{ color: T.amber }}>{previewResult.dupCount} duplicados omitidos</strong></> : null}
                </div>
              </div>
              <Btn variant="fantasma" size="sm" onClick={() => { setData([]); setHeaders([]); setColMap({}); }} style={{ color: T.red }}>
                Cambiar archivo
              </Btn>
            </div>

            {/* OPCIONES INTELIGENTES PARA CONTACTOS */}
            {type === "contactos" && (
              <div style={{ padding: 12, borderRadius: 10, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center" }}>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 12.5, color: T.white, cursor: "pointer" }}>
                    <input type="checkbox" checked={normPhones} onChange={e => setNormPhones(e.target.checked)} />
                    Normalizar teléfonos con código país:
                  </label>
                  <div style={{ width: 82 }}>
                    <Inp value={countryPrefix} onChange={e => setCountryPrefix(e.target.value)} disabled={!normPhones} />
                  </div>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 12.5, color: T.white, cursor: "pointer" }}>
                    <input type="checkbox" checked={skipDuplicates} onChange={e => setSkipDuplicates(e.target.checked)} />
                    Omitir duplicados (por teléfono o email)
                  </label>
                </div>

                {pipelines.length > 0 && (
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
                    <label style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 12.5, color: T.white, cursor: "pointer" }}>
                      <input type="checkbox" checked={createDeals} onChange={e => setCreateDeals(e.target.checked)} />
                      Crear también oportunidad en Pipeline:
                    </label>
                    {createDeals && (
                      <>
                        <Sel value={targetPipelineId} onChange={e => {
                          const p = pipelines.find(x => x.id === e.target.value);
                          setTargetPipelineId(e.target.value);
                          setTargetEtapaId(p?.etapas?.[0]?.id || "");
                        }} style={{ width: 170 }}>
                          {pipelines.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                        </Sel>
                        <Sel value={targetEtapaId} onChange={e => setTargetEtapaId(e.target.value)} style={{ width: 160 }}>
                          {(plSel?.etapas || []).map(et => <option key={et.id} value={et.id}>{et.nombre}</option>)}
                        </Sel>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* TABLA CON SELECTORES DE MAPEO POR COLUMNA */}
            <div style={{ maxHeight: 330, overflow: "auto", border: `1px solid ${T.borderHi}`, borderRadius: 10 }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                <thead style={{ position: "sticky", top: 0, background: T.bg2, zIndex: 10 }}>
                  <tr>
                    {headers.map((h, i) => (
                      <th key={i} style={{ padding: "8px 10px", textAlign: "left", borderBottom: `1px solid ${T.borderHi}`, minWidth: 145 }}>
                        <div style={{ fontSize: 11, color: T.whiteDim, marginBottom: 4, whiteSpace: "nowrap" }}>{h}</div>
                        <Sel
                          value={colMap[i] || ""}
                          onChange={e => setColMap(prev => ({ ...prev, [i]: e.target.value }))}
                          style={{ height: 28, fontSize: 11.5, padding: "2px 6px" }}
                        >
                          <option value="">— Ignorar —</option>
                          {fields.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}
                        </Sel>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.slice(0, 8).map((row, ri) => (
                    <tr key={ri} style={{ borderBottom: `1px solid ${T.border}` }}>
                      {headers.map((_, ci) => {
                        const mappedKey = colMap[ci];
                        const rawVal = row[ci];
                        const displayVal = mappedKey === "telefono" && normPhones && type === "contactos"
                          ? normalizePhoneEC(rawVal, countryPrefix)
                          : rawVal;
                        return (
                          <td key={ci} style={{ padding: "8px 10px", color: mappedKey ? T.whiteOff : T.whiteFade, whiteSpace: "nowrap" }}>
                            {displayVal !== "" && displayVal !== undefined ? String(displayVal) : "—"}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              {data.length > 8 && (
                <div style={{ padding: 10, textAlign: "center", background: T.bg1, fontSize: 11.5, color: T.whiteDim }}>
                  ... y {data.length - 8} filas más.
                </div>
              )}
            </div>

            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", paddingTop: 6, borderTop: `1px solid ${T.border}` }}>
              <Btn variant="secundario" size="sm" onClick={onClose}>Cancelar</Btn>
              <Btn size="sm" onClick={confirmImport} disabled={previewResult.cleanRows.length === 0}>
                Confirmar e Importar ({previewResult.cleanRows.length})
              </Btn>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};

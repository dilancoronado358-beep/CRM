import { useState, useMemo, useRef } from "react";
import { T } from "../theme";
import { uid, money, fdate, getApiUrl } from "../utils";
import { Btn, Inp, Sel, Campo, Modal, Tarjeta, EncabezadoSeccion, Ico, Vacio } from "../components/ui";
import { sileo } from "../utils/sileo";
import { downloadContractPdf } from "../utils/contractPdf";
import { DEFAULT_BANK_DETAILS } from "./CobroPublico";
import { getAccessibleWhatsAppAccounts } from "../utils/whatsappAccess";

export const buildContratoLink = (token) => {
  if (typeof window === "undefined") return `#/contrato/${token}`;
  return `${window.location.origin}${window.location.pathname}#/contrato/${token}`;
};

export const DEFAULT_CONTRACT_TEMPLATES = [
  {
    id: "ctpl_web",
    nombre: "Contrato de Desarrollo Web y Servicios Digitales",
    titulo: "CONTRATO DE PRESTACIÓN DE SERVICIOS DE DESARROLLO WEB",
    cuerpo: `En la ciudad correspondiente, a fecha {fecha}, comparecen libre y voluntariamente, por una parte {empresa_emisora}, representada por {emisor_representante} con Cédula/RUC {emisor_ruc} (en adelante "EL PRESTADOR"), y por otra parte {cliente_nombre}, en representación de {cliente_empresa}, con Cédula/RUC {cliente_cedula} (en adelante "EL CLIENTE"), quienes acuerdan celebrar el presente contrato al tenor de las siguientes cláusulas:

PRIMERA.- OBJETO DEL CONTRATO
EL PRESTADOR se obliga a ejecutar para EL CLIENTE los servicios profesionales correspondientes al proyecto denominado "{proyecto}", conforme al alcance, diseño, funcionalidades y entregables previamente acordados entre las partes.

SEGUNDA.- HONORARIOS Y FORMA DE PAGO
El valor total convenido por la ejecución de los servicios asciende a {monto} (USD). Los pagos deberán realizarse mediante transferencia o depósito bancario a la cuenta de {banco} ({tipo_cuenta} N.º {cuenta_bancaria}, titular {titular_cuenta}, Cédula/RUC {emisor_ruc}), según el cronograma de anticipos y cuotas pactado.

TERCERA.- PLAZOS DE ENTREGA Y COLABORACIÓN DEL CLIENTE
El plazo de ejecución comenzará a regir a partir de la confirmación del anticipo inicial y de la entrega completa de materiales, accesos, logotipos e información técnica por parte de EL CLIENTE. Cualquier retraso en la entrega de insumos extenderá proporcionalmente la fecha de entrega final.

CUARTA.- PROPIEDAD INTELECTUAL
Una vez cancelado el cien por ciento (100%) de los honorarios acordados, EL CLIENTE adquirirá los derechos de uso y titularidad sobre los entregables finales desarrollados específicamente para el proyecto.

QUINTA.- CONFIDENCIALIDAD
Ambas partes se comprometen a mantener estricta reserva sobre la información comercial, técnica, accesos, contraseñas y datos de clientes intercambiados durante la ejecución del presente acuerdo.

SEXTA.- ACEPTACIÓN Y FIRMA ELECTRÓNICA
Las partes declaran su plena conformidad con todas las cláusulas precedentes y aceptan que la suscripción electrónica mediante enlace seguro tiene plena validez y fuerza probatoria entre las partes.`
  },
  {
    id: "ctpl_software",
    nombre: "Contrato de Licencia de Software y Mantenimiento Mensual",
    titulo: "CONTRATO DE LICENCIA DE USO DE SOFTWARE Y SOPORTE TÉCNICO",
    cuerpo: `A fecha {fecha}, entre {empresa_emisora} (representada por {emisor_representante}, CI/RUC {emisor_ruc}, en adelante "EL PRESTADOR") y {cliente_nombre} / {cliente_empresa} (CI/RUC {cliente_cedula}, en adelante "EL CLIENTE"), se celebra el presente Contrato de Licencia de Uso y Soporte:

PRIMERA.- CONCESIÓN DE LICENCIA
EL PRESTADOR otorga a EL CLIENTE una licencia de uso no exclusiva, intransferible y revocable del software / sistema "{proyecto}", incluyendo actualizaciones de seguridad y acceso a la Mesa de Soporte Técnico.

SEGUNDA.- TARIFA Y RENOVACIÓN
EL CLIENTE se compromete a abonar el valor de {monto} (USD) conforme a la periodicidad acordada, mediante depósito o transferencia a {banco} ({tipo_cuenta} N.º {cuenta_bancaria}, titular {titular_cuenta}). El incumplimiento por más de diez (10) días calendario facultará a EL PRESTADOR a suspender temporalmente el servicio hasta su regularización.

TERCERA.- NIVEL DE SERVICIO Y SOPORTE
EL PRESTADOR brindará soporte técnico en horario laboral a través del Portal del Cliente y canales oficiales, atendiendo incidencias conforme a su prioridad. No se incluyen desarrollos a medida fuera del alcance contratado, los cuales se cotizarán por separado.

CUARTA.- PROTECCIÓN DE DATOS Y RESERVA
Los datos ingresados por EL CLIENTE en la plataforma son de su exclusiva propiedad. EL PRESTADOR aplicará medidas técnicas razonables de seguridad y confidencialidad.

QUINTA.- VIGENCIA Y TERMINACIÓN
Cualquiera de las partes podrá dar por terminado el presente acuerdo notificando con al menos quince (15) días de anticipación antes de la siguiente fecha de facturación.`
  },
  {
    id: "ctpl_nda",
    nombre: "Acuerdo de Confidencialidad y No Divulgación (NDA)",
    titulo: "ACUERDO DE CONFIDENCIALIDAD Y NO DIVULGACIÓN",
    cuerpo: `En fecha {fecha}, celebran el presente Acuerdo de Confidencialidad por una parte {empresa_emisora}, representada por {emisor_representante} (CI/RUC {emisor_ruc}), y por otra parte {cliente_nombre} / {cliente_empresa} (CI/RUC {cliente_cedula}), con relación al proyecto "{proyecto}":

PRIMERA.- DEFINICIÓN DE INFORMACIÓN CONFIDENCIAL
Se considerará Información Confidencial toda documentación técnica, comercial, financiera, código fuente, bases de datos, credenciales, estrategias, precios y listas de clientes que cualquiera de las partes comparta con la otra de forma oral, escrita o electrónica.

SEGUNDA.- OBLIGACIÓN DE RESERVA
La parte receptora se obliga a utilizar la Información Confidencial única y exclusivamente para los fines de evaluación o ejecución del proyecto "{proyecto}", obligándose a no divulgarla, copiarla ni cederla a terceros sin autorización previa y por escrito.

TERCERA.- EXCEPCIONES
No será considerada confidencial la información que ya sea de dominio público sin incumplimiento de este acuerdo, o aquella cuya revelación sea exigida por orden judicial o autoridad competente.

CUARTA.- VIGENCIA
Las obligaciones de confidencialidad permanecerán vigentes durante toda la relación comercial y por un período adicional de tres (3) años contados a partir de su terminación.`
  }
];

const fillContractVars = (body, vars) => {
  let out = String(body || "");
  Object.entries(vars).forEach(([k, v]) => {
    out = out.replaceAll(`{${k}}`, v || "—");
  });
  return out;
};

export const ContratosLegales = ({ db, guardarEnSupa, eliminarDeSupa }) => {
  const orgActual = (db.organizacion || []).find(o => o.id === db.usuario?.org_id) || (db.organizacion || [])[0];
  const orgName = orgActual?.nombre || db.empresaConfigs?.nombre || "Ensing";
  const bankDetails = useMemo(
    () => ({ ...DEFAULT_BANK_DETAILS, ...(orgActual?.config?.datos_bancarios || {}) }),
    [orgActual]
  );

  const templates = useMemo(() => {
    const custom = orgActual?.config?.contract_templates;
    return Array.isArray(custom) && custom.length > 0 ? custom : DEFAULT_CONTRACT_TEMPLATES;
  }, [orgActual]);

  const contratos = useMemo(
    () => (db.contratos_legales || []).slice().sort((a, b) => new Date(b.creado || 0) - new Date(a.creado || 0)),
    [db.contratos_legales]
  );

  const waAccs = useMemo(
    () => getAccessibleWhatsAppAccounts(db.whatsapp_accounts, db.usuario),
    [db.whatsapp_accounts, db.usuario]
  );

  const [filtroEstado, setFiltroEstado] = useState("todos");
  const [busqueda, setBusqueda] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [editId, setEditId] = useState(null);
  const [showTplModal, setShowTplModal] = useState(false);
  const [tplForm, setTplForm] = useState({ id: "", nombre: "", titulo: "", cuerpo: "" });
  const [waModal, setWaModal] = useState(null);
  const [sendingWa, setSendingWa] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const buildVars = (src) => ({
    empresa_emisora: orgName,
    emisor_representante: src.emisor_representante || bankDetails.titular || db.usuario?.name || "Representante Legal",
    emisor_ruc: src.emisor_ruc || bankDetails.cedula || "",
    cliente_nombre: src.cliente_nombre || "[Nombre del Cliente]",
    cliente_cedula: src.cliente_cedula || "[Cédula / RUC]",
    cliente_empresa: src.cliente_empresa || src.cliente_nombre || "[Empresa]",
    proyecto: src.proyecto_titulo || "[Nombre del Proyecto]",
    monto: money(Number(src.monto) || 0),
    fecha: fdate(src.fecha_emision || new Date().toISOString().slice(0, 10)),
    banco: bankDetails.banco,
    tipo_cuenta: bankDetails.tipo_cuenta,
    cuenta_bancaria: bankDetails.numero_cuenta,
    titular_cuenta: bankDetails.titular
  });

  const makeInitialForm = () => {
    const firstTpl = templates[0] || DEFAULT_CONTRACT_TEMPLATES[0];
    const base = {
      plantilla_id: firstTpl.id,
      deal_id: "",
      contacto_id: "",
      titulo: firstTpl.titulo,
      emisor_representante: bankDetails.titular || db.usuario?.name || "",
      emisor_ruc: bankDetails.cedula || "",
      cliente_nombre: "",
      cliente_cedula: "",
      cliente_empresa: "",
      cliente_email: "",
      cliente_telefono: "",
      proyecto_titulo: "",
      monto: 0,
      fecha_emision: new Date().toISOString().slice(0, 10)
    };
    return { ...base, cuerpo_texto: fillContractVars(firstTpl.cuerpo, buildVars(base)) };
  };

  const [form, setForm] = useState(makeInitialForm);

  const applyTemplateAndVars = (nextState, tplId = nextState.plantilla_id) => {
    const tpl = templates.find(t => t.id === tplId) || templates[0];
    if (!tpl) return nextState;
    return {
      ...nextState,
      plantilla_id: tpl.id,
      titulo: tpl.titulo,
      cuerpo_texto: fillContractVars(tpl.cuerpo, buildVars(nextState))
    };
  };

  const abrirCrear = () => {
    setEditId(null);
    setForm(makeInitialForm());
    setShowModal(true);
  };

  const abrirEditar = (ct) => {
    setEditId(ct.id);
    setForm({
      plantilla_id: ct.plantilla_id || templates[0]?.id || "",
      deal_id: ct.deal_id || "",
      contacto_id: ct.contacto_id || "",
      titulo: ct.titulo || "",
      emisor_representante: ct.emisor_representante || bankDetails.titular || "",
      emisor_ruc: ct.emisor_ruc || bankDetails.cedula || "",
      cliente_nombre: ct.cliente_nombre || "",
      cliente_cedula: ct.cliente_cedula || "",
      cliente_empresa: ct.cliente_empresa || "",
      cliente_email: ct.cliente_email || "",
      cliente_telefono: ct.cliente_telefono || "",
      proyecto_titulo: ct.proyecto_titulo || "",
      monto: Number(ct.monto) || 0,
      fecha_emision: ct.fecha_emision || new Date().toISOString().slice(0, 10),
      cuerpo_texto: ct.cuerpo_texto || ""
    });
    setShowModal(true);
  };

  const onSelectDeal = (dealId) => {
    const dl = (db.deals || []).find(d => d.id === dealId);
    const ct = dl ? (db.contactos || []).find(c => c.id === dl.contacto_id) : null;
    setForm(prev => applyTemplateAndVars({
      ...prev,
      deal_id: dealId,
      contacto_id: ct?.id || prev.contacto_id,
      cliente_nombre: ct?.nombre || prev.cliente_nombre || dl?.titulo || "",
      cliente_cedula: ct?.cedula || ct?.ruc || prev.cliente_cedula,
      cliente_empresa: ct?.empresa || prev.cliente_empresa,
      cliente_email: ct?.email || prev.cliente_email,
      cliente_telefono: ct?.telefono || prev.cliente_telefono,
      proyecto_titulo: dl?.titulo || prev.proyecto_titulo,
      monto: Number(dl?.valor) || prev.monto
    }));
  };

  const guardarContrato = async () => {
    if (savingRef.current) return;
    if (!form.titulo.trim() || !form.cliente_nombre.trim() || !form.cuerpo_texto.trim()) {
      return sileo.error("Completa el título, nombre del cliente y cláusulas del contrato.");
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const existing = contratos.find(c => c.id === editId);
      const maxSeq = contratos.reduce((mx, c) => Math.max(mx, parseInt(String(c.numero || "").replace(/\D/g, ""), 10) || 0), 0);
      const numero = existing?.numero || `CTR-${String(maxSeq + 1).padStart(4, "0")}`;
      const token = existing?.token || ("ctr" + uid());
      const rec = {
        ...(existing || {}),
        id: editId || ("ctr_" + uid()),
        token,
        numero,
        plantilla_id: form.plantilla_id,
        deal_id: form.deal_id || null,
        contacto_id: form.contacto_id || null,
        empresa_emisora: orgName,
        emisor_representante: form.emisor_representante.trim(),
        emisor_ruc: form.emisor_ruc.trim(),
        titulo: form.titulo.trim(),
        cliente_nombre: form.cliente_nombre.trim(),
        cliente_cedula: form.cliente_cedula.trim(),
        cliente_empresa: form.cliente_empresa.trim(),
        cliente_email: form.cliente_email.trim(),
        cliente_telefono: form.cliente_telefono.trim(),
        proyecto_titulo: form.proyecto_titulo.trim(),
        monto: Number(form.monto) || 0,
        fecha_emision: form.fecha_emision,
        cuerpo_texto: form.cuerpo_texto,
        estado: existing?.estado || "pendiente",
        creado: existing?.creado || new Date().toISOString()
      };
      const { error } = await guardarEnSupa("contratos_legales", rec);
      if (!error) {
        sileo.success(editId ? "Contrato actualizado" : `Contrato ${numero} generado y listo para firma`);
        setShowModal(false);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const abrirWaContrato = (ct) => {
    const url = buildContratoLink(ct.token || ct.id);
    const activeWa = waAccs.find(a => a.estado === "conectado" || a.ready) || waAccs[0];
    const firmado = ct.estado === "firmado";
    setWaModal({
      title: firmado ? `Enviar contrato firmado · ${ct.cliente_nombre}` : `Enviar contrato para firma · ${ct.cliente_nombre}`,
      phone: ct.cliente_telefono || "",
      accountId: activeWa?.id || "",
      dealId: ct.deal_id || null,
      texto: firmado
        ? `Estimado/a ${ct.cliente_nombre}, le confirmamos que el contrato *${ct.numero}* (${ct.titulo}) quedó debidamente suscrito.\n\nPuede consultar y descargar su ejemplar oficial firmado en PDF aquí:\n${url}`
        : `Estimado/a ${ct.cliente_nombre}, le remitimos el contrato *${ct.numero}* (${ct.titulo}) correspondiente a *${ct.proyecto_titulo || orgName}* para su revisión y firma electrónica:\n\n${url}\n\nQuedamos atentos ante cualquier consulta.`
    });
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
            dealId: waModal.dealId || null,
            org_id: db.usuario?.org_id
          })
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) {
          sileo.success("Enlace del contrato enviado por WhatsApp");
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

  const guardarPlantilla = async () => {
    if (!tplForm.nombre.trim() || !tplForm.cuerpo.trim()) {
      return sileo.error("Completa el nombre y el texto de la plantilla.");
    }
    const nueva = {
      id: tplForm.id || ("ctpl_" + uid()),
      nombre: tplForm.nombre.trim(),
      titulo: tplForm.titulo.trim() || tplForm.nombre.trim().toUpperCase(),
      cuerpo: tplForm.cuerpo
    };
    const nextList = tplForm.id ? templates.map(t => t.id === tplForm.id ? nueva : t) : [...templates, nueva];
    if (orgActual) {
      await guardarEnSupa("organizacion", {
        ...orgActual,
        config: { ...(orgActual.config || {}), contract_templates: nextList }
      });
      setTplForm({ id: "", nombre: "", titulo: "", cuerpo: "" });
      sileo.success("Plantilla de contrato guardada");
    }
  };

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return contratos.filter(c => {
      if (filtroEstado === "firmado" && c.estado !== "firmado") return false;
      if (filtroEstado === "pendiente" && c.estado === "firmado") return false;
      if (!q) return true;
      return [c.numero, c.titulo, c.cliente_nombre, c.proyecto_titulo].some(v => String(v || "").toLowerCase().includes(q));
    });
  }, [contratos, filtroEstado, busqueda]);

  const firmadosCount = contratos.filter(c => c.estado === "firmado").length;
  const pendientesCount = contratos.length - firmadosCount;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <EncabezadoSeccion
        title="Contratos Corporativos & Firma Electrónica"
        sub="Genera contratos legales con variables automáticas, firma electrónica en 1 clic y descarga en PDF A4 con membrete"
        actions={
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Btn variant="secundario" size="sm" onClick={() => setShowTplModal(true)}>
              <Ico k="template" size={13} /> Plantillas ({templates.length})
            </Btn>
            <Btn size="sm" onClick={abrirCrear}>
              <Ico k="plus" size={13} /> Nuevo Contrato
            </Btn>
          </div>
        }
      />

      {/* KPIs */}
      <div className="crm-grid-3-mobile-1" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12 }}>
        {[
          { label: "Total Emitidos", val: contratos.length, color: T.white },
          { label: "Firmados Electrónicamente", val: firmadosCount, color: T.green },
          { label: "Pendientes de Firma", val: pendientesCount, color: T.amber }
        ].map((k, i) => (
          <Tarjeta key={i} style={{ padding: "14px 16px", background: T.bg1 }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".04em" }}>{k.label}</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: k.color, marginTop: 4, fontVariantNumeric: "tabular-nums" }}>{k.val}</div>
          </Tarjeta>
        ))}
      </div>

      {/* FILTROS */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: 6 }}>
          {[
            { id: "todos", label: `Todos (${contratos.length})` },
            { id: "pendiente", label: `Pendientes (${pendientesCount})` },
            { id: "firmado", label: `Firmados (${firmadosCount})` }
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
        <div style={{ width: 250, maxWidth: "100%" }}>
          <Inp value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar contrato o cliente..." />
        </div>
      </div>

      {/* LISTADO */}
      {filtrados.length === 0 ? (
        <Tarjeta style={{ padding: 38, textAlign: "center" }}>
          <Vacio text="Aún no has generado contratos corporativos. Elige una plantilla legal, rellena los datos desde un negocio y envíalo a firmar por WhatsApp." />
          <div style={{ marginTop: 14 }}>
            <Btn size="sm" onClick={abrirCrear}><Ico k="plus" size={13} /> Crear primer Contrato</Btn>
          </div>
        </Tarjeta>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {filtrados.map(ct => {
            const firmado = ct.estado === "firmado";
            return (
              <Tarjeta key={ct.id} style={{ padding: 16, background: T.bg1, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ fontSize: 11.5, fontWeight: 800, color: T.whiteDim, fontFamily: "monospace" }}>{ct.numero}</span>
                      <span style={{ fontSize: 14.5, fontWeight: 700, color: T.white }}>{ct.titulo}</span>
                      <span style={{
                        fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 4,
                        background: firmado ? T.greenS : T.bg2, color: firmado ? T.green : T.whiteDim,
                        border: `1px solid ${firmado ? T.green : T.border}`
                      }}>
                        {firmado ? "FIRMADO" : "PENDIENTE DE FIRMA"}
                      </span>
                    </div>
                    <div style={{ fontSize: 12.5, color: T.whiteOff, marginTop: 3 }}>
                      Cliente: <strong>{ct.cliente_nombre}</strong>
                      {ct.cliente_empresa ? ` (${ct.cliente_empresa})` : ""}
                      {ct.proyecto_titulo ? ` · Proyecto: ${ct.proyecto_titulo}` : ""}
                    </div>
                    <div style={{ fontSize: 11.5, color: T.whiteDim, marginTop: 2 }}>
                      Emitido: {fdate(ct.fecha_emision || ct.creado)}
                      {firmado && ct.fecha_firma ? ` · Firmado por ${ct.firmado_por || ct.cliente_nombre} el ${fdate(ct.fecha_firma)}` : ""}
                    </div>
                  </div>
                  {Number(ct.monto) > 0 && (
                    <div style={{ fontSize: 17, fontWeight: 800, color: T.white, fontVariantNumeric: "tabular-nums" }}>{money(ct.monto)}</div>
                  )}
                </div>

                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  <Btn size="sm" onClick={() => abrirWaContrato(ct)}>
                    <Ico k="phone" size={12} /> {firmado ? "Enviar Firmado WA" : "Enviar para Firma WA"}
                  </Btn>
                  <Btn
                    size="sm"
                    variant="secundario"
                    onClick={() => {
                      downloadContractPdf(ct, orgName);
                      sileo.success(`Contrato ${ct.numero} descargado en PDF`);
                    }}
                  >
                    <Ico k="download" size={12} /> PDF Formal
                  </Btn>
                  <Btn
                    size="sm"
                    variant="secundario"
                    onClick={async () => {
                      const u = buildContratoLink(ct.token || ct.id);
                      try { await navigator.clipboard.writeText(u); sileo.success("Enlace de contrato copiado"); } catch (_) { window.prompt("Copia el enlace:", u); }
                    }}
                  >
                    <Ico k="copy" size={12} /> Copiar Link
                  </Btn>
                  <Btn size="sm" variant="secundario" onClick={() => window.open(buildContratoLink(ct.token || ct.id), "_blank")}>
                    <Ico k="eye" size={12} /> Abrir
                  </Btn>
                  {!firmado && (
                    <Btn size="sm" variant="secundario" onClick={() => abrirEditar(ct)}>
                      <Ico k="edit" size={12} /> Editar
                    </Btn>
                  )}
                  {eliminarDeSupa && (
                    <Btn
                      size="sm"
                      variant="fantasma"
                      onClick={() => { if (confirm(`¿Eliminar contrato ${ct.numero}?`)) eliminarDeSupa("contratos_legales", ct.id); }}
                      style={{ color: T.red, marginLeft: "auto" }}
                    >
                      <Ico k="trash" size={12} />
                    </Btn>
                  )}
                </div>
              </Tarjeta>
            );
          })}
        </div>
      )}

      {/* MODAL CREAR / EDITAR CONTRATO */}
      <Modal open={showModal} onClose={() => setShowModal(false)} title={editId ? "Editar Contrato Corporativo" : "Generar Nuevo Contrato Corporativo"} width={760}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Plantilla Legal Base">
              <Sel value={form.plantilla_id} onChange={e => setForm(p => applyTemplateAndVars(p, e.target.value))}>
                {templates.map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}
              </Sel>
            </Campo>
            <Campo label="Autocompletar desde Negocio / Deal">
              <Sel value={form.deal_id} onChange={e => onSelectDeal(e.target.value)}>
                <option value="">— Opcional —</option>
                {(db.deals || []).map(d => <option key={d.id} value={d.id}>{d.titulo} ({money(d.valor || 0)})</option>)}
              </Sel>
            </Campo>
          </div>

          <Campo label="Título del Contrato *">
            <Inp value={form.titulo} onChange={e => setForm(p => ({ ...p, titulo: e.target.value }))} />
          </Campo>

          <div className="crm-grid-3-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr 1fr", gap: 10 }}>
            <Campo label="Cliente / Contratante *">
              <Inp value={form.cliente_nombre} onChange={e => setForm(p => ({ ...p, cliente_nombre: e.target.value }))} placeholder="Nombre completo" />
            </Campo>
            <Campo label="Cédula / RUC Cliente">
              <Inp value={form.cliente_cedula} onChange={e => setForm(p => ({ ...p, cliente_cedula: e.target.value }))} placeholder="100..." />
            </Campo>
            <Campo label="WhatsApp del Cliente">
              <Inp value={form.cliente_telefono} onChange={e => setForm(p => ({ ...p, cliente_telefono: e.target.value }))} placeholder="+593 99..." />
            </Campo>
          </div>

          <div className="crm-grid-3-mobile-1" style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr 1fr", gap: 10 }}>
            <Campo label="Proyecto / Servicio">
              <Inp value={form.proyecto_titulo} onChange={e => setForm(p => ({ ...p, proyecto_titulo: e.target.value }))} placeholder="Ej. Desarrollo Página Web" />
            </Campo>
            <Campo label="Monto Acordado ($)">
              <Inp type="number" value={form.monto} onChange={e => setForm(p => ({ ...p, monto: Number(e.target.value) || 0 }))} />
            </Campo>
            <Campo label="Fecha de Emisión">
              <Inp type="date" value={form.fecha_emision} onChange={e => setForm(p => ({ ...p, fecha_emision: e.target.value }))} />
            </Campo>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 10.5, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em" }}>Cláusulas del Contrato *</span>
            <Btn size="sm" variant="secundario" onClick={() => setForm(p => applyTemplateAndVars(p, p.plantilla_id))} style={{ height: 26, fontSize: 11 }}>
              <Ico k="refresh" size={11} /> Reaplicar variables
            </Btn>
          </div>
          <Inp
            rows={10}
            value={form.cuerpo_texto}
            onChange={e => setForm(p => ({ ...p, cuerpo_texto: e.target.value }))}
            style={{ minHeight: 220, fontSize: 12.5, lineHeight: 1.55 }}
          />

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" onClick={() => setShowModal(false)} disabled={saving}>Cancelar</Btn>
            <Btn onClick={guardarContrato} disabled={saving}>{saving ? "Guardando..." : (editId ? "Guardar Cambios" : "Emitir Contrato")}</Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL PLANTILLAS DE CONTRATO */}
      <Modal open={showTplModal} onClose={() => setShowTplModal(false)} title="Plantillas Legales de Contrato" width={700}>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {templates.map(tpl => (
              <div key={tpl.id} style={{ padding: "10px 12px", borderRadius: 6, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: T.white }}>{tpl.nombre}</div>
                  <div style={{ fontSize: 11.5, color: T.whiteDim }}>{tpl.titulo}</div>
                </div>
                <Btn size="sm" variant="secundario" onClick={() => setTplForm({ id: tpl.id, nombre: tpl.nombre, titulo: tpl.titulo, cuerpo: tpl.cuerpo })}>
                  Editar
                </Btn>
              </div>
            ))}
          </div>

          <div style={{ padding: 14, borderRadius: 6, background: T.bg0, border: `1px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: T.white }}>{tplForm.id ? "Editar Plantilla Legal" : "Nueva Plantilla Legal"}</div>
            <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <Campo label="Nombre corto *">
                <Inp value={tplForm.nombre} onChange={e => setTplForm(p => ({ ...p, nombre: e.target.value }))} placeholder="Ej. Contrato Soporte Anual" />
              </Campo>
              <Campo label="Título formal del documento">
                <Inp value={tplForm.titulo} onChange={e => setTplForm(p => ({ ...p, titulo: e.target.value }))} placeholder="CONTRATO DE..." />
              </Campo>
            </div>
            <div style={{ fontSize: 11, color: T.whiteDim }}>
              Variables disponibles: <code>{"{empresa_emisora}"}</code>, <code>{"{emisor_representante}"}</code>, <code>{"{emisor_ruc}"}</code>, <code>{"{cliente_nombre}"}</code>, <code>{"{cliente_cedula}"}</code>, <code>{"{cliente_empresa}"}</code>, <code>{"{proyecto}"}</code>, <code>{"{monto}"}</code>, <code>{"{fecha}"}</code>, <code>{"{banco}"}</code>, <code>{"{cuenta_bancaria}"}</code>
            </div>
            <Inp rows={7} value={tplForm.cuerpo} onChange={e => setTplForm(p => ({ ...p, cuerpo: e.target.value }))} placeholder="Redacta las cláusulas del contrato..." />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              {tplForm.id && <Btn variant="secundario" size="sm" onClick={() => setTplForm({ id: "", nombre: "", titulo: "", cuerpo: "" })}>Cancelar edición</Btn>}
              <Btn size="sm" onClick={guardarPlantilla}>Guardar Plantilla</Btn>
            </div>
          </div>
        </div>
      </Modal>

      {/* MODAL WHATSAPP */}
      <Modal open={!!waModal} onClose={() => { if (!sendingWa) setWaModal(null); }} title={waModal?.title || "Enviar por WhatsApp"} width={540}>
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
              <Campo label="Número de destino">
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

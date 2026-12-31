import { useState, useMemo, useRef, useEffect } from "react";
import { T } from "../theme";
import { uid, money, fdate, getApiUrl } from "../utils";
import { Av, Btn, Inp, Sel, Campo, Modal, Tarjeta, EncabezadoSeccion, Ico, Vacio } from "../components/ui";
import { sileo } from "../utils/sileo";
import { getAccessibleWhatsAppAccounts } from "../utils/whatsappAccess";
import { sendCrmEmail } from "../utils/emailSender";
import { DEFAULT_BANK_DETAILS, buildCobroLink } from "./CobroPublico";
import { useIsMobile } from "../hooks/useIsMobile";
import { renderClickableText } from "../utils/linkifyText";

const normPhone = (p) => String(p || "").replace(/@.*/, "").replace(/\D/g, "").slice(-9);
const normEmail = (e) => {
  const m = String(e || "").match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  return (m ? m[0] : String(e || "")).trim().toLowerCase();
};

const toTs = (val) => {
  if (!val) return 0;
  if (typeof val === "number") return val < 1e12 ? val * 1000 : val;
  const n = Number(val);
  if (!Number.isNaN(n) && n > 1e9) return n < 1e12 ? n * 1000 : n;
  const d = new Date(val).getTime();
  return Number.isNaN(d) ? 0 : d;
};

const fmtShortTime = (ts) => {
  if (!ts) return "";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString("es-EC", { day: "2-digit", month: "short" });
};

const CHANNEL_BADGE = {
  whatsapp: { label: "WhatsApp", color: "#15803D", bg: "rgba(21,128,61,0.12)" },
  email: { label: "Correo", color: "#2563EB", bg: "rgba(37,99,235,0.10)" },
  ticket: { label: "Ticket", color: "#D97706", bg: "rgba(217,119,6,0.12)" }
};

export const BandejaOmnicanal = ({ db, setDb, guardarEnSupa, setModulo, setFocusContactoId }) => {
  const isMobile = useIsMobile(980);
  const [canalFilter, setCanalFilter] = useState("todos"); // todos | whatsapp | email | ticket
  const [statusFilter, setStatusFilter] = useState("todos"); // todos | sin_responder | mios | sin_asignar
  const [search, setSearch] = useState("");
  const [selectedKey, setSelectedKey] = useState(null);
  const [showMobileLead, setShowMobileLead] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [replySubject, setReplySubject] = useState("");
  const [sending, setSending] = useState(false);
  const [quickPayModal, setQuickPayModal] = useState(false);
  const [quickPayForm, setQuickPayForm] = useState({ concepto: "", monto: 0, fecha_vencimiento: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10) });
  const [quickFollowModal, setQuickFollowModal] = useState(false);
  const [quickFollowForm, setQuickFollowForm] = useState({ titulo: "", fecha: new Date(Date.now() + 86400000).toISOString().slice(0, 10), hora: "10:00" });
  const [creatingLead, setCreatingLead] = useState(false);
  const endRef = useRef(null);

  const orgActual = (db.organizacion || []).find(o => o.id === db.usuario?.org_id) || (db.organizacion || [])[0];
  const orgName = orgActual?.nombre || db.empresaConfigs?.nombre || "Ensing";
  const bankDetails = useMemo(
    () => ({ ...DEFAULT_BANK_DETAILS, ...(orgActual?.config?.datos_bancarios || {}) }),
    [orgActual]
  );

  const waAccs = useMemo(
    () => getAccessibleWhatsAppAccounts(db.whatsapp_accounts, db.usuario),
    [db.whatsapp_accounts, db.usuario]
  );
  const allowedWaIds = useMemo(() => new Set(waAccs.map(a => String(a.id))), [waAccs]);
  const waAccMap = useMemo(() => new Map(waAccs.map(a => [String(a.id), a])), [waAccs]);

  // Índice rápido de contactos y deals
  const contactByPhone = useMemo(() => {
    const m = new Map();
    (db.contactos || []).forEach(c => {
      const p = normPhone(c?.telefono);
      if (p && p.length >= 7) m.set(p, c);
    });
    return m;
  }, [db.contactos]);

  const contactByEmail = useMemo(() => {
    const m = new Map();
    (db.contactos || []).forEach(c => {
      const e = normEmail(c?.email);
      if (e) m.set(e, c);
    });
    return m;
  }, [db.contactos]);

  const findLinkedContext = (contact, phoneRaw, emailRaw, dealIdHint) => {
    let ct = contact || null;
    if (!ct && phoneRaw) ct = contactByPhone.get(normPhone(phoneRaw)) || null;
    if (!ct && emailRaw) ct = contactByEmail.get(normEmail(emailRaw)) || null;

    let deal = dealIdHint ? (db.deals || []).find(d => d && d.id === dealIdHint) || null : null;
    if (!deal && ct) {
      deal = (db.deals || []).find(d => d && d.contacto_id === ct.id) || null;
    }
    return { contact: ct, deal };
  };

  // Construir hilos unificados (WhatsApp + Correo + Tickets)
  const threads = useMemo(() => {
    const list = [];
    const myNameLow = String(db.usuario?.name || "").trim().toLowerCase();

    // 1. WhatsApp (aislado estrictamente a cuentas permitidas del usuario)
    const waGroups = new Map();
    (db.whatsapp_messages || []).forEach(m => {
      if (!m || String(m.id || "").startsWith("stub_")) return;
      const accId = String(m.account_id || m.accountId || "");
      if (accId && !allowedWaIds.has(accId)) return;
      const rawChat = String(m.chat_id || m.contact_number || "");
      if (!rawChat || rawChat.includes("@g.us") || rawChat.includes("status@broadcast")) return;
      const p9 = normPhone(m.contact_number || rawChat);
      const key = `wa:${accId}:${p9 || rawChat}`;
      if (!waGroups.has(key)) waGroups.set(key, []);
      waGroups.get(key).push(m);
    });

    waGroups.forEach((msgs, key) => {
      msgs.sort((a, b) => toTs(a.timestamp || a.creado) - toTs(b.timestamp || b.creado));
      const last = msgs[msgs.length - 1];
      const accId = String(last.account_id || last.accountId || "");
      const phoneClean = String(last.contact_number || last.chat_id || "").replace(/@.*/, "");
      const { contact, deal } = findLinkedContext(null, phoneClean, "", last.deal_id);
      const title = contact?.nombre || last.contact_name || phoneClean || "Chat WhatsApp";
      const lastTs = toTs(last.timestamp || last.creado);
      const unanswered = !(last.from_me ?? last.fromMe);
      const assignedTo = deal?.responsable || "";
      const isMine = Boolean(assignedTo && myNameLow && assignedTo.toLowerCase() === myNameLow);
      list.push({
        key,
        canal: "whatsapp",
        accountId: accId,
        accountLabel: waAccMap.get(accId)?.nombre || waAccMap.get(accId)?.phone || "WhatsApp",
        chatId: last.chat_id || phoneClean,
        phone: contact?.telefono || phoneClean,
        email: contact?.email || "",
        title,
        subtitle: contact?.empresa || phoneClean,
        preview: last.body || (last.media_type ? `[${last.media_type}]` : "Mensaje multimedia"),
        lastTs,
        unanswered,
        assignedTo,
        isMine,
        contact,
        deal,
        messages: msgs.slice(-60).map(m => ({
          id: m.id,
          fromMe: Boolean(m.from_me ?? m.fromMe),
          author: (m.from_me ?? m.fromMe) ? "Equipo" : title,
          text: m.body || (m.media_type ? `[Adjunto: ${m.media_type}]` : "[Multimedia]"),
          ts: toTs(m.timestamp || m.creado)
        }))
      });
    });

    // 2. Correos Electrónicos (agrupados por dirección de correo del cliente)
    const emailGroups = new Map();
    const myEmails = new Set((db.email_accounts || []).map(a => normEmail(a?.email || a?.user)).filter(Boolean));
    if (db.usuario?.email) myEmails.add(normEmail(db.usuario.email));

    (db.emails || []).forEach(em => {
      if (!em) return;
      const isSent = em.carpeta === "enviados" || myEmails.has(normEmail(em.de));
      const peer = isSent ? normEmail(em.para) : normEmail(em.de);
      if (!peer) return;
      const key = `em:${peer}`;
      if (!emailGroups.has(key)) emailGroups.set(key, []);
      emailGroups.get(key).push({ ...em, _isSent: isSent });
    });

    emailGroups.forEach((msgs, key) => {
      msgs.sort((a, b) => toTs(a.fecha || a.creado) - toTs(b.fecha || b.creado));
      const last = msgs[msgs.length - 1];
      const peerEmail = key.slice(3);
      const { contact, deal } = findLinkedContext(null, "", peerEmail, last.deal_id);
      const title = contact?.nombre || peerEmail;
      const lastTs = toTs(last.fecha || last.creado);
      const unanswered = !last._isSent;
      const assignedTo = deal?.responsable || "";
      const isMine = Boolean(assignedTo && myNameLow && assignedTo.toLowerCase() === myNameLow);
      const cleanBody = (m) => String(m.cuerpo || m.body || m.html || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

      list.push({
        key,
        canal: "email",
        accountId: last.account_id || "",
        accountLabel: "Correo",
        phone: contact?.telefono || "",
        email: peerEmail,
        subject: last.asunto || "Seguimiento",
        title,
        subtitle: last.asunto || peerEmail,
        preview: cleanBody(last).slice(0, 120) || last.asunto || "(Sin contenido)",
        lastTs,
        unanswered,
        assignedTo,
        isMine,
        contact,
        deal,
        messages: msgs.slice(-40).map(m => ({
          id: m.id,
          fromMe: Boolean(m._isSent),
          author: m._isSent ? (db.usuario?.name || "Yo") : title,
          subject: m.asunto || "",
          text: cleanBody(m) || "(Sin texto)",
          ts: toTs(m.fecha || m.creado)
        }))
      });
    });

    // 3. Tickets de Soporte / Portal del Cliente
    (db.tickets_soporte || []).forEach(tk => {
      if (!tk) return;
      const msgs = Array.isArray(tk.mensajes) ? tk.mensajes : [];
      const lastMsg = msgs[msgs.length - 1];
      const lastTs = toTs(lastMsg?.fecha || tk.actualizado || tk.creado);
      const { contact, deal } = findLinkedContext(null, tk.cliente_telefono, tk.cliente_email, tk.deal_id);
      const unanswered = tk.estado !== "cerrado" && (!lastMsg || lastMsg.rol === "cliente");
      const assignedTo = tk.asignado_a || deal?.responsable || "";
      const isMine = Boolean(assignedTo && myNameLow && assignedTo.toLowerCase() === myNameLow);

      list.push({
        key: `tk:${tk.id}`,
        canal: "ticket",
        ticketObj: tk,
        accountLabel: tk.numero || "Ticket",
        phone: tk.cliente_telefono || contact?.telefono || "",
        email: tk.cliente_email || contact?.email || "",
        title: tk.cliente_nombre || contact?.nombre || "Cliente",
        subtitle: `${tk.numero || ""} · ${tk.asunto || "Soporte"}`,
        preview: lastMsg?.texto || tk.descripcion || tk.asunto || "Ticket abierto",
        lastTs,
        unanswered,
        assignedTo,
        isMine,
        contact,
        deal,
        messages: [
          ...(tk.descripcion ? [{ id: `desc_${tk.id}`, fromMe: false, author: tk.cliente_nombre || "Cliente", text: tk.descripcion, ts: toTs(tk.creado) }] : []),
          ...msgs.map((m, idx) => ({
            id: m.id || `m_${idx}`,
            fromMe: m.rol !== "cliente",
            author: m.autor || (m.rol === "cliente" ? tk.cliente_nombre : "Soporte"),
            text: m.texto || "",
            ts: toTs(m.fecha)
          }))
        ]
      });
    });

    return list.sort((a, b) => b.lastTs - a.lastTs);
  }, [db.whatsapp_messages, db.emails, db.tickets_soporte, db.deals, db.email_accounts, db.usuario, allowedWaIds, waAccMap, contactByPhone, contactByEmail]);

  const filteredThreads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return threads.filter(th => {
      if (canalFilter !== "todos" && th.canal !== canalFilter) return false;
      if (statusFilter === "sin_responder" && !th.unanswered) return false;
      if (statusFilter === "mios" && !th.isMine) return false;
      if (statusFilter === "sin_asignar" && th.assignedTo) return false;
      if (!q) return true;
      const hay = [th.title, th.subtitle, th.preview, th.phone, th.email, th.assignedTo].filter(Boolean).join(" ").toLowerCase();
      return hay.includes(q);
    });
  }, [threads, canalFilter, statusFilter, search]);

  const activeThread = useMemo(
    () => threads.find(t => t.key === selectedKey) || null,
    [threads, selectedKey]
  );

  useEffect(() => {
    if (!selectedKey && !isMobile && filteredThreads.length > 0) {
      setSelectedKey(filteredThreads[0].key);
    }
  }, [selectedKey, isMobile, filteredThreads]);

  useEffect(() => {
    if (activeThread?.canal === "email") {
      const subj = activeThread.subject || "Seguimiento";
      setReplySubject(subj.toLowerCase().startsWith("re:") ? subj : `Re: ${subj}`);
    } else {
      setReplySubject("");
    }
    setTimeout(() => endRef.current?.scrollIntoView({ behavior: "smooth" }), 80);
  }, [activeThread?.key, activeThread?.messages?.length]);

  // Resumen financiero rápido del cliente activo
  const clientFinance = useMemo(() => {
    if (!activeThread) return { cobrado: 0, pendiente: 0, links: [], quotes: [] };
    const cid = activeThread.contact?.id;
    const nameL = String(activeThread.title || "").trim().toLowerCase();
    const match = (r) => r && ((cid && r.contacto_id === cid) || (nameL && String(r.cliente_nombre || "").trim().toLowerCase() === nameL) || (activeThread.deal?.id && r.deal_id === activeThread.deal.id));
    const links = (db.enlaces_cobro || []).filter(match);
    const quotes = (db.cotizaciones || []).filter(match);
    let cobrado = 0;
    let pendiente = 0;
    links.forEach(l => {
      if (l.estado === "aprobado") cobrado += Number(l.monto) || 0;
      else pendiente += Number(l.monto) || 0;
    });
    return { cobrado, pendiente, links, quotes };
  }, [activeThread, db.enlaces_cobro, db.cotizaciones]);

  const enviarRespuesta = async () => {
    if (!activeThread || !replyText.trim() || sending) return;
    const texto = replyText.trim();
    setSending(true);
    try {
      if (activeThread.canal === "whatsapp") {
        const acc = waAccMap.get(activeThread.accountId) || waAccs.find(a => a.estado === "conectado" || a.ready) || waAccs[0];
        if (!acc) return sileo.error("No hay una cuenta de WhatsApp conectada.");
        const r = await fetch(`${getApiUrl(db)}/api/whatsapp/send`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            accountId: acc.id,
            phone: activeThread.phone || activeThread.chatId,
            text: texto,
            dealId: activeThread.deal?.id || null,
            org_id: db.usuario?.org_id
          })
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) return sileo.error(j.error || "No se pudo enviar el mensaje de WhatsApp.");
        // Reflejar inmediatamente en el hilo
        const optimistic = {
          id: j.messageId || `wa_${uid()}`,
          org_id: db.usuario?.org_id,
          account_id: acc.id,
          chat_id: activeThread.chatId,
          contact_number: activeThread.phone,
          contact_name: activeThread.title,
          from_me: true,
          body: texto,
          timestamp: Date.now()
        };
        if (setDb) {
          setDb(d => ({ ...d, whatsapp_messages: [...(d.whatsapp_messages || []), optimistic] }));
        }
        setReplyText("");
        sileo.success("WhatsApp enviado");
      } else if (activeThread.canal === "email") {
        const emailAccs = db.email_accounts || [];
        const acc = emailAccs.find(a => String(a.id) === String(activeThread.accountId)) || emailAccs.find(a => a.active) || emailAccs[0];
        if (!acc) return sileo.error("No hay una cuenta de correo conectada.");
        await sendCrmEmail({
          db,
          account: acc,
          accountId: acc.id,
          to: activeThread.email,
          subject: replySubject.trim() || `Re: ${activeThread.subject || "Seguimiento"}`,
          body: texto,
          dealId: activeThread.deal?.id || null,
          contactoId: activeThread.contact?.id || null
        });
        await guardarEnSupa("emails", {
          id: "em" + uid(),
          account_id: acc.id,
          user_id: db.usuario?.id,
          de: acc.email || acc.user || db.usuario?.email || "",
          para: activeThread.email,
          asunto: replySubject.trim() || `Re: ${activeThread.subject || "Seguimiento"}`,
          cuerpo: texto,
          carpeta: "enviados",
          leido: true,
          fecha: new Date().toISOString()
        });
        setReplyText("");
        sileo.success("Correo enviado");
      } else if (activeThread.canal === "ticket" && activeThread.ticketObj) {
        const tk = activeThread.ticketObj;
        const nextMsg = {
          id: "tm_" + uid(),
          autor: db.usuario?.name || "Soporte",
          rol: "agente",
          texto,
          fecha: new Date().toISOString()
        };
        const updated = {
          ...tk,
          estado: tk.estado === "abierto" ? "en_progreso" : tk.estado,
          asignado_a: tk.asignado_a || db.usuario?.name || "",
          actualizado: new Date().toISOString(),
          mensajes: [...(tk.mensajes || []), nextMsg]
        };
        const { error } = await guardarEnSupa("tickets_soporte", updated);
        if (!error) {
          setReplyText("");
          sileo.success("Respuesta registrada en el ticket");
        }
      }
    } catch (err) {
      sileo.error(err?.message || "No se pudo enviar el mensaje.");
    } finally {
      setSending(false);
    }
  };

  const crearLeadDesdeChat = async () => {
    if (!activeThread || creatingLead) return;
    setCreatingLead(true);
    try {
      let ct = activeThread.contact;
      if (!ct) {
        const newCt = {
          id: "c" + uid(),
          nombre: activeThread.title,
          telefono: activeThread.phone || "",
          email: activeThread.email || "",
          estado: "lead",
          fuente: CHANNEL_BADGE[activeThread.canal]?.label || "Inbox",
          avatar: String(activeThread.title || "L").slice(0, 2).toUpperCase(),
          color: T.teal,
          creado: new Date().toISOString()
        };
        const { error: cErr } = await guardarEnSupa("contactos", newCt);
        if (cErr) return;
        ct = newCt;
      }
      const pl = (db.pipelines || [])[0];
      const newDeal = {
        id: "d" + uid(),
        titulo: `Oportunidad · ${ct.nombre}`,
        contacto_id: ct.id,
        pipeline_id: pl?.id || null,
        etapa_id: pl?.etapas?.[0]?.id || null,
        valor: 0,
        responsable: db.usuario?.name || "",
        creado: new Date().toISOString()
      };
      const { error } = await guardarEnSupa("deals", newDeal);
      if (!error) sileo.success("Lead creado en el Pipeline");
    } finally {
      setCreatingLead(false);
    }
  };

  const cambiarEtapa = async (etapaId) => {
    if (!activeThread?.deal) return;
    const { error } = await guardarEnSupa("deals", { ...activeThread.deal, etapa_id: etapaId });
    if (!error) sileo.success("Etapa del Lead actualizada");
  };

  const generarEInsertarCobro = async () => {
    if (!activeThread) return;
    if (!quickPayForm.concepto.trim() || !(Number(quickPayForm.monto) > 0)) {
      return sileo.error("Indica el concepto y el monto.");
    }
    const tok = "pay" + uid();
    const rec = {
      id: "plk" + uid(),
      token: tok,
      contacto_id: activeThread.contact?.id || null,
      deal_id: activeThread.deal?.id || null,
      cliente_nombre: activeThread.title,
      cliente_telefono: activeThread.phone || "",
      cliente_email: activeThread.email || "",
      concepto: quickPayForm.concepto.trim(),
      monto: Number(quickPayForm.monto) || 0,
      fecha_vencimiento: quickPayForm.fecha_vencimiento,
      empresa_emisora: orgName,
      datos_bancarios: { ...bankDetails },
      estado: "pendiente",
      creado: new Date().toISOString()
    };
    const { error } = await guardarEnSupa("enlaces_cobro", rec);
    if (!error) {
      const url = buildCobroLink(tok);
      setReplyText(prev => `${prev ? prev + "\n\n" : ""}Le comparto el enlace de pago por ${rec.concepto} (${money(rec.monto)}):\n${url}`);
      setQuickPayModal(false);
      setQuickPayForm({ concepto: "", monto: 0, fecha_vencimiento: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10) });
      sileo.success("Enlace generado e insertado en tu respuesta");
    }
  };

  const agendarSeguimiento = async () => {
    if (!activeThread || !quickFollowForm.titulo.trim()) return sileo.error("Indica el motivo del seguimiento.");
    const { error } = await guardarEnSupa("actividades", {
      id: "act" + uid(),
      tipo: "Seguimiento",
      titulo: quickFollowForm.titulo.trim(),
      descripcion: `Agendado desde Inbox Único (${activeThread.title})`,
      contacto_id: activeThread.contact?.id || null,
      deal_id: activeThread.deal?.id || null,
      fecha: `${quickFollowForm.fecha}T${quickFollowForm.hora || "10:00"}`,
      responsable: db.usuario?.name || "",
      completada: false,
      creado: new Date().toISOString()
    });
    if (!error) {
      setQuickFollowModal(false);
      setQuickFollowForm({ titulo: "", fecha: new Date(Date.now() + 86400000).toISOString().slice(0, 10), hora: "10:00" });
      sileo.success("Seguimiento programado");
    }
  };

  const activeDealPipe = activeThread?.deal ? (db.pipelines || []).find(p => p.id === activeThread.deal.pipeline_id) : null;
  const unansweredTotal = threads.filter(t => t.unanswered).length;

  const showList = !isMobile || !activeThread;
  const showChat = !isMobile || (Boolean(activeThread) && !showMobileLead);
  const showLead = (!isMobile && Boolean(activeThread)) || (isMobile && Boolean(activeThread) && showMobileLead);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, height: isMobile ? "auto" : "calc(100vh - 96px)" }}>
      <EncabezadoSeccion
        title="Bandeja Omnicanal (Inbox Único)"
        sub={`WhatsApp, Correo y Tickets en una sola vista · ${unansweredTotal} sin responder`}
      />

      <div style={{
        display: "grid",
        gridTemplateColumns: isMobile ? "1fr" : (activeThread ? "295px 1fr 285px" : "295px 1fr"),
        gap: 12,
        flex: 1,
        minHeight: isMobile ? 520 : 0,
        overflow: isMobile ? "visible" : "hidden"
      }}>
        {/* COLUMNA 1: LISTA UNIFICADA */}
        {showList && (
          <Tarjeta style={{ padding: 12, background: T.bg1, display: "flex", flexDirection: "column", gap: 9, overflow: "hidden" }}>
            <div style={{ position: "relative" }}>
              <Ico k="search" size={13} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: T.whiteDim, pointerEvents: "none" }} />
              <Inp value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar conversación..." style={{ paddingLeft: 29, height: 34, fontSize: 12.5 }} />
            </div>

            <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
              {[
                { id: "todos", label: "Todos" },
                { id: "whatsapp", label: "WhatsApp" },
                { id: "email", label: "Correo" },
                { id: "ticket", label: "Tickets" }
              ].map(c => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCanalFilter(c.id)}
                  style={{
                    padding: "4px 9px", borderRadius: 6, fontSize: 11, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
                    background: canalFilter === c.id ? T.teal : T.bg0,
                    color: canalFilter === c.id ? T.btnText : T.whiteOff,
                    border: `1px solid ${canalFilter === c.id ? T.teal : T.border}`
                  }}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <Sel value={statusFilter} onChange={e => setStatusFilter(e.target.value)} style={{ height: 30, fontSize: 11.5 }}>
              <option value="todos">Estado: Todos ({threads.length})</option>
              <option value="sin_responder">Sin responder ({unansweredTotal})</option>
              <option value="mios">Asignados a mí</option>
              <option value="sin_asignar">Sin asignar</option>
            </Sel>

            <div style={{ overflowY: "auto", flex: 1, display: "flex", flexDirection: "column", gap: 6 }}>
              {filteredThreads.map(th => {
                const active = activeThread?.key === th.key;
                const badge = CHANNEL_BADGE[th.canal] || CHANNEL_BADGE.whatsapp;
                return (
                  <button
                    key={th.key}
                    type="button"
                    onClick={() => { setSelectedKey(th.key); setShowMobileLead(false); }}
                    style={{
                      textAlign: "left", padding: "10px 10px", borderRadius: 8, cursor: "pointer", fontFamily: "inherit",
                      background: active ? T.bg2 : "transparent",
                      border: `1px solid ${active ? T.teal : T.border}`,
                      display: "flex", flexDirection: "column", gap: 4
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: T.white, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {th.title}
                      </span>
                      <span style={{ fontSize: 10.5, color: T.whiteDim, whiteSpace: "nowrap" }}>{fmtShortTime(th.lastTs)}</span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <span style={{ fontSize: 9.5, fontWeight: 700, padding: "1px 6px", borderRadius: 99, color: badge.color, background: badge.bg }}>
                        {badge.label}
                      </span>
                      {th.unanswered && (
                        <span style={{ fontSize: 9.5, fontWeight: 700, padding: "1px 6px", borderRadius: 99, background: "rgba(220,38,38,0.12)", color: T.red }}>
                          Sin responder
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 11.5, color: T.whiteDim, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {th.preview}
                    </div>
                  </button>
                );
              })}
              {filteredThreads.length === 0 && <Vacio text="No hay conversaciones para este filtro." />}
            </div>
          </Tarjeta>
        )}

        {/* COLUMNA 2: CONVERSACIÓN Y RESPUESTA */}
        {showChat && (
          !activeThread ? (
            <Tarjeta style={{ padding: 48, textAlign: "center", background: T.bg1, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Vacio text="Selecciona una conversación de WhatsApp, Correo o Ticket para responder y gestionar el Lead desde aquí." />
            </Tarjeta>
          ) : (
            <Tarjeta style={{ padding: 0, background: T.bg1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
              {/* Cabecera del hilo */}
              <div style={{ padding: "12px 14px", borderBottom: `1px solid ${T.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                  {isMobile && <Btn size="sm" variant="secundario" onClick={() => setSelectedKey(null)}>←</Btn>}
                  <Av text={String(activeThread.title || "C").slice(0, 2).toUpperCase()} color={CHANNEL_BADGE[activeThread.canal]?.color || T.teal} size={34} fs={12} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 800, color: T.white, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{activeThread.title}</div>
                    <div style={{ fontSize: 11, color: T.whiteDim }}>{CHANNEL_BADGE[activeThread.canal]?.label} · {activeThread.accountLabel} · {activeThread.subtitle}</div>
                  </div>
                </div>
                {isMobile && (
                  <Btn size="sm" variant="secundario" onClick={() => setShowMobileLead(true)}>Lead</Btn>
                )}
              </div>

              {/* Mensajes */}
              <div style={{ flex: 1, overflowY: "auto", padding: 14, display: "flex", flexDirection: "column", gap: 9, background: T.bg0 }}>
                {activeThread.messages.map(m => (
                  <div key={m.id} style={{ display: "flex", justifyContent: m.fromMe ? "flex-end" : "flex-start" }}>
                    <div style={{
                      maxWidth: "80%", padding: "9px 12px", borderRadius: 10,
                      background: m.fromMe ? T.teal : T.bg1,
                      color: m.fromMe ? T.btnText : T.white,
                      border: m.fromMe ? "none" : `1px solid ${T.border}`
                    }}>
                      {m.subject && (
                        <div style={{ fontSize: 11, fontWeight: 800, opacity: 0.8, marginBottom: 3 }}>{m.subject}</div>
                      )}
                      <div style={{ fontSize: 12.5, lineHeight: 1.45, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                        {renderClickableText(m.text, { isMe: Boolean(m.fromMe), formatWhatsApp: activeThread.canal === "whatsapp" })}
                      </div>
                      <div style={{ fontSize: 10, opacity: 0.65, textAlign: "right", marginTop: 4 }}>{fmtShortTime(m.ts)}</div>
                    </div>
                  </div>
                ))}
                <div ref={endRef} />
              </div>

              {/* Compositor de respuesta */}
              <div style={{ padding: 12, borderTop: `1px solid ${T.border}`, background: T.bg1, display: "flex", flexDirection: "column", gap: 7 }}>
                {activeThread.canal === "email" && (
                  <Inp value={replySubject} onChange={e => setReplySubject(e.target.value)} placeholder="Asunto del correo..." style={{ height: 32, fontSize: 12 }} />
                )}
                <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
                  <textarea
                    rows={2}
                    value={replyText}
                    onChange={e => setReplyText(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        enviarRespuesta();
                      }
                    }}
                    placeholder={`Responder por ${CHANNEL_BADGE[activeThread.canal]?.label}... (Enter para enviar)`}
                    style={{
                      flex: 1, padding: "8px 11px", borderRadius: 8, border: `1px solid ${T.border}`,
                      background: T.bg0, color: T.white, fontSize: 12.5, fontFamily: "inherit", resize: "none"
                    }}
                  />
                  <Btn size="sm" onClick={enviarRespuesta} disabled={sending || !replyText.trim()} style={{ height: 38 }}>
                    <Ico k="send" size={13} /> {sending ? "..." : "Enviar"}
                  </Btn>
                </div>
              </div>
            </Tarjeta>
          )
        )}

        {/* COLUMNA 3: PANEL LATERAL DEL LEAD Y ACCIONES COMERCIALES */}
        {showLead && activeThread && (
          <Tarjeta style={{ padding: 14, background: T.bg1, display: "flex", flexDirection: "column", gap: 12, overflowY: "auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: 13, color: T.white }}>Ficha Rápida del Lead</strong>
              {isMobile && <Btn size="sm" variant="secundario" onClick={() => setShowMobileLead(false)}>Volver al chat</Btn>}
            </div>

            <div style={{ padding: 11, borderRadius: 8, background: T.bg0, border: `1px solid ${T.border}`, fontSize: 12, display: "flex", flexDirection: "column", gap: 4 }}>
              <strong style={{ fontSize: 13.5, color: T.white }}>{activeThread.title}</strong>
              {activeThread.contact?.empresa && <span style={{ color: T.whiteDim }}>{activeThread.contact.empresa}</span>}
              {activeThread.phone && <span style={{ color: T.whiteOff }}>{activeThread.phone}</span>}
              {activeThread.email && <span style={{ color: T.whiteOff }}>{activeThread.email}</span>}
            </div>

            {/* Estado Pipeline */}
            {activeThread.deal ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase" }}>Negocio en Pipeline</div>
                <div style={{ fontSize: 13, fontWeight: 700, color: T.white }}>{activeThread.deal.titulo}</div>
                <div style={{ fontSize: 12, color: T.green, fontWeight: 700 }}>{money(activeThread.deal.valor || 0)}</div>
                {activeDealPipe?.etapas?.length > 0 && (
                  <Sel value={activeThread.deal.etapa_id || ""} onChange={e => cambiarEtapa(e.target.value)} style={{ height: 32, fontSize: 12 }}>
                    {activeDealPipe.etapas.map(et => <option key={et.id} value={et.id}>{et.nombre}</option>)}
                  </Sel>
                )}
              </div>
            ) : (
              <Btn size="sm" onClick={crearLeadDesdeChat} disabled={creatingLead}>
                <Ico k="plus" size={12} /> {creatingLead ? "Creando..." : "Crear Lead en Pipeline"}
              </Btn>
            )}

            {/* Finanzas rápidas */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <div style={{ padding: 9, borderRadius: 7, background: T.bg0, border: `1px solid ${T.border}` }}>
                <div style={{ fontSize: 10, color: T.whiteDim, fontWeight: 700 }}>COBRADO</div>
                <div style={{ fontSize: 14, fontWeight: 800, color: T.green }}>{money(clientFinance.cobrado)}</div>
              </div>
              <div style={{ padding: 9, borderRadius: 7, background: T.bg0, border: `1px solid ${T.border}` }}>
                <div style={{ fontSize: 10, color: T.whiteDim, fontWeight: 700 }}>PENDIENTE</div>
                <div style={{ fontSize: 14, fontWeight: 800, color: clientFinance.pendiente > 0 ? T.amber : T.whiteDim }}>{money(clientFinance.pendiente)}</div>
              </div>
            </div>

            {/* Acciones sin salir del chat */}
            <div style={{ display: "flex", flexDirection: "column", gap: 7, paddingTop: 6, borderTop: `1px solid ${T.border}` }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: T.whiteDim, textTransform: "uppercase" }}>Acciones Rápidas</div>

              {activeThread.contact && setModulo && (
                <Btn size="sm" variant="secundario" onClick={() => {
                  if (setFocusContactoId) setFocusContactoId(activeThread.contact.id);
                  setModulo("cliente_360");
                }}>
                  <Ico k="idcard" size={12} /> Abrir Expediente 360°
                </Btn>
              )}

              <Btn size="sm" variant="secundario" onClick={() => setQuickPayModal(true)}>
                <Ico k="credit-card" size={12} /> Crear e Insertar Enlace de Cobro
              </Btn>

              <Btn size="sm" variant="secundario" onClick={() => setQuickFollowModal(true)}>
                <Ico k="calendar" size={12} /> Agendar Seguimiento
              </Btn>

              {clientFinance.links.filter(l => l.estado !== "aprobado").slice(0, 2).map(l => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => {
                    const u = buildCobroLink(l.token || l.id);
                    setReplyText(prev => `${prev ? prev + "\n" : ""}Enlace de pago (${l.concepto} - ${money(l.monto)}):\n${u}`);
                    sileo.success("Enlace insertado en el mensaje");
                  }}
                  style={{
                    textAlign: "left", padding: "7px 9px", borderRadius: 7, background: T.bg0, border: `1px solid ${T.border}`,
                    color: T.whiteOff, fontSize: 11.5, cursor: "pointer", fontFamily: "inherit"
                  }}
                >
                  Insertar cobro: <strong>{l.concepto}</strong> ({money(l.monto)})
                </button>
              ))}

              {clientFinance.quotes.slice(0, 2).map(qt => (
                <button
                  key={qt.id}
                  type="button"
                  onClick={() => {
                    const u = `${window.location.origin}${window.location.pathname}#/propuesta/${qt.token || qt.id}`;
                    setReplyText(prev => `${prev ? prev + "\n" : ""}Le comparto su cotización formal (${qt.titulo || qt.numero}):\n${u}`);
                    sileo.success("Enlace de cotización insertado");
                  }}
                  style={{
                    textAlign: "left", padding: "7px 9px", borderRadius: 7, background: T.bg0, border: `1px solid ${T.border}`,
                    color: T.whiteOff, fontSize: 11.5, cursor: "pointer", fontFamily: "inherit"
                  }}
                >
                  Insertar cotización: <strong>{qt.titulo || qt.numero}</strong>
                </button>
              ))}
            </div>
          </Tarjeta>
        )}
      </div>

      {/* MODAL COBRO RÁPIDO DESDE EL CHAT */}
      <Modal open={quickPayModal} onClose={() => setQuickPayModal(false)} title={`Crear Enlace de Cobro · ${activeThread?.title || ""}`} width={460}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Campo label="Concepto *">
            <Inp value={quickPayForm.concepto} onChange={e => setQuickPayForm(p => ({ ...p, concepto: e.target.value }))} placeholder="Ej. Anticipo 50% servicio" />
          </Campo>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Monto (USD) *">
              <Inp type="number" min={1} value={quickPayForm.monto} onChange={e => setQuickPayForm(p => ({ ...p, monto: e.target.value }))} />
            </Campo>
            <Campo label="Vencimiento">
              <Inp type="date" value={quickPayForm.fecha_vencimiento} onChange={e => setQuickPayForm(p => ({ ...p, fecha_vencimiento: e.target.value }))} />
            </Campo>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <Btn variant="secundario" onClick={() => setQuickPayModal(false)}>Cancelar</Btn>
            <Btn onClick={generarEInsertarCobro}>Generar e Insertar en Respuesta</Btn>
          </div>
        </div>
      </Modal>

      {/* MODAL SEGUIMIENTO */}
      <Modal open={quickFollowModal} onClose={() => setQuickFollowModal(false)} title={`Agendar Seguimiento · ${activeThread?.title || ""}`} width={440}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Campo label="Motivo *">
            <Inp value={quickFollowForm.titulo} onChange={e => setQuickFollowForm(p => ({ ...p, titulo: e.target.value }))} placeholder="Ej. Confirmar cierre y envío de contrato" />
          </Campo>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Fecha">
              <Inp type="date" value={quickFollowForm.fecha} onChange={e => setQuickFollowForm(p => ({ ...p, fecha: e.target.value }))} />
            </Campo>
            <Campo label="Hora">
              <Inp type="time" value={quickFollowForm.hora} onChange={e => setQuickFollowForm(p => ({ ...p, hora: e.target.value }))} />
            </Campo>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <Btn variant="secundario" onClick={() => setQuickFollowModal(false)}>Cancelar</Btn>
            <Btn onClick={agendarSeguimiento}>Agendar</Btn>
          </div>
        </div>
      </Modal>
    </div>
  );
};

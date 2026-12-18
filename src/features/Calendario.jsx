import { useState } from "react";
import { format, addMonths, subMonths, startOfMonth, endOfMonth, startOfWeek, endOfWeek, isSameMonth, isSameDay, addDays } from "date-fns";
import { es } from "date-fns/locale";
import { T } from "../theme";
import { money, uid } from "../utils";
import { Btn, Inp, Sel, Campo, Modal, Tarjeta, EncabezadoSeccion, Ico } from "../components/ui";
import { sileo as toast } from "../utils/sileo";
import { getNotificationSupportInfo, requestBrowserNotificationPermission, saveReminderPrefs } from "../utils/reminderNotifications";

export const Calendario = ({ db, setDb, guardarEnSupa }) => {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [showNuevaCita, setShowNuevaCita] = useState(false);
  const [fCita, setFCita] = useState({ tipo: "reunion", titulo: "", fecha: "", contactoId: "", dealId: "", duracion: 30, notas: "" });

  const guardarCita = async () => {
    if (!fCita.titulo.trim() || !fCita.fecha) return;
    const nueva = {
      id: "a" + uid(),
      tipo: fCita.tipo || "reunion",
      titulo: fCita.titulo.trim(),
      fecha: fCita.fecha,
      duracion: +fCita.duracion || 30,
      contacto_id: fCita.contactoId || null,
      deal_id: fCita.dealId || null,
      responsable: db.usuario?.name || "",
      notas: fCita.notas || "",
      hecho: false
    };
    if (setDb) setDb(d => ({ ...d, actividades: [nueva, ...(d.actividades || [])] }));
    if (guardarEnSupa) await guardarEnSupa("actividades", nueva);

    const info = getNotificationSupportInfo();
    if (info.supported && info.permission === "default") {
      const perm = await requestBrowserNotificationPermission();
      if (perm.ok) saveReminderPrefs(db.usuario, { pushNotif: true, soundEnabled: true });
    }
    toast.success("Cita y recordatorio programados");
    setShowNuevaCita(false);
    setFCita({ tipo: "reunion", titulo: "", fecha: "", contactoId: "", dealId: "", duracion: 30, notas: "" });
  };

  const nextMonth = () => setCurrentDate(addMonths(currentDate, 1));
  const prevMonth = () => setCurrentDate(subMonths(currentDate, 1));
  const today = () => setCurrentDate(new Date());

  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(monthStart);
  const startDate = startOfWeek(monthStart, { weekStarts: 1 }); // Comienza el lunes
  const endDate = endOfWeek(monthEnd, { weekStarts: 1 });

  const dateFormat = "MMMM yyyy";
  const days = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

  // Recopilar eventos del mes
  const getEventosDelDia = (dia) => {
    const evts = [];
    
    // Tareas vencimiento
    db.tareas?.forEach(t => {
      if (t.vencimiento && isSameDay(new Date(t.vencimiento), dia)) {
        evts.push({ id: t.id, tipo: "tarea", titulo: t.titulo, color: T.amber, icono: "check" });
      }
    });

    // Actividades (Reuniones, llamadas)
    db.actividades?.forEach(a => {
      if (a.fecha && isSameDay(new Date(a.fecha), dia)) {
        evts.push({ id: a.id, tipo: "act", titulo: a.titulo, color: T.teal, icono: "lightning" });
      }
    });

    // Cierres de Deals
    db.deals?.forEach(d => {
      const cierre = d.fecha_cierre || d.fechaCierre;
      if (cierre && isSameDay(new Date(cierre), dia)) {
        evts.push({ id: d.id, tipo: "deal", titulo: `Cierre: ${d.titulo}`, color: T.green, icono: "dollar", extra: money(d.valor) });
      }
    });

    return evts;
  };

  const dayRows = [];
  let rowDays = [];
  let day = startDate;
  let formatedDate = "";

  while (day <= endDate) {
    for (let i = 0; i < 7; i++) {
      formatedDate = format(day, "d");
      const cloneDay = day;
      const esHoy = isSameDay(day, new Date());
      const esMesAct = isSameMonth(day, monthStart);
      const evts = getEventosDelDia(day);

      rowDays.push(
        <div key={day} style={{ 
          minHeight: 120, 
          background: esMesAct ? T.bg1 : T.bg2,
          borderRight: `1px solid ${T.borderHi}`, 
          borderBottom: `1px solid ${T.borderHi}`,
          padding: 8,
          opacity: esMesAct ? 1 : 0.4
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <span style={{ 
              fontWeight: esHoy ? 800 : 700, 
              color: esHoy ? "#fff" : T.whiteOff,
              background: esHoy ? T.teal : "transparent",
              width: 24, height: 24, borderRadius: "50%",
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: 13
            }}>{formatedDate}</span>
          </div>
          
          <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 85, overflowY: "auto" }}>
            {evts.slice(0, 3).map((ev, i) => (
              <div key={i} style={{ background: ev.color.startsWith("#") ? ev.color + "15" : ev.color, borderLeft: `3px solid ${ev.color}`, padding: "4px 8px", borderRadius: 4, display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: T.white }}>
                <Ico k={ev.icono} size={10} style={{ color: ev.color }} />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1, fontWeight: 600 }}>{ev.titulo}</span>
              </div>
            ))}
            {evts.length > 3 && <div style={{ fontSize: 10, color: T.whiteDim, textAlign: "center", fontWeight: 700 }}>+{evts.length - 3} más</div>}
          </div>
        </div>
      );
      day = addDays(day, 1);
    }
    dayRows.push(<div key={day} style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)" }}>{rowDays}</div>);
    rowDays = [];
  }

  return (
    <div>
      <EncabezadoSeccion title="Calendario Global" sub="Actividades, tareas y cierres de deals proyectados"
        actions={
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: 15, fontWeight: 800, color: T.teal, textTransform: "capitalize", marginRight: 6 }}>
              {format(currentDate, dateFormat, { locale: es })}
            </span>
            <div style={{ display: "flex", background: T.bg1, border: `1px solid ${T.borderHi}`, borderRadius: 8, overflow: "hidden" }}>
              <button onClick={today} style={{ padding: "6px 16px", border: "none", background: "transparent", cursor: "pointer", fontWeight: 700, fontSize: 13, borderRight: `1px solid ${T.borderHi}`, color: T.whiteDim, fontFamily: "inherit" }}>Hoy</button>
              <button onClick={prevMonth} style={{ padding: "6px 12px", border: "none", background: "transparent", cursor: "pointer", borderRight: `1px solid ${T.borderHi}`, color: T.whiteOff }}><Ico k="menu" size={14} style={{ transform: "rotate(90deg)" }} /></button>
              <button onClick={nextMonth} style={{ padding: "6px 12px", border: "none", background: "transparent", cursor: "pointer", color: T.whiteOff }}><Ico k="menu" size={14} style={{ transform: "rotate(-90deg)" }} /></button>
            </div>
            <Btn variant="secundario" onClick={async () => {
              const acc = db.email_accounts?.find(a => a.active);
              if (!acc) return toast.error("Conecta tu cuenta en Configuración primero.");
              try {
                // Trigger vía Realtime (modificando la DB)
                const { sb: supabase } = await import("../hooks/useSupaState");
                await supabase.from('email_accounts').update({ last_sync: new Date().toISOString() }).eq('id', acc.id);
                toast.success("✅ Solicitud de sincronización enviada.");
              } catch (e) { toast.error("Error al sincronizar: " + e.message); }
            }}><Ico k="refresh" size={14} /> Sincronizar</Btn>
            <Btn onClick={() => setShowNuevaCita(true)}><Ico k="plus" size={14} />Nueva Cita</Btn>
          </div>
        }
      />

      <Modal open={showNuevaCita} onClose={() => setShowNuevaCita(false)} title="Programar Cita / Recordatorio" width={480}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Campo label="Título *">
            <Inp value={fCita.titulo} onChange={e => setFCita(p => ({ ...p, titulo: e.target.value }))} placeholder="Ej: Llamada de seguimiento con cliente..." />
          </Campo>
          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Tipo">
              <Sel value={fCita.tipo} onChange={e => setFCita(p => ({ ...p, tipo: e.target.value }))}>
                <option value="reunion">Reunión</option>
                <option value="llamada">Llamada</option>
                <option value="tarea">Recordatorio</option>
                <option value="email">Correo</option>
              </Sel>
            </Campo>
            <Campo label="Fecha y hora *">
              <Inp type="datetime-local" value={fCita.fecha} onChange={e => setFCita(p => ({ ...p, fecha: e.target.value }))} />
            </Campo>
          </div>
          <div className="crm-grid-2-mobile-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Campo label="Contacto">
              <Sel value={fCita.contactoId} onChange={e => setFCita(p => ({ ...p, contactoId: e.target.value }))}>
                <option value="">— Ninguno —</option>
                {(db.contactos || []).map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </Sel>
            </Campo>
            <Campo label="Negocio / Deal">
              <Sel value={fCita.dealId} onChange={e => setFCita(p => ({ ...p, dealId: e.target.value }))}>
                <option value="">— Ninguno —</option>
                {(db.deals || []).map(d => <option key={d.id} value={d.id}>{d.titulo}</option>)}
              </Sel>
            </Campo>
          </div>
          <Campo label="Notas">
            <Inp rows={2} value={fCita.notas} onChange={e => setFCita(p => ({ ...p, notas: e.target.value }))} placeholder="Detalles a recordar..." />
          </Campo>
          <div style={{ fontSize: 11.5, color: T.whiteDim, display: "flex", alignItems: "center", gap: 6 }}>
            <Ico k="bell" size={12} /> Te avisaremos con notificación del navegador y sonido antes y a la hora de la cita.
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 8, borderTop: `1px solid ${T.border}` }}>
            <Btn variant="secundario" onClick={() => setShowNuevaCita(false)}>Cancelar</Btn>
            <Btn onClick={guardarCita} disabled={!fCita.titulo.trim() || !fCita.fecha}>Guardar Recordatorio</Btn>
          </div>
        </div>
      </Modal>

      <Tarjeta className="crm-scroll-x" style={{ padding: 0 }}>
        <div style={{ minWidth: 640 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", background: T.bg2, borderBottom: `1px solid ${T.border}` }}>
            {days.map(d => (
              <div key={d} style={{ padding: "12px 0", textAlign: "center", fontSize: 12, fontWeight: 800, color: T.whiteDim, textTransform: "uppercase", letterSpacing: ".05em", borderRight: `1px solid ${T.borderHi}` }}>
                {d}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            {dayRows}
          </div>
        </div>
      </Tarjeta>
    </div>
  );
};

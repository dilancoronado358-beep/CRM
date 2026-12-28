import { getApiUrl } from "../utils";
import { sendCrmEmail } from "./emailSender";
import { getAccessibleWhatsAppAccounts } from "./whatsappAccess";

/**
 * Envía un mensaje programado (WhatsApp o Correo Electrónico) y actualiza su estado en Supabase.
 */
export async function dispatchScheduledMessage(item, db, guardarEnSupa) {
  if (!item) return { ok: false, error: "Mensaje inválido" };
  try {
    if (item.canal === "whatsapp") {
      const accs = getAccessibleWhatsAppAccounts(db.whatsapp_accounts, db.usuario);
      const acc = accs.find(a => String(a.id) === String(item.account_id))
        || accs.find(a => a.estado === "conectado" || a.ready)
        || accs[0];
      if (!acc) throw new Error("No hay una cuenta de WhatsApp conectada");
      if (!item.destino) throw new Error("Falta el número de WhatsApp destino");

      const r = await fetch(`${getApiUrl(db)}/api/whatsapp/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId: acc.id,
          phone: item.destino,
          text: item.mensaje || "",
          dealId: item.deal_id || null,
          org_id: db.usuario?.org_id
        })
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || `Error HTTP ${r.status}`);
    } else if (item.canal === "email") {
      const accs = db.email_accounts || [];
      const acc = accs.find(a => String(a.id) === String(item.account_id))
        || accs.find(a => a.active)
        || accs[0];
      if (!acc) throw new Error("No hay una cuenta de correo conectada");
      if (!item.destino) throw new Error("Falta el correo electrónico destino");

      await sendCrmEmail({
        db,
        account: acc,
        accountId: acc.id,
        to: item.destino,
        subject: item.asunto || "Seguimiento",
        body: item.mensaje || "",
        dealId: item.deal_id || null,
        contactoId: item.contacto_id || null
      });
    } else {
      throw new Error(`Canal no soportado: ${item.canal}`);
    }

    const updated = {
      ...item,
      estado: "enviado",
      enviado_en: new Date().toISOString(),
      error_msg: ""
    };
    if (guardarEnSupa) await guardarEnSupa("scheduled_messages", updated);
    return { ok: true, item: updated };
  } catch (err) {
    const msg = err?.message || String(err);
    const failed = {
      ...item,
      estado: "fallido",
      error_msg: msg
    };
    if (guardarEnSupa) await guardarEnSupa("scheduled_messages", failed);
    return { ok: false, error: msg, item: failed };
  }
}

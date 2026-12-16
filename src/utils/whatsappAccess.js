/**
 * Regla única de visibilidad para canales de WhatsApp:
 * - "admin": puede ver todos los canales de su organización (públicos y personales).
 * - "todos" (Público): visible para todos (admin, manager, ventas) de la organización.
 * - "personal" (Privado): "manager" y "ventas" NO pueden verlo a menos que sea suyo (acc.user_id === usuario.id).
 */
export function canAccessWhatsAppAccount(acc, usuario) {
  if (!acc || !usuario) return false;
  if (acc.org_id && usuario.org_id && String(acc.org_id) !== String(usuario.org_id)) {
    return false;
  }
  if (usuario.role === "admin") return true;
  if (acc.acceso === "todos") return true;
  return Boolean(acc.user_id && String(acc.user_id) === String(usuario.id));
}

export function getAccessibleWhatsAppAccounts(accounts, usuario) {
  return (accounts || []).filter(acc => canAccessWhatsAppAccount(acc, usuario));
}

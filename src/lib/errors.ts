/** Mensaje en castellano para mostrarle al usuario. Los errores de las funciones de la base ya vienen en castellano. */
export function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e)
  if (/failed to fetch|networkerror|load failed/i.test(msg)) return 'No hay conexión con el servidor. Revisá tu internet y probá de nuevo.'
  if (/jwt|not authenticated|permission denied|row-level security/i.test(msg)) return 'La sesión venció. Volvé a entrar.'
  if (/invalid login credentials/i.test(msg)) return 'El email o la contraseña no son correctos.'
  if (/violates check constraint "products_stock_check"/i.test(msg)) return 'No hay stock suficiente.'
  if (/invalid input syntax/i.test(msg)) return 'Hay un dato con formato inválido. Revisalo y probá de nuevo.'
  return msg || 'Ocurrió un error inesperado.'
}

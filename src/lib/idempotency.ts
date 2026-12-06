/** Clave única por operación: si se reintenta con la misma clave, el servidor no la repite. */
export const newKey = (): string => crypto.randomUUID()

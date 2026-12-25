/** Documentos emitidos: tipos, nombres y estado que se muestra en la lista (badge + texto). */

export type DocKind = 'remito' | 'presupuesto' | 'recibo' | 'devolucion' | 'resumen'
export type DocFilter = 'all' | DocKind

export const DOC_KIND_LABEL: Record<DocKind, string> = {
  remito: 'Remito', presupuesto: 'Presupuesto', recibo: 'Recibo', devolucion: 'Devolución', resumen: 'Resumen de cuenta',
}

export const DOC_FILTERS: { key: DocFilter; label: string }[] = [
  { key: 'all', label: 'Todos' }, { key: 'remito', label: 'Remitos' }, { key: 'presupuesto', label: 'Presupuestos' },
  { key: 'recibo', label: 'Recibos' }, { key: 'devolucion', label: 'Devoluciones' }, { key: 'resumen', label: 'Resúmenes' },
]

const METHOD: Record<string, string> = { efectivo: 'Efectivo', transferencia: 'Transferencia' }

/** Estado legible de un documento: [clase del badge, texto]. `status` y `method` vienen de list_documents. */
export function docStatus(kind: DocKind, status: string, method: string | null): [string, string] {
  const m = method ? METHOD[method] ?? method : null
  switch (kind) {
    case 'remito':
      return status === 'cuenta' ? ['b-low', 'Cuenta corriente'] : ['b-ok', m ? `Cobrado · ${m}` : 'Cobrado']
    case 'presupuesto':
      return status === 'converted' ? ['b-ok', 'Convertido'] : status === 'expired' ? ['b-out', 'Vencido'] : ['b-info', 'Abierto']
    case 'recibo':
      return status === 'anulado' ? ['b-out', 'Anulado'] : ['b-ok', m ?? 'Pago']
    case 'devolucion':
      return status === 'cuenta' ? ['b-low', 'A cuenta corriente'] : ['b-mute', m ? `Reintegro · ${m}` : 'Reintegro']
    case 'resumen':
      return ['b-mute', 'Emitido']
  }
}

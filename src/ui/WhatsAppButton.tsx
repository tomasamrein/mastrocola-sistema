import { whatsappUrl } from '@/domain/reorder'
import { Icon } from './icons'

/** Abre WhatsApp con el texto listo. Sin un celular válido del cliente queda deshabilitado y explica por qué. */
export function WhatsAppButton({ phone, text }: { phone: string | null | undefined; text: string | null }) {
  const url = text ? whatsappUrl(phone, text) : null
  if (!url) {
    return (
      <button className="btn" disabled title={phone ? 'El teléfono del cliente no parece un celular (cargalo con la característica, ej. 342 555-1234)' : 'El cliente no tiene teléfono cargado'}>
        <Icon name="send" />WhatsApp
      </button>
    )
  }
  return <a className="btn" href={url} target="_blank" rel="noopener noreferrer"><Icon name="send" />WhatsApp</a>
}

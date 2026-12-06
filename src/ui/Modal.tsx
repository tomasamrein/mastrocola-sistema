import * as Dialog from '@radix-ui/react-dialog'
import { useRef, type ReactNode } from 'react'

interface ModalProps {
  open: boolean
  onClose: () => void
  title: string
  sub?: ReactNode
  size?: 'sm' | 'lg' | ''
  children: ReactNode
  footer?: ReactNode
}

/** Ventana centrada en la compu; hoja inferior en el celular (el CSS del prototipo se ocupa). */
export function Modal({ open, onClose, title, sub, size = '', children, footer }: ModalProps) {
  const ref = useRef<HTMLDivElement>(null)
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay">
          <Dialog.Content
            ref={ref}
            className={`modal ${size}`}
            aria-describedby={undefined}
            onOpenAutoFocus={(e) => {
              const fine = window.matchMedia('(pointer:fine)').matches
              const target = ref.current?.querySelector<HTMLElement>('[data-autofocus]')
              e.preventDefault()
              if (fine) (target ?? ref.current?.querySelector<HTMLElement>('input:not([type=checkbox]),select,textarea'))?.focus({ preventScroll: true })
            }}
          >
            <header>
              <div>
                <Dialog.Title asChild>
                  <h2>{title}</h2>
                </Dialog.Title>
                {sub ? <small>{sub}</small> : null}
              </div>
              <Dialog.Close className="x" aria-label="Cerrar">×</Dialog.Close>
            </header>
            <div className="body">{children}</div>
            {footer ? <footer>{footer}</footer> : null}
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

import { useEffect, useId, useRef } from 'react'
import { FiX } from 'react-icons/fi'
import './Modal.css'

const FOCUSABLE = [
  'a[href]', 'button:not([disabled])', 'textarea:not([disabled])', 'input:not([disabled])',
  'select:not([disabled])', '[tabindex]:not([tabindex="-1"])',
].join(', ')
const FIRST_FIELD = ['textarea', 'input', 'select'].map((tag) => `.modal__body ${tag}:not([disabled])`).join(', ')

export default function Modal({ open, onClose, title, children, footer, size = 'md', className = '' }) {
  const titleId = useId()
  const dialog = useRef(null)
  const close = useRef(onClose)
  close.current = onClose

  // Keyboard users stay inside the dialog: focus moves in when it opens, Tab
  // wraps around its controls, and focus goes back to the opener on close.
  useEffect(() => {
    if (!open) return undefined
    const opener = document.activeElement
    const node = dialog.current
    const start = node?.querySelector('[data-autofocus]')
      || node?.querySelector(FIRST_FIELD)
      || node?.querySelector('.modal__footer button:not([disabled])')
      || node
    start?.focus()

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        close.current?.()
        return
      }
      if (event.key !== 'Tab' || !node) return
      const items = [...node.querySelectorAll(FOCUSABLE)]
      if (!items.length) {
        event.preventDefault()
        node.focus()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const outside = !node.contains(document.activeElement)
      if (event.shiftKey && (outside || document.activeElement === first || document.activeElement === node)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (outside || document.activeElement === last)) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [open])

  if (!open) return null

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        ref={dialog}
        className={`modal modal--${size} ${className}`.trim()}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="modal__header">
          <h3 id={titleId}>{title}</h3>
          <button type="button" className="modal__close" onClick={onClose} aria-label="Close">
            <FiX size={18} />
          </button>
        </div>
        <div className="modal__body">{children}</div>
        {footer && <div className="modal__footer">{footer}</div>}
      </div>
    </div>
  )
}

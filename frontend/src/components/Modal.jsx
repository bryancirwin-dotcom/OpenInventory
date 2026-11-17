export default function Modal({ title, onClose, children, footer, size = 'default' }) {
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className={`modal ${size === 'wide' ? 'wide' : ''}`} onMouseDown={(e) => e.stopPropagation()}>
        <h3>{title}</h3>
        {children}
        {footer && <div className="btn-row mt">{footer}</div>}
      </div>
    </div>
  )
}

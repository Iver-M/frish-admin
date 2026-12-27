import { STATUS_MAP } from './statusMeta.js'
import './StatusBadge.css'

export default function StatusBadge({ status, label }) {
  const meta = STATUS_MAP[status] || { label: label || status, tone: 'neutral' }
  return (
    <span className={`status-badge status-badge--${meta.tone}`}>
      <span className="status-badge__dot" />
      {label || meta.label}
    </span>
  )
}

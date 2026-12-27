import { STATUS_MAP } from './statusMeta.js'
import './StatusBadge.css'

// `tone` overrides the map for statuses that mean something else on another page.
export default function StatusBadge({ status, label, tone }) {
  const meta = STATUS_MAP[status] || { label: label || status, tone: 'neutral' }
  return (
    <span className={`status-badge status-badge--${tone || meta.tone}`}>
      <span className="status-badge__dot" />
      {label || meta.label}
    </span>
  )
}

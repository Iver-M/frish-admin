import './StatusBadge.css'

// Central map so every page renders statuses consistently.
// Extend this map, don't create one-off badge styles per page.
const STATUS_MAP = {
  fresh: { label: 'Fresh', tone: 'success' },
  'not-fresh': { label: 'Not Fresh', tone: 'danger' },
  moderate: { label: 'Moderate', tone: 'warning' },

  'pending-review': { label: 'Pending Review', tone: 'info' },
  pending: { label: 'Pending Review', tone: 'info' },
  'under-investigation': { label: 'Under Investigation', tone: 'danger' },
  investigating: { label: 'Under Investigation', tone: 'danger' },
  validated: { label: 'Validated', tone: 'success' },
  'forwarded-lgu': { label: 'Forwarded to LGU', tone: 'neutral' },
  'in-progress': { label: 'In Progress', tone: 'warning' },
  'in progress': { label: 'In Progress', tone: 'warning' },
  assigned: { label: 'Assigned', tone: 'info' },
  submitted: { label: 'Submitted', tone: 'neutral' },
  'under-review': { label: 'Under BFAR Review', tone: 'info' },
  'needs-revision': { label: 'Needs Revision', tone: 'warning' },
  'under-lgu-action': { label: 'Under LGU Action', tone: 'warning' },
  'conclusion-pending': { label: 'Conclusion not sent', tone: 'warning' },
  resolved: { label: 'Resolved', tone: 'success' },
  // Consumer authority case statuses (case flow contract 1.1.0).
  in_progress: { label: 'Investigation in progress', tone: 'warning' },
  investigation_submitted: { label: 'Findings submitted', tone: 'info' },
  forwarded_lgu: { label: 'Forwarded to LGU', tone: 'neutral' },
  lgu_decided: { label: 'LGU decision recorded', tone: 'warning' },
  closed_without_investigation: { label: 'Closed — no investigation', tone: 'neutral' },
  closed_no_violation: { label: 'Closed — no violation', tone: 'success' },
  closed_with_warning: { label: 'Closed — warning issued', tone: 'success' },
  closed_lgu_action: { label: 'Closed — LGU action', tone: 'success' },

  active: { label: 'Active', tone: 'success' },
  'on-leave': { label: 'On Leave', tone: 'warning' },
  inactive: { label: 'Inactive', tone: 'neutral' },
  suspended: { label: 'Suspended', tone: 'danger' },
}

export function statusText(status) {
  return STATUS_MAP[status]?.label || String(status || 'Submitted')
}

export default function StatusBadge({ status, label }) {
  const meta = STATUS_MAP[status] || { label: label || status, tone: 'neutral' }
  return (
    <span className={`status-badge status-badge--${meta.tone}`}>
      <span className="status-badge__dot" />
      {label || meta.label}
    </span>
  )
}

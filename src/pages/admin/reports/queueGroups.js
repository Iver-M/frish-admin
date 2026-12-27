// Queue groups, in display order. A row's group says who holds the next step.
export const QUEUE_GROUPS = [
  { id: 'action', label: 'Needs your action' },
  { id: 'waiting', label: 'Waiting on others' },
  { id: 'closed', label: 'Closed' },
]

const BFAR_ACTION_STATUSES = ['submitted', 'under-review']
const LGU_ACTION_STATUSES = ['forwarded-lgu', 'under-lgu-action']

export function bfarQueueGroup(status) {
  if (status === 'resolved') return 'closed'
  return BFAR_ACTION_STATUSES.includes(status) ? 'action' : 'waiting'
}

export function lguQueueGroup(status) {
  if (status === 'resolved') return 'closed'
  return LGU_ACTION_STATUSES.includes(status) ? 'action' : 'waiting'
}

export function groupQueue(rows, groupOf) {
  return QUEUE_GROUPS
    .map((group) => ({ ...group, items: rows.filter((row) => groupOf(row) === group.id) }))
    .filter((group) => group.items.length)
}

const comparable = (text) => String(text || '').trim().toLowerCase().replace(/[.\s]+$/, '')

export function distinctDescription(title, description) {
  return description && comparable(description) !== comparable(title) ? description.trim() : ''
}

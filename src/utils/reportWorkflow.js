import { isReportAssignable, normalizeReportRecord } from './reportRecord.js'

// Official steps for Inspector `reports`. Consumer cases follow the separate
// backend contract in consumerAuthorityPolicy.js.
// `followUp` marks steps that need an assigned Inspector; `from` for those
// reports is listed separately because BFAR assigns before anyone reviews.
export const REPORT_ACTIONS = Object.freeze({
  start_review: { from: ['submitted'], followUpFrom: [], to: 'under-review', role: 'bfar_admin' },
  assign: { from: [], followUpFrom: ['submitted', 'assigned', 'in progress', 'under-review'], to: 'assigned', role: 'bfar_admin' },
  start_validation: { from: [], followUpFrom: ['assigned'], to: 'in progress', role: 'bfar_admin' },
  request_revision: { from: ['under-review'], followUpFrom: [], to: 'needs-revision', role: 'bfar_admin' },
  resume_review: { from: ['needs-revision'], followUpFrom: ['needs-revision'], to: 'under-review', role: 'bfar_admin' },
  forward_lgu: { from: ['under-review'], followUpFrom: ['in progress', 'under-review'], to: 'forwarded-lgu', role: 'bfar_admin' },
  close: { from: ['under-review', 'needs-revision'], followUpFrom: ['submitted', 'in progress', 'under-review', 'needs-revision'], to: 'resolved', role: 'bfar_admin' },
  lgu_acknowledge: { from: ['forwarded-lgu'], followUpFrom: ['forwarded-lgu'], to: 'under-lgu-action', role: 'market_admin' },
  lgu_decide: { from: ['under-lgu-action'], followUpFrom: ['under-lgu-action'], to: 'resolved', role: 'market_admin' },
  lgu_return: { from: ['under-lgu-action'], followUpFrom: ['under-lgu-action'], to: 'under-review', role: 'market_admin' },
})

export const CLOSE_OUTCOMES = Object.freeze({
  no_violation: 'No violation found',
  insufficient_evidence: 'Not enough evidence',
  duplicate: 'Duplicate or replaced by a newer report',
})

export const NOTE_MIN = 10
export const NOTE_MAX = 800

export function permittedReportActions(record, role) {
  const report = normalizeReportRecord(record)
  const sources = isReportAssignable(report) ? 'followUpFrom' : 'from'
  return Object.entries(REPORT_ACTIONS)
    .filter(([, action]) => action.role === role && action[sources].includes(report.status))
    .map(([name]) => name)
}

export function noteError(note) {
  const length = String(note || '').trim().length
  if (length < NOTE_MIN) return `Write a reason of at least ${NOTE_MIN} characters.`
  return length > NOTE_MAX ? `Keep the reason within ${NOTE_MAX} characters.` : ''
}

export const QUEUES = Object.freeze([
  { value: 'action', label: 'Needs my action' },
  { value: 'waiting', label: 'Waiting on others' },
  { value: 'done', label: 'Completed' },
  { value: 'all', label: 'All' },
])

// The LGU has decided, but BFAR still has to send the conclusion.
export function conclusionPending(report) {
  return ['resolved', 'validated', 'closed'].includes(report.status)
    && Boolean(report.lguAction) && !report.reporterUpdate
}

// Status shown to BFAR. The saved status does not change.
export function bfarBadgeStatus(report) {
  return conclusionPending(report) ? 'conclusion-pending' : report.status
}

// Newest first; entries with the same time keep the order they were given in.
export function newestFirst(entries) {
  return [...entries].sort((a, b) => b.at - a.at)
}

// Which BFAR queue a record belongs to.
export function reportQueue(report) {
  if (['submitted', 'under-review'].includes(report.status)) return 'action'
  if (['resolved', 'validated', 'closed'].includes(report.status)) {
    return conclusionPending(report) ? 'action' : 'done'
  }
  return 'waiting'
}

export function caseQueue(record) {
  if (['submitted', 'investigation_submitted', 'lgu_decided'].includes(record.status)) return 'action'
  return ['assigned', 'in_progress', 'forwarded_lgu'].includes(record.status) ? 'waiting' : 'done'
}

// Which LGU queue an escalated row belongs to (statuses from lguReports.js).
export function lguQueue(row) {
  if (['forwarded-lgu', 'under-lgu-action'].includes(row.status)) return 'action'
  return row.status === 'resolved' ? 'done' : 'waiting'
}

export function timeOf(value) {
  if (value?.toMillis) return value.toMillis()
  return typeof value === 'string' ? Date.parse(value) || 0 : 0
}

const lastChange = (record) => timeOf(record.updatedAt) || timeOf(record.createdAt)

// Open work is listed oldest first so nothing sinks; finished work newest first.
export function sortQueue(records, queueOf) {
  const rank = { action: 0, waiting: 1, done: 2 }
  return [...records].sort((a, b) => {
    const queue = queueOf(a)
    return rank[queue] - rank[queueOf(b)]
      || (queue === 'done' ? lastChange(b) - lastChange(a) : lastChange(a) - lastChange(b))
  })
}

export function queueCounts(records, queueOf) {
  const counts = { action: 0, waiting: 0, done: 0, all: records.length }
  records.forEach((record) => { counts[queueOf(record)] += 1 })
  return counts
}

// Time since the last recorded step. There is no approved deadline, so this
// never says "overdue".
export function waitingLabel(record, now = Date.now()) {
  const since = lastChange(record)
  if (!since) return ''
  const days = Math.floor(Math.max(0, now - since) / 86400000)
  return days === 0 ? 'Updated today' : `Waiting ${days} ${days === 1 ? 'day' : 'days'}`
}

// BFAR alerts for work that came back from an Inspector or the LGU.
export function bfarReturnedWork(reports, cases) {
  const casePath = (id) => `/reports?view=consumer-cases&caseId=${encodeURIComponent(id)}`
  return [
    ...reports.filter((report) => report.status === 'under-review' && report.lguReturn).map((report) => ({
      id: `lgu-returned-${report.id}-${timeOf(report.lguReturn.returnedAt)}`,
      title: 'Pasig LGU returned a report',
      detail: `${report.title} — read the LGU's reason and decide the next step`,
      createdAt: report.lguReturn.returnedAt || report.updatedAt,
      path: `/reports/${report.id}`,
    })),
    ...cases.filter((record) => record.status === 'investigation_submitted').map((record) => ({
      id: `consumer-case-${record.id}-findings`,
      title: 'Inspector findings ready for review',
      detail: `${record.title} — close the case or forward it to the LGU`,
      createdAt: record.updatedAt || record.createdAt,
      path: casePath(record.id),
    })),
    ...cases.filter((record) => record.status === 'lgu_decided').map((record) => ({
      id: `consumer-case-${record.id}-decided`,
      title: 'LGU decision ready for closing',
      detail: `${record.title} — review the decision and close the case`,
      createdAt: record.updatedAt || record.createdAt,
      path: casePath(record.id),
    })),
  ]
}

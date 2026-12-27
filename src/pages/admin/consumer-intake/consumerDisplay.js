import { STATUS_MAP } from '../../../components/statusMeta.js'
import { authorityFailureMessage, formatConsumerDate, permittedCaseActions } from '../../../services/consumerAuthorityPolicy.js'

// Consumer statuses that exist only before a case opens, or whose key means
// something else for Inspector reports ("submitted", "assigned").
const CONSUMER_STATUSES = {
  prototype_saved: { label: 'Awaiting BFAR decision', tone: 'info' },
  rejected: { label: 'Not accepted', tone: 'neutral' },
  submitted: { label: 'Accepted — needs inspector', tone: 'info' },
  assigned: { label: 'Inspector assigned', tone: 'info' },
}

const CLOSED_STATUSES = new Set([
  'rejected', 'closed_without_investigation', 'closed_no_violation',
  'closed_with_warning', 'closed_lgu_action', 'resolved',
])

const titleCase = (value) => String(value || '').replace(/_/g, ' ').trim().replace(/\b\w/g, (letter) => letter.toUpperCase())

export function consumerStatus(status) {
  return CONSUMER_STATUSES[status] || STATUS_MAP[status] || { label: titleCase(status) || 'Not recorded', tone: 'neutral' }
}

export function reasonLabel(reason) {
  return titleCase(reason).replace(/\bLgu\b/g, 'LGU') || 'Not recorded'
}

// "Other" tells a reviewer nothing at a glance, so the queue leaves it out.
function reasonChip(reason) {
  return reason && reason !== 'other' ? reasonLabel(reason) : ''
}

// Who holds the next step: this account, someone else, or nobody.
export function caseQueueGroup(record, actor) {
  if (CLOSED_STATUSES.has(record?.status)) return 'closed'
  return permittedCaseActions(record, actor).length ? 'action' : 'waiting'
}

// Rows show the market only when the queue spans more than one.
export function spansMarkets(items, marketOf) {
  return new Set(items.map(marketOf).filter(Boolean)).size > 1
}

export function intakeRow(concern, { path, showMarket }) {
  return {
    key: concern.reportId,
    chip: reasonChip(concern.reason),
    title: concern.vendorOrStall || 'Vendor not identified',
    meta: [
      ...(showMarket ? [{ label: 'Market', value: concern.marketName || 'Not recorded' }] : []),
      { label: 'Saved', value: formatConsumerDate(concern.createdAt) },
    ],
    description: concern.description || '',
    path,
    action: 'Review concern',
  }
}

export function caseRow(record, { path, showMarket }) {
  const status = consumerStatus(record.status)
  return {
    key: record.id,
    chip: reasonChip(record.reason),
    title: record.vendorOrStall || 'Vendor not identified',
    meta: [
      ...(showMarket ? [{ label: 'Market', value: record.assignedMarket || 'Not recorded' }] : []),
      { label: 'Inspector', value: record.assignedInspectorName || 'Not assigned' },
      { label: 'Updated', value: formatConsumerDate(record.updatedAt) },
    ],
    description: record.description || '',
    status: record.status,
    statusLabel: status.label,
    tone: status.tone,
    path,
    action: 'Open case',
  }
}

const normalizedCode = (error) => String(error?.code || '').replace(/^functions\//, '').replace(/^firestore\//, '')

// Failures whose diagnostic already tells the reader what to do.
const SPECIFIC_CODES = new Set([
  'authority-cases-disabled', 'recent-sign-in-required', 'unauthenticated', 'app-check-required',
  'stale-app-check', 'request-storage-unavailable', 'aborted', 'failed-precondition',
  'invalid-argument', 'resource-exhausted', 'invalid-response',
])

/**
 * Screen wording for a Consumer service failure. `message` is the plain line
 * the officer reads; `detail` keeps the full diagnostic for the project owner.
 * `kind` is 'access', 'service' or 'specific'.
 */
export function plainFailure(error, context = 'load') {
  const diagnostic = authorityFailureMessage(error)
  const code = normalizedCode(error)
  if (code === 'permission-denied') {
    return { kind: 'access', message: 'This account does not have Consumer access.', detail: diagnostic }
  }
  const missingIndex = code === 'failed-precondition' && /index/i.test(error?.message || '')
  const specific = !missingIndex && (SPECIFIC_CODES.has(code)
    || error?.details?.category === 'stale_version'
    || (code === 'not-found' && error?.operation === 'intake-detail'))
  if (specific) return { kind: 'specific', message: diagnostic, detail: '' }
  return {
    kind: 'service',
    message: context === 'action'
      ? 'The Consumer service did not confirm this action. Check your connection and try again.'
      : 'Consumer data could not be loaded. Check your connection and try again.',
    detail: diagnostic,
  }
}

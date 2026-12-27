import { authorityFailureMessage, CASE_ACTIONS } from '../../src/services/consumerAuthorityPolicy.js'
const scenario = new URLSearchParams(window.location.search).get('scenario')
export const AUTHORITY_CASES_RUNTIME_ENABLED = scenario !== 'disabled'
export const AUTHORITY_CASES_IS_CLOUD = false
export const AUTHORITY_CASES_RUNTIME_MODE = 'emulator'
export const AUTHORITY_RUNTIME_MESSAGE = 'Synthetic local fixture. Firebase is disconnected.'
export const authorityErrorMessage = authorityFailureMessage
const role = scenario === 'lgu' ? 'lgu' : 'bfar_admin'
const user = { uid: 'synthetic-reviewer', role: scenario === 'lgu' ? 'market_admin' : 'bfar_admin', marketId: scenario === 'lgu' ? 'pasig' : null, accountStatus: 'active', consumerPermissions: { role, cases: scenario !== 'unauthorized', intake: scenario !== 'unauthorized' && role === 'bfar_admin' } }
export function useAuth() { return { user, isBfarAdmin: user.role === 'bfar_admin', isMarketAdmin: user.role === 'market_admin', isFirebaseEnabled: false, refreshProfile: async () => user, logout: async () => {} } }
const concern = { reportId: 'synthetic_report', vendorOrStall: 'Synthetic vendor · Stall 17', marketName: 'Synthetic Pasig market', reason: 'other', description: 'Synthetic findings for layout review.', createdAt: { _seconds: 1792022400 } }
const recorded = { lgu: { status: 'forwarded_lgu', version: 5 }, review: { status: 'lgu_decided', version: 6 } }[scenario]
let record = { id: 'case_synthetic_report_v1', caseId: 'case_synthetic_report_v1', sourceConcernReportId: 'synthetic_report', marketId: 'pasig', title: 'Consumer fish quality concern', assignedMarket: concern.marketName, vendorOrStall: concern.vendorOrStall, reason: 'other', description: concern.description, status: recorded?.status || 'submitted', version: recorded?.version || 1, assignedInspectorName: recorded ? 'Synthetic inspector' : null, promotedAt: '2026-10-15T00:00:00.000Z', updatedAt: '2026-10-15T00:00:00.000Z' }
const listeners = new Set()
async function check() {
  await new Promise(resolve => setTimeout(resolve, 250))
  if (scenario === 'error') throw Object.assign(new Error(), { code: 'unavailable' })
  if (scenario === 'unauthorized') throw Object.assign(new Error(), { code: 'permission-denied' })
}
// 'flaky': the first list load works and every refresh after it fails.
let listCalls = 0
export async function listPendingConsumerConcerns() {
  await check()
  if (scenario === 'flaky' && listCalls++ > 0) throw Object.assign(new Error(), { code: 'unavailable' })
  return { concerns: scenario === 'empty' ? [] : [concern], nextPageToken: null }
}
// 'decided': the service reports a decision other than a rejection.
export async function getPendingConsumerConcern() { await check(); return { concern: scenario === 'decided' ? { ...concern, decision: 'promoted' } : concern } }
export async function promoteConsumerConcern() { await check(); return { caseId: record.caseId, status: record.status, alreadyPromoted: false } }
export async function rejectConsumerConcern() { await check(); return { reportId: concern.reportId, decision: 'rejected' } }
export function subscribeAuthorityCase(_id, onData, onError) {
  let active = true
  const notify = () => { if (active) onData(record) }
  listeners.add(notify)
  check().then(notify, error => { if (active) onError(error) })
  return () => { active = false; listeners.delete(notify) }
}
export function subscribeAuthorityCases(onData, onError) { return subscribeAuthorityCase('', () => onData(scenario === 'empty' ? [] : [record]), onError) }
export function isAuthorityCaseRefForUser() { return true }
export async function getCaseReviewRecords() {
  await check()
  if (scenario !== 'review') return { findings: null, decision: null }
  return {
    findings: { caseVersion: 4, inspectedAt: '2026-10-16T01:00:00.000Z', violationObserved: true, violationCategories: ['improper_storage', 'mislabeling'], recommendedAction: 'refer_to_lgu', notes: 'Synthetic inspector notes for layout review.', createdAt: '2026-10-16T02:00:00.000Z' },
    decision: { caseVersion: 6, action: 'orientation', remarks: 'Synthetic LGU remarks for layout review.', createdAt: '2026-10-17T02:00:00.000Z' },
  }
}
export function subscribeMarketRecords(_collection, _user, onData) { onData([]); return () => {} }
export function subscribeInspectorProfiles(onData) { onData([]); return () => {} }
export const isLguCaseRef = () => false
export function usesLguCaseView() { return false }
export async function listActiveInspectors() { return [{ id: 'synthetic-inspector', name: 'Synthetic inspector', accountStatus: 'active' }] }
const receipts = new Map()
let loseResponse = scenario === 'lost'
export async function transitionAuthorityCase(command) {
  await check()
  if (receipts.has(command.requestId)) return receipts.get(command.requestId)
  if (command.expectedVersion !== record.version) throw Object.assign(new Error(), { code: 'aborted', details: { category: 'stale_version' } })
  const status = CASE_ACTIONS[command.transition].to
  record = { ...record, status, version: record.version + 1, updatedAt: new Date().toISOString(), ...(command.assignment ? { assignedInspectorName: command.assignment.inspectorName } : {}) }
  const result = { schemaVersion: '1.0', outcome: 'accepted', caseId: record.caseId, status, version: record.version }
  receipts.set(command.requestId, result); listeners.forEach(notify => notify())
  if (loseResponse) { loseResponse = false; throw Object.assign(new Error(), { code: 'unavailable' }) }
  return result
}

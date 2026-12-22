import { collection, doc, getDoc, getDocs, onSnapshot, orderBy, query, where } from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { auth, authorityRuntimeMode, db, functions, isWebAppCheckConfigured } from './firebase.js'

export const AUTHORITY_CASES_COLLECTION = 'authorityCases'
export const AUTHORITY_CASES_RUNTIME_MODE = authorityRuntimeMode
export const AUTHORITY_CASES_RUNTIME_ENABLED = authorityRuntimeMode !== 'disabled'
export const AUTHORITY_CASES_IS_CLOUD = authorityRuntimeMode === 'cloud_test'
export const AUTHORITY_TRANSITIONS_READY = AUTHORITY_CASES_RUNTIME_ENABLED
  && (!AUTHORITY_CASES_IS_CLOUD || isWebAppCheckConfigured)

const AUTHORITY_TRANSITIONS = Object.freeze({
  assign_inspector: Object.freeze({ from: 'submitted', to: 'assigned', roles: Object.freeze(['bfar_admin']) }),
  start_investigation: Object.freeze({ from: 'assigned', to: 'in_progress', roles: Object.freeze(['bfar_admin']) }),
  forward_to_lgu: Object.freeze({ from: 'in_progress', to: 'forwarded_lgu', roles: Object.freeze(['bfar_admin']) }),
  close_no_violation: Object.freeze({ from: 'in_progress', to: 'closed_no_violation', roles: Object.freeze(['bfar_admin']) }),
  resolve: Object.freeze({ from: 'forwarded_lgu', to: 'resolved', roles: Object.freeze(['market_admin']) }),
})
const PENDING_TRANSITION_PREFIX = 'frish:authority-transition:1.0'

const AUTHORITY_CASE_VIEW_FIELDS = Object.freeze([
  'id', 'schemaVersion', 'caseId', 'sourceConcernReportId', 'sourceScanId',
  'reporterRef', 'sourceType', 'marketId', 'assignedMarket', 'title',
  'vendorOrStall', 'reason', 'description', 'reporterContactPolicy',
  'evidenceReferences', 'analysisSummary', 'analysisTrustState', 'status',
  'assignedInspectorId', 'assignedInspectorName', 'createdAt', 'updatedAt',
  'promotedAt', 'promotedBy', 'version',
])

export function sanitizeAuthorityCase(record) {
  if (!record || typeof record !== 'object') return null
  return Object.fromEntries(
    AUTHORITY_CASE_VIEW_FIELDS
      .filter((field) => Object.prototype.hasOwnProperty.call(record, field))
      .map((field) => [field, record[field]]),
  )
}

export function requireAuthorityCasesRuntime() {
  if (AUTHORITY_CASES_RUNTIME_ENABLED) return true
  const error = new Error('Consumer authority integration is not enabled for this build.')
  error.code = 'authority-cases-disabled'
  throw error
}

async function call(name, data = {}) {
  requireAuthorityCasesRuntime()
  // Refresh the token so newly issued BFAR cloud-test claims are used by the
  // callable immediately instead of waiting for Firebase Auth's token cache.
  await auth?.currentUser?.getIdToken(true)
  return (await httpsCallable(functions, name)(data)).data
}

export function listPendingConsumerConcerns(options = {}) {
  return call('listPendingConsumerConcerns', options)
}

export function getPendingConsumerConcern(reportId) {
  return call('getPendingConsumerConcern', { reportId })
}

export function promoteConsumerConcern(reportId, intake = {}) {
  return call('promoteConsumerConcern', { reportId, ...intake })
}

export function rejectConsumerConcern(reportId, internalReason) {
  return call('rejectConsumerConcern', { reportId, internalReason })
}

export function createAuthorityRequestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  if (!globalThis.crypto?.getRandomValues) throw new Error('Secure request IDs are unavailable in this browser.')
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const value = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`
}

export function buildAuthorityTransitionCommand({ caseId, expectedVersion, transition, inspector = null, requestId = createAuthorityRequestId() }) {
  const specification = AUTHORITY_TRANSITIONS[transition]
  const normalizedCaseId = String(caseId || '').trim()
  if (!specification || !/^[A-Za-z0-9_-]{1,128}$/.test(normalizedCaseId)
      || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
    throw new Error('The authority case is not ready for this action. Refresh the case and try again.')
  }

  let assignment = null
  if (transition === 'assign_inspector') {
    const inspectorId = String(inspector?.id || inspector?.uid || '').trim()
    const inspectorName = String(inspector?.name || inspector?.displayName || '').trim()
    if (!inspectorId || inspectorId.length > 128 || !inspectorName || inspectorName.length > 120) {
      throw new Error('Select an active Inspector before assigning this case.')
    }
    assignment = { inspectorId, inspectorName }
  }

  return {
    schemaVersion: '1.0',
    requestId,
    caseId: normalizedCaseId,
    expectedVersion,
    transition,
    assignment,
    reasonCode: 'workflow',
  }
}

export function authorityTransitionAllowed(record, user, transition) {
  const specification = AUTHORITY_TRANSITIONS[transition]
  return Boolean(specification && record?.status === specification.from && specification.roles.includes(user?.role))
}

function pendingTransitionKey(actorId, caseId) {
  return `${PENDING_TRANSITION_PREFIX}:${encodeURIComponent(String(actorId || ''))}:${encodeURIComponent(String(caseId || ''))}`
}

export function savePendingAuthorityTransition(actorId, command) {
  if (typeof sessionStorage === 'undefined' || !actorId || !command?.caseId) return
  try {
    sessionStorage.setItem(pendingTransitionKey(actorId, command.caseId), JSON.stringify({
      actorId,
      runtimeMode: AUTHORITY_CASES_RUNTIME_MODE,
      command,
    }))
  } catch { /* In-memory retry still uses the same command while this dialog remains open. */ }
}

export function loadPendingAuthorityTransition(actorId, caseId) {
  if (typeof sessionStorage === 'undefined' || !actorId || !caseId) return null
  const key = pendingTransitionKey(actorId, caseId)
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || 'null')
    if (saved?.actorId !== actorId || saved?.runtimeMode !== AUTHORITY_CASES_RUNTIME_MODE
        || saved?.command?.caseId !== caseId) {
      sessionStorage.removeItem(key)
      return null
    }
    return saved.command
  } catch {
    sessionStorage.removeItem(key)
    return null
  }
}

export function clearPendingAuthorityTransition(actorId, caseId) {
  if (typeof sessionStorage !== 'undefined' && actorId && caseId) {
    try { sessionStorage.removeItem(pendingTransitionKey(actorId, caseId)) } catch { /* no-op */ }
  }
}

export function isUncertainAuthorityTransitionError(error) {
  const code = String(error?.code || '').toLowerCase()
  return ['unavailable', 'deadline-exceeded', 'internal', 'network-request-failed', 'unauthenticated']
    .some((value) => code.includes(value))
}

export async function transitionAuthorityCase(command) {
  requireAuthorityCasesRuntime()
  if (!AUTHORITY_TRANSITIONS_READY) {
    const error = new Error('Web App Check is not configured for authority-case actions.')
    error.code = 'authority-app-check-required'
    throw error
  }
  await auth?.currentUser?.getIdToken(true)
  return (await httpsCallable(functions, 'transitionAuthorityCase')(command)).data
}

export async function listAuthorityCases() {
  requireAuthorityCasesRuntime()
  const snapshot = await getDocs(query(collection(db, AUTHORITY_CASES_COLLECTION), orderBy('createdAt', 'desc')))
  return snapshot.docs.map((record) => sanitizeAuthorityCase({ id: record.id, ...record.data() }))
}

export async function getAuthorityCase(caseId) {
  requireAuthorityCasesRuntime()
  const snapshot = await getDoc(doc(db, AUTHORITY_CASES_COLLECTION, caseId))
  return snapshot.exists() ? sanitizeAuthorityCase({ id: snapshot.id, ...snapshot.data() }) : null
}

export function subscribeAuthorityCases(onData, onError = () => {}, user = null) {
  requireAuthorityCasesRuntime()
  const constraints = user?.role === 'market_admin'
    ? [where('marketId', '==', user.marketId || 'pasig'), where('status', 'in', ['forwarded_lgu', 'resolved'])]
    : [orderBy('createdAt', 'desc')]
  return onSnapshot(
    query(collection(db, AUTHORITY_CASES_COLLECTION), ...constraints),
    (snapshot) => onData(snapshot.docs
      .map((record) => sanitizeAuthorityCase({ id: record.id, ...record.data() }))
      .sort((a, b) => timestampValue(b?.createdAt) - timestampValue(a?.createdAt))),
    onError,
  )
}

export function subscribeAuthorityCase(caseId, onData, onError = () => {}) {
  requireAuthorityCasesRuntime()
  return onSnapshot(
    doc(db, AUTHORITY_CASES_COLLECTION, caseId),
    (snapshot) => onData(snapshot.exists() ? sanitizeAuthorityCase({ id: snapshot.id, ...snapshot.data() }) : null),
    onError,
  )
}

export function authorityErrorMessage(error) {
  const code = String(error?.code || '')
  const category = String(
    error?.details?.category
    || error?.customData?.category
    || error?.customData?.details?.category
    || '',
  )
  if (code.includes('authority-app-check-required')) return 'Authority actions need Firebase App Check. Add the approved web App Check site key and redeploy the portal.'
  if (category === 'auth_too_old') return 'For security, this authority action requires a recent sign-in. Sign out, sign back in, and confirm the action again.'
  if (category === 'claims_stale' || category === 'account_unavailable' || category === 'account_inactive' || category === 'token_revoked') return 'Your current BFAR authorization is no longer current. Sign out and sign back in, then ask the project owner to verify your active BFAR claims if the issue continues.'
  if (category === 'policy_unavailable' || category === 'operation_not_allowed') return 'The authority operation policy is missing or invalid. Ask the Firebase project owner to provision the authority workflow policies.'
  if (category === 'app_not_allowed') return 'This Admin web application is not included in the authority operation policy. Verify the policy’s allowed Firebase Web App ID.'
  if (category === 'app_check_too_old' || category === 'app_check_verification_failed') return 'The Admin App Check session could not be verified. Refresh the page and try again.'
  if (category === 'inspector_not_eligible') return 'The selected Inspector’s Authentication claims and authority eligibility record do not match. Reprovision the Inspector and verify their Pasig market scope.'
  if (category === 'market_not_allowed') return 'This account is not authorized for the case market.'
  if (category === 'role_not_allowed' || category === 'principal_not_allowed') return 'Your current role is not authorized to perform this authority action.'
  if (category === 'resource_unavailable') return 'The authority case routing record is missing or invalid. Reopen the case from Consumer Intake and try again.'
  if (category === 'stale_version') return 'This case changed before the action completed. The latest case has been loaded; review it and confirm again.'
  if (category === 'conflict') return 'This action conflicts with an earlier request. Refresh the case before trying another action.'
  if (code.includes('permission-denied') || code.includes('unauthenticated')) return AUTHORITY_CASES_IS_CLOUD
    ? 'This authority action was not permitted. Verify the current staff claims, App Check registration, case policy, and Inspector eligibility, then sign in again.'
    : 'Your account is not authorized for BFAR Consumer Intake.'
  if (code.includes('not-found')) return 'This Consumer concern no longer exists.'
  if (code.includes('invalid-argument') || code.includes('failed-precondition')) return error?.message || 'This concern is not eligible for promotion.'
  if (code.includes('deadline-exceeded') || code.includes('unavailable') || code.includes('internal')) return AUTHORITY_CASES_IS_CLOUD
    ? 'The Consumer authority service is temporarily unavailable. Check the connection and retry.'
    : 'The Firebase emulators are unavailable. Check the local emulator suite and retry.'
  return error?.message || 'The Consumer authority request failed. Please retry.'
}

export function authorityTransitionLabel(transition) {
  return ({
    assign_inspector: 'Inspector assigned',
    start_investigation: 'Investigation started',
    forward_to_lgu: 'Case forwarded to LGU',
    close_no_violation: 'Case closed — no violation',
    resolve: 'Case resolved',
  })[transition] || 'Authority case updated'
}

export function authorityTransitionNextStep(transition) {
  return ({
    assign_inspector: 'The assigned Inspector can now begin validating the Consumer concern.',
    start_investigation: 'The case is under validation. BFAR can forward it to the Pasig LGU or close it without a recorded violation.',
    forward_to_lgu: 'The Pasig LGU can now review the case and record its resolution.',
    close_no_violation: 'The Consumer receives a privacy-safe closed status automatically.',
    resolve: 'The Consumer receives the resolved status automatically.',
  })[transition] || 'The latest case status is available to authorized users.'
}

function timestampValue(value) {
  return value?.toMillis?.() || (typeof value === 'string' ? Date.parse(value) || 0 : 0)
}

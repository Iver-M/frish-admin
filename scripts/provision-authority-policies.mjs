import { applicationDefault, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'

const PROJECT_ID = 'frish-app2026'
const WEB_APP_ID = '1:648767972880:web:c1e98a338a1019b5004c95'
const VERSION = 'frish-cloud-test-v1'
const mode = process.argv[2]

if (!['--check', '--apply'].includes(mode)) {
  throw new Error('Usage: node provision-authority-policies.mjs <--check|--apply>')
}

initializeApp({ credential: applicationDefault(), projectId: PROJECT_ID })
const db = getFirestore()

const roleMatrix = Object.freeze({
  assign_inspector: Object.freeze(['bfar_admin']),
  start_investigation: Object.freeze(['bfar_admin', 'inspector']),
  forward_to_lgu: Object.freeze(['bfar_admin', 'inspector']),
  close_no_violation: Object.freeze(['bfar_admin']),
  resolve: Object.freeze(['lgu']),
})

function policy(transition, allowedRoles) {
  return {
    operation: `authority_case.${transition}`,
    environment: 'staging',
    firebaseProjectId: PROJECT_ID,
    version: VERSION,
    requiredClaimVersion: VERSION,
    effect: 'write',
    principalType: 'staff',
    allowedRoles: [...allowedRoles],
    allowedAppIds: [WEB_APP_ID],
    maxAuthAgeMs: 28_800_000,
    maxAppCheckAgeMs: 3_600_000,
    marketScoped: true,
    assignmentRequired: false,
  }
}

const expected = Object.entries(roleMatrix).map(([transition, roles]) =>
  policy(transition, roles))

function matchesExactly(actual, value) {
  if (!actual || typeof actual !== 'object' || Array.isArray(actual)) return false
  const expectedKeys = Object.keys(value).sort()
  const actualKeys = Object.keys(actual).sort()
  return expectedKeys.length === actualKeys.length
    && expectedKeys.every((key, index) => key === actualKeys[index])
    && expectedKeys.every((key) => JSON.stringify(actual[key]) === JSON.stringify(value[key]))
}

if (mode === '--check') {
  let invalid = 0
  for (const value of expected) {
    const snapshot = await db.collection('authorityOperationPolicies').doc(value.operation).get()
    const matches = snapshot.exists && matchesExactly(snapshot.data(), value)
    console.log(`${matches ? 'READY' : 'MISSING_OR_INVALID'} ${value.operation}`)
    if (!matches) invalid += 1
  }
  if (invalid) {
    console.log(`${invalid} authority operation policy document(s) require provisioning.`)
    process.exitCode = 2
  } else {
    console.log('All authority operation policies are ready.')
  }
} else {
  const batch = db.batch()
  for (const value of expected) {
    batch.set(db.collection('authorityOperationPolicies').doc(value.operation), value)
  }
  await batch.commit()
  console.log('Provisioned 5 authority operation policies for the FRISH staging workflow.')
}

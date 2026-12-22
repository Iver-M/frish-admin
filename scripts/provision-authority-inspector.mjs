import { applicationDefault, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'

const PROJECT_ID = 'frish-app2026'
const ENVIRONMENT = 'staging'
const CLAIM_VERSION = 'frish-cloud-test-v1'
const POLICY_VERSION = 'frish-cloud-test-v1'
const MARKET_IDS = Object.freeze(['pasig'])

const [identifier, ...displayNameParts] = process.argv.slice(2)
const displayName = displayNameParts.join(' ').trim()

if (!identifier || identifier.length > 254) {
  throw new Error('Usage: node provision-authority-inspector.mjs --all | <AUTH_UID_OR_EMAIL> "<DISPLAY_NAME>"')
}

initializeApp({
  credential: applicationDefault(),
  projectId: PROJECT_ID,
})

const auth = getAuth()
const db = getFirestore()

function validDisplayName(value) {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= 120
    && !/[\u0000-\u001f\u007f]/.test(value)
}

async function preflightAccount(account, name, profile = null) {
  if (account.disabled) throw new Error(`Authentication account ${account.uid} is disabled.`)
  if (!validDisplayName(name)) {
    throw new Error(`Inspector ${account.uid} does not have a valid display name.`)
  }
  return { account, displayName: name, profile }
}

async function provision({ account, displayName: name, profile }) {
  const { uid } = account
  const claims = {
    ...(account.customClaims || {}),
    role: 'inspector',
    accountStatus: 'active',
    environment: ENVIRONMENT,
    cloudTestApproved: true,
    claimVersion: CLAIM_VERSION,
    policyVersion: POLICY_VERSION,
    marketIds: [...MARKET_IDS],
  }
  delete claims.feedbackOnlineTest

  const eligibilityRef = db.collection('authorityInspectorAccounts').doc(uid)
  const existing = await eligibilityRef.get()
  const existingData = existing.exists ? existing.data() : null
  if (existingData?.uid && existingData.uid !== uid) {
    throw new Error(`Eligibility record ${uid} belongs to a different UID.`)
  }

  const previousVersion = Number.isSafeInteger(existingData?.version) && existingData.version > 0
    ? existingData.version
    : 0
  const eligibility = {
    schemaVersion: '1.0',
    uid,
    environment: ENVIRONMENT,
    firebaseProjectId: PROJECT_ID,
    disabled: true,
    accountStatus: 'active',
    role: 'inspector',
    claimVersion: CLAIM_VERSION,
    policyVersion: POLICY_VERSION,
    marketIds: [...MARKET_IDS],
    displayName: name,
    version: previousVersion + 1,
  }

  // Keep assignment disabled until the matching Auth claims are verified.
  await eligibilityRef.set(eligibility)
  await auth.setCustomUserClaims(uid, claims)

  const verified = await auth.getUser(uid)
  const verifiedClaims = verified.customClaims || {}
  const claimsMatch = verified.disabled === false
    && verifiedClaims.role === 'inspector'
    && verifiedClaims.accountStatus === 'active'
    && verifiedClaims.environment === ENVIRONMENT
    && verifiedClaims.cloudTestApproved === true
    && verifiedClaims.claimVersion === CLAIM_VERSION
    && verifiedClaims.policyVersion === POLICY_VERSION
    && Array.isArray(verifiedClaims.marketIds)
    && verifiedClaims.marketIds.length === MARKET_IDS.length
    && MARKET_IDS.every((marketId) => verifiedClaims.marketIds.includes(marketId))
  if (!claimsMatch) {
    throw new Error(`Inspector ${uid} claims could not be verified; eligibility remains disabled.`)
  }

  await eligibilityRef.set({ ...eligibility, disabled: false, version: previousVersion + 2 })
  if (profile && profile.authUid !== uid) {
    await profile.ref.set({ authUid: uid }, { merge: true })
  }
  console.log(`Authority Inspector provisioned: ${name} (${uid})`)
}

let targets
if (identifier === '--all') {
  const snapshot = await db.collection('users').where('role', '==', 'inspector').get()
  const activeProfiles = snapshot.docs
    .map((record) => ({ profileId: record.id, ref: record.ref, ...record.data() }))
    .filter((profile) => String(profile.accountStatus || profile.status || '').toLowerCase() === 'active')

  if (activeProfiles.length === 0) throw new Error('No active Inspector profiles were found.')

  // Verify the complete target set before changing any account.
  targets = await Promise.all(activeProfiles.map(async (profile) => {
    let account
    const candidateUid = String(profile.authUid || profile.profileId || '').trim()
    try {
      account = await auth.getUser(candidateUid)
    } catch (error) {
      const email = String(profile.email || '').trim().toLowerCase()
      if (error?.code !== 'auth/user-not-found') throw error
      if (!email) {
        throw new Error(`Inspector profile ${profile.profileId} has no matching Authentication UID and no email for recovery.`)
      }
      try {
        account = await auth.getUserByEmail(email)
      } catch (emailError) {
        if (emailError?.code === 'auth/user-not-found') {
          throw new Error(`No Authentication account matches Inspector profile ${profile.profileId} (${email}).`)
        }
        throw emailError
      }
    }
    const name = String(profile.name || profile.displayName || account.displayName || '').trim()
    return preflightAccount(account, name, profile)
  }))
} else {
  const account = identifier.includes('@')
    ? await auth.getUserByEmail(identifier)
    : await auth.getUser(identifier)
  targets = [await preflightAccount(account, displayName)]
}

for (const target of targets) await provision(target)

console.log(`${targets.length} active Inspector account(s) are eligible for authority assignment.`)
console.log('Inspectors must sign out and sign back in before using their new claims.')

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  AUTHORITY_CASES_RUNTIME_ENABLED,
  authorityErrorMessage,
  authorityTransitionAllowed,
  buildAuthorityTransitionCommand,
  sanitizeAuthorityCase,
} from '../src/services/authorityCasesBoundary.js'

const intakeSource = await readFile(new URL('../src/pages/admin/consumer-intake/ConsumerIntake.jsx', import.meta.url), 'utf8')
const caseSource = await readFile(new URL('../src/pages/admin/authority-cases/AuthorityCases.jsx', import.meta.url), 'utf8')
const layoutSource = await readFile(new URL('../src/layout/AdminLayout.jsx', import.meta.url), 'utf8')
const reportsSource = await readFile(new URL('../src/pages/admin/reports/Reports.jsx', import.meta.url), 'utf8')
const sidebarSource = await readFile(new URL('../src/components/Sidebar.jsx', import.meta.url), 'utf8')

test('authority runtime is off without the explicit development emulator flag', () => {
  assert.equal(AUTHORITY_CASES_RUNTIME_ENABLED, false)
})

test('intake renders the shared-runtime disclosure, safe state, confirmation, and pending guard', () => {
  assert.match(intakeSource, /Connected to the shared Consumer cloud-test intake\./)
  assert.match(intakeSource, /Pending BFAR acceptance/)
  assert.match(intakeSource, /Accept as an authority case\?/)
  assert.match(intakeSource, /if \(promoting \|\| !concern\) return/)
  assert.doesNotMatch(intakeSource, /concern\.reporterEmail|concern\.ownerId|concern\.reporterName/)
})

test('Consumer Intake is BFAR-only while forwarded Authority Cases are available to scoped LGU admins', () => {
  assert.match(layoutSource, /'\/consumer-intake': \['bfar_admin'\]/)
  assert.match(layoutSource, /'\/authority-cases': \['bfar_admin', 'market_admin'\]/)
})

test('Consumer and Inspector workflows share one visible Report Management module without merging storage', () => {
  assert.match(sidebarSource, /label: 'Report Management'/)
  assert.doesNotMatch(sidebarSource, /label: 'Consumer Reports'|label: 'Authority Cases'/)
  assert.match(reportsSource, /label: isBfarAdmin \? 'Inspector Reports' : 'Inspector Escalations'/)
  assert.match(reportsSource, /label: 'Consumer Intake'/)
  assert.match(reportsSource, /label: 'Consumer Cases'/)
  assert.match(reportsSource, /<ConsumerIntake embedded/)
  assert.match(reportsSource, /<AuthorityCases embedded/)
})

test('general authority case view calls out privacy exclusions and status separation', () => {
  assert.match(caseSource, /kept separate from Inspector reports/)
  assert.match(caseSource, /Reporter contacts are protected/)
  assert.match(caseSource, /LGU and Inspectors do not receive/)
  assert.match(caseSource, /no precise GPS, image data, Storage path/)
})

test('accepted authority cases support privacy-safe PDF export without reporter identity fields', () => {
  assert.match(caseSource, /Consumer Authority Case Register/)
  assert.match(caseSource, /Download PDF/)
  assert.doesNotMatch(caseSource, /reporterEmail|ownerId|reporterName/)
})

test('authority transitions use the exact trusted payload and role/status matrix', () => {
  const requestId = '123e4567-e89b-42d3-a456-426614174000'
  assert.deepEqual(buildAuthorityTransitionCommand({
    caseId: 'case_report_guest_scan_v1', expectedVersion: 1,
    transition: 'assign_inspector', requestId,
    inspector: { id: 'inspector-1', name: 'Inspector One' },
  }), {
    schemaVersion: '1.0', requestId, caseId: 'case_report_guest_scan_v1',
    expectedVersion: 1, transition: 'assign_inspector',
    assignment: { inspectorId: 'inspector-1', inspectorName: 'Inspector One' },
    reasonCode: 'workflow',
  })
  assert.equal(authorityTransitionAllowed({ status: 'submitted' }, { role: 'bfar_admin' }, 'assign_inspector'), true)
  assert.equal(authorityTransitionAllowed({ status: 'submitted' }, { role: 'market_admin' }, 'assign_inspector'), false)
  assert.equal(authorityTransitionAllowed({ status: 'forwarded_lgu' }, { role: 'market_admin' }, 'resolve'), true)
  assert.throws(() => buildAuthorityTransitionCommand({
    caseId: 'case_report_guest_scan_v1', expectedVersion: 1,
    transition: 'assign_inspector', requestId,
  }), /Select an active Inspector/)
})

test('authority case details expose confirmations and receipts without direct Firestore writes', async () => {
  const actionSource = await readFile(new URL('../src/pages/admin/authority-cases/AuthorityCaseActions.jsx', import.meta.url), 'utf8')
  const intakeStyles = await readFile(new URL('../src/pages/admin/consumer-intake/ConsumerIntake.css', import.meta.url), 'utf8')
  assert.match(caseSource, /<AuthorityCaseActions record=\{record\} user=\{user\}/)
  assert.match(actionSource, /Assign Inspector/)
  assert.match(actionSource, /Forward to LGU/)
  assert.match(actionSource, /Resolve case/)
  assert.match(actionSource, /<ConfirmDialog/)
  assert.match(actionSource, /<ActionReceiptModal/)
  assert.match(actionSource, /transitionAuthorityCase\(pendingCommand\)/)
  assert.doesNotMatch(actionSource, /updateDoc|setDoc|writeBatch/)
  assert.match(intakeStyles, /\.intake-detail > dl/)
  assert.doesNotMatch(intakeStyles, /\.intake-detail dl\s*\{/)
})

test('authority records are defensively allowlisted before general rendering', () => {
  const safe = sanitizeAuthorityCase({
    id: 'case-1', caseId: 'case-1', title: 'Concern', status: 'submitted',
    reporterEmail: 'private@example.test', ownerId: 'consumer-1',
    imageBytes: 'base64', downloadUrl: 'https://example.test/private',
    latitude: 14.5, longitude: 121.0,
  })
  assert.deepEqual(safe, { id: 'case-1', caseId: 'case-1', title: 'Concern', status: 'submitted' })
})

test('intake explains protected contacts and unavailable linked evidence without leaking fields', () => {
  assert.match(intakeSource, /Reporter contacts are protected/)
  assert.match(intakeSource, /LGU and Inspectors do not receive them/)
  assert.match(intakeSource, /remains linked to its Consumer scan even though images are not shown/)
  assert.match(intakeSource, /secure evidence viewing is not yet enabled/i)
})

test('callable failures map to actionable authorization, validation, and runtime messages', () => {
  assert.match(authorityErrorMessage({ code: 'functions/permission-denied' }), /not authorized/)
  assert.match(authorityErrorMessage({ code: 'functions/not-found' }), /no longer exists/)
  assert.match(authorityErrorMessage({ code: 'functions/unavailable' }), /emulators are unavailable|temporarily unavailable/)
  assert.equal(authorityErrorMessage({ code: 'functions/failed-precondition', message: 'Invalid concern.' }), 'Invalid concern.')
  assert.match(authorityErrorMessage({ code: 'functions/aborted', details: { category: 'stale_version' } }), /changed before/)
  assert.match(authorityErrorMessage({ code: 'functions/permission-denied', customData: { category: 'auth_too_old' } }), /recent sign-in/)
  assert.match(authorityErrorMessage({ code: 'authority-app-check-required' }), /App Check/)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  caseQueueGroup, caseRow, consumerStatus, intakeRow, plainFailure, reasonLabel, spansMarkets,
} from '../src/pages/admin/consumer-intake/consumerDisplay.js'

const bfar = { uid: 'staff-1', role: 'bfar_admin' }
const lgu = { uid: 'staff-2', role: 'lgu' }
const record = (status, extra = {}) => ({ id: `case-${status}`, caseId: `case-${status}`, marketId: 'pasig', version: 3, status, ...extra })

test('Consumer statuses read the same in the badge everywhere and never borrow Inspector meanings', () => {
  assert.equal(consumerStatus('submitted').label, 'Accepted — needs inspector')
  assert.equal(consumerStatus('assigned').label, 'Inspector assigned')
  assert.equal(consumerStatus('prototype_saved').label, 'Awaiting BFAR decision')
  assert.equal(consumerStatus('rejected').label, 'Not accepted')
  assert.equal(consumerStatus('forwarded_lgu').label, 'Forwarded to LGU')
  assert.equal(consumerStatus('lgu_decided').label, 'LGU decision recorded')
  assert.equal(consumerStatus('closed_no_violation').tone, 'success')
  assert.equal(consumerStatus('something_new').label, 'Something New')
  assert.equal(reasonLabel('spoiled_after_purchase'), 'Spoiled After Purchase')
  assert.equal(reasonLabel(''), 'Not recorded')
})

test('a case is grouped by who holds the next step for this account', () => {
  assert.equal(caseQueueGroup(record('submitted'), bfar), 'action')
  assert.equal(caseQueueGroup(record('investigation_submitted'), bfar), 'action')
  assert.equal(caseQueueGroup(record('in_progress'), bfar), 'waiting')
  assert.equal(caseQueueGroup(record('forwarded_lgu'), bfar), 'waiting')
  assert.equal(caseQueueGroup(record('forwarded_lgu'), lgu), 'action')
  assert.equal(caseQueueGroup(record('lgu_decided'), bfar), 'action')
  for (const status of ['closed_without_investigation', 'closed_no_violation', 'closed_with_warning', 'closed_lgu_action', 'resolved']) {
    assert.equal(caseQueueGroup(record(status), bfar), 'closed', status)
  }
  assert.equal(caseQueueGroup(record('submitted', { version: 0 }), bfar), 'waiting')
})

test('queue rows lead with the vendor, leave out "Other" and show the market only when it varies', () => {
  const concern = { reportId: 'r1', vendorOrStall: 'Stall 17', marketName: 'Pasig', reason: 'other', description: 'Cloudy eyes', createdAt: null }
  const row = intakeRow(concern, { path: '/x', showMarket: false })
  assert.equal(row.title, 'Stall 17')
  assert.equal(row.chip, '')
  assert.deepEqual(row.meta.map(({ label }) => label), ['Saved'])
  assert.equal(row.status, undefined)
  const cases = [record('submitted', { assignedMarket: 'Pasig' }), record('in_progress', { assignedMarket: 'Marikina', reason: 'spoiled_at_scan' })]
  assert.equal(spansMarkets(cases, (item) => item.assignedMarket), true)
  assert.equal(spansMarkets([cases[0], cases[0]], (item) => item.assignedMarket), false)
  const caseLine = caseRow(cases[1], { path: '/y', showMarket: true })
  assert.equal(caseLine.title, 'Vendor not identified')
  assert.equal(caseLine.chip, 'Spoiled At Scan')
  assert.deepEqual(caseLine.meta.map(({ label }) => label), ['Market', 'Inspector', 'Updated'])
  assert.equal(caseLine.statusLabel, 'Investigation in progress')
})

test('service failures get a plain line and keep the full diagnostic for the project owner', () => {
  const unavailable = plainFailure({ code: 'functions/unavailable' })
  assert.equal(unavailable.kind, 'service')
  assert.match(unavailable.message, /could not be loaded/)
  assert.match(unavailable.detail, /service is unavailable/)
  assert.match(plainFailure({ code: 'unavailable' }, 'action').message, /did not confirm this action/)
  assert.match(plainFailure({ code: 'failed-precondition', message: 'query requires an index' }).detail, /Firestore index/)

  const denied = plainFailure({ code: 'permission-denied' })
  assert.equal(denied.kind, 'access')
  assert.match(denied.detail, /Portal access does not grant/)

  for (const error of [
    { code: 'functions/not-found', operation: 'intake-detail' },
    { code: 'aborted', details: { category: 'stale_version' } },
    { code: 'recent-sign-in-required' },
    { code: 'failed-precondition', message: 'Private backend detail.' },
  ]) {
    const failure = plainFailure(error)
    assert.equal(failure.kind, 'specific', error.code)
    assert.equal(failure.detail, '')
    assert.doesNotMatch(failure.message, /Private backend detail/)
  }
})

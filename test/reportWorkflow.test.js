import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { isLguReportVisible } from '../src/pages/admin/reports/lguReports.js'
import { hasSensorReading } from '../src/utils/reportRecord.js'
import {
  bfarBadgeStatus, bfarReturnedWork, caseQueue, lguQueue, newestFirst, noteError, permittedReportActions, queueCounts, REPORT_ACTIONS, reportQueue, sortQueue, waitingLabel,
} from '../src/utils/reportWorkflow.js'

const inspectorReport = (status, extra = {}) => ({ id: 'r1', sourceType: 'inspector', status, ...extra })

test('BFAR must review an Inspector report before forwarding or closing it', () => {
  assert.deepEqual(permittedReportActions(inspectorReport('submitted'), 'bfar_admin'), ['start_review'])
  assert.deepEqual(permittedReportActions(inspectorReport('under-review'), 'bfar_admin'), ['request_revision', 'forward_lgu', 'close'])
})

test('every open report status has a way forward', () => {
  for (const sourceType of ['inspector', 'consumer']) {
    const statuses = ['submitted', 'needs-revision', 'under-review', 'forwarded-lgu', 'under-lgu-action']
    if (sourceType === 'consumer') statuses.push('assigned', 'in progress')
    for (const status of statuses) {
      const actions = ['bfar_admin', 'market_admin'].flatMap((role) => permittedReportActions({ sourceType, status }, role))
      assert.ok(actions.length, `${sourceType} ${status} is a dead end`)
    }
  }
  for (const role of ['bfar_admin', 'market_admin']) assert.deepEqual(permittedReportActions(inspectorReport('resolved'), role), [])
})

test('BFAR and the LGU cannot perform each other’s steps', () => {
  for (const status of ['submitted', 'under-review', 'needs-revision']) assert.deepEqual(permittedReportActions(inspectorReport(status), 'market_admin'), [])
  for (const status of ['forwarded-lgu', 'under-lgu-action']) assert.deepEqual(permittedReportActions(inspectorReport(status), 'bfar_admin'), [])
  assert.deepEqual(permittedReportActions(inspectorReport('under-lgu-action'), 'market_admin'), ['lgu_decide', 'lgu_return'])
  assert.deepEqual(permittedReportActions(inspectorReport('under-lgu-action'), 'inspector'), [])
})

test('queues separate BFAR work from waiting and finished records, oldest open work first', () => {
  assert.equal(reportQueue({ status: 'resolved', lguAction: 'warning' }), 'action')
  assert.equal(reportQueue({ status: 'resolved', lguAction: 'warning', reporterUpdate: {} }), 'done')
  assert.equal(reportQueue({ status: 'resolved', bfarDecision: {} }), 'done')
  assert.equal(reportQueue({ status: 'needs-revision' }), 'waiting')
  assert.deepEqual(['submitted', 'investigation_submitted', 'lgu_decided', 'in_progress', 'forwarded_lgu', 'closed_no_violation', 'resolved'].map((status) => caseQueue({ status })),
    ['action', 'action', 'action', 'waiting', 'waiting', 'done', 'done'])
  const records = [
    { id: 'done-old', status: 'resolved', updatedAt: '2026-12-01T00:00:00Z' },
    { id: 'new', status: 'submitted', updatedAt: '2026-12-20T00:00:00Z' },
    { id: 'done-new', status: 'resolved', updatedAt: '2026-12-21T00:00:00Z' },
    { id: 'old', status: 'submitted', updatedAt: '2026-12-10T00:00:00Z' },
  ]
  assert.deepEqual(sortQueue(records, reportQueue).map(({ id }) => id), ['old', 'new', 'done-new', 'done-old'])
  assert.deepEqual(queueCounts(records, reportQueue), { action: 2, waiting: 0, done: 2, all: 4 })
  assert.equal(waitingLabel(records[3], Date.parse('2026-12-13T01:00:00Z')), 'Waiting 3 days')
  assert.equal(waitingLabel({}), '')
})

test('BFAR is alerted when findings, an LGU decision or a returned report arrives', () => {
  const alerts = bfarReturnedWork(
    [inspectorReport('under-review', { title: 'A', lguReturn: { reason: 'x' } }), inspectorReport('under-review', { title: 'B' })],
    [{ id: 'c1', status: 'investigation_submitted' }, { id: 'c2', status: 'lgu_decided' }, { id: 'c3', status: 'assigned' }],
  )
  assert.deepEqual(alerts.map(({ title }) => title), ['Pasig LGU returned a report', 'Inspector findings ready for review', 'LGU decision ready for closing'])
})

test('the LGU does not see reports that BFAR is still reviewing or closed itself', () => {
  const lgu = { role: 'market_admin', marketId: 'pasig' }
  const visible = (status, extra) => isLguReportVisible({ marketId: 'pasig', status, ...extra }, lgu)
  assert.equal(visible('under-review'), false)
  assert.equal(visible('resolved', { bfarDecision: {} }), false)
  assert.equal(visible('under-review', { lguReturn: {} }), true)
  assert.equal(visible('resolved', { lguAction: 'warning' }), true)
})

test('the LGU queue separates its own work from BFAR work and finished cases', () => {
  assert.deepEqual(['forwarded-lgu', 'under-lgu-action', 'under-review', 'resolved'].map((status) => lguQueue({ status })), ['action', 'action', 'waiting', 'done'])
})

test('filler values from a missing sensor are not treated as a measurement', () => {
  assert.equal(hasSensorReading({ temperature: 0, humidity: 0, gasResistance: 0, ammonia: 'Low' }), false)
  assert.equal(hasSensorReading({ ammonia: 'Low' }), false)
  assert.equal(hasSensorReading({ temperature: '0 °C', humidity: '0%' }), false)
  assert.equal(hasSensorReading({ temperature: 0, humidity: 71 }), true)
  assert.equal(hasSensorReading({ temperature: '4.2 °C' }), true)
})

test('a decided report only looks finished to BFAR once its conclusion is sent', () => {
  assert.equal(bfarBadgeStatus({ status: 'resolved', lguAction: 'warning' }), 'conclusion-pending')
  assert.equal(bfarBadgeStatus({ status: 'resolved', lguAction: 'warning', reporterUpdate: { message: 'sent' } }), 'resolved')
  assert.equal(bfarBadgeStatus({ status: 'resolved', bfarDecision: { outcome: 'duplicate' } }), 'resolved')
  assert.equal(bfarBadgeStatus({ status: 'submitted', lguAction: 'warning' }), 'submitted')
})

test('history lists the newest step first and keeps ties in order', () => {
  assert.deepEqual(newestFirst([{ id: 'sent', at: 9 }, { id: 'closed', at: 9 }, { id: 'revision', at: 3 }, { id: 'returned', at: 5 }]).map(({ id }) => id), ['sent', 'closed', 'returned', 'revision'])
})

test('reasons must be useful and within the limit', () => {
  assert.match(noteError(' short '), /at least 10/)
  assert.match(noteError('x'.repeat(801)), /within 800/)
  assert.equal(noteError('Photo is too dark to assess.'), '')
})

test('a step is saved with its audit entry, and refused if the report already moved on', async () => {
  const stub = `data:text/javascript,${encodeURIComponent(`
    export const state = {}, db = {}, isFirebaseEnabled = true
    export const doc = (first, name, id) => ({ path: name ? name + '/' + id : first.path + '/new' })
    export const collection = (_, name) => ({ path: name })
    export const serverTimestamp = () => 'SERVER_TIME'
    export const runTransaction = async (_, run) => {
      const writes = []
      await run({
        get: async () => ({ exists: () => Boolean(state.report), data: () => state.report }),
        update: (ref, data) => writes.push([ref.path, data]),
        set: (ref, data) => writes.push([ref.path, data]),
      })
      state.writes = writes
    }
    export const addDoc = 0, getDoc = 0, getDocs = 0, onSnapshot = 0, orderBy = 0, query = 0, updateDoc = 0, where = 0, writeBatch = 0
  `)}`
  const target = new URL('../src/services/firestoreService.js', import.meta.url).href
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      return context.parentURL === target && (specifier === 'firebase/firestore' || specifier === './firebase.js')
        ? { url: stub, shortCircuit: true } : next(specifier, context)
    },
  })
  let transitionReport
  try { ({ transitionReport } = await import(target)) } finally { hooks.deregister() }
  const { state } = await import(stub)
  const save = (action, role = 'bfar_admin') => transitionReport('r1', action, role, { revisionRequest: { reason: 'Retake the photo' } }, { action: 'audit' }, { recipientUid: 'i1' })

  state.report = inspectorReport('under-review', { bfarAcknowledgedAt: 'earlier' })
  await save('request_revision')
  const [report, audit, notice] = state.writes
  assert.equal(report[0], 'reports/r1')
  assert.equal(report[1].status, 'needs-revision')
  assert.deepEqual(report[1].revisionRequest, { reason: 'Retake the photo', requestedAt: 'SERVER_TIME' })
  assert.match(audit[0], /^auditLogs/)
  assert.deepEqual([notice[0], notice[1].readAt], ['reporterNotifications/new', null])

  state.writes = null
  state.report = inspectorReport('forwarded-lgu')
  await assert.rejects(save('request_revision'), { code: 'stale-report' })
  await assert.rejects(save('lgu_decide', 'market_admin'), { code: 'stale-report' })
  state.report = null
  await assert.rejects(save('start_review'), { code: 'stale-report' })
  assert.equal(state.writes, null)
  assert.equal(REPORT_ACTIONS.lgu_return.to, 'under-review')
})

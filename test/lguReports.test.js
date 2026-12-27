import assert from 'node:assert/strict'
import { test } from 'node:test'
import { filterLguCases, isLguReportVisible, lguCaseRows, lguExportRow } from '../src/pages/admin/reports/lguReports.js'

const market = { role: 'market_admin', marketId: 'pasig' }
const inspector = {
  id: 'shared-id', reportCode: 'RPT-1045', sourceType: 'inspector', status: 'forwarded-lgu',
  vendor: { vendorName: 'Bay Fish', stallNumber: '17' },
  assessment: { fishType: 'Galunggong' }, createdAt: '2026-11-20T02:00:00Z',
}
const consumer = {
  id: 'shared-id', caseId: 'shared-id', marketId: 'pasig', status: 'forwarded_lgu',
  title: 'Handling concern', vendorOrStall: 'Stall 32', reason: 'fish_quality',
  reporterEmail: 'private@example.test', description: 'Private narrative',
  createdAt: '2026-11-21T00:00:00Z', updatedAt: '2026-11-22T00:00:00Z',
}

test('the LGU queue combines authorized sources, retains legacy reports and excludes unrelated reports', () => {
  const rows = lguCaseRows([
    inspector,
    { ...inspector, id: 'other-market', marketId: 'other' },
    { ...inspector, id: 'not-forwarded', status: 'submitted' },
  ], [consumer, { ...consumer, id: 'other-consumer', marketId: 'other' }], market)
  assert.deepEqual(rows.map(({ sourceLabel, path, action }) => [sourceLabel, path, action]), [
    ['Consumer case', '/reports?view=consumer-cases&caseId=shared-id', 'Open case'],
    ['Inspector report', '/reports/shared-id', 'Review & decide'],
  ])
  assert.equal(new Set(rows.map(({ key }) => key)).size, 2)
  assert.deepEqual(filterLguCases(rows, 'galunggong', 'all', 'forwarded-lgu'), [rows[1]])
  assert.deepEqual(filterLguCases(rows, 'stall 32', 'consumer', 'forwarded-lgu'), [rows[0]])
  assert.deepEqual(filterLguCases(rows, 'fish quality', 'consumer', 'all'), [rows[0]])
  assert.deepEqual(filterLguCases(rows, '', 'inspector', 'resolved'), [])
  assert.doesNotMatch(JSON.stringify(rows[0]), /private@example\.test|Private narrative/)
  assert.deepEqual(lguExportRow(rows[0]), ['shared-id', 'Handling concern', 'Stall 32', undefined, 'consumer', undefined, 'Forwarded to LGU', 'Not recorded'])
  assert.equal(lguExportRow({ ...rows[0], csvVendor: '=1+1' })[2], "'=1+1")
})

test('the LGU does not see an Inspector report that BFAR is still reviewing', () => {
  const underReview = { ...inspector, marketId: 'pasig', status: 'under-review' }
  assert.deepEqual(lguCaseRows([underReview], [], market), [])
  assert.equal(isLguReportVisible(underReview, market), false)
})

test('the LGU sees Inspector reports only from forwarding onward and only for its market', () => {
  const visible = (status, marketId = 'pasig') => lguCaseRows([{ ...inspector, marketId, status }], [], market).length === 1
  for (const status of ['submitted', 'under_bfar_review', 'needs-revision', 'assigned', 'in progress', 'unknown']) {
    assert.equal(visible(status), false, status)
  }
  for (const status of ['forwarded-lgu', 'under-lgu-action', 'resolved']) {
    assert.equal(visible(status), true, status)
    assert.equal(visible(status, 'other'), false, `${status} in another market`)
  }
})

test('a Consumer case with an LGU decision stays visible as sent to BFAR', () => {
  const rows = lguCaseRows([], [{ ...consumer, status: 'lgu_decided' }], market)
  assert.deepEqual(filterLguCases(rows, '', 'all', 'under-review').map(({ sourceLabel }) => sourceLabel), ['Consumer case'])
})

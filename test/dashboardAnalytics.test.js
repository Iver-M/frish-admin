import assert from 'node:assert/strict'
import test from 'node:test'
import { analyticsDay, buildActivityBuckets, filterAnalyticsRecords, statusCounts } from '../src/pages/admin/dashboard/dashboardAnalytics.js'

const today = analyticsDay('2026-11-20T04:00:00Z')
const dateOf = (record) => record.date

test('date and market filters include the first Manila day and preserve undated records for all dates', () => {
  const records = [
    { id: 'prior-day', marketId: 'pasig', date: '2026-11-13T15:59:59Z' },
    { id: 'first-day', marketId: 'pasig', date: '2026-11-13T16:00:00Z' },
    { id: 'today', marketId: 'pasig', date: { seconds: Date.parse('2026-11-19T16:00:00Z') / 1000 } },
    { id: 'next-day', marketId: 'pasig', date: '2026-11-20T16:00:00Z' },
    { id: 'other-market', marketId: 'other', date: '2026-11-20' },
    { id: 'undated', marketId: 'pasig' },
  ]
  const matches = filterAnalyticsRecords(records, { days: 7, market: 'pasig', today, dateOf })
  assert.deepEqual(matches.map(({ id }) => id), ['first-day', 'today'])
  assert.ok(filterAnalyticsRecords(records, { days: 0, market: 'pasig', today, dateOf }).includes(records.at(-1)))
})

test('activity bins align both series and count only records in the selected period', () => {
  const series = [
    { records: [{ date: '2026-11-14' }, { date: '2026-11-20' }, { date: '2026-11-21' }], dateOf },
    { records: [{ date: '2026-11-20' }, { date: '2026-11-20' }, {}], dateOf },
  ]
  const buckets = buildActivityBuckets(series, 7, today)
  assert.deepEqual(buckets.map(({ counts }) => counts), [
    [1, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [1, 2],
  ])
  assert.deepEqual(buildActivityBuckets([{ records: [{}], dateOf }], 0, today), [])
})

test('status breakdowns include uncategorized records in the visible total', () => {
  const rows = statusCounts([{ status: 'resolved' }, { status: 'external' }], [
    ['resolved', 'Resolved', 'success'],
    ['submitted', 'Submitted', 'navy'],
  ])
  assert.deepEqual(rows.map(({ count }) => count), [1, 0, 1])
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { statusLabel } from '../src/components/statusMeta.js'
import { bfarQueueGroup, distinctDescription, groupQueue, lguQueueGroup } from '../src/pages/admin/reports/queueGroups.js'

test('BFAR sees reports that need its review first, then work held by others, then closed work', () => {
  const rows = ['resolved', 'forwarded-lgu', 'submitted', 'needs-revision', 'under-review', 'in progress']
    .map((status, index) => ({ key: String(index), status }))
  const groups = groupQueue(rows, (row) => bfarQueueGroup(row.status))
  assert.deepEqual(groups.map(({ id, items }) => [id, items.map(({ status }) => status)]), [
    ['action', ['submitted', 'under-review']],
    ['waiting', ['forwarded-lgu', 'needs-revision', 'in progress']],
    ['closed', ['resolved']],
  ])
})

test('the LGU sees forwarded and in-action cases first and decisions sent to BFAR as waiting', () => {
  assert.equal(lguQueueGroup('forwarded-lgu'), 'action')
  assert.equal(lguQueueGroup('under-lgu-action'), 'action')
  assert.equal(lguQueueGroup('under-review'), 'waiting')
  assert.equal(lguQueueGroup('resolved'), 'closed')
})

test('groups with no rows are left out and row order inside a group is kept', () => {
  const rows = [{ key: 'a', status: 'resolved' }, { key: 'b', status: 'resolved' }]
  assert.deepEqual(groupQueue(rows, (row) => bfarQueueGroup(row.status)).map(({ id, items }) => [id, items.map(({ key }) => key)]), [
    ['closed', ['a', 'b']],
  ])
})

test('a description that only repeats the title is not shown twice', () => {
  assert.equal(distinctDescription('Fish stored without ice', ' fish stored without ice. '), '')
  assert.equal(distinctDescription('Fish stored without ice', 'Ice ran out at 6 AM'), 'Ice ran out at 6 AM')
  assert.equal(distinctDescription('Title', undefined), '')
})

test('filter and export labels match the status badges', () => {
  assert.equal(statusLabel('forwarded-lgu'), 'Forwarded to LGU')
  assert.equal(statusLabel('under-lgu-action'), 'Under LGU Action')
  assert.equal(statusLabel('under-review'), 'Under BFAR Review')
  assert.equal(statusLabel('some_new-status'), 'Some New Status')
})

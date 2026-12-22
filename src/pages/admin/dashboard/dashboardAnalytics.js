import { scanTimestampValue } from '../../../utils/scanRecord.js'

const DAY_MS = 86_400_000
const manilaDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Manila', dateStyle: 'short' })
const shortDate = new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', month: 'short', day: 'numeric' })
const fullDate = new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', dateStyle: 'medium' })

export function analyticsDay(value) {
  const timestamp = scanTimestampValue(value)
  if (!timestamp || !Number.isFinite(timestamp) || Math.abs(timestamp) > 8.64e15) return null
  return Date.parse(manilaDate.format(timestamp)) / DAY_MS
}

export function filterAnalyticsRecords(records, { days, market, today, dateOf }) {
  return records.filter((record) => {
    if (market && record.marketId !== market) return false
    if (!days) return true
    const day = analyticsDay(dateOf(record))
    return day !== null && day > today - days && day <= today
  })
}

export function buildActivityBuckets(series, days, today) {
  let firstDay = Infinity
  let lastDay = -Infinity
  const datesBySeries = series.map(({ records, dateOf }) => {
    const dates = []
    for (const record of records) {
      const day = analyticsDay(dateOf(record))
      if (day === null) continue
      firstDay = Math.min(firstDay, day)
      lastDay = Math.max(lastDay, day)
      dates.push(day)
    }
    return dates
  })
  if (firstDay === Infinity) return []

  const start = days ? today - days + 1 : firstDay
  const end = days ? today : lastDay
  const span = Math.ceil((end - start + 1) / 7)
  const buckets = []
  for (let day = start; day <= end; day += span) {
    const last = Math.min(day + span - 1, end)
    buckets.push({
      label: day === last ? shortDate.format(day * DAY_MS) : shortDate.formatRange(day * DAY_MS, last * DAY_MS),
      range: day === last ? fullDate.format(day * DAY_MS) : fullDate.formatRange(day * DAY_MS, last * DAY_MS),
      counts: series.map(() => 0),
    })
  }
  datesBySeries.forEach((dates, index) => {
    dates.forEach((day) => {
      if (day >= start && day <= end) buckets[Math.floor((day - start) / span)].counts[index] += 1
    })
  })
  return buckets
}

export function statusCounts(records, categories) {
  const counts = new Map()
  for (const { status } of records) counts.set(status, (counts.get(status) || 0) + 1)
  const rows = categories.map(([status, label, tone]) => {
    const count = counts.get(status) || 0
    counts.delete(status)
    return { label, tone, count }
  })
  const other = [...counts.values()].reduce((sum, count) => sum + count, 0)
  if (other) rows.push({ label: 'Other statuses', tone: 'neutral', count: other })
  return rows
}

import { useMemo, useState } from 'react'
import { FiBarChart2, FiChevronDown, FiRotateCcw } from 'react-icons/fi'
import LoadingSkeleton from '../../../components/LoadingSkeleton.jsx'
import { getMarkets } from '../../../data/markets.js'
import { analyticsDay, buildActivityBuckets, filterAnalyticsRecords, statusCounts } from './dashboardAnalytics.js'

const PERIODS = [[0, 'All dates'], [7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days']]
const FRESHNESS = [
  ['fresh', 'Fresh', 'success'],
  ['moderate', 'Moderately fresh', 'warning'],
  ['not-fresh', 'Not fresh', 'danger'],
  ['unknown', 'Unclassified', 'neutral'],
]
const LGU_REPORT_STATUSES = [
  ['forwarded-lgu', 'Awaiting LGU action', 'warning'],
  ['under-lgu-action', 'Under LGU action', 'blue'],
  ['resolved', 'Resolved', 'success'],
]
const BFAR_REPORT_STATUSES = [
  ['submitted', 'Submitted', 'navy'],
  ['under-review', 'Under BFAR review', 'blue'],
  ['needs-revision', 'Needs revision', 'warning'],
  ['assigned', 'Assigned', 'blue'],
  ['in progress', 'Under investigation', 'blue'],
  ...LGU_REPORT_STATUSES,
  ['validated', 'Validated', 'success'],
  ['closed', 'Closed', 'neutral'],
]
const CONSUMER_LGU_STATUSES = [
  ['forwarded_lgu', 'Awaiting LGU action', 'warning'],
  ['resolved', 'Resolved', 'success'],
]
const CONSUMER_BFAR_STATUSES = [
  ['submitted', 'Awaiting assignment', 'navy'],
  ['assigned', 'Assigned', 'blue'],
  ['in_progress', 'Under investigation', 'blue'],
  ...CONSUMER_LGU_STATUSES,
  ['closed_no_violation', 'Closed without violation', 'neutral'],
]
const dateCreated = (record) => record.createdAt
const dateForwarded = (record) => record.forwardedAt
const caseDate = (record) => record.updatedAt || record.createdAt
const chartNumber = new Intl.NumberFormat('en-PH')
const chartPercent = new Intl.NumberFormat('en-PH', { style: 'percent', maximumFractionDigits: 1 })

export default function DashboardAnalytics({ isMarketAdmin, scans, reports, cases, loading, errors }) {
  const [days, setDays] = useState(0)
  const [market, setMarket] = useState('')
  const today = analyticsDay(Date.now())
  const hasFilters = Boolean(days || market)

  function clearFilters() {
    setDays(0)
    setMarket('')
  }

  const markets = useMemo(() => {
    const options = new Map(getMarkets().map(({ id, name }) => [id, name]))
    for (const record of [...scans, ...reports, ...(cases || [])]) {
      const { marketId, assignedMarket } = record
      if (typeof marketId === 'string' && marketId && !options.has(marketId)) {
        const name = typeof assignedMarket === 'string' && assignedMarket.trim()
        options.set(marketId, name || marketId)
      }
    }
    return [...options].sort((a, b) => a[1].localeCompare(b[1]))
  }, [scans, reports, cases])

  const filter = (records, dateOf) => filterAnalyticsRecords(records, { days, market, today, dateOf })
  const reportDate = isMarketAdmin ? dateForwarded : dateCreated
  const filteredReports = filter(reports, reportDate)
  const filteredScans = filter(scans, dateCreated)
  const filteredCases = cases && filter(cases, caseDate)
  const reportSeries = { label: 'Inspector reports', tone: 'blue', records: filteredReports, dateOf: reportDate, loading: loading.reports, error: errors.reports }
  const series = isMarketAdmin ? [reportSeries] : [
    { label: 'Inspector scans', tone: 'navy', records: filteredScans, dateOf: dateCreated, loading: loading.scans, error: errors.scans },
    reportSeries,
  ]
  const availableSeries = series.filter(({ error, loading }) => !error && !loading)
  const activity = buildActivityBuckets(availableSeries, days, today)
  const activityLoading = !availableSeries.length && series.some(({ loading }) => loading)
  const activityError = !availableSeries.length && !activityLoading
  const activitySubtitle = isMarketAdmin ? 'Grouped by when BFAR sent the report' : 'Grouped by submission date'
  const filtersAreEmpty = hasFilters && availableSeries.length === series.length && !loading.cases && !errors.cases
    && !filteredReports.length && !filteredScans.length && !filteredCases?.length

  return (
    <section id="analytics" tabIndex={-1} className="dashboard-analytics" aria-labelledby="dashboard-analytics-title">
      <div className="dashboard-analytics__heading">
        <div>
          <h2 id="dashboard-analytics-title">Inspection analytics</h2>
          <p>{isMarketAdmin ? 'Inspector reports sent to your market' : 'Inspector scans, reports, and case activity'}</p>
          <p>Filters apply to the charts below.</p>
        </div>
        <div className="dashboard-analytics__filters">
          <label>
            Date range
            <select className="select-input" value={days} onChange={(event) => setDays(Number(event.target.value))}>
              {PERIODS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          {!isMarketAdmin && <label>
            Market
            <select className="select-input" value={market} onChange={(event) => setMarket(event.target.value)}>
              <option value="">All accessible markets</option>
              {markets.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              {market && !markets.some(([id]) => id === market) && <option value={market}>{market}</option>}
            </select>
          </label>}
          {hasFilters && !filtersAreEmpty && <ClearFilters onClick={clearFilters} />}
        </div>
      </div>

      {filtersAreEmpty ? (
        <div className="dashboard-panel">
          <div className="dashboard-empty dashboard-analytics__empty" role="status">
            <FiBarChart2 aria-hidden="true" />
            <strong>No records match these filters</strong>
            <span>Choose a different range{isMarketAdmin ? '' : ' or market'}, or clear your filters.</span>
            <ClearFilters onClick={clearFilters} />
          </div>
        </div>
      ) : (
        <>
          <div className="dashboard-analytics__grid">
            <AnalyticsPanel
              title={isMarketAdmin ? 'Reports received by date' : 'Scans and reports by date'}
              subtitle={availableSeries.length === 1 && series.length > 1 ? 'Showing the available data source' : activitySubtitle}
              loading={activityLoading}
              error={activityError && 'Trend data is unavailable.'}
            >
              {activity.length
                ? <ActivityChart buckets={activity} series={availableSeries} />
                : <ChartMessage message={availableSeries.some(({ records }) => records.length)
                    ? 'These records don’t have dates for the activity chart.'
                    : hasFilters ? 'No activity matches these filters.' : 'No activity has been recorded yet.'} />}
            </AnalyticsPanel>
            {isMarketAdmin ? (
              <AnalyticsPanel title="Inspector escalation status" subtitle="Current status of reports in the selected range" loading={loading.reports} error={errors.reports && 'Escalation status is unavailable.'}>
                <Breakdown records={filteredReports} categories={LGU_REPORT_STATUSES} totalLabel="Inspector reports in this view" hasFilters={hasFilters} />
              </AnalyticsPanel>
            ) : <AnalyticsPanel title="Freshness results" subtitle="Inspector assessments by classification" loading={loading.scans} error={errors.scans && 'Freshness results are unavailable.'}>
              <Breakdown records={filteredScans} categories={FRESHNESS} totalLabel="Scans in this view" hasFilters={hasFilters} />
            </AnalyticsPanel>}
          </div>
          {(!isMarketAdmin || filteredCases) && (
            <div className="dashboard-analytics__statuses">
              {!isMarketAdmin && <AnalyticsPanel title="Inspector report status" subtitle="Current status of reports in the selected range" loading={loading.reports} error={errors.reports && 'Inspector report status is unavailable.'}>
                <Breakdown records={filteredReports} categories={BFAR_REPORT_STATUSES} totalLabel="Inspector reports in this view" hasFilters={hasFilters} />
              </AnalyticsPanel>}
              {filteredCases && <AnalyticsPanel title="Consumer case status" subtitle="Current status of cases by last update" loading={loading.cases} error={errors.cases && 'Consumer case status is unavailable.'}>
                <Breakdown records={filteredCases} categories={isMarketAdmin ? CONSUMER_LGU_STATUSES : CONSUMER_BFAR_STATUSES} totalLabel="Consumer cases in this view" hasFilters={hasFilters} />
              </AnalyticsPanel>}
            </div>
          )}
        </>
      )}
    </section>
  )
}

function ClearFilters({ onClick }) {
  return <button className="btn btn-outline btn-sm" type="button" onClick={onClick}><FiRotateCcw aria-hidden="true" /> Clear filters</button>
}

function AnalyticsPanel({ title, subtitle, loading, error, children }) {
  return (
    <section className="dashboard-panel">
      <div className="dashboard-panel__heading">
        <div><h3>{title}</h3><p>{subtitle}</p></div>
      </div>
      {error ? <ChartMessage message={error} error /> : loading ? (
        <div className="dashboard-analytics__loading" role="status">
          <div aria-hidden="true"><LoadingSkeleton type="table" rows={3} /></div>
          <p>Loading chart data…</p>
        </div>
      ) : children}
    </section>
  )
}

function ChartMessage({ message, error = false }) {
  return <p className={`dashboard-analytics__message${error ? ' dashboard-analytics__message--error' : ''}`} role={error ? undefined : 'status'}>{message}</p>
}

function ActivityChart({ buckets, series }) {
  const max = Math.max(1, ...buckets.flatMap(({ counts }) => counts))
  const step = Math.ceil(max / 4)
  const intervals = Math.ceil(max / step)
  const ticks = Array.from({ length: intervals + 1 }, (_, index) => (intervals - index) * step)
  return (
    <>
      <figure className="activity-chart">
        <figcaption className="activity-chart__legend">
          {series.map(({ label, tone }, index) => (
            <span key={label}>
              <i className={`chart-color--${tone}`} aria-hidden="true" />
              {label} <strong>{chartNumber.format(buckets.reduce((sum, { counts }) => sum + counts[index], 0))}</strong>
            </span>
          ))}
        </figcaption>
        <div className="activity-chart__plot">
          <div className="activity-chart__scale" aria-hidden="true">{ticks.map((tick) => <span key={tick}>{chartNumber.format(tick)}</span>)}</div>
          <div className="activity-chart__groups" style={{ '--plot-groups': buckets.length }}>
            <div className="activity-chart__grid" aria-hidden="true">{ticks.map((tick) => <span key={tick} />)}</div>
            {buckets.map(({ label, range, counts }) => {
              const values = series.map((item, index) => `${item.label}: ${chartNumber.format(counts[index])}`)
              return (
                <div className="activity-chart__group" key={range} role="group" tabIndex={0} aria-label={[range, ...values].join('. ')}>
                  <div className="activity-chart__bars" aria-hidden="true">
                    {series.map(({ label: seriesLabel, tone }, index) => (
                      <span key={seriesLabel} className={`chart-color--${tone}`} style={{ height: `${counts[index] / ticks[0] * 100}%` }} />
                    ))}
                  </div>
                  <span className="activity-chart__date" aria-hidden="true">{label}</span>
                  <div className="activity-chart__tooltip" aria-hidden="true">
                    <strong>{range}</strong>
                    {values.map((value) => <span key={value}>{value}</span>)}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </figure>
      <details className="activity-chart__details">
        <summary>View exact counts <FiChevronDown aria-hidden="true" /></summary>
        <table className="activity-chart__table" aria-label="Record counts by date">
          <thead>
            <tr>
              <th scope="col">Date</th>
              {series.map(({ label }) => <th key={label} scope="col">{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {buckets.map(({ range, counts }) => (
              <tr key={range}>
                <th scope="row">{range}</th>
                {series.map(({ label }, index) => <td key={label}>{chartNumber.format(counts[index])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  )
}

function Breakdown({ records, categories, totalLabel, hasFilters }) {
  if (!records.length) return <ChartMessage message={hasFilters ? 'No records match these filters.' : 'No records have been recorded yet.'} />
  return (
    <>
      <p className="breakdown-chart__total"><span>{totalLabel}</span><strong>{chartNumber.format(records.length)}</strong></p>
      <ul className="breakdown-chart">
        {statusCounts(records, categories).filter(({ count }) => count > 0).map(({ label, tone, count }) => (
          <li key={label}>
            <div>
              <span>{label}</span>
              <span className="breakdown-chart__value"><strong>{chartNumber.format(count)}</strong> <span>{chartPercent.format(count / records.length)}</span></span>
            </div>
            <div className="breakdown-chart__track" aria-hidden="true">
              <span className={`chart-color--${tone}`} style={{ width: `${count / records.length * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}

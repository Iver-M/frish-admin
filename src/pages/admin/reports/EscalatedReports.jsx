import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FiDownload, FiRotateCcw } from 'react-icons/fi'
import SearchBar from '../../../components/SearchBar.jsx'
import { useAuth } from '../../../context/AuthContext.jsx'
import { getReports } from '../../../data/reports.js'
import { AUTHORITY_CASES_RUNTIME_ENABLED, AUTHORITY_RUNTIME_MESSAGE, isAuthorityCaseRefForUser } from '../../../services/authorityCasesBoundary.js'
import { subscribeMarketRecords } from '../../../services/firestoreService.js'
import AuthorityCases, { useAuthorityCaseRecords } from '../authority-cases/AuthorityCases.jsx'
import { Notice, ServiceAlert } from '../consumer-intake/ConsumerNotices.jsx'
import { downloadReportsCsv, filterLguCases, LGU_STATUSES, lguCaseRows, lguExportRow } from './lguReports.js'
import ReportQueue from './ReportQueue.jsx'
import { distinctDescription, groupQueue, lguQueueGroup } from './queueGroups.js'
import { useFilterParams } from './useFilterParams.js'

export default function EscalatedReports() {
  const [params] = useSearchParams()
  const view = params.get('view')
  const caseId = view === 'consumer-cases' && params.get('caseId')
  return (
    <div className="page reports-page market-workspace reports-page--market">
      {caseId
        ? <AuthorityCases embedded selectedCaseId={caseId} />
        : <EscalatedQueue defaultSource={view === 'consumer-cases' ? 'consumer' : view === 'inspector' ? 'inspector' : 'all'} />}
    </div>
  )
}

function EscalatedQueue({ defaultSource }) {
  const { user, isFirebaseEnabled } = useAuth()
  const [reports, setReports] = useState(() => isFirebaseEnabled ? [] : getReports())
  const [reportError, setReportError] = useState('')
  const [reportsLoading, setReportsLoading] = useState(isFirebaseEnabled)
  const defaults = useMemo(() => ({ search: '', source: defaultSource, status: 'all' }), [defaultSource])
  const [filters, setFilter, clearFilters] = useFilterParams(defaults)
  const { search: query, source, status } = filters
  const { records, loadState, error, failure, reload } = useAuthorityCaseRecords({ user, enabled: true })

  useEffect(() => {
    if (!isFirebaseEnabled) return undefined
    return subscribeMarketRecords('reports', user, (next) => {
      setReports(next)
      setReportError('')
      setReportsLoading(false)
    }, (loadError) => {
      setReports([])
      setReportError(loadError.message || 'Unable to load Inspector reports.')
      setReportsLoading(false)
    })
  }, [isFirebaseEnabled, user])

  const consumerCases = loadState === 'ready' && !error
    ? records.filter(record => isAuthorityCaseRefForUser(record.id, user))
    : []
  const rows = filterLguCases(lguCaseRows(reports, consumerCases, user), query, source, status)
  const waiting = source !== 'inspector' && AUTHORITY_CASES_RUNTIME_ENABLED && !error && loadState !== 'ready'
  const inspectorLoading = source !== 'consumer' && reportsLoading
  const loadingText = waiting
    ? (loadState === 'waiting' ? 'waiting for a connection to confirm Consumer cases' : 'loading Consumer cases…')
    : inspectorLoading ? 'loading Inspector reports…' : ''
  const hasFilters = Boolean(query || source !== defaultSource || status !== 'all')

  return <>
    <div className="page-header-row reports-page__header">
      <div>
        <h1>Escalated Reports</h1>
        <p className="page-header-row__subtitle">Inspector reports and Consumer cases forwarded to your market.</p>
      </div>
      <div className="reports-page__header-actions">
        <button className="btn btn-outline" disabled={!rows.length} title={rows.length ? undefined : 'No cases to export'} onClick={() => downloadReportsCsv(rows.map(lguExportRow))}>
          <FiDownload size={15} /> Export {rows.length} as CSV
        </button>
      </div>
    </div>

    <div className="toolbar workspace-toolbar reports-page__toolbar">
      <SearchBar value={query} onChange={value => setFilter('search', value)} placeholder="Search code, vendor, reason…" ariaLabel="Search escalated reports" />
      <select className="select-input" value={source} onChange={event => setFilter('source', event.target.value)} aria-label="Filter by source">
        <option value="all">All sources</option>
        <option value="inspector">Inspector and older Consumer reports</option>
        <option value="consumer">Consumer cases</option>
      </select>
      <select className="select-input" value={status} onChange={event => setFilter('status', event.target.value)} aria-label="Filter by report status">
        {LGU_STATUSES.map(filter => <option key={filter.value} value={filter.value}>{filter.label}</option>)}
      </select>
      {hasFilters && (
        <button className="btn btn-outline btn-sm" onClick={clearFilters}>
          <FiRotateCcw size={14} /> Clear
        </button>
      )}
    </div>

    {source !== 'consumer' && reportError && <p className="reports-error" role="alert">{reportError}</p>}
    {source !== 'inspector' && !AUTHORITY_CASES_RUNTIME_ENABLED && (
      <Notice title="Consumer Cases are disabled.">{AUTHORITY_RUNTIME_MESSAGE}</Notice>
    )}
    {source !== 'inspector' && failure && (
      <ServiceAlert failure={{ ...failure, message: `Consumer cases: ${failure.message}` }} onRetry={reload} />
    )}

    <ReportQueue
      title="Escalated report queue"
      count={rows.length}
      noun="report"
      loadingText={loadingText}
      loading={Boolean(loadingText)}
      groups={groupQueue(rows.map(queueRow), (row) => lguQueueGroup(row.status))}
      emptyText={hasFilters ? 'No escalated reports match these filters.' : 'No reports have been forwarded to your market yet.'}
      onClear={hasFilters ? clearFilters : undefined}
    />
  </>
}

function queueRow(row) {
  return {
    key: row.key,
    code: row.reference,
    chip: row.sourceLabel,
    title: row.title,
    status: row.status,
    statusLabel: row.status === 'forwarded-lgu' ? 'Awaiting LGU Action' : undefined,
    meta: [
      { label: 'Vendor', value: row.vendor },
      row.reason !== 'Not recorded' && { label: 'Reason', value: row.reason },
    ].filter(Boolean),
    description: distinctDescription(row.title, row.description),
    path: row.path,
    action: row.action,
  }
}

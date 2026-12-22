import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { FiDownload, FiRotateCcw } from 'react-icons/fi'
import QueueTabs from '../../../components/QueueTabs.jsx'
import SearchBar from '../../../components/SearchBar.jsx'
import StatusBadge from '../../../components/StatusBadge.jsx'
import { useAuth } from '../../../context/AuthContext.jsx'
import { getReports } from '../../../data/reports.js'
import { AUTHORITY_CASES_RUNTIME_ENABLED, AUTHORITY_RUNTIME_MESSAGE, isAuthorityCaseRefForUser } from '../../../services/authorityCasesBoundary.js'
import { subscribeMarketRecords } from '../../../services/firestoreService.js'
import { lguQueue, queueCounts, sortQueue, waitingLabel } from '../../../utils/reportWorkflow.js'
import AuthorityCases, { useAuthorityCaseRecords } from '../authority-cases/AuthorityCases.jsx'
import { downloadReportsCsv, filterLguCases, LGU_STATUSES, lguCaseRows, lguExportRow } from './lguReports.js'

export default function EscalatedReports() {
  const [params] = useSearchParams()
  const view = params.get('view')
  const caseId = view === 'consumer-cases' && params.get('caseId')
  return (
    <div className="page reports-page market-workspace reports-page--market">
      {caseId
        ? <AuthorityCases embedded selectedCaseId={caseId} />
        : <EscalatedQueue key={view} requestedSearch={params.get('search') || ''} requestedSource={view === 'consumer-cases' ? 'consumer' : view === 'inspector' ? 'inspector' : 'all'} />}
    </div>
  )
}

function EscalatedQueue({ requestedSearch, requestedSource }) {
  const { user, isFirebaseEnabled } = useAuth()
  const [reports, setReports] = useState(() => isFirebaseEnabled ? [] : getReports())
  const [reportError, setReportError] = useState('')
  const [reportsLoading, setReportsLoading] = useState(isFirebaseEnabled)
  const [query, setQuery] = useState(requestedSearch)
  const [source, setSource] = useState(requestedSource)
  const [status, setStatus] = useState('all')
  // A search from the top bar must look through every case.
  const [queue, setQueue] = useState(requestedSearch ? 'all' : 'action')
  const { records, loadState, error, reload } = useAuthorityCaseRecords({ user, enabled: true })

  useEffect(() => {
    setQuery(requestedSearch)
    if (requestedSearch) setQueue('all')
  }, [requestedSearch])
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
  const matches = filterLguCases(lguCaseRows(reports, consumerCases, user), query, source, status)
  const rows = sortQueue(matches.filter(row => queue === 'all' || lguQueue(row) === queue), lguQueue)
  const filtered = Boolean(query || source !== 'all' || status !== 'all')
  const waiting = source !== 'inspector' && AUTHORITY_CASES_RUNTIME_ENABLED && !error && loadState !== 'ready'
  const inspectorLoading = source !== 'consumer' && reportsLoading

  return <>
    <div className="page-header-row reports-page__header">
      <div>
        <h2>Escalated Reports</h2>
        <p className="page-header-row__subtitle">Review Inspector reports and Consumer cases forwarded to your market.</p>
      </div>
      <div className="reports-page__header-actions">
        <button className="btn btn-outline btn-sm" disabled={!rows.length} onClick={() => downloadReportsCsv(rows.map(lguExportRow))}><FiDownload size={14} /> Export cases</button>
      </div>
    </div>

    <div className="toolbar workspace-toolbar reports-page__toolbar">
      <SearchBar value={query} onChange={setQuery} placeholder="Search escalated cases…" />
      <select className="select-input" value={source} onChange={event => setSource(event.target.value)} aria-label="Filter by case source">
        <option value="all">All sources</option>
        <option value="inspector">Inspector and legacy reports</option>
        <option value="consumer">Consumer cases</option>
      </select>
      <select className="select-input" value={status} onChange={event => setStatus(event.target.value)} aria-label="Filter by report status">
        {LGU_STATUSES.map(filter => <option key={filter.value} value={filter.value}>{filter.label}</option>)}
      </select>
      {filtered && (
        <button className="btn btn-outline btn-sm" onClick={() => { setQuery(''); setSource('all'); setStatus('all') }}>
          <FiRotateCcw size={14} /> Clear
        </button>
      )}
    </div>

    {source !== 'consumer' && reportError && <p className="reports-error" role="alert">{reportError}</p>}
    {source !== 'inspector' && !AUTHORITY_CASES_RUNTIME_ENABLED && (
      <div className="intake-disclosure" role="status"><strong>Consumer Cases are disabled.</strong><span>{AUTHORITY_RUNTIME_MESSAGE}</span></div>
    )}
    {source !== 'inspector' && error && (
      <div className="intake-alert" role="alert">Consumer cases: {error} <button onClick={reload}>Retry</button></div>
    )}
    {waiting && <p role="status">{loadState === 'waiting' ? 'Waiting for a connection to confirm Consumer cases.' : 'Loading Consumer cases…'}</p>}
    {inspectorLoading && <p role="status">Loading Inspector reports…</p>}

    <QueueTabs value={queue} counts={queueCounts(matches, lguQueue)} onChange={setQueue} label="Escalated case queues" />
    <section className="bfar-report-board">
      <div className="bfar-report-board__heading">
        <h3>Escalated case queue</h3>
        <span>{rows.length} {rows.length === 1 ? 'case' : 'cases'}</span>
      </div>
      {rows.length ? <div className="bfar-report-board__list">
        {rows.map((row) => (
          <article className="bfar-report-card escalated-case" key={row.key}>
            <div className="bfar-report-card__top">
              <div><strong>{row.sourceLabel}</strong><span>{row.reference}</span></div>
              <StatusBadge status={row.status} label={row.status === 'forwarded-lgu' ? 'Awaiting LGU Action' : undefined} />
            </div>
            <h4>{row.title}</h4>
            <div className="bfar-report-card__facts">
              <span><b>Market</b>{row.market}</span>
              <span><b>Vendor or stall</b>{row.vendor}</span>
              <span><b>Reason</b>{row.reason}</span>
              {lguQueue(row) !== 'done' && waitingLabel(row) && <span><b>Last step</b><em className="queue-waiting">{waitingLabel(row)}</em></span>}
            </div>
            <footer>
              {row.description && <span>{row.description}</span>}
              <Link className={`btn btn-sm ${lguQueue(row) === 'action' ? 'btn-primary' : 'btn-outline'}`} to={row.path}>{row.action}</Link>
            </footer>
          </article>
        ))}
      </div> : !waiting && !inspectorLoading && (
        <div className="bfar-report-board__empty">{filtered ? 'No cases in this list match the selected filters.' : queue === 'action' ? 'Nothing needs your action right now.' : 'No cases in this list.'}</div>
      )}
    </section>
  </>
}

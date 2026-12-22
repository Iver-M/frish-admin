import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { FiBriefcase, FiDownload, FiFileText, FiInbox, FiRotateCcw } from 'react-icons/fi'
import SearchBar from '../../../components/SearchBar.jsx'
import StatusBadge from '../../../components/StatusBadge.jsx'
import { getReports } from '../../../data/reports.js'
import { useAuth } from '../../../context/AuthContext.jsx'
import { BfarBannerAction } from '../../../layout/AdminLayout.jsx'
import { subscribeInspectorProfiles, subscribeMarketRecords } from '../../../services/firestoreService.js'
import { getReportCode } from '../../../utils/reportCode.js'
import { isReportAssignable, normalizeReportRecord } from '../../../utils/reportRecord.js'
import { downloadAdminTablePdf, pdfDateStamp } from '../../../services/pdfExportService.js'
import ConsumerIntake from '../consumer-intake/ConsumerIntake.jsx'
import AuthorityCases from '../authority-cases/AuthorityCases.jsx'
import EscalatedReports from './EscalatedReports.jsx'
import QueueTabs from '../../../components/QueueTabs.jsx'
import { bfarBadgeStatus, QUEUES, queueCounts, reportQueue, sortQueue, waitingLabel } from '../../../utils/reportWorkflow.js'
import { statusLabel, timestampValue } from './lguReports.js'
import './Reports.css'

const LIVE_STATUSES = ['submitted', 'under-review', 'needs-revision', 'assigned', 'in progress', 'forwarded-lgu', 'under-lgu-action', 'resolved']
const BFAR_FILTERS = [{ value: 'all', label: 'All reports' }, ...LIVE_STATUSES.map((value) => ({ value, label: statusLabel(value) }))]
const BFAR_VIEWS = [
  { value: 'inspector', label: 'Inspector Reports', icon: FiFileText },
  { value: 'consumer-intake', label: 'Consumer Intake', icon: FiInbox },
  { value: 'consumer-cases', label: 'Consumer Cases', icon: FiBriefcase },
]

export default function Reports() {
  const { isBfarAdmin } = useAuth()
  return isBfarAdmin ? <BfarReports /> : <EscalatedReports />
}

function BfarReports() {
  const { user, isFirebaseEnabled } = useAuth()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [reports, setReports] = useState(() => (isFirebaseEnabled ? [] : getReports()))
  const [inspectors, setInspectors] = useState([])
  const [query, setQuery] = useState(() => searchParams.get('search') || '')
  const [statusFilter, setStatusFilter] = useState('all')
  // A search from the top bar must look through every report.
  const [queue, setQueue] = useState(() => (searchParams.get('search') ? 'all' : 'action'))
  const [loading, setLoading] = useState(isFirebaseEnabled)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [exporting, setExporting] = useState(false)
  const requestedView = searchParams.get('view')
  const activeView = BFAR_VIEWS.some(({ value }) => value === requestedView) ? requestedView : 'inspector'

  useEffect(() => {
    const search = searchParams.get('search') || ''
    setQuery(search)
    if (search) setQueue('all')
  }, [searchParams])

  useEffect(() => {
    if (!isFirebaseEnabled) return undefined
    setLoading(true)
    setLoadError('')
    return subscribeMarketRecords(
      'reports',
      user,
      (records) => { setReports(records); setLoading(false) },
      (firebaseError) => { setLoadError(firebaseError.message || 'Unable to load reports.'); setLoading(false) },
    )
  }, [isFirebaseEnabled, user])

  useEffect(() => {
    if (!isFirebaseEnabled) {
      setInspectors([])
      return undefined
    }
    return subscribeInspectorProfiles(setInspectors, () => setInspectors([]))
  }, [isFirebaseEnabled])

  const inspectorNames = useMemo(() => new Map(inspectors.map((inspector) => [
    inspector.id,
    inspector.name || inspector.displayName || inspector.email || 'Inspector',
  ])), [inspectors])
  const displayReports = useMemo(() => sortQueue(
    reports.map((record) => withInspectorIdentity(normalizeReportRecord(record), inspectorNames)),
    reportQueue,
  ),
  [inspectorNames, reports])
  const matchingReports = useMemo(() => displayReports.filter((report) => {
    const searchValue = [
      report.id,
      getReportCode(report),
      report.title,
      report.vendorName,
      report.stallNumber,
      report.assignedMarket,
      report.assignedInspectorName,
      report.assessment?.fishType,
    ].join(' ').toLowerCase()
    return searchValue.includes(query.trim().toLowerCase())
      && (statusFilter === 'all' || report.status === statusFilter)
  }), [displayReports, query, statusFilter])
  const counts = useMemo(() => queueCounts(matchingReports, reportQueue), [matchingReports])
  const filteredReports = useMemo(() => matchingReports.filter((report) => queue === 'all' || reportQueue(report) === queue), [matchingReports, queue])

  async function handleExport() {
    if (!filteredReports.length || exporting) return
    setExporting(true)
    setError('')
    try {
      await downloadAdminTablePdf({
        filename: `frish-inspector-reports-${pdfDateStamp()}.pdf`,
        title: 'Inspector Report Register',
        subtitle: 'BFAR-NCR review and escalation records',
        generatedBy: user?.name || user?.displayName || user?.email || 'BFAR-NCR Administrator',
        filters: [
          { label: 'Search', value: query || 'All records' },
          { label: 'Queue', value: QUEUES.find(({ value }) => value === queue).label },
          { label: 'Status', value: statusFilter === 'all' ? 'All statuses' : statusLabel(statusFilter) },
        ],
        summary: [
          { label: 'Exported records', value: String(filteredReports.length) },
          { label: 'Submitted', value: String(filteredReports.filter((report) => report.status === 'submitted').length) },
          { label: 'Active cases', value: String(filteredReports.filter((report) => !['resolved'].includes(report.status)).length) },
          { label: 'Resolved', value: String(filteredReports.filter((report) => report.status === 'resolved').length) },
        ],
        columns: [
          { key: 'code', header: 'Report code', width: 26 },
          { key: 'title', header: 'Report title', width: 39 },
          { key: 'vendor', header: 'Vendor', width: 34 },
          { key: 'market', header: 'Market', width: 36 },
          { key: 'source', header: 'Source', width: 22 },
          { key: 'inspector', header: 'Inspector', width: 36 },
          { key: 'status', header: 'Status', width: 27 },
          { key: 'submitted', header: 'Submitted' },
        ],
        rows: filteredReports.map((report) => ({
          code: getReportCode(report),
          title: report.title,
          vendor: report.vendorName,
          market: report.assignedMarket,
          source: statusLabel(report.sourceType || 'inspector'),
          inspector: report.assignedInspectorName || report.createdBy?.name || 'Not assigned',
          status: statusLabel(report.status),
          submitted: formatTimestamp(report.createdAt),
        })),
      })
    } catch (pdfError) {
      console.error(pdfError)
      setError('The report PDF could not be prepared. Please try again.')
    } finally {
      setExporting(false)
    }
  }

  function changeView(view) {
    navigate(`/reports?view=${view}`)
  }

  function clearFilters() {
    setQuery('')
    setStatusFilter('all')
    if (searchParams.has('search')) {
      const next = new URLSearchParams(searchParams)
      next.delete('search')
      setSearchParams(next, { replace: true })
    }
  }

  const isInspectorView = activeView === 'inspector'
  const hasFilters = Boolean(query.trim() || statusFilter !== 'all')
  const viewCopy = activeView === 'consumer-intake'
    ? {
        kicker: 'CONSUMER INTAKE',
        title: 'Review public concerns',
        subtitle: 'Screen privacy-safe Consumer concerns and explicitly accept valid submissions into the authority workflow.',
      }
    : activeView === 'consumer-cases'
      ? {
          kicker: 'CONSUMER CASE MANAGEMENT',
          title: 'Accepted Consumer cases',
          subtitle: 'Track concerns accepted by BFAR through Inspector validation and LGU resolution.',
        }
      : {
          kicker: 'INSPECTOR REPORTS',
          title: 'BFAR report review',
          subtitle: 'Review reports submitted directly by authorized Inspectors and manage the official escalation workflow.',
        }

  return (
    <div className="page reports-page">
      <BfarBannerAction>
        <div className="reports-banner-actions">
          {isInspectorView && <button className="btn btn-outline" onClick={handleExport} disabled={loading || Boolean(loadError) || exporting || filteredReports.length === 0}><FiDownload size={15} /> {exporting ? 'Preparing PDF...' : 'Download PDF'}</button>}
          {isInspectorView && <button className="btn btn-primary" onClick={() => { setStatusFilter('submitted'); setQueue('action') }}>Review submitted reports</button>}
        </div>
      </BfarBannerAction>

      <div className="page-header-row reports-page__header">
        <div>
          <p className="workspace-kicker">{viewCopy.kicker}</p>
          <h2>{viewCopy.title}</h2>
          <p className="page-header-row__subtitle">{viewCopy.subtitle}</p>
        </div>
        <div className="reports-page__header-actions">
          {isFirebaseEnabled && isInspectorView && <span className="reports-live-indicator"><i /> Live Firebase data</span>}
        </div>
      </div>

      <nav className="report-module-tabs" aria-label="Report management views">
        {BFAR_VIEWS.map(({ value, label, icon: Icon }) => (
          <button key={value} type="button" className={activeView === value ? 'report-module-tab report-module-tab--active' : 'report-module-tab'} onClick={() => changeView(value)} aria-current={activeView === value ? 'page' : undefined}>
            <Icon size={16} /> {label}
          </button>
        ))}
      </nav>

      {isInspectorView && <>
        <div className="toolbar workspace-toolbar reports-page__toolbar">
          <SearchBar value={query} onChange={setQuery} placeholder="Search code, vendor, market, species, or inspector..." />
          <select className="select-input" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter by report status">
            {BFAR_FILTERS.map((filter) => <option key={filter.value} value={filter.value}>{filter.label}</option>)}
          </select>
          {hasFilters && (
            <button className="btn btn-outline btn-sm" onClick={clearFilters}>
              <FiRotateCcw size={14} /> Clear filters
            </button>
          )}
        </div>

        {error && <p className="reports-error" role="alert">{error}</p>}
        <QueueTabs value={queue} counts={counts} onChange={setQueue} label="Inspector report queues" />
        <ReportBoard
          reports={filteredReports}
          isLive={isFirebaseEnabled}
          loading={loading}
          loadError={loadError}
          queue={queue}
          onClear={hasFilters ? clearFilters : undefined}
          onOpen={(report) => navigate(`/reports/${report.id}`)}
        />
      </>}
      {activeView === 'consumer-intake' && <ConsumerIntake embedded selectedReportId={searchParams.get('reportId') || ''} />}
      {activeView === 'consumer-cases' && <AuthorityCases embedded selectedCaseId={searchParams.get('caseId') || ''} />}
    </div>
  )
}

function ReportBoard({ reports, isLive, loading, loadError, queue, onClear, onOpen }) {
  return (
    <section className="bfar-report-board">
      <div className="bfar-report-board__heading">
        <div>
          <h3>{isLive ? 'Submitted report queue' : 'Report review queue'}</h3>
          <p>{isLive ? 'Inspector reports are reviewed directly. Use Consumer Intake for public concerns that require explicit BFAR acceptance.' : 'Sample records are shown until Firebase data is enabled.'}</p>
        </div>
        {!loading && !loadError && <span>{reports.length} {reports.length === 1 ? 'report' : 'reports'}</span>}
      </div>
      {loading ? <p className="bfar-report-board__empty" role="status">Loading reports…</p> : loadError ? (
        <p className="bfar-report-board__empty" role="alert">{loadError}</p>
      ) : reports.length ? (
        <div className="bfar-report-board__list">
          {reports.map((report) => {
            const assignable = isReportAssignable(report)
            return (
              <article className="bfar-report-card" key={report.id}>
                <div className="bfar-report-card__top">
                  <div><strong>{getReportCode(report)}</strong><span>{report.assignedMarket}</span></div>
                  <StatusBadge status={bfarBadgeStatus(report)} />
                </div>
                <h4>{report.title}</h4>
                <div className="bfar-report-card__facts">
                  <span><b>Vendor</b>{report.vendorName}</span>
                  <span>
                    <b>{assignable ? 'Assigned inspector' : 'Submitted by'}</b>
                    {assignable ? report.assignedInspectorName || 'Awaiting BFAR review' : report.createdBy?.name || report.createdBy?.email || 'Inspector'}
                  </span>
                  <span><b>Submitted</b>{formatTimestamp(report.createdAt)}</span>
                  {reportQueue(report) !== 'done' && waitingLabel(report) && <span><b>Last step</b><em className="queue-waiting">{waitingLabel(report)}</em></span>}
                </div>
                <footer>
                  <span>{report.description}</span>
                  <button className="btn btn-sm btn-outline" onClick={() => onOpen(report)}>
                    {isLive && assignable && !report.assignedInspectorId ? 'Review & assign' : 'Review report'}
                  </button>
                </footer>
              </article>
            )
          })}
        </div>
      ) : (
        <div className="bfar-report-board__empty">
          <p role="status">{onClear ? 'No reports match these filters.' : queue === 'action' ? 'Nothing needs your action right now.' : 'No reports in this list.'}</p>
          {onClear && <button type="button" className="btn btn-outline btn-sm" onClick={onClear}>Clear filters</button>}
        </div>
      )}
    </section>
  )
}

function withInspectorIdentity(report, inspectorNames) {
  const creator = report.createdBy && typeof report.createdBy === 'object' ? report.createdBy : {}
  const name = creator.name || inspectorNames.get(creator.uid)
  return name ? { ...report, createdBy: { ...creator, name } } : report
}

function formatTimestamp(value) {
  const timestamp = timestampValue(value)
  return timestamp
    ? new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(timestamp))
    : 'Not recorded'
}

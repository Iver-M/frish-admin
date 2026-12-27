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
import ConsumerIntake from '../consumer-intake/ConsumerIntake.jsx'
import AuthorityCases from '../authority-cases/AuthorityCases.jsx'
import EscalatedReports from './EscalatedReports.jsx'
import { downloadReportsCsv, statusLabel, timestampValue } from './lguReports.js'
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
  const [searchParams] = useSearchParams()
  const [reports, setReports] = useState(() => (isFirebaseEnabled ? [] : getReports()))
  const [inspectors, setInspectors] = useState([])
  const [query, setQuery] = useState(() => searchParams.get('search') || '')
  const [statusFilter, setStatusFilter] = useState('all')
  const [error, setError] = useState('')
  const requestedView = searchParams.get('view')
  const activeView = BFAR_VIEWS.some(({ value }) => value === requestedView) ? requestedView : 'inspector'

  useEffect(() => {
    setQuery(searchParams.get('search') || '')
  }, [searchParams])

  useEffect(() => {
    if (!isFirebaseEnabled) return undefined
    return subscribeMarketRecords(
      'reports',
      user,
      setReports,
      (firebaseError) => setError(firebaseError.message || 'Unable to load reports.'),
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
  const displayReports = useMemo(() => reports
    .map((record) => withInspectorIdentity(normalizeReportRecord(record), inspectorNames))
    .sort((a, b) => timestampValue(b.updatedAt || b.createdAt) - timestampValue(a.updatedAt || a.createdAt)),
  [inspectorNames, reports])
  const filteredReports = useMemo(() => displayReports.filter((report) => {
    const searchValue = [
      report.id,
      getReportCode(report),
      report.reportCode,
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

  function handleExport() {
    const rows = filteredReports.map((report) => [
      getReportCode(report),
      report.title,
      report.vendorName,
      report.assignedMarket,
      report.sourceType,
      report.assignedInspectorName,
      statusLabel(report.status),
      formatTimestamp(report.createdAt),
    ])
    downloadReportsCsv(rows)
  }

  function changeView(view) {
    navigate(`/reports?view=${view}`)
  }

  const isInspectorView = activeView === 'inspector'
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
          {isInspectorView && <button className="btn btn-outline" onClick={handleExport} disabled={filteredReports.length === 0}><FiDownload size={15} /> Export records</button>}
          {isInspectorView && <button className="btn btn-primary" onClick={() => setStatusFilter('submitted')}>Review submitted reports</button>}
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
          {(query || statusFilter !== 'all') && (
            <button className="btn btn-outline btn-sm" onClick={() => { setQuery(''); setStatusFilter('all') }}>
              <FiRotateCcw size={14} /> Clear
            </button>
          )}
        </div>

        {error && <p className="reports-error" role="alert">{error}</p>}
        <ReportBoard
          reports={filteredReports}
          isLive={isFirebaseEnabled}
          onOpen={(report) => navigate(`/reports/${report.id}`)}
        />
      </>}
      {activeView === 'consumer-intake' && <ConsumerIntake embedded selectedReportId={searchParams.get('reportId') || ''} />}
      {activeView === 'consumer-cases' && <AuthorityCases embedded selectedCaseId={searchParams.get('caseId') || ''} />}
    </div>
  )
}

function ReportBoard({ reports, isLive, onOpen }) {
  return (
    <section className="bfar-report-board">
      <div className="bfar-report-board__heading">
        <div>
          <h3>{isLive ? 'Submitted report queue' : 'Report review queue'}</h3>
          <p>{isLive ? 'Inspector reports are reviewed directly. Use Consumer Intake for public concerns that require explicit BFAR acceptance.' : 'Sample records are shown until Firebase data is enabled.'}</p>
        </div>
        <span>{reports.length} reports</span>
      </div>
      {reports.length ? (
        <div className="bfar-report-board__list">
          {reports.map((report) => {
            const assignable = isReportAssignable(report)
            return (
              <article className="bfar-report-card" key={report.id}>
                <div className="bfar-report-card__top">
                  <div><strong>{getReportCode(report)}</strong><span>{report.assignedMarket}</span></div>
                  <StatusBadge status={report.status} />
                </div>
                <h4>{report.title}</h4>
                <div className="bfar-report-card__facts">
                  <span><b>Vendor</b>{report.vendorName}</span>
                  <span>
                    <b>{assignable ? 'Assigned inspector' : 'Submitted by'}</b>
                    {assignable ? report.assignedInspectorName || 'Awaiting BFAR review' : report.createdBy?.name || report.createdBy?.email || 'Inspector'}
                  </span>
                  <span><b>Submitted</b>{formatTimestamp(report.createdAt)}</span>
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
      ) : <div className="bfar-report-board__empty">No reports match the selected filters.</div>}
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

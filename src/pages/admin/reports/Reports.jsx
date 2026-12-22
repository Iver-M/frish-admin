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
import { AUTHORITY_CASES_RUNTIME_ENABLED } from '../../../services/authorityCasesBoundary.js'
import { downloadAdminTablePdf, pdfDateStamp } from '../../../services/pdfExportService.js'
import ConsumerIntake from '../consumer-intake/ConsumerIntake.jsx'
import AuthorityCases from '../authority-cases/AuthorityCases.jsx'
import './Reports.css'

const LIVE_STATUSES = ['submitted', 'under-review', 'needs-revision', 'assigned', 'in progress', 'forwarded-lgu', 'under-lgu-action', 'resolved']
const BFAR_FILTERS = [{ value: 'all', label: 'All reports' }, ...LIVE_STATUSES.map((value) => ({ value, label: statusLabel(value) }))]
const LGU_FILTERS = [
  { value: 'all', label: 'All escalated cases' },
  { value: 'forwarded-lgu', label: 'Awaiting LGU action' },
  { value: 'under-lgu-action', label: 'Under LGU action' },
  { value: 'resolved', label: 'Resolved' },
]

export default function Reports() {
  const { user, isBfarAdmin, isFirebaseEnabled } = useAuth()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [reports, setReports] = useState(() => (isFirebaseEnabled ? [] : getReports()))
  const [inspectors, setInspectors] = useState([])
  const [query, setQuery] = useState(() => searchParams.get('search') || '')
  const [statusFilter, setStatusFilter] = useState('all')
  const [loading, setLoading] = useState(isFirebaseEnabled)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [exporting, setExporting] = useState(false)
  const requestedView = searchParams.get('view')
  const availableViews = useMemo(() => {
    const views = [{ value: 'inspector', label: isBfarAdmin ? 'Inspector Reports' : 'Inspector Escalations', icon: FiFileText }]
    if (AUTHORITY_CASES_RUNTIME_ENABLED && isBfarAdmin) views.push({ value: 'consumer-intake', label: 'Consumer Intake', icon: FiInbox })
    if (AUTHORITY_CASES_RUNTIME_ENABLED) views.push({ value: 'consumer-cases', label: 'Consumer Cases', icon: FiBriefcase })
    return views
  }, [isBfarAdmin])
  const activeView = availableViews.some(({ value }) => value === requestedView) ? requestedView : 'inspector'

  useEffect(() => {
    setQuery(searchParams.get('search') || '')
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
    if (!isFirebaseEnabled || !isBfarAdmin) {
      setInspectors([])
      return undefined
    }
    return subscribeInspectorProfiles(setInspectors, () => setInspectors([]))
  }, [isBfarAdmin, isFirebaseEnabled])

  const inspectorNames = useMemo(() => new Map(inspectors.map((inspector) => [
    inspector.id,
    inspector.name || inspector.displayName || inspector.email || 'Inspector',
  ])), [inspectors])
  const displayReports = useMemo(() => reports
    .map((record) => withInspectorIdentity(normalizeReportRecord(record), inspectorNames))
    .filter((report) => isBfarAdmin || ['forwarded-lgu', 'under-lgu-action', 'resolved'].includes(report.status))
    .sort((a, b) => timestampValue(b.updatedAt || b.createdAt) - timestampValue(a.updatedAt || a.createdAt)),
  [inspectorNames, isBfarAdmin, reports])
  const filters = isBfarAdmin ? BFAR_FILTERS : LGU_FILTERS
  const filteredReports = useMemo(() => displayReports.filter((report) => {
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

  async function handleExport() {
    if (!filteredReports.length || exporting) return
    setExporting(true)
    setError('')
    const reportType = isBfarAdmin ? 'Inspector Report Register' : 'LGU Escalated Case Register'
    try {
      await downloadAdminTablePdf({
        filename: `frish-${isBfarAdmin ? 'inspector-reports' : 'lgu-escalated-cases'}-${pdfDateStamp()}.pdf`,
        title: reportType,
        subtitle: isBfarAdmin ? 'BFAR-NCR review and escalation records' : 'Cases forwarded to Pasig Public Market',
        generatedBy: user?.name || user?.displayName || user?.email || (isBfarAdmin ? 'BFAR-NCR Administrator' : 'Pasig LGU Administrator'),
        filters: [
          { label: 'Search', value: query || 'All records' },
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
          kicker: isBfarAdmin ? 'CONSUMER CASE MANAGEMENT' : 'LGU CONSUMER CASES',
          title: isBfarAdmin ? 'Accepted Consumer cases' : 'Consumer cases forwarded by BFAR-NCR',
          subtitle: isBfarAdmin
            ? 'Track concerns accepted by BFAR through Inspector validation and LGU resolution.'
            : 'Review Consumer-originated cases that BFAR-NCR formally forwarded to Pasig Public Market.',
        }
      : {
          kicker: isBfarAdmin ? 'INSPECTOR REPORTS' : 'LGU CASE MANAGEMENT',
          title: isBfarAdmin ? 'BFAR report review' : 'Inspector reports forwarded by BFAR-NCR',
          subtitle: isBfarAdmin
            ? 'Review reports submitted directly by authorized Inspectors and manage the official escalation workflow.'
            : 'Review Inspector-originated cases formally escalated to Pasig Public Market and return the LGU decision to BFAR-NCR.',
        }

  return (
    <div className={`page reports-page ${!isBfarAdmin ? 'market-workspace reports-page--market' : ''}`}>
      {isBfarAdmin && (
        <BfarBannerAction>
          <div className="reports-banner-actions">
            {isInspectorView && <button className="btn btn-outline" onClick={handleExport} disabled={loading || Boolean(loadError) || exporting || filteredReports.length === 0}><FiDownload size={15} /> {exporting ? 'Preparing PDF...' : 'Download PDF'}</button>}
            {isInspectorView && <button className="btn btn-primary" onClick={() => setStatusFilter('submitted')}>Review submitted reports</button>}
          </div>
        </BfarBannerAction>
      )}

      <div className="page-header-row reports-page__header">
        <div>
          <p className="workspace-kicker">{viewCopy.kicker}</p>
          <h2>{viewCopy.title}</h2>
          <p className="page-header-row__subtitle">{viewCopy.subtitle}</p>
        </div>
        <div className="reports-page__header-actions">
          {isFirebaseEnabled && <span className="reports-live-indicator"><i /> Live Firebase data</span>}
          {!isBfarAdmin && isInspectorView && <button className="btn btn-outline btn-sm" onClick={handleExport} disabled={loading || Boolean(loadError) || exporting || filteredReports.length === 0}><FiDownload size={14} /> {exporting ? 'Preparing PDF...' : 'Download PDF'}</button>}
        </div>
      </div>

      <nav className="report-module-tabs" aria-label="Report management views">
        {availableViews.map(({ value, label, icon: Icon }) => (
          <button key={value} type="button" className={activeView === value ? 'report-module-tab report-module-tab--active' : 'report-module-tab'} onClick={() => changeView(value)} aria-current={activeView === value ? 'page' : undefined}>
            <Icon size={16} /> {label}
          </button>
        ))}
      </nav>

      {isInspectorView && <>
        <div className="toolbar workspace-toolbar reports-page__toolbar">
          <SearchBar value={query} onChange={setQuery} placeholder={isBfarAdmin ? 'Search code, vendor, market, species, or inspector...' : 'Search report code, vendor, species, or inspector...'} />
          <select className="select-input" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter by report status">
            {filters.map((filter) => <option key={filter.value} value={filter.value}>{filter.label}</option>)}
          </select>
          {hasFilters && (
            <button className="btn btn-outline btn-sm" onClick={clearFilters}>
              <FiRotateCcw size={14} /> Clear filters
            </button>
          )}
        </div>

        {error && <p className="reports-error" role="alert">{error}</p>}
        <ReportBoard
          reports={filteredReports}
          isLive={isFirebaseEnabled}
          isBfarAdmin={isBfarAdmin}
          loading={loading}
          loadError={loadError}
          onClear={hasFilters ? clearFilters : undefined}
          onOpen={(report) => navigate(`/reports/${report.id}`)}
        />
      </>}
      {activeView === 'consumer-intake' && <ConsumerIntake embedded selectedReportId={searchParams.get('reportId') || ''} />}
      {activeView === 'consumer-cases' && <AuthorityCases embedded selectedCaseId={searchParams.get('caseId') || ''} />}
    </div>
  )
}

function ReportBoard({ reports, isLive, isBfarAdmin, loading, loadError, onClear, onOpen }) {
  return (
    <section className="bfar-report-board">
      <div className="bfar-report-board__heading">
        <div>
          <h3>{isBfarAdmin ? (isLive ? 'Submitted report queue' : 'Report review queue') : 'Escalated case queue'}</h3>
          <p>{isBfarAdmin ? (isLive ? 'Inspector reports are reviewed directly. Use Consumer Intake for public concerns that require explicit BFAR acceptance.' : 'Sample records are shown until Firebase data is enabled.') : 'Awaiting-action cases require an LGU decision. Resolved cases remain available as read-only records.'}</p>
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
                  <StatusBadge status={report.status} label={!isBfarAdmin && report.status === 'forwarded-lgu' ? 'Awaiting LGU Action' : undefined} />
                </div>
                <h4>{report.title}</h4>
                <div className="bfar-report-card__facts">
                  <span><b>Vendor</b>{report.vendorName}</span>
                  <span>
                    <b>{isBfarAdmin ? (assignable ? 'Assigned inspector' : 'Submitted by') : 'Forwarded by'}</b>
                    {isBfarAdmin ? (assignable ? report.assignedInspectorName || 'Awaiting BFAR review' : report.createdBy?.name || report.createdBy?.email || 'Inspector') : 'BFAR-NCR'}
                  </span>
                  <span><b>Submitted</b>{formatTimestamp(report.createdAt)}</span>
                </div>
                <footer>
                  <span>{report.description}</span>
                  <button className={`btn btn-sm ${!isBfarAdmin && report.status === 'forwarded-lgu' ? 'btn-primary' : 'btn-outline'}`} onClick={() => onOpen(report)}>
                    {isBfarAdmin ? (isLive && assignable && !report.assignedInspectorId ? 'Review & assign' : 'Review report') : report.status === 'resolved' ? 'View decision' : 'Review & decide'}
                  </button>
                </footer>
              </article>
            )
          })}
        </div>
      ) : (
        <div className="bfar-report-board__empty">
          <p role="status">{onClear ? 'No reports match these filters.' : isBfarAdmin ? 'No reports have been submitted yet.' : 'No reports have been forwarded to this market yet.'}</p>
          {onClear && <button type="button" className="btn btn-outline btn-sm" onClick={onClear}>Clear filters</button>}
        </div>
      )}
    </section>
  )
}

function timestampValue(value) {
  return value?.toMillis?.() || (typeof value === 'string' ? Date.parse(value) || 0 : 0)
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

function statusLabel(status) {
  return status.replace(/[-_]/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { FiBriefcase, FiDownload, FiFileText, FiInbox, FiRotateCcw } from 'react-icons/fi'
import SearchBar from '../../../components/SearchBar.jsx'
import { getReports } from '../../../data/reports.js'
import { useAuth } from '../../../context/AuthContext.jsx'
import { BfarBannerAction } from '../../../layout/AdminLayout.jsx'
import { subscribeInspectorProfiles, subscribeMarketRecords } from '../../../services/firestoreService.js'
import { getReportCode } from '../../../utils/reportCode.js'
import { isReportAssignable, normalizeReportRecord } from '../../../utils/reportRecord.js'
import ConsumerIntake from '../consumer-intake/ConsumerIntake.jsx'
import AuthorityCases from '../authority-cases/AuthorityCases.jsx'
import EscalatedReports from './EscalatedReports.jsx'
import ReportQueue from './ReportQueue.jsx'
import { downloadReportsCsv, statusLabel, timestampValue } from './lguReports.js'
import { bfarQueueGroup, distinctDescription, groupQueue } from './queueGroups.js'
import { useFilterParams } from './useFilterParams.js'
import './Reports.css'

const LIVE_STATUSES = ['submitted', 'under-review', 'needs-revision', 'assigned', 'in progress', 'forwarded-lgu', 'under-lgu-action', 'resolved']
const BFAR_FILTERS = [{ value: 'all', label: 'All statuses' }, ...LIVE_STATUSES.map((value) => ({ value, label: statusLabel(value) }))]
const BFAR_VIEWS = [
  { value: 'inspector', label: 'Inspector Reports', short: 'Inspector', icon: FiFileText, description: 'Reports submitted directly by authorized Inspectors.' },
  { value: 'consumer-intake', label: 'Consumer Intake', short: 'Intake', icon: FiInbox, description: 'Public concerns waiting for BFAR to accept or reject them.' },
  { value: 'consumer-cases', label: 'Consumer Cases', short: 'Cases', icon: FiBriefcase, description: 'Accepted concerns moving through Inspector validation and LGU resolution.' },
]
const FILTER_DEFAULTS = { search: '', status: 'all' }

export default function Reports() {
  const { isBfarAdmin } = useAuth()
  return isBfarAdmin ? <BfarReports /> : <EscalatedReports />
}

function BfarReports() {
  const { user, isFirebaseEnabled } = useAuth()
  const [searchParams] = useSearchParams()
  const [reports, setReports] = useState(() => (isFirebaseEnabled ? [] : getReports()))
  const [inspectors, setInspectors] = useState([])
  const [filters, setFilter, clearFilters] = useFilterParams(FILTER_DEFAULTS)
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(!isFirebaseEnabled)
  const requestedView = searchParams.get('view')
  const activeView = BFAR_VIEWS.find(({ value }) => value === requestedView) || BFAR_VIEWS[0]
  const query = filters.search
  const statusFilter = filters.status

  useEffect(() => {
    if (!isFirebaseEnabled) return undefined
    return subscribeMarketRecords(
      'reports',
      user,
      (next) => {
        setReports(next)
        setError('')
        setLoaded(true)
      },
      (firebaseError) => {
        setError(firebaseError.message || 'Unable to load reports.')
        setLoaded(true)
      },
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

  const isInspectorView = activeView.value === 'inspector'
  const hasFilters = Boolean(query || statusFilter !== 'all')

  return (
    <div className="page reports-page">
      <BfarBannerAction>
        {isInspectorView && (
          <div className="reports-banner-actions">
            <button className="btn btn-outline" onClick={handleExport} disabled={filteredReports.length === 0} title={filteredReports.length ? undefined : 'No reports to export'}>
              <FiDownload size={15} /> Export {filteredReports.length} as CSV
            </button>
            <button className="btn btn-primary" onClick={() => setFilter('status', 'submitted')} aria-pressed={statusFilter === 'submitted'}>
              Review submitted reports
            </button>
          </div>
        )}
      </BfarBannerAction>

      <div className="report-modules">
        <ModuleTabs views={BFAR_VIEWS} active={activeView.value} />
        <p className="report-modules__description">{activeView.description}</p>
      </div>

      {isInspectorView && <>
        <div className="toolbar workspace-toolbar reports-page__toolbar">
          <SearchBar value={query} onChange={(value) => setFilter('search', value)} placeholder="Search code, vendor, species…" ariaLabel="Search Inspector reports" />
          <select className="select-input" value={statusFilter} onChange={(event) => setFilter('status', event.target.value)} aria-label="Filter by report status">
            {BFAR_FILTERS.map((filter) => <option key={filter.value} value={filter.value}>{filter.label}</option>)}
          </select>
          {hasFilters && (
            <button className="btn btn-outline btn-sm" onClick={clearFilters}>
              <FiRotateCcw size={14} /> Clear
            </button>
          )}
        </div>

        {error && <p className="reports-error" role="alert">{error}</p>}
        <ReportQueue
          title="Inspector report queue"
          count={filteredReports.length}
          noun="report"
          tag={isFirebaseEnabled
            ? <span className="report-queue__tag report-queue__tag--live"><i aria-hidden="true" /> Live</span>
            : <span className="report-queue__tag">Sample data</span>}
          loading={!loaded}
          loadingText={loaded ? '' : 'loading reports…'}
          groups={groupQueue(bfarRows(filteredReports, isFirebaseEnabled), (row) => bfarQueueGroup(row.status))}
          emptyText={error ? 'Reports could not be loaded. Check your connection and reload the page.' : emptyMessage(query, statusFilter)}
          onClear={hasFilters ? clearFilters : undefined}
        />
      </>}
      {activeView.value === 'consumer-intake' && <ConsumerIntake embedded selectedReportId={searchParams.get('reportId') || ''} />}
      {activeView.value === 'consumer-cases' && <AuthorityCases embedded selectedCaseId={searchParams.get('caseId') || ''} />}
    </div>
  )
}

function ModuleTabs({ views, active }) {
  const listRef = useRef(null)
  const [indicator, setIndicator] = useState(null)

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return undefined
    const measure = () => {
      const tab = list.querySelector('[aria-current="page"]')
      if (tab) setIndicator({ left: tab.offsetLeft, width: tab.offsetWidth })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(list)
    return () => observer.disconnect()
  }, [active])

  return (
    <nav className="report-module-tabs" aria-label="Report management views" ref={listRef}>
      {indicator && (
        <span
          className="report-module-tabs__indicator"
          aria-hidden="true"
          style={{ width: indicator.width, transform: `translateX(${indicator.left}px)` }}
        />
      )}
      {views.map(({ value, label, short, icon: Icon }) => (
        <Link
          key={value}
          to={`/reports?view=${value}`}
          className={active === value ? 'report-module-tab report-module-tab--active' : 'report-module-tab'}
          aria-label={label}
          aria-current={active === value ? 'page' : undefined}
        >
          <Icon size={16} aria-hidden="true" />
          <span className="report-module-tab__label">{label}</span>
          <span className="report-module-tab__short" aria-hidden="true">{short}</span>
        </Link>
      ))}
    </nav>
  )
}

function bfarRows(reports, isLive) {
  const showMarket = new Set(reports.map((report) => report.assignedMarket)).size > 1
  return reports.map((report) => {
    const assignable = isReportAssignable(report)
    const person = assignable
      ? { label: 'Inspector', value: report.assignedInspectorName || 'Awaiting BFAR review' }
      : { label: 'Submitted by', value: report.createdBy?.name || report.createdBy?.email || 'Inspector' }
    return {
      key: report.id,
      code: getReportCode(report),
      title: report.title,
      status: report.status,
      meta: [
        { label: 'Vendor', value: report.vendorName },
        person,
        showMarket && { label: 'Market', value: report.assignedMarket },
        { label: 'Submitted', value: formatTimestamp(report.createdAt) },
      ].filter(Boolean),
      description: distinctDescription(report.title, report.description),
      path: `/reports/${report.id}`,
      action: isLive && assignable && !report.assignedInspectorId ? 'Review & assign' : 'Review report',
    }
  })
}

function emptyMessage(query, status) {
  const parts = [query.trim() && `“${query.trim()}”`, status !== 'all' && `in ${statusLabel(status)}`].filter(Boolean)
  return parts.length ? `No reports match ${parts.join(' ')}.` : 'No Inspector reports yet.'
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

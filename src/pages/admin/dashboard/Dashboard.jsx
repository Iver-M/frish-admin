import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  FiActivity,
  FiArrowDown,
  FiArrowRight,
  FiAlertTriangle,
  FiCheckCircle,
  FiClock,
  FiFileText,
  FiInbox,
  FiMapPin,
  FiUsers,
} from 'react-icons/fi'
import LoadingSkeleton from '../../../components/LoadingSkeleton.jsx'
import StatCard from '../../../components/StatCard.jsx'
import StatusBadge from '../../../components/StatusBadge.jsx'
import { getAssessments } from '../../../data/assessments.js'
import { getInspectors } from '../../../data/inspectors.js'
import { getReports } from '../../../data/reports.js'
import { useAuth } from '../../../context/AuthContext.jsx'
import { BfarBannerAction } from '../../../layout/AdminLayout.jsx'
import { subscribeInspectorProfiles, subscribeMarketRecords } from '../../../services/firestoreService.js'
import {
  AUTHORITY_CASES_RUNTIME_ENABLED,
  authorityErrorMessage,
  listPendingConsumerConcerns,
  subscribeAuthorityCases,
} from '../../../services/authorityCasesBoundary.js'
import { getReportCode } from '../../../utils/reportCode.js'
import { normalizeReportStatus } from '../../../utils/reportRecord.js'
import { caseQueue, reportQueue } from '../../../utils/reportWorkflow.js'
import { getAssessmentCode, scanTimestampValue as timestampValue } from '../../../utils/scanRecord.js'
import { scopeByMarket } from '../../../utils/scopeByMarket.js'
import DashboardAnalytics from './DashboardAnalytics.jsx'
import { analyticsDay } from './dashboardAnalytics.js'
import './Dashboard.css'

const LGU_VISIBLE_STATUSES = new Set(['forwarded-lgu', 'under-lgu-action', 'resolved'])
const BFAR_METRIC_LINKS = {
  'pending-reports': '/reports',
  'assessment-records': '/assessments',
  'pass-rate': '/assessments',
  'active-inspectors': '/inspectors',
}
const activityDate = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium' })
const activityTime = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', timeStyle: 'short' })

export default function Dashboard() {
  const { user, isMarketAdmin, isFirebaseEnabled } = useAuth()
  const { search, hash, key, state } = useLocation()
  const navigate = useNavigate()
  const [liveScans, setLiveScans] = useState([])
  const [liveReports, setLiveReports] = useState([])
  const [liveInspectors, setLiveInspectors] = useState([])
  const [consumerConcerns, setConsumerConcerns] = useState([])
  const [authorityCases, setAuthorityCases] = useState([])
  const [consumerLoading, setConsumerLoading] = useState({ concerns: false, cases: false })
  const [loading, setLoading] = useState({ reports: false, scans: false, inspectors: false })
  const [errors, setErrors] = useState({})

  useEffect(() => {
    const query = new URLSearchParams(search)
    if (query.get('view') === 'analytics') {
      query.delete('view')
      navigate({ search: query.toString(), hash: '#analytics' }, { replace: true })
      return
    }
    if (hash !== '#analytics') return

    let observer
    const stopAlignment = () => observer?.disconnect()
    const interruptEvents = ['wheel', 'pointerdown', 'keydown']

    const frame = window.requestAnimationFrame(() => {
      const section = document.getElementById('analytics')
      if (!section) return
      const smooth = state?.dashboardJump && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
      section.focus({ preventScroll: true })
      section.scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'instant' })

      if (!state?.dashboardJump) {
        const documentTop = () => Math.round(section.getBoundingClientRect().top + window.scrollY)
        let top = documentTop()
        observer = new ResizeObserver(() => {
          const nextTop = documentTop()
          if (nextTop === top) return
          top = nextTop
          section.scrollIntoView({ block: 'start', behavior: 'instant' })
        })
        observer.observe(section.parentElement)
        interruptEvents.forEach((event) => window.addEventListener(event, stopAlignment, { once: true, passive: true }))
      }
    })
    return () => {
      window.cancelAnimationFrame(frame)
      stopAlignment()
      interruptEvents.forEach((event) => window.removeEventListener(event, stopAlignment))
    }
  }, [search, hash, key, state, navigate])

  useEffect(() => {
    if (!isFirebaseEnabled) return undefined

    const isBfar = user?.role === 'bfar_admin'
    const unsubscribers = []
    setLiveReports([])
    setLiveScans([])
    setLiveInspectors([])
    setErrors({})
    setLoading({ reports: true, scans: isBfar, inspectors: isBfar })

    const finish = (key) => setLoading((current) => ({ ...current, [key]: false }))
    const fail = (key, error) => {
      console.error(`Dashboard ${key} could not load`, error)
      setErrors((current) => ({ ...current, [key]: friendlyDataError(key, error) }))
      finish(key)
    }

    unsubscribers.push(subscribeMarketRecords(
      'reports',
      user,
      (records) => {
        setLiveReports(records)
        finish('reports')
      },
      (error) => fail('reports', error),
    ))

    // Market admins intentionally receive report-level case data only. Raw
    // scan evidence and the system-wide inspector directory remain BFAR-only.
    if (isBfar) {
      unsubscribers.push(subscribeMarketRecords(
        'scans',
        user,
        (records) => {
          setLiveScans(records)
          finish('scans')
        },
        (error) => fail('scans', error),
      ))
      unsubscribers.push(subscribeInspectorProfiles(
        (profiles) => {
          setLiveInspectors(profiles)
          finish('inspectors')
        },
        (error) => fail('inspectors', error),
      ))
    }

    return () => unsubscribers.forEach((unsubscribe) => unsubscribe())
  }, [isFirebaseEnabled, user])

  useEffect(() => {
    setConsumerConcerns([])
    setAuthorityCases([])
    if (!isFirebaseEnabled || !user || !AUTHORITY_CASES_RUNTIME_ENABLED) {
      setConsumerLoading({ concerns: false, cases: false })
      return undefined
    }
    const isBfar = user.role === 'bfar_admin'
    let active = true
    setConsumerLoading({ concerns: isBfar, cases: true })
    const loadConcerns = async () => {
      try {
        const result = await listPendingConsumerConcerns({ pageSize: 50 })
        if (active) { setConsumerConcerns(result.concerns || []); setErrors((current) => ({ ...current, consumerConcerns: '' })) }
      } catch (error) {
        if (active) {
          const message = dashboardAuthorityError(error, 'Consumer concerns could not be loaded.')
          setErrors((current) => ({ ...current, consumerConcerns: message }))
        }
      } finally {
        if (active) setConsumerLoading((current) => ({ ...current, concerns: false }))
      }
    }
    const interval = isBfar ? window.setInterval(loadConcerns, 30_000) : undefined
    if (isBfar) void loadConcerns()
    const unsubscribe = subscribeAuthorityCases(
      (cases) => {
        if (!active) return
        setAuthorityCases(cases)
        setConsumerLoading((current) => ({ ...current, cases: false }))
        setErrors((current) => ({ ...current, consumerCases: '' }))
      },
      (error) => {
        if (!active) return
        const message = dashboardAuthorityError(error, 'Consumer cases could not be loaded.')
        setErrors((current) => ({ ...current, consumerCases: message }))
        setConsumerLoading((current) => ({ ...current, cases: false }))
      },
      user,
    )
    return () => { active = false; window.clearInterval(interval); unsubscribe() }
  }, [isFirebaseEnabled, user])

  const dashboardData = useMemo(() => {
    if (!isFirebaseEnabled) return demoDashboardData(user, isMarketAdmin)

    const inspectorNames = new Map(liveInspectors.map((inspector) => [
      inspector.id,
      inspector.name || inspector.displayName || inspector.email || 'Inspector',
    ]))
    const reports = scopeByMarket(liveReports.map((report) => normalizeReport(report, inspectorNames)), user)
      .filter((report) => !isMarketAdmin || (LGU_VISIBLE_STATUSES.has(report.status) && (!report.bfarDecision || report.lguReturn)))
      .sort((a, b) => timestampValue(b.updatedAt || b.createdAt) - timestampValue(a.updatedAt || a.createdAt))

    if (isMarketAdmin) {
      return {
        stats: marketStats(reports),
        reports,
        scans: [],
        activity: [],
      }
    }

    const scans = liveScans
      .map((scan) => normalizeScan(scan, inspectorNames))
      .sort((a, b) => timestampValue(b.createdAt) - timestampValue(a.createdAt))
    return {
      stats: bfarStats(scans, reports, liveInspectors, consumerConcerns, authorityCases),
      reports,
      scans,
      activity: buildActivity(scans, reports).slice(0, 5),
    }
  }, [authorityCases, consumerConcerns, isFirebaseEnabled, isMarketAdmin, liveInspectors, liveReports, liveScans, user])

  const consumerIsLoading = Object.values(consumerLoading).some(Boolean)
  const consumerError = [errors.consumerConcerns, errors.consumerCases].filter(Boolean).join(' ')
  const isConnecting = isFirebaseEnabled && (Object.values(loading).some(Boolean) || consumerIsLoading)
  const hasErrors = Object.values(errors).some(Boolean)
  const scanStatus = { loading: loading.scans, error: errors.scans && 'Unavailable' }
  const reportStatus = { loading: loading.reports, error: errors.reports && 'Unavailable' }
  const bfarMetricStatus = {
    'pending-reports': {
      loading: loading.reports || consumerIsLoading,
      error: reportStatus.error || (consumerError && 'Consumer data unavailable'),
    },
    'assessment-records': scanStatus,
    'pass-rate': scanStatus,
    'active-inspectors': { loading: loading.inspectors, error: errors.inspectors },
  }
  const stats = dashboardData.stats.map((stat) => {
    const status = isMarketAdmin ? reportStatus : bfarMetricStatus[stat.id]
    if (status.error) return { ...stat, unavailable: true, value: '—', sublabel: status.error }
    if (status.loading) return { ...stat, pending: true, value: '—', sublabel: 'Loading live records' }
    return stat
  })

  return (
    <main className={`dashboard page ${isMarketAdmin ? 'dashboard--market' : 'dashboard--bfar'}`}>
      <BfarBannerAction>
        <div className="dashboard__context">
          <div className="dashboard__context-details">
            <span className="dashboard__chip"><FiMapPin aria-hidden="true" />{!isMarketAdmin && 'Workspace · '}{user?.marketName || 'Pasig Public Market'}</span>
            <span className={`dashboard__chip dashboard__data-mode${!isFirebaseEnabled || hasErrors ? ' dashboard__data-mode--warning' : ''}`}>
              <i aria-hidden="true" />{!isFirebaseEnabled ? 'Demo data' : hasErrors ? 'Some data unavailable' : isConnecting ? 'Connecting' : 'Connected to Firebase'}
            </span>
          </div>
          <div className="dashboard__context-actions">
            <Link className="btn btn-primary dashboard__primary-action" to="/reports">
              {isMarketAdmin ? 'Review escalations' : 'Manage reports'} <FiArrowRight aria-hidden="true" />
            </Link>
            <Link className="btn btn-outline dashboard__analytics-jump" to={{ search, hash: '#analytics' }} state={{ dashboardJump: true }}>
              Analytics <FiArrowDown aria-hidden="true" />
            </Link>
          </div>
        </div>
      </BfarBannerAction>

      {hasErrors && <div className="dashboard-notice dashboard-notice--error" role="status">
        <FiAlertTriangle aria-hidden="true" />
        <p>Some dashboard data couldn’t load.</p>
      </div>}

      <div className="stat-grid" role="group" aria-label="Key metrics">
        {stats.map(({ id, pending, unavailable, ...stat }) => {
          const to = isMarketAdmin ? '/reports' : BFAR_METRIC_LINKS[id]
          return (
            <Link key={id} to={to} className={`dashboard-stat${pending ? ' dashboard-stat--loading' : unavailable ? ' dashboard-stat--unavailable' : ''}${id === 'pending-reports' ? ' dashboard-stat--priority' : ''}`}>
              <StatCard {...stat} />
            </Link>
          )
        })}
      </div>

      {isMarketAdmin ? (
        <MarketOverview reports={dashboardData.reports} loading={loading.reports} error={errors.reports} />
      ) : (
        <div className="dashboard__split">
          <ReportsPanel reports={dashboardData.reports.filter(isBfarActionable).slice(0, 5)} loading={loading.reports} error={errors.reports} />
          <RecentActivity items={dashboardData.activity} loading={loading.scans || loading.reports} unavailable={Boolean(errors.scans && errors.reports)} />
        </div>
      )}

      <DashboardAnalytics
        isMarketAdmin={isMarketAdmin}
        scans={dashboardData.scans}
        reports={dashboardData.reports}
        cases={AUTHORITY_CASES_RUNTIME_ENABLED && isFirebaseEnabled ? authorityCases : null}
        loading={{ ...loading, cases: consumerLoading.cases }}
        errors={{ ...errors, cases: errors.consumerCases }}
      />

      {!isMarketAdmin && <>
        {AUTHORITY_CASES_RUNTIME_ENABLED && <ConsumerWorkflowPanel concerns={consumerConcerns} cases={authorityCases} loading={consumerIsLoading} error={consumerError} />}
        <RecentAssessments scans={dashboardData.scans.slice(0, 4)} loading={loading.scans} error={errors.scans} isDemo={!isFirebaseEnabled} />
      </>}
    </main>
  )
}

function RecentAssessments({ scans, loading, error, isDemo }) {
  return (
    <section className="dashboard-panel">
      <PanelHeading title="Recent assessments" subtitle={isDemo ? 'Sample Inspector assessment records' : undefined} to="/assessments" />
      {error ? <ErrorPanel message={error} /> : loading ? <LoadingSkeleton type="table" rows={4} /> : (
        <div className="dashboard-list">
          {scans.length
            ? scans.map((item) => <AssessmentRow item={item} key={item.id} />)
            : <EmptyPanel icon={FiFileText} title="No assessment records yet" message="Completed Inspector scans will appear here automatically." />}
        </div>
      )}
    </section>
  )
}

function RecentActivity({ items, loading, unavailable }) {
  return (
    <section className="dashboard-panel dashboard-panel--activity">
      <PanelHeading title="Recent activity" to="/audit-trail" />
      {unavailable ? <ErrorPanel message="Recent activity is unavailable." /> : loading && !items.length ? <LoadingSkeleton type="table" rows={4} /> : (
        <div className="activity-list" role="region" aria-label="Activity timeline" tabIndex={0}>
          {items.length
            ? items.map((item) => <ActivityRow item={item} key={item.id} />)
            : <EmptyPanel icon={FiActivity} title="No recent activity" message="New scans and report changes will be shown here." />}
        </div>
      )}
    </section>
  )
}

function ConsumerWorkflowPanel({ concerns, cases, loading, error }) {
  const assigned = cases.filter((item) => ['assigned', 'in_progress'].includes(item.status)).length
  const lgu = cases.filter((item) => item.status === 'forwarded_lgu').length
  const needsBfar = cases.filter((item) => caseQueue(item) === 'action').length
  return <section className="dashboard-panel dashboard-panel--consumer">
    <PanelHeading title="Consumer concerns and cases" subtitle="See what is waiting for BFAR, Inspectors, or the LGU" to="/reports?view=consumer-intake" />
    {error ? <ErrorPanel message={error} /> : loading ? <LoadingSkeleton type="table" rows={2} /> : <div className="consumer-workflow-summary">
      <Link to="/reports?view=consumer-intake"><span className="consumer-workflow-summary__step">Intake</span><strong>{concerns.length}</strong><span>Awaiting BFAR review</span><FiArrowRight aria-hidden="true" /></Link>
      <Link to="/reports?view=consumer-cases"><span className="consumer-workflow-summary__step">Validation</span><strong>{assigned}</strong><span>Assigned or investigating</span><FiArrowRight aria-hidden="true" /></Link>
      <Link to="/reports?view=consumer-cases"><span className="consumer-workflow-summary__step">LGU action</span><strong>{lgu}</strong><span>Forwarded to Pasig LGU</span><FiArrowRight aria-hidden="true" /></Link>
      <Link to="/reports?view=consumer-cases"><span className="consumer-workflow-summary__step">Your action</span><strong>{needsBfar}</strong><span>Of {cases.length} accepted cases</span><FiArrowRight aria-hidden="true" /></Link>
    </div>}
  </section>
}

function MarketOverview({ reports, loading, error }) {
  const openCases = reports.filter((report) => report.status !== 'resolved')
  const resolvedCases = reports.filter((report) => report.status === 'resolved')
  const awaitingReview = openCases.filter((report) => report.status === 'forwarded-lgu')
  const underAction = openCases.filter((report) => report.status === 'under-lgu-action')
  const reviewList = [...awaitingReview, ...underAction, ...resolvedCases].slice(0, 6)

  return <div className="dashboard__split dashboard__split--market">
    <section className="dashboard-panel">
      <PanelHeading title="Inspector reports sent to the LGU" subtitle="Reports waiting for review appear first" to="/reports" />
      {error ? <ErrorPanel message={error} /> : loading ? <LoadingSkeleton type="table" rows={5} /> : (
        <div className="escalation-list">
          {reviewList.length
            ? reviewList.map((report) => <EscalationRow key={report.id} report={report} />)
            : <EmptyPanel icon={FiInbox} title="No escalated reports" message="Cases forwarded by BFAR-NCR will appear here." />}
        </div>
      )}
    </section>
    <section className="dashboard-panel dashboard-panel--case-summary">
      <PanelHeading title="All Inspector escalations" subtitle="Current workload for this market" />
      {error ? <ErrorPanel message="Case totals are unavailable until report records can be loaded." /> : loading ? <LoadingSkeleton type="table" rows={3} /> : (
        <div className="case-summary-list">
          <CaseSummaryRow icon={FiAlertTriangle} label="Open cases" value={openCases.length} tone="warning" />
          <CaseSummaryRow icon={FiCheckCircle} label="Resolved cases" value={resolvedCases.length} tone="success" />
          <CaseSummaryRow icon={FiFileText} label="Total escalations" value={reports.length} tone="info" />
        </div>
      )}
    </section>
  </div>
}

function ReportsPanel({ reports, loading, error }) {
  return <section className="dashboard-panel dashboard-panel--reports">
    <PanelHeading title="Reports to review" subtitle="Inspector reports waiting for BFAR action" to="/reports" />
    {error ? <ErrorPanel message={error} /> : loading ? <LoadingSkeleton type="table" rows={4} /> : (
      reports.length ? (
        <table className="report-list" role="table" aria-label="Reports to review">
          <thead role="rowgroup">
            <tr className="report-row report-row--head" role="row">
              <th scope="col" role="columnheader">Report</th>
              <th scope="col" role="columnheader">Action</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {reports.map((report) => (
              <tr className="report-row" role="row" key={report.id}>
                <td className="report-row__details" role="cell">
                  <div className="report-row__title">
                    <b>{report.title}</b>
                    <span className="report-row__status"><StatusBadge status={report.status} label={workflowLabel(report.status)} /></span>
                  </div>
                  <small><strong>{report.reportCode}</strong> · {report.submittedBy} · {report.vendorName}</small>
                </td>
                <td className="report-row__action" role="cell">
                  <Link to={`/reports/${report.id}`} className="btn btn-outline btn-sm report-row__open" aria-label={`Review report ${report.reportCode}`}>Review <FiArrowRight aria-hidden="true" /></Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <EmptyPanel icon={FiInbox} title="You're all caught up" message="Inspector reports that need your attention will appear here." />
    )}
  </section>
}

function PanelHeading({ title, subtitle, to }) {
  return <div className="dashboard-panel__heading"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{to && <Link to={to} aria-label={`View all ${title.toLowerCase()}`}>View all <FiArrowRight aria-hidden="true" /></Link>}</div>
}

function AssessmentRow({ item }) {
  return <div className="assessment-row">
    <span>
      <strong>{item.species}</strong>
      <small>{item.inspector} · {formatTimestamp(item.createdAt)}</small>
      <small>{item.assessmentCode || getAssessmentCode(item.id, item.species)}</small>
    </span>
    {item.image
      ? <img src={item.image} alt={`${item.species} assessment`} />
      : <span className="assessment-row__image-placeholder" aria-label="Assessment image unavailable"><FiFileText /></span>}
    <span className="assessment-row__status">
      <StatusBadge status={item.status} />
      <small>{formatConfidence(item.confidence)}</small>
    </span>
  </div>
}

function ActivityRow({ item }) {
  const Icon = item.kind === 'alert' ? FiAlertTriangle : item.kind === 'scan' ? FiCheckCircle : FiUsers
  return <div className="activity-row">
    <span className={`activity-row__avatar activity-row__avatar--${item.kind}`} aria-hidden="true"><Icon /></span>
    <span className="activity-row__copy"><strong>{item.title}</strong><small title={item.detail}>{item.detail}</small></span>
    <time>{formatActivityTime(item.timestamp, item.time)}</time>
  </div>
}

function EscalationRow({ report }) {
  const status = report.status === 'forwarded-lgu' ? 'Waiting for LGU review' : workflowLabel(report.status)
  return <Link to={`/reports/${report.id}`} className="escalation-row" aria-label={`Review escalation ${report.reportCode}: ${report.title}`}>
    <div>
      <strong>{report.reportCode}</strong><span> · {report.reporterType} report</span>
      <h3>{report.title}</h3>
      <small>{report.vendorName} · {report.forwardedAt ? 'Received' : 'Submitted'} {formatTimestamp(report.forwardedAt || report.createdAt)}</small>
    </div>
    <span className="escalation-row__status"><StatusBadge status={report.status} label={status} /><FiArrowRight aria-hidden="true" /></span>
  </Link>
}

function CaseSummaryRow({ icon: Icon, label, value, tone }) {
  return <div className="case-summary-row"><span className={`case-summary-row__icon case-summary-row__icon--${tone}`}><Icon /></span><strong>{label}</strong><b>{value}</b></div>
}

function EmptyPanel({ icon: Icon, title, message }) {
  return <div className="dashboard-empty"><Icon aria-hidden="true" /><strong>{title}</strong><span>{message}</span></div>
}

function ErrorPanel({ message }) {
  return <div className="dashboard-empty dashboard-empty--error"><FiAlertTriangle aria-hidden="true" /><strong>Unable to load live data</strong><span>{message}</span></div>
}

function demoDashboardData(user, isMarketAdmin) {
  const reports = scopeByMarket(getReports(), user).map((report) => normalizeReport(report))
  if (isMarketAdmin) {
    const escalations = reports
      .filter((report) => LGU_VISIBLE_STATUSES.has(report.status))
      .map((report) => ({ ...report, forwardedAt: report.createdAt }))
    return { stats: marketStats(escalations), reports: escalations, scans: [], activity: [] }
  }
  const scans = getAssessments().map((record) => ({ ...normalizeScan(record), image: record.photo }))
  return { stats: bfarStats(scans, reports, getInspectors()), scans, reports, activity: buildActivity(scans, reports).slice(0, 5) }
}

function bfarStats(scans, reports, inspectors, consumerConcerns = [], authorityCases = []) {
  const activeInspectors = inspectors.filter((item) => normalizeAccountStatus(item) === 'active').length
  const inspectorQueue = reports.filter(isBfarActionable).length
  const consumerQueue = consumerConcerns.length
    + authorityCases.filter((item) => caseQueue(item) === 'action').length
  const classifiedScans = scans.filter((item) => item.status !== 'unknown')
  const freshScans = classifiedScans.filter((item) => item.status === 'fresh').length
  const passRate = classifiedScans.length ? `${Math.round((freshScans / classifiedScans.length) * 100)}%` : '—'
  return [
    { id: 'pending-reports', label: 'Waiting for BFAR', value: String(inspectorQueue + consumerQueue), sublabel: consumerQueue ? `${inspectorQueue} Inspector · ${consumerQueue} Consumer` : 'Current review queue', icon: 'reports', trend: 'flat' },
    { id: 'assessment-records', label: 'Inspector scans', value: String(scans.length), sublabel: 'All-time total', icon: 'assessments', trend: 'flat' },
    { id: 'pass-rate', label: 'Scans rated Fresh', value: passRate, sublabel: classifiedScans.length ? `All time · ${freshScans} of ${classifiedScans.length} classified` : 'No classified scans yet', icon: 'pass-rate', trend: 'flat' },
    { id: 'active-inspectors', label: 'Active Inspectors', value: String(activeInspectors), sublabel: `Of ${inspectors.length} current accounts`, icon: 'inspectors', trend: 'flat' },
  ]
}

function marketStats(reports) {
  const awaiting = reports.filter((item) => item.status === 'forwarded-lgu').length
  const underAction = reports.filter((item) => item.status === 'under-lgu-action').length
  const resolved = reports.filter((item) => item.status === 'resolved').length
  const recent = reports.filter((item) => isWithinDays(item.forwardedAt, 7)).length
  return [
    { id: 'pending', label: 'Waiting for LGU review', value: String(awaiting), sublabel: awaiting ? 'Inspector reports to open' : 'Queue is clear', icon: 'pending', trend: 'flat' },
    { id: 'in-progress', label: 'LGU action in progress', value: String(underAction), sublabel: 'Reports accepted for action', icon: 'in-progress', trend: 'flat' },
    { id: 'resolved', label: 'Resolved reports', value: String(resolved), sublabel: 'LGU decision recorded', icon: 'resolved', trend: 'flat' },
    { id: 'received', label: 'Received in the last 7 days', value: String(recent), sublabel: `Of ${reports.length} total Inspector escalations`, icon: 'forwarded', trend: 'flat' },
  ]
}

function normalizeScan(scan, inspectorNames = new Map()) {
  const freshness = String(scan.freshness || scan.prediction || scan.status || '').trim().toLowerCase().replace(/[-_]+/g, ' ')
  const status = freshness.startsWith('not fresh') || ['spoiled', 'stale', 'fail'].includes(freshness)
    ? 'not-fresh'
    : freshness.includes('moderate') || freshness === 'warning'
      ? 'moderate'
      : ['fresh', 'very fresh', 'pass'].includes(freshness)
        ? 'fresh'
        : 'unknown'
  return {
    ...scan,
    id: scan.id || 'Assessment record',
    assessmentCode: getAssessmentCode(scan.id, scan.fishType || scan.species),
    species: scan.fishType || scan.species || 'Fish species not recorded',
    inspector: scan.createdBy?.name || inspectorNames.get(scan.createdBy?.uid) || scan.createdBy?.email || scan.inspector || 'Inspector not recorded',
    confidence: Number(scan.confidence ?? NaN),
    createdAt: scan.createdAt || scan.timestamp || scan.createdDate,
    image: webSafeImage(scan.imageUrl || scan.photoUrl || scan.imagePath || scan.photo),
    status,
  }
}

function normalizeReport(report, inspectorNames = new Map()) {
  const status = String(report.status || '').trim().toLowerCase().replace(/[_\s]+/g, '-')
  const normalizedStatus = ['validated', 'closed'].includes(status) ? status : normalizeReportStatus(status)
  const fishType = report.assessment?.fishType || report.fishSpecies || ''
  return {
    ...report,
    reportCode: getReportCode(report),
    title: report.title || report.issue || (fishType ? `${fishType} inspection report` : 'Inspection report'),
    vendorName: report.vendorName || report.vendor?.vendorName || 'Vendor not recorded',
    marketId: report.marketId || 'pasig',
    assignedMarket: report.assignedMarket || report.market || report.location || 'Pasig Public Market',
    submittedBy: report.createdBy?.name || inspectorNames.get(report.createdBy?.uid) || report.createdBy?.email || report.reporter || report.inspector?.name || 'Inspector',
    reporterType: roleLabel(report.createdBy?.role || report.sourceType || report.reporterType),
    createdAt: report.createdAt || report.date,
    updatedAt: report.updatedAt,
    status: normalizedStatus,
  }
}

function buildActivity(scans, reports) {
  const scanEvents = scans.map((scan) => ({
    id: `scan-${scan.id}`,
    title: scan.status === 'not-fresh' ? 'Freshness concern detected' : 'Assessment recorded',
    detail: `${scan.assessmentCode} · ${scan.species} · ${formatConfidence(scan.confidence)}`,
    timestamp: scan.createdAt,
    kind: scan.status === 'not-fresh' ? 'alert' : 'scan',
  }))
  const reportEvents = reports.map((report) => ({
    id: `report-${report.id}`,
    title: reportActivityTitle(report.status),
    detail: `${report.reportCode} · ${report.title}`,
    timestamp: report.updatedAt || report.createdAt,
    kind: report.status === 'resolved' ? 'scan' : report.status === 'forwarded-lgu' ? 'alert' : 'report',
  }))
  return [...scanEvents, ...reportEvents].sort((a, b) => timestampValue(b.timestamp) - timestampValue(a.timestamp))
}

function reportActivityTitle(status) {
  return ({
    submitted: 'New report submitted',
    assigned: 'Inspector assigned to report',
    'in progress': 'Field validation in progress',
    'under-review': 'Report under BFAR review',
    'needs-revision': 'Report returned for revision',
    'forwarded-lgu': 'Report escalated to LGU',
    resolved: 'Report resolved',
    closed: 'Report closed',
  })[status] || 'Report updated'
}

function isBfarActionable(report) {
  return reportQueue(report) === 'action'
}

function workflowLabel(status) {
  return ({
    submitted: 'Submitted',
    assigned: 'Assigned',
    'in progress': 'In Progress',
    'under-review': 'Under BFAR Review',
    'needs-revision': 'Needs Revision',
    'forwarded-lgu': 'Forwarded to LGU',
    'under-lgu-action': 'Under LGU Action',
    resolved: 'Resolved',
    closed: 'Closed',
  })[status] || String(status || 'Submitted').replace(/-/g, ' ')
}

function friendlyDataError(key, error) {
  const denied = String(error?.code || '').includes('permission-denied') || /insufficient permissions/i.test(error?.message || '')
  const labels = { scans: 'Assessment records', reports: 'Report records', inspectors: 'Inspector accounts' }
  return denied
    ? `Your account can’t access the ${labels[key].toLowerCase()}.`
    : `${labels[key]} couldn’t be loaded.`
}

function dashboardAuthorityError(error, fallback) {
  console.error('Dashboard Consumer data could not load', error)
  const message = authorityErrorMessage(error)
  return message === error?.message ? fallback : message
}

function normalizeAccountStatus(profile) {
  return String(profile.accountStatus || profile.status || 'inactive').toLowerCase()
}

function roleLabel(value) {
  const role = String(value || '').toLowerCase()
  return role.includes('consumer') ? 'Consumer' : 'Inspector'
}

function webSafeImage(value) {
  const path = String(value || '')
  return /^(https?:|data:image\/|blob:)/i.test(path) ? path : ''
}

function formatConfidence(value) {
  return Number.isFinite(value) ? `${Math.round(value)}% confidence` : 'Confidence not recorded'
}

function formatActivityTime(value, recordedTime) {
  const day = analyticsDay(value)
  if (day === null) return recordedTime || 'Date not recorded'
  const timestamp = timestampValue(value)
  const today = analyticsDay(Date.now())
  const date = day === today ? 'Today' : day === today - 1 ? 'Yesterday' : activityDate.format(timestamp)
  const dateOnly = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  const time = recordedTime || (dateOnly ? '' : activityTime.format(timestamp))
  return time ? `${date} ${time}` : date
}

function formatTimestamp(value) {
  const timestamp = timestampValue(value)
  if (!timestamp) return typeof value === 'string' && value ? value : 'Not recorded'
  return new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(timestamp))
}

function isWithinDays(value, days) {
  const timestamp = timestampValue(value)
  const now = Date.now()
  return timestamp > 0 && timestamp <= now && now - timestamp <= days * 24 * 60 * 60 * 1000
}

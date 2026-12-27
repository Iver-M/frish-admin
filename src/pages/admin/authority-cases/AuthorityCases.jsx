import { useEffect, useState } from 'react'
import { Navigate, useLocation, useParams } from 'react-router-dom'
import StatusBadge from '../../../components/StatusBadge.jsx'
import { useAuth } from '../../../context/AuthContext.jsx'
import { AUTHORITY_CASES_IS_CLOUD, AUTHORITY_CASES_RUNTIME_ENABLED, AUTHORITY_RUNTIME_MESSAGE, authorityErrorMessage, isAuthorityCaseRefForUser, subscribeAuthorityCase, subscribeAuthorityCases } from '../../../services/authorityCasesBoundary.js'
import { formatConsumerDate } from '../../../services/consumerAuthorityPolicy.js'
import ReportQueue from '../reports/ReportQueue.jsx'
import { groupQueue } from '../reports/queueGroups.js'
import AuthorityCaseActions from './AuthorityCaseActions.jsx'
import AuthorityEvidenceViewer from './AuthorityEvidenceViewer.jsx'
import CaseReviewRecords from './CaseReviewRecords.jsx'
import LguCaseInformation from './LguCaseInformation.jsx'
import ConsumerWorkflow from '../consumer-intake/ConsumerWorkflow.jsx'
import { AboutData, BackLink, ConcernSummary, DetailSkeleton, Notice, ServiceAlert } from '../consumer-intake/ConsumerNotices.jsx'
import { caseQueueGroup, caseRow, consumerStatus, plainFailure, spansMarkets } from '../consumer-intake/consumerDisplay.js'
import '../consumer-intake/ConsumerIntake.css'

const ENVIRONMENT = AUTHORITY_CASES_IS_CLOUD ? 'Shared test environment' : 'Local emulator'

export default function AuthorityCases({ embedded = false, selectedCaseId = '' }) {
  const { caseId: routeCaseId } = useParams()
  const { isMarketAdmin } = useAuth()
  const caseId = selectedCaseId || routeCaseId || ''
  if (isMarketAdmin && !caseId) return <Navigate to="/reports?view=consumer-cases" replace />
  return <AuthorityCasesView key={caseId} caseId={caseId} embedded={embedded} />
}

// `error` stays a diagnostic string for Escalated Reports; `failure` carries
// the plain screen wording with that diagnostic as its detail.
export function useAuthorityCaseRecords({ caseId, user, enabled }) {
  const [records, setRecords] = useState([])
  const [record, setRecord] = useState(null)
  const [loadState, setLoadState] = useState('loading')
  const [refresh, setRefresh] = useState(0)
  const [error, setError] = useState('')
  const [failure, setFailure] = useState(null)
  useEffect(() => {
    if (!enabled || !AUTHORITY_CASES_RUNTIME_ENABLED) { setLoadState('ready'); return undefined }
    let active = true
    let unsubscribe
    setLoadState('loading'); setError(''); setFailure(null); setRecord(null); setRecords([])
    const onError = (loadError) => {
      if (!active) return
      setError(authorityErrorMessage(loadError)); setFailure(plainFailure(loadError)); setLoadState('ready')
    }
    const onData = next => {
      if (!active) return
      if (caseId) setRecord(next)
      else setRecords(next)
      setError(''); setFailure(null); setLoadState('ready')
    }
    const onWaiting = () => { if (active) setLoadState('waiting') }
    try {
      unsubscribe = caseId
        ? subscribeAuthorityCase(caseId, onData, onError, onWaiting, user)
        : subscribeAuthorityCases(onData, onError, user, onWaiting)
    } catch (loadError) { onError(loadError) }
    return () => { active = false; unsubscribe?.() }
  }, [caseId, enabled, user, refresh])
  return { records, record, loadState, error, failure, reload: () => { setLoadState('loading'); setRefresh(value => value + 1) } }
}

function AuthorityCasesView({ caseId, embedded }) {
  const location = useLocation()
  const { isBfarAdmin, isMarketAdmin, user, refreshProfile } = useAuth()
  const [profileError, setProfileError] = useState(false)
  const lguView = AUTHORITY_CASES_IS_CLOUD && isMarketAdmin
  const { records, record, loadState, error, failure, reload } = useAuthorityCaseRecords({ caseId, user, enabled: isBfarAdmin || isMarketAdmin })
  const listPath = isMarketAdmin ? '/reports' : embedded ? '/reports?view=consumer-cases' : '/authority-cases'
  const detailPath = (id) => embedded
    ? `/reports?view=consumer-cases&caseId=${encodeURIComponent(id)}`
    : `/authority-cases/${id}`
  if (!isBfarAdmin && !isMarketAdmin) return null
  const Root = embedded ? 'section' : 'main'
  const rootClass = `consumer-intake ${embedded ? 'consumer-intake--embedded' : 'page'}`
  if (!AUTHORITY_CASES_RUNTIME_ENABLED) return <Root className={rootClass}><Notice title="Authority Cases are disabled.">{AUTHORITY_RUNTIME_MESSAGE}</Notice></Root>
  const hasCasePermission = Boolean(user?.consumerPermissions?.cases)
  const shownRecord = record?.caseId === caseId ? record : null
  return <Root className={rootClass}>
    {caseId && <BackLink to={listPath}>{isMarketAdmin ? 'Back to escalated reports' : 'Back to Consumer cases'}</BackLink>}
    <AboutData environment={ENVIRONMENT} summary="Reporter identity and contact details stay hidden.">
      {isMarketAdmin
        ? <p><strong>Consumer cases · {AUTHORITY_CASES_IS_CLOUD ? 'shared test environment' : 'local test environment'}.</strong> This case updates automatically. The reporter’s identity and contact details stay private.</p>
        : <>
          <p><strong>{AUTHORITY_CASES_IS_CLOUD ? 'Configured for Consumer cloud-test cases.' : 'Local Consumer authority emulator.'}</strong> Accepted Consumer concerns are kept separate from Inspector reports. This page updates automatically from Firestore while reporter identity and contact details remain protected.</p>
          <p>Every action is checked by the Consumer backend against your signed role, current account, market, assignment and case version.</p>
        </>}
      {caseId && !lguView && <p>Reporter contacts are protected; LGU and Inspectors do not receive reporter identity, email, or Consumer UID. The case remains linked to a Consumer scan even when evidence is unavailable. This general authority view contains no precise GPS, image data, Storage path, local URI, public URL, or temporary model result.</p>}
    </AboutData>
    {!lguView && location.state?.accepted && (
      <Notice tone="success" title="Concern accepted.">
        The case is open.{shownRecord?.status === 'submitted' ? ' Next, assign an inspector.' : ''}
      </Notice>
    )}
    {!lguView && location.state?.alreadyPromoted && (
      <Notice title="This concern was already accepted.">The existing authority case was opened without creating a duplicate.</Notice>
    )}
    {!hasCasePermission && (
      <Notice
        tone="warning"
        title="This account cannot open Consumer cases yet."
        action={refreshProfile && <button type="button" className="btn btn-outline btn-sm" onClick={() => { setProfileError(false); refreshProfile().catch(() => setProfileError(true)) }}>Check again</button>}
      >
        {isMarketAdmin
          ? 'Your account needs permission to view Consumer cases in this test environment.'
          : 'Signing in to the portal does not give Consumer permissions. The backend needs active staff permission for the approved test environment.'}
        {profileError && ' Permissions could not be refreshed. Sign in again.'}
      </Notice>
    )}
    {failure && !(failure.kind === 'access' && !hasCasePermission) && <ServiceAlert failure={failure} onRetry={reload} />}
    {loadState === 'loading' ? (caseId ? <DetailSkeleton label="Loading case…" /> : <CaseQueue loading records={[]} user={user} detailPath={detailPath} />) : error ? null : loadState === 'waiting' ? (
      <Notice
        title={caseId ? 'Waiting for a connection to confirm this case.' : 'Waiting for a connection to confirm the case list.'}
        action={<button type="button" className="btn btn-outline btn-sm" onClick={reload}>Reconnect</button>}
      >
        {caseId ? 'Case actions require server confirmation.' : null}
      </Notice>
    ) : caseId ? <CaseDetail record={shownRecord} user={user} lguView={lguView} pageHeading={isMarketAdmin} /> : <CaseQueue records={records.filter(item => isAuthorityCaseRefForUser(item.id, user))} user={user} detailPath={detailPath} />}
  </Root>
}

function CaseQueue({ records, user, loading = false, detailPath }) {
  const actor = { uid: user?.uid, role: user?.consumerPermissions?.role }
  const showMarket = spansMarkets(records, (item) => item.assignedMarket)
  const rows = records.map((item) => ({ ...caseRow(item, { path: detailPath(item.id), showMarket }), group: caseQueueGroup(item, actor) }))
  return (
    <ReportQueue
      title="Consumer cases"
      count={records.length}
      noun="case"
      tag={!loading && <span className="report-queue__tag report-queue__tag--live"><i aria-hidden="true" /> Live</span>}
      loading={loading}
      loadingText={loading ? 'loading cases…' : ''}
      groups={groupQueue(rows, (row) => row.group)}
      emptyText="No cases yet. Concerns accepted in Intake open here."
    />
  )
}

// LGU admins open a case on its own page, without the Report Management header.
function CaseDetail({ record, user, lguView, pageHeading = false }) {
  if (!record) return <div className="intake-panel consumer-empty"><p>Authority case not found or not permitted.</p></div>
  const status = consumerStatus(record.status)
  const bfarReviewer = user?.role === 'bfar_admin' && user.consumerPermissions?.role === 'bfar_admin'
  return (
    <article className={lguView ? 'intake-panel intake-detail' : 'intake-panel consumer-detail'} aria-labelledby={lguView ? undefined : 'consumer-detail-title'}>
      {pageHeading && <h1 className="visually-hidden">Consumer case</h1>}
      {lguView ? <LguCaseInformation
        source="CONSUMER AUTHORITY CASE"
        title={record.title}
        status={status.label}
        statusKey={record.status}
        tone={status.tone}
        reference={record.caseId}
        market={record.assignedMarket}
        vendor={record.vendorOrStall}
        reason={record.reason}
        updatedAt={record.updatedAt}
        consumerCase={record}
      /> : <>
        <header className="consumer-detail__header">
          <div>
            <h2 id="consumer-detail-title">{record.vendorOrStall || 'Vendor not identified'}</h2>
            <p className="consumer-detail__meta">
              <span>{record.assignedMarket || 'Market not recorded'}</span>
              <span>Accepted {formatConsumerDate(record.promotedAt)}</span>
            </p>
          </div>
          <StatusBadge status={record.status} label={status.label} tone={status.tone} />
        </header>
        <ConcernSummary reason={record.reason} description={record.description} />
        <ConsumerWorkflow status={record.status} />
        <dl className="consumer-facts consumer-facts--progress">
          <Fact label="Assigned inspector" value={record.assignedInspectorName || 'Not assigned'} />
          <Fact label="Last recorded update" value={formatConsumerDate(record.updatedAt)} />
        </dl>
      </>}
      {bfarReviewer && <>
        <AuthorityEvidenceViewer record={record} user={user} />
        <CaseReviewRecords record={record} user={user} />
      </>}
      <AuthorityCaseActions key={`${record.caseId}:${user?.uid}`} record={record} user={user} lguView={lguView} />
      {!lguView && (
        <details className="consumer-more">
          <summary>More details</summary>
          <dl className="consumer-facts">
            <Fact label="Case ID" value={record.caseId} />
            <Fact label="Source concern" value={record.sourceConcernReportId || 'Not recorded'} />
            <Fact label="Case title" value={record.title || 'Not recorded'} />
            <Fact label="Record version" value={record.version} />
            <Fact label="Photo estimate" value="Uncertain estimate" />
          </dl>
        </details>
      )}
    </article>
  )
}

function Fact({ label, value }) { return <div><dt>{label}</dt><dd>{value}</dd></div> }

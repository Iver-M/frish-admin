import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { FiRefreshCw } from 'react-icons/fi'
import ConfirmDialog from '../../../components/ConfirmDialog.jsx'
import Modal from '../../../components/Modal.jsx'
import StatusBadge from '../../../components/StatusBadge.jsx'
import { useAuth } from '../../../context/AuthContext.jsx'
import {
  AUTHORITY_CASES_RUNTIME_ENABLED,
  AUTHORITY_CASES_IS_CLOUD,
  AUTHORITY_RUNTIME_MESSAGE,
  getPendingConsumerConcern,
  listPendingConsumerConcerns,
  promoteConsumerConcern,
  rejectConsumerConcern,
} from '../../../services/authorityCasesBoundary.js'
import { formatConsumerDate } from '../../../services/consumerAuthorityPolicy.js'
import ReportQueue from '../reports/ReportQueue.jsx'
import ConsumerWorkflow from './ConsumerWorkflow.jsx'
import { AboutData, BackLink, ConcernSummary, DetailSkeleton, Notice, ServiceAlert } from './ConsumerNotices.jsx'
import { consumerStatus, intakeRow, plainFailure, reasonLabel, spansMarkets } from './consumerDisplay.js'
import './ConsumerIntake.css'

const ENVIRONMENT = AUTHORITY_CASES_IS_CLOUD ? 'Shared test environment' : 'Local emulator'
const REJECT_REASONS = [
  'Vendor or stall not identified',
  'Outside Pasig Public Market',
  'Duplicate of an earlier concern',
  'Not enough detail to act on',
]
const REJECT_LIMIT = 1000

export default function ConsumerIntake({ embedded = false, selectedReportId = '' }) {
  const { reportId: routeReportId } = useParams()
  const reportId = selectedReportId || routeReportId
  const navigate = useNavigate()
  const { isBfarAdmin, user, refreshProfile } = useAuth()
  const [concerns, setConcerns] = useState([])
  const [concern, setConcern] = useState(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  // A failed background refresh keeps the list on screen and says so above it.
  const [refreshError, setRefreshError] = useState(null)
  const [error, setError] = useState(null)
  const [actionError, setActionError] = useState(null)
  const [nextPageToken, setNextPageToken] = useState(null)
  const [pageToken, setPageToken] = useState(null)
  const request = useRef(0)
  const mutation = useRef(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [promoting, setPromoting] = useState(false)
  const [rejectOpen, setRejectOpen] = useState(false)
  const [rejectReason, setRejectReason] = useState('')
  const [rejecting, setRejecting] = useState(false)
  const [justRejected, setJustRejected] = useState(false)
  const reasonField = useRef(null)
  const hasIntakePermission = user?.consumerPermissions?.intake === true
  const canDecide = hasIntakePermission && concern && concern.reportId === reportId && !concern.decision
  const listPath = embedded ? '/reports?view=consumer-intake' : '/consumer-intake'
  const detailPath = (id) => embedded
    ? `/reports?view=consumer-intake&reportId=${encodeURIComponent(id)}`
    : `/consumer-intake/${id}`
  const casePath = (id) => embedded
    ? `/reports?view=consumer-cases&caseId=${encodeURIComponent(id)}`
    : `/authority-cases/${id}`

  // A silent load keeps the current list on screen: polling and the Refresh
  // button should not flash the queue back to its loading state.
  const load = useCallback(async (requestedPageToken = pageToken, { silent = false } = {}) => {
    if (!isBfarAdmin || !AUTHORITY_CASES_RUNTIME_ENABLED) { setLoading(false); return }
    const current = ++request.current
    if (silent) setRefreshing(true)
    else { setLoading(true); setError(null); setRefreshError(null) }
    try {
      const result = reportId ? await getPendingConsumerConcern(reportId) : await listPendingConsumerConcerns({ pageSize: 50, ...(requestedPageToken ? { pageToken: requestedPageToken } : {}) })
      if (current !== request.current) return
      if (reportId) {
        if (!result?.concern || result.concern.reportId !== reportId) throw Object.assign(new Error(), { code: 'invalid-response' })
        setConcern(result.concern)
      } else {
        if (!Array.isArray(result?.concerns)) throw Object.assign(new Error(), { code: 'invalid-response' })
        setConcerns(result.concerns); setNextPageToken(result.nextPageToken || null)
      }
      setError(null); setRefreshError(null)
    } catch (loadError) {
      if (current !== request.current) return
      if (silent) setRefreshError(plainFailure(loadError))
      else { setConcern(null); setConcerns([]); setError(plainFailure(loadError)) }
    }
    finally { if (current === request.current) { setLoading(false); setRefreshing(false) } }
  }, [isBfarAdmin, reportId, user?.uid, pageToken])

  useEffect(() => {
    setConcern(null)
    setConcerns([])
    setActionError(null)
    setConfirmOpen(false)
    setRejectOpen(false)
    setRejectReason('')
    setJustRejected(false)
    setRefreshError(null)
    void load()
    return () => { request.current += 1 }
  }, [load])
  useEffect(() => {
    if (!isBfarAdmin || !AUTHORITY_CASES_RUNTIME_ENABLED) return undefined
    const interval = window.setInterval(() => { if (!mutation.current && !reportId) void load(undefined, { silent: true }) }, 30_000)
    return () => window.clearInterval(interval)
  }, [isBfarAdmin, load])

  async function promote() {
    if (promoting || !concern) return
    if (!canDecide) return
    if (mutation.current) return
    mutation.current = true
    const activeRequest = request.current
    setPromoting(true)
    setActionError(null)
    try {
      const result = await promoteConsumerConcern(concern.reportId, {
        title: 'Consumer fish quality concern',
        assignedMarket: concern.marketName,
      })
      if (activeRequest !== request.current) return
      setConfirmOpen(false)
      navigate(casePath(result.caseId), { state: { alreadyPromoted: result.alreadyPromoted, accepted: !result.alreadyPromoted } })
    } catch (promotionError) {
      setActionError({ failure: plainFailure(promotionError, 'action'), accepting: true })
      setConfirmOpen(false)
    } finally { mutation.current = false; setPromoting(false) }
  }

  async function rejectConcern() {
    const reason = rejectReason.trim()
    if (rejecting || !concern || !reason) return
    if (!canDecide) return
    if (mutation.current) return
    mutation.current = true
    const activeRequest = request.current
    setRejecting(true)
    setActionError(null)
    try {
      const { decision } = await rejectConsumerConcern(concern.reportId, reason)
      if (activeRequest !== request.current) return
      setRejectOpen(false)
      setRejectReason('')
      setConcern({ ...concern, decision })
      setJustRejected(true)
    } catch (rejectionError) {
      setActionError({ failure: plainFailure(rejectionError, 'action'), accepting: false })
      setRejectOpen(false)
    } finally { mutation.current = false; setRejecting(false) }
  }

  function addRejectReason(text) {
    setRejectReason((current) => (current.trim() ? `${current.trim()} ${text}.` : `${text}.`).slice(0, REJECT_LIMIT))
    reasonField.current?.focus()
  }

  if (!isBfarAdmin) return null
  if (!AUTHORITY_CASES_RUNTIME_ENABLED) return <Disabled embedded={embedded} />

  const Root = embedded ? 'section' : 'main'
  const decisionReady = concern?.reportId === reportId

  return (
    <Root className={`consumer-intake ${embedded ? 'consumer-intake--embedded' : 'page'}`}>
      {reportId && <BackLink to={listPath}>Back to intake</BackLink>}
      <AboutData environment={ENVIRONMENT} summary="Reporter contact details stay hidden.">
        <p><strong>{AUTHORITY_CASES_IS_CLOUD ? 'Configured for the shared Consumer cloud-test intake.' : 'Local Consumer authority emulator.'}</strong> {AUTHORITY_RUNTIME_MESSAGE}</p>
        <p>The service returns saved concerns and checks the recorded intake decision when you accept or reject one. Retrying acceptance opens the existing linked case. Reporter contacts stay protected and are never displayed in this queue.</p>
        {reportId && <p>Reporter contacts are protected and may be accessed only by BFAR through an approved follow-up workflow. LGU and Inspectors do not receive them. This concern remains linked to its Consumer scan even though images are not shown; secure evidence viewing is not yet enabled at intake. Anonymous owner UID, evidence paths, precise GPS, and temporary model class/confidence are excluded.</p>}
      </AboutData>
      {!hasIntakePermission && (
        <Notice
          tone="warning"
          title="This account cannot record intake decisions yet."
          action={<button type="button" className="btn btn-outline btn-sm" onClick={() => refreshProfile().catch(() => setActionError({ failure: { kind: 'specific', message: 'Unable to refresh permissions. Sign in again.', detail: '' }, accepting: false }))}>Check again</button>}
        >
          Signing in to the portal does not give Consumer permissions. Your account needs an active BFAR permission from the project owner, and the backend decides access.
        </Notice>
      )}
      {actionError && (
        <ServiceAlert failure={actionError.failure}>
          {actionError.accepting && <p>Acceptance retries open the same linked case.</p>}
        </ServiceAlert>
      )}
      {error && !(error.kind === 'access' && !hasIntakePermission) && <ServiceAlert failure={error} onRetry={() => load()} />}
      {refreshError && !error && (
        <ServiceAlert
          failure={refreshError.kind === 'service' ? { ...refreshError, message: 'The list could not be refreshed. It shows the last loaded concerns.' } : refreshError}
          onRetry={() => load(undefined, { silent: true })}
        />
      )}
      {loading ? (reportId ? <DetailSkeleton label="Loading concern…" /> : <IntakeQueue loading concerns={[]} detailPath={detailPath} />) : error ? null : reportId ? (
        decisionReady
          ? <Detail concern={concern} listPath={listPath} onAccept={() => setConfirmOpen(true)} onReject={() => setRejectOpen(true)} busy={promoting || rejecting} canDecide={canDecide} justRejected={justRejected} />
          : <EmptyDetail backPath={listPath} />
      ) : <>
        <IntakeQueue concerns={concerns} detailPath={detailPath} refreshing={refreshing} onRefresh={() => load(undefined, { silent: true })} paged={Boolean(pageToken || nextPageToken)} />
        {(pageToken || nextPageToken) && (
          <div className="consumer-pager">
            {pageToken && <button type="button" className="btn btn-outline btn-sm" onClick={() => setPageToken(null)}>First page of concerns</button>}
            {nextPageToken && <button type="button" className="btn btn-outline btn-sm" onClick={() => setPageToken(nextPageToken)}>Next page of concerns</button>}
          </div>
        )}
      </>}
      <ConfirmDialog
        open={canDecide && confirmOpen}
        onClose={() => !promoting && setConfirmOpen(false)}
        onConfirm={promote}
        title="Accept as an authority case?"
        message="This creates one linked authority case. Reporter status updates depend on the approved backend status service; accepting does not confirm phone notification delivery."
        details={concern ? [
          { label: 'Vendor or stall', value: concern.vendorOrStall || 'Not recorded' },
          { label: 'Market', value: concern.marketName || 'Not recorded' },
          { label: 'Reason', value: reasonLabel(concern.reason) },
        ] : []}
        confirmLabel="Accept as authority case"
        pendingLabel="Accepting…"
        pending={promoting}
      />
      <Modal
        open={canDecide && rejectOpen}
        onClose={() => !rejecting && setRejectOpen(false)}
        title="Do not accept this concern?"
        size="md"
        footer={<><button type="button" className="btn btn-outline" onClick={() => setRejectOpen(false)} disabled={rejecting}>Cancel</button><button type="button" className="btn btn-danger-outline" onClick={rejectConcern} disabled={rejecting || !rejectReason.trim()}>{rejecting ? 'Recording…' : 'Do not accept'}</button></>}
      >
        <div className="intake-reject-form">
          <p>Write a short internal reason. The reporter never sees it; they only receive the privacy-safe status “Not accepted”.</p>
          <div className="consumer-chips" role="group" aria-label="Common reasons">
            {REJECT_REASONS.map((text) => <button key={text} type="button" className="consumer-chip" onClick={() => addRejectReason(text)}>{text}</button>)}
          </div>
          <label>
            <span>Internal reason</span>
            <textarea ref={reasonField} className="consumer-textarea" rows={4} maxLength={REJECT_LIMIT} required aria-describedby="intake-reject-count" value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} placeholder="Example: The report does not identify a Pasig Public Market vendor or stall." />
          </label>
          <small id="intake-reject-count">{rejectReason.length}/{REJECT_LIMIT}</small>
        </div>
      </Modal>
    </Root>
  )
}

function Disabled({ embedded = false }) {
  const Root = embedded ? 'section' : 'main'
  return <Root className={`consumer-intake ${embedded ? 'consumer-intake--embedded' : 'page'}`}><Notice title="Consumer Intake is disabled.">{AUTHORITY_RUNTIME_MESSAGE}</Notice></Root>
}

function IntakeQueue({ concerns, loading = false, refreshing = false, onRefresh, detailPath, paged = false }) {
  const showMarket = spansMarkets(concerns, (item) => item.marketName)
  const rows = concerns.map((item) => intakeRow(item, { path: detailPath(item.reportId), showMarket }))
  return (
    <ReportQueue
      title="Saved Consumer concerns"
      count={concerns.length}
      noun="concern"
      action={onRefresh && (
        <button type="button" className="btn btn-outline btn-sm report-queue__refresh" disabled={refreshing} onClick={onRefresh}>
          <FiRefreshCw aria-hidden="true" className={refreshing ? 'is-spinning' : undefined} /> {refreshing ? 'Refreshing…' : 'Refresh'}
        </button>
      )}
      loading={loading}
      loadingText={loading ? 'loading concerns…' : paged ? 'this page' : ''}
      groups={rows.length ? [{ id: 'action', label: 'Waiting for your decision', items: rows }] : []}
      emptyText="No saved concerns are waiting in this environment. New ones appear here automatically."
    />
  )
}

function Detail({ concern, listPath, onAccept, onReject, busy, canDecide, justRejected }) {
  // The service may report other decisions; only an undecided concern is awaiting BFAR.
  const statusKey = !concern.decision ? 'prototype_saved' : concern.decision === 'rejected' ? 'rejected' : null
  const status = statusKey ? consumerStatus(statusKey) : { label: 'Decision recorded', tone: 'neutral' }
  const backLink = useRef(null)
  // The Do not accept button disappears with the dialog, so focus lands on the next step.
  useEffect(() => { if (justRejected) backLink.current?.focus() }, [justRejected])
  return (
    <article className="intake-panel consumer-detail" aria-labelledby="consumer-detail-title">
      <header className="consumer-detail__header">
        <div>
          <h2 id="consumer-detail-title">{concern.vendorOrStall || 'Vendor not identified'}</h2>
          <p className="consumer-detail__meta">
            <span>{concern.marketName || 'Market not recorded'}</span>
            <span>Saved {formatConsumerDate(concern.createdAt)}</span>
          </p>
        </div>
        <StatusBadge status={statusKey || 'decided'} label={status.label} tone={status.tone} />
      </header>
      <ConcernSummary reason={concern.reason} description={concern.description} />
      {statusKey && <ConsumerWorkflow status={statusKey} compact />}
      <section className="authority-case-actions" aria-labelledby="intake-decision-title" aria-busy={busy}>
        <h3 id="intake-decision-title">Decision</h3>
        {statusKey === 'rejected' ? (
          <Notice
            tone="success"
            title="Marked as not accepted."
            action={<Link ref={backLink} className="btn btn-primary btn-sm" to={listPath}>Back to intake</Link>}
          >
            The reporter only sees the status “Not accepted”.
          </Notice>
        ) : !statusKey ? <p>A decision is already recorded for this concern.</p> : canDecide ? <>
          <p>Accepting creates one linked case. Not accepting needs a short internal reason.</p>
          <div className="intake-actions">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={onAccept}>{busy ? 'Working…' : 'Accept as authority case'}</button>
            <button type="button" className="btn btn-outline" disabled={busy} onClick={onReject}>Do not accept</button>
          </div>
        </> : <p>A signed active BFAR account is required to record an intake decision.</p>}
      </section>
      <details className="consumer-more">
        <summary>More details</summary>
        <dl className="consumer-facts">
          <Fact label="Report ID" value={concern.reportId} />
          <Fact label="Photo estimate" value="Uncertain estimate" />
        </dl>
      </details>
    </article>
  )
}

function EmptyDetail({ backPath }) {
  return (
    <div className="intake-panel consumer-empty">
      <p>Concern not found.</p>
      <Link className="btn btn-outline btn-sm" to={backPath}>Back to intake</Link>
    </div>
  )
}

function Fact({ label, value }) { return <div><dt>{label}</dt><dd>{value}</dd></div> }

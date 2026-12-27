import { useEffect, useRef, useState } from 'react'
import ConfirmDialog from '../../../components/ConfirmDialog.jsx'
import { useAuth } from '../../../context/AuthContext.jsx'
import { listActiveInspectors } from '../../../services/firestoreService.js'
import { AUTHORITY_CASES_RUNTIME_MODE, transitionAuthorityCase } from '../../../services/authorityCasesBoundary.js'
import { createCaseCommand, transitionJournal } from '../../../services/authorityTransitionClient.js'
import { CASE_ACTIONS, LGU_ACTIONS, permittedCaseActions } from '../../../services/consumerAuthorityPolicy.js'
import { plainFailure } from '../consumer-intake/consumerDisplay.js'

export default function AuthorityCaseActions({ record, user, lguView }) {
  const { logout } = useAuth()
  const [inspectors, setInspectors] = useState([])
  const [inspectorId, setInspectorId] = useState('')
  const [inspectorError, setInspectorError] = useState('')
  const [lguAction, setLguAction] = useState('')
  const [lguRemarks, setLguRemarks] = useState('')
  const [command, setCommand] = useState(null)
  const [confirmed, setConfirmed] = useState(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [needsSignIn, setNeedsSignIn] = useState(false)
  const busy = useRef(false)
  const mounted = useRef(true)
  const attempted = useRef(false)
  const journal = useRef(null)
  const [journalReady, setJournalReady] = useState(false)
  const actor = { uid: user?.uid, role: user?.consumerPermissions?.role }
  const actions = permittedCaseActions(record, actor)

  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    try {
      journal.current = transitionJournal(window.sessionStorage, `${AUTHORITY_CASES_RUNTIME_MODE}:${user.uid}:${record.caseId}`)
      const saved = journal.current.read()
      if (saved && (saved.caseId !== record.caseId || (lguView && saved.transition !== 'record_lgu_decision'))) {
        throw new Error('Retained action does not match this case.')
      }
      if (saved) { attempted.current = true; setCommand(saved) }
      setJournalReady(true)
      return journal.current.onConfirmed(result => {
        setConfirmed(result); setCommand(null); setError(''); setNeedsSignIn(false)
      })
    } catch { setError('Unconfirmed action storage is unavailable or invalid. Preserve this tab and contact the project owner before sending another action.') }
  }, [user.uid, record.caseId, lguView])
  useEffect(() => {
    if (!actions.includes('assign_inspector')) return undefined
    let active = true
    listActiveInspectors().then(next => { if (active) setInspectors(next) }).catch(() => {
      if (active) setInspectorError('Active inspectors could not be loaded. Refresh the case to retry; assignment is unavailable.')
    })
    return () => { active = false }
  }, [record.caseId, record.status, actor.role])

  function prepare(transition) {
    try {
      const inspector = inspectors.find(item => item.id === inspectorId)
      const assignment = transition === 'assign_inspector' && inspector
        ? { inspectorId: inspector.id, inspectorName: inspector.name || inspector.displayName || 'Inspector' } : null
      const details = CASE_ACTIONS[transition].details === 'lgu_decision'
        ? { action: lguAction, remarks: lguRemarks.trim() } : null
      setCommand(createCaseCommand(record, transition, assignment, undefined, details))
      setError(''); setConfirmed(null); setNeedsSignIn(false); attempted.current = false
    } catch (prepareError) { setError(plainFailure(prepareError, 'action')) }
  }
  async function submit() {
    if (busy.current || !command || !journalReady) return
    if (!attempted.current && (command.expectedVersion !== record.version || !actions.includes(command.transition))) {
      setCommand(null)
      setError('The recorded case or your permissions changed. Review the case before preparing another action.')
      return false
    }
    busy.current = true; attempted.current = true; setPending(true); setError('')
    const submittedJournal = journal.current
    try {
      // Persist before sending. No token, private Consumer facts or evidence is stored.
      try { submittedJournal.save(command) }
      catch { throw Object.assign(new Error(), { code: 'request-storage-unavailable' }) }
      const result = await transitionAuthorityCase(command)
      try { submittedJournal.confirm(command, result) }
      catch {
        if (mounted.current) {
          setConfirmed(result); setCommand(null); setJournalReady(false)
          setError('The server confirmed this action, but this tab could not clear its retained request. Restore session storage and refresh before preparing another action.')
        }
      }
    } catch (actionError) {
      if (mounted.current) {
        setNeedsSignIn(actionError?.code === 'recent-sign-in-required')
        setError(plainFailure(actionError, 'action'))
      }
    } finally { busy.current = false; if (mounted.current) setPending(false) }
    // ConfirmDialog otherwise calls onClose after our promise settles, which
    // would discard an unconfirmed command even when its response was lost.
    return false
  }
  const marketAdmin = user?.role === 'market_admin'
  const remarks = lguRemarks.trim()
  const remarksReady = remarks.length >= 10 && remarks.length <= 500
  const decisionReady = Boolean(lguAction) && remarksReady
  const forward = actions.filter(transition => !CLOSING_ACTIONS.has(transition))
  const closing = actions.filter(transition => CLOSING_ACTIONS.has(transition))
  const blocked = transition => pending
    || (transition === 'assign_inspector' && (!inspectorId || Boolean(inspectorError)))
    || (transition === 'record_lgu_decision' && !decisionReady)
  const actionButton = (transition, style) => <button key={transition} type="button" className={`btn ${style}`} disabled={blocked(transition)} onClick={() => prepare(transition)}>{CASE_ACTIONS[transition].label}</button>
  const confirmDetails = command ? [
    { label: 'Vendor or stall', value: record.vendorOrStall },
    { label: 'Inspector', value: command.assignment?.inspectorName },
    { label: 'Action taken', value: LGU_ACTIONS[command.details?.action] },
    { label: 'Recorded version', value: marketAdmin ? null : command.expectedVersion },
  ].filter(item => item.value !== undefined && item.value !== null && item.value !== '') : []
  return <section className="authority-case-actions" aria-labelledby="case-actions-title" aria-busy={pending}>
    <h3 id="case-actions-title">Actions</h3>
    {marketAdmin && <p>You can record the LGU decision if your account has permission for this market and the case is still awaiting action. BFAR-NCR closes the case after reviewing it.</p>}
    {error && <div role="alert" className="consumer-inline-error">
      <p>{error.message ?? error}</p>
      {error.detail && <details className="consumer-alert__detail"><summary>Technical details</summary><p>{error.detail}</p></details>}
    </div>}
    {confirmed && <p role="status" className="consumer-inline-success">{CONFIRMED[confirmed.status] || 'Action confirmed'}. {record.version < confirmed.version ? 'Waiting for the case to update…' : 'The case is up to date.'}</p>}
    {!command && journalReady && !(confirmed && record.version < confirmed.version) && <>
      {actions.includes('assign_inspector') && <label className="consumer-field">Active inspector<select className="select-input" value={inspectorId} onChange={event => setInspectorId(event.target.value)}><option value="">Select an inspector</option>{inspectors.map(item => <option key={item.id} value={item.id}>{item.name || item.displayName || 'Inspector'}</option>)}</select></label>}
      {inspectorError && <p role="alert" className="consumer-inline-error">{inspectorError}</p>}
      {actions.includes('record_lgu_decision') && <div className="lgu-decision-form">
        <label className="consumer-field">Action taken<select className="select-input" required value={lguAction} onChange={event => setLguAction(event.target.value)}><option value="">Select the action taken</option>{Object.entries(LGU_ACTIONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="consumer-field">Decision remarks<textarea className="consumer-textarea" rows={4} maxLength={500} required aria-describedby="lgu-remarks-help" value={lguRemarks} onChange={event => setLguRemarks(event.target.value)} placeholder="Explain the decision for BFAR-NCR (10–500 characters)." /></label>
        <small id="lgu-remarks-help">{remarks.length}/500 · at least 10 characters. Remarks go to BFAR-NCR only; the reporter never sees them.</small>
      </div>}
      {forward.length > 0 && <div className="intake-actions">{forward.map(transition => actionButton(transition, 'btn-primary'))}</div>}
      {closing.length > 0 && <div className="authority-case-actions__close">
        {forward.length > 0 && <p className="authority-case-actions__or">Or close the case</p>}
        <div className="intake-actions">{closing.map(transition => actionButton(transition, 'btn-outline'))}</div>
      </div>}
      {!actions.length && <p>{marketAdmin ? 'No action is available for your account on this case.' : waitingMessage(record.status)}</p>}
    </>}
    {command && attempted.current && !pending && <div className="authority-case-actions__retained" role="status">
      {needsSignIn ? (
        <button type="button" className="btn btn-primary" onClick={logout}>Sign in again</button>
      ) : (
        <>
          <p>This request has not been confirmed. {marketAdmin ? 'Retry to check the same action.' : 'Retrying sends the same request ID, version and payload.'} Review the recorded case before abandoning a request; it may already have completed.</p>
          <button type="button" className="btn btn-primary" onClick={submit}>Retry same action</button>
        </>
      )}
      <button type="button" className="btn btn-outline" onClick={() => { try { journal.current.clear(); setCommand(null); setError(''); setNeedsSignIn(false) } catch { setError('Unable to clear the retained request. Keep this tab and retry later.') } }}>Abandon retained request</button>
    </div>}
    <ConfirmDialog
      open={Boolean(command) && !attempted.current}
      title={command ? `${CASE_ACTIONS[command.transition].label}?` : 'Confirm action'}
      message={marketAdmin
        ? 'Send this decision to BFAR-NCR? It cannot be changed afterwards.'
        : `${CONSEQUENCES[command?.transition] || ''} It counts as done only after the server confirms it.`.trim()}
      details={confirmDetails}
      danger={Boolean(command) && CLOSING_ACTIONS.has(command.transition)}
      confirmLabel={command ? CASE_ACTIONS[command.transition].label : 'Confirm action'}
      pendingLabel="Waiting for server…"
      pending={pending}
      onConfirm={submit}
      onClose={() => { if (!busy.current) setCommand(null) }}
    />
    {pending && <p role="status">Waiting for server confirmation…</p>}
  </section>
}

// Closing a case ends it, so these stay secondary to the step forward and
// confirm in the danger style.
const CLOSING_ACTIONS = new Set(['close_without_investigation', 'close_no_violation', 'close_with_warning'])

// What each BFAR action does, for its confirmation.
const CONSEQUENCES = {
  assign_inspector: 'Next, the investigation can start.',
  close_without_investigation: 'This closes the case without an investigation. No Inspector will be assigned.',
  start_investigation: 'This marks the investigation as started.',
  forward_to_lgu: 'This sends the case to the LGU to record its decision.',
  close_no_violation: 'This closes the case with no violation recorded.',
  close_with_warning: 'This closes the case and records that a warning was issued.',
  close_after_lgu: 'This closes the case after the LGU decision.',
}

// Confirmation wording by the status the server reports.
const CONFIRMED = {
  assigned: 'Inspector assigned',
  closed_without_investigation: 'Case closed without investigation',
  in_progress: 'Investigation started',
  investigation_submitted: 'Findings submitted',
  forwarded_lgu: 'Forwarded to LGU',
  closed_no_violation: 'Case closed — no violation',
  closed_with_warning: 'Case closed — warning issued',
  lgu_decided: 'LGU decision recorded',
  closed_lgu_action: 'Case closed',
}

// Explains whose turn it is when this account has no action on the case.
function waitingMessage(status) {
  return ({
    in_progress: 'Waiting for the assigned Inspector to submit the investigation findings.',
    forwarded_lgu: 'Waiting for the Pasig LGU to record its decision. BFAR closes the case afterwards.',
  })[status] || 'No workflow action is available for this signed role and recorded status.'
}

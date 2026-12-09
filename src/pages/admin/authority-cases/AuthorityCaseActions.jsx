import { useEffect, useRef, useState } from 'react'
import ConfirmDialog from '../../../components/ConfirmDialog.jsx'
import { useAuth } from '../../../context/AuthContext.jsx'
import { listActiveInspectors } from '../../../services/firestoreService.js'
import { AUTHORITY_CASES_RUNTIME_MODE, authorityErrorMessage, transitionAuthorityCase } from '../../../services/authorityCasesBoundary.js'
import { createCaseCommand, transitionJournal } from '../../../services/authorityTransitionClient.js'
import { CASE_ACTIONS, LGU_ACTIONS, permittedCaseActions } from '../../../services/consumerAuthorityPolicy.js'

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
    } catch (prepareError) { setError(authorityErrorMessage(prepareError)) }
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
        setError(authorityErrorMessage(actionError))
      }
    } finally { busy.current = false; if (mounted.current) setPending(false) }
    // ConfirmDialog otherwise calls onClose after our promise settles, which
    // would discard an unconfirmed command even when its response was lost.
    return false
  }
  const marketAdmin = user?.role === 'market_admin'
  const remarksReady = lguRemarks.trim().length >= 10 && lguRemarks.trim().length <= 500
  const decisionReady = Boolean(lguAction) && remarksReady
  return <section className="authority-case-actions" aria-label="Consumer case actions" aria-busy={pending}>
    <h3>Actions</h3>
    <p>{marketAdmin ? 'You can record the LGU decision if your account has permission for this market and the case is still awaiting action. BFAR-NCR closes the case after reviewing it.' : 'Every action is checked by the Consumer backend against your signed role, current account, market, assignment and case version.'}</p>
    {error && <p role="alert">{error}</p>}
    {confirmed && <p role="status">{marketAdmin ? 'Action confirmed: ' : 'Server confirmed '}{CASE_ACTIONS[Object.keys(CASE_ACTIONS).find(name => CASE_ACTIONS[name].to === confirmed.status)]?.label} {!marketAdmin && `(version ${confirmed.version})`}. {record.version < confirmed.version ? 'Waiting for the recorded case to update…' : 'The recorded case is up to date.'}</p>}
    {!command && journalReady && !(confirmed && record.version < confirmed.version) && <>
      {actions.includes('assign_inspector') && <label>Active inspector<select className="select-input" value={inspectorId} onChange={event => setInspectorId(event.target.value)}><option value="">Select an inspector</option>{inspectors.map(item => <option key={item.id} value={item.id}>{item.name || item.displayName || 'Inspector'}</option>)}</select></label>}
      {inspectorError && <p role="alert">{inspectorError}</p>}
      {actions.includes('record_lgu_decision') && <div className="lgu-decision-form">
        <label>Action taken<select className="select-input" value={lguAction} onChange={event => setLguAction(event.target.value)}><option value="">Select the action taken</option>{Object.entries(LGU_ACTIONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>Decision remarks<textarea rows={4} maxLength={500} value={lguRemarks} onChange={event => setLguRemarks(event.target.value)} placeholder="Explain the decision for BFAR-NCR (10–500 characters)." /></label>
        <small>{lguRemarks.trim().length}/500. Remarks go to BFAR-NCR only; the reporter never sees them.</small>
      </div>}
      <div className="intake-actions">{actions.map(transition => <button key={transition} className="btn btn-primary" disabled={pending || (transition === 'assign_inspector' && (!inspectorId || Boolean(inspectorError))) || (transition === 'record_lgu_decision' && !decisionReady)} onClick={() => prepare(transition)}>{CASE_ACTIONS[transition].label}</button>)}</div>
      {!actions.length && <p>{marketAdmin ? 'No action is available for your account on this case.' : waitingMessage(record.status)}</p>}
    </>}
    {command && attempted.current && !pending && <div role="status">
      {needsSignIn ? (
        <button className="btn btn-primary" onClick={logout}>Sign in again</button>
      ) : (
        <>
          <p>This request has not been confirmed. {marketAdmin ? 'Retry to check the same action.' : 'Retrying sends the same request ID, version and payload.'} Review the recorded case before abandoning a request; it may already have completed.</p>
          <button className="btn btn-primary" onClick={submit}>Retry same action</button>
        </>
      )}
      <button className="btn btn-outline" onClick={() => { try { journal.current.clear(); setCommand(null); setError(''); setNeedsSignIn(false) } catch { setError('Unable to clear the retained request. Keep this tab and retry later.') } }}>Abandon retained request</button>
    </div>}
    <ConfirmDialog open={Boolean(command) && !attempted.current} title={command ? `${CASE_ACTIONS[command.transition].label}?` : 'Confirm action'} message={marketAdmin ? 'Send this decision to BFAR-NCR? It cannot be changed afterwards.' : `Apply this action to recorded version ${command?.expectedVersion ?? ''}? Only a confirmed server response establishes completion.`} confirmLabel="Confirm action" pendingLabel="Waiting for server…" pending={pending} onConfirm={submit} onClose={() => { if (!busy.current) setCommand(null) }} />
    {pending && <p role="status">Waiting for server confirmation…</p>}
  </section>
}

// Explains whose turn it is when this account has no action on the case.
function waitingMessage(status) {
  return ({
    in_progress: 'Waiting for the assigned Inspector to submit the investigation findings.',
    forwarded_lgu: 'Waiting for the Pasig LGU to record its decision. BFAR closes the case afterwards.',
  })[status] || 'No workflow action is available for this signed role and recorded status.'
}

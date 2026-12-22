import { useEffect, useState } from 'react'
import { FiCheckCircle, FiCornerUpLeft, FiSend, FiUserPlus, FiXCircle } from 'react-icons/fi'
import ConfirmDialog from '../../../components/ConfirmDialog.jsx'
import { listActiveInspectors, transitionReport } from '../../../services/firestoreService.js'
import { getReportCode } from '../../../utils/reportCode.js'
import { isReportAssignable } from '../../../utils/reportRecord.js'
import { CLOSE_OUTCOMES, noteError, NOTE_MAX, permittedReportActions } from '../../../utils/reportWorkflow.js'

const ACTIONS = {
  start_review: { label: 'Start review', icon: FiCheckCircle, primary: true, title: 'Start reviewing this report?', message: 'This records that BFAR-NCR has received the report.', receipt: 'BFAR-NCR receipt acknowledged', next: 'Check the evidence, then request a revision, forward the report to the LGU, or close it.', audit: 'Started BFAR report review' },
  assign: { label: 'Assign inspector', icon: FiUserPlus, primary: true, title: 'Assign this report to an inspector?', message: 'The assignment will be saved on the shared report record.', receipt: 'Inspector assignment recorded', next: 'Record when field validation starts.', audit: 'Assigned inspector to report' },
  start_validation: { label: 'Mark validation started', icon: FiCheckCircle, primary: true, title: 'Mark field validation as started?', message: 'This records that the assigned inspector is validating the report.', receipt: 'Field validation started', next: 'Review the inspector’s findings, then forward the report or close it.', audit: 'Started report field validation' },
  request_revision: { label: 'Request revision', icon: FiCornerUpLeft, note: 'What needs to be corrected?', title: 'Request a revision?', message: 'The reason below is sent to the reporter. A submitted report can’t be edited in the Inspector app, so ask for a new corrected report.', receipt: 'Revision requested', next: 'When the corrected report arrives, close this one as replaced. You can also resume the review.', audit: 'Requested report revision' },
  resume_review: { label: 'Resume review', icon: FiCheckCircle, primary: true, title: 'Resume reviewing this report?', message: 'Use this when you have the information you asked for.', receipt: 'Review resumed', next: 'Forward the report to the LGU or close it.', audit: 'Resumed BFAR report review' },
  forward_lgu: { label: 'Forward to LGU', icon: FiSend, primary: true, title: 'Forward this report to Pasig LGU?', message: 'Pasig LGU will receive this report and decide what action to take.', receipt: 'Report forwarded to Pasig LGU', next: 'Pasig LGU acknowledges the report, then records a decision or returns it.', audit: 'Forwarded report to Pasig LGU' },
  close: { label: 'Close report', icon: FiXCircle, note: 'Explanation', danger: true, title: 'Close this report without LGU action?', message: 'The explanation below is sent to the reporter. A closed report can’t be reopened here.', receipt: 'Report closed by BFAR-NCR', next: 'No further action is needed.', audit: 'Closed report without LGU action' },
}

const nameOf = (inspector) => inspector.name || inspector.displayName || inspector.email || `Inspector ${inspector.id.slice(0, 6)}`

export default function BfarWorkflowPanel({ report, reporter, user, canonicalFields, onReceipt }) {
  const assignable = isReportAssignable(report)
  const permitted = permittedReportActions(report, 'bfar_admin')
  const canAssign = permitted.includes('assign')
  const [inspectors, setInspectors] = useState([])
  const [inspectorId, setInspectorId] = useState(report.assignedInspectorId || '')
  const [loadError, setLoadError] = useState('')
  const [selected, setSelected] = useState('')
  const [note, setNote] = useState('')
  const [outcome, setOutcome] = useState('')
  const [error, setError] = useState('')
  const action = ACTIONS[selected]
  const inspector = inspectors.find((item) => item.id === inspectorId)
  const hasRecipient = Boolean(reporter.uid && reporter.role)

  useEffect(() => {
    if (!canAssign) return undefined
    let active = true
    listActiveInspectors()
      .then((items) => active && setInspectors(items))
      .catch((item) => active && setLoadError(item.message || 'Unable to load inspectors.'))
    return () => { active = false }
  }, [canAssign])

  useEffect(() => { setInspectorId(report.assignedInspectorId || '') }, [report.assignedInspectorId])

  function open(name) {
    setNote('')
    setOutcome('')
    setError('')
    setSelected(name)
  }

  async function confirm() {
    const reason = note.trim()
    const problem = selected === 'close' && !outcome ? 'Choose an outcome.' : action.note ? noteError(reason) : ''
    if (problem) { setError(problem); return false }
    const actor = { uid: user?.uid || '', name: user?.name || 'BFAR-NCR Admin', role: 'bfar_admin' }
    if (!actor.uid) { setError('Your session could not be verified. Sign in again and retry.'); return false }

    const data = { ...canonicalFields }
    let notification = null
    const notify = (type, title, conclusion, priority) => hasRecipient ? {
      type, title, priority, conclusion, message: reason,
      reportId: report.id, reportCode: getReportCode(report),
      recipientUid: reporter.uid, recipientRole: reporter.role,
      sentByUid: actor.uid, sentByName: actor.name,
    } : null
    if (selected === 'start_review') data.reviewedBy = actor
    if (selected === 'forward_lgu') data.forwardedBy = actor
    if (selected === 'assign') Object.assign(data, { assignedInspectorId: inspector.id, assignedInspectorName: nameOf(inspector) })
    if (selected === 'request_revision') {
      data.revisionRequest = { reason, requestedBy: actor }
      notification = notify('REPORT_REVISION_REQUESTED', 'Revision requested', 'Revision requested', 'high')
    }
    if (selected === 'close') {
      data.bfarDecision = { outcome, reason, decidedBy: actor }
      notification = notify('REPORT_COMPLETED', 'Report closed', CLOSE_OUTCOMES[outcome], 'normal')
      if (notification) data.reporterUpdate = { conclusion: CLOSE_OUTCOMES[outcome], message: reason, recipientUid: reporter.uid, recipientRole: reporter.role, sentByUid: actor.uid, sentByName: actor.name }
    }

    setError('')
    try {
      await transitionReport(report.id, selected, 'bfar_admin', data, {
        actorId: actor.uid,
        actorName: actor.name,
        action: action.audit,
        details: `${getReportCode(report)}${outcome ? ` — ${CLOSE_OUTCOMES[outcome]}` : ''}`,
        category: 'Report Management',
        marketId: 'pasig',
      }, notification)
    } catch (item) {
      setError(String(item?.code || '').includes('permission-denied')
        ? 'Firestore refused this step. Ask the project owner to check your account and the live report rules.'
        : item?.message || 'Unable to save this step.')
      return false
    }
    onReceipt({
      title: action.receipt,
      details: [
        ...(outcome ? [{ label: 'Outcome', value: CLOSE_OUTCOMES[outcome] }] : []),
        ...(action.note ? [{ label: 'Reporter', value: hasRecipient ? 'Notified in the app' : 'Not notified — no account on this report' }] : []),
        { label: 'Completed by', value: actor.name },
      ],
      nextStep: action.next,
    })
    return true
  }

  return <>
    <p className="workflow-guidance">{guidance(report)}</p>
    {report.status === 'needs-revision' && <WorkflowNote title="Revision requested" text={report.revisionRequest?.reason || 'No reason was recorded.'} />}
    {report.status === 'under-review' && report.lguReturn && <WorkflowNote title="Returned by Pasig LGU" text={report.lguReturn.reason} />}
    {report.bfarDecision && <WorkflowNote title={`Closed by BFAR-NCR — ${CLOSE_OUTCOMES[report.bfarDecision.outcome] || 'Outcome not recorded'}`} text={report.bfarDecision.reason} />}
    {canAssign && <label className="detail-field">
      <span>Assigned inspector</span>
      <select value={inspectorId} onChange={(event) => setInspectorId(event.target.value)}>
        <option value="">Choose an active inspector…</option>
        {inspectors.map((item) => <option key={item.id} value={item.id}>{nameOf(item)}</option>)}
      </select>
    </label>}
    {loadError && <p className="reports-error" role="alert">{loadError}</p>}
    {permitted.length > 0 && <div className="review-action-row report-workflow-actions">
      {permitted.map((name) => {
        const { label, icon: Icon, primary } = ACTIONS[name]
        const reassign = name === 'assign' && report.assignedInspectorId
        return <button key={name} type="button" className={`btn btn-sm ${primary && !reassign ? 'btn-primary' : 'btn-outline'}`} onClick={() => open(name)} disabled={name === 'assign' && (!inspector || inspectorId === report.assignedInspectorId)}>
          <Icon /> {reassign ? 'Change inspector' : label}
        </button>
      })}
    </div>}

    <ConfirmDialog
      open={Boolean(action)}
      onClose={() => { setSelected(''); setError('') }}
      onConfirm={confirm}
      title={action?.title}
      message={action?.message}
      details={[
        { label: 'Report', value: getReportCode(report) },
        ...(selected === 'assign' && inspector ? [{ label: 'Inspector', value: nameOf(inspector) }] : []),
        ...(action?.note ? [{ label: 'Reporter', value: hasRecipient ? reporter.name : 'No account on this report — nobody will be notified' }] : []),
      ]}
      confirmLabel={action?.label}
      pendingLabel="Saving…"
      danger={action?.danger}
      error={error}
    >
      {selected === 'close' && <label className="detail-field"><span>Outcome</span>
        <select value={outcome} onChange={(event) => { setOutcome(event.target.value); setError('') }}>
          <option value="">Choose an outcome…</option>
          {Object.entries(CLOSE_OUTCOMES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>}
      {action?.note && <label className="detail-field"><span>{action.note}</span>
        <textarea rows={4} maxLength={NOTE_MAX} value={note} onChange={(event) => { setNote(event.target.value); setError('') }} placeholder="At least 10 characters. Leave out confidential vendor details." />
      </label>}
    </ConfirmDialog>
  </>

  function guidance({ status }) {
    if (status === 'submitted') return assignable ? 'Choose an inspector to validate this report, or close it.' : 'Start the review to record that BFAR-NCR received this report.'
    if (status === 'assigned') return 'An inspector is assigned. Record when field validation starts.'
    if (status === 'in progress') return 'Field validation is under way. When it is finished, forward the report or close it.'
    if (status === 'under-review') return 'Check the evidence, then choose the next step.'
    if (status === 'needs-revision') return 'Waiting for corrected information from the reporter.'
    if (status === 'forwarded-lgu') return 'Waiting for Pasig LGU to acknowledge this report.'
    if (status === 'under-lgu-action') return 'Pasig LGU is deciding what action to take.'
    return report.lguAction ? 'The LGU decision has been received. Send the conclusion to the reporter below.' : 'This report is closed.'
  }
}

export function WorkflowNote({ title, text }) {
  return <div className="workflow-note"><strong>{title}</strong><p>{text}</p></div>
}

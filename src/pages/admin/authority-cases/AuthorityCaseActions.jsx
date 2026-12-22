import { useEffect, useMemo, useState } from 'react'
import { FiCheckCircle, FiPlay, FiSend, FiUserCheck, FiXCircle } from 'react-icons/fi'
import ActionReceiptModal from '../../../components/ActionReceiptModal.jsx'
import ConfirmDialog from '../../../components/ConfirmDialog.jsx'
import { subscribeInspectorProfiles } from '../../../services/firestoreService.js'
import {
  AUTHORITY_TRANSITIONS_READY,
  authorityErrorMessage,
  authorityTransitionAllowed,
  authorityTransitionLabel,
  authorityTransitionNextStep,
  buildAuthorityTransitionCommand,
  clearPendingAuthorityTransition,
  isUncertainAuthorityTransitionError,
  loadPendingAuthorityTransition,
  savePendingAuthorityTransition,
  transitionAuthorityCase,
} from '../../../services/authorityCasesBoundary.js'

const ACTIONS = Object.freeze({
  assign_inspector: Object.freeze({
    title: 'Assign this Consumer case?',
    message: 'The selected Inspector will become responsible for validating this concern.',
    confirmLabel: 'Assign Inspector',
    pendingLabel: 'Assigning…',
    icon: FiUserCheck,
  }),
  start_investigation: Object.freeze({
    title: 'Start investigation?',
    message: 'This records that the assigned Consumer case is now under active validation.',
    confirmLabel: 'Start investigation',
    pendingLabel: 'Starting…',
    icon: FiPlay,
  }),
  forward_to_lgu: Object.freeze({
    title: 'Forward this case to the Pasig LGU?',
    message: 'The case will enter the Pasig LGU decision queue and become visible to authorized market administrators.',
    confirmLabel: 'Forward to LGU',
    pendingLabel: 'Forwarding…',
    icon: FiSend,
  }),
  close_no_violation: Object.freeze({
    title: 'Close without a recorded violation?',
    message: 'This ends the authority workflow without forwarding the case to the LGU. The Consumer will receive a privacy-safe closed status.',
    confirmLabel: 'Close case',
    pendingLabel: 'Closing…',
    danger: true,
    icon: FiXCircle,
  }),
  resolve: Object.freeze({
    title: 'Resolve this Consumer case?',
    message: 'This records the Pasig LGU decision as complete and sends a privacy-safe resolved status to the Consumer workflow.',
    confirmLabel: 'Resolve case',
    pendingLabel: 'Resolving…',
    icon: FiCheckCircle,
  }),
})

export default function AuthorityCaseActions({ record, user }) {
  const [inspectors, setInspectors] = useState([])
  const [selectedInspectorId, setSelectedInspectorId] = useState('')
  const [inspectorsLoading, setInspectorsLoading] = useState(false)
  const [inspectorError, setInspectorError] = useState('')
  const [pendingTransition, setPendingTransition] = useState('')
  const [pendingCommand, setPendingCommand] = useState(null)
  const [actionError, setActionError] = useState('')
  const [receipt, setReceipt] = useState(null)

  const availableTransitions = useMemo(
    () => Object.keys(ACTIONS).filter((transition) => authorityTransitionAllowed(record, user, transition)),
    [record, user],
  )

  useEffect(() => {
    if (user?.role !== 'bfar_admin' || record?.status !== 'submitted') {
      setInspectors([])
      setSelectedInspectorId('')
      setInspectorsLoading(false)
      setInspectorError('')
      return undefined
    }

    setInspectorsLoading(true)
    return subscribeInspectorProfiles(
      (profiles) => {
        const eligibleByAuthUid = new Map()
        profiles
          .filter((profile) => String(profile.accountStatus || profile.status || '').toLowerCase() === 'active')
          .filter((profile) => !profile.marketId || profile.marketId === record.marketId)
          .forEach((profile) => {
            const authUid = String(profile.authUid || profile.id || '').trim()
            if (!authUid) return
            const candidate = {
              id: authUid,
              profileId: profile.id,
            name: profile.name || profile.displayName || profile.email || 'Unnamed Inspector',
            employeeId: profile.employeeId || profile.inspectorCode || '',
            }
            const current = eligibleByAuthUid.get(authUid)
            const candidateIsCanonical = candidate.profileId === authUid
            const currentIsCanonical = current?.profileId === authUid
            if (!current || (candidateIsCanonical && !currentIsCanonical)) {
              eligibleByAuthUid.set(authUid, candidate)
            }
          })
        const eligible = [...eligibleByAuthUid.values()]
          .sort((a, b) => a.name.localeCompare(b.name))
        setInspectors(eligible)
        setSelectedInspectorId((current) => eligible.some((item) => item.id === current) ? current : '')
        setInspectorsLoading(false)
        setInspectorError('')
      },
      () => {
        setInspectorsLoading(false)
        setInspectorError('Active Inspector profiles could not be loaded. Check the connection and try again.')
      },
    )
  }, [record?.marketId, record?.status, user?.role])

  useEffect(() => {
    const caseId = record?.caseId || record?.id
    const saved = loadPendingAuthorityTransition(user?.uid, caseId)
    if (saved && Number(record?.version) > Number(saved.expectedVersion)) {
      clearPendingAuthorityTransition(user?.uid, caseId)
    }
  }, [record?.caseId, record?.id, record?.version, user?.uid])

  if (!availableTransitions.length) return null

  const selectedInspector = inspectors.find((item) => item.id === selectedInspectorId) || null
  const confirmation = ACTIONS[pendingTransition]

  function requestTransition(transition) {
    setActionError('')
    if (transition === 'assign_inspector' && !selectedInspector) {
      setInspectorError('Select an active Inspector before assigning this case.')
      return
    }
    try {
      const caseId = record.caseId || record.id
      const candidate = buildAuthorityTransitionCommand({
        caseId,
        expectedVersion: record.version,
        transition,
        inspector: selectedInspector,
      })
      const saved = loadPendingAuthorityTransition(user?.uid, caseId)
      const reusable = saved
        && saved.expectedVersion === candidate.expectedVersion
        && saved.transition === candidate.transition
        && JSON.stringify(saved.assignment) === JSON.stringify(candidate.assignment)
      const command = reusable ? saved : candidate
      savePendingAuthorityTransition(user?.uid, command)
      setPendingCommand(command)
      setPendingTransition(transition)
    } catch (error) {
      setActionError(authorityErrorMessage(error))
    }
  }

  async function confirmTransition() {
    try {
      if (!pendingCommand) throw new Error('The authority action is unavailable. Review the case and try again.')
      const result = await transitionAuthorityCase(pendingCommand)
      clearPendingAuthorityTransition(user?.uid, pendingCommand.caseId)
      setReceipt({
        title: authorityTransitionLabel(pendingTransition),
        reference: result?.caseId || record.caseId || record.id,
        details: [
          { label: 'New status', value: pretty(result?.status) },
          { label: 'Case version', value: String(result?.version || record.version + 1) },
          ...(pendingTransition === 'assign_inspector'
            ? [{ label: 'Inspector', value: selectedInspector.name }]
            : []),
        ],
        nextStep: authorityTransitionNextStep(pendingTransition),
      })
      setActionError('')
      return true
    } catch (error) {
      if (!isUncertainAuthorityTransitionError(error)) {
        clearPendingAuthorityTransition(user?.uid, pendingCommand?.caseId || record.caseId || record.id)
      }
      setActionError(authorityErrorMessage(error))
      return false
    }
  }

  return <section className="authority-actions" aria-labelledby="authority-actions-title">
    <div className="authority-actions__heading">
      <div>
        <p className="workspace-kicker">AUTHORIZED WORKFLOW ACTION</p>
        <h3 id="authority-actions-title">Manage this Consumer case</h3>
      </div>
      <span>Version {record.version}</span>
    </div>

    {!AUTHORITY_TRANSITIONS_READY && <p className="authority-actions__notice" role="status">
      Authority actions are safely disabled until Firebase Web App Check is configured for this portal.
    </p>}

    {availableTransitions.includes('assign_inspector') && <div className="authority-assignment">
      <label htmlFor="authority-inspector">
        <span>Assigned Inspector</span>
        <select
          id="authority-inspector"
          className="select-input"
          value={selectedInspectorId}
          onChange={(event) => {
            setSelectedInspectorId(event.target.value)
            setInspectorError('')
          }}
          disabled={!AUTHORITY_TRANSITIONS_READY || inspectorsLoading}
        >
          <option value="">{inspectorsLoading ? 'Loading active Inspectors…' : 'Select an active Inspector'}</option>
          {inspectors.map((inspector) => <option key={inspector.id} value={inspector.id}>
            {inspector.name}{inspector.employeeId ? ` · ${inspector.employeeId}` : ''}
          </option>)}
        </select>
      </label>
      <button
        type="button"
        className="btn btn-primary"
        onClick={() => requestTransition('assign_inspector')}
        disabled={!AUTHORITY_TRANSITIONS_READY || inspectorsLoading || !inspectors.length}
      >
        <FiUserCheck /> Assign Inspector
      </button>
    </div>}

    {inspectorError && <p className="authority-actions__error" role="alert">{inspectorError}</p>}

    <div className="authority-actions__buttons">
      {availableTransitions.filter((transition) => transition !== 'assign_inspector').map((transition) => {
        const action = ACTIONS[transition]
        const Icon = action.icon
        return <button
          key={transition}
          type="button"
          className={`btn ${action.danger ? 'btn-danger-outline' : 'btn-primary'}`}
          onClick={() => requestTransition(transition)}
          disabled={!AUTHORITY_TRANSITIONS_READY}
        >
          <Icon /> {action.confirmLabel}
        </button>
      })}
    </div>

    <p className="authority-actions__hint">
      Every action is verified by the trusted authority service, version-checked, and recorded in the append-only case audit trail.
    </p>

    <ConfirmDialog
      open={Boolean(confirmation)}
      onClose={() => { setPendingTransition(''); setPendingCommand(null); setActionError('') }}
      onConfirm={confirmTransition}
      title={confirmation?.title}
      message={confirmation?.message}
      confirmLabel={confirmation?.confirmLabel}
      pendingLabel={confirmation?.pendingLabel}
      danger={confirmation?.danger}
      error={actionError}
      details={confirmation ? [
        { label: 'Case', value: record.caseId || record.id },
        { label: 'Current status', value: pretty(record.status) },
        ...(pendingTransition === 'assign_inspector' && selectedInspector
          ? [{ label: 'Inspector', value: selectedInspector.name }]
          : []),
      ] : []}
    />
    <ActionReceiptModal open={Boolean(receipt)} onClose={() => setReceipt(null)} {...receipt} />
  </section>
}

function pretty(value) {
  return String(value || 'Not recorded').replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

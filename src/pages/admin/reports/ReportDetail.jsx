import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import {
  FiArrowLeft,
  FiCalendar,
  FiCheckCircle,
  FiClock,
  FiExternalLink,
  FiFileText,
  FiImage,
  FiMapPin,
  FiMessageSquare,
  FiSend,
  FiShield,
  FiUser,
  FiUserPlus,
} from 'react-icons/fi'
import ActionReceiptModal from '../../../components/ActionReceiptModal.jsx'
import ConfirmDialog from '../../../components/ConfirmDialog.jsx'
import StatusBadge from '../../../components/StatusBadge.jsx'
import { getReports } from '../../../data/reports.js'
import { useAuth } from '../../../context/AuthContext.jsx'
import {
  listActiveInspectors,
  sendReporterUpdate,
  subscribeRecord,
  updateReportWithAudit,
} from '../../../services/firestoreService.js'
import { getReportCode } from '../../../utils/reportCode.js'
import {
  assessMarketLocation,
  googleMapsView,
  PASIG_PUBLIC_MARKET_GEOFENCE,
} from '../../../utils/locationIntegrity.js'
import {
  isReportAssignable,
  normalizeReportRecord,
  reportSourceLabel,
} from '../../../utils/reportRecord.js'
import LguCaseInformation from '../authority-cases/LguCaseInformation.jsx'
import { isLguReportVisible, vendorOrStall } from './lguReports.js'
import './ReportDetail.css'

const PUBLIC_CONCLUSIONS = [
  'Resolved — corrective action completed',
  'Resolved — reported concern addressed',
  'Resolved — follow-up monitoring scheduled',
  'Closed — no further action required',
]

export default function ReportDetail() {
  const { reportId } = useParams()
  const { user, isBfarAdmin, isFirebaseEnabled } = useAuth()
  const [liveReport, setLiveReport] = useState(undefined)
  const [creatorProfile, setCreatorProfile] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isFirebaseEnabled) return undefined
    return subscribeRecord(
      'reports',
      reportId,
      setLiveReport,
      (firebaseError) => {
        // Firestore refuses the LGU a report that BFAR has not forwarded.
        if (!isBfarAdmin && firebaseError.code === 'permission-denied') setLiveReport(null)
        else setError(firebaseError.message || 'Unable to load this report.')
      },
    )
  }, [isBfarAdmin, isFirebaseEnabled, reportId])

  useEffect(() => {
    const creatorUid = liveReport?.createdBy?.uid
    if (!isFirebaseEnabled || !isBfarAdmin || !creatorUid) {
      setCreatorProfile(null)
      return undefined
    }
    return subscribeRecord('users', creatorUid, setCreatorProfile, () => setCreatorProfile(null))
  }, [isBfarAdmin, isFirebaseEnabled, liveReport?.createdBy?.uid])

  const record = isFirebaseEnabled ? liveReport : getReports().find((item) => item.id === reportId)
  const report = useMemo(() => {
    if (!record) return record
    const normalized = normalizeReportRecord(record)
    if (!creatorProfile) return normalized
    return {
      ...normalized,
      createdBy: {
        ...(normalized.createdBy || {}),
        name: creatorProfile.name || creatorProfile.displayName || creatorProfile.email || 'Inspector',
        email: creatorProfile.email || normalized.createdBy?.email || '',
      },
    }
  }, [creatorProfile, record])

  if (!isBfarAdmin && liveReport && liveReport.id !== reportId) return <main className="report-detail page">Loading report…</main>
  if (isFirebaseEnabled && liveReport === undefined) return <main className="report-detail page">Loading report…</main>
  if (!report) return <Navigate to="/reports" replace />

  return isBfarAdmin
    ? <BfarReportReview report={report} user={user} error={error} isFirebaseEnabled={isFirebaseEnabled} />
    : isLguReportVisible(report, user)
      ? <LguReportAction key={reportId} report={report} user={user} error={error} updatedAt={record.updatedAt} />
      : <Navigate to="/reports" replace />
}

function BfarReportReview({ report, user, error, isFirebaseEnabled }) {
  const assignable = isReportAssignable(report)
  const workflowLocked = ['forwarded-lgu', 'under-lgu-action', 'resolved'].includes(report.status)
  const missingCanonicalFields = report.compatibility?.canonicalFieldsMissing || []
  const needsCanonicalRepair = isFirebaseEnabled && missingCanonicalFields.length > 0
  const [inspectors, setInspectors] = useState([])
  const [assignedInspectorId, setAssignedInspectorId] = useState(report.assignedInspectorId || '')
  const [status, setStatus] = useState(report.status || 'submitted')
  const [isSaving, setSaving] = useState(false)
  const [message, setMessage] = useState(error)
  const [conclusion, setConclusion] = useState(report.reporterUpdate?.conclusion || '')
  const [reporterMessage, setReporterMessage] = useState(report.reporterUpdate?.message || '')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [workflowConfirmOpen, setWorkflowConfirmOpen] = useState(false)
  const [workflowError, setWorkflowError] = useState('')
  const [receipt, setReceipt] = useState(null)
  const [outcomeError, setOutcomeError] = useState('')
  const reporter = reporterOf(report)

  useEffect(() => {
    if (!assignable) return undefined
    let active = true
    listActiveInspectors()
      .then((items) => active && setInspectors(items))
      .catch((item) => active && setMessage(item.message || 'Unable to load inspectors.'))
    return () => { active = false }
  }, [assignable])

  useEffect(() => {
    setAssignedInspectorId(report.assignedInspectorId || '')
    setStatus(report.status || 'submitted')
  }, [report])

  useEffect(() => {
    if (!report.reporterUpdate) return
    setConclusion(report.reporterUpdate.conclusion || '')
    setReporterMessage(report.reporterUpdate.message || '')
  }, [report.reporterUpdate])

  async function saveWorkflow() {
    const selectedInspector = inspectors.find((item) => item.id === assignedInspectorId)
    if (assignable && !selectedInspector) {
      setWorkflowError('Choose an active inspector before saving.')
      return false
    }
    const inspector = selectedInspector || { id: '', name: 'Field inspector submission' }
    const firstAssignment = assignable && !report.assignedInspectorId
    const nextStatus = firstAssignment ? 'assigned' : status
    const canonicalFields = canonicalReportFields(report)
    const workflowUpdate = assignable
      ? {
        ...canonicalFields,
        assignedInspectorId: inspector.id,
        assignedInspectorName: displayName(inspector),
        status: nextStatus,
      }
      : { ...canonicalFields, status: nextStatus }
    if (nextStatus === 'forwarded-lgu') {
      workflowUpdate.forwardedBy = {
        uid: user.uid || 'bfar-admin',
        name: user.name || 'BFAR-NCR Admin',
        role: 'bfar_admin',
      }
    }
    if (nextStatus === 'under-review') {
      workflowUpdate.reviewedBy = {
        uid: user.uid || 'bfar-admin',
        name: user.name || 'BFAR-NCR Admin',
        role: 'bfar_admin',
      }
    }
    setSaving(true)
    setMessage('')
    setWorkflowError('')
    try {
      await updateReportWithAudit(
        report.id,
        workflowUpdate,
        {
          actorId: user.uid || 'bfar-admin',
          actorName: user.name || 'BFAR-NCR Admin',
          action: needsCanonicalRepair
            ? 'Completed legacy report fields'
            : firstAssignment ? 'Assigned inspector to report' : 'Updated inspection report',
          details: `${titleOf(report)} — ${displayName(inspector)} · ${nextStatus}`,
          category: 'Report Management',
          marketId: 'pasig',
        },
      )
      setMessage(needsCanonicalRepair
        ? 'The report now contains the required Pasig market fields and is available to the LGU escalation query.'
        : firstAssignment
        ? 'Inspector assignment saved in Firestore. Mobile assignment sync can be enabled when the updated report module is added to the inspector app.'
        : 'Report workflow updated.')
      setReceipt({
        title: workflowReceiptTitle({ assignable, firstAssignment, nextStatus, needsCanonicalRepair }),
        reference: getReportCode(report),
        details: [
          { label: 'Status', value: statusLabel(nextStatus) },
          { label: 'Authority', value: 'BFAR-NCR' },
          { label: 'Completed by', value: user.name || 'BFAR-NCR Admin' },
          { label: 'Recorded', value: formatDate(new Date().toISOString()) },
        ],
        nextStep: workflowNextStep(nextStatus),
      })
      return true
    } catch (item) {
      setWorkflowError(reportWorkflowError(item))
      return false
    } finally {
      setSaving(false)
    }
  }

  function requestWorkflowConfirmation() {
    const selectedInspector = inspectors.find((item) => item.id === assignedInspectorId)
    if (assignable && !selectedInspector) {
      setMessage('Choose an active inspector before saving.')
      return
    }
    setMessage('')
    setWorkflowError('')
    setWorkflowConfirmOpen(true)
  }

  async function sendConclusion() {
    const cleanMessage = reporterMessage.trim()
    setOutcomeError('')

    if (!user?.uid) {
      setOutcomeError('Your administrator session could not be verified. Sign in again and retry.')
      return false
    }
    if (!reporter.uid || !reporter.role) {
      setOutcomeError('This report does not contain a valid reporter account ID. Confirm the source record before sending.')
      return false
    }
    if (!conclusion) {
      setOutcomeError('Select a public conclusion before sending.')
      return false
    }
    if (cleanMessage.length < 20) {
      setOutcomeError('Add a short, useful explanation of at least 20 characters.')
      return false
    }
    if (cleanMessage.length > 800) {
      setOutcomeError('Keep the reporter message within 800 characters.')
      return false
    }

    const senderName = user.name || 'BFAR-NCR Admin'
    try {
      await sendReporterUpdate(
        report.id,
        {
          message: cleanMessage,
          conclusion,
          recipientUid: reporter.uid,
          recipientRole: reporter.role,
          sentByUid: user.uid,
          sentByName: senderName,
        },
        {
          reportId: report.id,
          reportCode: getReportCode(report),
          recipientUid: reporter.uid,
          recipientRole: reporter.role,
          conclusion,
          message: cleanMessage,
          sentByUid: user.uid,
          sentByName: senderName,
        },
        {
          actorId: user.uid,
          actorName: senderName,
          action: 'Sent LGU case conclusion to reporter',
          details: `${getReportCode(report)} — ${reporter.role} reporter notified`,
          category: 'Report Communication',
          marketId: report.marketId || 'pasig',
        },
      )
      setMessage(`Conclusion sent securely to ${reporter.name}.`)
      setReceipt({
        title: 'Conclusion delivered to the reporter',
        reference: getReportCode(report),
        details: [
          { label: 'Recipient', value: `${reporter.name} · ${roleLabel(reporter.role)}` },
          { label: 'Sent by', value: senderName },
          { label: 'Recorded', value: formatDate(new Date().toISOString()) },
        ],
        nextStep: 'The reporter can view the conclusion in their private notification inbox.',
      })
      return true
    } catch (item) {
      setOutcomeError(item.message || 'Unable to send the conclusion.')
      return false
    }
  }

  return <main className="report-detail bfar-report-review page">
    <Crumb label="Back to report management" report={report} />
    <Summary report={report} kicker="BFAR-NCR REPORT REVIEW" />
    <div className="report-detail__layout">
      <div className="report-detail__main">
        <InfoCard title="Completeness and report details" icon={FiFileText}>
          <div className="detail-facts detail-facts--vendor">
            <Fact label="Submitted by" value={report.createdBy?.name || report.reporter || 'Field inspector'} />
            <Fact label="Vendor" value={report.vendorName || 'Not recorded'} />
            <Fact label="Stall number" value={report.stallNumber || 'Not recorded'} />
            <Fact label="Contact number" value={report.contactNumber || 'Not recorded'} />
            <Fact label="Market" value={marketOf(report)} icon={<FiMapPin />} />
            <Fact label="Report source" value={reportSourceLabel(report)} />
          </div>
          <p className="finding-note">{report.description || report.issue || 'No report description recorded.'}</p>
          {report.actionTaken && <p className="finding-note"><strong>Inspector action:</strong> {report.actionTaken}</p>}
        </InfoCard>

        {report.assessment && <InspectionEvidence assessment={report.assessment} />}

        <InfoCard title={assignable ? 'Field validation assignment' : 'BFAR review workflow'} icon={FiShield}>
          {!assignable && <p className="workflow-guidance">{workflowLocked ? (report.status === 'resolved' ? 'The LGU decision has been received. Review it below and communicate the approved conclusion to the original reporter.' : 'This case is awaiting a decision from the Pasig Public Market administrator.') : 'This report was submitted by an inspector and does not require reassignment. Review the evidence before forwarding a valid case to the LGU.'}</p>}
          <label className="detail-field" hidden={!assignable}>
            <span>Assigned inspector</span>
            <select value={assignedInspectorId} onChange={(event) => setAssignedInspectorId(event.target.value)}>
              <option value="">Choose an active inspector…</option>
              {inspectors.map((inspector) => <option key={inspector.id} value={inspector.id}>{displayName(inspector)}</option>)}
            </select>
          </label>
          <label className="detail-field">
            <span>{assignable ? 'Assignment status' : 'BFAR disposition'}</span>
            <select value={status} onChange={(event) => setStatus(event.target.value)} disabled={workflowLocked || (assignable && !report.assignedInspectorId)}>
              <option value="submitted">Submitted</option>
              {!assignable && <option value="under-review">Under BFAR Review</option>}
              {!assignable && <option value="needs-revision">Needs Revision</option>}
              {assignable && <option value="assigned">Assigned</option>}
              {assignable && <option value="in progress">In Progress</option>}
              <option value="forwarded-lgu">Forwarded to LGU</option>
              {report.status === 'resolved' && <option value="resolved">Resolved by LGU</option>}
            </select>
          </label>
          <div className="review-action-row">
            {workflowLocked && needsCanonicalRepair && <button className="btn btn-primary btn-sm" onClick={requestWorkflowConfirmation} disabled={isSaving}><FiCheckCircle /> {isSaving ? 'Completing record…' : 'Complete record for LGU'}</button>}
            <button className="btn btn-primary btn-sm" onClick={requestWorkflowConfirmation} disabled={workflowLocked || isSaving || (assignable && !assignedInspectorId)}>
              {assignable ? <FiUserPlus /> : <FiCheckCircle />} {workflowLocked ? (report.status === 'resolved' ? 'Resolved by LGU' : 'Awaiting LGU decision') : isSaving ? 'Saving…' : assignable ? report.assignedInspectorId ? 'Save workflow' : 'Assign inspector' : status === 'forwarded-lgu' ? 'Forward to LGU' : 'Save BFAR review'}
            </button>
          </div>
          {message && <p className="bfar-review-status">{message}</p>}
        </InfoCard>

        {report.status === 'resolved' && report.lguAction && <InfoCard title="Communicate the LGU conclusion" icon={FiMessageSquare}>
          <ReporterOutcome
            report={report}
            reporter={reporter}
            conclusion={conclusion}
            reporterMessage={reporterMessage}
            onConclusionChange={setConclusion}
            onMessageChange={setReporterMessage}
            onSend={() => { setOutcomeError(''); setConfirmOpen(true) }}
          />
        </InfoCard>}
      </div>

      <aside className="report-detail__side">
        <InfoCard title="Workflow status" icon={FiClock}><History report={report} /></InfoCard>
        <InfoCard title="Current record" icon={FiUser}>
          <dl className="metadata">
            <Fact label="Assigned inspector" value={report.assignedInspectorName || 'Unassigned'} />
            <Fact label="Status" value={statusLabel(report.status)} />
            <Fact label="Submitted" value={formatDate(report.createdAt || report.date)} />
          </dl>
        </InfoCard>
      </aside>
    </div>

    <ConfirmDialog
      open={workflowConfirmOpen}
      onClose={() => { setWorkflowConfirmOpen(false); setWorkflowError('') }}
      onConfirm={saveWorkflow}
      title={workflowConfirmationTitle({ assignable, report, status })}
      message={workflowConfirmationMessage({ assignable, report, status })}
      details={workflowConfirmationDetails({ assignable, report, status, assignedInspectorId, inspectors })}
      confirmLabel={workflowConfirmationLabel({ assignable, report, status })}
      pendingLabel="Saving…"
      error={workflowError}
    />

    <ConfirmDialog
      open={confirmOpen}
      onClose={() => { setConfirmOpen(false); setOutcomeError('') }}
      onConfirm={sendConclusion}
      title="Send conclusion to reporter?"
      message={`This will publish the reviewed conclusion to ${reporter.name}. Internal LGU remarks will not be included.`}
      details={[
        { label: 'Report', value: getReportCode(report) },
        { label: 'Recipient', value: `${reporter.name} · ${roleLabel(reporter.role)}` },
        { label: 'Conclusion', value: conclusion || 'Not selected' },
      ]}
      confirmLabel="Send conclusion"
      pendingLabel="Sending…"
      error={outcomeError}
    />
    <ActionReceiptModal
      open={!!receipt}
      onClose={() => setReceipt(null)}
      {...receipt}
    />
  </main>
}

function InspectionEvidence({ assessment }) {
  const sensor = assessment.sensor || {}
  const location = assessment.location || {}
  const hasLocation = Number.isFinite(Number(location.latitude))
    && Number.isFinite(Number(location.longitude))
    && !(Number(location.latitude) === 0 && Number(location.longitude) === 0)
  const detectedParts = assessment.detectedParts || []

  return <InfoCard title="Inspection evidence" icon={FiImage}>
    <div className="inspection-evidence">
      {assessment.imageUrl ? (
        <img className="inspection-evidence__image" src={assessment.imageUrl} alt={`${assessment.fishType} inspection evidence`} />
      ) : (
        <div className="inspection-evidence__image inspection-evidence__image--empty">
          <FiImage />
          <span>{assessment.localImagePath ? 'The captured image is stored only on the inspector device.' : 'No inspection image was attached.'}</span>
        </div>
      )}
      <dl className="inspection-evidence__facts">
        <Fact label="Fish species" value={assessment.fishType} />
        <Fact label="Freshness" value={assessment.freshness} />
        <Fact label="Assessment result" value={assessment.overallStatus} />
        <Fact label="Model confidence" value={assessment.confidence === null ? 'Not recorded' : `${assessment.confidence}%`} />
        <Fact label="Shelf life" value={assessment.shelfLife === null ? 'Not recorded' : withUnit(assessment.shelfLife, 'hours')} />
        <Fact label="Storage recommendation" value={assessment.storageRecommendation} />
        <Fact label="Temperature" value={withUnit(sensor.temperature, '°C')} />
        <Fact label="Humidity" value={withUnit(sensor.humidity, '%')} />
        <Fact label="Ammonia" value={evidenceValue(sensor.ammonia)} />
        <Fact label="Gas resistance" value={withUnit(sensor.gasResistance, 'kΩ')} />
        <Fact label="GPS coordinates" value={hasLocation ? `${location.latitude}, ${location.longitude}` : 'Not recorded'} />
        <Fact label="Captured" value={assessment.timestamp ? formatDate(assessment.timestamp) : 'Not recorded'} />
      </dl>
    </div>
    <div className="inspection-evidence__detections">
      <strong>Detected parts</strong>
      <span>{detectedParts.length ? detectedParts.map((part) => part.class || part.name).filter(Boolean).join(', ') || `${detectedParts.length} detections` : 'No detected-part evidence recorded.'}</span>
    </div>
    <LocationIntegrity location={location} />
  </InfoCard>
}

function LocationIntegrity({ location }) {
  const result = assessMarketLocation(location)
  const map = googleMapsView(result, PASIG_PUBLIC_MARKET_GEOFENCE, import.meta.env.VITE_GOOGLE_MAPS_WEB_API_KEY || '')
  const distance = result.distanceMeters === null
    ? 'No usable coordinates were submitted by the mobile app.'
    : `${Math.round(result.distanceMeters)} m from the configured market center`

  return <section className={`location-integrity location-integrity--${result.state}`}>
    <div className="location-integrity__copy">
      <p className="workspace-kicker">LOCATION INTEGRITY</p>
      <h4>{result.label}</h4>
      <p>{distance}</p>
      <dl>
        <Fact label="Assigned market" value={PASIG_PUBLIC_MARKET_GEOFENCE.name} />
        <Fact label="Verification radius" value={`${PASIG_PUBLIC_MARKET_GEOFENCE.radiusMeters} m · provisional`} />
        <Fact label="Submitted coordinates" value={result.state === 'missing' ? 'Not recorded' : `${result.latitude}, ${result.longitude}`} />
      </dl>
      <small>This is a decision-support check, not proof by itself. Confirm the approved market boundary and mobile GPS accuracy before enforcement.</small>
    </div>
    <div className="location-integrity__map">
      <div className="location-integrity__map-heading">
        <span><FiMapPin /> {map.markerLabel}</span>
        <a href={map.openUrl} target="_blank" rel="noreferrer">Open map <FiExternalLink /></a>
      </div>
      {map.configured ? <iframe
        title={`Google Maps location view for ${PASIG_PUBLIC_MARKET_GEOFENCE.name}`}
        src={map.embedUrl}
        loading="lazy"
        allowFullScreen
        referrerPolicy="no-referrer-when-downgrade"
      /> : <div className="location-integrity__map-setup">
        <FiMapPin />
        <strong>Google Maps preview is ready to configure</strong>
        <span>Add the web-restricted Maps Embed API key to display the interactive map here.</span>
        <a className="btn btn-outline btn-sm" href={map.openUrl} target="_blank" rel="noreferrer">Open in Google Maps <FiExternalLink /></a>
      </div>}
      <span className="location-integrity__attribution">Google Maps Platform</span>
    </div>
  </section>
}

function ReporterOutcome({
  report,
  reporter,
  conclusion,
  reporterMessage,
  onConclusionChange,
  onMessageChange,
  onSend,
}) {
  if (report.reporterUpdate?.sentAt) {
    return <div className="reporter-outcome reporter-outcome--sent">
      <div className="reporter-outcome__success"><FiCheckCircle /><span><strong>Conclusion sent</strong><small>{formatDate(report.reporterUpdate.sentAt)} · {report.reporterUpdate.sentByName || 'BFAR-NCR Admin'}</small></span></div>
      <dl className="reporter-outcome__delivery"><Fact label="Recipient" value={`${reporter.name} · ${roleLabel(reporter.role)}`} /><Fact label="Public conclusion" value={report.reporterUpdate.conclusion} /></dl>
      <p className="reporter-outcome__message">{report.reporterUpdate.message}</p>
    </div>
  }

  const canSend = Boolean(
    report.lguAction
    && reporter.uid
    && reporter.role
    && conclusion
    && reporterMessage.trim().length >= 20
    && reporterMessage.trim().length <= 800,
  )

  return <div className="reporter-outcome">
    <div className="reporter-outcome__internal">
      <strong>LGU result for BFAR review</strong>
      <span>{actionLabel(report.lguAction)}</span>
      <p>{report.lguRemarks || 'No LGU remarks were recorded.'}</p>
      <small>Internal LGU remarks are never copied to the reporter automatically.</small>
    </div>
    <div className="reporter-outcome__recipient">
      <FiUser />
      <span><small>Original reporter</small><strong>{reporter.name} · {roleLabel(reporter.role)}</strong></span>
    </div>
    {!reporter.uid && <p className="reporter-outcome__warning" role="alert">This legacy report has no reporter account ID. Add or migrate the original reporter UID before sending a conclusion.</p>}
    <label className="detail-field">
      <span>Public conclusion</span>
      <select value={conclusion} onChange={(event) => onConclusionChange(event.target.value)}>
        <option value="">Choose a safe conclusion…</option>
        {PUBLIC_CONCLUSIONS.map((item) => <option key={item} value={item}>{item}</option>)}
      </select>
    </label>
    <label className="detail-field">
      <span>Message to reporter</span>
      <textarea
        value={reporterMessage}
        maxLength={800}
        onChange={(event) => onMessageChange(event.target.value)}
        placeholder="Summarize the outcome and any next steps without including confidential vendor or enforcement details."
      />
      <small className="reporter-outcome__count">{reporterMessage.length}/800</small>
    </label>
    <div className="reporter-outcome__footer">
      <p>The message is delivered through a private notification record. The consumer never receives the full administrative report.</p>
      <button className="btn btn-primary btn-sm" type="button" disabled={!canSend} onClick={onSend}><FiSend /> Review and send</button>
    </div>
  </div>
}

function LguInspectionEvidence({ assessment }) {
  const { freshness, imageUrl, fishType, sensor, location } = assessment
  const tones = { Fresh: 'fresh', 'Moderately Fresh': 'moderate', 'Not Fresh': 'not-fresh' }
  const hasEstimate = Object.hasOwn(tones, freshness)
  const hasCoordinate = value => value != null && String(value).trim() !== '' && Number.isFinite(Number(value))
  const point = hasCoordinate(location.latitude) && hasCoordinate(location.longitude)
    && Math.abs(location.latitude) <= 90 && Math.abs(location.longitude) <= 180 ? location : {}
  const position = assessMarketLocation(point)
  const map = googleMapsView(position)
  const score = { PASS: 'Lower concern', CONDITIONAL: 'Intermediate concern', FAIL: 'Higher concern' }
  const readings = [
    ['Combined assessment score', score[assessment.overallStatus]],
    ['Model confidence', assessment.confidence != null && `${assessment.confidence}%`],
    ['Estimated shelf life', assessment.shelfLife != null && withUnit(assessment.shelfLife, 'hours')],
    ['Storage recommendation', assessment.storageRecommendation],
    ['Captured', assessment.timestamp && formatDate(assessment.timestamp)],
    ['Detected parts', assessment.detectedParts.map(part => part?.class || part?.name).filter(Boolean).join(', ')],
    ...[['Temperature', sensor.temperature, '°C'], ['Humidity', sensor.humidity, '%'], ['Gas resistance', sensor.gasResistance, 'kΩ']].map(([label, value, unit]) => [
      label, value != null && value !== '' && (Number(value) === 0 ? 'Zero recorded (measurement unconfirmed)' : withUnit(value, unit)),
    ]),
    ['Recorded ammonia indicator', sensor.ammonia],
  ].filter(([, value]) => value !== null && value !== undefined && value !== false && value !== '' && value !== 'Not recorded')

  return <InfoCard title="Inspection evidence" icon={FiImage}>
    <div className="lgu-evidence">
      {imageUrl && <img className="inspection-evidence__image" src={imageUrl} alt="Inspection photo" />}
      <dl className="detail-facts lgu-evidence__facts">
        <Fact label="Photo estimate" value={<StatusBadge status={hasEstimate ? tones[freshness] : 'unknown'} label={hasEstimate ? freshness : 'Uncertain estimate'} />} />
        {fishType !== 'Not recorded' && <Fact label="Fish species" value={fishType} />}
        <Fact label="Inspection location" value={<>
          {position.state === 'missing' ? 'Not recorded' : position.label}
          <a href={map.openUrl} target="_blank" rel="noreferrer">{position.state === 'missing' ? 'View market reference on map' : 'View recorded inspection location'}</a>
        </>} />
      </dl>
      {!imageUrl && <p>{assessment.localImagePath ? 'Photo stored on the inspection device.' : 'No inspection photo available.'}</p>}
    </div>
    {readings.length > 0 && <details className="case-more"><summary>More details</summary>
      <dl className="detail-facts">{readings.map(([label, value]) => <Fact key={label} label={label} value={value} />)}</dl>
    </details>}
  </InfoCard>
}

function LguReportAction({ report, user, error, updatedAt }) {
  const caseResolved = report.status === 'resolved'
  const caseAcknowledged = ['under-lgu-action', 'resolved'].includes(report.status)
  const [action, setAction] = useState(report.lguAction || '')
  const [remarks, setRemarks] = useState(report.lguRemarks || '')
  const [message, setMessage] = useState(error)
  const [isSaving, setSaving] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [acknowledgeOpen, setAcknowledgeOpen] = useState(false)
  const [receipt, setReceipt] = useState(null)
  const [decisionError, setDecisionError] = useState('')

  useEffect(() => {
    setAction(report.lguAction || '')
    setRemarks(report.lguRemarks || '')
  }, [report.lguAction, report.lguRemarks])

  async function acknowledgeCase() {
    if (caseAcknowledged) return true
    setSaving(true)
    setMessage('')
    setDecisionError('')
    try {
      await updateReportWithAudit(
        report.id,
        {
          status: 'under-lgu-action',
          lguAcknowledgedBy: {
            uid: user.uid || 'lgu-admin',
            name: user.name || 'Pasig Public Market Admin',
            role: 'market_admin',
          },
          marketId: 'pasig',
          assignedMarket: 'Pasig Public Market',
        },
        {
          actorId: user.uid || 'lgu-admin',
          actorName: user.name || 'Pasig Public Market Admin',
          action: 'Acknowledged escalated report',
          details: `${getReportCode(report)} — received for LGU action`,
          category: 'LGU Case Action',
          marketId: 'pasig',
        },
      )
      setMessage('Receipt acknowledged. The case is now recorded as under LGU action.')
      setReceipt({
        title: 'Case receipt acknowledged',
        reference: getReportCode(report),
        details: [
          { label: 'Authority', value: 'Pasig Public Market LGU' },
          { label: 'Status', value: 'Under LGU Action' },
          { label: 'Acknowledged by', value: user.name || 'Pasig Public Market Admin' },
          { label: 'Recorded', value: formatDate(new Date().toISOString()) },
        ],
        nextStep: 'Review the evidence, document the enforcement response, and submit the final decision to BFAR-NCR.',
      })
      return true
    } catch (item) {
      setDecisionError(item.message || 'Unable to acknowledge this case.')
      return false
    } finally {
      setSaving(false)
    }
  }

  async function submitDecision() {
    if (!action || caseResolved) return false
    if (remarks.trim().length < 10) {
      setDecisionError('Add a clear decision explanation of at least 10 characters.')
      return false
    }
    setSaving(true)
    setMessage('')
    setDecisionError('')
    try {
      await updateReportWithAudit(
        report.id,
        {
          status: 'resolved',
          lguAction: action,
          lguRemarks: remarks.trim(),
          resolvedBy: {
            uid: user.uid || 'lgu-admin',
            name: user.name || 'Pasig Public Market Admin',
            role: 'market_admin',
          },
          marketId: 'pasig',
          assignedMarket: 'Pasig Public Market',
        },
        {
          actorId: user.uid || 'lgu-admin',
          actorName: user.name || 'Pasig Public Market Admin',
          action: 'Submitted LGU case decision',
          details: `${getReportCode(report)} — ${actionLabel(action)}`,
          category: 'LGU Case Action',
          marketId: 'pasig',
        },
      )
      setMessage('Decision sent to BFAR-NCR.')
      setReceipt({
        title: 'Final LGU decision submitted',
        reference: getReportCode(report),
        details: [
          { label: 'Decision', value: actionLabel(action) },
          { label: 'Sent to', value: 'BFAR-NCR' },
          { label: 'Completed by', value: user.name || 'Pasig Public Market Admin' },
          { label: 'Recorded', value: formatDate(new Date().toISOString()) },
        ],
        nextStep: 'BFAR-NCR will review the LGU decision and communicate the approved conclusion to the original reporter.',
      })
      return true
    } catch (item) {
      setDecisionError(item.message || 'Unable to submit the decision.')
      return false
    } finally {
      setSaving(false)
    }
  }

  return <>
  <main className="report-detail page market-report-detail">
    <div className="report-detail__crumb"><Link to="/reports"><FiArrowLeft /> Back to escalated reports</Link></div>
    <section className="intake-panel intake-detail">
      <LguCaseInformation
        source={report.sourceType === 'inspector' ? 'INSPECTOR ESCALATION' : `${reportSourceLabel(report)} REPORT`.toUpperCase()}
        title={titleOf(report)}
        status={report.status === 'forwarded-lgu' ? 'Awaiting LGU Action' : statusLabel(report.status).replace('Lgu', 'LGU')}
        reference={getReportCode(report)}
        market={marketOf(report)}
        vendor={vendorOrStall(report)}
        reason={report.reason}
        updatedAt={updatedAt}
      />
    </section>
    <div className="report-detail__layout">
      <InfoCard title="Inspection information" icon={FiShield}>
        <dl className="detail-facts detail-facts--inspection">
          <Fact label="Assigned inspector" value={report.assignedInspectorName || 'Awaiting assignment'} />
          <Fact label="Submitted" value={formatDate(report.createdAt)} icon={<FiCalendar />} />
        </dl>
        <p>{report.description || report.issue || 'No inspection details recorded.'}</p>
      </InfoCard>
      <InfoCard title="Action history" icon={FiClock}><History report={report} /></InfoCard>
    </div>
    {report.assessment && <LguInspectionEvidence assessment={report.assessment} />}
    <InfoCard title="Administrative action" icon={FiCheckCircle}>
      {caseResolved ? (
        <dl className="detail-facts lgu-decision">
          <Fact label="Recorded decision" value={report.lguAction ? actionLabel(report.lguAction) : 'Not recorded'} />
          <Fact label="Remarks" value={report.lguRemarks || 'Not recorded'} />
        </dl>
      ) : caseAcknowledged ? (
        <div className="lgu-action">
          <label className="detail-field"><span>Action taken</span>
            <select value={action} onChange={event => setAction(event.target.value)}>
              <option value="">Select an action</option>
              <option value="warning">Issue a written warning</option>
              <option value="remove">Remove product from sale</option>
              <option value="suspend">Suspend vendor operations</option>
            </select>
          </label>
          <label className="detail-field"><span>Remarks</span>
            <textarea value={remarks} onChange={event => setRemarks(event.target.value)} placeholder="Explain your decision in at least 10 characters." />
          </label>
          <button className="btn btn-primary btn-sm" disabled={!action || remarks.trim().length < 10 || isSaving} onClick={() => { setDecisionError(''); setConfirmOpen(true) }}><FiSend /> Submit final decision</button>
        </div>
      ) : (
        <div className="lgu-action">
          <p>Acknowledge receipt to record your decision.</p>
          <button className="btn btn-primary btn-sm" disabled={isSaving} onClick={() => { setDecisionError(''); setAcknowledgeOpen(true) }}><FiCheckCircle /> Acknowledge case</button>
        </div>
      )}
      {message && <p className="bfar-review-status">{message}</p>}
    </InfoCard>
  </main>
  <ConfirmDialog
    open={confirmOpen}
    onClose={() => { setConfirmOpen(false); setDecisionError('') }}
    onConfirm={submitDecision}
    title="Submit the final LGU decision?"
    message="This will resolve the escalated case and send the decision to BFAR-NCR. The action and remarks will become read-only."
    details={[
      { label: 'Report', value: getReportCode(report) },
      { label: 'Decision', value: actionLabel(action) },
      { label: 'Recipient', value: 'BFAR-NCR' },
    ]}
    confirmLabel="Submit decision"
    pendingLabel="Submitting…"
    error={decisionError}
  />
  <ConfirmDialog
    open={acknowledgeOpen}
    onClose={() => { setAcknowledgeOpen(false); setDecisionError('') }}
    onConfirm={acknowledgeCase}
    title="Acknowledge receipt of this case?"
    message="This records that Pasig LGU has received the escalation and started handling it. It does not resolve the case."
    details={[
      { label: 'Report', value: getReportCode(report) },
      { label: 'Market', value: marketOf(report) },
      { label: 'New status', value: 'Under LGU Action' },
    ]}
    confirmLabel="Acknowledge receipt"
    pendingLabel="Acknowledging…"
    error={decisionError}
  />
  <ActionReceiptModal open={!!receipt} onClose={() => setReceipt(null)} {...receipt} />
  </>
}

function Crumb({ label, report }) {
  return <div className="report-detail__crumb"><Link to="/reports"><FiArrowLeft /> {label}</Link><span>{getReportCode(report)} · {reportSourceLabel(report)} report</span></div>
}

function Summary({ report, kicker, statusOverride }) {
  return <div className="report-detail__summary"><div><p className="workspace-kicker">{kicker}</p><h2>{titleOf(report)}</h2><p>{marketOf(report)} · Received {formatDate(report.createdAt || report.date)}</p></div><StatusBadge status={report.status || 'submitted'} label={statusOverride} /></div>
}

function History({ report }) {
  return <ol className="action-history">
    {report.reporterUpdate?.sentAt && <li><strong>Conclusion sent to reporter</strong><span>{report.reporterUpdate.sentByName || 'BFAR-NCR Admin'} · {formatDate(report.reporterUpdate.sentAt)}</span></li>}
    {report.lguAction && <li><strong>LGU action completed</strong><span>{report.resolvedBy?.name || 'Pasig Public Market Admin'} · {actionLabel(report.lguAction)} · {formatDate(report.resolvedAt || report.updatedAt)}</span></li>}
    {report.lguAcknowledgedAt && <li><strong>Received by Pasig LGU</strong><span>{report.lguAcknowledgedBy?.name || 'Pasig Public Market Admin'} · {formatDate(report.lguAcknowledgedAt)}</span></li>}
    {report.forwardedAt && <li><strong>Forwarded to Pasig LGU</strong><span>{report.forwardedBy?.name || 'BFAR-NCR Admin'} · {formatDate(report.forwardedAt)}</span></li>}
    {report.inProgressAt && <li><strong>Field validation started</strong><span>{report.assignedInspectorName || 'Assigned inspector'} · {formatDate(report.inProgressAt)}</span></li>}
    {report.assignedAt && <li><strong>Assigned to {report.assignedInspectorName || 'inspector'}</strong><span>{formatDate(report.assignedAt)}</span></li>}
    {report.bfarAcknowledgedAt && <li><strong>Received by BFAR-NCR</strong><span>{report.reviewedBy?.name || 'BFAR-NCR Admin'} · {formatDate(report.bfarAcknowledgedAt)}</span></li>}
    <li><strong>Report submitted</strong><span>{report.createdBy?.name || 'Field inspector'} · {formatDate(report.createdAt || report.date)}</span></li>
  </ol>
}

function InfoCard({ title, icon: Icon, children }) {
  return <section className="detail-card"><header><span><Icon />{title}</span></header><div className="detail-card__body">{children}</div></section>
}

function Fact({ label, value, icon }) {
  return <div className={`detail-fact ${icon ? 'detail-fact--with-icon' : ''}`}>{icon && <span className="detail-fact__icon">{icon}</span>}<dt>{label}</dt><dd>{value}</dd></div>
}

function reporterOf(report) {
  const rawRole = String(report.createdBy?.role || report.sourceType || report.reporterType || '').toLowerCase()
  const role = rawRole.includes('consumer') ? 'consumer' : rawRole.includes('inspector') ? 'inspector' : ''
  return {
    uid: report.createdBy?.uid || report.reporterId || report.consumerId || '',
    name: report.createdBy?.name || report.reporter || (role === 'consumer' ? 'Consumer reporter' : 'Field inspector'),
    role,
  }
}

function actionLabel(action) {
  return ({ warning: 'Written warning issued', remove: 'Product removed from sale', suspend: 'Vendor operations suspended' })[action]
    || 'LGU conclusion recorded'
}

function roleLabel(role) {
  return role === 'consumer' ? 'Consumer' : role === 'inspector' ? 'Inspector' : 'Unknown reporter'
}

function titleOf(report) { return report.title || report.issue || 'Inspection report' }
function marketOf(report) { return report.assignedMarket || report.location || 'Pasig Public Market' }
function canonicalReportFields(report) {
  return {
    // Audit entries may already show the saved number, so later saves keep it.
    reportCode: report.reportCode || getReportCode(report),
    title: titleOf(report),
    vendorName: report.vendorName || report.vendor?.vendorName || 'Vendor not recorded',
    assignedMarket: 'Pasig Public Market',
    marketId: 'pasig',
    description: report.description || report.inspector?.findings || report.issue || 'No findings recorded.',
    sourceType: report.sourceType || 'inspector',
  }
}
function displayName(inspector) { return inspector.name || inspector.displayName || inspector.email || `Inspector ${inspector.id.slice(0, 6)}` }
function timestampValue(value) { return value?.toMillis?.() || (typeof value === 'string' ? Date.parse(value) || 0 : 0) }
function formatDate(value) { const timestamp = timestampValue(value); return timestamp ? new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(timestamp)) : 'Not recorded' }
function statusLabel(status) { return String(status || 'submitted').replace(/[-_]/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) }
function evidenceValue(value) { return value === null || value === undefined || value === '' ? 'Not recorded' : String(value) }
function withUnit(value, unit) {
  const text = evidenceValue(value)
  if (text === 'Not recorded' || text.toLowerCase().includes(unit.toLowerCase())) return text
  return unit === '%' ? `${text}%` : `${text} ${unit}`
}

function workflowTargetStatus({ assignable, report, status }) {
  return assignable && !report.assignedInspectorId ? 'assigned' : status
}

function workflowConfirmationTitle(context) {
  if (context.report.compatibility?.canonicalFieldsMissing?.length && ['forwarded-lgu', 'under-lgu-action'].includes(context.report.status)) return 'Complete the LGU report record?'
  const nextStatus = workflowTargetStatus(context)
  if (context.assignable && !context.report.assignedInspectorId) return 'Assign this report to an inspector?'
  if (nextStatus === 'under-review') return 'Acknowledge and start BFAR review?'
  if (nextStatus === 'needs-revision') return 'Return this report for revision?'
  if (nextStatus === 'forwarded-lgu') return 'Forward this report to Pasig LGU?'
  return 'Save this workflow update?'
}

function workflowConfirmationMessage(context) {
  if (context.report.compatibility?.canonicalFieldsMissing?.length && ['forwarded-lgu', 'under-lgu-action'].includes(context.report.status)) return 'This will add the required Pasig market fields so the LGU can retrieve the report consistently. Existing inspection evidence will be preserved.'
  const nextStatus = workflowTargetStatus(context)
  if (context.assignable && !context.report.assignedInspectorId) return 'The selected inspector will receive this assignment through the shared reports collection.'
  if (nextStatus === 'under-review') return 'This records that BFAR-NCR has received the report and started reviewing its evidence.'
  if (nextStatus === 'needs-revision') return 'The report will remain with BFAR-NCR and be marked as requiring additional or corrected information.'
  if (nextStatus === 'forwarded-lgu') return 'Pasig LGU will receive this case for acknowledgment and administrative action. Review the report details before continuing.'
  return 'The selected status and workflow details will be saved to the shared report record and audit trail.'
}

function workflowConfirmationDetails({ assignable, report, status, assignedInspectorId, inspectors }) {
  const nextStatus = workflowTargetStatus({ assignable, report, status })
  const details = [
    { label: 'Report', value: getReportCode(report) },
    { label: 'Market', value: marketOf(report) },
    { label: 'New status', value: statusLabel(nextStatus) },
  ]
  if (assignable) {
    const inspector = inspectors.find((item) => item.id === assignedInspectorId)
    details.push({ label: 'Inspector', value: inspector ? displayName(inspector) : 'Not selected' })
  }
  return details
}

function workflowConfirmationLabel(context) {
  if (context.report.compatibility?.canonicalFieldsMissing?.length && ['forwarded-lgu', 'under-lgu-action'].includes(context.report.status)) return 'Complete record'
  const nextStatus = workflowTargetStatus(context)
  if (context.assignable && !context.report.assignedInspectorId) return 'Assign inspector'
  if (nextStatus === 'under-review') return 'Start review'
  if (nextStatus === 'needs-revision') return 'Request revision'
  if (nextStatus === 'forwarded-lgu') return 'Forward to LGU'
  return 'Save update'
}

function workflowReceiptTitle({ assignable, firstAssignment, nextStatus, needsCanonicalRepair }) {
  if (needsCanonicalRepair) return 'Report record completed for LGU access'
  if (assignable && firstAssignment) return 'Inspector assignment recorded'
  if (nextStatus === 'under-review') return 'BFAR-NCR receipt acknowledged'
  if (nextStatus === 'needs-revision') return 'Revision request recorded'
  if (nextStatus === 'forwarded-lgu') return 'Report forwarded to Pasig LGU'
  return 'Report workflow updated'
}

function workflowNextStep(status) {
  if (status === 'assigned') return 'The assigned inspector can now receive and work on this report in the Inspector application.'
  if (status === 'under-review') return 'BFAR-NCR should review the inspection evidence and decide whether the case requires revision or LGU escalation.'
  if (status === 'needs-revision') return 'The report remains open while the required supporting information is completed.'
  if (status === 'forwarded-lgu') return 'Pasig LGU must acknowledge receipt before recording its enforcement decision.'
  return 'The updated status is visible to authorized users in real time.'
}

function reportWorkflowError(error) {
  const denied = String(error?.code || '').includes('permission-denied')
    || /missing or insufficient permissions/i.test(error?.message || '')
  return denied
    ? 'This Inspector report uses the nested mobile schema, but the compatible Firestore forwarding rules are not active yet. Publish the latest firestore.rules file and try again.'
    : error?.message || 'Unable to save the report.'
}

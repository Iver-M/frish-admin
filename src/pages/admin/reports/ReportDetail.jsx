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
} from 'react-icons/fi'
import ActionReceiptModal from '../../../components/ActionReceiptModal.jsx'
import ConfirmDialog from '../../../components/ConfirmDialog.jsx'
import StatusBadge from '../../../components/StatusBadge.jsx'
import { getReports } from '../../../data/reports.js'
import { useAuth } from '../../../context/AuthContext.jsx'
import {
  sendReporterUpdate,
  subscribeRecord,
  transitionReport,
  updateReportWithAudit,
} from '../../../services/firestoreService.js'
import { getReportCode } from '../../../utils/reportCode.js'
import {
  assessMarketLocation,
  googleMapsView,
  PASIG_PUBLIC_MARKET_GEOFENCE,
} from '../../../utils/locationIntegrity.js'
import {
  hasSensorReading,
  isReportAssignable,
  normalizeReportRecord,
  reportSourceLabel,
} from '../../../utils/reportRecord.js'
import LguCaseInformation from '../authority-cases/LguCaseInformation.jsx'
import BfarWorkflowPanel, { WorkflowNote } from './BfarWorkflowPanel.jsx'
import { CLOSE_OUTCOMES, noteError, NOTE_MAX } from '../../../utils/reportWorkflow.js'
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
      (firebaseError) => setError(firebaseError.message || 'Unable to load this report.'),
    )
  }, [isFirebaseEnabled, reportId])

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
  const missingCanonicalFields = report.compatibility?.canonicalFieldsMissing || []
  const needsCanonicalRepair = isFirebaseEnabled && missingCanonicalFields.length > 0
    && ['forwarded-lgu', 'under-lgu-action'].includes(report.status)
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
    if (!report.reporterUpdate) return
    setConclusion(report.reporterUpdate.conclusion || '')
    setReporterMessage(report.reporterUpdate.message || '')
  }, [report.reporterUpdate])

  // Older mobile reports can be missing the market fields the LGU query needs.
  async function completeRecord() {
    setWorkflowError('')
    try {
      await updateReportWithAudit(report.id, canonicalReportFields(report), {
        actorId: user.uid || 'bfar-admin',
        actorName: user.name || 'BFAR-NCR Admin',
        action: 'Completed legacy report fields',
        details: getReportCode(report),
        category: 'Report Management',
        marketId: 'pasig',
      })
      setMessage('The missing market fields were added, so the LGU can find this report.')
      return true
    } catch (item) {
      setWorkflowError(item.message || 'Unable to complete this record.')
      return false
    }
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
          {isFirebaseEnabled
            ? <BfarWorkflowPanel key={report.id} report={report} reporter={reporter} user={user} canonicalFields={canonicalReportFields(report)} onReceipt={(next) => setReceipt({
              ...next,
              reference: getReportCode(report),
              details: [...next.details, { label: 'Recorded', value: formatDate(new Date().toISOString()) }],
            })} />
            : <p className="workflow-guidance">Sample record. Report steps are available when Firebase data is enabled.</p>}
          {needsCanonicalRepair && <button className="btn btn-outline btn-sm" onClick={() => { setWorkflowError(''); setWorkflowConfirmOpen(true) }}><FiCheckCircle /> Complete record for LGU</button>}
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
      onConfirm={completeRecord}
      title="Complete the LGU report record?"
      message="This adds the missing Pasig market fields so the LGU can find the report. The inspection evidence is not changed."
      details={[{ label: 'Report', value: getReportCode(report) }]}
      confirmLabel="Complete record"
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
        <Fact label="Shelf life" value={sensorReading(assessment.shelfLife, 'hours')} />
        <Fact label="Storage recommendation" value={assessment.storageRecommendation} />
        <Fact label="Temperature" value={sensorReading(sensor.temperature, '°C')} />
        <Fact label="Humidity" value={sensorReading(sensor.humidity, '%')} />
        <Fact label="Ammonia" value={ammoniaReading(sensor)} />
        <Fact label="Gas resistance" value={sensorReading(sensor.gasResistance, 'kΩ')} />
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
  const tones = { Fresh: 'fresh', 'Moderately Fresh': 'moderate', 'Not Fresh': 'not-fresh', Spoiled: 'not-fresh' }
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
    ['Estimated shelf life', assessment.shelfLife != null && sensorReading(assessment.shelfLife, 'hours')],
    ['Storage recommendation', assessment.storageRecommendation],
    ['Captured', assessment.timestamp && formatDate(assessment.timestamp)],
    ['Detected parts', assessment.detectedParts.map(part => part?.class || part?.name).filter(Boolean).join(', ')],
    ...[['Temperature', sensor.temperature, '°C'], ['Humidity', sensor.humidity, '%'], ['Gas resistance', sensor.gasResistance, 'kΩ']].map(([label, value, unit]) => [
      label, value != null && value !== '' && sensorReading(value, unit),
    ]),
    ['Recorded ammonia indicator', ammoniaReading(sensor)],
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
  const [returnOpen, setReturnOpen] = useState(false)
  const [returnReason, setReturnReason] = useState('')
  const returned = report.status === 'under-review'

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
      await transitionReport(
        report.id,
        'lgu_acknowledge',
        'market_admin',
        {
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

  async function returnToBfar() {
    const reason = returnReason.trim()
    const problem = noteError(reason)
    if (problem) { setDecisionError(problem); return false }
    const actor = { uid: user.uid || 'lgu-admin', name: user.name || 'Pasig Public Market Admin', role: 'market_admin' }
    setDecisionError('')
    try {
      await transitionReport(
        report.id,
        'lgu_return',
        'market_admin',
        { lguReturn: { reason, returnedBy: actor }, marketId: 'pasig', assignedMarket: 'Pasig Public Market' },
        {
          actorId: actor.uid,
          actorName: actor.name,
          action: 'Returned report to BFAR-NCR',
          details: getReportCode(report),
          category: 'LGU Case Action',
          marketId: 'pasig',
        },
      )
      setMessage('Report returned to BFAR-NCR.')
      return true
    } catch (item) {
      setDecisionError(item.message || 'Unable to return this report.')
      return false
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
      await transitionReport(
        report.id,
        'lgu_decide',
        'market_admin',
        {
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
      {returned ? (
        <WorkflowNote title="Returned to BFAR-NCR" text={report.lguReturn?.reason || 'BFAR-NCR is reviewing this report.'} />
      ) : report.bfarDecision && caseResolved ? (
        <WorkflowNote title={`Closed by BFAR-NCR — ${CLOSE_OUTCOMES[report.bfarDecision.outcome] || 'Outcome not recorded'}`} text="No LGU action is needed." />
      ) : caseResolved ? (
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
              <option value="no-violation">No violation found</option>
            </select>
          </label>
          <label className="detail-field"><span>Remarks</span>
            <textarea value={remarks} onChange={event => setRemarks(event.target.value)} placeholder="Explain your decision in at least 10 characters." />
          </label>
          <button className="btn btn-primary btn-sm" disabled={!action || remarks.trim().length < 10 || isSaving} onClick={() => { setDecisionError(''); setConfirmOpen(true) }}><FiSend /> Submit final decision</button>
          <button className="btn btn-outline btn-sm" type="button" disabled={isSaving} onClick={() => { setReturnReason(''); setDecisionError(''); setReturnOpen(true) }}>Return to BFAR</button>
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
    open={returnOpen}
    onClose={() => { setReturnOpen(false); setDecisionError('') }}
    onConfirm={returnToBfar}
    title="Return this report to BFAR-NCR?"
    message="Use this when the evidence is incomplete or the report is outside the LGU's authority."
    details={[{ label: 'Report', value: getReportCode(report) }]}
    confirmLabel="Return to BFAR"
    pendingLabel="Returning…"
    error={decisionError}
  >
    <label className="detail-field"><span>Reason for BFAR-NCR</span>
      <textarea rows={4} maxLength={NOTE_MAX} value={returnReason} onChange={event => setReturnReason(event.target.value)} placeholder="At least 10 characters." />
    </label>
  </ConfirmDialog>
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
    {report.bfarDecision && <li><strong>Closed by BFAR-NCR</strong><span>{report.bfarDecision.decidedBy?.name || 'BFAR-NCR Admin'} · {CLOSE_OUTCOMES[report.bfarDecision.outcome] || 'Outcome not recorded'} · {formatDate(report.bfarDecision.decidedAt)}</span></li>}
    {report.revisionRequest && <li><strong>Revision requested</strong><span>{report.revisionRequest.requestedBy?.name || 'BFAR-NCR Admin'} · {formatDate(report.revisionRequest.requestedAt)}</span></li>}
    {report.lguReturn && <li><strong>Returned to BFAR-NCR</strong><span>{report.lguReturn.returnedBy?.name || 'Pasig Public Market Admin'} · {formatDate(report.lguReturn.returnedAt)}</span></li>}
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
  return ({ warning: 'Written warning issued', remove: 'Product removed from sale', suspend: 'Vendor operations suspended', 'no-violation': 'No violation found' })[action]
    || 'LGU conclusion recorded'
}

function roleLabel(role) {
  return role === 'consumer' ? 'Consumer' : role === 'inspector' ? 'Inspector' : 'Unknown reporter'
}

function titleOf(report) { return report.title || report.issue || 'Inspection report' }
function marketOf(report) { return report.assignedMarket || report.location || 'Pasig Public Market' }
function canonicalReportFields(report) {
  return {
    reportCode: getReportCode(report),
    title: titleOf(report),
    vendorName: report.vendorName || report.vendor?.vendorName || 'Vendor not recorded',
    assignedMarket: 'Pasig Public Market',
    marketId: 'pasig',
    description: report.description || report.inspector?.findings || report.issue || 'No findings recorded.',
    sourceType: report.sourceType || 'inspector',
  }
}
function timestampValue(value) { return value?.toMillis?.() || (typeof value === 'string' ? Date.parse(value) || 0 : 0) }
function formatDate(value) { const timestamp = timestampValue(value); return timestamp ? new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(timestamp)) : 'Not recorded' }
function statusLabel(status) { return String(status || 'submitted').replace(/[-_]/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) }
function evidenceValue(value) { return value === null || value === undefined || value === '' ? 'Not recorded' : String(value) }
// The Inspector app saves 0 when no sensor is connected.
function sensorReading(value, unit) {
  return value != null && value !== '' && Number(value) === 0 ? 'Zero recorded (measurement unconfirmed)' : withUnit(value, unit)
}
function ammoniaReading(sensor) {
  const text = evidenceValue(sensor.ammonia)
  return text === 'Not recorded' || hasSensorReading(sensor) ? text : `${text} recorded (measurement unconfirmed)`
}
function withUnit(value, unit) {
  const text = evidenceValue(value)
  if (text === 'Not recorded' || text.toLowerCase().includes(unit.toLowerCase())) return text
  return unit === '%' ? `${text}%` : `${text} ${unit}`
}

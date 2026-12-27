import { useEffect, useState } from 'react'
import StatusBadge from '../../../components/StatusBadge.jsx'
import { authorityErrorMessage, getCaseReviewRecords } from '../../../services/authorityCasesBoundary.js'
import { formatConsumerDate, LGU_ACTIONS, RECOMMENDED_ACTIONS, VIOLATION_CATEGORIES } from '../../../services/consumerAuthorityPolicy.js'

// Statuses after the Inspector submitted findings (case flow contract 1.1.0).
const REVIEW_STATUSES = new Set([
  'investigation_submitted', 'forwarded_lgu', 'lgu_decided',
  'closed_no_violation', 'closed_with_warning', 'closed_lgu_action',
])

// BFAR-only. Shows what BFAR needs before forwarding or closing a case.
export default function CaseReviewRecords({ record, user }) {
  const visible = REVIEW_STATUSES.has(record?.status)
  const [state, setState] = useState({ loading: visible, records: null, error: '' })
  useEffect(() => {
    if (!visible) return undefined
    let active = true
    setState({ loading: true, records: null, error: '' })
    getCaseReviewRecords(record.caseId, user)
      .then(records => { if (active) setState({ loading: false, records, error: '' }) })
      .catch(error => { if (active) setState({ loading: false, records: null, error: authorityErrorMessage(error) }) })
    return () => { active = false }
  }, [visible, record?.caseId, record?.version, user])
  if (!visible) return null
  const { loading, records, error } = state
  return <section className="case-review-records" aria-label="Case review records" aria-busy={loading}>
    <div className="case-review-records__block">
      <h3>Investigation findings</h3>
      {loading && <p className="case-review-records__state" role="status">Loading the recorded findings…</p>}
      {error && <p role="alert" className="consumer-inline-error">{error}</p>}
      {records && (records.findings ? <Findings findings={records.findings} /> : <p className="case-review-records__state">No findings are recorded for this case yet.</p>)}
    </div>
    {records?.decision && <div className="case-review-records__block">
      <h3>LGU decision</h3>
      <dl className="consumer-facts">
        <Fact label="Action taken" value={LGU_ACTIONS[records.decision.action] || 'Not recorded'} />
        <Fact label="Recorded" value={formatConsumerDate(records.decision.createdAt)} />
        <Fact label="Remarks" value={records.decision.remarks} wide />
      </dl>
      <p className="case-review-records__note">LGU remarks are for BFAR-NCR only and are never shown to the reporter.</p>
    </div>}
  </section>
}

function Findings({ findings }) {
  const categories = findings.violationCategories?.map(item => VIOLATION_CATEGORIES[item] || item).join(', ')
  return <dl className="consumer-facts">
    <Fact label="Violation observed" value={findings.violationObserved
      ? <StatusBadge status="violation" label="Yes" tone="danger" />
      : <StatusBadge status="no-violation" label="No" tone="success" />} />
    <Fact label="Inspector recommendation" value={RECOMMENDED_ACTIONS[findings.recommendedAction] || 'Not recorded'} />
    <Fact label="Inspected" value={formatConsumerDate(findings.inspectedAt)} />
    {findings.violationObserved && <Fact label="Violation categories" value={categories} wide />}
    <Fact label="Inspector notes" value={findings.notes || 'None provided'} wide />
  </dl>
}

function Fact({ label, value, wide = false }) { return <div className={wide ? 'consumer-facts__wide' : undefined}><dt>{label}</dt><dd>{value}</dd></div> }

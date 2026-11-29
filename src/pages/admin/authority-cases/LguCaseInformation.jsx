import { formatConsumerDate } from '../../../services/consumerAuthorityPolicy.js'
import StatusBadge from '../../../components/StatusBadge.jsx'
import { caseReason } from '../reports/lguReports.js'
import '../consumer-intake/ConsumerIntake.css'

export default function LguCaseInformation({ source, title, status, reference, market, vendor, reason, updatedAt, consumerCase }) {
  return <>
    <header>
      <div><h2>{title}</h2><p className="workspace-kicker">{source}</p></div>
      <StatusBadge status={status.toLowerCase()} label={status} />
    </header>
    <dl>
      <Fact label="Case reference" value={reference} />
      <Fact label="Market" value={market} />
      <Fact label="Vendor or stall" value={vendor} />
      {reason?.trim() && <Fact label="Reason" value={caseReason(reason)} />}
    </dl>
    {(consumerCase?.promotedAt || updatedAt) && <details className="case-more">
      <summary>More details</summary>
      <dl>
        {consumerCase?.promotedAt && <Fact label="Accepted" value={formatConsumerDate(consumerCase.promotedAt)} />}
        {updatedAt && <Fact label="Last recorded update" value={formatConsumerDate(updatedAt)} />}
      </dl>
    </details>}
  </>
}

function Fact({ label, value }) {
  return <div><dt>{label}</dt><dd>{value}</dd></div>
}

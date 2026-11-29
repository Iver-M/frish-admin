import { formatConsumerDate } from '../../../services/consumerAuthorityPolicy.js'
import { caseReason } from '../reports/lguReports.js'
import '../consumer-intake/ConsumerIntake.css'

export default function LguCaseInformation({ source, title, status, reference, market, vendor, reason, updatedAt, consumerCase }) {
  return <>
    <header>
      <div><p className="workspace-kicker">{source}</p><h2>{title}</h2></div>
      <span className="prototype-badge" role="status">{status}</span>
    </header>
    <dl>
      <Fact label="Case reference" value={reference} />
      <Fact label="Market" value={market} />
      <Fact label="Vendor or stall" value={vendor} />
      <Fact label="Reason" value={caseReason(reason)} />
      {consumerCase && <Fact label="Accepted" value={formatConsumerDate(consumerCase.promotedAt)} />}
      <Fact label="Last recorded update" value={formatConsumerDate(updatedAt)} />
      {consumerCase && <Fact label="Record version" value={consumerCase.version} />}
    </dl>
  </>
}

function Fact({ label, value }) {
  return <div><dt>{label}</dt><dd>{value}</dd></div>
}

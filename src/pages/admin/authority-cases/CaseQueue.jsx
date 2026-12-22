import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import QueueTabs from '../../../components/QueueTabs.jsx'
import SearchBar from '../../../components/SearchBar.jsx'
import StatusBadge from '../../../components/StatusBadge.jsx'
import { caseQueue, queueCounts, sortQueue, waitingLabel } from '../../../utils/reportWorkflow.js'
import CaseRegisterExport from './CaseRegisterExport.jsx'

const NEXT_STEP = {
  submitted: 'Assign an Inspector or close the case',
  assigned: 'Waiting for the Inspector to start',
  in_progress: 'Waiting for the Inspector’s findings',
  investigation_submitted: 'Review the findings',
  forwarded_lgu: 'Waiting for the LGU decision',
  lgu_decided: 'Review the LGU decision and close the case',
}

export default function CaseQueue({ records, detailPath, user }) {
  const [queue, setQueue] = useState('action')
  const [query, setQuery] = useState('')
  const counts = useMemo(() => queueCounts(records, caseQueue), [records])
  const visible = useMemo(() => {
    const search = query.trim().toLowerCase()
    return sortQueue(records.filter((record) => (queue === 'all' || caseQueue(record) === queue)
      && [record.id, record.title, record.vendorOrStall, record.assignedMarket, record.reason, record.description, record.assignedInspectorName]
        .join(' ').toLowerCase().includes(search)), caseQueue)
  }, [records, queue, query])

  return <section className="intake-panel">
    <header>
      <div><p className="workspace-kicker">CONSUMER AUTHORITY CASES</p><h2>Accepted cases</h2></div>
      <CaseRegisterExport records={visible} user={user} />
    </header>
    <div className="queue-search">
      <QueueTabs value={queue} counts={counts} onChange={setQueue} label="Consumer case queues" />
      <SearchBar value={query} onChange={setQuery} placeholder="Search case, vendor, reason, or Inspector…" />
    </div>
    {visible.length ? <div className="intake-list">{visible.map((record) => (
      <article key={record.id}>
        <div><strong>{record.title}</strong><StatusBadge status={record.status} /></div>
        <p>{[record.vendorOrStall, record.description].filter(Boolean).join(' · ')}</p>
        <footer>
          <span>{NEXT_STEP[record.status] || 'No action needed'}{caseQueue(record) !== 'done' && waitingLabel(record) && <> · <b className="queue-waiting">{waitingLabel(record)}</b></>}</span>
          <Link className={`btn btn-sm ${caseQueue(record) === 'action' ? 'btn-primary' : 'btn-outline'}`} to={detailPath(record.id)}>Open case</Link>
        </footer>
      </article>
    ))}</div> : <p className="intake-state">{!records.length ? 'No Consumer concerns have been accepted yet.' : query ? 'No cases match your search in this list.' : queue === 'action' ? 'Nothing needs your action right now.' : 'No cases in this list.'}</p>}
  </section>
}

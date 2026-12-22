import { QUEUES } from '../utils/reportWorkflow.js'
import './QueueTabs.css'

export default function QueueTabs({ value, counts, onChange, label }) {
  return <div className="queue-tabs" role="group" aria-label={label}>
    {QUEUES.map((queue) => (
      <button key={queue.value} type="button" className={`queue-tab${value === queue.value ? ' queue-tab--active' : ''}`} aria-pressed={value === queue.value} onClick={() => onChange(queue.value)}>
        {queue.label} <span>{counts[queue.value]}</span>
      </button>
    ))}
  </div>
}

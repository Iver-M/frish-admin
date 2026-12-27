import { FiCheck } from 'react-icons/fi'
import { consumerWorkflow } from '../../../services/consumerAuthorityPolicy.js'

// `compact` shows a segmented bar with the current step named, as phones
// always do. Screen readers get the full ordered list either way.
export default function ConsumerWorkflow({ status, compact = false }) {
  const steps = consumerWorkflow(status)
  const current = steps.findIndex(([key]) => key === status)
  return (
    <div className={`authority-workflow${compact ? ' authority-workflow--compact' : ''}`}>
      {current >= 0 && (
        <p className="authority-workflow__summary" aria-hidden="true">
          <span>Step {current + 1} of {steps.length}</span> {steps[current][1]}
        </p>
      )}
      <ol aria-label="Consumer report progress">
        {steps.map(([key, label], index) => (
          <li
            key={key}
            className={index < current ? 'authority-workflow__step--complete' : undefined}
            aria-current={index === current ? 'step' : undefined}
          >
            <span className="authority-workflow__dot" aria-hidden="true">{index < current && <FiCheck size={13} strokeWidth={3} />}</span>
            <span className="authority-workflow__label">{label}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

import { Link } from 'react-router-dom'
import { FiAlertCircle, FiArrowLeft, FiCheckCircle, FiChevronDown, FiInfo, FiLock } from 'react-icons/fi'
import { reasonLabel } from './consumerDisplay.js'
import './ConsumerIntake.css'

const NOTICE_ICONS = { info: FiInfo, success: FiCheckCircle, warning: FiAlertCircle }

/** One line about the environment and privacy, with the full explanation folded away. */
export function AboutData({ environment, summary, children }) {
  return (
    <details className="consumer-about">
      <summary>
        <FiLock aria-hidden="true" className="consumer-about__icon" />
        <span className="consumer-about__env">{environment}</span>
        <span className="consumer-about__summary">{summary}</span>
        <span className="consumer-about__toggle">About this data <FiChevronDown aria-hidden="true" /></span>
      </summary>
      <div className="consumer-about__body">{children}</div>
    </details>
  )
}

/** A failure from the Consumer service, with its diagnostic kept for the project owner. */
export function ServiceAlert({ failure, onRetry, retryLabel = 'Try again', children }) {
  return (
    <div className="consumer-alert consumer-alert--danger" role="alert">
      <FiAlertCircle aria-hidden="true" className="consumer-alert__icon" />
      <div className="consumer-alert__body">
        <p className="consumer-alert__title">{failure.message}</p>
        {children}
        {failure.detail && (
          <details className="consumer-alert__detail">
            <summary>Technical details</summary>
            <p>{failure.detail}</p>
          </details>
        )}
      </div>
      {onRetry && <button type="button" className="btn btn-outline btn-sm" onClick={onRetry}>{retryLabel}</button>}
    </div>
  )
}

/** Status messages: permission notices, confirmations and next steps. */
export function Notice({ tone = 'info', title, children, action }) {
  const Icon = NOTICE_ICONS[tone] || FiInfo
  return (
    <div className={`consumer-alert consumer-alert--${tone}`} role="status">
      <Icon aria-hidden="true" className="consumer-alert__icon" />
      <div className="consumer-alert__body">
        {title && <p className="consumer-alert__title">{title}</p>}
        {children && <p>{children}</p>}
      </div>
      {action}
    </div>
  )
}

/** What the reporter flagged, in their own words, ahead of the case facts. */
export function ConcernSummary({ reason, description }) {
  return (
    <div className="consumer-summary">
      <p className="consumer-summary__reason"><span>Reason</span> {reasonLabel(reason)}</p>
      <div className="consumer-summary__description">
        <span>Consumer description</span>
        <p>{description || 'None provided'}</p>
      </div>
    </div>
  )
}

export function BackLink({ to, children }) {
  return <Link className="consumer-back" to={to}><FiArrowLeft aria-hidden="true" /> {children}</Link>
}

export function DetailSkeleton({ label }) {
  return (
    <div className="intake-panel consumer-skeleton" role="status">
      <span className="visually-hidden">{label}</span>
      <i aria-hidden="true" /><i aria-hidden="true" /><i aria-hidden="true" />
    </div>
  )
}

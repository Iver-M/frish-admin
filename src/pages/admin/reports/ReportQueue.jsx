import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { FiRotateCcw } from 'react-icons/fi'
import StatusBadge from '../../../components/StatusBadge.jsx'

const STAGGER_LIMIT = 8

/** Grouped review queue shared by the BFAR and LGU report pages. */
export default function ReportQueue({ title, count, noun, tag, action, loadingText, loading, groups, emptyText, onClear }) {
  // Rows fade in when they mount. Only the first batch is staggered, so later
  // filter changes and live arrivals stay quick.
  const entered = useRef(false)
  const stagger = !entered.current
  useEffect(() => {
    if (count) entered.current = true
  }, [count])
  let rowIndex = 0

  return (
    <section className="report-queue" aria-labelledby="report-queue-title">
      <header className="report-queue__heading">
        <h2 id="report-queue-title">{title}</h2>
        {tag}
        <p className="report-queue__count" aria-live="polite">
          {/* A count of 0 while the first load runs would read as an empty queue. */}
          {loading && !count ? null : <><span key={count} className="report-queue__count-value">{count}</span> {count === 1 ? noun : `${noun}s`}</>}
          {loadingText && <span className="report-queue__loading">{loading && !count ? '' : ' · '}{loadingText}</span>}
        </p>
        {action}
      </header>

      {groups.map((group) => (
        <section className="report-queue__group" key={group.id} aria-labelledby={`report-queue-${group.id}`}>
          <h3 id={`report-queue-${group.id}`} className={`report-queue__group-title report-queue__group-title--${group.id}`}>
            {group.label} <span>{group.items.length}</span>
          </h3>
          <ul className="report-queue__list">
            {group.items.map((row) => {
              const index = rowIndex++
              return (
                <QueueRow
                  key={row.key}
                  row={row}
                  primary={group.id === 'action'}
                  style={stagger && index < STAGGER_LIMIT ? { '--row-delay': `${index * 35}ms` } : undefined}
                />
              )
            })}
          </ul>
        </section>
      ))}

      {loading && (
        <ul className="report-queue__list report-queue__list--skeleton" aria-hidden="true">
          <li className="report-queue__skeleton" />
          <li className="report-queue__skeleton" />
        </ul>
      )}

      {!groups.length && !loading && (
        <div className="report-queue__empty">
          <p>{emptyText}</p>
          {onClear && <button type="button" className="btn btn-outline btn-sm" onClick={onClear}><FiRotateCcw size={14} /> Clear filters</button>}
        </div>
      )}
    </section>
  )
}

function QueueRow({ row, primary, style }) {
  return (
    <li className="queue-row" style={style}>
      <div className="queue-row__main">
        <div className="queue-row__line">
          {row.code && <span className="queue-row__code">{row.code}</span>}
          {row.chip && <span className="queue-row__chip">{row.chip}</span>}
          <h4 className="queue-row__title">{row.title}</h4>
        </div>
        {row.meta.length > 0 && (
          <p className="queue-row__meta">
            {row.meta.map((item) => (
              <span key={item.label}>
                {/* "Vendor not identified" already names its field. */}
                {!String(item.value).toLowerCase().startsWith(item.label.toLowerCase()) && <span className="queue-row__meta-label">{item.label} </span>}
                {item.value}
              </span>
            ))}
          </p>
        )}
        {row.description && <p className="queue-row__description">{row.description}</p>}
      </div>
      {row.status && <StatusBadge status={row.status} label={row.statusLabel} tone={row.tone} />}
      <Link
        className={`btn btn-sm queue-row__action ${primary ? 'btn-primary' : 'btn-outline'}`}
        to={row.path}
        aria-label={`${row.action}: ${row.code || row.title}`}
      >
        {row.action}
      </Link>
    </li>
  )
}

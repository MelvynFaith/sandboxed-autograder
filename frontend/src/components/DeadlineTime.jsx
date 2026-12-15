// A deadline as a <time>, or "Tanpa deadline" for an assignment that is always open.
function DeadlineTime({ formatter, suffix = '', value }) {
  if (!value) {
    return <span className="text-muted">Tanpa deadline</span>
  }
  return (
    <time dateTime={value}>
      {formatter.format(new Date(value))}
      {suffix}
    </time>
  )
}

export default DeadlineTime

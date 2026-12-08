import { cx } from './cx.js'

// A table that becomes a list of cards below 640 px (the `reflow` rules of index.css): each row is a
// card and each cell shows its column name above its value, taken from `label`. The header row stays
// for assistive technology. The ARIA roles are set on every part because a browser may drop the table
// semantics once the elements are no longer displayed as a table. Give every `Td` a `label` equal to the
// text of its column header, and leave it out for a cell with no header (a column of actions).
export function Table({ className, ...props }) {
  return <table className={cx('reflow', className)} role="table" {...props} />
}

export function THead(props) {
  return <thead role="rowgroup" {...props} />
}

export function TBody(props) {
  return <tbody role="rowgroup" {...props} />
}

export function TFoot(props) {
  return <tfoot role="rowgroup" {...props} />
}

export function Tr(props) {
  return <tr role="row" {...props} />
}

// A column header (scope "col", the default) or the header of a row (scope "row").
export function Th({ scope = 'col', ...props }) {
  return <th role={scope === 'row' ? 'rowheader' : 'columnheader'} scope={scope} {...props} />
}

export function Td({ label, ...props }) {
  return <td data-label={label} role="cell" {...props} />
}

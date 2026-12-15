// Joins class names, skipping the ones that are falsy.
export function cx(...names) {
  return names.filter(Boolean).join(' ')
}

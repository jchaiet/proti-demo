/**
 * Conditional visibility stays represented by the optional `visibilityCondition`
 * object. No extra `enabled` property is stored in Sanity.
 *
 * In particular, an empty legacy object is ON so editors can remove it using
 * the toggle instead of leaving an invalid rule on a prospective trigger field.
 */
export function hasVisibilityCondition(value: unknown): boolean {
  return value !== undefined && value !== null
}

/** Seed the existing schema fields only when an editor explicitly opts in. */
export function createVisibilityCondition(): {
  _type: 'formVisibilityCondition'
  operator: 'equals'
} {
  return {_type: 'formVisibilityCondition', operator: 'equals'}
}

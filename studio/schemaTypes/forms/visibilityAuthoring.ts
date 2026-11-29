/**
 * Pure, read-only helpers for condition authoring in Sanity Studio.
 *
 * The displayed trigger list follows the same ordering / eligibility rules as
 * validateFormVisibilityConditions. Stored values are never rewritten here.
 */

type ObjectValue = Record<string, unknown>

// Sanity paths can also contain IndexTuple segments (array ranges). Those
// are not addressable individual form fields, so we fall back safely.
type PathPart = string | number | {_key: string} | readonly unknown[]

export interface VisibilityTriggerChoice {
  name: string
  label: string
  type: 'formCheckboxField' | 'formRadioGroupField' | 'formSelectField'
  multiple: boolean
  options: Array<{value: string; label: string}>
}

export interface VisibilityAuthoringContext {
  triggers: VisibilityTriggerChoice[]
  /** The saved value is retained even if it is no longer an eligible choice. */
  sourceField?: string
}

function asObject(value: unknown): ObjectValue | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as ObjectValue)
    : undefined
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function getAtPath(value: unknown, path: readonly PathPart[]): unknown {
  let current: unknown = value

  for (const segment of path) {
    if (typeof segment === 'string') {
      current = asObject(current)?.[segment]
    } else if (typeof segment === 'number') {
      current = asArray(current)[segment]
    } else if (Array.isArray(segment)) {
      // IndexTuple/range segments don't identify a single editable field.
      return undefined
    } else if (
      segment &&
      typeof segment === 'object' &&
      '_key' in segment &&
      typeof segment._key === 'string'
    ) {
      current = asArray(current).find((entry) => asObject(entry)?._key === segment._key)
    } else {
      return undefined
    }
  }

  return current
}

interface IndexedField {
  field: ObjectValue
  disabledByAncestor: boolean
  conditionalByAncestor: boolean
}

function orderedFormFields(form: ObjectValue): IndexedField[] {
  const result: IndexedField[] = []
  const roots =
    form.formMode === 'stepped'
      ? asArray(form.steps).flatMap((step) => asArray(asObject(step)?.fields))
      : asArray(form.fields)

  function visit(
    entries: unknown[],
    disabledByAncestor = false,
    conditionalByAncestor = false,
    depth = 0,
  ): void {
    if (depth > 4) return

    for (const entry of entries) {
      const field = asObject(entry)
      if (!field) continue

      result.push({field, disabledByAncestor, conditionalByAncestor})
      if (field._type === 'formFieldset') {
        visit(
          asArray(field.fields),
          disabledByAncestor || field.disabled === true,
          conditionalByAncestor || field.visibilityCondition != null,
          depth + 1,
        )
      }
    }
  }

  visit(roots)
  return result
}

function normalizedName(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  return value.trim() || undefined
}

function getOptionChoices(field: ObjectValue): VisibilityTriggerChoice['options'] {
  if (field._type === 'formCheckboxField') {
    const value = typeof field.value === 'string' ? field.value : 'on'
    return value ? [{value, label: value}] : []
  }

  const seen = new Set<string>()
  const values: VisibilityTriggerChoice['options'] = []
  for (const entry of asArray(field.options)) {
    const option = asObject(entry)
    if (!option || option.disabled === true) continue
    const value = normalizedName(option.value)
    if (!value || seen.has(value)) continue
    seen.add(value)
    values.push({value, label: normalizedName(option.label) || value})
  }
  return values
}

/**
 * Resolves a field's enclosing form by walking its *actual* Studio input path,
 * including keyed arrays in Pages, Blogs, Singletons, and nested Fieldsets.
 */
export function getVisibilityAuthoringContext(
  document: unknown,
  inputPath: readonly PathPart[],
): VisibilityAuthoringContext | undefined {
  let form: ObjectValue | undefined
  let target: ObjectValue | undefined
  let current: unknown = document

  // Visit the root and each ancestor of the input (the final property may not exist yet).
  for (const segment of [null, ...inputPath]) {
    if (segment !== null) current = getAtPath(current, [segment])
    const obj = asObject(current)
    if (!obj) continue
    if (obj._type === 'formBlock') {
      form = obj
      target = undefined
    } else if (
      form &&
      typeof obj._type === 'string' &&
      (obj._type === 'formFieldset' || /^form[A-Z].*Field$/.test(obj._type))
    ) {
      target = obj
    }
  }

  if (!form || !target) return undefined

  const fields = orderedFormFields(form)
  const currentIndex = fields.findIndex(({field}) => field === target)
  if (currentIndex < 0) return undefined

  const selectedCondition = asObject(target.visibilityCondition)
  const sourceField = normalizedName(selectedCondition?.sourceField)

  const recognized = new Set<string>()
  const triggers: VisibilityTriggerChoice[] = []

  for (const [index, entry] of fields.entries()) {
    if (index >= currentIndex) break
    const {field, disabledByAncestor, conditionalByAncestor} = entry
    const name = normalizedName(field.name)
    if (!name) continue
    const key = name.toLowerCase()
    if (recognized.has(key)) continue
    recognized.add(key)

    const type = field._type
    if (
      type !== 'formSelectField' &&
      type !== 'formRadioGroupField' &&
      type !== 'formCheckboxField'
    )
      continue
    if (
      disabledByAncestor ||
      conditionalByAncestor ||
      field.disabled === true ||
      field.visibilityCondition != null
    )
      continue

    triggers.push({
      name,
      label: normalizedName(field.label) || name,
      type,
      multiple: type === 'formSelectField' && field.multiple === true,
      options: getOptionChoices(field),
    })
  }

  return {triggers, sourceField}
}

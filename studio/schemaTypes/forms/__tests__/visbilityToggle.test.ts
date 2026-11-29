import {describe, expect, it} from 'vitest'

import {FormVisibilityConditionField} from '../../../components/inputs/FormVisibilityConditionField'
import {formCheckboxFieldType} from '../formCheckboxFieldType'
import {formFieldsetType} from '../formFieldsetType'
import {formInputFieldType} from '../formInputFieldType'
import {formRadioGroupFieldType} from '../formRadioGroupFieldType'
import {formSelectFieldType} from '../formSelectFieldType'
import {formTextareaFieldType} from '../formTextareaFieldType'
import {formVisibilityConditionType} from '../formVisibilityConditionType'
import {formFieldVisibilityConditionField} from '../shared'
import {validateFormVisibilityConditions} from '../validation'
import {createVisibilityCondition, hasVisibilityCondition} from '../visibilityToggle'

const select = {
  _type: 'formRadioGroupField',
  name: 'feedback',
  options: [{value: 'yes'}, {value: 'no'}],
}
const textarea = {
  _type: 'formTextareaField',
  name: 'reason',
  visibilityCondition: {sourceField: 'feedback', operator: 'equals', value: 'no'},
}

describe('conditional visibility toggle', () => {
  it('keeps absent conditions off without storing a new enabled boolean', () => {
    expect(hasVisibilityCondition(undefined)).toBe(false)
    expect(hasVisibilityCondition(null)).toBe(false)
    expect(createVisibilityCondition()).toEqual({
      _type: 'formVisibilityCondition',
      operator: 'equals',
    })
    expect(Object.keys(createVisibilityCondition())).not.toContain('enabled')
  })

  it('loads configured and incomplete existing conditions as enabled for correction', () => {
    expect(hasVisibilityCondition(textarea.visibilityCondition)).toBe(true)
    expect(hasVisibilityCondition({})).toBe(true)
    expect(hasVisibilityCondition({operator: 'equals'})).toBe(true)
  })

  it('uses the same field-level control for Input, Textarea, Radio, Select, Checkbox and Fieldset', () => {
    for (const schema of [
      formInputFieldType,
      formTextareaFieldType,
      formRadioGroupFieldType,
      formSelectFieldType,
      formCheckboxFieldType,
      formFieldsetType,
    ]) {
      const field = schema.fields.find((entry) => entry.name === 'visibilityCondition')
      expect(field, `${schema.name} needs a visibilityCondition field`).toBeDefined()
      expect(field && 'components' in field ? field.components?.field : undefined).toBe(
        FormVisibilityConditionField,
      )
    }
  })

  it('keeps the stored schema unchanged and renders the toggle for an optional field', () => {
    const field = formFieldVisibilityConditionField()
    expect(field.type).toBe('formVisibilityCondition')
    expect(field.components?.field).toBe(FormVisibilityConditionField)
    expect(formVisibilityConditionType.fields.map(({name}) => name)).toEqual([
      'sourceField',
      'operator',
      'value',
    ])
  })

  it('does not allow empty conditional objects to serve as triggers', () => {
    expect(validateFormVisibilityConditions([select, textarea])).toBe(true)
    expect(
      validateFormVisibilityConditions([{...select, visibilityCondition: {}}, textarea]),
    ).not.toBe(true)
    expect(
      validateFormVisibilityConditions([select, {...textarea, visibilityCondition: {}}]),
    ).toContain('select an earlier eligible Trigger Field')
  })

  it('provides actionable errors for incomplete rules', () => {
    expect(
      validateFormVisibilityConditions([
        select,
        {
          ...textarea,
          visibilityCondition: {
            sourceField: 'feedback',
            operator: 'equals',
          },
        },
      ]),
    ).toContain('Matching Option Value')
    expect(
      validateFormVisibilityConditions([
        select,
        {
          ...textarea,
          visibilityCondition: {
            sourceField: 'feedback',
            operator: 'unknown',
            value: 'no',
          },
        },
      ]),
    ).toContain('Match Rule')
  })
})

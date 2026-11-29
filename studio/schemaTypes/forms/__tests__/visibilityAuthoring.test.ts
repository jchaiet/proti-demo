import {describe, expect, it} from 'vitest'

import {formVisibilityConditionType} from '../formVisibilityConditionType'
import {getVisibilityAuthoringContext} from '../visibilityAuthoring'

const select = {
  _key: 'interest',
  _type: 'formSelectField',
  name: 'interest',
  label: 'What interests you?',
  options: [
    {label: 'Nutrition', value: 'nutrition'},
    {label: 'Fitness', value: 'fitness'},
    {label: 'Disabled', value: 'disabled', disabled: true},
  ],
}

const target = {
  _key: 'goals',
  _type: 'formInputField',
  name: 'goals',
  visibilityCondition: {sourceField: 'interest', operator: 'equals', value: 'nutrition'},
}

const path = [
  'blocks',
  {_key: 'form'},
  'fields',
  {_key: 'goals'},
  'visibilityCondition',
  'sourceField',
] as const

const doc = (fields: unknown[]) => ({
  _type: 'page',
  blocks: [{_type: 'formBlock', _key: 'form', formMode: 'single', fields}],
})

describe('conditional-form editor choices', () => {
  it('offers earlier eligible triggers and their submitted values', () => {
    const choice = getVisibilityAuthoringContext(
      doc([
        {_type: 'formInputField', name: 'arbitraryText', _key: 'text'},
        select,
        target,
        {_type: 'formRadioGroupField', name: 'future', _key: 'future'},
      ]),
      path,
    )

    expect(choice?.sourceField).toBe('interest')
    expect(choice?.triggers).toEqual([
      {
        name: 'interest',
        label: 'What interests you?',
        type: 'formSelectField',
        multiple: false,
        options: [
          {label: 'Nutrition', value: 'nutrition'},
          {label: 'Fitness', value: 'fitness'},
        ],
      },
    ])
  })

  it('filters disabled and conditional triggers, including ancestor Fieldsets', () => {
    const example = doc([
      {...select, disabled: true, _key: 'disabled'},
      {
        _type: 'formFieldset',
        _key: 'fieldset',
        name: 'group',
        visibilityCondition: {sourceField: 'foo', operator: 'equals', value: 'bar'},
        fields: [{...select, _key: 'nested', name: 'nested'}],
      },
      {...select, _key: 'conditional', name: 'conditional', visibilityCondition: {}},
      target,
    ])
    expect(getVisibilityAuthoringContext(example, path)?.triggers).toEqual([])
  })

  it('preserves current invalid saved trigger names for editor correction', () => {
    const original = {
      ...target,
      visibilityCondition: {...target.visibilityCondition, sourceField: 'old'},
    }
    const document = doc([select, original])
    const context = getVisibilityAuthoringContext(document, path)
    expect(context?.sourceField).toBe('old')
    expect(context?.triggers.map(({name}) => name)).toEqual(['interest'])
    expect(original.visibilityCondition.sourceField).toBe('old')
  })

  it('recognizes previous-step triggers, but not fields in later steps', () => {
    const stepped = {
      _type: 'singleton',
      content: [
        {
          _type: 'formBlock',
          _key: 'form',
          formMode: 'stepped',
          steps: [
            {_key: 'one', fields: [select]},
            {_key: 'two', fields: [target]},
            {_key: 'three', fields: [{...select, _key: 'after', name: 'after'}]},
          ],
        },
      ],
    }
    expect(
      getVisibilityAuthoringContext(stepped, [
        'content',
        {_key: 'form'},
        'steps',
        {_key: 'two'},
        'fields',
        {_key: 'goals'},
        'visibilityCondition',
        'value',
      ])?.triggers.map(({name}) => name),
    ).toEqual(['interest'])
  })

  it('supports Fieldset conditions and nested child conditions', () => {
    const fieldset = {
      _type: 'formFieldset',
      _key: 'group',
      name: 'group',
      visibilityCondition: {sourceField: 'interest', operator: 'equals', value: 'nutrition'},
      fields: [{...target, _key: 'child'}],
    }
    const document = doc([select, fieldset])
    const fieldsetOptions = getVisibilityAuthoringContext(document, [
      'blocks',
      {_key: 'form'},
      'fields',
      {_key: 'group'},
      'visibilityCondition',
      'sourceField',
    ])
    expect(fieldsetOptions?.triggers.map(({name}) => name)).toEqual(['interest'])
    const nestedOptions = getVisibilityAuthoringContext(document, [
      'blocks',
      {_key: 'form'},
      'fields',
      {_key: 'group'},
      'fields',
      {_key: 'child'},
      'visibilityCondition',
      'sourceField',
    ])
    expect(nestedOptions?.triggers.map(({name}) => name)).toEqual(['interest'])
  })

  it('provides the Checkbox submitted value and multiple-Select choices', () => {
    const check = {_type: 'formCheckboxField', _key: 'check', name: 'consent'}
    const multi = {...select, _key: 'multi', name: 'areas', multiple: true}
    const choices = getVisibilityAuthoringContext(doc([check, multi, target]), path)?.triggers
    expect(choices?.map(({name}) => name)).toEqual(['consent', 'areas'])
    expect(choices?.[0]?.options).toEqual([{label: 'on', value: 'on'}])
    expect(choices?.[1]?.multiple).toBe(true)
  })

  it('matches server validation when a previous non-trigger has the same name', () => {
    const choices = getVisibilityAuthoringContext(
      doc([{_type: 'formInputField', _key: 'text', name: 'interest'}, select, target]),
      path,
    )?.triggers
    expect(choices).toEqual([])
  })

  it('returns undefined outside of a Form or if its field cannot be resolved', () => {
    expect(getVisibilityAuthoringContext({_type: 'page'}, ['title'])).toBeUndefined()
    expect(
      getVisibilityAuthoringContext(doc([select, target]), [
        'blocks',
        {_key: 'form'},
        'fields',
        {_key: 'missing'},
        'visibilityCondition',
        'sourceField',
      ]),
    ).toBeUndefined()
  })

  it('treats Sanity array-range path segments as unresolvable instead of selecting a wrong field', () => {
    expect(
      getVisibilityAuthoringContext(doc([select, target]), [
        'blocks',
        [0, 1],
        'fields',
        {_key: 'goals'},
        'visibilityCondition',
        'sourceField',
      ]),
    ).toBeUndefined()
  })

  it('wires custom inputs without introducing stored fields', () => {
    const names = formVisibilityConditionType.fields.map(({name}) => name)
    expect(names).toEqual(['sourceField', 'operator', 'value'])
    for (const name of ['sourceField', 'value']) {
      const field = formVisibilityConditionType.fields.find((entry) => entry.name === name)
      expect(field && 'components' in field ? field.components?.input : undefined).toBeTypeOf(
        'function',
      )
    }
  })
})

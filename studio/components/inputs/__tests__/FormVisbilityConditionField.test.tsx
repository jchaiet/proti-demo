import {Children, isValidElement, type ReactNode} from 'react'
import type {FieldProps} from 'sanity'
import {describe, expect, it, vi} from 'vitest'

vi.mock('@sanity/ui', () => ({
  Flex: 'Flex',
  Stack: 'Stack',
  Switch: 'Switch',
  Text: 'Text',
}))
vi.mock('sanity', () => ({
  set: (value: unknown) => ({type: 'set', value}),
  unset: () => ({type: 'unset'}),
}))

import {FormVisibilityConditionField} from '../FormVisibilityConditionField'

type SwitchProps = {
  checked: boolean
  disabled?: boolean
  onChange: (event: {currentTarget: {checked: boolean}}) => void
}

function findSwitch(node: ReactNode): SwitchProps | undefined {
  if (isValidElement<SwitchProps>(node) && node.type === 'Switch') return node.props
  if (!isValidElement<{children?: ReactNode}>(node)) return undefined
  for (const child of Children.toArray(node.props.children)) {
    const match = findSwitch(child)
    if (match) return match
  }
  return undefined
}

function makeProps(value: unknown, readOnly = false) {
  const onChange = vi.fn()
  const renderDefault = vi.fn(() => null)
  const props = {
    value,
    inputId: 'conditional-visibility',
    inputProps: {readOnly, onChange},
    renderDefault,
  } as unknown as FieldProps
  return {props, onChange, renderDefault}
}

describe('Conditional Visibility switch', () => {
  it('renders off for absent conditions and only seeds a rule when enabled', () => {
    const {props, onChange, renderDefault} = makeProps(undefined)
    const control = findSwitch(FormVisibilityConditionField(props))
    expect(control?.checked).toBe(false)
    expect(renderDefault).not.toHaveBeenCalled()

    control?.onChange({currentTarget: {checked: true}})
    expect(onChange).toHaveBeenCalledWith({
      type: 'set',
      value: {_type: 'formVisibilityCondition', operator: 'equals'},
    })
  })

  it('displays existing rules and unsets the entire object on disable', () => {
    const existing = {sourceField: 'feedback', operator: 'equals', value: 'no'}
    const {props, onChange, renderDefault} = makeProps(existing)
    const control = findSwitch(FormVisibilityConditionField(props))
    expect(control?.checked).toBe(true)
    expect(renderDefault).toHaveBeenCalledWith(props)

    control?.onChange({currentTarget: {checked: false}})
    expect(onChange).toHaveBeenCalledWith({type: 'unset'})
  })

  it('allows incomplete legacy conditions to be removed, and respects read-only fields', () => {
    const {props, onChange} = makeProps({}, true)
    const control = findSwitch(FormVisibilityConditionField(props))
    expect(control?.checked).toBe(true)
    expect(control?.disabled).toBe(true)
    expect(onChange).not.toHaveBeenCalled()
  })
})

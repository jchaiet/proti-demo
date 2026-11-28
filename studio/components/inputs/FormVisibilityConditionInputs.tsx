import {Card, Select, Stack, Text} from '@sanity/ui'
import {set, unset, type StringInputProps, useFormValue} from 'sanity'

import {getVisibilityAuthoringContext} from '../../schemaTypes/forms/visibilityAuthoring'

type VisibilityInputProps = StringInputProps

function useVisibilityChoices(props: VisibilityInputProps) {
  // Reading the draft document updates choices as fields are inserted, moved,
  // disabled, or their option values change. No additional queries are made.
  const document = useFormValue([])
  return getVisibilityAuthoringContext(document, props.path)
}

function Choice({
  props,
  values,
  placeholder,
  invalidMessage,
}: {
  props: VisibilityInputProps
  values: Array<{value: string; label: string}>
  placeholder: string
  invalidMessage: string
}) {
  const current = typeof props.value === 'string' ? props.value : ''
  const valid = values.some((option) => option.value === current)

  return (
    <Select
      aria-label={placeholder}
      value={current}
      disabled={props.readOnly}
      onChange={(event) => {
        const selected = event.currentTarget.value
        props.onChange(selected ? set(selected) : unset())
      }}
    >
      <option value="">{placeholder}</option>
      {current && !valid ? (
        <option value={current}>
          {invalidMessage}: {current}
        </option>
      ) : null}
      {values.map(({value, label}) => (
        <option key={value} value={value}>
          {label === value ? value : `${label} (${value})`}
        </option>
      ))}
    </Select>
  )
}

export function FormVisibilityTriggerInput(props: VisibilityInputProps) {
  const context = useVisibilityChoices(props)
  if (!context) return props.renderDefault(props)

  return (
    <Stack gap={2}>
      <Choice
        props={props}
        values={context.triggers.map((trigger) => ({
          value: trigger.name,
          label: `${trigger.label} · ${trigger.name}`,
        }))}
        placeholder="Choose an earlier field…"
        invalidMessage="No longer eligible"
      />
      {context.triggers.length === 0 ? (
        <Card padding={2} tone="caution" radius={2}>
          <Text size={1}>
            Add an enabled, unconditional Select, Radio Group, or Checkbox before this field to
            create a visibility rule.
          </Text>
        </Card>
      ) : null}
    </Stack>
  )
}

export function FormVisibilityOptionValueInput(props: VisibilityInputProps) {
  const context = useVisibilityChoices(props)
  if (!context) return props.renderDefault(props)

  const trigger = context.triggers.find((candidate) => candidate.name === context.sourceField)
  if (!trigger) {
    return (
      <Stack gap={2}>
        {props.renderDefault(props)}
        <Text size={1} muted>
          Choose an eligible Trigger Field Name first. This value must match the trigger's submitted
          value, not its display label.
        </Text>
      </Stack>
    )
  }

  return (
    <Stack gap={2}>
      <Choice
        props={props}
        values={trigger.options}
        placeholder="Choose an option value…"
        invalidMessage="No longer an enabled option"
      />
      {trigger.multiple ? (
        <Text size={1} muted>
          Multiple-select triggers require the “Contains Selection” match rule.
        </Text>
      ) : null}
    </Stack>
  )
}

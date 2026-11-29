import {Flex, Stack, Switch, Text} from '@sanity/ui'
import {set, unset, type FieldProps} from 'sanity'

import {
  createVisibilityCondition,
  hasVisibilityCondition,
} from '../../schemaTypes/forms/visibilityToggle'

/**
 * Field-level (rather than object-input-level) wrapper: renders even when the
 * optional object has no value, so editors always see a clear on/off switch.
 * Existing saved conditions remain enabled, including incomplete ones.
 */
export function FormVisibilityConditionField(props: FieldProps) {
  const enabled = hasVisibilityCondition(props.value)
  const toggleId = `${props.inputId}-enable-conditional-visibility`

  return (
    <Stack gap={3}>
      <Flex align="center" gap={3}>
        <Switch
          id={toggleId}
          checked={enabled}
          disabled={props.inputProps.readOnly}
          onChange={(event) => {
            props.inputProps.onChange(
              event.currentTarget.checked ? set(createVisibilityCondition()) : unset(),
            )
          }}
        />
        <label htmlFor={toggleId}>
          <Text size={1} weight="semibold">
            Enable Conditional Visibility
          </Text>
        </label>
      </Flex>
      {enabled ? (
        <Stack gap={3}>
          <Text size={1} muted>
            This field appears only when the selected earlier field matches the rule below. Turn
            this off to remove the rule and its selected values.
          </Text>
          {props.renderDefault(props)}
        </Stack>
      ) : (
        <Text size={1} muted>
          Always visible. Enable to show this field only after a visitor selects a matching option.
        </Text>
      )}
    </Stack>
  )
}

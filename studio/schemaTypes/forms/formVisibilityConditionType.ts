import {defineField, defineType} from 'sanity'

import {validateNonBlankText} from './validation'
import {
  FormVisibilityOptionValueInput,
  FormVisibilityTriggerInput,
} from '../../components/inputs/FormVisibilityConditionInputs'

/**
 * One visibility condition per field. Source names refer to earlier, unconditional
 * select/radio/checkbox fields in the same form (including earlier steps).
 * See docs/EDITOR_GUIDE.md for the editor workflow and operator semantics.
 */
export const formVisibilityConditionType = defineType({
  name: 'formVisibilityCondition',
  title: 'Visibility Condition',
  type: 'object',
  fields: [
    defineField({
      name: 'sourceField',
      title: 'Trigger Field',
      type: 'string',
      description:
        'Choose an earlier enabled Select, Radio Group, or Checkbox. A trigger cannot itself be conditional, including when inside a conditional Fieldset.',
      components: {input: FormVisibilityTriggerInput},
      validation: (Rule) =>
        Rule.required()
          .error('Select an earlier enabled Select, Radio Group, or Checkbox.')
          .custom((value) => validateNonBlankText(value, 'Trigger Field')),
    }),
    defineField({
      name: 'operator',
      title: 'Match Rule',
      type: 'string',
      description:
        'Equals / Does Not Equal compare a single selected option. Contains Selection is required for a Select that allows multiple selections.',
      initialValue: 'equals',
      options: {
        list: [
          {title: 'Equals', value: 'equals'},
          {title: 'Does Not Equal', value: 'notEquals'},
          {title: 'Contains Selection (multiple select only)', value: 'contains'},
        ],
      },
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'value',
      title: 'Matching Option Value',
      type: 'string',
      description:
        'Choose an enabled option from the trigger. The condition compares submitted values, not option labels (Checkbox defaults to "on").',
      components: {input: FormVisibilityOptionValueInput},
      validation: (Rule) =>
        Rule.required()
          .error('Choose an enabled option from the selected trigger field.')
          .custom((value) => validateNonBlankText(value, 'Matching Option Value')),
    }),
  ],
  preview: {
    select: {sourceField: 'sourceField', operator: 'operator', value: 'value'},
    prepare({sourceField, operator, value}) {
      return {
        title: 'Show when…',
        subtitle: `${sourceField || 'Select a trigger'} ${operator || 'equals'} ${value || '?'}`,
      }
    },
  },
})

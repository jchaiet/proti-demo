import {defineField, defineType} from 'sanity'

import {singletonPreviewDetails} from '../../lib/blockPreview'
import {siteLocaleReferenceFilter} from '../validation/referenceFilters'
import {validateSingletonReference} from '../validation/singletonReferences'

export const singletonReferenceBlockType = defineType({
  name: 'singletonReferenceBlock',
  title: 'Singleton',
  type: 'object',

  validation: (rule) => rule.custom((value, context) => validateSingletonReference(value, context)),

  fields: [
    defineField({
      name: 'singleton',
      title: 'Singleton',
      type: 'reference',
      description:
        'Choose a reusable component from this Site and Locale. Editing that Singleton updates every Page or Blog that references it. Open Singletons → Used On to review its placements before editing.',
      to: [{type: 'singleton'}],
      options: {
        disableNew: true,
        filter: ({document}) => siteLocaleReferenceFilter(document),
      },
      validation: (rule) => rule.required(),
    }),
  ],

  preview: {
    select: {
      title: 'singleton.title',
      key: 'singleton.key',
      componentType: 'singleton.component.0._type',
      locale: 'singleton.locale',
    },

    prepare({title, key, componentType, locale}) {
      return {
        title: title || key || 'Choose a Singleton',
        subtitle:
          title || key
            ? `Reusable · ${singletonPreviewDetails({componentType, locale, key}) || 'Component'}`
            : 'Reusable content · Select a Singleton',
      }
    },
  },
})

import {defineArrayMember, defineField, defineType} from 'sanity'

import {singletonPreviewDetails} from '../../lib/blockPreview'
import {PageLocaleInput} from '../../components/inputs/PageLocaleInput'
import {SingletonKeyInput} from '../../components/inputs/SingletonKeyInput'
import {validateSingletonHeadingQuality} from '../validation/headingQuality'
import {validateSiteLocale} from '../validation/siteLocale'
import {validateSingletonKey} from '../validation/singletonKey'
import {validateSingletonUsageScope} from '../validation/singletonUsageScope'

const singletonComponentMembers = [
  defineArrayMember({type: 'heroBlock'}),
  defineArrayMember({type: 'carouselBlock'}),
  defineArrayMember({type: 'accordionBlock'}),
  defineArrayMember({type: 'contentBlock'}),
  defineArrayMember({type: 'noticeBlock'}),
  defineArrayMember({type: 'metricsBlock'}),
  defineArrayMember({type: 'tabsBlock'}),
  defineArrayMember({type: 'formBlock'}),
  defineArrayMember({type: 'gridBlock'}),
  defineArrayMember({type: 'documentListBlock'}),
  defineArrayMember({type: 'richTextBlock'}),
  defineArrayMember({type: 'pollBlock'}),
]

export const singletonType = defineType({
  name: 'singleton',
  title: 'Singleton',
  type: 'document',

  validation: (rule) =>
    rule.custom((document, context) => validateSingletonUsageScope(document, context)).warning(),

  groups: [
    {
      name: 'content',
      title: 'Content',
      default: true,
    },
    {
      name: 'assignment',
      title: 'Site & Locale',
    },
  ],

  fields: [
    defineField({
      name: 'title',
      title: 'Singleton Name',
      type: 'string',
      group: 'content',
      description:
        'Editor-only name, for example Global CTA or Featured Diabetes Articles. Give reusable components descriptive names so they are easy to identify when inserted on Pages and Blogs.',
      validation: (rule) => rule.required().max(120),
    }),

    defineField({
      name: 'key',
      title: 'Key',
      type: 'string',
      group: 'content',
      description:
        'Stable identity shared across translations, for example global-cta or featured-diabetes-articles. Generate it from the Singleton Name when first creating the Singleton, then keep it stable across translations.',
      components: {
        input: SingletonKeyInput,
      },
      validation: (rule) =>
        rule.required().custom((key, context) => validateSingletonKey(key, context)),
    }),

    defineField({
      name: 'component',
      title: 'Component',
      type: 'array',
      group: 'content',
      description:
        'Choose exactly one component. This is shared content: changing this Singleton updates every Page or Blog where it is referenced in the same Site and Locale. Review its Used On list before making broad changes.',
      of: singletonComponentMembers,
      validation: (rule) => [
        rule.required().min(1).max(1),
        rule.custom((component) => validateSingletonHeadingQuality(component)).warning(),
      ],
    }),

    defineField({
      name: 'site',
      title: 'Site',
      type: 'reference',
      group: 'assignment',
      description:
        'Website this Singleton belongs to. Changing the Site of a Singleton already in use can break references; review Used On before reassigning it.',
      to: [{type: 'site'}],
      validation: (rule) => rule.required(),
    }),

    defineField({
      name: 'locale',
      title: 'Locale',
      type: 'string',
      group: 'assignment',
      description:
        'Regional language version of this Singleton. Changing Locale can break existing placements; review Used On first.',
      components: {
        input: PageLocaleInput,
      },
      validation: (rule) =>
        rule.required().custom((locale, context) => validateSiteLocale(locale, context)),
    }),
  ],

  orderings: [
    {
      title: 'Name',
      name: 'titleAsc',
      by: [{field: 'title', direction: 'asc'}],
    },
  ],

  preview: {
    select: {
      title: 'title',
      key: 'key',
      site: 'site.name',
      locale: 'locale',
      componentType: 'component.0._type',
    },

    prepare({title, key, site, locale, componentType}) {
      return {
        title: title || 'Untitled Singleton',
        subtitle: singletonPreviewDetails({site, locale, componentType, key}),
      }
    },
  },
})

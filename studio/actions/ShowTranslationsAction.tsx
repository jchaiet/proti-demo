import {useEffect, useMemo, useState} from 'react'

import EarthGlobeIcon from '@sanity/icons/EarthGlobe'
import {Badge, Box, Button, Card, Flex, Spinner, Stack, Text} from '@sanity/ui'

import {type DocumentActionComponent, useClient} from 'sanity'
import {useIntentLink, useRouter} from 'sanity/router'

import {API_VERSION} from '../lib/apiVersion'
import {cleanId} from '../schemaTypes/utils/sanityIds'

import {
  getBlogSlug,
  getPageSlug,
  getSourcePageSegments,
  isKeyedContentDocumentType,
  isKeyedDocumentType,
  isNavigationDocumentType,
  resolveBlogTranslation,
  resolveKeyedTranslation,
  resolvePageTranslation,
  type SiteDocument,
  type SiteLocale,
  type TranslatableDocument,
  type TranslatableType,
  type TranslationRow,
  type TranslationState,
} from './translationQueries'
import {
  createBlogTranslation,
  createKeyedContentTranslation,
  createNavigationTranslation,
  createPageTranslationWithAncestors,
} from './translationCreation'

function TranslationBadge({state}: {state: TranslationState}) {
  switch (state) {
    case 'current':
      return <Badge tone="primary">Current</Badge>

    case 'published':
      return <Badge tone="positive">Published</Badge>

    case 'draft':
      return <Badge tone="caution">Draft</Badge>

    case 'changes':
      return <Badge tone="caution">Draft changes</Badge>

    default:
      return <Badge>Not translated</Badge>
  }
}

function EditTranslationButton({
  documentId,
  documentType,
}: {
  documentId: string
  documentType: TranslatableType
}) {
  const {href, onClick} = useIntentLink({
    intent: 'edit',
    params: {
      id: documentId,
      type: documentType,
    },
  })

  return <Button as="a" href={href} onClick={onClick} mode="ghost" text="Edit Translation" />
}

export const ShowTranslationsAction: DocumentActionComponent = (props) => {
  const client = useClient({
    apiVersion: API_VERSION,
  })

  const draftClient = useMemo(
    () =>
      client.withConfig({
        perspective: 'drafts',
      }),
    [client],
  )

  const rawClient = useMemo(
    () =>
      client.withConfig({
        perspective: 'raw',
      }),
    [client],
  )

  const {navigateIntent} = useRouter()

  const source = (props.draft ?? props.published) as TranslatableDocument | null

  const documentType = props.type as TranslatableType

  const [isOpen, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [rows, setRows] = useState<TranslationRow[]>([])
  const [creatingLocale, setCreatingLocale] = useState<string | null>(null)

  const siteId = cleanId(source?.site?._ref)
  const currentLocale = source?.locale ?? ''

  const pageSlug = source ? getPageSlug(source) : undefined
  const blogSlug = source ? getBlogSlug(source) : undefined
  const documentKey = source?.key ?? ''

  const isHomepage = source?.isHomepage === true

  const routingReady = Boolean(
    source &&
    siteId &&
    currentLocale &&
    (documentType === 'page'
      ? isHomepage || pageSlug
      : documentType === 'blog'
        ? blogSlug
        : isKeyedDocumentType(documentType)
          ? documentKey
          : false),
  )

  useEffect(() => {
    if (!isOpen || !source || !routingReady) {
      return
    }

    const sourceDocument = source
    let cancelled = false

    async function loadTranslations() {
      setLoading(true)
      setLoadError(null)
      setActionError(null)

      try {
        const site = await draftClient.fetch<SiteDocument | null>(
          `
            *[
              _type == "site" &&
              _id == $siteId
            ][0]{
              locales[]{
                code,
                label
              }
            }
          `,
          {
            siteId,
          },
        )

        const locales = (site?.locales ?? []).filter(
          (
            locale,
          ): locale is SiteLocale & {
            code: string
          } => Boolean(locale.code),
        )

        let segments: string[] = []

        if (documentType === 'page') {
          segments = await getSourcePageSegments(draftClient, sourceDocument)
        }

        const translations = await Promise.all(
          locales.map(async (locale): Promise<TranslationRow> => {
            const code = locale.code
            const label = locale.label ?? code

            if (code === currentLocale) {
              return {
                locale: code,
                label,
                state: 'current',
              }
            }

            if (documentType === 'page') {
              return resolvePageTranslation(draftClient, rawClient, {
                siteId,
                locale: code,
                label,
                segments,
                isHomepage,
              })
            }

            if (documentType === 'blog') {
              return resolveBlogTranslation(draftClient, rawClient, {
                siteId,
                locale: code,
                label,
                slug: blogSlug ?? '',
              })
            }

            if (isKeyedDocumentType(documentType)) {
              return resolveKeyedTranslation(draftClient, rawClient, {
                siteId,
                locale: code,
                label,
                documentType,
                key: documentKey,
              })
            }

            return {
              locale: code,
              label,
              state: 'missing',
            }
          }),
        )

        if (!cancelled) {
          setRows(translations)
        }
      } catch (error) {
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : 'Unable to resolve translations.')
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    void loadTranslations()

    return () => {
      cancelled = true
    }
  }, [
    isOpen,
    source,
    routingReady,
    documentType,
    siteId,
    currentLocale,
    pageSlug,
    blogSlug,
    documentKey,
    isHomepage,
    draftClient,
    rawClient,
  ])

  async function createTranslation(row: TranslationRow) {
    if (!source || !routingReady || row.state !== 'missing') {
      return
    }

    const sourceDocument = source

    setCreatingLocale(row.locale)
    setActionError(null)

    try {
      let documentId: string

      if (documentType === 'page') {
        documentId = await createPageTranslationWithAncestors(
          client,
          draftClient,
          rawClient,
          sourceDocument,
          siteId,
          row.locale,
        )
      } else if (documentType === 'blog') {
        documentId = await createBlogTranslation(
          client,
          draftClient,
          rawClient,
          sourceDocument,
          siteId,
          row,
          blogSlug ?? '',
        )
      } else if (isKeyedContentDocumentType(documentType)) {
        documentId = await createKeyedContentTranslation(
          client,
          draftClient,
          rawClient,
          sourceDocument,
          siteId,
          row.locale,
          documentType,
        )
      } else if (isNavigationDocumentType(documentType)) {
        documentId = await createNavigationTranslation(
          client,
          draftClient,
          rawClient,
          sourceDocument,
          siteId,
          row.locale,
          documentType,
        )
      } else {
        return
      }

      setOpen(false)

      navigateIntent('edit', {
        id: documentId,
        type: documentType,
      })
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Unable to create the translation.')
    } finally {
      setCreatingLocale(null)
    }
  }

  if (
    documentType !== 'page' &&
    documentType !== 'blog' &&
    documentType !== 'singleton' &&
    documentType !== 'modal' &&
    documentType !== 'navigationHeader' &&
    documentType !== 'navigationFooter' &&
    documentType !== 'navigationSet'
  ) {
    return null
  }

  return {
    label: 'Show Translations',
    icon: EarthGlobeIcon,
    group: ['paneActions'],

    disabled: !routingReady,

    title: routingReady
      ? 'View, create, or edit translations for this document.'
      : documentType === 'page' || documentType === 'blog'
        ? 'Set the Site, Locale, and URL fields before managing translations.'
        : 'Set the Site, Locale, and Key before managing translations.',

    onHandle: () => {
      setOpen(true)
    },

    dialog: isOpen
      ? {
          type: 'dialog',
          header: 'Translations',

          onClose: () => {
            setOpen(false)
          },

          content: (
            <Box padding={4}>
              <Stack gap={4}>
                {loading && (
                  <Flex align="center" justify="center" padding={4}>
                    <Spinner />
                  </Flex>
                )}

                {loadError && (
                  <Card padding={3} radius={2} tone="critical">
                    <Text>{loadError}</Text>
                  </Card>
                )}

                {actionError && (
                  <Card padding={3} radius={2} tone="critical">
                    <Text>{actionError}</Text>
                  </Card>
                )}

                {!loading && !loadError && isNavigationDocumentType(documentType) && (
                  <Card padding={3} radius={2}>
                    <Text muted size={1}>
                      Internal Page links are mapped to the matching target-locale Page when it
                      exists. Missing Page translations are copied as No Link so this Navigation
                      does not silently point visitors back to another locale.
                    </Text>
                  </Card>
                )}

                {!loading && !loadError && rows.length === 0 && (
                  <Card padding={3} radius={2}>
                    <Text muted>No supported locales were found for this Site.</Text>
                  </Card>
                )}

                {!loading &&
                  !loadError &&
                  rows.map((row) => {
                    const isCreating = creatingLocale === row.locale
                    const anotherTranslationIsCreating = Boolean(creatingLocale) && !isCreating

                    return (
                      <Card key={row.locale} border padding={3} radius={2}>
                        <Stack gap={4}>
                          <Flex align="center" justify="space-between">
                            <Stack gap={3}>
                              <Text weight="semibold">{row.label}</Text>
                              <Text muted size={1}>
                                {row.locale}
                              </Text>
                            </Stack>

                            <TranslationBadge state={row.state} />
                          </Flex>

                          {row.reason && (
                            <Text muted size={1}>
                              {row.reason}
                            </Text>
                          )}

                          {row.state === 'current' && (
                            <Text muted size={1}>
                              You are editing this locale.
                            </Text>
                          )}

                          {row.documentId && row.state !== 'current' && (
                            <EditTranslationButton
                              documentId={row.documentId}
                              documentType={documentType}
                            />
                          )}

                          {row.state === 'missing' && (
                            <Button
                              disabled={anotherTranslationIsCreating || isCreating}
                              mode="ghost"
                              tone="primary"
                              text={isCreating ? 'Creating Translation…' : 'Create Translation'}
                              onClick={() => {
                                void createTranslation(row)
                              }}
                            />
                          )}
                        </Stack>
                      </Card>
                    )
                  })}
              </Stack>
            </Box>
          ),
        }
      : undefined,
  }
}

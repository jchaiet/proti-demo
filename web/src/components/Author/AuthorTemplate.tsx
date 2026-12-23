import { mapResponsiveCardProps } from "@/cms/mappers/document-list-responsive-image";
import { CARD_IMAGE_PRESET_SIZE } from "@/cms/resolvers/image-presets";

import Image from "next/image";

import { Heading } from "mino-ui/core/Heading";
import type { DocumentItem } from "mino-ui/blocks/DocumentListBlock";

import { AuthorSocialLinks } from "./AuthorSocialLinks";
import { AuthorArticles } from "./AuthorArticles";
import { AuthorLegacyBio } from "./AuthorLegacyBio";

import { RichText } from "@/components/BlockRenderer/RichText";

import type {
  CmsAuthor,
  CmsAuthorArticle,
  CmsAuthorPage,
} from "@/cms/types/author";

import { getAppMessages } from "@/i18n";

import { siteLocaleToLanguageTag } from "@/lib/routing/locale";

import styles from "./styles.module.css";

export interface AuthorTemplateProps {
  page: CmsAuthorPage;

  /**
   * Empty for the default locale.
   *
   * Example:
   * /es-us
   */
  localePrefix?: string;
}

function normalizePrefix(prefix?: string): string {
  if (!prefix) {
    return "";
  }

  const normalized = prefix.startsWith("/") ? prefix : `/${prefix}`;

  return normalized.replace(/\/+$/, "");
}

function getBlogHref(slug: string, localePrefix?: string): string {
  const prefix = normalizePrefix(localePrefix);

  return `${prefix}/blog/${slug}`;
}

function formatPublishedDate(
  date: string | undefined,
  locale: string,
): string | undefined {
  if (!date) {
    return undefined;
  }

  const parsed = new Date(date);

  if (Number.isNaN(parsed.getTime())) {
    return undefined;
  }

  try {
    return new Intl.DateTimeFormat(siteLocaleToLanguageTag(locale), {
      year: "numeric",
      month: "long",
      day: "numeric",
    }).format(parsed);
  } catch {
    return new Intl.DateTimeFormat("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    }).format(parsed);
  }
}

function formatAuthorMessage(
  template: string,
  values: Record<string, string>,
): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) => {
    return values[key] ?? match;
  });
}

function mapArticle(
  article: CmsAuthorArticle,
  author: CmsAuthor,
  locale: string,
  localePrefix?: string,
): DocumentItem {
  const cardProps = mapResponsiveCardProps(article);

  return {
    id: article._id,

    contentType: "blog",
    cardType: "article",

    title: article.title,
    summary: article.summary,

    url: getBlogHref(article.slug, localePrefix),

    date: formatPublishedDate(article.publishedAt, locale),

    thumbnail: article.imageUrl,
    ...(cardProps ? { cardProps } : {}),
    ...(article.imageUrl
      ? {
          thumbnailWidth: CARD_IMAGE_PRESET_SIZE.width,
          thumbnailHeight: CARD_IMAGE_PRESET_SIZE.height,
        }
      : {}),
    ...(article.imageUrl && article.imageAlt
      ? { thumbnailAlt: article.imageAlt }
      : {}),

    tags: article.taxonomy?.map((term) => term.title).filter(Boolean),

    author: {
      name: author.name,
      role: author.jobTitle,
      avatarUrl: author.imageUrl,
    },
  };
}

/** Server-render the profile and map article data before passing it to Mino. */
export function AuthorTemplate({ page, localePrefix }: AuthorTemplateProps) {
  const { author, articles } = page;

  const messages = getAppMessages(page.locale).author;

  const socialUrls = Array.from(
    new Set(
      [author.profileUrl, ...(author.sameAs ?? [])].filter(
        (url): url is string => Boolean(url),
      ),
    ),
  );

  const documents = articles.map((article) =>
    mapArticle(article, author, page.locale, localePrefix),
  );

  const hasBio = Boolean(
    author.bioPortableText?.length || author.bioRichText || author.bio,
  );

  const hasExpertiseDetails = Boolean(
    author.expertise?.length ||
    author.credentials?.length ||
    author.affiliation?.name,
  );

  const hasProfileRail = Boolean(author.imageUrl || hasExpertiseDetails);

  return (
    <article className={styles.authorPage}>
      <section className={styles.profile} aria-labelledby="author-name">
        {hasProfileRail ? (
          <div className={styles.profileRail}>
            {author.imageUrl ? (
              <div className={styles.portraitFrame}>
                <Image
                  className={styles.portrait}
                  src={author.imageUrl}
                  alt={author.imageAlt ?? ""}
                  width={480}
                  height={480}
                  sizes="(max-width: 900px) 240px, 300px"
                  unoptimized
                />
              </div>
            ) : null}

            {hasExpertiseDetails ? (
              <aside
                className={styles.expertise}
                aria-label={messages.expertiseAndCredentials}
              >
                {author.expertise?.length ? (
                  <section
                    className={styles.expertiseSection}
                    aria-label={messages.areasOfExpertise}
                  >
                    <p className={styles.expertiseLabel}>
                      {messages.areasOfExpertise}
                    </p>

                    <ul className={styles.expertiseList}>
                      {author.expertise.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </section>
                ) : null}

                {author.credentials?.length ? (
                  <section
                    className={styles.expertiseSection}
                    aria-label={messages.credentials}
                  >
                    <p className={styles.expertiseLabel}>
                      {messages.credentials}
                    </p>

                    <ul className={styles.credentialList}>
                      {author.credentials.map((credential, index) => (
                        <li key={`${credential.name}-${index}`}>
                          {credential.url ? (
                            <a
                              href={credential.url}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              {credential.name}
                            </a>
                          ) : (
                            credential.name
                          )}

                          {[
                            credential.category,
                            credential.recognizedBy,
                            credential.identifier,
                          ].filter(Boolean).length ? (
                            <span className={styles.credentialMeta}>
                              {[
                                credential.category,
                                credential.recognizedBy,
                                credential.identifier,
                              ]
                                .filter(Boolean)
                                .join(" • ")}
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}

                {author.affiliation?.name ? (
                  <section
                    className={styles.expertiseSection}
                    aria-label={messages.affiliation}
                  >
                    <p className={styles.expertiseLabel}>
                      {messages.affiliation}
                    </p>

                    <p className={styles.affiliation}>
                      {author.affiliation.url ? (
                        <a
                          href={author.affiliation.url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {author.affiliation.name}
                        </a>
                      ) : (
                        author.affiliation.name
                      )}
                    </p>
                  </section>
                ) : null}
              </aside>
            ) : null}
          </div>
        ) : null}

        <div className={styles.profileContent}>
          <header className={styles.identity}>
            <Heading
              id="author-name"
              level={1}
              size="3xl"
              className={styles.authorName}
            >
              {author.name}
            </Heading>

            {author.jobTitle ? (
              <p className={styles.jobTitle}>{author.jobTitle}</p>
            ) : null}

            {socialUrls.length > 0 ? (
              <AuthorSocialLinks
                urls={socialUrls}
                websiteLabel={messages.website}
              />
            ) : null}
          </header>

          {author.bioPortableText?.length ? (
            <RichText
              className={styles.bio}
              content={author.bioPortableText}
              alignment="left"
              maxWidth="full"
            />
          ) : hasBio ? (
            <AuthorLegacyBio content={author.bioRichText ?? author.bio ?? ""} />
          ) : null}
        </div>
      </section>

      <AuthorArticles
        title={formatAuthorMessage(messages.articlesWrittenBy, {
          name: author.name,
        })}
        documents={documents}
        emptyStateText={formatAuthorMessage(messages.noPublishedArticles, {
          name: author.name,
        })}
      />
    </article>
  );
}

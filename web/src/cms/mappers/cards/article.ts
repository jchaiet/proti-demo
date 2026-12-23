import type { ArticleCardProps } from "mino-ui/cards/ArticleCard";

import type { CmsArticleCard } from "@/cms/types";

import {
  resolveSanityImage,
  resolveSanityImageDimensions,
  resolveSanityImageSrcSet,
} from "@/cms/resolvers/image";

import { SANITY_RESPONSIVE_WIDTHS } from "@/cms/resolvers/image-widths";
import { getLazyImageSizes } from "../responsive-image-sizes";

import { resolveLink } from "@/cms/resolvers/link";

export async function mapArticleCard(
  card: CmsArticleCard,
): Promise<ArticleCardProps> {
  const resolvedLink = card.link ? await resolveLink(card.link) : undefined;

  const imageUrl = resolveSanityImage(card.image, { width: 960 });
  const imageDimensions = imageUrl
    ? resolveSanityImageDimensions(card.image)
    : undefined;

  const avatarUrl = resolveSanityImage(card.author?.avatar, { width: 240 });

  const imageSrcSet = imageUrl
    ? resolveSanityImageSrcSet(card.image, SANITY_RESPONSIVE_WIDTHS.standard)
    : undefined;

  return {
    title: card.title,

    summary: card.summary,

    href: resolvedLink?.href,

    imageUrl,

    imageSrcSet,

    imageSizes: getLazyImageSizes(imageSrcSet, imageDimensions),

    imageWidth: imageDimensions?.width,

    imageHeight: imageDimensions?.height,

    imageAlt: card.image?.alt ?? "",

    category: card.category,

    publishedAt: card.publishedAt,

    readTime: card.readTime,

    author: card.author?.name
      ? {
          name: card.author.name,

          role: card.author.role,

          avatarUrl,
        }
      : undefined,

    orientation: card.orientation ?? "vertical",

    isExternal: resolvedLink?.target === "_blank",
  };
}

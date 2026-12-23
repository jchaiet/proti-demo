import type { ResourceCardProps } from "mino-ui/cards/ResourceCard";

import type { CmsResourceCard } from "@/cms/types";

import {
  resolveSanityImage,
  resolveSanityImageDimensions,
  resolveSanityImageSrcSet,
} from "@/cms/resolvers/image";

import { SANITY_RESPONSIVE_WIDTHS } from "@/cms/resolvers/image-widths";
import { getLazyImageSizes } from "../responsive-image-sizes";

import { resolveLink } from "@/cms/resolvers/link";

export async function mapResourceCard(
  card: CmsResourceCard,
): Promise<ResourceCardProps> {
  const resolvedLink = card.link ? await resolveLink(card.link) : undefined;
  const imageUrl = resolveSanityImage(card.image, { width: 960 });
  const imageDimensions = imageUrl
    ? resolveSanityImageDimensions(card.image)
    : undefined;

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

    imageAlt: card.image?.alt ?? "",
    imageWidth: imageDimensions?.width,
    imageHeight: imageDimensions?.height,

    fileType: card.fileType,

    fileSize: card.fileSize,

    tags: card.tags ?? [],

    actionLabel: card.actionLabel ?? "Download",
  };
}

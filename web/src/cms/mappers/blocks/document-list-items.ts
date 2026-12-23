import type { DocumentItem } from "mino-ui/blocks/DocumentListBlock";

import type { CmsDocumentListItem } from "@/cms/types";
import type { SearchResult } from "@/cms/types/search";

import {
  mapArticleCard,
  mapResourceCard,
  mapTestimonialCard,
} from "@/cms/mappers/cards";
import { mapResponsiveCardProps } from "@/cms/mappers/document-list-responsive-image";

/** Manual and Search-backed cards use the same optional image metadata. */
function mapThumbnail(
  image: {
    imageUrl?: string;
    imageSrcSet?: string;
    imageWidth?: DocumentItem["thumbnailWidth"];
    imageHeight?: DocumentItem["thumbnailHeight"];
    imageAlt?: string;
  },
  includeResponsiveImages: boolean,
) {
  const cardProps = includeResponsiveImages
    ? mapResponsiveCardProps(image)
    : undefined;

  return {
    thumbnail: image.imageUrl,
    ...(cardProps ? { cardProps } : {}),
    ...(image.imageUrl && image.imageWidth && image.imageHeight
      ? {
          thumbnailWidth: image.imageWidth,
          thumbnailHeight: image.imageHeight,
        }
      : {}),
    ...(image.imageUrl && image.imageAlt ? { thumbnailAlt: image.imageAlt } : {}),
  };
}

async function mapManualDocumentListItem(
  item: CmsDocumentListItem,
  includeResponsiveImages: boolean,
): Promise<DocumentItem | null> {
  switch (item._type) {
    case "articleCard": {
      const article = await mapArticleCard(item);

      if (!article) {
        return null;
      }

      return {
        id: item._key,

        contentType: "article",

        cardType: "article",

        title: article.title,

        summary: article.summary,

        url: article.href ?? "",

        date: article.publishedAt,

        tags: article.category ? [article.category] : [],

        ...mapThumbnail(article, includeResponsiveImages),

        author: article.author
          ? {
              name: article.author.name,

              role: article.author.role,

              avatarUrl: article.author.avatarUrl,
            }
          : undefined,
      };
    }

    case "resourceCard": {
      const resource = await mapResourceCard(item);

      if (!resource) {
        return null;
      }

      return {
        id: item._key,

        contentType: "resource",

        cardType: "resource",

        title: resource.title,

        summary: resource.summary,

        url: resource.href ?? "",

        ...mapThumbnail(resource, includeResponsiveImages),

        tags: resource.tags ?? [],

        fileType: resource.fileType,

        fileSize: resource.fileSize,

        metaLabel: resource.fileSize,
      };
    }

    case "testimonialCard": {
      const testimonial = await mapTestimonialCard(item);

      if (!testimonial) {
        return null;
      }

      return {
        id: item._key,

        cardType: "testimonial",

        title: testimonial.author.name,

        summary: testimonial.quote,

        url: "",

        thumbnail: testimonial.author.avatarUrl,

        metaLabel: testimonial.author.company,

        rating: testimonial.rating,

        companyLogoUrl: testimonial.companyLogoUrl,
        ...(testimonial.companyLogoUrl &&
        testimonial.companyLogoWidth &&
        testimonial.companyLogoHeight
          ? {
              companyLogoWidth: testimonial.companyLogoWidth,
              companyLogoHeight: testimonial.companyLogoHeight,
            }
          : {}),

        author: {
          name: testimonial.author.name,

          title: testimonial.author.title,

          company: testimonial.author.company,

          avatarUrl: testimonial.author.avatarUrl,
        },
      };
    }

    default:
      return null;
  }
}

export async function mapManualDocumentListItems(
  items: CmsDocumentListItem[] | undefined,
  includeResponsiveImages: boolean,
): Promise<DocumentItem[]> {
  if (!items?.length) {
    return [];
  }

  const mapped = await Promise.all(
    items.map((item) =>
      mapManualDocumentListItem(item, includeResponsiveImages),
    ),
  );

  return mapped.filter((item): item is DocumentItem => item !== null);
}

export function mapSearchResult(
  result: SearchResult,
  includeResponsiveImages: boolean,
): DocumentItem {
  const isResource = result.type === "resource";

  return {
    id: result.id,

    contentType: result.type,

    cardType: isResource ? "resource" : "article",

    title: result.title,

    summary: result.description,

    url: result.href,

    date: result.date,

    ...mapThumbnail(result, includeResponsiveImages),

    tags: result.taxonomy?.map((item) => item.title),

    fileType: result.fileType,

    fileSize: result.fileSize,

    metaLabel: isResource ? result.fileSize : undefined,

    author: result.author
      ? {
          name: result.author.name,
          role: result.author.jobTitle,
        }
      : undefined,
  };
}

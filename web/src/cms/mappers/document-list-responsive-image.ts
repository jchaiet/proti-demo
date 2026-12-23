import type { DocumentItem } from "mino-ui/blocks/DocumentListBlock";
import type { ArticleCardProps } from "mino-ui/cards/ArticleCard";
import type { ResourceCardProps } from "mino-ui/cards/ResourceCard";

import { LAZY_CARD_IMAGE_SIZES } from "./responsive-image-sizes";
export { LAZY_CARD_IMAGE_SIZES } from "./responsive-image-sizes";

/**
 * Mino UI 0.0.6 spreads each DocumentItem.cardProps onto its selected card.
 * Both ArticleCard and ResourceCard consume these image props. Keep the
 * compatibility bridge here until DocumentItem has explicit responsive fields.
 * The real-package integration tests protect this forwarding contract.
 */
type ResponsiveCardProps = NonNullable<DocumentItem["cardProps"]> &
  Pick<ArticleCardProps, "imageSrcSet" | "imageSizes"> &
  Pick<ResourceCardProps, "imageSrcSet" | "imageSizes">;

export function mapResponsiveCardProps(result: {
  imageUrl?: string;
  imageSrcSet?: string;
}): ResponsiveCardProps | undefined {
  if (!result.imageUrl || !result.imageSrcSet) return undefined;

  return {
    imageSrcSet: result.imageSrcSet,
    // Both Mino cards are lazy-loaded with intrinsic dimensions. Native auto
    // sizing uses their actual layout width (including the variable sidebar,
    // auto-fill grid, and authored container). Older browsers fall back to a
    // conservative viewport width rather than an undersized fixed column.
    imageSizes: LAZY_CARD_IMAGE_SIZES,
  };
}

// Retain the existing Search bridge export for compatibility.
export const mapSearchResponsiveCardProps = mapResponsiveCardProps;

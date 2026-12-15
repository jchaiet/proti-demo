import type { CmsImage } from "@/cms/types";
import { resolveSanityImageSrcSet } from "./image";
import { CARD_IMAGE_PRESET_SIZE } from "./image-presets";
import { SANITY_RESPONSIVE_WIDTHS } from "./image-widths";

/** Candidates for an existing 16:9 card preset, without changing its fallback. */
export function resolveCardImageSrcSet(
  image: CmsImage | null | undefined,
  imageUrl: string | undefined,
  visualEditing = false,
): string | undefined {
  if (visualEditing || !imageUrl || !image?.asset?._ref) return undefined;
  return resolveSanityImageSrcSet(image, SANITY_RESPONSIVE_WIDTHS.standard, {
    aspectRatio: CARD_IMAGE_PRESET_SIZE.width / CARD_IMAGE_PRESET_SIZE.height,
  });
}

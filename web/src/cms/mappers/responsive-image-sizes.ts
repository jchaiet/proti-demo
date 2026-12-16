/** Native sizing for lazy images whose rendered width is controlled by layout.
 * The viewport fallback is conservative for browsers without auto support.
 * Do not use for eager/LCP images.
 */
export const LAZY_CARD_IMAGE_SIZES = "auto, 100vw";

/** Only emit sizes when width-descriptor candidates exist. Without intrinsic
 * dimensions, use a conservative explicit fallback instead of auto sizing.
 * Callers using auto must render a lazy image with CSS-controlled width.
 */
export function getLazyImageSizes(
  srcSet: string | undefined,
  dimensions: { width: number; height: number } | undefined,
  fallback = "100vw",
): string | undefined {
  if (!srcSet) return undefined;
  return dimensions ? `auto, ${fallback}` : fallback;
}

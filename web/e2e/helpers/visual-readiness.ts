import type { Page } from "@playwright/test";

/** Prepare a CMS-backed full-page screenshot without modifying production markup. */
export async function preparePublishedScreenshot(
  page: Page,
  { timeoutMs = 35_000 }: { timeoutMs?: number } = {},
): Promise<void> {
  await page.evaluate(
    async ({ timeoutMs }) => {
      const deadline = performance.now() + timeoutMs;
      const maxSteps = 200;
      const maxPasses = 3;
      const loaded = new Map<HTMLImageElement, string>();
      const remaining = (label: string) => {
        const ms = deadline - performance.now();
        if (ms <= 0) throw new Error(`Visual readiness timed out: ${label}`);
        return ms;
      };
      const withinDeadline = async <T>(promise: Promise<T>, label: string) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          return await Promise.race([
            promise,
            new Promise<never>((_, reject) => {
              timer = setTimeout(
                () => reject(new Error(`Visual readiness timed out: ${label}`)),
                remaining(label),
              );
            }),
          ]);
        } finally {
          clearTimeout(timer);
        }
      };
      const wait = (ms: number, label: string) =>
        withinDeadline(
          new Promise<void>((resolve) => setTimeout(resolve, ms)),
          label,
        );
      const frames = () =>
        withinDeadline(
          new Promise<void>((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          }),
          "waiting for layout frames",
        );
      const scroll = (top: number) =>
        window.scrollTo({ top, left: 0, behavior: "instant" });
      const height = () =>
        document.scrollingElement?.scrollHeight ??
        document.documentElement.scrollHeight;
      const labelFor = (image: HTMLImageElement) => {
        // Do not include signed asset URLs or query strings in error messages.
        const source = image.currentSrc || image.getAttribute("src") || "";
        let path = "";
        try {
          const url = new URL(source, document.baseURI);
          if (["http:", "https:"].includes(url.protocol)) path = url.pathname;
        } catch {
          /* The image alt text still identifies the element. */
        }
        return `image ${JSON.stringify(image.alt || "(no alt)")}${path ? ` (${path})` : ""}`;
      };
      const rendered = (image: HTMLImageElement) => {
        if (!image.isConnected || !image.getClientRects().length) return false;
        const rect = image.getBoundingClientRect();
        if (
          rect.width <= 0 ||
          rect.height <= 0 ||
          getComputedStyle(image).visibility !== "visible"
        )
          return false;
        for (
          let node: Element | null = image;
          node;
          node = node.parentElement
        ) {
          const style = getComputedStyle(node);
          if (style.opacity === "0" || style.contentVisibility === "hidden")
            return false;
        }
        return true;
      };
      const hasSource = (image: HTMLImageElement) =>
        Boolean(
          image.currentSrc ||
          image.getAttribute("src") ||
          image.getAttribute("srcset") ||
          image.closest("picture")?.querySelector("source[srcset]"),
        );
      // IntersectionObserver respects the viewport and overflow clipping. In particular,
      // do not force closed menus, hidden tabs or clipped carousel slides to load.
      const intersectingImages = async () => {
        const images = Array.from(document.images).filter(
          (image) => rendered(image) && hasSource(image),
        );
        if (!images.length) return [];
        let observer: IntersectionObserver | undefined;
        try {
          return await withinDeadline(
            new Promise<HTMLImageElement[]>((resolve) => {
              const seen = new Set<Element>();
              const visible = new Set<HTMLImageElement>();
              observer = new IntersectionObserver((entries) => {
                for (const entry of entries) {
                  seen.add(entry.target);
                  if (entry.isIntersecting && entry.intersectionRatio > 0)
                    visible.add(entry.target as HTMLImageElement);
                  else visible.delete(entry.target as HTMLImageElement);
                }
                if (seen.size === images.length) resolve(Array.from(visible));
              });
              for (const image of images) observer.observe(image);
            }),
            "checking viewport images",
          );
        } finally {
          observer?.disconnect();
        }
      };
      const ready = async (image: HTMLImageElement) => {
        while (rendered(image) && hasSource(image)) {
          const label = labelFor(image);
          remaining(label);
          if (image.complete && image.currentSrc) {
            if (!image.naturalWidth)
              throw new Error(`Image failed to load: ${label}`);
            const source = image.currentSrc;
            if (loaded.get(image) === source) return;
            try {
              await withinDeadline(image.decode(), `decoding ${label}`);
            } catch (error) {
              // A responsive candidate can change while the layout is settling.
              if (image.currentSrc !== source || !rendered(image)) continue;
              throw error;
            }
            if (
              image.currentSrc === source &&
              image.complete &&
              image.naturalWidth > 0
            ) {
              loaded.set(image, source);
              return;
            }
          }
          await wait(75, `loading ${label}`);
        }
      };
      const settleViewport = async () => {
        await frames();
        await Promise.all((await intersectingImages()).map(ready));
        await frames();
      };
      const signature = () =>
        JSON.stringify([
          height(),
          document.documentElement.scrollWidth,
          window.scrollY,
          ...Array.from(document.querySelectorAll("header, main, footer, img"))
            .filter((element) => element.getClientRects().length > 0)
            .map((element) => {
              const { x, y, width, height } = element.getBoundingClientRect();
              return [
                x,
                y,
                width,
                height,
                ...(element instanceof HTMLImageElement
                  ? [element.currentSrc, element.complete, element.naturalWidth]
                  : []),
              ];
            }),
        ]);
      const stableAtTop = async () => {
        let previous = signature();
        let matches = 0;
        while (matches < 3) {
          await wait(150, "stabilizing full-page layout");
          const current = signature();
          matches =
            current === previous &&
            document.fonts.status === "loaded" &&
            window.scrollY === 0
              ? matches + 1
              : 0;
          previous = current;
        }
      };

      try {
        await withinDeadline(document.fonts.ready, "loading fonts");
        for (let pass = 0; pass < maxPasses; pass += 1) {
          scroll(0);
          const startHeight = height();
          let steps = 0;
          while (true) {
            if (++steps > maxSteps)
              throw new Error(
                "Visual readiness exceeded the scroll-step limit",
              );
            await settleViewport();
            const bottom = Math.max(0, height() - window.innerHeight);
            const current = window.scrollY;
            if (current >= bottom - 1) break;
            const next = Math.min(
              bottom,
              current + Math.max(1, Math.floor(window.innerHeight * 0.75)),
            );
            scroll(next);
            await frames();
            if (window.scrollY <= current && window.scrollY < bottom - 1) {
              throw new Error("Visual readiness could not scroll the document");
            }
          }
          scroll(0);
          await withinDeadline(
            document.fonts.ready,
            "loading fonts after scrolling",
          );
          await settleViewport();
          await stableAtTop();
          // Repeat if loading content changed the document height or a visited
          // image changed candidates. No arbitrary offscreen-image preloading.
          if (
            height() === startHeight &&
            Array.from(loaded).every(
              ([image, source]) =>
                !rendered(image) ||
                (image.currentSrc === source &&
                  image.complete &&
                  image.naturalWidth > 0),
            )
          )
            return;
        }
        throw new Error(
          "Visual readiness: layout or image candidates changed across all scroll passes",
        );
      } finally {
        scroll(0);
      }
    },
    { timeoutMs },
  );
}

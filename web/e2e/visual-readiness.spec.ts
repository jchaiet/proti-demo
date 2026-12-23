import { expect, test } from "@playwright/test";

import { preparePublishedScreenshot } from "./helpers/visual-readiness";

const origin = "https://visual-readiness.test";
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="teal"/></svg>';

test.describe("Published visual screenshot readiness", () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(
      !testInfo.project.name.startsWith("chromium-"),
      "Published snapshots use Chromium",
    );
    await page.route(`${origin}/**`, async (route) => {
      if (new URL(route.request().url()).pathname.startsWith("/broken")) {
        await route.fulfill({ status: 404, body: "Missing image" });
      } else {
        await route.fulfill({ contentType: "image/svg+xml", body: svg });
      }
    });
  });

  test("loads and decodes distant responsive thumbnails without forcing hidden images", async ({
    page,
  }) => {
    await page.setContent(
      `
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <main>
        <div style="height: 4000px"></div>
        <img id="thumbnail" alt="Below-fold thumbnail" width="320" height="180"
          loading="lazy" src="${origin}/fallback.svg"
          srcset="${origin}/320.svg 320w, ${origin}/640.svg 640w" sizes="auto, 100vw">
        <div style="display: none"><img loading="lazy" src="${origin}/broken-hidden.svg"></div>
        <div style="overflow: hidden; width: 100px; height: 100px; position: relative">
          <img loading="lazy" width="100" height="100" style="position: absolute; left: 200px" src="${origin}/broken-clipped.svg">
        </div>
      </main>`,
      { waitUntil: "load" },
    );

    await preparePublishedScreenshot(page);

    const image = page.locator("#thumbnail");
    await expect(image).toHaveAttribute("loading", "lazy");
    await expect(image).toHaveAttribute("sizes", "auto, 100vw");
    expect(
      await image.evaluate((element: HTMLImageElement) => ({
        loaded: element.complete && element.naturalWidth > 0,
        responsive: /\/(320|640)\.svg$/.test(element.currentSrc),
      })),
    ).toEqual({ loaded: true, responsive: true });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test("handles a page that grows when a thumbnail loads", async ({ page }) => {
    await page.setContent(`
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <main>
        <div style="height: 6000px"></div>
        <img id="growing-image" alt="Growing thumbnail" loading="lazy"
          style="width: 320px; height: auto; min-height: 20px" src="${origin}/image.svg">
      </main>`);

    await preparePublishedScreenshot(page);

    const image = page.locator("#growing-image");
    expect(
      await image.evaluate((element: HTMLImageElement) => ({
        loaded: element.complete && element.naturalWidth > 0,
        height: element.getBoundingClientRect().height,
      })),
    ).toEqual({ loaded: true, height: 180 });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test("reports broken visible images instead of accepting blank snapshots", async ({
    page,
  }) => {
    await page.setContent(
      `<meta name="viewport" content="width=device-width, initial-scale=1"><main><div style="height: 4000px"></div><img alt="Broken thumbnail" width="320" height="180" loading="lazy" src="${origin}/broken.svg"></main>`,
    );
    await expect(preparePublishedScreenshot(page)).rejects.toThrow(
      /Image failed to load: image "Broken thumbnail"/,
    );
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test("bounds a stalled decode and restores scroll position", async ({
    page,
  }) => {
    await page.setContent(
      `<meta name="viewport" content="width=device-width, initial-scale=1"><main><div style="height: 4000px"></div><img alt="Stalled thumbnail" width="320" height="180" loading="lazy" src="${origin}/image.svg"></main>`,
    );
    await page.evaluate(() => {
      HTMLImageElement.prototype.decode = () => new Promise<void>(() => {});
    });
    // Allow sufficient time to reach the distant thumbnail but not to hang.
    await expect(
      preparePublishedScreenshot(page, { timeoutMs: 4_000 }),
    ).rejects.toThrow(
      /Visual readiness timed out: decoding image "Stalled thumbnail"/,
    );
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });
});

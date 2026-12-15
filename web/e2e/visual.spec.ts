import { expect, test } from "@playwright/test";

import { getE2ERoutes } from "./helpers/routes";
import { preparePublishedScreenshot } from "./helpers/visual-readiness";

const routes = getE2ERoutes();

for (const route of routes) {
  test(`${route.name} visual baseline`, async ({ page }) => {
    // Allow a bounded readiness sweep on long CMS-backed pages.
    test.setTimeout(60_000);

    const response = await page.goto(route.path, {
      waitUntil: "load",
    });

    expect(
      response,
      `No document response was received for ${route.path}`,
    ).not.toBeNull();

    expect(
      response?.status(),
      `${route.path} returned HTTP ${response?.status()}`,
    ).toBeLessThan(400);

    await expect(page.locator("main")).toBeVisible();

    await expect(
      page.locator("nextjs-portal"),
      "Visual baselines must not include the Next.js development overlay",
    ).toHaveCount(0);

    await preparePublishedScreenshot(page);

    await expect(page).toHaveScreenshot(`${route.name}.png`, {
      fullPage: true,
    });
  });
}

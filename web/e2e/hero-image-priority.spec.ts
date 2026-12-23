import { expect, test } from "@playwright/test";

const fixtureMode = process.env.PROTI_VISUAL_FIXTURES === "1";

test.describe("Raster Hero image delivery", () => {
  test.skip(!fixtureMode, "Build and run with PROTI_VISUAL_FIXTURES=1");

  // The actual Mino markup must honor our server-side priority policy.
  for (const javaScriptEnabled of [false, true]) {
    test.describe(`JavaScript ${javaScriptEnabled ? "enabled" : "disabled"}`, () => {
      test.use({ javaScriptEnabled });
      test("prioritizes only the leading image and reserves dimensions", async ({
        page,
      }) => {
        const response = await page.goto("/visual-fixtures/hero-image", {
          waitUntil: "load",
        });
        expect(response?.status()).toBe(200);
        const fixture = page.locator('main[data-visual-fixture="hero-image"]');
        await expect(
          fixture.getByText("Image delivery reference", { exact: true }),
        ).toBeVisible();
        const leading = fixture.getByAltText("Leading raster landscape", {
          exact: true,
        });
        const following = fixture.getByAltText("Following raster landscape", {
          exact: true,
        });
        await expect(leading).toBeVisible();
        await expect(leading).toHaveAttribute("loading", "eager");
        await expect(leading).toHaveAttribute("fetchpriority", "high");
        await expect(leading).toHaveAttribute("width", "1920");
        await expect(leading).toHaveAttribute("height", "1080");
        await expect
          .poll(() =>
            leading.evaluate((el) => {
              const img = el as HTMLImageElement;
              return img.complete && img.naturalWidth > 0;
            }),
          )
          .toBe(true);
        await expect(following).toBeAttached();
        await expect(following).toHaveAttribute("loading", "lazy");
        await expect(following).not.toHaveAttribute("fetchpriority", "high");
        await expect(fixture.locator('img[fetchpriority="high"]')).toHaveCount(
          1,
        );
        // Native lazy loading may fetch within the browser's distance threshold;
        // do not assert that a below-fold resource is never requested.
        await expect(following).toHaveAttribute("width", "1200");
        await expect(following).toHaveAttribute("height", "675");
      });
    });
  }
});

import { expect, test } from "@playwright/test";

// These tests use the existing deterministic fixtures and real BlockRenderer.
// Verify visible DOM content, not strings embedded in a serialized RSC script.
const fixtureMode = process.env.PROTI_VISUAL_FIXTURES === "1";
const scenarios = [
  {
    slug: "hero",
    texts: ["Build confidently with Proti", "PROTI VISUAL REGRESSION"],
  },
  {
    slug: "content",
    texts: ["Content that stays consistent", "PROTI CONTENT FIXTURE"],
  },
  {
    slug: "rich-text",
    texts: ["Portable Text rendering", "Stable editorial typography"],
  },
  {
    slug: "accordion",
    texts: [
      "Frequently asked questions",
      "How are visual fixtures rendered?",
      "One panel at a time",
    ],
  },
  {
    slug: "tabs",
    texts: [
      "Explore component states",
      "Overview panel: stable introductory copy",
    ],
  },
  { slug: "carousel", texts: ["A consistent visual sequence"] },
  {
    slug: "grid",
    texts: ["Single-column reference", "Mixed cards at desktop width"],
  },
  { slug: "cards", texts: ["Article card variants", "Resource card variants"] },
] as const;

test.describe("Initial frontend content without browser JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test.skip(!fixtureMode, "Build and run with PROTI_VISUAL_FIXTURES=1");
  for (const scenario of scenarios) {
    test(`${scenario.slug} renders initial content`, async ({ page }) => {
      const response = await page.goto(`/visual-fixtures/${scenario.slug}`, {
        waitUntil: "load",
      });
      expect(response?.status()).toBe(200);
      const fixture = page.locator(
        `main[data-visual-fixture="${scenario.slug}"]`,
      );
      await expect(fixture).toBeVisible();
      for (const text of scenario.texts) {
        await expect(fixture.getByText(text, { exact: false })).toBeVisible();
      }
      if (scenario.slug === "hero") {
        await expect(
          fixture.locator('a[href="#fixture-details"]'),
        ).toContainText("Explore the fixture");
        await expect(page.locator("#fixture-details")).toHaveCount(1);
      }
      if (scenario.slug === "tabs") {
        await expect(
          fixture.getByRole("tab", { name: /Overview/i }),
        ).toHaveAttribute("aria-selected", "true");
      }
      if (scenario.slug === "carousel") {
        await expect(
          fixture.getByAltText("Carousel slide one: teal geometry").first(),
        ).toBeVisible();
      }
    });
  }
});

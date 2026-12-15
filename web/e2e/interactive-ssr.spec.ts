import { expect, test } from "@playwright/test";

// This complements the existing interactive visual tests: it checks real
// server-rendered content without allowing client JavaScript to fill it in.
// Fixture routes remain strictly local/opt-in.
test.use({ javaScriptEnabled: false });

const cases = [
  {
    name: "accordion",
    heading: "Frequently asked questions",
    initialText: "How are visual fixtures rendered?",
  },
  {
    name: "carousel",
    heading: "A consistent visual sequence",
    imageAlt: "Carousel slide one: teal geometry",
  },
  {
    name: "tabs",
    heading: "Explore component states",
    initialText: "Overview panel: stable introductory copy",
  },
] as const;

for (const fixture of cases) {
  test(`${fixture.name}: initial content is visible without browser JavaScript`, async ({
    page,
  }) => {
    test.skip(
      process.env.PROTI_VISUAL_FIXTURES !== "1",
      "Run with opt-in local fixtures",
    );
    const response = await page.goto(`/visual-fixtures/${fixture.name}`, {
      waitUntil: "load",
    });
    expect(response?.status()).toBe(200);
    const main = page.locator(`main[data-visual-fixture="${fixture.name}"]`);
    await expect(
      main.getByText(fixture.heading, { exact: true }),
    ).toBeVisible();
    if ("initialText" in fixture) {
      await expect(
        main.getByText(fixture.initialText, { exact: false }),
      ).toBeVisible();
    } else {
      await expect(main.getByAltText(fixture.imageAlt).first()).toBeVisible();
    }
  });
}

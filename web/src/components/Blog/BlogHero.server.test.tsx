import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BlogHero } from "./BlogHero";

// Exercise the real Mino Hero, unlike the prop-mapping unit tests.
describe("BlogHero server markup", () => {
  it("preserves localized links, date semantics and LCP image metadata", () => {
    const html = renderToStaticMarkup(
      <BlogHero
        title="Nutrición"
        publishedDate="1 de septiembre de 2026"
        publishedDateTime="2026-09-01T12:00:00Z"
        imageUrl="https://example.test/blog.jpg"
        imageSrcSet="https://example.test/blog-480.jpg 480w, https://example.test/blog.jpg 1600w"
        imageWidth={1600}
        imageHeight={900}
        imageAlt="Article image"
        authorName="Jane Smith"
        authorHref="/es-us/authors/jane-smith"
        bylineLabel="Por"
        localePrefix="/es-us"
        taxonomy={[
          {
            _id: "nutrition",
            _type: "taxonomy",
            title: "Nutrición",
            slug: "nutricion",
          },
        ]}
      />,
    );
    expect(html).toMatch(/<h1\b/);
    expect(html).toMatch(/<time\b[^>]*\bdatetime="2026-09-01T12:00:00Z"/i);
    expect(html).toContain('href="/es-us/authors/jane-smith"');
    expect(html).toContain('href="/es-us/search?q=nutrici%C3%B3n"');
    expect(html).toMatch(/fetchpriority="high"/i);
    expect(html).toContain('loading="eager"');
    expect(html).toContain("480w");
    expect(html).toContain('alt="Article image"');
  });
});

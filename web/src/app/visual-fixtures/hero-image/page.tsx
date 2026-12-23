import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BlockRenderer } from "@/components/BlockRenderer";
import { heroImageVisualBlocks } from "@/visual-fixtures/hero-image";
import { visualFixturesEnabled } from "@/visual-fixtures/enabled";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Raster Hero performance fixture | Proti",
  robots: { index: false, follow: false },
};

export default function HeroImageFixturePage() {
  if (!visualFixturesEnabled()) notFound();

  return (
    <main data-mino-theme data-visual-fixture="hero-image">
      <BlockRenderer
        blocks={heroImageVisualBlocks}
        context={{ siteId: "visual-fixtures", locale: "en-us" }}
      />
    </main>
  );
}

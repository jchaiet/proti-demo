import type { ReactNode } from "react";

import type { CmsNavigationOverride } from "@/cms/types";

import {
  mapNavigationFooter,
  mapNavigationHeader,
} from "@/cms/mappers/navigation";

import { resolveNavigation } from "@/cms/resolvers/navigation";

import { resolveSiteLocales } from "@/sanity/queries/site";

import { ModalRegistry } from "@/components/ModalRegistry";
import { collectModalIds } from "@/components/ModalRegistry/modal-selection";

import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";

import styles from "./styles.module.css";

export interface SiteLayoutProps {
  siteId: string;
  locale: string;

  navigationOverride?: CmsNavigationOverride;

  homeHref?: string;

  /**
   * Exact translated CMS-document URLs keyed by Site locale.
   *
   * Only exact translated equivalents are exposed in the language selector.
   * If no alternate translation exists, the language control is hidden.
   */
  localeHrefs?: Record<string, string>;

  visualEditing?: boolean;

  /**
   * Complete projected CMS content for the current route. Omit this for
   * custom/programmatic triggers whose modal references cannot be discovered.
   * An empty array indicates a route with no authored body CTAs.
   */
  modalSources?: readonly unknown[];

  children: ReactNode;
}

export async function SiteLayout({
  siteId,
  locale,
  navigationOverride,
  homeHref = "/",
  localeHrefs,
  visualEditing = false,
  modalSources,
  children,
}: SiteLayoutProps) {
  const [navigation, localeConfig] = await Promise.all([
    resolveNavigation({
      siteId,
      locale,
      override: navigationOverride,
      visualEditing,
    }),

    resolveSiteLocales(siteId),
  ]);

  const [header, footer] = await Promise.all([
    mapNavigationHeader(navigation?.header, visualEditing),
    mapNavigationFooter(navigation?.footer),
  ]);

  const defaultLocale = localeConfig?.defaultLocale ?? locale;

  const locales = localeConfig?.locales ?? [];

  const requestedModalIds =
    !visualEditing && modalSources !== undefined
      ? collectModalIds([navigation, ...modalSources])
      : undefined;

  return (
    <div data-mino-theme className={styles.siteLayout}>
      {header ? (
        <SiteHeader
          header={header}
          homeHref={homeHref}
          locale={locale}
          defaultLocale={defaultLocale}
          locales={locales}
          localeHrefs={localeHrefs}
        />
      ) : null}

      <div className={styles.main}>{children}</div>

      {footer ? <SiteFooter footer={footer} homeHref={homeHref} /> : null}

      <ModalRegistry
        siteId={siteId}
        locale={locale}
        visualEditing={visualEditing}
        requestedModalIds={requestedModalIds}
      />
    </div>
  );
}

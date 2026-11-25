/**
 * SEO metadata helpers. `buildMetadata` produces a fully-populated Next.js Metadata
 * object (title template, Open Graph, Twitter, robots) from a few page-level inputs,
 * so every route gets consistent, SEO-ready tags.
 */
import type { Metadata } from "next";

import { env } from "@/config/env";
import { siteConfig } from "@/config/site";

export const baseMetadata: Metadata = {
  metadataBase: new URL(env.NEXT_PUBLIC_APP_URL),
  title: {
    default: siteConfig.name,
    template: `%s · ${siteConfig.shortName}`,
  },
  description: siteConfig.description,
  applicationName: siteConfig.name,
  keywords: [...siteConfig.keywords],
  authors: [{ name: siteConfig.name }],
  creator: siteConfig.name,
  openGraph: {
    type: "website",
    locale: siteConfig.locale,
    url: siteConfig.url,
    siteName: siteConfig.name,
    title: siteConfig.name,
    description: siteConfig.description,
    images: [
      {
        url: siteConfig.ogImage,
        width: siteConfig.ogImageWidth,
        height: siteConfig.ogImageHeight,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: siteConfig.name,
    description: siteConfig.description,
    images: [siteConfig.ogImage],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true },
  },
  /*
   * No `icons` here on purpose.
   *
   * `app/favicon.ico` and `app/apple-icon.png` are the App Router's own
   * convention: Next finds them and writes the link tags itself, at the right
   * sizes and with a hash so a changed icon is not served from a stale cache.
   * Naming one here overrides all of that and silently drops the Apple icon,
   * which is how the tab ended up showing the framework's default mark instead
   * of the school's.
   */
};

/** Build per-page metadata that inherits the base template. */
export function buildMetadata({
  title,
  description,
  path = "/",
  noIndex = false,
}: {
  title?: string;
  description?: string;
  path?: string;
  noIndex?: boolean;
}): Metadata {
  return {
    title,
    description: description ?? siteConfig.description,
    alternates: { canonical: path },
    robots: noIndex ? { index: false, follow: false } : undefined,
    openGraph: {
      title: title ?? siteConfig.name,
      description: description ?? siteConfig.description,
      url: path,
    },
  };
}

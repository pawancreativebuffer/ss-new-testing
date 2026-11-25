/**
 * Static, app-wide site configuration (name, description, links, default SEO).
 * Pure data — safe to import anywhere (server or client).
 */
export const siteConfig = {
  name: "Super School",
  shortName: "SuperSchool",
  description:
    "Super School — school management & fundraising platform for special-needs education.",
  url: "https://superschool.org",
  /*
   * The picture a shared link shows.
   *
   * This pointed at `/og.png`, which has never been in the repository — so a
   * link pasted into a chat or an email showed an empty box where the school's
   * name should be. The logo is the one image this app actually has.
   */
  ogImage: "/logo.png",
  ogImageWidth: 307,
  ogImageHeight: 200,
  locale: "en_US",
  themeColor: "#0a0a0a",
  links: {
    support: "mailto:team@superschool.org",
  },
  /** Default keywords for SEO metadata. */
  keywords: [
    "school management",
    "special needs education",
    "attendance",
    "fundraising",
    "student records",
  ],
} as const;

export type SiteConfig = typeof siteConfig;

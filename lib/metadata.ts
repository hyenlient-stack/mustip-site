// lib/metadata.ts
import type { Metadata } from "next";
import { site } from "@/lib/site";
import { routing } from "@/i18n/routing";

const OG_LOCALE: Record<string, string> = {
  ko: "ko_KR",
  en: "en_US",
  ja: "ja_JP",
  zh: "zh_CN",
};

/**
 * Generates per-page canonical + hreflang(ko/en/x-default) + OpenGraph.
 * path examples: "" or "/" (home), "/about", "/filing-in-korea"
 * x-default points to English (primary target: foreign applicants).
 */
export function pageMetadata(opts: {
  locale: string;
  path: string;
  title: string;
  description: string;
  absoluteTitle?: boolean;
  /** Languages in which this page really exists. Defaults to all; listing the others would point hreflang at redirects. */
  locales?: readonly string[];
  /** Keep the page out of search results (it still renders and links normally). */
  noindex?: boolean;
}): Metadata {
  const { locale, path, title, description, absoluteTitle, noindex } = opts;
  const available = opts.locales ?? routing.locales;
  const xDefault = available.includes("en") ? "en" : available[0];
  const p = path === "/" ? "" : path;
  const url = `${site.url}/${locale}${p}`;
  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    ...(noindex ? { robots: { index: false, follow: true } } : {}),
    alternates: {
      canonical: url,
      languages: Object.fromEntries([
        ...available.map((l) => [l, `${site.url}/${l}${p}`]),
        ["x-default", `${site.url}/${xDefault}${p}`],
      ]),
    },
    openGraph: {
      type: "website",
      url,
      title,
      description,
      images: [{ url: `/api/og?locale=${locale}`, width: 1200, height: 630 }],
      locale: OG_LOCALE[locale] ?? "en_US",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [`/api/og?locale=${locale}`],
    },
  };
}

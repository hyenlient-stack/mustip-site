// lib/structured-data.ts
import { site } from "@/lib/site";

export const ORG_ID = `${site.url}/#organization`;

/** Stable node id for an attorney, shared by the attorneys page and article authorship. */
export function personId(locale: string, key: string) {
  return `${site.url}/${locale}/attorneys#${key}`;
}

export function organizationLd(locale: string) {
  const localeName: Record<string, string> = {
    ko: site.name,
    en: site.nameEn,
    ja: site.nameEn,  // Phase B: replace with site.nameJa when available
    zh: site.nameEn,  // Phase B: replace with site.nameZh when available
  };
  const localeStreet: Record<string, string> = {
    ko: site.address.street,
    en: site.address.streetEn,
    ja: site.address.streetEn,
    zh: site.address.streetEn,
  };
  const localeCity: Record<string, string> = {
    ko: "서울특별시 송파구",
    en: "Songpa-gu, Seoul",
    ja: "Songpa-gu, Seoul",
    zh: "Songpa-gu, Seoul",
  };
  const ld: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": ["LegalService", "ProfessionalService"],
    "@id": ORG_ID,
    name: localeName[locale] ?? site.nameEn,
    legalName: site.legalName,
    url: `${site.url}/${locale}`,
    logo: `${site.url}/logo-header.png`,
    image: `${site.url}/api/og?locale=${locale}`,
    email: site.email,
    telephone: site.telephone,
    address: {
      "@type": "PostalAddress",
      streetAddress: localeStreet[locale] ?? site.address.streetEn,
      addressLocality: localeCity[locale] ?? "Songpa-gu, Seoul",
      postalCode: site.address.postalCode,
      addressCountry: "KR",
    },
    geo: {
      "@type": "GeoCoordinates",
      latitude: site.geo.lat,
      longitude: site.geo.lng,
    },
    areaServed: ["KR", "US", "EP", "JP", "CN", "WO"],
    knowsLanguage: ["ko", "en", "ja", "zh"],
    knowsAbout: [
      "Patent prosecution in Korea",
      "Trademark registration in Korea",
      "Industrial design registration",
      "PCT national phase entry",
      "Madrid Protocol designation of Korea",
      "Freedom to operate analysis",
      "IP valuation and technology transfer",
    ],
  };
  if (site.foundingDate) ld.foundingDate = site.foundingDate;
  const sameAs = [site.socials.linkedin].filter(Boolean);
  if (sameAs.length) ld.sameAs = sameAs;
  return ld;
}

export function websiteLd(locale: string) {
  const name = ({ ko: site.name, en: site.nameEn, ja: site.nameEn, zh: site.nameEn }[locale]) ?? site.nameEn;
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${site.url}/#website`,
    url: `${site.url}/${locale}`,
    name,
    inLanguage: locale,
    publisher: { "@id": ORG_ID },
  };
}

export type PersonInput = {
  id?: string;
  url?: string;
  name: string;
  jobTitle?: string;
  knowsAbout?: string[];
  alumniOf?: string[];
};

export function personLd(p: PersonInput) {
  const ld: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Person",
    name: p.name,
    worksFor: { "@id": ORG_ID },
  };
  if (p.id) ld["@id"] = p.id;
  if (p.url) ld.url = p.url;
  if (p.jobTitle) ld.jobTitle = p.jobTitle;
  if (p.knowsAbout?.length) ld.knowsAbout = p.knowsAbout;
  if (p.alumniOf?.length) ld.alumniOf = p.alumniOf;
  return ld;
}

export function faqPageLd(items: { q: string; a: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((it) => ({
      "@type": "Question",
      name: it.q,
      acceptedAnswer: { "@type": "Answer", text: it.a },
    })),
  };
}

export function breadcrumbLd(
  locale: string,
  trail: { name: string; path: string }[]
) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((t, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: t.name,
      item: `${site.url}/${locale}${t.path === "/" ? "" : t.path}`,
    })),
  };
}

/**
 * Article for a page of the site. When a reviewing attorney is given, a WebPage node carries
 * `reviewedBy` and `lastReviewed` (schema.org defines those on WebPage, not on Article).
 */
export function articleLd(o: {
  locale: string;
  path: string;
  headline: string;
  description: string;
  datePublished: string;
  dateModified: string;
  author?: { id: string; name: string };
  reviewer?: { id: string; name: string; lastReviewed: string };
  citations?: string[];
}): object[] {
  const url = `${site.url}/${o.locale}${o.path}`;
  const article: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Article",
    "@id": `${url}#article`,
    headline: o.headline,
    description: o.description,
    datePublished: o.datePublished,
    dateModified: o.dateModified,
    inLanguage: o.locale,
    url,
    mainEntityOfPage: o.reviewer ? { "@id": `${url}#webpage` } : url,
    image: `${site.url}/api/og?locale=${o.locale}`,
    publisher: { "@id": ORG_ID },
  };
  if (o.author) article.author = { "@type": "Person", "@id": o.author.id, name: o.author.name };
  if (o.citations?.length) article.citation = o.citations;
  const nodes: object[] = [article];
  if (o.reviewer) {
    nodes.push({
      "@context": "https://schema.org",
      "@type": "WebPage",
      "@id": `${url}#webpage`,
      url,
      name: o.headline,
      inLanguage: o.locale,
      mainEntity: { "@id": `${url}#article` },
      reviewedBy: { "@type": "Person", "@id": o.reviewer.id, name: o.reviewer.name },
      lastReviewed: o.reviewer.lastReviewed,
    });
  }
  return nodes;
}

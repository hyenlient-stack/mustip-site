// app/[locale]/guides/[slug]/page.tsx
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Link, redirect } from "@/i18n/navigation";
import { JsonLd } from "@/components/json-ld";
import { PageHero } from "@/components/page-hero";
import { Markdown } from "@/components/markdown";
import { pageMetadata } from "@/lib/metadata";
import { articleLd, breadcrumbLd, personId } from "@/lib/structured-data";
import { LANGS, type Lang } from "@/lib/content/schema";
import { getPublishedGuide, publishedGuides, publishedLangs } from "@/lib/content/load";

export async function generateStaticParams() {
  return publishedGuides().map((g) => ({ locale: g.lang, slug: g.slug }));
}

const asLang = (l: string): Lang => ((LANGS as readonly string[]).includes(l) ? (l as Lang) : "en");

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  const g = getPublishedGuide(slug, asLang(locale));
  if (!g) return {};
  return pageMetadata({
    locale,
    path: `/guides/${slug}`,
    title: g.frontmatter.title,
    description: g.frontmatter.description,
    locales: publishedLangs(slug), // hreflang only for languages that really exist
  });
}

export default async function GuidePage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const lang = asLang(locale);
  const g = getPublishedGuide(slug, lang);
  if (!g) {
    // Not in this language: send people who switched language to the guide list instead of a 404.
    if (publishedLangs(slug).length > 0) redirect({ href: "/guides", locale });
    notFound();
  }

  const t = await getTranslations("guides");
  const ta = await getTranslations("attorneys");
  type AKey = Parameters<typeof ta>[0];
  const person = (key?: string) =>
    key && ta.has(`${key}Name` as AKey)
      ? { id: personId(locale, key), name: ta(`${key}Name` as AKey) }
      : undefined;
  const f = g.frontmatter;
  const author = person(f.author);
  const reviewer = person(f.reviewedBy);
  const path = `/guides/${slug}`;

  const ld = [
    ...articleLd({
      locale,
      path,
      headline: f.title,
      description: f.description,
      datePublished: f.datePublished!,
      dateModified: f.dateModified!,
      author,
      reviewer: reviewer && { ...reviewer, lastReviewed: f.lastVerified! },
      citations: f.sources.map((s) => s.url),
    }),
    breadcrumbLd(locale, [
      { name: t("metaTitle"), path: "/guides" },
      { name: f.title, path },
    ]),
  ];

  return (
    <>
      <JsonLd data={ld} />
      {/* PageHero provides the single h1 for this page */}
      <PageHero title={f.title} />
      <article className="mx-auto max-w-3xl px-4 py-12 md:px-6 md:py-20">
        <Link href="/guides" className="text-sm text-brand hover:underline">
          ← {t("backToList")}
        </Link>

        <p className="mt-4 text-lg leading-relaxed text-ink">{f.description}</p>
        <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-sm text-ink-subtle">
          {author && (
            <div className="flex gap-1.5">
              <dt>{t("writtenBy")}</dt>
              <dd className="text-ink-muted">{author.name}</dd>
            </div>
          )}
          {reviewer && (
            <div className="flex gap-1.5">
              <dt>{t("reviewedBy")}</dt>
              <dd className="text-ink-muted">{reviewer.name}</dd>
            </div>
          )}
          <div className="flex gap-1.5">
            <dt>{t("lastVerified")}</dt>
            <dd className="text-ink-muted">{f.lastVerified}</dd>
          </div>
        </dl>

        {lang !== "ko" && (
          <p className="mt-6 rounded-lg bg-surface px-4 py-3 text-sm text-ink-muted">
            {t("aiTranslation")}{" "}
            {publishedLangs(slug).includes("ko") && (
              <Link href={`/guides/${slug}`} locale="ko" className="text-brand underline underline-offset-2">
                {t("koreanOriginal")}
              </Link>
            )}
          </p>
        )}

        <div className="mt-2">
          <Markdown>{g.body}</Markdown>
        </div>

        <section className="mt-12">
          <h2 className="text-lg font-bold text-ink">{t("sources")}</h2>
          <ul className="mt-3 space-y-1.5 text-sm text-ink-muted">
            {f.sources.map((s) => (
              <li key={s.url}>
                <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-brand underline underline-offset-2 hover:no-underline">
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </section>

        <p className="mt-10 text-sm leading-relaxed text-ink-subtle">{t("disclaimer")}</p>
      </article>
    </>
  );
}

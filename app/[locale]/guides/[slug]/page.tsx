// app/[locale]/guides/[slug]/page.tsx
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Link } from "@/i18n/navigation";
import { JsonLd } from "@/components/json-ld";
import { PageHero } from "@/components/page-hero";
import { Markdown } from "@/components/markdown";
import { Toc } from "@/components/toc";
import { uniqueHeadingIds } from "@/lib/content/headings";
import { pageMetadata } from "@/lib/metadata";
import { site } from "@/lib/site";
import { articleLd, breadcrumbLd, personId } from "@/lib/structured-data";
import { LANGS, type Lang } from "@/lib/content/schema";
import { getPublishedGuide, publishedGuides, publishedLangs } from "@/lib/content/gate";
import { displayMeta } from "@/lib/content/display";

// Only what the gate publishes exists; any other language or slug is a 404, never a redirect.
export const dynamicParams = false;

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
  if (!g) notFound();

  const t = await getTranslations("guides");
  const ta = await getTranslations("attorneys");
  type AKey = Parameters<typeof ta>[0];
  const person = (key?: string) =>
    key && ta.has(`${key}Name` as AKey)
      ? { id: personId(locale, key), name: ta(`${key}Name` as AKey) }
      : undefined;
  const f = g.frontmatter;
  const isTranslation = lang !== "ko";
  // A translation is not reviewed itself. The only review it can cite is the Korean master's, and its
  // labels (author, lastVerified) are the master's too: displayMeta, shared with the guides index (the
  // gate also requires the translation's own author/reviewedBy to equal the master's).
  const master = isTranslation ? getPublishedGuide(slug, "ko") : undefined;
  const meta = displayMeta(g, master);
  const author = person(meta.author);
  const lastVerified = meta.lastVerified!;
  const masterReviewer = person(master?.frontmatter.reviewedBy);
  const reviewer = isTranslation ? undefined : person(f.reviewedBy);
  const path = `/guides/${slug}`;
  // The attorneys page has no per-person anchors (its cards carry no ids), so the name links to the page.
  const PersonLink = ({ name }: { name: string }) => (
    <Link href="/attorneys" className="underline underline-offset-2 hover:text-ink">
      {name}
    </Link>
  );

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
      <article className={`mx-auto ${lang === "en" ? "max-w-[37rem]" : "max-w-3xl"} px-4 py-12 md:px-6 md:py-20 print:max-w-none print:px-0 print:py-0`} style={{ "--measure": lang === "en" ? "34rem" : "65ch" } as React.CSSProperties}>
        <Link href="/guides" className="text-sm text-brand hover:underline print:hidden">
          ← {t("backToList")}
        </Link>

        {/* Print only: the page's own address, same URL as its canonical link (not a new claim). */}
        <p data-print-url className="hidden break-all text-sm print:block">
          {`${site.url}/${locale}${path}`}
        </p>

        <p className="mt-4 max-w-(--measure) text-lg leading-relaxed text-ink">{f.description}</p>
        <dl className="mt-4 flex max-w-(--measure) flex-wrap gap-x-6 gap-y-1 text-sm text-ink-subtle">
          {author && (
            <div className="flex gap-1.5">
              <dt>{t("writtenBy")}</dt>
              <dd className="text-ink-muted">
                <PersonLink name={author.name} />
              </dd>
            </div>
          )}
          {reviewer && (
            <div className="flex gap-1.5">
              <dt>{t("reviewedBy")}</dt>
              <dd className="text-ink-muted">
                <PersonLink name={reviewer.name} />
              </dd>
            </div>
          )}
          <div className="flex gap-1.5">
            <dt>{t("lastVerified")}</dt>
            <dd className="text-ink-muted">
              <time dateTime={lastVerified}>{lastVerified}</time>
            </dd>
          </div>
          <div className="flex gap-1.5">
            <dt>{t("publishedOn")}</dt>
            <dd className="text-ink-muted">
              <time dateTime={f.datePublished!}>{f.datePublished}</time>
            </dd>
          </div>
          <div className="flex gap-1.5">
            <dt>{t("modifiedOn")}</dt>
            <dd className="text-ink-muted">
              <time dateTime={f.dateModified!}>{f.dateModified}</time>
            </dd>
          </div>
        </dl>

        {isTranslation && (
          <p className="mt-6 max-w-(--measure) rounded-lg bg-surface px-4 py-3 text-sm text-ink-muted">
            {master && masterReviewer && (
              <>
                {t("translationReviewedNote", { name: masterReviewer.name, date: master.frontmatter.lastVerified! })}{" "}
              </>
            )}
            {t("aiTranslation")}{" "}
            {publishedLangs(slug).includes("ko") && (
              <Link href={`/guides/${slug}`} locale="ko" hrefLang="ko" className="text-brand underline underline-offset-2">
                {t("koreanOriginal")}
              </Link>
            )}
          </p>
        )}

        <Toc headings={uniqueHeadingIds(g.body)} label={t("tocLabel")} title={t("tocTitle")} />

        <div className="mt-2">
          <Markdown labels={{ section: (title) => t("sectionLink", { title }), table: t("tableLabel") }}>{g.body}</Markdown>
        </div>

        <section className="mt-12">
          <h2 id="sources" className="scroll-mt-24 text-lg font-bold text-ink">{t("sources")}</h2>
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

        <p className="mt-10 max-w-(--measure) text-sm leading-relaxed text-ink-subtle">{t("disclaimer")}</p>
      </article>
    </>
  );
}

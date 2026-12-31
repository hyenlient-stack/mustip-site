// app/[locale]/guides/page.tsx
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHero } from "@/components/page-hero";
import { Link } from "@/i18n/navigation";
import { pageMetadata } from "@/lib/metadata";
import { LANGS, type Lang } from "@/lib/content/schema";
import { getPublishedGuide, publishedGuides } from "@/lib/content/gate";
import { displayMeta } from "@/lib/content/display";

export async function generateStaticParams() {
  return LANGS.map((locale) => ({ locale }));
}

const asLang = (l: string): Lang => ((LANGS as readonly string[]).includes(l) ? (l as Lang) : "en");

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "guides" });
  const withGuides = LANGS.filter((l) => publishedGuides(l).length > 0);
  return pageMetadata({
    locale,
    path: "/guides",
    title: t("metaTitle"),
    description: t("metaDescription"),
    // An index with nothing on it is thin content. It is indexed from the first guide in this language.
    noindex: publishedGuides(asLang(locale)).length === 0,
    locales: withGuides.length ? withGuides : [asLang(locale)],
  });
}

export default async function GuidesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("guides");
  const guides = publishedGuides(asLang(locale));

  return (
    <>
      <PageHero title={t("heroTitle")} subtitle={t("heroSubtitle")} />
      <section className="py-10 md:py-20">
        <div className="mx-auto max-w-4xl px-4 md:px-6">
          <h2 className="text-2xl font-extrabold text-ink md:text-4xl">{t("sectionTitle")}</h2>
          {guides.length === 0 ? (
            <p className="mt-8 text-ink-subtle">{t("noGuides")}</p>
          ) : (
            <ul className="mt-8 space-y-6">
              {guides.map((g) => (
                <li key={g.slug} className="card-surface p-6">
                  {/* a translation shows the Korean master's date, exactly like the guide page (displayMeta) */}
                  <p className="mb-2 text-xs text-ink-subtle">
                    {t("lastVerified")} {displayMeta(g, getPublishedGuide(g.slug, "ko")).lastVerified}
                  </p>
                  <h3 className="text-lg font-bold text-ink">{g.frontmatter.title}</h3>
                  <p className="mt-2 leading-relaxed text-ink-muted">{g.frontmatter.description}</p>
                  <Link
                    href={`/guides/${g.slug}`}
                    className="hit-area mt-3 inline-block text-sm font-medium text-brand hover:underline"
                  >
                    {t("readMore")} →
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </>
  );
}

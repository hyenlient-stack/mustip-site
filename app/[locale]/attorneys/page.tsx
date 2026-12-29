// app/[locale]/attorneys/page.tsx
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHero } from "@/components/page-hero";
import { CTAContact } from "@/components/cta-contact";
import { AttorneysContent } from "./AttorneysContent";
import { JsonLd } from "@/components/json-ld";
import { personLd, personId } from "@/lib/structured-data";
import { site } from "@/lib/site";
import { pageMetadata } from "@/lib/metadata";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "attorneys" });
  return pageMetadata({
    locale,
    path: "/attorneys",
    title: t("metaTitle"),
    description: t("metaDescription"),
  });
}

export default async function AttorneysPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("attorneys");

  // Person JSON-LD for each attorney (key order matches the page; index 3 sits after 4)
  const tAtty = await getTranslations({ locale, namespace: "attorneys" });
  type AttyKey = Parameters<typeof tAtty>[0];
  const has = (k: string) => tAtty.has(k as AttyKey);
  const people = [1, 2, 9, 4, 3, 5, 6, 7, 8].map((n) => {
    const key = `featured${n}`;
    const knowsAbout: string[] = [];
    for (let i = 1; has(`${key}Specialty${i}`); i++) knowsAbout.push(tAtty(`${key}Specialty${i}` as AttyKey));
    return personLd({
      id: personId(locale, key),
      url: `${site.url}/${locale}/attorneys`,
      name: tAtty(`${key}Name` as AttyKey),
      jobTitle: has(`${key}Role`) ? tAtty(`${key}Role` as AttyKey) : undefined,
      knowsAbout,
    });
  });

  return (
    <>
      <JsonLd data={people} />
      <PageHero
        title={t("heroTitle")}
        subtitle={t("heroSubtitle")}
        backgroundImage="/attorneys/%ED%8C%80%EC%83%81%EB%8B%A8%EB%B0%B0%EA%B2%BD.jpg"
      />
      <AttorneysContent />
      <CTAContact />
    </>
  );
}

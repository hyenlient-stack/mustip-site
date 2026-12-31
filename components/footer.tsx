import Image from "next/image";
import { getTranslations, getLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { NewsletterSignup } from "@/components/newsletter-signup";
import { publishedGuides } from "@/lib/content/gate";
import type { Lang } from "@/lib/content/schema";

export async function Footer() {
  const t = await getTranslations("footer");
  const locale = await getLocale();
  const tg = await getTranslations("guides");
  // Linked only once there is something to read in this language.
  const hasGuides = publishedGuides(locale as Lang).length > 0;

  return (
    <footer className="border-t border-line bg-white print:hidden">
      <div className="mx-auto max-w-7xl px-4 md:px-6 py-8 md:py-10 text-sm text-ink-muted">
        {/* 뉴스레터 */}
        {locale !== "ko" && (
          <div className="mb-8 md:mb-10">
            <div className="rounded-3xl border border-blue-100 bg-gradient-to-br from-blue-50 to-white p-6 md:p-8 shadow-sm">
              <NewsletterSignup />
            </div>
          </div>
        )}

        {/* 상단 영역 */}
        <div className="space-y-4">
          {/* 로고 + 로펌명 */}
          <div className="flex items-center gap-3">
            <Image
              src="/logo-footer.png"
              alt={t("firmName")}
              width={120}
              height={120}
              className="h-10 w-auto"
            />
            <span className="text-base font-semibold text-ink">
              {t("firmName")}
            </span>
          </div>

          {/* 주소 */}
          <p>
            {t("address")} <br />
            {t("representative")}
          </p>

          {/* 연락처 */}
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            <span>{t("tel")}</span>
            <span>
              {t("emailLabel")}{" "}
              <a
                href={`mailto:${t("email")}`}
                className="underline hover:text-ink"
              >
                {t("email")}
              </a>
            </span>
          </p>
        </div>

        {/* 구분선 */}
        <div className="my-8 border-t border-line" />

        {/* Quick Links */}
        <div className="mt-6 flex flex-wrap gap-x-6 gap-y-6">
          {hasGuides && (
            <Link href="/guides" className="hit-area text-sm text-ink-muted hover:text-ink transition">
              {tg("footerLink")}
            </Link>
          )}
          <Link href="/updates" className="hit-area text-sm text-ink-muted hover:text-ink transition">
            {t("updatesLink")}
          </Link>
          <Link href="/filing-in-korea" className="hit-area text-sm text-ink-muted hover:text-ink transition">
            {t("filingLink")}
          </Link>
        </div>

        {/* 하단 저작권 */}
        <p className="text-xs text-ink-subtle">
          {t("copyright", { year: new Date().getFullYear() })}
        </p>
      </div>
    </footer>
  );
}

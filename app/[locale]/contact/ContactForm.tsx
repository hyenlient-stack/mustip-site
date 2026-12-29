// app/[locale]/contact/ContactForm.tsx
"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

type ReplyMethod = "email" | "phone";

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

type ContactApiError = { error?: string };

const CATEGORY_KEYS = [
  "cat1", "cat2", "cat3", "cat4", "cat5", "cat6", "cat7",
] as const;

export default function ContactForm() {
  const t = useTranslations("contactForm");
  const locale = useLocale();

  const categories = CATEGORY_KEYS.map((key) => t(key));

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [category, setCategory] = useState(categories[0]);
  const [replyMethod, setReplyMethod] = useState<ReplyMethod>("email");
  const [link, setLink] = useState("");
  const [message, setMessage] = useState("");
  const [consent, setConsent] = useState(false);

  // honeypot
  const [hp, setHp] = useState("");

  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<"idle" | "success" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string>("");

  const emailInvalid = email.length > 0 && !isValidEmail(email);

  const canSubmit = useMemo(() => {
    if (!name.trim()) return false;
    if (!email.trim() || !isValidEmail(email.trim())) return false;
    if (!category) return false;
    if (!message.trim()) return false;
    if (!consent) return false;
    return true;
  }, [name, email, category, message, consent]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    setStatus("idle");

    if (!canSubmit) {
      setStatus("error");
      setErrorMsg(t("validationError"));
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          phone,
          category,
          replyMethod,
          link,
          message,
          consent,
          hp,
          locale,
        }),
      });

      const data: ContactApiError = await res
        .json()
        .catch(() => ({} as ContactApiError));

      if (!res.ok) {
        setStatus("error");
        setErrorMsg(data.error || t("sendError"));
        return;
      }

      setStatus("success");
    } catch {
      setStatus("error");
      setErrorMsg(t("networkError"));
    } finally {
      setLoading(false);
    }
  }

  if (status === "success") {
    return (
      <div className="rounded-2xl border bg-success-soft p-5">
        <div className="text-base font-semibold text-success-ink">{t("successTitle")}</div>
        <div className="mt-2 text-sm leading-6 text-success-ink">
          {t("successMessage")}
          <br />
          {t("successSpam")}
        </div>

        <button
          type="button"
          className="mt-4 rounded-xl bg-ink px-4 py-2 text-sm font-medium text-white hover:bg-ink-hover"
          onClick={() => {
            setStatus("idle");
            setName("");
            setEmail("");
            setPhone("");
            setCategory(categories[0]);
            setReplyMethod("email");
            setLink("");
            setMessage("");
            setConsent(false);
            setHp("");
          }}
        >
          {t("newInquiry")}
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {/* honeypot field */}
      <div className="hidden" aria-hidden="true">
        <label htmlFor="cf-website" className="text-sm font-medium">Website</label>
        <input id="cf-website" value={hp} onChange={(e) => setHp(e.target.value)} tabIndex={-1} autoComplete="off" />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <label htmlFor="cf-name" className="text-sm font-medium text-ink-body">{t("nameLabel")}</label>
          <input
            id="cf-name"
            className="mt-1 min-h-11 w-full rounded-xl border border-control px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-line"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("namePlaceholder")}
            maxLength={60}
            required
          />
        </div>

        <div>
          <label htmlFor="cf-email" className="text-sm font-medium text-ink-body">{t("emailLabel")}</label>
          <input
            id="cf-email"
            className="mt-1 min-h-11 w-full rounded-xl border border-control px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-line"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t("emailPlaceholder")}
            inputMode="email"
            maxLength={120}
            required
            aria-invalid={emailInvalid}
            aria-describedby={emailInvalid ? "cf-email-error" : undefined}
          />
          {emailInvalid && (
            <div id="cf-email-error" role="alert" aria-live="polite" className="mt-1 text-xs text-danger-ink">
              {t("emailInvalid")}
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <label htmlFor="cf-phone" className="text-sm font-medium text-ink-body">{t("phoneLabel")}</label>
          <input
            id="cf-phone"
            className="mt-1 min-h-11 w-full rounded-xl border border-control px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-line"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder={t("phonePlaceholder")}
            maxLength={40}
          />
        </div>

        <div>
          <label htmlFor="cf-category" className="text-sm font-medium text-ink-body">{t("categoryLabel")}</label>
          <select
            id="cf-category"
            className="mt-1 min-h-11 w-full rounded-xl border border-control px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-line"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <p id="cf-reply-label" className="text-sm font-medium text-ink-body">{t("replyMethodLabel")}</p>
          <div className="mt-1 flex gap-2" role="group" aria-labelledby="cf-reply-label">
            <button
              type="button"
              aria-pressed={replyMethod === "email"}
              className={[
                "min-h-11 flex-1 rounded-xl border px-3 py-2 text-sm",
                replyMethod === "email"
                  ? "border-ink bg-ink text-white"
                  : "border-control bg-white text-ink-body hover:bg-surface",
              ].join(" ")}
              onClick={() => setReplyMethod("email")}
            >
              {t("replyEmail")}
            </button>
            <button
              type="button"
              aria-pressed={replyMethod === "phone"}
              className={[
                "min-h-11 flex-1 rounded-xl border px-3 py-2 text-sm",
                replyMethod === "phone"
                  ? "border-ink bg-ink text-white"
                  : "border-control bg-white text-ink-body hover:bg-surface",
              ].join(" ")}
              onClick={() => setReplyMethod("phone")}
            >
              {t("replyPhone")}
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="cf-link" className="text-sm font-medium text-ink-body">{t("linkLabel")}</label>
          <input
            id="cf-link"
            className="mt-1 min-h-11 w-full rounded-xl border border-control px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-line"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder={t("linkPlaceholder")}
            maxLength={300}
          />
        </div>
      </div>

      <div>
        <label htmlFor="cf-message" className="text-sm font-medium text-ink-body">{t("messageLabel")}</label>
        <textarea
          id="cf-message"
          className="mt-1 min-h-[120px] md:min-h-[160px] w-full rounded-xl border border-control px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-line"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={t("messagePlaceholder")}
          maxLength={4000}
          required
        />
        <div className="mt-1 text-xs text-ink-subtle">{message.length}/4000</div>
      </div>

      <div className="rounded-xl border bg-surface p-3">
        <label className="flex items-start gap-2 text-sm text-ink-body">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
          />
          <span>
            <span className="font-medium text-ink">{t("consentTitle")}</span>
            {t("consentAgree")}
            <span className="mt-1 block text-xs text-ink-subtle">
              {t("consentText")}
            </span>
          </span>
        </label>
      </div>

      {status === "error" && (
        <div role="alert" aria-live="polite" className="rounded-xl border border-danger-line bg-danger-soft p-3 text-sm text-danger-ink">
          {errorMsg || t("genericError")}
        </div>
      )}

      <button
        type="submit"
        disabled={!canSubmit || loading}
        className={[
          "min-h-11 w-full rounded-xl px-4 py-2.5 text-sm font-medium",
          !canSubmit || loading
            ? "cursor-not-allowed bg-slate-200 text-ink-subtle"
            : "bg-ink text-white hover:bg-ink-hover",
        ].join(" ")}
      >
        {loading ? t("submitting") : t("submitButton")}
      </button>

      <p className="text-xs leading-5 text-ink-subtle">
        {t("footerNote")}
      </p>
    </form>
  );
}

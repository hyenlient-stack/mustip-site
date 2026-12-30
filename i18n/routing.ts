import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  locales: ["ko", "en", "ja", "zh"],
  defaultLocale: "ko",
  // hreflang comes from pageMetadata. The default HTTP `Link` header added a second, conflicting
  // x-default (an unprefixed URL that redirects).
  alternateLinks: false,
});

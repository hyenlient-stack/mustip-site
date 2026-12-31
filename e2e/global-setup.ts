// e2e/global-setup.ts
// Warms up the dev server before the test workers start. Playwright launches the webServer (a plugin)
// BEFORE global setup, so here the server is up. Next compiles pages on demand; when two workers
// requested the guide pages at the same moment, the dev server sometimes read one of its JSON files
// while it was still being written ("SyntaxError: Unexpected end of JSON input") and served its empty
// error page, which made a page test fail now and then (seen on /ko/guides/sample-fixture and on
// /ko/contact). Requesting every route the e2e specs use once, one at a time, before the workers
// start, lets the dev server compile them in peace. A route is compiled once for all locales; the
// fixture guide pages are requested in both ko and en. Add a route here when a spec starts using one.
// With PW_UNIT=1 there is no webServer (pure unit specs): nothing to warm up.
import type { FullConfig } from "@playwright/test";

/** [path, expected status]: every route the e2e specs open, plus the not-found page. */
const PAGES: [string, number][] = [
  ["/ko", 200], ["/en", 200], ["/ja", 200], ["/zh", 200], ["/ko/about", 200], ["/ko/guides", 200], ["/en/guides", 200],
  ["/ko/guides/sample-fixture", 200], ["/en/guides/sample-fixture", 200],
  ["/ko/contact", 200], ["/ko/about", 200], ["/ko/practice-areas", 200], ["/ko/attorneys", 200], ["/en/attorneys", 200],
  ["/en/filing-in-korea", 200], ["/ko/self-trademark", 200], ["/ko/self-trademark/start", 200], ["/ko/updates", 200],
  ["/ja/guides/sample-fixture", 404],
];

export default async function globalSetup(config: FullConfig): Promise<void> {
  if (process.env.PW_UNIT || !config.webServer) return;
  const base = config.projects[0]?.use.baseURL ?? "http://localhost:3000";
  for (const [p, want] of PAGES) {
    const deadline = Date.now() + 180_000;
    let last = "";
    for (;;) {
      try {
        const r = await fetch(new URL(p, base), { redirect: "manual" });
        await r.text();
        if (r.status === want) break;
        last = `HTTP ${r.status}`;
      } catch (e) {
        last = e instanceof Error ? e.message : String(e);
      }
      if (Date.now() > deadline) throw new Error(`warm-up: ${p} did not return ${want} (${last})`);
      await new Promise((res) => setTimeout(res, 1000));
    }
  }
}

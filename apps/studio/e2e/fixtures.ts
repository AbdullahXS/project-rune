import { test as base, expect } from "@playwright/test";

/** Origins the app may talk to: the Vite dev server (set from baseURL) and the Google Fonts hosts. */
const ALLOWED_HOSTS = new Set(["fonts.googleapis.com", "fonts.gstatic.com"]);

export interface Traffic {
  /** Every http(s) URL requested by any frame of the page. */
  urls: string[];
  dialogs: string[];
  /** URLs that are neither the dev server nor an allowed font host. */
  foreign(baseURL: string): string[];
}

/**
 * Auto fixture on every test: records all requests (ADR-0015, local-first: nothing may leave
 * the dev server except Google Fonts) and fails the test if any JS dialog (alert/confirm/prompt)
 * ever opens.
 */
export const test = base.extend<{ traffic: Traffic }>({
  traffic: [
    async ({ page, baseURL }, use) => {
      const urls: string[] = [];
      const dialogs: string[] = [];
      page.on("request", (r) => {
        if (/^https?:/.test(r.url())) urls.push(r.url());
      });
      page.on("dialog", (d) => {
        dialogs.push(`${d.type()}: ${d.message()}`);
        void d.dismiss();
      });
      const traffic: Traffic = {
        urls,
        dialogs,
        foreign: (base) =>
          urls.filter((u) => {
            const url = new URL(u);
            return url.origin !== new URL(base).origin && !ALLOWED_HOSTS.has(url.hostname);
          }),
      };
      await use(traffic);
      expect(dialogs, "no JS dialog may open").toEqual([]);
      expect(
        traffic.foreign(baseURL ?? "http://127.0.0.1:5180"),
        "no foreign network requests",
      ).toEqual([]);
    },
    { auto: true },
  ],
});

export type { Page } from "@playwright/test";
export { expect };

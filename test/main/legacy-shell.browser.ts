import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { expect, test } from "vitest";

const origin = "https://www.ccxp.nthu.edu.tw";
const directory = "/ccxp/INQUIRE/";
const fixture = (name: string) => readFileSync(`test/browser-fixtures/${name}.html`, "utf8");

test("packaged sidebar recognizes legacy headers and respects native and extra frames", async () => {
  const extension = path.resolve("dist/crx/unpacked");
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  try {
    const frames = fixture("frameset");
    const header = fixture("top");
    // Synthetic variations of the captured shell exercise detection only.
    const pages = new Map([
      ["IN_INQ_STU.php", fixture("navigation")],
      ["xp03_m.htm", fixture("main")],
    ]);
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.protocol === "chrome-extension:") {
        await route.continue();
        return;
      }
      const body = pages.get(url.pathname.slice(directory.length));
      if (url.origin !== origin || !url.pathname.startsWith(directory) || body === undefined) {
        await route.abort();
        return;
      }
      await route.fulfill({ body, contentType: "text/html; charset=utf-8" });
    });
    const page = await context.newPage();
    async function check(label: string, layout: string, top: string, enhanced: boolean) {
      pages.set("select_entry.php", layout);
      pages.set("top.php", top);
      await page.goto(`${origin}${directory}select_entry.php?ACIXSTORE=fixture`);
      await page
        .locator('html[data-ccxp-lite-loading-ready="true"]')
        .waitFor({ state: "attached", timeout: 5000 });
      const nav = page.frameLocator('frame[src="IN_INQ_STU.php"]');
      expect(await nav.locator(".ccxp-lite-sidebar-shell").isVisible(), label).toBe(enhanced);
      expect(await page.locator("frameset[rows]").getAttribute("rows"), label).toBe(
        enhanced ? "0,*" : "130,*",
      );
    }
    await check(
      "fallback",
      frames.replace("</frameset>", "<noframes>Fallback</noframes></frameset>"),
      header,
      true,
    );
    await check(
      "wrapped timer",
      frames,
      header.replace("<table", "<div><table").replace("</body>", "</div></body>"),
      true,
    );
    await check("banner without timer", frames, header.replace('id="idle"', ""), true);
    await check(
      "native header",
      frames,
      header.replace("<table", "<header>Portal</header><table"),
      false,
    );
    await check(
      "extra frame",
      frames.replace("</frameset>", '<frame src="about:blank"></frameset>'),
      header,
      false,
    );
  } finally {
    await context.close();
  }
}, 30_000);

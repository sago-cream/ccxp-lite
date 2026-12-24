import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import type { Frame } from "playwright";
import { expect, test } from "vitest";

// Synthetic collision cases for behavior only. The parity suite owns visual evidence.
const pages = new Map([
  [
    "1/14D/PE14D1.php",
    '<div id="divTitle">&#35336;&#30059;&#24046;&#21220; Attendance</div><div id="insTask"><form id="insForm"><input type="date"></form></div><div role="tablist">Add / Search</div>',
  ],
  ["3/3000/PE3000_INQ_ENT.php", "Closed"],
  [
    "3/3000/PE30001.php",
    '<header class="ccxp-registration-header">Registration</header><form id="smart-form"><h5 class="NORMAL_BLK">Staff</h5><h5 class="AY_BLK">Assistant</h5></form><div id="float_menu"><ul><li><a id="MD4">Help</a></li></ul></div>',
  ],
  [
    "3/3000/PE30003.php",
    '<div data-ccxp-preserve-layout><h4 class="header">History</h4><div id="A_HEAD"></div><div id="B_HEAD"></div><form id="smart-form"></form><div id="grid_pre"></div></div>',
  ],
]);
const origin = "https://www.ccxp.nthu.edu.tw/ccxp/INQUIRE/";

async function checkNative(frame: Frame, route: string) {
  await frame.goto(`${origin}PE/${route}?fixture=1`);
  await frame.locator("button#native").click();
  expect(await frame.locator("#native").textContent()).toBe("Ready");
  expect(
    await frame.evaluate(() => ({
      body: document.body.className,
      background: document.body.getAttribute("bgcolor"),
      mask: getComputedStyle(document.documentElement, "::before").content,
      padding: getComputedStyle(document.body).paddingBottom,
      patches: document.querySelectorAll(
        '[data-ccxp-lite-work-log-language], .ccxp-staff-toolbar, [data-ccxp-registration-ready], [id^="ccxp-lite-"]',
      ).length,
      scripts: performance
        .getEntriesByType("resource")
        .some(({ name }) => /\/(work-log|staff-history)\/(page|batch)\.js/.test(name)),
    })),
    route,
  ).toEqual({
    body: "native",
    background: "#ffeedd",
    mask: "none",
    padding: "0px",
    patches: 0,
    scripts: false,
  });
}

test("packaged extension leaves site-owned PE controls and styles intact standalone and in a classic frame", async () => {
  const extension = path.resolve("dist/crx/unpacked");
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  try {
    context.setDefaultTimeout(5000);
    const fixtures = new Map([
      ["IN_INQ_STU.php", "navigation"],
      ["select_entry.php", "frameset"],
      ["top.php", "top"],
      ["xp03_m.htm", "main"],
    ]);
    await context.route("**/*", async (route) => {
      const url = route.request().url();
      if (url.startsWith("chrome-extension:")) {
        await route.continue();
        return;
      }
      const file = fixtures.get(new URL(url).pathname.split("/").pop() ?? "");
      const key = url.split("/INQUIRE/PE/")[1]?.split("?")[0] ?? "";
      const content = pages.get(key);
      if (file !== undefined) {
        await route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: readFileSync(`test/browser-fixtures/${file}.html`),
        });
      } else if (content === undefined) {
        await route.abort();
      } else {
        const root = key.endsWith("PE30001.php") ? 'class="ccxp-registration"' : "";
        await route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: `<!doctype html><html ${root}><body class="native" bgcolor="#ffeedd">${content}<button id="native" onclick="this.textContent='Ready'">Test</button></body></html>`,
        });
      }
    });
    const page = await context.newPage();
    for (const key of pages.keys()) {
      // eslint-disable-next-line no-await-in-loop -- Navigations share one frame.
      await checkNative(page.mainFrame(), key);
    }
    await page.goto(`${origin}select_entry.php`);
    await page
      .frameLocator('frame[name="main"]')
      .locator("body.ccxp-lite-main-skin")
      .waitFor({ state: "attached" });
    const main = page.frame({ name: "main" });
    if (!main) {
      throw new Error("Missing main frame");
    }
    for (const key of pages.keys()) {
      // eslint-disable-next-line no-await-in-loop -- Navigations share one frame.
      await checkNative(main, key);
    }
  } finally {
    await context.close();
  }
}, 30_000);

import { expect, test, vi } from "vitest";
import {
  createTestWindow,
  loadModules,
  requireElement,
  sharedModulePaths,
} from "../helpers/module-loader.js";

function setup(reply: string | undefined, lang = "zh") {
  const { window } = createTestWindow(`<html lang="${lang}"><body><form></form></body></html>`);
  const storage: Record<string, unknown> = {};
  const ping = vi.fn((_request: unknown, respond: (url: string | undefined) => void) => {
    respond(reply);
  });
  Object.assign(window.chrome.runtime, { sendMessage: ping });
  Object.assign(window.chrome.storage.local, {
    get: (_keys: readonly string[], respond: (data: object) => void) => {
      respond(storage);
    },
    set: async (values: object) => await Promise.resolve(Object.assign(storage, values)),
  });
  loadModules(window, sharedModulePaths);
  const run = () => {
    loadModules(window, ["src/course-assistant/content.ts"]);
  };
  run();
  return { window, run, ping, document: window.document as unknown as Document };
}

test("suppresses the recommendation after a successful ping", () => {
  const { window, document, ping } = setup(undefined);
  expect(ping).toHaveBeenCalledOnce();
  expect(document.querySelector("aside")).toBeNull();
  window.close();
});

test.each([
  ["zh", "\u4E0D\u518D\u986F\u793A"],
  ["en", "Don\u2019t show again"],
])("dismissal survives subsequent loads (%s)", (lang, label) => {
  const url = "https://chromewebstore.google.com/detail/amljcdhkpahlpbfniijlgknmdecajoel";
  const { window, document, run, ping } = setup(url, lang);
  expect(document.querySelector("aside a")?.getAttribute("href")).toBe(url);
  if (lang === "zh") {
    expect(document.querySelector("aside span")?.textContent).toBe(
      "ccxpLite \u63A8\u85A6\u6E05\u5927\u9078\u8AB2\u52A9\u624B\uFF0C\u8B93\u4F60\u7684\u9078\u8AB2\u7CFB\u7D71\u66F4\u52A0\u9806\u624B",
    );
  }
  const button = requireElement(document.querySelector<HTMLButtonElement>("aside button"));
  expect(button.textContent).toBe(label);
  button.click();
  run();
  expect(document.querySelector("aside")).toBeNull();
  expect(ping).toHaveBeenCalledOnce();
  window.close();
});

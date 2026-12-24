import { TestEvent } from "../helpers/dom-event.js";
import { describe, expect, test, vi } from "vitest";
import { tokens } from "@ccxp-lite/tokens";
import {
  createTestWindow,
  loadModules,
  requireValue,
  sharedModulePaths,
} from "../helpers/module-loader.js";

describe("shared locale", () => {
  test("normalizes locale families and defaults to zh", () => {
    const { window } = createTestWindow();
    const document = window.document as Document;
    loadModules(window, sharedModulePaths);
    const { normalizeLocale, resolveLocaleFromDocument, getLocalizedStrings, rememberLocale } =
      requireValue(window.CCXP_LITE.sharedLocale, "sharedLocale");
    expect(normalizeLocale("en-US")).toBe("en");
    expect(normalizeLocale("ch")).toBe("zh");
    expect(normalizeLocale("")).toBe("zh");
    document.documentElement.lang = "en-GB";
    expect(resolveLocaleFromDocument(document)).toBe("en");
    rememberLocale("zh", document);
    document.documentElement.lang = "";
    expect(resolveLocaleFromDocument(document)).toBe("zh");
    expect(getLocalizedStrings("fr").sidebarTitle).toBe("\u6821\u52D9\u8CC7\u8A0A\u7CFB\u7D71");
  });

  test("reuses the remembered locale when the authenticated page omits lang", () => {
    const { window } = createTestWindow("<!doctype html><html><head></head><body></body></html>");
    const document = window.document as Document;
    loadModules(window, sharedModulePaths);
    const { rememberLocale, resolveLocaleFromDocument } = requireValue(
      window.CCXP_LITE.sharedLocale,
      "sharedLocale",
    );
    expect(rememberLocale("en", document)).toBe("en");
    document.documentElement.lang = "";
    expect(resolveLocaleFromDocument(document)).toBe("en");
    expect(document.documentElement.lang).toBe("en");
  });
});
describe("shared theme", () => {
  test("appends stylesheet once and applies CSS variables", () => {
    const { window } = createTestWindow();
    const document = window.document as Document;
    loadModules(window, sharedModulePaths);
    const { ensureThemeDocument } = requireValue(window.CCXP_LITE.sharedTheme, "sharedTheme");
    expect(ensureThemeDocument(document, "nav")).toBe(true);
    expect(ensureThemeDocument(document, "nav")).toBe(true);
    const stylesheetLinks = document.head.querySelectorAll("[data-ccxp-lite-stylesheet='true']");
    expect(stylesheetLinks).toHaveLength(1);
    expect(document.documentElement.dataset.ccxpLiteScope).toBe("nav");
    expect(document.documentElement.style.getPropertyValue("--ccxp-lite-primary")).toBe(
      tokens.colorPrimary,
    );
  });
  test("creates a head before injecting the stylesheet", () => {
    const { window } = createTestWindow("<!doctype html><html lang='zh'><body></body></html>");
    const document = window.document as Document;
    loadModules(window, sharedModulePaths);
    const sharedDom = requireValue(window.CCXP_LITE.sharedDom, "sharedDom");
    const sharedTheme = requireValue(window.CCXP_LITE.sharedTheme, "sharedTheme");
    document.head.remove();
    expect(document.head).toBeNull();
    const injectedHead = sharedDom.ensureDocumentHead(document);
    expect(injectedHead?.tagName).toBe("HEAD");
    expect(sharedTheme.ensureThemeDocument(document, "main")).toBe(true);
    expect(document.head.querySelector("[data-ccxp-lite-stylesheet='true']")).not.toBeNull();
  });
  test("returns false when extension runtime is unavailable", () => {
    const { window } = createTestWindow();
    const document = window.document as Document;
    loadModules(window, sharedModulePaths);
    const sharedDom = requireValue(window.CCXP_LITE.sharedDom, "sharedDom");
    const sharedTheme = requireValue(window.CCXP_LITE.sharedTheme, "sharedTheme");
    const getRuntimeSafely = vi.spyOn(sharedDom, "getRuntimeSafely").mockReturnValue(undefined);
    expect(sharedTheme.ensureThemeDocument(document, "landing")).toBe(false);
    expect(document.head.querySelector("[data-ccxp-lite-stylesheet='true']")).toBeNull();
    getRuntimeSafely.mockRestore();
  });
  test("creates a body when the document is missing one", () => {
    const { window } = createTestWindow("<!doctype html><html lang='zh'><head></head></html>");
    const document = window.document as Document;
    loadModules(window, sharedModulePaths);
    const sharedDom = requireValue(window.CCXP_LITE.sharedDom, "sharedDom");
    document.body.remove();
    expect(document.querySelector("body")).toBeNull();
    const injectedBody = sharedDom.ensureDocumentBody(document);
    expect(injectedBody?.tagName).toBe("BODY");
    expect(document.querySelector("body")).toBe(injectedBody);
  });
});

describe("shared analytics", () => {
  test("labels menu modes and excludes session query strings and fragments", () => {
    const { window } = createTestWindow(
      undefined,
      "https://www.ccxp.nthu.edu.tw/ccxp/INQUIRE/select_entry.php?ACIXSTORE=private#private",
    );
    loadModules(window, sharedModulePaths);
    const analytics = requireValue(window.CCXP_LITE.sharedAnalytics, "sharedAnalytics");
    for (const [variant, mode] of [
      ["classic", "sidebar"],
      ["layered", "fullscreen"],
    ]) {
      const event = analytics.trackEvent?.(window.document, { sidebar_variant: variant });
      expect(event?.params).toMatchObject({
        menu_mode: mode,
        page_location: "https://www.ccxp.nthu.edu.tw/ccxp/INQUIRE/select_entry.php",
      });
      expect(JSON.stringify(event)).not.toContain("private");
    }
  });

  test("sends normalized interaction events to the extension runtime", () => {
    const { window } = createTestWindow();
    const document = window.document as Document;
    loadModules(window, sharedModulePaths);
    const sendMessage = vi.spyOn(window.chrome.runtime, "sendMessage");
    const sharedAnalytics = requireValue(window.CCXP_LITE.sharedAnalytics, "sharedAnalytics");
    const trackEvent = requireValue(sharedAnalytics.trackEvent, "trackEvent");

    const result = trackEvent(document, {
      feature: "search",
      action: "query",
      query_length: 4,
      ignored: undefined,
    });

    expect(result).toEqual({
      type: "ccxp-lite:analytics-event",
      name: "ccxp_lite",
      params: {
        feature: "search",
        action: "query",
        query_length: 4,
        page_host: "www.ccxp.nthu.edu.tw",
        page_path: "/ccxp/INQUIRE/index.php",
        page_title: "",
        page_location: "https://www.ccxp.nthu.edu.tw/ccxp/INQUIRE/index.php",
      },
    });
    expect(sendMessage).toHaveBeenCalledWith(result, expect.any(Function));
  });

  test("tracks page views only once by default", () => {
    const { window } = createTestWindow();
    const document = window.document as Document;
    loadModules(window, sharedModulePaths);
    const sendMessage = vi.spyOn(window.chrome.runtime, "sendMessage");
    const sharedAnalytics = requireValue(window.CCXP_LITE.sharedAnalytics, "sharedAnalytics");
    const trackPageView = requireValue(sharedAnalytics.trackPageView, "trackPageView");

    const firstResult = trackPageView(document, {
      page_surface: "login",
    });
    const secondResult = trackPageView(document, {
      page_surface: "login",
    });

    expect(firstResult?.name).toBe("ccxp_lite_page_view");
    expect(firstResult?.params).toMatchObject({
      feature: "page",
      action: "view",
      page_surface: "login",
    });
    expect(secondResult).toBeUndefined();
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });
});

test("releases child document cleanups on navigation without retaining callbacks", () => {
  const { window } = createTestWindow();
  const child = createTestWindow().window;
  loadModules(window, sharedModulePaths);
  const shared = requireValue(window.CCXP_LITE.sharedDom);
  const before = window.CCXP_LITE.cleanupTasks?.length ?? 0;
  const cleanup = vi.fn<() => void>();
  shared.addCleanupTask(cleanup, child.document as Document);
  expect(window.CCXP_LITE.cleanupTasks).toHaveLength(before + 1);
  const cachedHide = new TestEvent("pagehide");
  Object.defineProperty(cachedHide, "persisted", { value: true });
  child.dispatchEvent(cachedHide);
  expect(cleanup).not.toHaveBeenCalled();
  child.dispatchEvent(new TestEvent("pagehide"));
  child.dispatchEvent(new TestEvent("pagehide"));
  expect(cleanup).toHaveBeenCalledTimes(1);
  expect(window.CCXP_LITE.cleanupTasks).toHaveLength(before);
});

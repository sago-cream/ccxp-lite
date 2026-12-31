import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { describe, expect, test, vi } from "vitest";

import {
  createTestWindow,
  loadModules,
  menuModulePaths,
  requireValue,
} from "../helpers/module-loader.js";

function createBackground(
  apiSecret = "test-secret",
  measurementId = "G-CCXPLITETEST",
  initiallyFail = false,
) {
  const storage: Record<string, unknown> = {};
  type Listener = (
    message: unknown,
    sender: Readonly<object>,
    respond: (value?: unknown) => void,
  ) => boolean | undefined;
  const listeners: Listener[] = [];
  const fetch = vi
    .fn<(url: string, request: { body: string }) => Promise<{ ok: boolean; status: number }>>()
    .mockResolvedValue({ ok: true, status: 204 });
  const warn = vi.fn();
  let installed = false;
  let failWrite = initiallyFail;
  let writing = false;
  const source = fs
    .readFileSync("src/background/analytics.ts", "utf8")
    .replace('"__CCXP_LITE_GA4_MEASUREMENT_ID__"', JSON.stringify(measurementId))
    .replace('"__CCXP_LITE_GA4_API_SECRET__"', JSON.stringify(apiSecret));
  vm.runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None },
    }).outputText,
    {
      URL,
      fetch,
      console: { warn },
      chrome: {
        runtime: {
          get lastError() {
            return writing && failWrite ? { message: "quota" } : undefined;
          },
          getURL: () => "chrome-extension://ccxp-lite/",
          sendMessage: (...args: readonly unknown[]) => {
            const respond = args[2] as (reply: unknown) => void;
            expect(args.slice(0, 2)).toEqual([
              "amljcdhkpahlpbfniijlgknmdecajoel",
              { type: "ccxp-lite:ping" },
            ]);
            respond(installed ? { installed: true } : undefined);
            installed = true;
          },
          onMessage: {
            addListener: (listener: Listener) => {
              listeners.push(listener);
            },
          },
        },
        storage: {
          local: {
            get: (_keys: readonly string[], callback: (values: object) => void) => {
              callback(storage);
            },
            set: (values: object, callback: () => void) => {
              if (!failWrite) {
                Object.assign(storage, values);
              }
              writing = true;
              callback();
              writing = false;
            },
          },
        },
      },
    },
  );
  const dispatch = async (params: CcxpLiteAnalyticsParams) => {
    let keptAlive: boolean | undefined;
    await new Promise<void>((resolve) => {
      keptAlive = listeners[0]?.(
        {
          type: "ccxp-lite:analytics-event",
          name: "ccxp_lite_menu_view",
          params,
        },
        {},
        () => {
          resolve();
        },
      );
    });
    return keptAlive;
  };
  return {
    dispatch,
    fetch,
    warn,
    listeners,
    storage,
    recover: () => {
      failWrite = false;
    },
  };
}

describe("background analytics delivery", () => {
  test("keeps the response channel open and delivers mode events with client/session identity", async () => {
    const background = createBackground();
    const results = await Promise.all([
      background.dispatch({ menu_mode: "fullscreen", sidebar_variant: "layered" }),
      background.dispatch({ menu_mode: "sidebar" }),
    ]);
    expect(results).toEqual([true, true]);
    const [url, request] = background.fetch.mock.calls[0] as [string, { body: string }];
    expect(new URL(url).searchParams.get("measurement_id")).toBe("G-CCXPLITETEST");
    expect(new URL(url).searchParams.get("api_secret")).toBe("test-secret");
    interface Payload {
      client_id: string;
      events: Array<{ name: string; params: Record<string, string | number> }>;
    }
    const first = JSON.parse(request.body) as Payload;
    expect(first).toMatchObject({
      events: [
        {
          name: "ccxp_lite_menu_view",
          params: {
            menu_mode: "fullscreen",
            sidebar_variant: "layered",
          },
        },
      ],
    });
    expect(first.client_id).toBeTypeOf("string");
    expect(first.events[0]?.params.session_id).toBeTypeOf("string");
    expect(first.events[0]?.params.engagement_time_msec).toBeGreaterThan(0);
    const second = JSON.parse(background.fetch.mock.calls[1]?.[1].body ?? "{}") as Payload;
    expect(second.client_id).toBe(first.client_id);
    expect(second.events[0]?.params.session_id).toBe(first.events[0]?.params.session_id);
  });

  test.each(["", "__CCXP_LITE_GA4_API_SECRET__"])(
    "disables delivery for unconfigured builds (%s)",
    async (secret) => {
      const background = createBackground(secret);
      await background.dispatch({ menu_mode: "sidebar" });
      await background.dispatch({ menu_mode: "sidebar" });
      expect(background.fetch).not.toHaveBeenCalled();
      expect(background.warn).toHaveBeenCalledTimes(1);
    },
  );

  test("does not send events without a configured runtime measurement ID", async () => {
    const background = createBackground("test-secret", "");
    await background.dispatch({ menu_mode: "sidebar" });
    expect(background.fetch).not.toHaveBeenCalled();
  });

  test("reports rejected requests without logging the API secret", async () => {
    const background = createBackground();
    background.fetch.mockResolvedValueOnce({ ok: false, status: 403 });
    await background.dispatch({ menu_mode: "sidebar" });
    expect(background.warn).toHaveBeenCalledWith(expect.any(String), 403);
    background.fetch.mockRejectedValueOnce(new Error("request URL contains test-secret"));
    await background.dispatch({ menu_mode: "sidebar" });
    expect(JSON.stringify(background.warn.mock.calls)).not.toContain("test-secret");
  });
});

describe("favorites startup migration", () => {
  test.each([
    "addition",
    "removal",
    "first save",
    "tie",
    "later event",
    "later local save",
    "legacy duplicates",
    "no conflict",
    "malformed record",
  ])("handles a delayed startup reply with %s", async (action) => {
    const { listeners, storage } = createBackground();
    const { window } = createTestWindow();
    loadModules(window, menuModulePaths);
    const api = requireValue(window.CCXP_LITE.sidebarFavorites);
    const key = api.FAVORITES_STORAGE_KEY;
    const route = { label: "Grades", href: "/grades", target: "main" };
    const link = { ...route, id: api.createLinkId(route), legacyId: api.createLegacyLinkId(route) };
    const oldIds = action === "removal" ? [link.id] : [];
    const subscription = vi.spyOn(window.chrome.storage.onChanged, "addListener");
    if (action !== "first save") {
      storage[key] =
        action === "malformed record"
          ? { version: 1, updatedAt: 5 }
          : { version: 1, updatedAt: 1, ids: oldIds };
      window.localStorage.setItem(key, JSON.stringify({ version: 1, updatedAt: 2, ids: oldIds }));
    }
    const dispatch = (message: unknown, done: (value?: unknown) => void) => {
      for (const listener of listeners) {
        listener(message, {}, done);
      }
    };
    const newer = {
      version: 1,
      updatedAt: action === "tie" ? 2 : 3,
      ids: action === "removal" ? [] : [link.id],
    };
    if (action === "legacy duplicates") {
      newer.ids = [link.legacyId, link.legacyId.replace("/grades", "/grades?sid=old&token=old")];
    }
    const latest = { version: 1, updatedAt: 4, ids: ["other"] };
    window.chrome.runtime.sendMessage = ((
      message: { type: string },
      done: (value?: unknown) => void,
    ) => {
      dispatch(message, (value) => {
        if (
          action !== "malformed record" &&
          action !== "no conflict" &&
          message.type === "ccxp-lite:favorites-get"
        ) {
          // Another tab commits its toggle before this tab receives the older reply.
          dispatch({ type: "ccxp-lite:favorites-set", key, value: newer }, () => {
            done(value);
          });
        } else {
          if (action === "later event" || action === "later local save") {
            window.localStorage.setItem(key, JSON.stringify(latest));
          }
          if (action === "later event") {
            storage[key] = latest;
            requireValue(subscription.mock.calls[0]?.[0])({ [key]: { newValue: latest } }, "local");
          }
          done(value);
        }
      });
    }) as typeof window.chrome.runtime.sendMessage;
    await new Promise<void>((resolve) => {
      api.initializeFavorites(resolve);
    });
    await new Promise<void>((resolve) => {
      setImmediate(resolve, undefined);
    });
    const migrated = action === "no conflict" || action === "malformed record";
    const expected = migrated ? { version: 1, updatedAt: 2, ids: oldIds } : newer;
    const winner = action === "later event" ? latest : expected;
    expect(storage[key]).toEqual(winner);
    if (action === "legacy duplicates") {
      expect(api.isFavoriteLink(link)).toBe(true);
      const cancel = vi.fn(async () => await Promise.resolve(false));
      await api.confirmFavoriteRemoval(link, cancel);
      expect(cancel).toHaveBeenCalledOnce();
      expect(JSON.parse(window.localStorage.getItem(key) ?? "null")).toEqual({
        ...winner,
        ids: [link.legacyId, link.legacyId],
      });
      return;
    }
    const visible = action === "later local save" ? latest : winner;
    expect(api.isFavoriteLink(link)).toBe(visible.ids.includes(link.id));
    expect(JSON.parse(window.localStorage.getItem(key) ?? "null")).toEqual(visible);
  });
});

test("checks the assistant on each request without forwarding course details or reporting analytics", () => {
  const { listeners, fetch, storage } = createBackground();
  const listener = requireValue(listeners[2]);
  const respond = vi.fn<(value?: unknown) => void>();
  const message = { type: "ccxp-lite:course-assistant" };
  const sender = { url: "https://www.ccxp.nthu.edu.tw/?ACIXSTORE=private" };
  expect(listener(message, sender, respond)).toBe(true);
  expect(respond).toHaveBeenLastCalledWith(
    "https://chromewebstore.google.com/detail/amljcdhkpahlpbfniijlgknmdecajoel",
  );
  expect(listener(message, sender, respond)).toBe(true);
  expect(respond).toHaveBeenLastCalledWith(undefined);
  expect(fetch).not.toHaveBeenCalled();
  expect(storage).toEqual({});
});

describe("concurrent favorites edits", () => {
  test.each(["both add", "remove and add", "equivalent routes", "rapid undo"])(
    "%s without storage notifications",
    async (scenario) => {
      const { listeners, storage } = createBackground();
      function openTab() {
        const { window } = createTestWindow();
        loadModules(window, menuModulePaths);
        window.chrome.runtime.sendMessage = ((m: unknown, done: (response?: unknown) => void) => {
          for (const listener of listeners) {
            listener(structuredClone(m), {}, done);
          }
        }) as typeof window.chrome.runtime.sendMessage;
        return requireValue(window.CCXP_LITE.sidebarFavorites);
      }
      const a = openTab();
      const b = openTab();
      const key = a.FAVORITES_STORAGE_KEY;
      const link = { label: "Grades", href: "/grades", target: "main" };
      const x = { ...link, id: a.createLinkId(link) };
      const route =
        scenario === "equivalent routes"
          ? { ...link, clickLinkArgs: { name: "go", url: "/grades" } }
          : { ...link, label: "Calendar", href: "/calendar" };
      const y = { ...route, id: b.createLinkId(route) };
      const updatedAt = Date.now() + 60_000;
      storage[key] = {
        version: 1,
        updatedAt,
        ids: scenario === "remove and add" ? ["keep", x.id] : ["keep"],
      };
      await Promise.all(
        [a, b].map(async (tab) => {
          await new Promise<void>((resolve) => {
            tab.initializeFavorites(resolve);
          });
        }),
      );
      a.toggleFavoriteLink(x);
      b.toggleFavoriteLink(y);
      if (scenario === "rapid undo") {
        b.toggleFavoriteLink(y);
      }
      await new Promise<void>((resolve) => {
        setImmediate(resolve, undefined);
      });
      const expected = ["keep"];
      if (scenario !== "remove and add") {
        expected.push(x.id);
      }
      if (scenario === "both add" || scenario === "remove and add") {
        expected.push(y.id);
      }
      expect(storage[key]).toEqual({ version: 1, updatedAt, ids: expected });
      const reloaded = openTab();
      await new Promise<void>((resolve) => {
        reloaded.initializeFavorites(resolve);
      });
      expect(reloaded.isFavoriteLink(x)).toBe(scenario !== "remove and add");
      expect(reloaded.isFavoriteLink(y)).toBe(scenario !== "rapid undo");
    },
  );
});

test.each(["legacy array", "newer edit", "already gone"])(
  "a delayed confirmation preserves unrelated favorites with %s",
  async (scenario) => {
    const { listeners, storage } = createBackground();
    const { window } = createTestWindow();
    loadModules(window, menuModulePaths);
    const api = requireValue(window.CCXP_LITE.sidebarFavorites);
    const key = api.FAVORITES_STORAGE_KEY;
    const route = { label: "Grades", href: "/grades", target: "main" };
    const link = { ...route, id: api.createLinkId(route) };
    storage[key] = { version: 1, updatedAt: 1, ids: [link.id, "old"] };
    window.chrome.runtime.sendMessage = ((message: unknown, done: (v?: unknown) => void) => {
      for (const listener of listeners) {
        listener(structuredClone(message), {}, done);
      }
    }) as typeof window.chrome.runtime.sendMessage;
    await new Promise<void>((resolve) => {
      api.initializeFavorites(resolve);
    });
    await api.confirmFavoriteRemoval(link, async () => {
      const ids = scenario === "already gone" ? ["new"] : [link.id, "new"];
      storage[key] = scenario === "legacy array" ? ids : { version: 1, updatedAt: 2, ids };
      return await Promise.resolve(true);
    });
    await new Promise<void>((resolve) => {
      setImmediate(resolve, undefined);
    });
    expect(storage[key]).toMatchObject({ ids: ["new"] });
    expect(JSON.parse(window.localStorage.getItem(key) ?? "null")).toMatchObject({ ids: ["new"] });
  },
);

test("persistent contention stops after four rejected writes and keeps the authoritative IDs", async () => {
  const { window } = createTestWindow();
  loadModules(window, menuModulePaths);
  const api = requireValue(window.CCXP_LITE.sidebarFavorites);
  const route = { label: "Grades", href: "/grades", target: "main" };
  const link = { ...route, id: api.createLinkId(route) };
  let writes = 0;
  window.chrome.runtime.sendMessage = ((message: { type: string }, done: (v: unknown) => void) => {
    if (message.type === "ccxp-lite:favorites-get") {
      done({ version: 1, updatedAt: 1, ids: [] });
      return;
    }
    writes++;
    done({ conflict: { version: 1, updatedAt: writes, ids: [String(writes)] } });
  }) as typeof window.chrome.runtime.sendMessage;
  await new Promise<void>((resolve) => {
    api.initializeFavorites(resolve);
  });
  api.toggleFavoriteLink(link);
  await new Promise<void>((resolve) => {
    setImmediate(resolve, undefined);
  });
  expect(writes).toBe(4);
  expect(api.isFavoriteLink(link)).toBe(false);
  expect(
    JSON.parse(window.localStorage.getItem(api.FAVORITES_STORAGE_KEY) ?? "null"),
  ).toMatchObject({ ids: ["4"] });
});

test("a lost acknowledgement reads back storage without replaying the edit", async () => {
  const { window } = createTestWindow();
  loadModules(window, menuModulePaths);
  const api = requireValue(window.CCXP_LITE.sidebarFavorites);
  const route = { label: "Grades", href: "/grades", target: "main" };
  const original = { version: 1, updatedAt: 1, ids: ["keep"] };
  let writes = 0;
  window.chrome.runtime.sendMessage = ((message: { type: string }, done: (v: unknown) => void) => {
    if (message.type === "ccxp-lite:favorites-get") {
      done(original);
      return;
    }
    writes++;
    done(undefined);
  }) as typeof window.chrome.runtime.sendMessage;
  await new Promise<void>((resolve) => {
    api.initializeFavorites(resolve);
  });
  api.toggleFavoriteLink({ ...route, id: api.createLinkId(route) });
  await new Promise<void>((resolve) => {
    setImmediate(resolve, undefined);
  });
  expect(writes).toBe(1);
  expect(api.isFavoriteLink({ ...route, id: api.createLinkId(route) })).toBe(false);
  expect(JSON.parse(window.localStorage.getItem(api.FAVORITES_STORAGE_KEY) ?? "null")).toEqual(
    original,
  );
});

test.each([true, false])(
  "storage notification before acknowledgement with failed write=%s",
  async (fail) => {
    const { window } = createTestWindow();
    const { listeners, storage } = createBackground(undefined, undefined, fail);
    loadModules(window, menuModulePaths);
    const api = requireValue(window.CCXP_LITE.sidebarFavorites);
    const key = api.FAVORITES_STORAGE_KEY;
    const route = { label: "Grades", href: "/grades", target: "main" };
    const item = { ...route, id: api.createLinkId(route) };
    const add = vi.spyOn(window.chrome.storage.onChanged, "addListener");
    storage[key] = { version: 1, updatedAt: 1, ids: ["keep"] };
    window.chrome.runtime.sendMessage = ((
      message: { type: string },
      done: (value: unknown) => void,
    ) => {
      for (const listener of listeners) {
        listener(message, {}, (response) => {
          if (!fail && message.type === "ccxp-lite:favorites-set") {
            requireValue(add.mock.calls[0]?.[0])({ [key]: { newValue: storage[key] } }, "local");
          }
          done(response);
        });
      }
    }) as typeof window.chrome.runtime.sendMessage;
    await new Promise<void>((resolve) => {
      api.initializeFavorites(resolve);
    });
    api.toggleFavoriteLink(item);
    await new Promise<void>((resolve) => {
      setImmediate(resolve, undefined);
    });
    expect(api.isFavoriteLink(item)).toBe(!fail);
    expect(JSON.parse(window.localStorage.getItem(key) ?? "null")).toEqual(storage[key]);
  },
);

test.each(["absent", "older", "clear", "deleted", "same IDs newer timestamp"])(
  "migration recovery with %s",
  async (scenario) => {
    const fail = scenario !== "deleted";
    const { window } = createTestWindow();
    const { listeners, storage, recover } = createBackground(undefined, undefined, fail);
    loadModules(window, menuModulePaths);
    const api = requireValue(window.CCXP_LITE.sidebarFavorites);
    const key = api.FAVORITES_STORAGE_KEY;
    const route = { label: "Grades", href: "/grades", target: "main" };
    const item = { ...route, id: api.createLinkId(route) };
    const older = scenario === "older" || scenario === "same IDs newer timestamp";
    if (older) {
      storage[key] = { version: 1, updatedAt: 0, ids: ["x"] };
    }
    window.localStorage.setItem(key, JSON.stringify({ version: 1, updatedAt: 1, ids: ["keep"] }));
    window.chrome.runtime.sendMessage = ((message: unknown, done: (value?: unknown) => void) => {
      for (const listener of listeners) {
        listener(message, {}, done);
      }
    }) as typeof window.chrome.runtime.sendMessage;
    await new Promise<void>((resolve) => {
      api.initializeFavorites(resolve);
    });
    expect(Boolean(storage[key])).toBe(!fail || older);
    recover();
    if (!fail) {
      Reflect.deleteProperty(storage, key);
    }
    if (scenario === "clear" || scenario === "same IDs newer timestamp") {
      storage[key] = { version: 1, updatedAt: 2, ids: older ? ["x"] : [] };
    }
    api.toggleFavoriteLink(item);
    await new Promise<void>((resolve) => {
      setImmediate(resolve, undefined);
    });
    const other = scenario === "same IDs newer timestamp" ? ["x"] : [];
    const expected = scenario === "absent" || scenario === "older" ? ["keep"] : other;
    expect(storage[key]).toMatchObject({ ids: [...expected, item.id] });
    expect(JSON.parse(window.localStorage.getItem(key) ?? "null")).toEqual(storage[key]);
  },
);

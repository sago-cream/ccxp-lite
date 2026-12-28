import { describe, expect, test, vi } from "vitest";

import {
  createTestWindow,
  loadModules,
  menuModulePaths,
  requireValue,
} from "../helpers/module-loader.js";

async function initializeFavorites(api: CcxpLiteSidebarFavorites) {
  await new Promise<void>((resolve) => {
    api.initializeFavorites(resolve);
  });
}

function storeFavoriteIds(
  window: { localStorage: Storage },
  api: CcxpLiteSidebarFavorites,
  ids: readonly string[],
) {
  window.localStorage.setItem(
    api.FAVORITES_STORAGE_KEY,
    JSON.stringify({ version: 1, updatedAt: 1, ids }),
  );
}

describe("sidebar favorites", () => {
  test("migrates scoped localStorage favorites into canonical extension storage", async () => {
    const { window } = createTestWindow();
    loadModules(window, menuModulePaths);

    const api = requireValue(window.CCXP_LITE.sidebarFavorites, "sidebarFavorites");
    let persistedFavorites: unknown;
    window.chrome.runtime.sendMessage = ((
      message: { type: string; key: string; value?: unknown },
      done?: () => void,
    ) => {
      persistedFavorites =
        message.type === "ccxp-lite:favorites-set" && message.key === api.FAVORITES_STORAGE_KEY
          ? message.value
          : undefined;
      done?.();
    }) as typeof window.chrome.runtime.sendMessage;
    const linkItem: CcxpLiteSidebarLinkItem = {
      id: api.createLinkId({ label: "Semester Grades", href: "/grades", target: "main" }),
      label: "Semester Grades",
      href: "/grades",
      target: "main",
    };
    storeFavoriteIds(window, api, [linkItem.id]);

    await initializeFavorites(api);

    expect(persistedFavorites).toEqual({ version: 1, updatedAt: 1, ids: [linkItem.id] });
    expect(api.isFavoriteLink(linkItem)).toBe(true);

    api.toggleFavoriteLink(linkItem);
    expect(persistedFavorites).toMatchObject({
      version: 1,
      ids: [],
    });
  });

  test("handles blocked localStorage reads and still notifies subscribers on write", async () => {
    const { window } = createTestWindow();
    loadModules(window, menuModulePaths);

    const api = requireValue(window.CCXP_LITE.sidebarFavorites, "sidebarFavorites");
    const callback = vi.fn();
    const localStorageGetItem = vi.spyOn(window.localStorage, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });

    const link = { label: "Grades", href: "/grades", target: "main" };
    const linkItem = { ...link, id: api.createLinkId(link) };
    window.chrome.runtime.sendMessage = ((
      message: { type: string; key: string },
      done: (value?: unknown) => void,
    ) => {
      if (message.type === "ccxp-lite:favorites-get" && message.key === api.FAVORITES_STORAGE_KEY) {
        done({ version: 1, updatedAt: 1, ids: [linkItem.id] });
      } else {
        done();
      }
    }) as typeof window.chrome.runtime.sendMessage;

    await new Promise<void>((resolve) => {
      api.initializeFavorites(() => {
        callback(undefined);
        resolve();
      });
    });

    expect(localStorageGetItem).toHaveBeenCalledWith(api.FAVORITES_STORAGE_KEY);
    expect(api.areFavoritesLoaded()).toBe(true);
    expect(api.isFavoriteLink(linkItem)).toBe(true);

    callback.mockClear();
    api.toggleFavoriteLink(linkItem);
    expect(api.isFavoriteLink(linkItem)).toBe(false);
    expect(callback).toHaveBeenCalled();
    localStorageGetItem.mockRestore();
  });

  test("syncs across extension storage changes without crashing on invalid payloads", async () => {
    const { window } = createTestWindow();
    loadModules(window, menuModulePaths);

    const api = requireValue(window.CCXP_LITE.sidebarFavorites, "sidebarFavorites");
    let storageListener:
      | ((
          changes: Readonly<Record<string, chrome.storage.StorageChange>>,
          areaName: chrome.storage.AreaName,
        ) => void)
      | undefined;
    const addListener = vi
      .spyOn(window.chrome.storage.onChanged, "addListener")
      .mockImplementation(
        (
          callback: (
            changes: Readonly<Record<string, chrome.storage.StorageChange>>,
            areaName: chrome.storage.AreaName,
          ) => void,
        ) => {
          storageListener = callback;
        },
      );
    await initializeFavorites(api);
    const listener = requireValue(storageListener, "storage listener");
    const linkItem: CcxpLiteSidebarLinkItem = {
      id: api.createLinkId({ label: "Grades", href: "/grades", target: "main" }),
      label: "Grades",
      href: "/grades",
      target: "main",
    };

    listener(
      {
        [api.FAVORITES_STORAGE_KEY]: {
          oldValue: undefined,
          newValue: {
            version: 1,
            updatedAt: 1,
            ids: [linkItem.id],
          },
        },
      },
      "local",
    );
    expect(api.isFavoriteLink(linkItem)).toBe(true);

    listener(
      {
        [api.FAVORITES_STORAGE_KEY]: {
          oldValue: undefined,
          newValue: "{invalid",
        },
      },
      "local",
    );
    expect(api.isFavoriteLink(linkItem)).toBe(false);
    addListener.mockRestore();
  });

  test("checks all same-label candidates and refreshes matches after toggles", async () => {
    const { window } = createTestWindow();
    loadModules(window, menuModulePaths);
    const api = requireValue(window.CCXP_LITE.sidebarFavorites, "sidebarFavorites");
    const route = { label: "My Grades", target: "main" };
    const link = { ...route, label: "My   Grades", id: "other-id", href: "/grades" };
    storeFavoriteIds(window, api, [
      api.createLinkId({ ...route, href: "/history" }),
      api.createLinkId({ ...route, href: link.href }),
      "legacy-id",
    ]);
    await initializeFavorites(api);

    expect(api.isFavoriteLink(link)).toBe(true);
    expect(api.isFavoriteLink({ ...link, href: "/missing" })).toBe(false);
    api.toggleFavoriteLink(link);
    expect(api.isFavoriteLink(link)).toBe(false);
    expect(api.isFavoriteLink({ ...link, href: "/history" })).toBe(true);
    expect(api.isFavoriteLink({ ...link, legacyId: "legacy-id" })).toBe(true);
  });

  test("matches saved decomposed labels across Unicode spaces when a route changes", async () => {
    const { window } = createTestWindow();
    loadModules(window, menuModulePaths);
    const api = requireValue(window.CCXP_LITE.sidebarFavorites, "sidebarFavorites");
    const route = {
      label: "Cafe\u0301 Services",
      target: "main",
      clickLinkArgs: { name: "services", url: "/services" },
    };
    const savedId = api.createLinkId({ ...route, href: "/old" });
    const current = { ...route, label: "Cafe\u0301\u3000Services", href: "/new" };
    const link = { ...current, id: api.createLinkId(current) };
    storeFavoriteIds(window, api, [savedId]);
    await initializeFavorites(api);

    expect(link.id).not.toBe(savedId);
    expect(api.isFavoriteLink(link)).toBe(true);
    api.toggleFavoriteLink(link);
    expect(api.isFavoriteLink(link)).toBe(false);
  });

  test("matches versioned favorites even when menu depth changes", async () => {
    const { window } = createTestWindow();
    loadModules(window, menuModulePaths);

    const api = requireValue(window.CCXP_LITE.sidebarFavorites, "sidebarFavorites");
    const currentLink = {
      id: api.createLinkId({
        label: "Apply now",
        pathSegments: ["Student services", "Select courses", "Apply now"],
        target: "main",
      }),
      legacyId: api.createLegacyLinkId({
        label: "Apply now",
        href: "/courses/apply",
        target: "main",
      }),
      label: "Apply now",
      pathSegments: ["Student services", "Select courses", "Apply now"],
      href: "/courses/apply",
      target: "main",
    };
    const savedFavoriteId = api.createLinkId({
      label: "Apply now",
      pathSegments: ["Student services", "Apply now"],
      target: "main",
    });

    storeFavoriteIds(window, api, [savedFavoriteId]);
    await initializeFavorites(api);

    expect(api.isFavoriteLink(currentLink)).toBe(true);
  });

  test("creates the same favorite id regardless of tree depth for the same route", () => {
    const { window } = createTestWindow();
    loadModules(window, menuModulePaths);

    const api = requireValue(window.CCXP_LITE.sidebarFavorites, "sidebarFavorites");

    expect(
      api.createLinkId({
        label: "Apply now",
        href: "/courses/apply",
        pathSegments: ["Student services", "Apply now"],
        target: "main",
      }),
    ).toBe(
      api.createLinkId({
        label: "Apply now",
        href: "/courses/apply",
        pathSegments: ["Student services", "Select courses", "Apply now"],
        target: "main",
      }),
    );
  });

  test("matches pinned folders even when a menu gains an intermediate layer", async () => {
    const { window } = createTestWindow();
    loadModules(window, menuModulePaths);

    const api = requireValue(window.CCXP_LITE.sidebarFavorites, "sidebarFavorites");
    const currentBlock: CcxpLiteSidebarBlock = {
      id: "section-student-services",
      favoriteId: api.createBlockId({
        label: "Student services",
        pathSegments: ["Student services", "Select courses"],
        parentCategoryId: "category-planning-and-enrollment",
      }),
      label: "Student services",
      pathSegments: ["Student services", "Select courses"],
      parentCategoryId: "category-planning-and-enrollment",
      links: [],
      kind: "block",
    };
    const savedFavoriteId = api.createBlockId({
      label: "Student services",
      pathSegments: ["Student services"],
      parentCategoryId: "category-planning-and-enrollment",
    });

    storeFavoriteIds(window, api, [savedFavoriteId]);
    await initializeFavorites(api);

    expect(api.isFavoriteBlock(currentBlock)).toBe(true);
  });

  test("matches stored v3 favorites across login sessions when volatile route values change", async () => {
    const { window } = createTestWindow();
    loadModules(window, menuModulePaths);

    const api = requireValue(window.CCXP_LITE.sidebarFavorites, "sidebarFavorites");
    const currentLink = {
      id: api.createLinkId({
        label: "Transcript",
        href: "/JH/8/R/6.3/JH8R63001.php?ACIXSTORE=new-session",
        target: "main",
        clickLinkArgs: {
          name: "%A6%A8%C1Z%ACd%B8%DF",
          url: "/JH/8/R/6.3/JH8R63001.php",
        },
      }),
      legacyId: api.createLegacyLinkId({
        label: "Transcript",
        href: "/JH/8/R/6.3/JH8R63001.php?ACIXSTORE=new-session",
        target: "main",
        clickLinkArgs: {
          name: "%A6%A8%C1Z%ACd%B8%DF",
          url: "/JH/8/R/6.3/JH8R63001.php",
        },
      }),
      label: "Transcript",
      href: "/JH/8/R/6.3/JH8R63001.php?ACIXSTORE=new-session",
      target: "main",
      clickLinkArgs: {
        name: "%A6%A8%C1Z%ACd%B8%DF",
        url: "/JH/8/R/6.3/JH8R63001.php",
      },
    };
    const savedFavoriteId =
      "v3||Transcript||/JH/8/R/6.3/JH8R63001.php?ACIXSTORE=old-session||main||%A6%A8%C1Z%ACd%B8%DF::/JH%2F8%2FR%2F6.3%2FJH8R63001.php";

    storeFavoriteIds(window, api, [savedFavoriteId]);
    await initializeFavorites(api);

    expect(api.isFavoriteLink(currentLink)).toBe(true);
  });

  test("writes canonical v3 favorite ids without volatile session parameters", () => {
    const { window } = createTestWindow();
    loadModules(window, menuModulePaths);

    const api = requireValue(window.CCXP_LITE.sidebarFavorites, "sidebarFavorites");

    expect(
      api.createLinkId({
        label: "Transcript",
        href: "/JH/8/R/6.3/JH8R63001.php?ACIXSTORE=old-session",
        target: "main",
        clickLinkArgs: {
          name: "%A6%A8%C1Z%ACd%B8%DF",
          url: "/JH%2F8%2FR%2F6.3%2FJH8R63001.php",
        },
      }),
    ).toBe(
      "v3||Transcript||/JH/8/R/6.3/JH8R63001.php||main||%A6%A8%C1Z%ACd%B8%DF::/JH%2F8%2FR%2F6.3%2FJH8R63001.php",
    );
  });
});

test.each([
  { pinned: true, newerLocal: false },
  { pinned: false, newerLocal: false },
  { pinned: false, newerLocal: true },
])(
  "reconciles delayed startup with pinned=$pinned and newerLocal=$newerLocal",
  async ({ pinned, newerLocal }) => {
    const { window } = createTestWindow();
    loadModules(window, menuModulePaths);
    const api = requireValue(window.CCXP_LITE.sidebarFavorites);
    const link = { label: "Grades", href: "/grades", target: "main" };
    const item = { ...link, id: api.createLinkId(link) };
    if (newerLocal) {
      window.localStorage.setItem(
        api.FAVORITES_STORAGE_KEY,
        JSON.stringify({ version: 1, updatedAt: 3, ids: [item.id] }),
      );
    }
    const add = vi.spyOn(window.chrome.storage.onChanged, "addListener");
    let finish: ((value: unknown) => void) | undefined;
    window.chrome.runtime.sendMessage = ((
      message: { type: string },
      done: (value: unknown) => void,
    ) => {
      if (message.type === "ccxp-lite:favorites-get") {
        finish = done;
      } else {
        done(undefined);
      }
    }) as typeof window.chrome.runtime.sendMessage;
    const changes: boolean[] = [];
    api.initializeFavorites(() => {
      changes.push(api.isFavoriteLink(item));
    });
    const listener = requireValue(add.mock.calls[0]?.[0]);
    listener(
      {
        [api.FAVORITES_STORAGE_KEY]: {
          newValue: { version: 1, updatedAt: 2, ids: pinned ? [item.id] : [] },
        },
      },
      "local",
    );
    requireValue(finish)({ version: 1, updatedAt: 1, ids: pinned ? [] : [item.id] });
    await new Promise<void>((resolve) => {
      setImmediate(resolve, undefined);
    });
    const expected = newerLocal || pinned;
    expect(api.isFavoriteLink(item)).toBe(expected);
    expect(changes).toContain(expected);
    expect(changes).not.toContain(!expected);
    if (!newerLocal) {
      expect(window.localStorage.getItem(api.FAVORITES_STORAGE_KEY)).toBeNull();
    }
  },
);

test("legacy fallback retries a transient scoped read failure", async () => {
  const { window } = createTestWindow();
  loadModules(window, menuModulePaths);
  const api = requireValue(window.CCXP_LITE.sidebarFavorites);
  const route = { label: "Grades", href: "/grades", target: "main" };
  const item = { ...route, id: api.createLinkId(route) };
  window.localStorage.setItem(api.FAVORITES_STORAGE_KEY, JSON.stringify([item.id]));
  vi.spyOn(window.localStorage, "getItem").mockImplementationOnce(() => {
    throw new Error("temporarily blocked");
  });
  await initializeFavorites(api);
  expect(api.isFavoriteLink(item)).toBe(true);
});

test("adjacent session parameters never enter favorite IDs", () => {
  const { window } = createTestWindow();
  loadModules(window, menuModulePaths);
  const api = requireValue(window.CCXP_LITE.sidebarFavorites);
  const route = { label: "Grades", target: "main", href: "/grades?year=2025#results" };
  const transient = { ...route, href: "/grades?SID=a&token=b&session=c&year=2025#results" };
  expect(api.createLinkId(transient)).toBe(api.createLinkId(route));
  expect(api.createLegacyLinkId(transient)).toBe(api.createLegacyLinkId(route));
  expect(api.createLinkId(transient)).not.toBe(
    api.createLinkId({ ...route, href: "/grades?year=2026#results" }),
  );
});

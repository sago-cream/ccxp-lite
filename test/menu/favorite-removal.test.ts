import { describe, expect, test, vi } from "vitest";
import {
  createTestWindow,
  loadModules,
  menuModulePaths,
  requireValue,
} from "../helpers/module-loader.js";

describe.each(["link", "folder"])("%s removal confirmation", (kind) => {
  test.each([
    "confirm",
    "cancel",
    "removed",
    "recreated",
    "replacement",
    "unrelated",
    "ambiguous",
    "exact and alias",
    "new alias",
  ])("%s", async (scenario) => {
    const { window } = createTestWindow();
    loadModules(window, menuModulePaths);
    const ns = window.CCXP_LITE;
    const api = requireValue(ns.sidebarFavorites);
    const dialog = vi.spyOn(requireValue(ns.sidebarOverlays), "showRemovePinnedDialog");
    let finish: ((ok: boolean) => void) | undefined;
    dialog.mockImplementation(
      async () =>
        await new Promise<boolean>((resolve) => {
          finish = resolve;
        }),
    );
    loadModules(window, ["src/menu/ui/favorites.ts"]);
    const controls = requireValue(ns.sidebarFavoriteControls);
    const link = { label: "Grades", href: "/grades", target: "main" };
    const folder = { label: "Grades", parentCategoryId: "cat", pathSegments: ["Grades"] };
    const id = kind === "link" ? api.createLinkId(link) : api.createBlockId(folder);
    const alias = (name: string) =>
      kind === "link"
        ? api.createLinkId({ ...link, clickLinkArgs: { name, url: "/go" } })
        : api.createBlockId({ ...folder, pathSegments: [name, "Grades"] });
    const initialIds = scenario === "ambiguous" ? [alias("a"), alias("b")] : [id];
    if (scenario === "exact and alias") {
      initialIds.push(alias("a"));
    }
    const key = api.FAVORITES_STORAGE_KEY;
    const listener = vi.spyOn(window.chrome.storage.onChanged, "addListener");
    const writes: unknown[] = [];
    window.chrome.runtime.sendMessage = ((
      m: { type: string; value?: unknown },
      cb: (v?: unknown) => void,
    ) => {
      if (m.type === "ccxp-lite:favorites-set") {
        writes.push(m.value);
      }
      cb({
        version: 1,
        updatedAt: 1,
        ids: initialIds,
      });
    }) as typeof window.chrome.runtime.sendMessage;
    await new Promise<void>((resolve) => {
      api.initializeFavorites(resolve);
    });
    const changed = requireValue(listener.mock.calls[0]?.[0]);
    function sync(ids: readonly string[]) {
      changed({ [key]: { newValue: { version: 1, updatedAt: 2, ids } } }, "local");
    }
    const doc = window.document as unknown as Document;
    const strings = requireValue(ns.sharedConstants).LOCALIZED_STRINGS.en;
    const button =
      kind === "link"
        ? controls.createFavoriteToggle(doc, { ...link, id }, strings, vi.fn<() => void>())
        : controls.createBlockFavoriteToggle(
            doc,
            { ...folder, kind: "block", links: [], id: "block", favoriteId: id },
            strings,
            vi.fn<() => void>(),
          );
    button.click();
    if (scenario === "removed" || scenario === "recreated") {
      sync([]);
    }
    if (scenario === "recreated") {
      sync([id]);
    }
    if (scenario === "replacement") {
      sync([alias("new")]);
    }
    if (scenario === "unrelated") {
      sync([id, "other"]);
    }
    if (scenario === "new alias") {
      sync([id, alias("new")]);
    }
    if (initialIds.length > 1) {
      expect(dialog).not.toHaveBeenCalled();
    } else {
      requireValue(finish)(scenario !== "cancel");
    }
    await new Promise<void>((resolve) => {
      setImmediate(resolve, undefined);
    });
    if (scenario === "confirm" || scenario === "unrelated") {
      expect(writes).toEqual([
        expect.objectContaining({ ids: scenario === "confirm" ? [] : ["other"] }),
      ]);
    } else {
      expect(writes).toEqual([]);
    }
  });
});

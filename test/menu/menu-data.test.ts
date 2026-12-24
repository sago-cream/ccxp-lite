import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

import {
  createTestWindow,
  loadModules,
  menuModulePaths,
  requireValue,
} from "../helpers/module-loader.js";

function createSidebarTreeDocument() {
  return `
    <!doctype html>
    <html>
      <body>
        <script>
          foldersTree = gFld("root", "");
          aux0 = insFld(foldersTree, gFld("\u8AB2\u7A0B\u3001\u6210\u7E3E Courses, transcript", ""));
          insDoc(aux0, gLnk(0, "\u5B78\u671F\u6210\u7E3E", "/grades?sid=1&keep=yes"));
          insDoc(foldersTree, gLnk(0, "\u5B78\u5206&\u62B5\u514D\u5B78\u5206", "/credits"));
          aux1 = insFld(foldersTree, gFld("\u6821\u5167\u5176\u4ED6\u7CFB\u7D71", ""));
          insDoc(aux1, gLnk(1, "\u5916\u90E8\u7CFB\u7D71", "/ccxp/INQUIRE/PE/1/14D/report"));
        </script>
      </body>
    </html>
  `;
}

describe("sidebar data", () => {
  test("waits for the complete navigation document before caching its tree", () => {
    const { window } = createTestWindow(createSidebarTreeDocument());
    const navDocument = window.document as unknown as Document;
    let readyState: DocumentReadyState = "loading";
    Object.defineProperty(navDocument, "readyState", { get: () => readyState });
    loadModules(window, menuModulePaths);
    const data = requireValue(window.CCXP_LITE.sidebarData);
    const shared = requireValue(window.CCXP_LITE.shared);

    expect(data.buildSidebarModel(navDocument, shared.STRINGS)).toBeUndefined();
    const remainingTree = navDocument.createElement("script");
    remainingTree.textContent =
      'insDoc(foldersTree, gLnk(0, "Later function", "/later-function"));';
    navDocument.body.append(remainingTree);
    readyState = "complete";
    const model = requireValue(data.buildSidebarModel(navDocument, shared.STRINGS));
    expect(
      model.categories.flatMap((category) => category.blocks.flatMap((block) => block.links)),
    ).toEqual(expect.arrayContaining([expect.objectContaining({ label: "Later function" })]));

    remainingTree.remove();
    const repeated = requireValue(data.buildSidebarModel(navDocument, shared.STRINGS));
    expect(repeated.categories).toBe(model.categories);
    expect(repeated.favorites).toBe(model.favorites);
    const favorites = requireValue(window.CCXP_LITE.sidebarFavorites);
    const link = requireValue(
      model.categories.flatMap((category) => category.blocks.flatMap((block) => block.links))[0],
    );
    favorites.toggleFavoriteLink(link);
    const changed = requireValue(data.buildSidebarModel(navDocument, shared.STRINGS));
    expect(changed.categories).toBe(model.categories);
    expect(changed.favorites.links).toContainEqual(link);
  });

  test("localizes category summaries with the menu locale", () => {
    const { window } = createTestWindow(createSidebarTreeDocument());
    loadModules(window, menuModulePaths);
    const data = requireValue(window.CCXP_LITE.sidebarData);
    const constants = requireValue(window.CCXP_LITE.sharedConstants);
    const english = requireValue(
      data.buildSidebarModel(window.document, constants.LOCALIZED_STRINGS.en),
    );
    const chinese = requireValue(
      data.buildSidebarModel(window.document, constants.LOCALIZED_STRINGS.zh),
    );
    expect(
      english.categories.find((category) => category.id === "category-courses-and-grades")?.summary,
    ).toBe("Courses \u00B7 Grades \u00B7 Credits \u00B7 Credit transfer");
    expect(
      chinese.categories.find((category) => category.id === "category-courses-and-grades")?.summary,
    ).toBe("\u8AB2\u7A0B \u00B7 \u6210\u7E3E \u00B7 \u5B78\u5206 \u00B7 \u62B5\u514D");
  });
  test("parses the legacy tree script and categorizes links", () => {
    const { window } = createTestWindow(createSidebarTreeDocument());
    loadModules(window, menuModulePaths);

    const sidebarData = requireValue(window.CCXP_LITE.sidebarData, "sidebarData");
    const shared = requireValue(window.CCXP_LITE.shared, "shared");
    const model = requireValue(
      sidebarData.buildSidebarModel(window.document, shared.STRINGS),
      "sidebar model",
    );

    expect(model.categories.map((category: { label: string }) => category.label)).toContain(
      "\u8AB2\u7A0B\u6210\u7E3E",
    );
    expect(model.categories.map((category: { label: string }) => category.label)).toContain(
      "\u6821\u5712\u7CFB\u7D71",
    );
    expect(model.categories[0].blocks[0].label).toBe("\u5B78\u5206");
    expect(model.categories[0].blocks[0].links[0].label).toBe(
      "\u5B78\u5206&\u62B5\u514D\u5B78\u5206",
    );
    expect(model.categories[0].blocks[1].links[0].label).toBe("\u5B78\u671F\u6210\u7E3E");
  });

  test("filters favorites and categories by normalized search text", () => {
    const { window } = createTestWindow();
    loadModules(window, menuModulePaths);
    const sidebarData = requireValue(window.CCXP_LITE.sidebarData, "sidebarData");

    const category: CcxpLiteSidebarCategoryNode = {
      id: "category-courses",
      label: "Courses & Grades",
      kind: "category",
      links: [],
      blocks: [
        {
          id: "section-academic",
          label: "Academic",
          kind: "block",
          links: [{ id: "grades", label: "Semester Grades" }],
        },
      ],
    };

    expect(sidebarData.filterCategories([category], "semester")[0]?.id).toBe("category-courses");
    expect(sidebarData.filterCategoryTree(category, "missing")).toBeUndefined();
  });

  test("keeps unmatched links visible in a fallback category", () => {
    const { window } = createTestWindow(`
      <!doctype html>
      <html>
        <body>
          <script>
            foldersTree = gFld("root", "");
            insDoc(foldersTree, gLnk(0, "\u5168\u65B0\u529F\u80FD\u6E2C\u8A66", "/brand-new"));
          </script>
        </body>
      </html>
    `);
    loadModules(window, menuModulePaths);

    const sidebarData = requireValue(window.CCXP_LITE.sidebarData, "sidebarData");
    const shared = requireValue(window.CCXP_LITE.shared, "shared");
    const model = requireValue(
      sidebarData.buildSidebarModel(window.document, shared.STRINGS),
      "sidebar model",
    );

    expect(model.categories).toHaveLength(1);
    expect(model.categories[0].label).toBe("\u65B0\u589E\u8207\u672A\u5206\u985E");
    expect(model.categories[0].blocks[0].label).toBe("\u5168\u65B0\u529F\u80FD\u6E2C\u8A66");
    expect(model.categories[0].blocks[0].links[0].label).toBe(
      "\u5168\u65B0\u529F\u80FD\u6E2C\u8A66",
    );
  });

  test("merges rendered leaf nodes that are missing from the legacy script tree", () => {
    const { window } = createTestWindow(`
      <!doctype html>
      <html>
        <body>
          <script>
            foldersTree = gFld("root", "");
            insDoc(foldersTree, gLnk(0, "\u6559\u5B78\u52A9\u7406\u8A55\u91CF\u554F\u5377", "/ta-survey"));
          </script>
          <div id="item1">
            <a href="/teach-survey">\u586B\u5BEB\u6559\u5B78\u610F\u898B\u8ABF\u67E5</a>
          </div>
          <div id="item2">
            <a href="/campus-network">\u6821\u5712\u7DB2\u8DEF\u8207\u6388\u6B0A\u8EDF\u9AD4\u670D\u52D9\u54C1\u8CEA\u554F\u5377\u8ABF\u67E5</a>
          </div>
        </body>
      </html>
    `);
    loadModules(window, menuModulePaths);

    const sidebarData = requireValue(window.CCXP_LITE.sidebarData, "sidebarData");
    const shared = requireValue(window.CCXP_LITE.shared, "shared");
    const model = requireValue(
      sidebarData.buildSidebarModel(window.document, shared.STRINGS),
      "sidebar model",
    );
    const allLabels = model.categories.flatMap((category: CcxpLiteSidebarCategoryNode) =>
      category.blocks.flatMap((block) => block.links.map((link) => link.label)),
    );

    expect(allLabels).toContain("\u586B\u5BEB\u6559\u5B78\u610F\u898B\u8ABF\u67E5");
    expect(allLabels).toContain(
      "\u6821\u5712\u7DB2\u8DEF\u8207\u6388\u6B0A\u8EDF\u9AD4\u670D\u52D9\u54C1\u8CEA\u554F\u5377\u8ABF\u67E5",
    );
  });

  test("categorizes newly surfaced mixed-language labels instead of leaving them unsorted", () => {
    const { window } = createTestWindow(`
      <!doctype html>
      <html>
        <body>
          <script>
            foldersTree = gFld("root", "");
            insDoc(foldersTree, gLnk(0, "\u586B\u5BEB\u6559\u5B78\u610F\u898B\u8ABF\u67E5", "/teach-survey"));
            insDoc(foldersTree, gLnk(0, "\u7D9C\u5408\u610F\u898B\u5E73\u5747\u5206\u6578", "/teach-average"));
            insDoc(foldersTree, gLnk(0, "\u52A0\u7C3D\u7533\u8ACBapplication for extra selection", "/extra-selection"));
            insDoc(foldersTree, gLnk(0, "\u505C\u4FEE\u7533\u8ACBCourse withdrawal application", "/withdrawal"));
            insDoc(foldersTree, gLnk(0, "\u6821\u5712\u7DB2\u8DEF\u8207\u6388\u6B0A\u8EDF\u9AD4\u670D\u52D9\u54C1\u8CEA\u554F\u5377\u8ABF\u67E5", "/campus-network"));
          </script>
        </body>
      </html>
    `);
    loadModules(window, menuModulePaths);

    const sidebarData = requireValue(window.CCXP_LITE.sidebarData, "sidebarData");
    const shared = requireValue(window.CCXP_LITE.shared, "shared");
    const model = requireValue(
      sidebarData.buildSidebarModel(window.document, shared.STRINGS),
      "sidebar model",
    );
    const categoryByLabel = new Map(
      model.categories.map((category: CcxpLiteSidebarCategoryNode) => [category.label, category]),
    );

    expect(
      categoryByLabel
        .get("\u6559\u5B78\u610F\u898B")
        ?.blocks.flatMap((block) => block.links.map((link) => link.label)),
    ).toEqual(
      expect.arrayContaining([
        "\u586B\u5BEB\u6559\u5B78\u610F\u898B\u8ABF\u67E5",
        "\u7D9C\u5408\u610F\u898B\u5E73\u5747\u5206\u6578",
      ]),
    );
    expect(
      categoryByLabel
        .get("\u9810\u6392\u8207\u9078\u8AB2")
        ?.blocks.flatMap((block) => block.links.map((link) => link.label)),
    ).toEqual(
      expect.arrayContaining([
        "\u52A0\u7C3D\u7533\u8ACBapplication for extra selection",
        "\u505C\u4FEE\u7533\u8ACBCourse withdrawal application",
      ]),
    );
    expect(
      categoryByLabel
        .get("\u6821\u5712\u7CFB\u7D71")
        ?.blocks.flatMap((block) => block.links.map((link) => link.label)),
    ).toEqual(
      expect.arrayContaining([
        "\u6821\u5712\u7DB2\u8DEF\u8207\u6388\u6B0A\u8EDF\u9AD4\u670D\u52D9\u54C1\u8CEA\u554F\u5377\u8ABF\u67E5",
      ]),
    );
    expect(
      model.categories.map((category: CcxpLiteSidebarCategoryNode) => category.label),
    ).not.toContain("\u65B0\u589E\u8207\u672A\u5206\u985E");
  });

  test("drops loose category links when the same destination already exists inside a grouped block", () => {
    const { window } = createTestWindow(`
      <!doctype html>
      <html>
        <body>
          <script>
            foldersTree = gFld("root", "");
            aux0 = insFld(foldersTree, gFld("\u9078\u8AB2 Select courses", ""));
            insDoc(aux0, gLnk(0, "\u7DB2\u8DEF\u9078\u8AB2 Select courses", "/course/select"));
            insDoc(aux0, gLnk(0, "\u52A0\u7C3D\u7533\u8ACB application for extra selection", "/course/extra"));
            insDoc(foldersTree, gLnk(0, "\u7DB2\u8DEF\u9078\u8AB2Select courses", "/course/select"));
            insDoc(foldersTree, gLnk(0, "\u52A0\u7C3D\u7533\u8ACBapplication for extra selection", "/course/extra"));
          </script>
        </body>
      </html>
    `);
    loadModules(window, menuModulePaths);

    const sidebarData = requireValue(window.CCXP_LITE.sidebarData, "sidebarData");
    const shared = requireValue(window.CCXP_LITE.shared, "shared");
    const model = requireValue(
      sidebarData.buildSidebarModel(window.document, shared.STRINGS),
      "sidebar model",
    );
    const category = model.categories.find(
      (entry: CcxpLiteSidebarCategoryNode) => entry.label === "\u9810\u6392\u8207\u9078\u8AB2",
    );

    expect(category?.blocks).toHaveLength(1);
    expect(category?.blocks[0]?.links.map((link) => link.label)).toEqual([
      "\u7DB2\u8DEF\u9078\u8AB2 Select courses",
      "\u52A0\u7C3D\u7533\u8ACB application for extra selection",
    ]);
  });

  test("categorizes english-only groups instead of dropping them into new and unsorted", () => {
    const { window } = createTestWindow(`
      <!doctype html>
      <html>
        <body>
          <script>
            foldersTree = gFld("root", "");
            aux0 = insFld(foldersTree, gFld("Select courses", ""));
            insDoc(aux0, gLnk(0, "Add / Drop Courses", "/courses"));
            aux1 = insFld(foldersTree, gFld("Learning platform", ""));
            insDoc(aux1, gLnk(0, "Course materials", "/learning"));
            aux2 = insFld(foldersTree, gFld("Student leave system", ""));
            insDoc(aux2, gLnk(0, "Leave application", "/leave"));
          </script>
        </body>
      </html>
    `);
    loadModules(window, menuModulePaths);

    const sidebarData = requireValue(window.CCXP_LITE.sidebarData, "sidebarData");
    const shared = requireValue(window.CCXP_LITE.shared, "shared");
    const strings = shared.getLocalizedStrings("en");
    const model = requireValue(
      sidebarData.buildSidebarModel(window.document, strings),
      "sidebar model",
    );

    expect(model.categories.map((category: { label: string }) => category.label)).toContain(
      "Planning & Enrollment",
    );
    expect(model.categories.map((category: { label: string }) => category.label)).toContain(
      "Campus Systems",
    );
    expect(model.categories.map((category: { label: string }) => category.label)).toContain(
      "Forms",
    );
    expect(model.categories.map((category: { label: string }) => category.label)).not.toContain(
      "New & Unsorted",
    );
  });

  test("keeps all English tuition links under Payments & Aid", () => {
    // Labels and paths verified against NRT/RT_INQ_STU.php's English branch.
    const { window } = createTestWindow(
      readFileSync("test/menu/fixtures/english-payments.html", "utf8"),
    );
    loadModules(window, menuModulePaths);
    const shared = requireValue(window.CCXP_LITE.shared, "shared");
    const sidebarData = requireValue(window.CCXP_LITE.sidebarData, "sidebarData");
    const model = requireValue(
      sidebarData.buildSidebarModel(window.document, shared.getLocalizedStrings("en")),
      "sidebar model",
    );
    expect(model.categories.map((category) => category.id)).toEqual(["category-payments-and-aid"]);
    const tuition = model.categories[0].blocks.find((block) => block.label === "Tuition Payments");
    expect(tuition?.links.map((link) => [link.label, link.href, link.target])).toEqual([
      ["Tuition Bills Download", "NRT/RTQ92003.php?ACIXSTORE=fixture", "main"],
      ["Payment Confirmation Proof(PDF Format)", "NRT/RTQ92330.php?ACIXSTORE=fixture", "main"],
      ["Tuition Inquiry", "NRT/RTQ91111.php?ACIXSTORE=fixture", "main"],
      ["Credit Fee Inquiry", "NRT/RTQ91211.php?ACIXSTORE=fixture", "main"],
      ["Credit Fee Explanation", "JH/4/4.16/JH416001.php?ACIXSTORE=fixture", "main"],
      ["Payment Authorization Form", "NRT/RTQ92511.php?ACIXSTORE=fixture", "main"],
      ["Payment Authorization Status Inquiry", "NRT/RTQ92651.php?ACIXSTORE=fixture", "main"],
    ]);
    expect(
      model.categories[0].blocks.find((block) => block.label === "Refund Inquiry")?.links,
    ).toHaveLength(1);
  });

  test("uses nested english folder labels to classify the first layer node", () => {
    const { window } = createTestWindow(`
      <!doctype html>
      <html>
        <body>
          <script>
            foldersTree = gFld("root", "");
            aux0 = insFld(foldersTree, gFld("Student services", ""));
            aux1 = insFld(aux0, gFld("Select courses", ""));
            insDoc(aux1, gLnk(0, "Apply now", "/courses/apply"));
          </script>
        </body>
      </html>
    `);
    loadModules(window, menuModulePaths);

    const sidebarData = requireValue(window.CCXP_LITE.sidebarData, "sidebarData");
    const shared = requireValue(window.CCXP_LITE.shared, "shared");
    const strings = shared.getLocalizedStrings("en");
    const model = requireValue(
      sidebarData.buildSidebarModel(window.document, strings),
      "sidebar model",
    );

    expect(model.categories).toHaveLength(1);
    expect(model.categories[0].label).toBe("Planning & Enrollment");
    expect(model.categories[0].blocks[0].label).toBe("Select courses");
    expect(model.categories[0].blocks[0].links[0].pathSegments).toEqual([
      "Student services",
      "Select courses",
      "Apply now",
    ]);
  });

  test("keeps favorites visible when a nested menu gains an intermediate layer", async () => {
    const { window } = createTestWindow(`
      <!doctype html>
      <html>
        <body>
          <script>
            foldersTree = gFld("root", "");
            aux0 = insFld(foldersTree, gFld("Student services", ""));
            aux1 = insFld(aux0, gFld("Select courses", ""));
            insDoc(aux1, gLnk(0, "Apply now", "/courses/apply"));
          </script>
        </body>
      </html>
    `);
    loadModules(window, menuModulePaths);

    const sidebarFavorites = requireValue(window.CCXP_LITE.sidebarFavorites, "sidebarFavorites");
    const sidebarData = requireValue(window.CCXP_LITE.sidebarData, "sidebarData");
    const shared = requireValue(window.CCXP_LITE.shared, "shared");
    const strings = shared.getLocalizedStrings("en");

    const favoriteId = sidebarFavorites.createLinkId({
      label: "Apply now",
      href: "/courses/apply",
      pathSegments: ["Student services", "Apply now"],
      target: "main",
    });
    window.localStorage.setItem(
      sidebarFavorites.FAVORITES_STORAGE_KEY,
      JSON.stringify({ version: 1, updatedAt: 1, ids: [favoriteId] }),
    );
    await new Promise<void>((resolve) => {
      sidebarFavorites.initializeFavorites(resolve);
    });

    const model = requireValue(
      sidebarData.buildSidebarModel(window.document, strings),
      "sidebar model",
    );

    expect(model.favorites.blocks).toHaveLength(0);
    expect(model.favorites.links).toHaveLength(1);
    expect(model.favorites.links?.[0].label).toBe("Apply now");
    expect(model.favorites.links?.[0].pathSegments).toEqual([
      "Student services",
      "Select courses",
      "Apply now",
    ]);
  });

  test("adds pinned folders to the favorites blocks instead of pinning their child links", async () => {
    const { window } = createTestWindow(`
      <!doctype html>
      <html>
        <body>
          <script>
            foldersTree = gFld("root", "");
            aux0 = insFld(foldersTree, gFld("Student services", ""));
            aux1 = insFld(aux0, gFld("Select courses", ""));
            insDoc(aux1, gLnk(0, "Apply now", "/courses/apply"));
          </script>
        </body>
      </html>
    `);
    loadModules(window, menuModulePaths);

    const sidebarFavorites = requireValue(window.CCXP_LITE.sidebarFavorites, "sidebarFavorites");
    const sidebarData = requireValue(window.CCXP_LITE.sidebarData, "sidebarData");
    const shared = requireValue(window.CCXP_LITE.shared, "shared");
    const strings = shared.getLocalizedStrings("en");

    const favoriteId = sidebarFavorites.createBlockId({
      label: "Select courses",
      pathSegments: ["Student services", "Select courses"],
      parentCategoryId: "category-planning-and-enrollment",
    });
    window.localStorage.setItem(
      sidebarFavorites.FAVORITES_STORAGE_KEY,
      JSON.stringify({ version: 1, updatedAt: 1, ids: [favoriteId] }),
    );
    await new Promise<void>((resolve) => {
      sidebarFavorites.initializeFavorites(resolve);
    });

    const model = requireValue(
      sidebarData.buildSidebarModel(window.document, strings),
      "sidebar model",
    );

    expect(model.favorites.blocks).toHaveLength(1);
    expect(model.favorites.blocks[0]?.label).toBe("Select courses");
    expect(model.favorites.links).toHaveLength(0);
  });

  test("drops duplicated links from broader blocks when a narrower block already contains them", () => {
    const { window } = createTestWindow(`
      <!doctype html>
      <html>
        <body>
          <script>
            foldersTree = gFld("root", "");
            aux0 = insFld(foldersTree, gFld("Student services", ""));
            insDoc(aux0, gLnk(0, "Overview", "/student-services"));
            aux1 = insFld(aux0, gFld("Select courses", ""));
            insDoc(aux1, gLnk(0, "Apply now", "/courses/apply"));
            aux2 = insFld(foldersTree, gFld("Select courses", ""));
            insDoc(aux2, gLnk(0, "Apply now", "/courses/apply"));
          </script>
        </body>
      </html>
    `);
    loadModules(window, menuModulePaths);

    const sidebarData = requireValue(window.CCXP_LITE.sidebarData, "sidebarData");
    const shared = requireValue(window.CCXP_LITE.shared, "shared");
    const strings = shared.getLocalizedStrings("en");
    const model = requireValue(
      sidebarData.buildSidebarModel(window.document, strings),
      "sidebar model",
    );
    const category = model.categories.find(
      (entry: CcxpLiteSidebarCategoryNode) => entry.label === "Planning & Enrollment",
    );

    expect(category?.blocks.map((block) => block.label)).toEqual(["Select courses"]);
    expect(category?.blocks[0]?.links.map((link) => link.label)).toEqual(["Apply now"]);
  });

  test("drops mixed-language duplicates from a broad block when sibling blocks expose them separately", () => {
    const { window } = createTestWindow(`
      <!doctype html>
      <html>
        <body>
          <script>
            foldersTree = gFld("root", "");
            aux0 = insFld(foldersTree, gFld("\u9078\u8AB2\u8207\u9810\u6392", ""));
            aux1 = insFld(aux0, gFld("\u9810\u6392\u7CFB\u7D71 Tentative schedule", ""));
            insDoc(aux1, gLnk(0, "\u8AB2\u7A0B\u9810\u6392Tentative schedule", "/tentative"));
            aux2 = insFld(aux0, gFld("\u9078\u8AB2 Select courses", ""));
            insDoc(aux2, gLnk(0, "\u7DB2\u8DEF\u9078\u8AB2Select courses", "/select"));
            insDoc(aux2, gLnk(0, "\u52A0\u7C3D\u7533\u8ACBapplication for extra selection", "/extra"));
            insDoc(aux2, gLnk(0, "\u505C\u4FEE\u7533\u8ACBCourse withdrawal application", "/withdraw"));
            insDoc(aux2, gLnk(0, "\u9078\u8AB2\u60C5\u5F62\u67E5\u8A62Inquiries regarding course selection results", "/inquiry"));
            aux3 = insFld(foldersTree, gFld("\u9810\u6392\u7CFB\u7D71 Tentative schedule", ""));
            insDoc(aux3, gLnk(0, "\u8AB2\u7A0B\u9810\u6392 Tentative schedule", "/tentative"));
            aux4 = insFld(foldersTree, gFld("\u9078\u8AB2 Select courses", ""));
            insDoc(aux4, gLnk(0, "\u7DB2\u8DEF\u9078\u8AB2 Select courses", "/select"));
            insDoc(aux4, gLnk(0, "\u52A0\u7C3D\u7533\u8ACB application for extra selection", "/extra"));
            insDoc(aux4, gLnk(0, "eForm", "/eform"));
            insDoc(aux4, gLnk(0, "\u505C\u4FEE\u7533\u8ACB Course withdrawal application", "/withdraw"));
            insDoc(aux4, gLnk(0, "\u9078\u8AB2\u60C5\u5F62\u67E5\u8A62 Inquiries regarding course selection results", "/inquiry"));
            insDoc(aux4, gLnk(0, "\u8F38\u5165\u5C0E\u5E2B\u5BC6\u78BC Key in advising password", "/advisor-password"));
            insDoc(aux4, gLnk(0, "\u9078\u4E0A/\u5269\u9918\u540D\u984D/\u5F85\u4E82\u6578\u4EBA\u6578\u7D71\u8A08", "/seat-stats"));
            insDoc(foldersTree, gLnk(0, "\u6821\u969B/\u8DE8\u7CFB\u7D71\u9078\u4FEE", "/cross"));
            insDoc(foldersTree, gLnk(0, "\u6691\u4FEE Summer courses", "/summer"));
          </script>
        </body>
      </html>
    `);
    loadModules(window, menuModulePaths);

    const sidebarData = requireValue(window.CCXP_LITE.sidebarData, "sidebarData");
    const shared = requireValue(window.CCXP_LITE.shared, "shared");
    const model = requireValue(
      sidebarData.buildSidebarModel(window.document, shared.STRINGS),
      "sidebar model",
    );
    const category = model.categories.find(
      (entry: CcxpLiteSidebarCategoryNode) => entry.label === "\u9810\u6392\u8207\u9078\u8AB2",
    );

    expect(category?.blocks.map((block) => block.label)).toEqual([
      "\u8DE8\u7CFB\u8207\u6821\u5167\u7CFB\u7D71",
      "\u9810\u6392\u7CFB\u7D71 Tentative schedule",
      "\u9078\u8AB2 Select courses",
    ]);
    expect(category?.blocks[0]?.links.map((link) => link.label)).toEqual([
      "\u6821\u969B/\u8DE8\u7CFB\u7D71\u9078\u4FEE",
      "\u6691\u4FEE Summer courses",
    ]);
    expect(category?.blocks[1]?.links.map((link) => link.label)).toEqual([
      "\u8AB2\u7A0B\u9810\u6392Tentative schedule",
    ]);
    expect(category?.blocks[2]?.links.map((link) => link.label)).toEqual([
      "eForm",
      "\u8F38\u5165\u5C0E\u5E2B\u5BC6\u78BC Key in advising password",
      "\u9078\u4E0A/\u5269\u9918\u540D\u984D/\u5F85\u4E82\u6578\u4EBA\u6578\u7D71\u8A08",
    ]);
  });

  test("applies manual english translations to unmatched chinese sidebar labels", () => {
    const { window } = createTestWindow(`
      <!doctype html>
      <html>
        <body>
          <script>
            foldersTree = gFld("root", "");
            insDoc(foldersTree, gLnk(0, "\u7C3D\u5230\u9000", "/attendance"));
          </script>
        </body>
      </html>
    `);
    loadModules(window, menuModulePaths);

    const sidebarData = requireValue(window.CCXP_LITE.sidebarData, "sidebarData");
    const shared = requireValue(window.CCXP_LITE.shared, "shared");
    const strings = shared.getLocalizedStrings("en");
    const model = requireValue(
      sidebarData.buildSidebarModel(window.document, strings),
      "sidebar model",
    );

    expect(model.categories).toHaveLength(1);
    expect(model.categories[0].label).toBe("New & Unsorted");
    expect(model.categories[0].blocks[0].label).toBe("Check In/Out");
    expect(model.categories[0].blocks[0].links[0].label).toBe("Check In/Out");
  });
});

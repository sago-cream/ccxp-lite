import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";

const maximumPixelDifferenceRatio = 6e-5;

export interface CaptureResult {
  readonly screenshots: Readonly<Record<string, string>>;
  readonly styles: Readonly<Record<string, unknown>>;
  readonly searchFormBottom: number;
  readonly modePickerRegions: Readonly<
    Record<string, ReadonlyArray<{ x: number; y: number; width: number; height: number }>>
  >;
  readonly iconRegions: Readonly<
    Record<string, ReadonlyArray<{ x: number; y: number; width: number; height: number }>>
  >;
  readonly navigationRegions: Readonly<
    Record<string, ReadonlyArray<{ x: number; y: number; width: number; height: number }>>
  >;
  readonly captchaRegion?: { x: number; y: number; width: number; height: number };
}

function compareScreenshot(
  basePath: string,
  headPath: string,
  diffPath: string,
  preserveAbove?: number,
  maskSidebar = false,
  headerWidth = 0,
  maskResizeHandle = false,
  captchaRegions: ReadonlyArray<NonNullable<CaptureResult["captchaRegion"]>> = [],
) {
  const base = PNG.sync.read(readFileSync(basePath));
  const head = PNG.sync.read(readFileSync(headPath));
  if (base.width !== head.width || base.height !== head.height) {
    return { differentPixels: Number.POSITIVE_INFINITY, ratio: 1 };
  }
  if (preserveAbove !== undefined) {
    // Only the results area may intentionally change. Keep the search form and navigation strict.
    base.data.fill(0, base.width * preserveAbove * 4);
    head.data.fill(0, head.width * preserveAbove * 4);
  }
  if (maskSidebar) {
    // The sidebar and removed bottom-right mode toggle are the only allowed regions on otherwise
    // unchanged main-frame destinations.
    for (const png of [base, head]) {
      for (let y = 0; y < png.height; y++) {
        png.data.fill(0, y * png.width * 4, (y * png.width + 325) * 4);
        if (y >= png.height - 64) {
          png.data.fill(0, (y * png.width + png.width - 240) * 4, (y + 1) * png.width * 4);
        }
      }
    }
  }
  // Support links move out of the header; the surrounding page remains strict.
  for (const png of [base, head]) {
    for (let y = 0; y < (headerWidth > 0 ? 68 : 0); y++) {
      png.data.fill(0, y * png.width * 4, (y * png.width + headerWidth) * 4);
    }
  }
  // Only the new eight-pixel resize handle may differ when it is introduced.
  if (maskResizeHandle) {
    for (const png of [base, head]) {
      for (let y = 0; y < png.height; y++) {
        png.data.fill(0, (y * png.width + 316) * 4, (y * png.width + 324) * 4);
      }
    }
  }
  for (const png of [base, head]) {
    for (const region of captchaRegions) {
      for (
        let y = Math.max(0, Math.floor(region.y));
        y < Math.min(png.height, Math.ceil(region.y + region.height));
        y++
      ) {
        png.data.fill(
          0,
          (y * png.width + Math.max(0, Math.floor(region.x))) * 4,
          (y * png.width + Math.min(png.width, Math.ceil(region.x + region.width))) * 4,
        );
      }
    }
  }
  const diff = new PNG({ width: base.width, height: base.height });
  const differentPixels = pixelmatch(base.data, head.data, diff.data, base.width, base.height, {
    includeAA: false,
    threshold: 0.1,
  });
  const ratio = differentPixels / (base.width * base.height);
  if (ratio > maximumPixelDifferenceRatio) {
    mkdirSync(path.dirname(diffPath), { recursive: true });
    writeFileSync(diffPath, PNG.sync.write(diff));
  }
  return { differentPixels, ratio };
}

export function compareCaptures(
  base: CaptureResult,
  head: CaptureResult,
  outputDir: string,
  expectSearchResultsChange: boolean,
  expectHomeChange: boolean,
  expectSupportLinksChange: boolean,
  expectSidebarCollapseChange: boolean,
  expectSidebarResizeChange: boolean,
  expectCaptchaRefresh: boolean,
  expectModePickerChange: boolean,
  expectLoginIconsChange: boolean,
  expectMenuLayoutChange: boolean,
  expectP2NavigationChange: boolean,
): readonly string[] {
  const failures: string[] = [];
  if (base.searchFormBottom !== head.searchFormBottom) {
    failures.push("search form boundary changed");
  }
  const expectedResultsViews = new Set([
    "work-log-search-empty",
    "work-log-search-english",
    "work-log-search-initial",
  ]);
  if (
    JSON.stringify(Object.keys(base.screenshots).toSorted()) !==
    JSON.stringify(Object.keys(head.screenshots).toSorted())
  ) {
    failures.push("captured screenshot set changed");
  }
  const redesignedViews = new Set([
    "embedded-destination",
    "sidebar-classic",
    "sidebar-layered-search",
  ]);
  const framedViews = new Set([
    "course-hub",
    "curriculum",
    "keyword",
    "work-log-multiday",
    "work-log-submit",
  ]);
  const menuContentViews = new Set([
    "embedded-destination",
    "menu-layout-1280",
    "menu-layout-375",
    "menu-layout-600",
    "menu-layout-601",
    "menu-layout-602",
    "phone-menu-dialog",
    "phone-menu-favorites",
    "phone-menu-search",
    "profile-expanded-narrow",
    "sidebar-layered-search",
    "sidebar-menu-narrow",
  ]);
  for (const [name, basePath] of Object.entries(base.screenshots)) {
    if (!Object.hasOwn(head.screenshots, name) || (expectHomeChange && redesignedViews.has(name))) {
      continue;
    }
    const headPath = head.screenshots[name];
    const headerChanges =
      (expectSupportLinksChange &&
        (name === "login" || redesignedViews.has(name) || framedViews.has(name))) ||
      (expectSidebarCollapseChange &&
        (name === "sidebar-classic" || name === "embedded-destination" || framedViews.has(name)));
    const headerWidth = headerChanges ? 324 : 0;
    const modeRegions = expectModePickerChange
      ? [...(base.modePickerRegions[name] ?? []), ...(head.modePickerRegions[name] ?? [])]
      : [];
    if (
      expectModePickerChange &&
      JSON.stringify(base.modePickerRegions[name]) !== JSON.stringify(head.modePickerRegions[name])
    ) {
      failures.push(`${name}: navigation mode row bounds changed`);
    }
    const iconRegions = expectLoginIconsChange
      ? [...(base.iconRegions[name] ?? []), ...(head.iconRegions[name] ?? [])]
      : [];
    if (
      expectLoginIconsChange &&
      JSON.stringify(base.iconRegions[name]) !== JSON.stringify(head.iconRegions[name])
    ) {
      failures.push(`${name}: icon bounds changed`);
    }
    let preserveAbove: number | undefined;
    if (expectSearchResultsChange && expectedResultsViews.has(name)) {
      preserveAbove = base.searchFormBottom;
    } else if (expectMenuLayoutChange && menuContentViews.has(name)) {
      preserveAbove = 68;
    }
    const difference = compareScreenshot(
      basePath,
      headPath,
      path.join(outputDir, "diff", `${name}.png`),
      preserveAbove,
      expectHomeChange && framedViews.has(name),
      name === "sidebar-layered-search" && headerChanges ? 520 : headerWidth,
      expectSidebarResizeChange && (name === "sidebar-classic" || framedViews.has(name)),
      expectCaptchaRefresh && name === "login" && base.captchaRegion && head.captchaRegion
        ? [base.captchaRegion, head.captchaRegion]
        : [
            ...modeRegions,
            ...iconRegions,
            ...(base.navigationRegions[name] ?? []),
            ...(head.navigationRegions[name] ?? []),
          ],
    );
    if (difference.ratio > maximumPixelDifferenceRatio) {
      failures.push(
        `${name}: ${difference.differentPixels} pixels changed (${(difference.ratio * 100).toFixed(4)}%)`,
      );
    }
  }
  const normalizedStyles = (styles: CaptureResult["styles"]) =>
    JSON.stringify(styles, (key, value: unknown) => {
      if (
        expectP2NavigationChange &&
        (key === "sidebar-classic" || key === "sidebar-layered-search")
      ) {
        const probes = structuredClone(value) as Record<
          string,
          { properties: Record<string, string> }
        >;
        if (Object.hasOwn(probes, "search")) {
          delete probes.search.properties.width;
        }
        if (Object.hasOwn(probes, "first-row")) {
          delete probes["first-row"].properties.height;
        }
        return probes;
      }
      if (
        expectMenuLayoutChange &&
        (key === "sidebar-layered-search" || key === "embedded-destination")
      ) {
        const probes = structuredClone(value) as Record<
          string,
          { properties: Record<string, string> }
        >;
        // Restored 16px insets reduce content width; all other properties stay strict.
        const probe = key === "sidebar-layered-search" ? probes["first-row"] : probes.frame;
        delete probe.properties.width;
        return probes;
      }
      if (!expectHomeChange) {
        return value;
      }
      if (key === "sidebar-classic" || key === "sidebar-layered-search") {
        return undefined;
      }
      if (key === "tagName" && value === "NAV") {
        return "HEADER";
      }
      // The removed reserved scrollbar gutter widens the menu destination by 30px.
      if (key === "embedded-destination") {
        const probes = structuredClone(value) as Record<
          string,
          { properties: Record<string, string> }
        >;
        delete probes.frame.properties.width;
        return probes;
      }
      return value;
    });
  if (normalizedStyles(base.styles) !== normalizedStyles(head.styles)) {
    failures.push("computed styles or inline priorities changed");
  }
  return failures;
}

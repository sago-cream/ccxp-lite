import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { Window } from "happy-dom";
import ts from "typescript";

const repoRoot = process.cwd();

export type TestWindow = Window &
  typeof globalThis & {
    CCXP_LITE: CcxpLiteNamespace;
    document: Document;
    chrome: typeof chrome;
  };

export function createTestWindow(
  html = "<!doctype html><html lang='zh'><head></head><body></body></html>",
  url = "https://www.ccxp.nthu.edu.tw/ccxp/INQUIRE/index.php",
): { window: TestWindow } {
  const window = new Window({
    url,
    width: 1280,
    height: 960,
  });
  window.document.write(html);
  const testWindow = window as unknown as TestWindow;
  testWindow.CCXP_LITE = {} as CcxpLiteNamespace;
  testWindow.chrome = {
    runtime: {
      id: "ccxp-lite-test",
      getURL: (assetPath: string) => `chrome-extension://ccxp-lite/${assetPath}`,
      lastError: undefined,
      sendMessage: (_message: unknown, callback?: (response: unknown) => void) => {
        callback?.(undefined);
      },
    },
    storage: {
      local: {
        get: (
          _keys: readonly string[] | undefined,
          callback: (result: Readonly<Record<string, unknown>>) => void,
        ) => {
          callback({});
        },
        set: (_items: Readonly<Record<string, unknown>>, callback?: () => void) => {
          callback?.();
        },
      },
      onChanged: {
        addListener: () => undefined,
        removeListener: () => undefined,
      },
    },
  } as unknown as typeof chrome;

  testWindow.requestAnimationFrame = ((callback: FrameRequestCallback) => {
    const frameTime = 0;
    callback(frameTime);
    return 1;
  }) as typeof testWindow.requestAnimationFrame;
  testWindow.cancelAnimationFrame = (() => undefined) as typeof testWindow.cancelAnimationFrame;

  Object.defineProperty(testWindow.document, "readyState", {
    configurable: true,
    get: () => "complete",
  });

  return { window: testWindow };
}

// Reuse compiled code only. Each window still runs it in its own context.
const scripts = new Map<string, vm.Script>();

export function loadModules(window: TestWindow, modulePaths: readonly string[]): void {
  const context = vm.createContext(window as unknown as vm.Context);
  for (const modulePath of modulePaths) {
    const sourcePath = path.join(repoRoot, modulePath);
    let script = scripts.get(sourcePath);
    if (!script) {
      const source = fs.readFileSync(sourcePath, "utf8");
      const transpiled = ts.transpileModule(source, {
        compilerOptions: {
          target: ts.ScriptTarget.ES2020,
          module: ts.ModuleKind.None,
        },
        fileName: sourcePath,
      }).outputText;
      script = new vm.Script(transpiled, { filename: sourcePath });
      scripts.set(sourcePath, script);
    }
    script.runInContext(context);
  }
}

export function requireValue<T>(value: T | undefined, message = "Expected value"): T {
  if (value === undefined) {
    throw new Error(message);
  }

  return value;
}

export function requireElement<T extends Element>(
  value: T | null,
  message = "Expected element",
): T {
  if (value === null) {
    throw new Error(message);
  }

  return value;
}

const manifest = JSON.parse(
  fs.readFileSync(path.join(repoRoot, "src/manifest.base.json"), "utf8"),
) as {
  content_scripts: ReadonlyArray<{ matches: readonly string[]; js?: readonly string[] }>;
};
const inquireModules = manifest.content_scripts
  .filter((entry) => entry.matches.some((pattern) => pattern.endsWith("/INQUIRE*")))
  .flatMap((entry) => entry.js ?? [])
  .map((file) => {
    if (file === "shared/design-tokens.js") {
      return ".build/design/tokens.js";
    }
    if (file === "shared/ui/library.js") {
      return ".build/design/ui.js";
    }
    return `src/${file.replace(/\.js$/u, ".ts")}`;
  });

export const sharedModulePaths = inquireModules.filter(
  (file) =>
    !file.startsWith("src/") || (file.startsWith("src/shared/") && !file.endsWith("/decaptcha.ts")),
);
export const menuModulePaths = [
  ...sharedModulePaths,
  ...inquireModules.filter(
    (file) => file.startsWith("src/menu/") && !file.endsWith("/bootstrap.ts"),
  ),
];
export const loginModulePaths = [
  ...sharedModulePaths,
  ...inquireModules.filter(
    (file) =>
      file.startsWith("src/login/") &&
      !file.includes("/decaptcha") &&
      !file.endsWith("/bootstrap.ts"),
  ),
];

export const workLogLocaleModulePaths = ["src/work-log/labels.ts", "src/work-log/locale.ts"];

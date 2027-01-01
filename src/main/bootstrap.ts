(function bootstrapCcxpLite() {
  const namespace = globalThis.CCXP_LITE ?? {};
  if (!namespace.uiLoading || !namespace.uiLegacyStyle) {
    return;
  }
  const { ensureLoadingSprite, releaseLoadingSprite } = namespace.uiLoading;
  const { ensureMobileViewport, isLegacyMainDocument, isNativeSurface, prepareLegacySurface } =
    namespace.uiLegacyStyle;
  const { shared } = namespace;
  const { sidebar } = namespace;
  const { login } = namespace;
  const identification = login ?? namespace.loginLocale;
  if (!shared || !identification) {
    return;
  }
  const sharedLib = shared;

  const { TOKENS, isDocumentComplete, trackPageView } = sharedLib;
  const { isSupportedInquirePath, isLoginPage } = identification;
  const RETRY_LIMIT = 40;
  const RETRY_DELAY_MS = 250;
  const FRAMESET_ROWS = "0,*";
  const LOADING_SPRITE_TIMEOUT_MS = 8000;
  const SIDEBAR_VARIANT_STORAGE_KEY = "ccxp-lite-sidebar-variant";
  const SIDEBAR_VARIANT_DATASET_KEY = "ccxpLiteSidebarVariant";
  const LAB_SCROLLBAR_INLINE_COMPENSATION_CSS_VAR = "--ccxp-lite-lab-scrollbar-inline-compensation";
  let attempts = 0;
  const initialLogin = isLoginPage(document);
  trackPageView?.(document, {
    page_surface: initialLogin ? "login" : "inquire",
    sidebar_variant: initialLogin ? undefined : readSidebarVariant(),
  });
  const loadingState = initializeLoadingSprite(document);
  sharedLib.addCleanupTask(() => {
    finishLoading();
    // Clear frame markers so the new version can re-attach.
    const frames = findFrames();
    for (const frame of [frames.nav, frames.main, frames.top]) {
      if (frame) {
        delete frame.dataset.ccxpLiteListenerAttached;
      }
    }
  });
  // Scripts and noframes fallbacks do not occupy a row or column.
  function hasFramePair(parent: Element, first: Element, second: Element) {
    const slots = [...parent.children].filter((child) => child.matches("frame, frameset"));
    return slots.length === 2 && slots[0] === first && slots[1] === second;
  }

  function attachAndApply() {
    if (isNativeSurface(document)) {
      finishLoading();
      return;
    }
    const loginSurface = isLoginPage(document);
    if (loginSurface && login) {
      ensureMobileViewport(document);
      login.preloadCaptcha(document);
      login.simplifyLoginPage(document, {
        retry,
        onReady: finishLoading,
      });
      return;
    }
    const frames = findFrames();
    if (!frames.nav || !frames.main) {
      if (!isDocumentComplete(document)) {
        retry();
        return;
      }
      if (document.body instanceof HTMLBodyElement && !isSupportedInquirePath(document)) {
        simplifyMainDocument(document);
      }
      finishLoading();
      return;
    }
    if (!sidebar) {
      finishLoading();
      return;
    }
    const sidebarLib = sidebar;
    const navFrame = frames.nav;
    const mainFrame = frames.main;
    const columns = navFrame.parentElement;
    if (
      !columns ||
      !columns.matches("frameset[cols]") ||
      !hasFramePair(columns, navFrame, mainFrame)
    ) {
      finishLoading();
      return;
    }
    if (navFrame.dataset.ccxpLiteListenerAttached === "true") {
      return;
    }
    // Set the viewport before either frame initializes the shared navigation state.
    ensureMobileViewport(document);
    const rows = frames.top?.parentElement;
    const originalRows = rows?.getAttribute("rows") ?? undefined;
    const originalColumns = columns.getAttribute("cols");
    const resizable = [navFrame, mainFrame].filter((frame) => !frame.hasAttribute("noresize"));
    let applied = false;
    const syncShell = () => {
      const nav = navFrame.contentDocument;
      const header = frames.top?.contentDocument;
      if ((nav && !isDocumentComplete(nav)) || (header && !isDocumentComplete(header))) {
        return;
      }
      // Never collapse a new header or replace a native navigation surface.
      const legacyHeader = Boolean(
        (!frames.top && columns.parentElement?.matches("frameset[rows]") !== true) ||
        (rows === columns.parentElement &&
          rows &&
          frames.top &&
          hasFramePair(rows, frames.top, columns) &&
          header &&
          !isNativeSurface(header) &&
          header.querySelector(
            'table #idle, table[background$="ccxp_r1_c4.png"], table[background$="ccxp_r2.png"]',
          ) &&
          !header.querySelector("header, nav, main, [role=banner], [role=navigation]")),
      );
      const navBody = nav?.querySelector("body");
      const legacyNav =
        nav !== null && navBody !== null && navBody !== undefined && !isNativeSurface(nav);
      if (
        legacyHeader &&
        legacyNav &&
        (navBody.dataset.ccxpLiteSidebarApplied === "true" ||
          !nav.querySelector("nav, main, [role=navigation]"))
      ) {
        sidebarLib.simplifySidebar(navFrame, retry);
      }
      if (legacyNav && legacyHeader && navBody.dataset.ccxpLiteSidebarApplied === "true") {
        if (originalRows !== undefined) {
          rows?.setAttribute("rows", FRAMESET_ROWS);
        }
        applied = true;
      } else if (applied) {
        if (originalRows !== undefined) {
          rows?.setAttribute("rows", originalRows);
        }
        if (originalColumns !== null) {
          columns.setAttribute("cols", originalColumns);
        }
        for (const frame of resizable) {
          frame.removeAttribute("noresize");
        }
        applied = false;
      }
      if (applied || isDocumentComplete(document)) {
        finishLoading();
      }
    };
    attachFrameListener(navFrame, "nav", syncShell);
    if (frames.top) {
      attachFrameListener(frames.top, "top", syncShell);
    }
    attachFrameListener(mainFrame, "main", () => {
      simplifyMainFrame(mainFrame);
      syncShell();
    });
    document.defaultView?.addEventListener("load", syncShell, { once: true });
    sharedLib.addCleanupTask(() => {
      document.defaultView?.removeEventListener("load", syncShell);
    });
    syncShell();
    simplifyMainFrame(mainFrame);
  }

  function initializeLoadingSprite(targetDocument: Document) {
    const isFramesetPage = /\/ccxp\/inquire\/select_entry\.php\/?$/i.test(
      targetDocument.location.pathname,
    );
    if (!isSupportedInquirePath(targetDocument) && !isFramesetPage) {
      return undefined;
    }
    ensureLoadingSprite(targetDocument);
    return {
      timerId: globalThis.setTimeout(finishLoading, LOADING_SPRITE_TIMEOUT_MS, undefined),
      released: false,
    };
  }

  function finishLoading() {
    if (!loadingState || loadingState.released) {
      return;
    }
    globalThis.clearTimeout(loadingState.timerId);
    loadingState.released = true;
    releaseLoadingSprite(document);
  }

  function findFrames() {
    const frameCandidates = [...document.querySelectorAll<HTMLIFrameElement>("frame")];
    const top = frameCandidates.find((frame) => {
      const src = (frame.getAttribute("src") ?? "").toLowerCase();
      const name = (frame.getAttribute("name") ?? "").toLowerCase();
      return /(?:^|\/)top(?:_eng)?\.(?:php|html)(?:[#?]|$)/i.test(src) || name === "top";
    });

    const main = frameCandidates.find((frame) => {
      const name = (frame.getAttribute("name") ?? "").toLowerCase();
      return name === "main";
    });
    const navByName = frameCandidates.find((frame) => {
      const name = (frame.getAttribute("name") ?? "").toLowerCase();
      return name === "nav" || name === "menu" || name === "left" || name === "list";
    });
    const nav =
      navByName ??
      frameCandidates.find((frame) =>
        /(?:^|\/)in_inq_\w+\.(?:php|html)(?:[#?]|$)/i.test(frame.getAttribute("src") ?? ""),
      );
    return { top, nav, main };
  }

  function attachFrameListener(
    frame: HTMLIFrameElement,
    scope: "main" | "nav" | "top",
    callback: () => void,
  ) {
    if (frame.dataset.ccxpLiteListenerAttached === "true") {
      return;
    }
    const { dataset } = frame;
    dataset.ccxpLiteListenerAttached = "true";
    // Legacy pages can replace the document root without navigating the frame.
    const observer = new MutationObserver(() => {
      const doc = frame.contentDocument;
      if (!doc?.documentElement || doc.readyState === "loading") {
        return;
      }
      observeDocument();
      if (doc.documentElement.dataset.ccxpLiteScope !== scope && sharedLib.ensureContextValid()) {
        callback();
      }
    });
    function observeDocument() {
      observer.disconnect();
      const doc = frame.contentDocument;
      if (!doc?.documentElement) {
        return;
      }
      observer.observe(doc, { childList: true });
      observer.observe(doc.documentElement, { attributeFilter: ["data-ccxp-lite-scope"] });
    }
    const loaded = () => {
      observeDocument();
      if (sharedLib.ensureContextValid()) {
        callback();
      }
    };
    frame.addEventListener("load", loaded);
    observeDocument();
    sharedLib.addCleanupTask(() => {
      observer.disconnect();
      frame.removeEventListener("load", loaded);
    });
  }

  function retry() {
    if (attempts >= RETRY_LIMIT || !sharedLib.ensureContextValid()) {
      return;
    }
    attempts++;
    globalThis.setTimeout(attachAndApply, RETRY_DELAY_MS, undefined);
  }

  function readSidebarVariant() {
    try {
      const storedValue = globalThis.localStorage.getItem(SIDEBAR_VARIANT_STORAGE_KEY);
      return storedValue === "layered" ? "layered" : "classic";
    } catch {
      return "classic";
    }
  }

  function simplifyMainFrame(mainFrame: HTMLIFrameElement | undefined) {
    const mainDocument = mainFrame?.contentDocument;
    if (!mainDocument) {
      return;
    }
    simplifyMainDocument(mainDocument);
  }

  function simplifyMainDocument(mainDocument: Document) {
    if (
      !isDocumentComplete(mainDocument) ||
      !isLegacyMainDocument(mainDocument) ||
      mainDocument.body.classList.contains(TOKENS.mainClass)
    ) {
      return;
    }
    if (mainDocument === document) {
      ensureMobileViewport(mainDocument);
    }
    namespace.simplifyServiceNotices?.(mainDocument, () => findFrames().nav, readSidebarVariant);
    prepareLegacySurface(mainDocument, "main");
    const mainBody = mainDocument.body;
    const mainDocumentElement = mainDocument.documentElement;
    mainBody.classList.add(TOKENS.mainClass);
    mainBody.style.setProperty("background-image", "none", "important");
    mainBody.style.setProperty("background-color", "var(--ccxp-lite-bg)", "important");
    const { sidebarState } = globalThis.CCXP_LITE ?? {};
    if (sidebarState) {
      const state = sidebarState.getSidebarUiState(mainDocument);
      mainDocumentElement.dataset[SIDEBAR_VARIANT_DATASET_KEY] = state.sidebarVariant;
      mainBody.dataset[SIDEBAR_VARIANT_DATASET_KEY] = state.sidebarVariant;
      syncMainFrameLabScrollbarCompensation(mainDocument, state.sidebarVariant);
    }
  }

  function syncMainFrameLabScrollbarCompensation(mainDocument: Document, sidebarVariant: string) {
    if (sidebarVariant !== "classic") {
      mainDocument.body.style.setProperty(LAB_SCROLLBAR_INLINE_COMPENSATION_CSS_VAR, "0px");
      return;
    }
    const view = mainDocument.defaultView;
    if (!view) {
      mainDocument.body.style.setProperty(LAB_SCROLLBAR_INLINE_COMPENSATION_CSS_VAR, "0px");
      return;
    }
    const scrollbarWidth = Math.max(0, view.innerWidth - mainDocument.documentElement.clientWidth);
    mainDocument.body.style.setProperty(
      LAB_SCROLLBAR_INLINE_COMPENSATION_CSS_VAR,
      `${-scrollbarWidth}px`,
    );
  }
  attachAndApply();
})();

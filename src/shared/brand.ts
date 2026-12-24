(function registerCcxpLiteSharedBrand(globalScope: typeof globalThis) {
  const runtimeScope = globalScope;
  const namespace = runtimeScope.CCXP_LITE ?? {};

  const { sharedConstants, sharedLocale } = namespace;
  if (!sharedConstants || !sharedLocale) {
    return;
  }

  const { ASSETS } = sharedConstants;
  const { getLocalizedStrings, resolveLocaleFromDocument } = sharedLocale;

  function createSupportLinks(targetDocument: Document): readonly HTMLAnchorElement[] {
    const english = resolveLocaleFromDocument(targetDocument) === "en";
    return [
      ["ccxpLite", "https://github.com/sago-cream/ccxp-lite"],
      [
        english ? "Report an issue" : "\u554F\u984C\u56DE\u5831",
        "https://docs.google.com/forms/d/e/1FAIpQLSeVG1MazLdDLtuTnYjWoathrmsERmYPgiPrUNgLyBMJ3vvrxA/viewform",
      ],
    ].map(([label, href]) => {
      const link = targetDocument.createElement("a");
      link.textContent = label;
      link.href = href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      return link;
    });
  }

  function createBrandImage(
    targetDocument: Document,
    className: string,
    assetPath = ASSETS.brandLogoPath,
  ) {
    const runtime = namespace.sharedDom?.getRuntimeSafely();
    const image = targetDocument.createElement("img");
    image.className = className;
    image.alt = getLocalizedStrings(resolveLocaleFromDocument(targetDocument)).sidebarTitle;

    if (runtime) {
      image.src = runtime.getURL(assetPath);
    }

    return image;
  }

  function createBrandCopy(
    targetDocument: Document,
    containerClassName: string,
    titleClassName: string,
    title: string,
  ) {
    const copy = targetDocument.createElement("div");
    copy.className = containerClassName;

    const titleNode = targetDocument.createElement("div");
    titleNode.className = titleClassName;

    titleNode.textContent = title;

    copy.append(titleNode);
    return copy;
  }

  namespace.sharedBrand = {
    createSupportLinks,
    createBrandImage,
    createBrandCopy,
  };
})(globalThis);

(function registerLoginLinks(globalScope: typeof globalThis) {
  const namespace = globalScope.CCXP_LITE;
  if (!namespace?.shared || !namespace.uiIcons) {
    return;
  }
  const { getLocalizedStrings } = namespace.shared;
  const { createLandingExternalLinkIcon } = namespace.uiIcons;

  function isCannotLoginLabel(label: string | undefined) {
    const normalized = (label ?? "").replaceAll(/\s+/g, "").toLowerCase();
    return (
      normalized.includes("\u7121\u6CD5\u767B\u5165") ||
      normalized.includes("\u65E0\u6CD5\u767B\u5165") ||
      normalized.includes("cannotlogin") ||
      normalized.includes("can'tlogin") ||
      normalized.includes("cantlogin")
    );
  }

  function buildLoginHelperLink(
    targetDocument: Document,
    sourceAnchor: HTMLAnchorElement | undefined,
    strings: Readonly<Record<string, string>> = getLocalizedStrings("zh"),
  ) {
    if (!sourceAnchor) {
      return undefined;
    }
    const anchor = targetDocument.createElement("a");
    anchor.className = "ccxp-lite-login-helper-link";
    anchor.href = sourceAnchor.href;
    anchor.target = sourceAnchor.target === "" ? "_blank" : sourceAnchor.target;
    anchor.rel = "noopener noreferrer";
    copyLegacyAnchorHandlers(sourceAnchor, anchor);
    const label = targetDocument.createElement("span");
    label.textContent = `${strings.loginRecoveryHelp}?`;
    anchor.append(label);
    anchor.append(createLandingExternalLinkIcon(targetDocument));
    return anchor;
  }

  function normalizeSupportLabel(label: string | undefined) {
    return (label ?? "")
      .replaceAll(/[<>\uFF1C\uFF1E]+/g, " ")
      .replaceAll(/\s+/g, " ")
      .trim();
  }

  function buildHeaderUtilityLinks(
    targetDocument: Document,
    utilityLinksTable: Element | undefined,
    excludedAnchor: HTMLAnchorElement | undefined,
    serviceLinkNode: Element | undefined,
    strings: Readonly<Record<string, string>> = getLocalizedStrings("zh"),
  ) {
    const excludedHref = excludedAnchor ? (excludedAnchor.getAttribute("href") ?? "") : "";
    const anchors = utilityLinksTable
      ? [...utilityLinksTable.querySelectorAll<HTMLAnchorElement>("a[href]")]
          .filter((anchor) => anchor !== excludedAnchor)
          .filter((anchor) => {
            const href = anchor.getAttribute("href") ?? "";
            return (
              href !== "" &&
              href !== excludedHref &&
              !href.toLowerCase().includes("inquire_cpr.html")
            );
          })
          .filter((anchor) => anchor.textContent.trim() !== "")
      : [];
    const serviceAnchorSource =
      serviceLinkNode?.matches("a[href]") === true
        ? (serviceLinkNode as HTMLAnchorElement)
        : serviceLinkNode?.querySelector<HTMLAnchorElement>("a[href]");
    if (
      serviceAnchorSource &&
      anchors.every((anchor) => anchor.href !== serviceAnchorSource.href)
    ) {
      anchors.push(serviceAnchorSource);
    }
    if (anchors.length === 0) {
      return undefined;
    }
    const nav = targetDocument.createElement("nav");
    nav.className = "ccxp-lite-landing-utility";
    nav.setAttribute("aria-label", strings.externalLinksLabel);
    for (const [_, sourceAnchor] of anchors.entries()) {
      const anchor = targetDocument.createElement("a");
      anchor.href = sourceAnchor.href;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.className = "ccxp-lite-landing-utility-link";
      copyLegacyAnchorHandlers(sourceAnchor, anchor);
      anchor.textContent = normalizeSupportLabel(sourceAnchor.textContent);
      anchor.append(createLandingExternalLinkIcon(targetDocument));
      nav.append(anchor);
    }
    return nav;
  }

  function copyLegacyAnchorHandlers(
    sourceAnchor: HTMLAnchorElement | undefined,
    targetAnchor: HTMLAnchorElement | undefined,
  ) {
    if (!sourceAnchor || !targetAnchor) {
      return;
    }
    for (const name of [
      "onclick",
      "onmousedown",
      "onmouseup",
      "onmouseover",
      "onmouseout",
      "onmouseenter",
      "onmouseleave",
      "onkeydown",
      "onkeyup",
    ]) {
      const value = sourceAnchor.getAttribute(name);
      if (value !== null && value !== "") {
        targetAnchor.setAttribute(name, value);
      }
    }
  }
  namespace.loginLinks = {
    isCannotLoginLabel,
    buildLoginHelperLink,
    buildHeaderUtilityLinks,
  };
})(globalThis);

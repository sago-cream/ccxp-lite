(function registerLegacyTree() {
  globalThis.CCXP_LITE ??= {};
  function isArray<T>(value: unknown): value is T[] {
    const prototype =
      value !== null && typeof value === "object"
        ? (Reflect.getPrototypeOf(value) as { constructor?: { name?: string } } | undefined)
        : undefined;
    return (
      value !== null &&
      typeof value === "object" &&
      prototype !== undefined &&
      prototype.constructor?.name === "Array"
    );
  }

  function isLinkKeySubset(
    candidateLinkKeys: ReadonlySet<string>,
    referenceLinkKeys: ReadonlySet<string>,
  ) {
    if (candidateLinkKeys.size === 0 || candidateLinkKeys.size > referenceLinkKeys.size) {
      return false;
    }
    for (const linkKey of candidateLinkKeys) {
      if (!referenceLinkKeys.has(linkKey)) {
        return false;
      }
    }
    return true;
  }

  function normalizeSidebarLabel(label: string | undefined): string {
    return (label ?? "")
      .replaceAll(/([\u4E00-\u9FFF])([\dA-Za-z])/g, "$1 $2")
      .replaceAll(/([\dA-Za-z])([\u4E00-\u9FFF])/g, "$1 $2")
      .replaceAll(/[()\uFF08\uFF09]/g, " ")
      .replaceAll(/[&,]/g, " ")
      .replaceAll("/", " ")
      .replaceAll(/\s+/g, " ")
      .trim();
  }

  function parseLegacyLink(rawLink: string): {
    href: string;
    target: string;
  } {
    const hrefMatch = /^'([^']+)'/.exec(rawLink);
    const targetMatch = /target="?([^\s"]+)"?/i.exec(rawLink);
    return {
      href: hrefMatch ? hrefMatch[1] : "",
      target: targetMatch ? targetMatch[1] : "main",
    };
  }

  function toPlainText(rawHtml: unknown, navDocument: Document) {
    if (rawHtml === null || rawHtml === undefined || rawHtml === "") {
      return "";
    }
    const extractedVisibleText = extractLegacyVisibleText(rawHtml);
    if (extractedVisibleText !== "") {
      return extractedVisibleText;
    }
    const sanitizedHtml = (typeof rawHtml === "string" ? rawHtml : "")
      .replaceAll(/onclick='[^']*'/gi, "")
      .replaceAll(String.raw`\"`, "&quot;")
      .replaceAll(String.raw`\'`, "&#39;")
      .replaceAll(/<br\s*\/?>/gi, " ");
    const range = navDocument.createRange();
    range.selectNodeContents(navDocument.documentElement);
    const scratch = navDocument.createElement("div");
    scratch.append(range.createContextualFragment(sanitizedHtml));
    const { textContent } = scratch;
    return typeof textContent === "string" ? textContent.replaceAll(/\s+/g, " ").trim() : "";
  }

  function extractLegacyVisibleText(rawHtml: unknown) {
    return [
      ...String(rawHtml)
        .replaceAll(/<br\s*\/?>/gi, "\n")
        .matchAll(/>([^<>]+)/g),
    ]
      .map((match) => match[1].replaceAll(/\s+/g, " ").trim())
      .filter(Boolean)
      .join(" ")
      .trim();
  }

  function parseSidebarTree(navDocument: Document): CcxpLiteLegacySidebarFolderNode | undefined {
    const statements = [...navDocument.scripts]
      .map((script) => script.textContent)
      .join("\n")
      .split(";")
      .map((statement) => statement.trim())
      .filter(Boolean);
    const nodes = new Map<string, CcxpLiteLegacySidebarFolderNode>();
    const root: CcxpLiteLegacySidebarFolderNode = { desc: "", children: [] };
    nodes.set("foldersTree", root);
    const stringPattern = String.raw`"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'`;
    const rootRegex = new RegExp(
      String.raw`^foldersTree\s*=\s*gFld\s*\(\s*(${stringPattern})\s*,\s*(${stringPattern})\s*\)$`,
    );
    const folderRegex = new RegExp(
      String.raw`^(\w+)\s*=\s*insFld\s*\(\s*(\w+)\s*,\s*gFld\s*\(\s*(${stringPattern})\s*,\s*(${stringPattern})\s*\)\s*\)$`,
    );
    const docRegex = new RegExp(
      String.raw`^insDoc\s*\(\s*(\w+)\s*,\s*gLnk\s*\(\s*([^,]+?)\s*,\s*(${stringPattern})\s*,\s*(${stringPattern})\s*\)\s*\)$`,
    );
    for (const statement of statements) {
      const rootMatch = rootRegex.exec(statement);
      if (rootMatch) {
        root.desc = parseJsStringLiteral(rootMatch[1]);
        continue;
      }
      const folderMatch = folderRegex.exec(statement);
      if (folderMatch) {
        const [, variableName, parentName, descLiteral] = folderMatch;
        const folderNode = { desc: parseJsStringLiteral(descLiteral), children: [] };
        nodes.set(variableName, folderNode);
        const parentNode = nodes.get(parentName);
        if (parentNode) {
          parentNode.children.push(folderNode);
        }
        continue;
      }
      const docMatch = docRegex.exec(statement);
      if (docMatch) {
        const [, parentName, targetToken, descLiteral, hrefLiteral] = docMatch;
        const parentNode = nodes.get(parentName);
        if (!parentNode) {
          continue;
        }
        parentNode.children.push({
          desc: parseJsStringLiteral(descLiteral),
          link: buildLegacyLinkString(targetToken.trim(), parseJsStringLiteral(hrefLiteral)),
        });
      }
    }
    root.children.push(...collectRenderedLeafNodes(root, navDocument));
    return root.children.length > 0 ? canonicalizeLegacySidebarTree(root, navDocument) : undefined;
  }

  function canonicalizeLegacySidebarTree(
    root: CcxpLiteLegacySidebarFolderNode,
    navDocument: Document,
  ): CcxpLiteLegacySidebarFolderNode {
    return canonicalizeLegacyFolderNode(root, navDocument);
  }

  function canonicalizeLegacyFolderNode(
    folderNode: CcxpLiteLegacySidebarFolderNode,
    navDocument: Document,
  ): CcxpLiteLegacySidebarFolderNode {
    const normalizedChildren = folderNode.children.map((childNode) =>
      isLegacyFolderNode(childNode)
        ? canonicalizeLegacyFolderNode(childNode, navDocument)
        : childNode,
    );
    const siblingFolders = normalizedChildren.filter(
      (childNode): childNode is CcxpLiteLegacySidebarFolderNode => isLegacyFolderNode(childNode),
    );
    const siblingFolderLeafSets = siblingFolders.map((childNode) =>
      collectLegacyLeafCoverage(childNode, navDocument),
    );
    const canonicalChildren = normalizedChildren.filter((childNode) => {
      if (isLegacyFolderNode(childNode)) {
        const childLeafCoverage = collectLegacyLeafCoverage(childNode, navDocument);
        if (childLeafCoverage.keys.size === 0 && childLeafCoverage.labels.size === 0) {
          return false;
        }
        return !siblingFolders.some((candidateNode, candidateIndex) => {
          if (candidateNode === childNode) {
            return false;
          }
          const candidateCoverage = siblingFolderLeafSets[candidateIndex];
          const keysCovered = isLinkKeySubset(childLeafCoverage.keys, candidateCoverage.keys);
          const labelsCovered = isLinkKeySubset(childLeafCoverage.labels, candidateCoverage.labels);
          if (!keysCovered && !labelsCovered) {
            return false;
          }
          if (candidateCoverage.keys.size !== childLeafCoverage.keys.size) {
            return candidateCoverage.keys.size > childLeafCoverage.keys.size;
          }
          return (
            normalizeSidebarLabel(candidateNode.desc).length >
            normalizeSidebarLabel(childNode.desc).length
          );
        });
      }
      const docCoverage = collectLegacyDocCoverage(childNode, navDocument);
      return !siblingFolderLeafSets.some(
        (candidateCoverage) =>
          candidateCoverage.keys.has(docCoverage.key) ||
          candidateCoverage.labels.has(docCoverage.label),
      );
    });
    return {
      ...folderNode,
      children: canonicalChildren,
    };
  }

  function collectLegacyLeafCoverage(
    folderNode: Readonly<CcxpLiteLegacySidebarFolderNode>,
    navDocument: Document,
  ): {
    keys: ReadonlySet<string>;
    labels: ReadonlySet<string>;
  } {
    const keys = new Set<string>();
    const labels = new Set<string>();
    for (const childNode of folderNode.children) {
      if (isLegacyFolderNode(childNode)) {
        const nestedCoverage = collectLegacyLeafCoverage(childNode, navDocument);
        for (const key of nestedCoverage.keys) {
          keys.add(key);
        }
        for (const label of nestedCoverage.labels) {
          labels.add(label);
        }
        continue;
      }
      const { key, label } = collectLegacyDocCoverage(childNode, navDocument);
      if (key !== "") {
        keys.add(key);
      }
      if (label !== "") {
        labels.add(label);
      }
    }
    return { keys, labels };
  }

  function collectLegacyDocCoverage(
    childNode: Readonly<CcxpLiteLegacySidebarDocNode>,
    navDocument: Document,
  ): {
    key: string;
    label: string;
  } {
    if (typeof childNode.link !== "string") {
      return { key: "", label: "" };
    }
    const parsedLink = parseLegacyLink(childNode.link);
    const label = normalizeSidebarLabel(toPlainText(childNode.desc, navDocument));
    if (parsedLink.href === "" || label === "") {
      return { key: "", label };
    }
    const linkKey = createLegacyCoverageKey(parsedLink.href, parsedLink.target);
    return {
      key: linkKey,
      label,
    };
  }

  function isLegacyFolderNode(
    node: CcxpLiteLegacySidebarNode,
  ): node is CcxpLiteLegacySidebarFolderNode {
    return isArray((node as CcxpLiteLegacySidebarFolderNode).children);
  }

  function createLegacyCoverageKey(href: string, target: string) {
    return [href, target, "", ""].join("||");
  }

  function collectRenderedLeafNodes(
    root: Readonly<CcxpLiteLegacySidebarFolderNode>,
    navDocument: Document,
  ): readonly CcxpLiteLegacySidebarDocNode[] {
    const existingLeafKeys = new Set(collectExistingLeafKeys(root, navDocument));
    const renderedItemNodes = [...navDocument.querySelectorAll<HTMLDivElement>("div[id^='item']")];
    const renderedChildren: CcxpLiteLegacySidebarDocNode[] = [];
    for (const itemNode of renderedItemNodes) {
      const renderedLeaf = parseRenderedLeafNode(itemNode);
      if (!renderedLeaf) {
        continue;
      }
      const leafKey = createRenderedLeafKey(renderedLeaf.href, renderedLeaf.label, navDocument);
      if (existingLeafKeys.has(leafKey)) {
        continue;
      }
      existingLeafKeys.add(leafKey);
      renderedChildren.push({
        desc: renderedLeaf.label,
        link: `'${renderedLeaf.href}' target="${renderedLeaf.target}"`,
      });
    }
    return renderedChildren;
  }

  function collectExistingLeafKeys(
    node: Readonly<CcxpLiteLegacySidebarFolderNode>,
    navDocument: Document,
  ): ReadonlySet<string> {
    const output = new Set<string>();
    for (const childNode of node.children) {
      if ("children" in childNode) {
        for (const key of collectExistingLeafKeys(childNode, navDocument)) {
          output.add(key);
        }
        continue;
      }
      if (typeof childNode.link !== "string") {
        continue;
      }
      const parsedLink = parseLegacyLink(childNode.link);
      const label = toPlainText(childNode.desc, navDocument);
      if (parsedLink.href === "" || label === "") {
        continue;
      }
      output.add(createRenderedLeafKey(parsedLink.href, label, navDocument));
    }
    return output;
  }

  function parseRenderedLeafNode(itemNode: HTMLDivElement) {
    const candidateAnchors = [...itemNode.querySelectorAll<HTMLAnchorElement>("a[href]")];
    const leafAnchor = candidateAnchors.findLast((anchor) => {
      const href = anchor.getAttribute("href") ?? "";
      return href !== "" && !/^javascript:/i.test(href);
    });
    if (!leafAnchor) {
      return undefined;
    }
    const href = leafAnchor.getAttribute("href") ?? "";
    const anchorText = leafAnchor.textContent;
    const itemText = itemNode.textContent;
    const labelSource = anchorText === "" ? itemText : anchorText;
    const label = normalizeRenderedLeafLabel(labelSource);
    if (href === "" || label === "") {
      return undefined;
    }
    const rawTarget = (leafAnchor.getAttribute("target") ?? "main").trim().toLowerCase();
    const target = rawTarget === "" ? "main" : rawTarget;
    return { href, label, target };
  }

  function normalizeRenderedLeafLabel(text: string) {
    return text.replaceAll(/\s+/g, " ").trim();
  }

  function createRenderedLeafKey(href: string, label: string, navDocument: Document) {
    return `${normalizeRenderedLeafHref(href, navDocument)}::${normalizeRenderedLeafLabel(label)}`;
  }

  function normalizeRenderedLeafHref(href: string, navDocument: Document) {
    try {
      const url = new URL(href, navDocument.location.href);
      return `${url.pathname}${url.search}`;
    } catch {
      return href.trim();
    }
  }

  function parseJsStringLiteral(literal: string): string {
    const quote = literal[0];
    const inner = literal.slice(1, -1);
    if (quote === '"') {
      return JSON.parse(literal) as string;
    }
    return inner
      .replaceAll("\\\\", "\\")
      .replaceAll(String.raw`\'`, "'")
      .replaceAll(String.raw`\"`, '"')
      .replaceAll(String.raw`\n`, "\n")
      .replaceAll(String.raw`\r`, "\r")
      .replaceAll(String.raw`\t`, "\t");
  }

  function buildLegacyLinkString(targetToken: string, href: string) {
    return `'${href}' target="${targetToken === "1" ? "_blank" : "main"}"`;
  }
  globalThis.CCXP_LITE.legacyTree = {
    parseSidebarTree,
    isLinkKeySubset,
    normalizeSidebarLabel,
    parseLegacyLink,
    toPlainText,
  };
})();

(function registerCcxpLiteSidebarFavorites(globalScope: typeof globalThis) {
  const runtimeScope = globalScope;
  const namespace = runtimeScope.CCXP_LITE ?? {};
  if (!namespace.createFavoriteStorage) {
    return;
  }
  const {
    favoriteState,
    writeFavoriteIds,
    FAVORITES_STORAGE_SCOPE_PATH,
    FAVORITES_STORAGE_KEY,
    areFavoritesLoaded,
    initializeFavorites,
  } = namespace.createFavoriteStorage(normalizeFavoriteStorageValue);
  function collectFavoriteLinks(
    item: CcxpLiteSidebarTreeNode | undefined,
  ): readonly CcxpLiteSidebarLinkItem[] {
    if (!item) {
      return [];
    }
    if (item.kind === "link") {
      return isFavoriteLink(item.linkItem) ? [item.linkItem] : [];
    }
    const favoriteLinks: CcxpLiteSidebarLinkItem[] = [];
    const links =
      item.kind === "block"
        ? item.links
        : [...(item.links ?? []), ...item.blocks.flatMap((block) => block.links)];
    for (const linkItem of links) {
      if (isFavoriteLink(linkItem)) {
        favoriteLinks.push(linkItem);
      }
    }
    return favoriteLinks;
  }

  function collectFavoriteBlocks(
    item: CcxpLiteSidebarTreeNode | undefined,
  ): readonly CcxpLiteSidebarBlock[] {
    if (!item) {
      return [];
    }
    if (item.kind === "block") {
      return isFavoriteBlock(item) ? [item] : [];
    }
    if (item.kind === "category") {
      return item.blocks.filter((block) => isFavoriteBlock(block));
    }
    return [];
  }

  function dedupeLinkItems(
    linkItems: readonly CcxpLiteSidebarLinkItem[],
  ): readonly CcxpLiteSidebarLinkItem[] {
    const seen = new Set();
    return linkItems.filter((linkItem) => {
      if (seen.has(linkItem.id)) {
        return false;
      }
      seen.add(linkItem.id);
      return true;
    });
  }

  const categoryCache = new WeakMap<
    readonly CcxpLiteSidebarCategoryNode[],
    {
      ids: ReadonlySet<string>;
      favorite: CcxpLiteSidebarCategoryNode;
      strings: Readonly<Record<string, string>>;
    }
  >();
  function buildFavoriteCategory(
    categories: readonly CcxpLiteSidebarCategoryNode[],
    strings: Readonly<Record<string, string>>,
  ): CcxpLiteSidebarCategoryNode {
    // Storage updates and toggles replace the ID set, invalidating the cached view.
    const cached = categoryCache.get(categories);
    if (cached?.ids === favoriteState.ids && cached.strings === strings) {
      return cached.favorite;
    }
    const favoriteLinks = dedupeLinkItems(
      categories.flatMap((category) => collectFavoriteLinks(category)),
    );
    const favoriteBlocks = dedupeBlockItems(
      categories.flatMap((category) => collectFavoriteBlocks(category)),
    );
    const favorite: CcxpLiteSidebarCategoryNode = {
      id: "category-favorites",
      label:
        strings.sidebarCategoryFavorites === ""
          ? "\u5E38\u7528\u529F\u80FD"
          : strings.sidebarCategoryFavorites,
      icon: "star",
      blocks: favoriteBlocks,
      links: favoriteLinks,
      emptyMessage:
        strings.sidebarFavoritesEmpty === ""
          ? "Press star at any function to save it here"
          : strings.sidebarFavoritesEmpty,
      kind: "category",
    };
    categoryCache.set(categories, { ids: favoriteState.ids, strings, favorite });
    return favorite;
  }

  function dedupeBlockItems(
    blocks: readonly CcxpLiteSidebarBlock[],
  ): readonly CcxpLiteSidebarBlock[] {
    const seen = new Set<string>();
    return blocks.filter((block) => {
      const dedupeKey = block.favoriteId ?? block.id;
      if (seen.has(dedupeKey)) {
        return false;
      }
      seen.add(dedupeKey);
      return true;
    });
  }

  function createLinkId(linkItem: Partial<CcxpLiteSidebarLinkItem>) {
    const clickSignature = createFavoriteClickSignature(linkItem.clickLinkArgs);
    return [
      "v3",
      normalizeFavoriteText(linkItem.label),
      normalizeFavoriteUrl(linkItem.href),
      normalizeFavoriteText(linkItem.target),
      clickSignature,
    ].join("||");
  }

  function createBlockId(blockItem: Partial<CcxpLiteSidebarBlock>) {
    return [
      "v4",
      normalizeFavoritePathSignature(blockItem.pathSegments),
      normalizeFavoriteText(blockItem.label),
      normalizeFavoriteText(blockItem.parentCategoryId),
      "",
    ].join("||");
  }

  function createLegacyLinkId(linkItem: Partial<CcxpLiteSidebarLinkItem>) {
    const clickSignature = createFavoriteClickSignature(linkItem.clickLinkArgs);
    return [
      normalizeFavoriteText(linkItem.label),
      normalizeFavoriteUrl(linkItem.href),
      normalizeFavoriteText(linkItem.target),
      clickSignature,
    ].join("||");
  }

  function normalizeFavoriteStorageValue(value: unknown) {
    if (typeof value !== "string") {
      return "";
    }
    const parts = value.split("||");
    if (parts.length === 4) {
      return createLegacyLinkId({
        label: parts[0],
        href: parts[1],
        target: parts[2],
        clickLinkArgs: parseFavoriteClickSignature(parts[3]),
      });
    }
    if (parts.length === 5 && parts[0] === "v3") {
      return createLinkId({
        label: parts[1],
        href: parts[2],
        target: parts[3],
        clickLinkArgs: parseFavoriteClickSignature(parts[4]),
      });
    }
    if (parts.length === 5 && parts[0] === "v4") {
      return createBlockId({
        pathSegments: parseFavoritePathSignature(parts[1]),
        label: parts[2],
        parentCategoryId: parts[3],
      });
    }
    if (parts.length !== 5 || parts[0] !== "v2") {
      return normalizeFavoriteText(value);
    }
    return createLinkId({
      label: parts[2],
      target: parts[3],
      clickLinkArgs: parseFavoriteClickSignature(parts[4]),
    });
  }

  function parseFavoritePathSignature(signature: unknown): readonly string[] {
    return normalizeFavoriteText(signature).split(">").map(normalizeFavoriteText).filter(Boolean);
  }

  function parseFavoriteClickSignature(signature: unknown): CcxpLiteClickLinkArgs | undefined {
    const normalizedSignature = normalizeFavoriteText(signature);
    if (normalizedSignature === "") {
      return undefined;
    }
    const separatorIndex = normalizedSignature.indexOf("::");
    if (separatorIndex === -1) {
      return {
        name: normalizedSignature,
        url: "",
      };
    }
    return {
      name: normalizedSignature.slice(0, separatorIndex),
      url: normalizedSignature.slice(separatorIndex + 2),
    };
  }

  function normalizeFavoriteText(value: unknown) {
    const normalizedValue =
      typeof value === "string" || typeof value === "number" || typeof value === "boolean"
        ? String(value)
        : "";
    return normalizedValue.replaceAll(/\s+/g, " ").trim();
  }

  function buildFavoritePathSegments(
    parentPathSegments: readonly string[] | undefined,
    label: unknown,
    fallbackSegment?: string,
  ): readonly string[] {
    const normalizedParentSegments = normalizeFavoritePathSegments(parentPathSegments);
    const normalizedLabel = normalizeFavoriteText(label);
    if (normalizedLabel !== "") {
      return [...normalizedParentSegments, normalizedLabel];
    }
    if (fallbackSegment !== undefined && fallbackSegment !== "") {
      return [...normalizedParentSegments, fallbackSegment];
    }
    return normalizedParentSegments;
  }

  // Compatibility matches require equal labels. Replacing the ID set invalidates the index.
  const idsByLabel = new WeakMap<ReadonlySet<string>, Map<string, string[]>>();
  function favoriteCandidates(label: string): readonly string[] {
    const { ids } = favoriteState;
    if (ids.size === 0) {
      return [];
    }
    let index = idsByLabel.get(ids);
    if (!index) {
      index = new Map<string, string[]>();
      for (const id of ids) {
        const parsed = parseVersionedFavoriteId(id);
        if (parsed) {
          const bucket = index.get(parsed.label);
          if (bucket) {
            bucket.push(id);
          } else {
            index.set(parsed.label, [id]);
          }
        }
      }
      idsByLabel.set(ids, index);
    }
    return index.get(normalizeFavoriteText(label)) ?? [];
  }

  function isFavoriteLink(linkItem: CcxpLiteSidebarLinkItem | undefined) {
    if (!linkItem) {
      return false;
    }
    if (
      favoriteState.ids.has(linkItem.id) ||
      (linkItem.legacyId !== undefined && favoriteState.ids.has(linkItem.legacyId))
    ) {
      return true;
    }
    for (const id of favoriteCandidates(linkItem.label)) {
      if (isFavoriteIdMatch(linkItem, id)) {
        return true;
      }
    }
    return false;
  }

  function isFavoriteBlock(blockItem: CcxpLiteSidebarBlock | undefined) {
    if (!blockItem) {
      return false;
    }
    if (blockItem.favoriteId !== undefined && favoriteState.ids.has(blockItem.favoriteId)) {
      return true;
    }
    for (const id of favoriteCandidates(blockItem.label)) {
      if (isFavoriteBlockIdMatch(blockItem, id)) {
        return true;
      }
    }
    return false;
  }

  async function confirmFavoriteRemoval(
    item: CcxpLiteSidebarLinkItem | CcxpLiteSidebarBlock,
    confirm: () => Promise<boolean>,
  ) {
    function matches() {
      return "links" in item
        ? getMatchingFavoriteBlockIds(item, favoriteState.ids)
        : getMatchingFavoriteIds(item, favoriteState.ids);
    }
    const targets = matches();
    if (targets.length !== 1) {
      return false;
    }
    const [target] = targets;
    // Once removed, a new pin with the same ID needs its own confirmation.
    const pending = { valid: true };
    const unsubscribe = initializeFavorites(() => {
      if (!favoriteState.ids.has(target) || matches().length !== 1) {
        pending.valid = false;
      }
    });
    try {
      if (!(await confirm()) || !pending.valid) {
        return false;
      }
      const remaining = new Set(favoriteState.ids);
      if (!remaining.delete(target)) {
        return false;
      }
      writeFavoriteIds(remaining);
      return true;
    } finally {
      unsubscribe();
    }
  }

  function toggleFavoriteLink(linkItem: CcxpLiteSidebarLinkItem) {
    const favoriteIds = new Set(favoriteState.ids);
    const matchingIds = getMatchingFavoriteIds(linkItem, favoriteIds);
    if (matchingIds.length > 0) {
      for (const favoriteId of matchingIds) {
        favoriteIds.delete(favoriteId);
      }
    } else {
      favoriteIds.add(linkItem.id);
    }
    writeFavoriteIds(favoriteIds, (id) => isFavoriteIdMatch(linkItem, id));
  }

  function toggleFavoriteBlock(blockItem: CcxpLiteSidebarBlock) {
    const favoriteIds = new Set(favoriteState.ids);
    const matchingIds = getMatchingFavoriteBlockIds(blockItem, favoriteIds);
    if (matchingIds.length > 0) {
      for (const favoriteId of matchingIds) {
        favoriteIds.delete(favoriteId);
      }
    } else {
      favoriteIds.add(blockItem.favoriteId ?? blockItem.id);
    }
    writeFavoriteIds(favoriteIds, (id) => isFavoriteBlockIdMatch(blockItem, id));
  }

  function getMatchingFavoriteIds(
    linkItem: CcxpLiteSidebarLinkItem | undefined,
    favoriteIds: ReadonlySet<string>,
  ): readonly string[] {
    if (!linkItem) {
      return [];
    }
    return [...favoriteIds].filter((favoriteId) => isFavoriteIdMatch(linkItem, favoriteId));
  }

  function getMatchingFavoriteBlockIds(
    blockItem: CcxpLiteSidebarBlock | undefined,
    favoriteIds: ReadonlySet<string>,
  ): readonly string[] {
    if (!blockItem) {
      return [];
    }
    return [...favoriteIds].filter((favoriteId) => isFavoriteBlockIdMatch(blockItem, favoriteId));
  }

  function isFavoriteIdMatch(linkItem: CcxpLiteSidebarLinkItem, favoriteId: string) {
    if (favoriteId === linkItem.id || favoriteId === linkItem.legacyId) {
      return true;
    }
    const parsedFavoriteId = parseVersionedFavoriteId(favoriteId);
    if (!parsedFavoriteId) {
      return false;
    }
    if (parsedFavoriteId.version === "v3") {
      if (
        parsedFavoriteId.label !== normalizeFavoriteText(linkItem.label) ||
        parsedFavoriteId.target !== normalizeFavoriteText(linkItem.target)
      ) {
        return false;
      }
      const normalizedHref = normalizeFavoriteUrl(linkItem.href);
      const normalizedClickSignature = createFavoriteClickSignature(linkItem.clickLinkArgs);
      if (parsedFavoriteId.href !== "" && parsedFavoriteId.href === normalizedHref) {
        return true;
      }
      if (
        parsedFavoriteId.clickSignature !== "" &&
        parsedFavoriteId.clickSignature === normalizedClickSignature
      ) {
        return true;
      }
      return false;
    }
    if (parsedFavoriteId.version !== "v2") {
      return false;
    }
    if (
      parsedFavoriteId.label !== normalizeFavoriteText(linkItem.label) ||
      parsedFavoriteId.target !== normalizeFavoriteText(linkItem.target) ||
      parsedFavoriteId.clickSignature !== createFavoriteClickSignature(linkItem.clickLinkArgs)
    ) {
      return false;
    }
    const currentPathSegments = normalizeFavoritePathSegments(linkItem.pathSegments);
    if (parsedFavoriteId.pathSegments.length === 0 || currentPathSegments.length === 0) {
      return true;
    }
    return areFavoritePathSegmentsCompatible(parsedFavoriteId.pathSegments, currentPathSegments);
  }

  function isFavoriteBlockIdMatch(blockItem: CcxpLiteSidebarBlock, favoriteId: string) {
    if (favoriteId === blockItem.favoriteId) {
      return true;
    }
    const parsedFavoriteId = parseVersionedFavoriteId(favoriteId);
    if (parsedFavoriteId?.version !== "v4") {
      return false;
    }
    if (
      parsedFavoriteId.label !== normalizeFavoriteText(blockItem.label) ||
      parsedFavoriteId.parentCategoryId !== normalizeFavoriteText(blockItem.parentCategoryId)
    ) {
      return false;
    }
    const currentPathSegments = normalizeFavoritePathSegments(blockItem.pathSegments);
    if (parsedFavoriteId.pathSegments.length === 0 || currentPathSegments.length === 0) {
      return true;
    }
    return areFavoritePathSegmentsCompatible(parsedFavoriteId.pathSegments, currentPathSegments);
  }

  const parsedIds = new WeakMap<
    ReadonlySet<string>,
    Map<string, ReturnType<typeof decodeFavoriteId>>
  >();
  function parseVersionedFavoriteId(favoriteId: string) {
    const { ids } = favoriteState;
    let cache = parsedIds.get(ids);
    if (!cache) {
      cache = new Map();
      parsedIds.set(ids, cache);
    }
    if (!cache.has(favoriteId)) {
      cache.set(favoriteId, decodeFavoriteId(favoriteId));
    }
    return cache.get(favoriteId);
  }

  function decodeFavoriteId(favoriteId: string):
    | {
        version: "v2";
        pathSegments: readonly string[];
        label: string;
        target: string;
        clickSignature: string;
      }
    | {
        version: "v3";
        label: string;
        href: string;
        target: string;
        clickSignature: string;
      }
    | {
        version: "v4";
        pathSegments: readonly string[];
        label: string;
        parentCategoryId: string;
      }
    | undefined {
    const parts = favoriteId.split("||");
    if (parts.length !== 5) {
      return undefined;
    }
    if (parts[0] === "v3") {
      return {
        version: "v3",
        label: normalizeFavoriteText(parts[1]),
        href: normalizeFavoriteUrl(parts[2]),
        target: normalizeFavoriteText(parts[3]),
        clickSignature: normalizeFavoriteClickSignature(parts[4]),
      };
    }
    if (parts[0] === "v4") {
      return {
        version: "v4",
        pathSegments: parseFavoritePathSignature(parts[1]),
        label: normalizeFavoriteText(parts[2]),
        parentCategoryId: normalizeFavoriteText(parts[3]),
      };
    }
    if (parts[0] !== "v2") {
      return undefined;
    }
    return {
      version: "v2",
      pathSegments: parseFavoritePathSignature(parts[1]),
      label: normalizeFavoriteText(parts[2]),
      target: normalizeFavoriteText(parts[3]),
      clickSignature: normalizeFavoriteText(parts[4]),
    };
  }

  function areFavoritePathSegmentsCompatible(
    leftPathSegments: readonly string[],
    rightPathSegments: readonly string[],
  ) {
    if (leftPathSegments.length === rightPathSegments.length) {
      return leftPathSegments.every(
        (pathSegment, index) => pathSegment === rightPathSegments[index],
      );
    }
    return (
      isFavoritePathSubsequence(leftPathSegments, rightPathSegments) ||
      isFavoritePathSubsequence(rightPathSegments, leftPathSegments)
    );
  }

  function isFavoritePathSubsequence(
    candidatePathSegments: readonly string[],
    referencePathSegments: readonly string[],
  ) {
    if (candidatePathSegments.length > referencePathSegments.length) {
      return false;
    }
    let candidateIndex = 0;
    for (const pathSegment of referencePathSegments) {
      if (pathSegment === candidatePathSegments[candidateIndex]) {
        candidateIndex++;
        if (candidateIndex === candidatePathSegments.length) {
          return true;
        }
      }
    }
    return candidateIndex === candidatePathSegments.length;
  }

  function normalizeFavoritePathSegments(
    pathSegments: readonly string[] | undefined,
  ): readonly string[] {
    return (pathSegments ?? []).map(normalizeFavoriteText).filter(Boolean);
  }

  function createFavoriteClickSignature(clickLinkArgs: CcxpLiteClickLinkArgs | undefined) {
    return clickLinkArgs
      ? `${normalizeFavoriteText(clickLinkArgs.name)}::${normalizeFavoriteUrl(clickLinkArgs.url)}`
      : "";
  }

  function normalizeFavoriteClickSignature(signature: unknown) {
    return createFavoriteClickSignature(parseFavoriteClickSignature(signature));
  }

  function normalizeFavoritePathSignature(pathSegments: readonly string[] | undefined) {
    return normalizeFavoritePathSegments(pathSegments).join(">");
  }

  function normalizeFavoriteUrl(rawValue: string | undefined) {
    const value = (rawValue ?? "").trim();
    if (value === "") {
      return "";
    }
    try {
      const url = new URL(value, "https://www.ccxp.nthu.edu.tw/");
      const volatileParams = new Set([
        "_",
        "acixstore",
        "phpsessid",
        "session",
        "sid",
        "t",
        "token",
      ]);
      for (const [key] of url.searchParams.entries()) {
        if (volatileParams.has(key.toLowerCase())) {
          url.searchParams.delete(key);
        }
      }
      const sortedEntries = [...url.searchParams.entries()].toSorted(
        ([leftKey, leftValue], [rightKey, rightValue]) => {
          if (leftKey === rightKey) {
            return leftValue.localeCompare(rightValue);
          }
          return leftKey.localeCompare(rightKey);
        },
      );
      url.search = "";
      for (const [key, entryValue] of sortedEntries) {
        url.searchParams.append(key, entryValue);
      }
      const normalizedPath = url.pathname.replaceAll(/\/+/g, "/");
      const normalizedQuery = url.searchParams.toString();
      const normalizedHash = url.hash;
      const querySuffix = normalizedQuery === "" ? "" : `?${normalizedQuery}`;
      return `${normalizedPath}${querySuffix}${normalizedHash}`;
    } catch {
      return value
        .replaceAll(/([&?])(acixstore|sid|session|phpsessid|token|_|t)=[^#&]*/gi, "$1")
        .replace(/(?<![&?])[&?]+$/, "")
        .replaceAll(/[&?]{2,}/g, "&")
        .replace("?&", "?");
    }
  }

  namespace.sidebarFavorites = {
    FAVORITES_STORAGE_SCOPE_PATH,
    FAVORITES_STORAGE_KEY,
    areFavoritesLoaded,
    initializeFavorites,
    buildFavoriteCategory,
    createLinkId,
    createBlockId,
    createLegacyLinkId,
    buildFavoritePathSegments,
    isFavoriteLink,
    isFavoriteBlock,
    confirmFavoriteRemoval,
    toggleFavoriteLink,
    toggleFavoriteBlock,
  };
})(globalThis);

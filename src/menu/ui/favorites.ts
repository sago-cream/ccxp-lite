(function registerSidebarFavoriteControls(globalScope: typeof globalThis) {
  const namespace = globalScope.CCXP_LITE;
  if (!namespace?.uiButtons) {
    return;
  }
  const { createButton } = namespace.uiButtons;
  if (!namespace.sidebarFavorites || !namespace.uiIcons || !namespace.sidebarOverlays) {
    return;
  }
  const {
    confirmFavoriteRemoval,
    isFavoriteLink,
    toggleFavoriteLink,
    isFavoriteBlock,
    toggleFavoriteBlock,
  } = namespace.sidebarFavorites;
  const { createFavoriteStarIcon } = namespace.uiIcons;
  const { showRemovePinnedDialog } = namespace.sidebarOverlays;

  function createToggle(
    targetDocument: Document,
    item: CcxpLiteSidebarLinkItem | CcxpLiteSidebarBlock,
    strings: Readonly<Record<string, string>>,
    onFavoritesChange: () => void,
  ) {
    const isBlock = "links" in item;
    const active = isBlock ? isFavoriteBlock(item) : isFavoriteLink(item);
    const button = createFavoriteButton(targetDocument, item.label, active, strings, isBlock);
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (active) {
        confirmFavoriteRemoval(
          item,
          async () => await showRemovePinnedDialog(targetDocument, item.label, strings),
        ).then(
          (removed) => {
            if (removed) {
              onFavoritesChange();
            }
          },
          () => undefined,
        );
        return;
      }
      if (isBlock) {
        if (isFavoriteBlock(item)) {
          return;
        }
        toggleFavoriteBlock(item);
      } else {
        if (isFavoriteLink(item)) {
          return;
        }
        toggleFavoriteLink(item);
      }
      onFavoritesChange();
    });
    return button;
  }

  function createFavoriteButton(
    targetDocument: Document,
    label: string,
    active: boolean,
    strings: Readonly<Record<string, string>>,
    isBlock: boolean,
  ) {
    const button = createButton(targetDocument, {
      className: isBlock
        ? "ccxp-lite-favorite-toggle ccxp-lite-favorite-toggle-block"
        : "ccxp-lite-favorite-toggle",
    });
    if (isBlock) {
      button.dataset.ccxpLiteFavoriteState = active ? "all" : "none";
    }
    button.setAttribute("aria-pressed", active ? "true" : "false");
    button.setAttribute(
      "aria-label",
      `${active ? strings.sidebarRemoveFavorite : strings.sidebarAddFavorite}: ${label}`,
    );
    button.setAttribute(
      "title",
      active ? strings.sidebarRemoveFavorite : strings.sidebarAddFavorite,
    );
    button.append(createFavoriteStarIcon(targetDocument, active));
    return button;
  }
  namespace.sidebarFavoriteControls = {
    createFavoriteToggle: createToggle,
    createBlockFavoriteToggle: createToggle,
  };
})(globalThis);

(function registerFavoriteStorage() {
  const namespace = globalThis.CCXP_LITE ?? {};
  interface FavoriteStorageEnvelope {
    version: 1;
    updatedAt: number;
    ids: string[];
  }

  interface FavoriteStorageMessage {
    type: "ccxp-lite:favorites-get" | "ccxp-lite:favorites-set";
    key: string;
    value?: FavoriteStorageEnvelope;
    migration?: boolean;
    expectedIds?: readonly string[];
    migrationBaseline?: string;
  }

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

  function createFavoriteStorageEnvelope(
    favoriteIds: ReadonlySet<string>,
    updatedAt = Date.now(),
  ): FavoriteStorageEnvelope {
    return {
      version: 1,
      updatedAt,
      ids: [...favoriteIds],
    };
  }

  function isFavoriteStorageEnvelope(value: unknown): value is FavoriteStorageEnvelope {
    if (value === null || typeof value !== "object") {
      return false;
    }
    const candidate = value as Partial<FavoriteStorageEnvelope>;
    return candidate.version === 1 && isArray(candidate.ids);
  }

  function normalizeFavoriteUpdatedAt(value: unknown) {
    return typeof value === "number" && Number.isFinite(value) ? value : 0;
  }

  function pickPreferredFavoriteEnvelope(
    leftEnvelope: Readonly<FavoriteStorageEnvelope> | undefined,
    rightEnvelope: Readonly<FavoriteStorageEnvelope> | undefined,
  ) {
    if (!leftEnvelope) {
      return rightEnvelope;
    }
    if (!rightEnvelope) {
      return leftEnvelope;
    }
    return rightEnvelope.updatedAt > leftEnvelope.updatedAt ? rightEnvelope : leftEnvelope;
  }

  function getScopedFavoriteStorage() {
    const scopeWindow = getFavoriteScopeWindow();
    try {
      return scopeWindow.localStorage;
    } catch {
      return undefined;
    }
  }

  function getFavoriteScopeWindow() {
    try {
      return window.top ?? globalThis;
    } catch {
      return globalThis;
    }
  }

  namespace.createFavoriteStorage = (normalizeFavoriteStorageValue) => {
    const FAVORITES_STORAGE_SCOPE_PATH = "/ccxp/INQUIRE/select_entry.php";
    const FAVORITES_STORAGE_KEY = `ccxp-lite-sidebar-favorites::${FAVORITES_STORAGE_SCOPE_PATH}`;
    const LEGACY_FAVORITES_STORAGE_KEY = "ccxp-lite-sidebar-favorites";
    const favoriteState: {
      ids: Set<string>;
      hasLoaded: boolean;
      pendingLoad: Promise<void> | undefined;
    } = {
      ids: new Set<string>(),
      hasLoaded: false,
      pendingLoad: undefined,
    };
    const favoriteSubscribers = new Set<() => void>();
    let favoriteStorageSubscriptionBound = false;

    function areFavoritesLoaded() {
      return favoriteState.hasLoaded;
    }

    function initializeFavorites(onChange: () => void) {
      ensureFavoriteStorageSync();
      const unsubscribe = subscribeToFavoriteChanges(onChange);
      ensureFavoriteIdsLoaded(onChange);
      return unsubscribe;
    }

    function ensureFavoriteIdsLoaded(onReady?: () => void) {
      if (favoriteState.hasLoaded) {
        if (typeof onReady === "function") {
          onReady();
        }
        return;
      }
      if (favoriteState.pendingLoad !== undefined) {
        if (typeof onReady === "function") {
          favoriteState.pendingLoad.then(onReady, () => undefined);
        }
        return;
      }
      favoriteState.pendingLoad = readFavoritesFromStorage()
        .then((favoriteIds) => {
          // A storage event or local edit can finish initialization before the read.
          if (!favoriteState.hasLoaded) {
            favoriteState.ids = new Set(favoriteIds);
            favoriteState.hasLoaded = true;
          }
        })
        .catch(() => {
          favoriteState.hasLoaded = true;
        })
        .finally(() => {
          favoriteState.pendingLoad = undefined;
        });
      if (typeof onReady === "function") {
        favoriteState.pendingLoad.then(onReady, () => undefined);
      }
    }

    let migrationBaseline: string | undefined;
    let pendingEdit: Promise<void> | undefined;

    function writeFavoriteIds(
      favoriteIds: ReadonlySet<string>,
      matchesAddition?: (id: string) => boolean,
    ) {
      const previous = favoriteState.ids;
      const next = new Set(favoriteIds);
      favoriteState.ids = next;
      favoriteState.hasLoaded = true;
      const envelope = createFavoriteStorageEnvelope(next);
      if (!namespace.sharedDom?.getRuntimeSafely()?.sendMessage) {
        writeFavoriteEnvelopeToScopedStorage(envelope);
        notifyFavoriteSubscribers();
        return;
      }
      const removed = new Set([...previous].filter((id) => !next.has(id)));
      const added = [...next].filter((id) => !previous.has(id));

      function reconcile(saved: FavoriteStorageEnvelope) {
        if (favoriteState.ids !== next) {
          return;
        }
        writeFavoriteEnvelopeToScopedStorage(saved);
        const ids = new Set(saved.ids.map(normalizeFavoriteStorageValue).filter(Boolean));
        if (ids.size !== next.size || [...next].some((id) => !ids.has(id))) {
          favoriteState.ids = ids;
          notifyFavoriteSubscribers();
        }
      }

      // Retry only rejected snapshots. A lost acknowledgement never replays an edit.
      async function commit(
        expectedIds: readonly string[],
        value: FavoriteStorageEnvelope,
        retries: number,
      ) {
        const result = await sendFavoriteStorageMessage<{
          conflict?: FavoriteStorageEnvelope;
          failed?: boolean;
          saved?: FavoriteStorageEnvelope;
        }>({
          type: "ccxp-lite:favorites-set",
          key: FAVORITES_STORAGE_KEY,
          value,
          expectedIds,
          migrationBaseline,
        });
        const current = result?.conflict;
        if (!current) {
          if (result?.saved) {
            migrationBaseline = undefined;
          }
          const confirmed = result?.saved ?? (await readCanonicalFavoriteEnvelope());
          if (
            result?.failed === true &&
            migrationBaseline !== undefined &&
            favoriteState.ids === next
          ) {
            favoriteState.ids = previous;
            notifyFavoriteSubscribers();
            return;
          }
          if (confirmed) {
            reconcile(confirmed);
          } else if (favoriteState.ids === next) {
            favoriteState.ids = previous;
            notifyFavoriteSubscribers();
          }
          return;
        }
        if (retries === 0) {
          reconcile(current);
          return;
        }
        migrationBaseline = undefined;
        const ids = current.ids.filter((id) => !removed.has(normalizeFavoriteStorageValue(id)));
        for (const addition of added) {
          if (
            !ids.some(
              (id) => matchesAddition?.(normalizeFavoriteStorageValue(id)) ?? id === addition,
            )
          ) {
            ids.push(addition);
          }
        }
        await commit(
          current.ids,
          { ...current, ids, updatedAt: Math.max(current.updatedAt, value.updatedAt) },
          retries - 1,
        );
      }

      const start = async () => {
        await commit([...previous], envelope, 3);
      };
      const edit = pendingEdit ? pendingEdit.then(start) : start();
      const queued = edit
        .catch(() => undefined)
        .finally(() => {
          if (pendingEdit === queued) {
            pendingEdit = undefined;
          }
        });
      pendingEdit = queued;
      notifyFavoriteSubscribers();
    }

    async function migrateFavoriteEnvelope(
      favoriteEnvelope: Readonly<FavoriteStorageEnvelope>,
    ): Promise<ReadonlySet<string>> {
      const response = await sendFavoriteStorageMessage<{
        conflict?: FavoriteStorageEnvelope;
        migrationBaseline?: string;
      }>({
        type: "ccxp-lite:favorites-set",
        key: FAVORITES_STORAGE_KEY,
        value: favoriteEnvelope,
        migration: true,
      });
      if (areFavoritesLoaded()) {
        return favoriteState.ids;
      }
      migrationBaseline = response?.migrationBaseline;
      // A competing save can win the migration before its storage event arrives.
      const winner = readFavoriteEnvelopeFromStorageValue(response?.conflict);
      if (winner) {
        const scoped = readScopedFavoriteEnvelope();
        if (scoped && scoped.updatedAt > winner.updatedAt) {
          return new Set(scoped.ids);
        }
        writeFavoriteEnvelopeToScopedStorage(winner);
        return new Set(winner.ids);
      }
      return new Set(favoriteEnvelope.ids);
    }

    async function readFavoritesFromStorage(): Promise<ReadonlySet<string>> {
      const canonicalEnvelope = await readCanonicalFavoriteEnvelope();
      if (areFavoritesLoaded()) {
        return favoriteState.ids;
      }
      const scopedEnvelope = readScopedFavoriteEnvelope();
      const preferredEnvelope = pickPreferredFavoriteEnvelope(canonicalEnvelope, scopedEnvelope);
      if (preferredEnvelope) {
        if (
          canonicalEnvelope === undefined ||
          preferredEnvelope.updatedAt > canonicalEnvelope.updatedAt
        ) {
          return await migrateFavoriteEnvelope(preferredEnvelope);
        }
        if (
          scopedEnvelope === undefined ||
          preferredEnvelope.updatedAt > scopedEnvelope.updatedAt
        ) {
          writeFavoriteEnvelopeToScopedStorage(preferredEnvelope);
        }
        return new Set(preferredEnvelope.ids.map(normalizeFavoriteStorageValue).filter(Boolean));
      }
      const migratedFavorites = await migrateLegacyFavorites();
      if (areFavoritesLoaded()) {
        return favoriteState.ids;
      }
      const migratedEnvelope = createFavoriteStorageEnvelope(migratedFavorites, 0);
      writeFavoriteEnvelopeToScopedStorage(migratedEnvelope);
      return await migrateFavoriteEnvelope(migratedEnvelope);
    }

    async function readCanonicalFavoriteEnvelope(): Promise<FavoriteStorageEnvelope | undefined> {
      const storedValue = await sendFavoriteStorageMessage<unknown>({
        type: "ccxp-lite:favorites-get",
        key: FAVORITES_STORAGE_KEY,
      });
      return readFavoriteEnvelopeFromStorageValue(storedValue);
    }

    function readScopedFavoriteEnvelope(): FavoriteStorageEnvelope | undefined {
      const storage = getScopedFavoriteStorage();
      if (!storage) {
        return undefined;
      }
      try {
        return readFavoriteEnvelopeFromStorageValue(
          JSON.parse(storage.getItem(FAVORITES_STORAGE_KEY) ?? "null") as unknown,
        );
      } catch {
        return undefined;
      }
    }

    function writeFavoriteEnvelopeToScopedStorage(
      favoriteEnvelope: Readonly<FavoriteStorageEnvelope>,
    ) {
      const storage = getScopedFavoriteStorage();
      if (!storage) {
        return;
      }
      try {
        storage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(favoriteEnvelope));
      } catch {
        // Ignore scoped storage write failures and keep the in-memory state.
      }
    }

    async function migrateLegacyFavorites(): Promise<ReadonlySet<string>> {
      const scopedFavorites = readScopedFavoriteEnvelope()?.ids ?? [];
      const legacyExtensionFavorites = await readLegacyFavoritesFromExtensionStorage();
      return new Set<string>([...scopedFavorites, ...legacyExtensionFavorites]);
    }

    async function readLegacyFavoritesFromExtensionStorage(): Promise<ReadonlySet<string>> {
      return await new Promise((resolve) => {
        const runtime = namespace.sharedDom?.getRuntimeSafely();
        const storageApi = namespace.sharedDom?.getLocalStorageAreaSafely();
        if (!storageApi) {
          resolve(new Set());
          return;
        }
        (
          storageApi as {
            get: (
              keys: readonly string[],
              cb: (res: Readonly<Record<string, unknown>>) => void,
            ) => void;
          }
        ).get([LEGACY_FAVORITES_STORAGE_KEY], (result: Readonly<Record<string, unknown>>) => {
          if (runtime?.lastError) {
            resolve(new Set<string>());
            return;
          }
          resolve(readFavoriteIdsFromStorageValue(result[LEGACY_FAVORITES_STORAGE_KEY]));
        });
      });
    }

    function readFavoriteEnvelopeFromStorageValue(
      value: unknown,
    ): FavoriteStorageEnvelope | undefined {
      if (isFavoriteStorageEnvelope(value)) {
        return {
          version: 1,
          updatedAt: normalizeFavoriteUpdatedAt(value.updatedAt),
          ids: value.ids.map(normalizeFavoriteStorageValue).filter(Boolean),
        };
      }
      if (isArray(value)) {
        return {
          version: 1,
          updatedAt: 0,
          ids: value.map(normalizeFavoriteStorageValue).filter(Boolean),
        };
      }
      return undefined;
    }

    function readFavoriteIdsFromStorageValue(value: unknown): ReadonlySet<string> {
      const favoriteEnvelope = readFavoriteEnvelopeFromStorageValue(value);
      if (!favoriteEnvelope) {
        return new Set<string>();
      }
      return new Set(favoriteEnvelope.ids);
    }

    async function sendFavoriteStorageMessage<T>(message: FavoriteStorageMessage) {
      const runtime = namespace.sharedDom?.getRuntimeSafely();
      if (!runtime?.sendMessage) {
        return undefined;
      }
      return await new Promise<T | undefined>((resolve) => {
        (
          runtime.sendMessage as (
            payload: FavoriteStorageMessage,
            callback: (response: T | undefined) => void,
          ) => void
        )(message, (response) => {
          const nextRuntime = namespace.sharedDom?.getRuntimeSafely();
          if (nextRuntime?.lastError) {
            resolve(undefined);
            return;
          }
          resolve(response);
        });
      });
    }

    function ensureFavoriteStorageSync() {
      if (favoriteStorageSubscriptionBound) {
        return;
      }
      const runtime = namespace.sharedDom?.getRuntimeSafely();
      if (!runtime) {
        return;
      }
      try {
        const onStorageChange = (
          changes: Readonly<Record<string, chrome.storage.StorageChange>>,
          areaName: chrome.storage.AreaName,
        ) => {
          const { sharedDom } = namespace;
          if (sharedDom && !sharedDom.ensureContextValid()) {
            return;
          }
          if (areaName !== "local") {
            return;
          }
          if (!Object.hasOwn(changes, FAVORITES_STORAGE_KEY)) {
            return;
          }
          const favoriteChange = changes[FAVORITES_STORAGE_KEY];
          const incoming = readFavoriteEnvelopeFromStorageValue(favoriteChange.newValue);
          if (favoriteState.pendingLoad && incoming) {
            const scoped = readScopedFavoriteEnvelope();
            if (scoped && scoped.updatedAt > incoming.updatedAt) {
              // Let startup reconcile the newer local edit with extension storage.
              return;
            }
          }
          migrationBaseline = undefined;
          if (pendingEdit && incoming) {
            writeFavoriteEnvelopeToScopedStorage(incoming);
          }
          favoriteState.ids = new Set(incoming?.ids);
          favoriteState.hasLoaded = true;
          notifyFavoriteSubscribers();
        };
        chrome.storage.onChanged.addListener(onStorageChange);
        namespace.sharedDom?.addCleanupTask(() => {
          chrome.storage.onChanged.removeListener(onStorageChange);
        });
        favoriteStorageSubscriptionBound = true;
      } catch {
        // Ignore cross-context subscription failures.
      }
    }

    function subscribeToFavoriteChanges(callback: () => void) {
      favoriteSubscribers.add(callback);
      return () => {
        favoriteSubscribers.delete(callback);
      };
    }

    function notifyFavoriteSubscribers() {
      for (const callback of favoriteSubscribers) {
        try {
          callback();
        } catch {
          // Ignore stale subscribers from replaced frame documents.
        }
      }
    }

    return {
      favoriteState,
      writeFavoriteIds,
      FAVORITES_STORAGE_SCOPE_PATH,
      FAVORITES_STORAGE_KEY,
      areFavoritesLoaded,
      initializeFavorites,
    };
  };
})();

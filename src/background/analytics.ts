(function bootstrapCcxpLiteGa4Analytics() {
  const GA_ENDPOINT = "https://www.google-analytics.com/mp/collect";
  const CLIENT_ID_STORAGE_KEY = "ccxp-lite-ga4-client-id";
  const SESSION_STORAGE_KEY = "ccxp-lite-ga4-session";
  const SESSION_EXPIRATION_MS = 30 * 60 * 1000;
  const DEFAULT_ENGAGEMENT_TIME_MSEC = 100;
  const MESSAGE_TYPE = "ccxp-lite:analytics-event";

  interface Ga4Config {
    measurementId: string;
    apiSecret: string;
  }

  interface SessionState {
    id: string;
    lastActivityAt: number;
  }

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

  let hasShownConfigWarning = false;
  let pendingEvents = Promise.resolve();

  function getGa4Config(): Ga4Config {
    return {
      measurementId: "__CCXP_LITE_GA4_MEASUREMENT_ID__",
      apiSecret: "__CCXP_LITE_GA4_API_SECRET__",
    };
  }

  function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object";
  }

  function getStorageArea() {
    try {
      return chrome.storage.local;
    } catch {
      return undefined;
    }
  }

  async function getStoredValue<T>(key: string) {
    const storageArea = getStorageArea();
    if (!storageArea) {
      return undefined;
    }
    return await new Promise<T | undefined>((resolve, reject) => {
      storageArea.get([key], (result) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(result[key] as T | undefined);
      });
    });
  }

  async function setStoredValue(key: string, value: unknown) {
    const storageArea = getStorageArea();
    if (!storageArea) {
      return false;
    }
    return await new Promise<boolean>((resolve) => {
      storageArea.set({ [key]: value }, () => {
        resolve(!chrome.runtime.lastError);
      });
    });
  }

  function createClientId() {
    const randomValue = Math.floor(Math.random() * 10_000_000_000);
    const unixTimestampSeconds = Math.floor(Date.now() / 1000);
    return `${randomValue}.${unixTimestampSeconds}`;
  }

  async function getOrCreateClientId() {
    const existingClientId = await getStoredValue<string>(CLIENT_ID_STORAGE_KEY);
    if (typeof existingClientId === "string" && existingClientId !== "") {
      return existingClientId;
    }
    const nextClientId = createClientId();
    await setStoredValue(CLIENT_ID_STORAGE_KEY, nextClientId);
    return nextClientId;
  }

  async function getOrCreateSession(now: number) {
    const existingSession = await getStoredValue<SessionState>(SESSION_STORAGE_KEY);
    if (
      existingSession &&
      typeof existingSession.id === "string" &&
      typeof existingSession.lastActivityAt === "number" &&
      now - existingSession.lastActivityAt < SESSION_EXPIRATION_MS
    ) {
      return existingSession;
    }
    const nextSession = {
      id: String(now),
      lastActivityAt: now,
    };
    await setStoredValue(SESSION_STORAGE_KEY, nextSession);
    return nextSession;
  }

  function normalizeParameterValue(value: unknown) {
    if (typeof value === "string") {
      return value;
    }
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
    if (typeof value === "boolean") {
      return value ? "true" : "false";
    }
    return undefined;
  }

  function normalizeEventParams(params: CcxpLiteAnalyticsParams) {
    const entries = Object.entries(params)
      .map(([key, value]) => [key, normalizeParameterValue(value)] as const)
      .filter((entry): entry is readonly [string, string | number] => entry[1] !== undefined);
    return Object.fromEntries(entries) as Record<string, string | number>;
  }

  function isAnalyticsMessage(message: unknown): message is CcxpLiteAnalyticsMessage {
    return (
      isRecord(message) &&
      message.type === MESSAGE_TYPE &&
      typeof message.name === "string" &&
      isRecord(message.params)
    );
  }

  function isFavoriteStorageMessage(message: unknown): message is FavoriteStorageMessage {
    return (
      isRecord(message) &&
      (message.type === "ccxp-lite:favorites-get" || message.type === "ccxp-lite:favorites-set") &&
      typeof message.key === "string"
    );
  }

  async function postEvent(message: CcxpLiteAnalyticsMessage) {
    const { measurementId, apiSecret } = getGa4Config();
    if (
      measurementId === "" ||
      apiSecret === "" ||
      measurementId.startsWith("__CCXP_LITE_") ||
      apiSecret.startsWith("__CCXP_LITE_")
    ) {
      if (!hasShownConfigWarning) {
        hasShownConfigWarning = true;
        console.warn(
          "[ccxp-lite] GA4 analytics is disabled because MEASUREMENT_ID or API_SECRET is missing.",
        );
      }
      return;
    }

    const now = Date.now();
    const clientId = await getOrCreateClientId();
    const session = await getOrCreateSession(now);
    const engagementTimeMsec = Math.max(
      DEFAULT_ENGAGEMENT_TIME_MSEC,
      Math.min(now - session.lastActivityAt, SESSION_EXPIRATION_MS),
    );
    await setStoredValue(SESSION_STORAGE_KEY, {
      id: session.id,
      lastActivityAt: now,
    } satisfies SessionState);

    const payload = {
      client_id: clientId,
      events: [
        {
          name: message.name,
          params: {
            session_id: session.id,
            engagement_time_msec: engagementTimeMsec,
            ...normalizeEventParams(message.params),
          },
        },
      ],
    };

    const url = new URL(GA_ENDPOINT);
    url.searchParams.set("measurement_id", measurementId);
    url.searchParams.set("api_secret", apiSecret);

    try {
      const response = await fetch(url.toString(), {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        console.warn("[ccxp-lite] GA4 analytics request failed with status", response.status);
      }
    } catch {
      console.warn("[ccxp-lite] Failed to send GA4 analytics event.");
    }
  }

  function analyticsMessageListener(
    message: unknown,
    _sender: chrome.runtime.MessageSender,
    sendResponse: () => void,
  ): boolean | undefined {
    if (!isAnalyticsMessage(message)) {
      return undefined;
    }
    pendingEvents = pendingEvents
      .then(async () => {
        await postEvent(message);
      })
      .catch(() => {
        console.warn("[ccxp-lite] Failed to process GA4 analytics event.");
      })
      .finally(() => {
        sendResponse();
      });
    return true;
  }
  chrome.runtime.onMessage.addListener(
    analyticsMessageListener as unknown as Parameters<
      typeof chrome.runtime.onMessage.addListener
    >[0],
  );

  // Keep the migration check and write together across tabs, independent of analytics.
  let pendingFavoriteWrites = Promise.resolve();

  async function writeFavorites(message: FavoriteStorageMessage) {
    if (message.expectedIds && message.value) {
      const record = await getStoredValue<unknown>(message.key);
      const current = isRecord(record) && record.version === 1 ? record : undefined;
      const ids = current?.ids ?? record ?? [];
      if (Object.prototype.toString.apply(ids) !== "[object Array]") {
        return { failed: true };
      }
      const previousTime =
        typeof current?.updatedAt === "number" && Number.isFinite(current.updatedAt)
          ? current.updatedAt
          : 0;
      // Compare and commit inside the same queue as startup migrations.
      if (
        JSON.stringify(ids) !== JSON.stringify(message.expectedIds) &&
        message.migrationBaseline !== JSON.stringify([record])
      ) {
        return {
          conflict: { version: 1, ids, updatedAt: previousTime },
        };
      }
      const saved = {
        ...message.value,
        updatedAt: Math.max(message.value.updatedAt, previousTime),
      };
      return (await setStoredValue(message.key, saved)) ? { saved } : { failed: true };
    }
    if (message.migration === true && message.value) {
      const current = await getStoredValue<FavoriteStorageEnvelope>(message.key);
      if (
        current?.version === 1 &&
        Object.prototype.toString.apply(current.ids) === "[object Array]" &&
        Number.isFinite(current.updatedAt) &&
        current.updatedAt >= message.value.updatedAt
      ) {
        return { conflict: current };
      }
      return (await setStoredValue(message.key, message.value))
        ? undefined
        : { migrationBaseline: JSON.stringify([current]) };
    }
    await setStoredValue(message.key, message.value);
  }

  function favoriteMessageListener(
    message: unknown,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (response?: unknown) => void,
  ): boolean | undefined {
    if (!isFavoriteStorageMessage(message)) {
      return undefined;
    }
    if (message.type === "ccxp-lite:favorites-get") {
      getStoredValue<unknown>(message.key)
        .then((value) => {
          sendResponse(value);
        })
        .catch(() => {
          sendResponse(undefined);
        });
      return true;
    }
    const write = pendingFavoriteWrites.then(async () => await writeFavorites(message));
    pendingFavoriteWrites = write.then(
      () => undefined,
      () => undefined,
    );
    write
      .then(
        (result) => {
          sendResponse(result);
        },
        () => {
          sendResponse(undefined);
        },
      )
      .catch(() => undefined);
    return true;
  }
  chrome.runtime.onMessage.addListener(
    favoriteMessageListener as unknown as Parameters<
      typeof chrome.runtime.onMessage.addListener
    >[0],
  );
})();

// Send from the background so the peer never receives the course frame's URL.
(function registerCourseAssistantCheck() {
  const assistantId = "amljcdhkpahlpbfniijlgknmdecajoel";
  const storeUrl = `https://chromewebstore.google.com/detail/${assistantId}`;

  function checkAssistant(
    message: unknown,
    _sender: chrome.runtime.MessageSender,
    respond: (response?: unknown) => void,
  ): boolean | undefined {
    if (
      typeof message !== "object" ||
      message === null ||
      !("type" in message) ||
      message.type !== "ccxp-lite:course-assistant" ||
      !chrome.runtime.getURL("").startsWith("chrome-extension://")
    ) {
      return undefined;
    }
    chrome.runtime.sendMessage(assistantId, { type: "ccxp-lite:ping" }, (reply: unknown) => {
      // Missing extensions and older versions without a listener both reject the ping.
      const available =
        !chrome.runtime.lastError &&
        typeof reply === "object" &&
        reply !== null &&
        "installed" in reply &&
        reply.installed === true;
      respond(available ? undefined : storeUrl);
    });
    return true;
  }
  chrome.runtime.onMessage.addListener(
    checkAssistant as unknown as Parameters<typeof chrome.runtime.onMessage.addListener>[0],
  );
})();

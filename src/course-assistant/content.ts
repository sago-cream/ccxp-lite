(function recommendCourseAssistant() {
  const { sharedLocale, uiButtons } = globalThis.CCXP_LITE ?? {};
  if (
    !sharedLocale ||
    !uiButtons ||
    document.body.tagName !== "BODY" ||
    !chrome.runtime.getURL("").startsWith("chrome-extension://")
  ) {
    return;
  }

  const key = "ccxp-lite-course-assistant-dismissed";
  chrome.storage.local.get([key], (values) => {
    if (chrome.runtime.lastError || values[key] === true) {
      return;
    }

    chrome.runtime.sendMessage({ type: "ccxp-lite:course-assistant" }, (url: unknown) => {
      if (
        chrome.runtime.lastError ||
        typeof url !== "string" ||
        document.querySelector(".ccxp-lite-course-assistant")
      ) {
        return;
      }

      const english = sharedLocale.resolveLocaleFromDocument(document) === "en";
      const notice = document.createElement("aside");
      notice.className = "ccxp-lite-course-assistant";
      const link = document.createElement("a");
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = english
        ? "NTHU Course Selection Assistant"
        : "\u6E05\u5927\u9078\u8AB2\u52A9\u624B";
      const description = document.createElement("span");
      description.append(
        english ? "Filter courses with " : "ccxpLite \u63A8\u85A6",
        link,
        english
          ? " (Chrome)"
          : "\uFF0C\u8B93\u4F60\u7684\u9078\u8AB2\u7CFB\u7D71\u66F4\u52A0\u9806\u624B",
      );
      const dismiss = uiButtons.createButton(document, {
        label: english ? "Don\u2019t show again" : "\u4E0D\u518D\u986F\u793A",
        onClick: () => {
          notice.remove();
          chrome.storage.local.set({ [key]: true }).catch(() => undefined);
        },
      });
      notice.append(description, dismiss);
      document.body.prepend(notice);
    });
  });
})();

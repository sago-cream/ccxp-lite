(function registerWorkLogLabels() {
  globalThis.CCXP_LITE ??= {};
  const translations: Record<string, string> = {
    "\u672C\u6B21\u6539\u7248\u914D\u5408\u300C\u52A9\u7406\u767B\u9304\u7CFB\u7D71\u300D\u9032\u884C\u8ABF\u6574\uFF0C\u5167\u5BB9\u5982\u4E0B\uFF1A":
      "This update integrates the Assistant Registration System:",
    // eslint-disable-next-line no-useless-computed-key -- Keep localized keys escaped for the ASCII source policy.
    ["\u517C\u4EFB\u52A9\u7406\u8655\u7406\u8868\u5C07\u958B\u59CB\u9700\u8981\u586B\u5831\u6642\u6578"]:
      "Part-time assistants must report their working hours.",
    "\u5DE5\u6642\u7CFB\u7D71\u6642\u6578\u5360\u52A9\u7406\u767B\u9304\u7CFB\u7D71\u6642\u6578\u4E94\u6210?\u77F7A\u6838\u767C\u5168\u6578\u85AA\u8CC7":
      "Full salary is paid when reported hours reach half the hours in the Assistant Registration System.",
    "\u5982\u672A\u586B\u6EFF\uFF0C\u7531\u7CFB\u7D71\u767C\u4FE1\u901A\u77E5\u88DC\u586B\u6642\u6578\u5F8C\uFF0C\u5C07\u65BC\u88DC\u767C\u85AA\u8CC7\u7A0B\u5E8F\u4E2D\u6838\u767C\uFF0C\u66AB\u4E0D\u6838\u767C\u5176\u85AA\u8CC7\u3002":
      "If hours are incomplete, the system will email a reminder. Salary is withheld until hours are completed and will then be paid through the supplemental payroll process.",

    "\u300C\u52A9\u7406\u767B\u9304\u7CFB\u7D71\u300D\u4EFB\u52D9\u8CC7\u8A0A": "Task information",
    "\u4EFB\u52D9\u8CC7\u8A0A": "Task information",
    "\u300C\u52A9\u7406\u767B\u9304\u7CFB\u7D71\u300D\u5E8F\u865F":
      "Assistant Registration System serial number",
    "\u6B64\u7B46\u5DE5\u6642\u8CC7\u6599\u6B78\u5C6C": "Task assignment",
    "\u4EFB\u52D9\u985E\u578B\u5C6C\u6027": "Task type",
    "\u5831\u652F\u7CFB\u7D71": "Reimbursement system",
    "\u8A08\u756B\u7DE8\u865F": "Project number",
    "\u4EFB\u52D9\u958B\u59CB\u65E5\u671F": "Task start date",
    "\u4EFB\u52D9\u7D50\u675F\u65E5\u671F": "Task end date",
    "\u61C9\u586B\u6642\u6578": "Required hours",
    "\u672C\u6708\u5DF2\u6838\u6642\u6578": "Approved hours this month",
    "\u4EFB\u52D9\u5167\u5BB9": "Task description",
    "\u986F\u793A\u300C104/9/24\u6539\u7248\u63D0\u9192\u300D\uFF08\u7B2C\u4E00\u6B21\u64CD\u4F5C\u524D\u8ACB\u52D9\u5FC5\u8A73\u95B1\uFF09":
      "Show September 24, 2015 update notice (please read before first use)",
    "\u96B1\u85CF\u300C104/9/24\u6539\u7248\u63D0\u9192\u300D\uFF08\u7B2C\u4E00\u6B21\u64CD\u4F5C\u524D\u8ACB\u52D9\u5FC5\u8A73\u95B1\uFF09":
      "Hide September 24, 2015 update notice",
    // eslint-disable-next-line no-useless-computed-key -- Keep localized keys escaped for the ASCII source policy.
    ["\u63D0\u9192"]: "Reminder",
  };
  function splitDepartmentLabel(text: string): [string, string] | undefined {
    let prefix = /^[A-Z0-9]+\s*-\s*/u.exec(text)?.[0];
    if (prefix === undefined) {
      return undefined;
    }
    if (text[prefix.length] === "/" && /\s/u.test(prefix.at(-1) ?? "")) {
      prefix = prefix.slice(0, -1);
    }
    const rest = text.slice(prefix.length);
    const separator = /(?<!\s)\s+\//u.exec(rest);
    if (!separator) {
      return undefined;
    }
    const translated = rest.slice(separator.index + separator[0].length).trimStart();
    return [
      prefix + rest.slice(0, separator.index),
      prefix + (translated === "" ? "English name unavailable" : translated),
    ];
  }

  function splitTranslatedLabel(text: string, separator: "/" | "("): [string, string] | undefined {
    let lastHan = -1;
    let selectedHan = -1;
    let boundary: RegExpExecArray | undefined;
    // Prefer the last Chinese label followed by an English translation. A slash in that translation
    // remains part of it unless another Chinese label follows.
    for (const match of text.matchAll(/[\u3400-\u9FFF]|\/\s*[A-Za-z]|\([A-Za-z]/gu)) {
      if (match[0].startsWith(separator)) {
        if (lastHan > selectedHan) {
          boundary = match;
          selectedHan = lastHan;
        }
      } else if (/^[\u3400-\u9FFF]$/u.test(match[0])) {
        lastHan = match.index;
      }
    }
    if (!boundary) {
      return undefined;
    }
    const original = text.slice(0, boundary.index).trimEnd();
    const translated = text.slice(boundary.index + boundary[0].length - 1);
    if (
      /[\n\r\u2028\u2029]/u.test(original) ||
      (separator === "/" && /[\n\r\u2028\u2029]/u.test(translated))
    ) {
      return undefined;
    }
    return [original, translated];
  }

  function splitLabel(text: string): [string, string] | undefined {
    const department = splitDepartmentLabel(text);
    if (department) {
      return department;
    }
    const slash = splitTranslatedLabel(text, "/");
    if (slash) {
      return slash;
    }
    const withoutDecoration = text.replace(/(?<![\uFF0D\s])[\uFF0D\s]+$/u, "");
    const parenthesis = withoutDecoration.endsWith(")")
      ? splitTranslatedLabel(withoutDecoration.slice(0, -1), "(")
      : undefined;
    if (parenthesis) {
      return parenthesis;
    }
    if (text.includes("Necessary Column") && text.startsWith("*\u5FC5\u9078")) {
      return ["*\u5FC5\u9078", "*Required"];
    }
    if (text.includes("Manual(Chinese only)")) {
      return ["\u4E2D\u6587\u7248\u64CD\u4F5C\u8AAA\u660E", "Manual (Chinese only)"];
    }
    return undefined;
  }

  globalThis.CCXP_LITE.workLogLabels = { translations, splitLabel };
})();

(function registerPageOwnership() {
  globalThis.CCXP_LITE ??= {};
  const namespace = globalThis.CCXP_LITE;
  // The portal owns mode switching even when it renders its legacy layout.
  const nativeSelector = [
    'script[src*="/sa/portal/portal.js"]',
    'script[src*="/sa/portal/module.js"]',
    "html[data-ccxp-site-mode]",
    "#ccxp-site-controls",
    ".ccxp-site-toolbar [data-ccxp-site-menu]",
    "main.ccxp-login-main",
    ".ccxp-native-login-rail",
    "[data-ccxp-ui-mode]",
    "template[data-ccxp-home]",
    "[data-ccxp-survey-native]",
    "[data-ccxp-survey-template]",
    "[data-ccxp-preserve-layout]",
  ].join(",");

  function isNativeSurface(doc: Document) {
    return Boolean(doc.querySelector(nativeSelector));
  }

  namespace.isNativeSurface = isNativeSurface;

  // These URLs are reused across generations. Unknown pages in either family belong to the site.
  // Other modules keep their normal detection rules.
  namespace.isLegacyPePage = (doc: Document) => {
    const path = doc.location.pathname.toLowerCase();
    if (!/^\/ccxp\/inquire\/pe\/(1\/14d|3\/3000)(\/|$)/.test(path)) {
      return undefined;
    }
    if (isNativeSurface(doc) || doc.querySelector("main, [role=main], html.ccxp-registration")) {
      return false;
    }
    // The enhancement itself adds a registration header and date inputs.
    if (
      doc.documentElement.matches(
        "html.ccxp-lite-registration, html[data-ccxp-lite-work-log-language], html.ccxp-lite-staff-shell",
      )
    ) {
      return true;
    }
    if (doc.querySelector(".ccxp-registration-header")) {
      return false;
    }
    const has = (...selectors: readonly string[]) =>
      selectors.every((selector) => doc.querySelector(selector) !== null);
    switch (path) {
      case "/ccxp/inquire/pe/1/14d/pe14d1.php": {
        return (
          has(
            "#divTitle",
            "#insTask form#insForm select[name=I_TASK_DT_Year]",
            "#queTask form#queForm select[name=Q_TASK_A_DT_Year]",
          ) && !doc.querySelector("input[type=date], [role=tablist]")
        );
      }

      case "/ccxp/inquire/pe/3/3000/pe30001.php": {
        return has(
          "form#smart-form h5.NORMAL_BLK",
          "form#smart-form h5.AY_BLK",
          "#float_menu ul a#MD4",
        );
      }

      case "/ccxp/inquire/pe/3/3000/pe30003.php": {
        return has("h4.header", "#A_HEAD", "#B_HEAD", "form#smart-form", "#grid_pre");
      }

      default: {
        return false;
      }
    }
  };
})();

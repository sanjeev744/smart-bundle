/*! Smart Bundle – schema entry only (<1KB). Loads full assets/smart-bundle.js */
!(function () {
  if (window.SmartBundleBoot) return;
  if (window.__SB_JS_LOADING === 1) return;

  var base = "",
    list = document.getElementsByTagName("script"),
    i,
    src,
    el;
  for (i = list.length - 1; i >= 0; i--) {
    src = list[i].src || "";
    if (src.indexOf("smart-bundle-boot") !== -1) {
      base = src.replace(/[^/?#]+(\?[^#]*)?(#.*)?$/, "smart-bundle.js");
      break;
    }
  }
  if (!base) {
    // Allow another block's boot script to try again
    return;
  }

  window.__SB_JS_LOADING = 1;
  el = document.createElement("script");
  el.src = base;
  el.defer = true;
  el.onerror = function () {
    window.__SB_JS_LOADING = 0;
    console.error("[Smart Bundle] Failed to load smart-bundle.js from", base);
  };
  el.onload = function () {
    window.__SB_JS_LOADING = 2;
  };
  document.head.appendChild(el);
})();

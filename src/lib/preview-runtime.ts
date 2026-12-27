import { MAX_STORAGE_BYTES } from "./projects";

export type PreviewRuntimeOptions = {
  initialStorage?: Record<string, string>;
  persist: boolean;
};

function jsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Runs inside the generated app's sandboxed iframe. A sandbox without
 * allow-same-origin has an opaque origin, so the browser's own localStorage
 * throws. This shim gives the app the normal Storage API while forwarding
 * writes to the parent through postMessage, where they are persisted.
 */
function buildRuntimeScript(options: PreviewRuntimeOptions): string {
  const initial = jsonForScript(options.initialStorage ?? {});
  const persist = options.persist ? "true" : "false";
  const maxBytes = String(MAX_STORAGE_BYTES);

  return `(function () {
  "use strict";
  var INITIAL = ${initial};
  var PERSIST = ${persist};
  var MAX_BYTES = ${maxBytes};
  var store = new Map();
  Object.keys(INITIAL || {}).forEach(function (key) {
    store.set(String(key), String(INITIAL[key]));
  });

  function post(message) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(message, "*");
      }
    } catch (error) {}
  }

  function entries() {
    return Array.from(store.entries());
  }

  var saveTimer = null;

  function payload() {
    return { source: "molecule-runtime", type: "storage", entries: entries() };
  }

  function scheduleSave() {
    if (!PERSIST || saveTimer) return;
    saveTimer = window.setTimeout(function () {
      saveTimer = null;
      post(payload());
    }, 250);
  }

  function flush() {
    if (!PERSIST) return;
    window.clearTimeout(saveTimer);
    saveTimer = null;
    post(payload());
  }

  function makeStorage(persistent) {
    var api = {
      getItem: function (key) {
        var k = String(key);
        return store.has(k) ? store.get(k) : null;
      },
      setItem: function (key, value) {
        var k = String(key);
        var v = String(value);
        if (store.get(k) !== v) {
          store.set(k, v);
          if (persistent) scheduleSave();
        }
      },
      removeItem: function (key) {
        var k = String(key);
        if (store.delete(k) && persistent) scheduleSave();
      },
      clear: function () {
        if (store.size > 0) {
          store.clear();
          if (persistent) scheduleSave();
        }
      },
      key: function (index) {
        var keys = Array.from(store.keys());
        var i = Number(index);
        if (i >= 0 && i < keys.length) return keys[i];
        return null;
      }
    };

    return new Proxy(api, {
      get: function (target, prop) {
        if (prop === "length") return store.size;
        if (typeof prop === "string" && !(prop in target)) {
          return store.has(prop) ? store.get(prop) : null;
        }
        return target[prop];
      },
      set: function (target, prop, value) {
        if (typeof prop === "string" && !(prop in target)) {
          store.set(prop, String(value));
          if (persistent) scheduleSave();
          return true;
        }
        target[prop] = value;
        return true;
      },
      has: function (target, prop) {
        return (typeof prop === "string" && store.has(prop)) || prop in target;
      },
      ownKeys: function (target) {
        var keys = Object.keys(target);
        store.forEach(function (_value, key) {
          if (keys.indexOf(key) === -1) keys.push(key);
        });
        return keys;
      },
      getOwnPropertyDescriptor: function (target, prop) {
        if (typeof prop === "string" && store.has(prop) && !(prop in target)) {
          return { value: store.get(prop), writable: true, enumerable: true, configurable: true };
        }
        return Object.getOwnPropertyDescriptor(target, prop);
      }
    });
  }

  var local = makeStorage(true);
  var session = makeStorage(false);

  try {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get: function () { return local; }
    });
  } catch (error) {}
  try {
    Object.defineProperty(window, "sessionStorage", {
      configurable: true,
      get: function () { return session; }
    });
  } catch (error) {}

  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") flush();
  });

  window.addEventListener("error", function (event) {
    if (!event || !event.message) return;
    post({
      source: "molecule-runtime",
      type: "runtime-error",
      message: String(event.message).slice(0, 600)
    });
  }, true);

  window.addEventListener("unhandledrejection", function (event) {
    var reason = event && event.reason;
    var message = reason && reason.message ? reason.message : String(reason || "Unhandled promise rejection");
    post({
      source: "molecule-runtime",
      type: "runtime-error",
      message: ("Unhandled rejection: " + message).slice(0, 600)
    });
  });

  post({ source: "molecule-runtime", type: "ready" });
})();`;
}

function stripUnsafeDocumentTags(html: string): string {
  return html
    .replace(/<base\b[^>]*>/gi, "")
    .replace(
      /<meta\b[^>]*http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi,
      "",
    );
}

/**
 * Inject the runtime before any author script so localStorage/diagnostics work
 * before the app boots. The CSP meta and <base> tags from generated content are
 * removed so the sandboxed preview behaves predictably.
 */
export function injectPreviewRuntime(
  html: string,
  options: PreviewRuntimeOptions,
): string {
  const clean = stripUnsafeDocumentTags(html);
  const script = `<script data-molecule-runtime>${buildRuntimeScript(options)}</script>`;

  const head = /<head\b[^>]*>/i.exec(clean);
  if (head) {
    const index = head.index + head[0].length;
    return `${clean.slice(0, index)}${script}${clean.slice(index)}`;
  }
  const htmlTag = /<html\b[^>]*>/i.exec(clean);
  if (htmlTag) {
    const index = htmlTag.index + htmlTag[0].length;
    return `${clean.slice(0, index)}${script}${clean.slice(index)}`;
  }
  const doctype = /^<!doctype[^>]*>/i.exec(clean);
  if (doctype) {
    const index = doctype[0].length;
    return `${clean.slice(0, index)}${script}${clean.slice(index)}`;
  }
  return `${script}${clean}`;
}

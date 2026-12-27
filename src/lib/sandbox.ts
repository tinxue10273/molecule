/**
 * Shared by the <iframe sandbox> attribute and the preview CSP `sandbox`
 * directive. There is deliberately no allow-same-origin: generated code runs
 * with an opaque origin even if someone opens the preview URL directly.
 */
export const IFRAME_SANDBOX =
  "allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads allow-pointer-lock";

/* Establish cross-origin isolation on a static host (GitHub Pages). */
(() => {
  'use strict';
  const script = document.currentScript.src;
  const scope = new URL('.', script).href;
  const workerURL = new URL('coi-serviceworker.js', scope).href;
  const key = 'kunundrum-coi-reload:' + scope;
  const available = () => self.crossOriginIsolated === true && typeof SharedArrayBuffer === 'function';
  window.KunIsolation = {available};
  if (available()) {
    try { sessionStorage.removeItem(key); } catch (_) {}
    return;
  }
  if (!self.isSecureContext || !navigator.serviceWorker || location.protocol === 'file:') return;
  let reloading = false;
  const reload = () => {
    if (available() || reloading || navigator.serviceWorker.controller?.scriptURL !== workerURL) return;
    // One attempt per tab until isolation succeeds. Do not loop if browser policy prevents it.
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
    } catch (_) { return; } // Cannot establish a safe reload guard.
    reloading = true;
    location.reload(); // Preserves the full URL, including K4 replay links.
  };
  navigator.serviceWorker.addEventListener('controllerchange', reload);
  navigator.serviceWorker.register(workerURL, {scope}).then(reload).catch(() => {});
})();

import { lazy } from 'react';

/**
 * Lazy-load a route component and self-heal when a deployed chunk is missing.
 *
 * After a redeploy, a browser may still hold a cached main bundle that
 * references old chunk filenames (e.g. AdminDashboard-CSEHu921.js) that no
 * longer exist on the server. The dynamic import then 404s and React falls
 * to the error boundary. Instead of showing "Something went wrong", we
 * reload the page once so the browser picks up the fresh index.html and
 * the matching chunk hashes. A sessionStorage guard prevents any reload loop.
 */
export function lazyImport(importFn) {
  return lazy(() =>
    importFn()
      .then((module) => {
        sessionStorage.removeItem('lazy-reloaded');
        return module;
      })
      .catch((err) => {
        // The Vite preview sandbox can transiently fail to serve a module
        // mid-rebuild. Retry up to 3 times with exponential backoff
        // (500ms → 1000ms → 2000ms) before falling back to a full reload.
        return new Promise((resolve, reject) => {
          let attempt = 0;
          const maxAttempts = 3;
          const retry = () => {
            if (attempt >= maxAttempts) {
              // All retries failed — schedule a reload (with a 5s cooldown
              // to prevent loops) and throw so the ErrorBoundary shows a
              // visible message instead of a blank page.
              const last = sessionStorage.getItem('lazy-reloaded');
              const now = Date.now();
              if (!last || now - parseInt(last, 10) > 5000) {
                sessionStorage.setItem('lazy-reloaded', String(now));
                setTimeout(() => window.location.reload(), 600);
              }
              reject(err);
              return;
            }
            attempt++;
            const delay = 500 * Math.pow(2, attempt - 1);
            setTimeout(() => {
              importFn()
                .then((module) => {
                  sessionStorage.removeItem('lazy-reloaded');
                  resolve(module);
                })
                .catch(() => retry());
            }, delay);
          };
          retry();
        });
      })
  );
}
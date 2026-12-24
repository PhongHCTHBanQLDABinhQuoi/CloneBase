import { onBeforeUnmount } from 'vue';

export function useAbort() {
  const controllers = new Set();

  function createController() {
    const c = new AbortController();
    controllers.add(c);
    return c;
  }

  function abortOne(c) {
    if (!c) return;
    try { c.abort(); } catch { /* ignore */ }
    controllers.delete(c);
  }

  function abortAll() {
    for (const c of controllers) {
      try { c.abort(); } catch { /* ignore */ }
    }
    controllers.clear();
  }

  onBeforeUnmount(abortAll);

  return { createController, abortOne, abortAll };
}

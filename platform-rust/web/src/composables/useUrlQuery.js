import { useRoute, useRouter } from 'vue-router';

export function useUrlQuery() {
  const route = useRoute();
  const router = useRouter();

  function setQuery(patch, { replace = true } = {}) {
    const next = { ...route.query };
    for (const [k, v] of Object.entries(patch || {})) {
      if (v === null || v === undefined || v === '' || v === false) {
        delete next[k];
      } else {
        next[k] = String(v);
      }
    }
    const nav = replace ? router.replace : router.push;
    return nav({ path: route.path, query: next });
  }

  function getParam(key, fallback = '') {
    const v = route.query[key];
    if (Array.isArray(v)) return v[0] ?? fallback;
    return v !== undefined && v !== null ? String(v) : fallback;
  }

  return { route, router, setQuery, getParam };
}

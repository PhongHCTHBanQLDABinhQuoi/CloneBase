import { reactive, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

function firstVal(v) {
  return Array.isArray(v) ? v[0] : v;
}

function isEmpty(v) {
  return v === null || v === undefined || v === '' || v === false;
}

/** Chặn tham số kiểu đường dẫn ngoài (//máy-khác, http://, javascript:). */
export function isUnsafeParam(raw) {
  const s = String(raw || '').trim();
  return /^(?:\/\/|https?:|javascript:|data:)/i.test(s);
}

/**
 * Đồng bộ bộ lọc ↔ query string bằng `router.replace` (không làm rác lịch sử duyệt).
 * Tự bỏ qua giá trị rỗng hoặc trùng với giá trị mặc định.
 *
 * @param {Record<string, any>} defaults - Các khóa và giá trị mặc định
 * @param {object} [options]
 * @param {Record<string, 'string'|'number'|'date'|'boolean'>} [options.types]
 * @param {Record<string, string[]|((v: any) => boolean)>} [options.validators]
 */
export function useUrlState(defaults = {}, options = {}) {
  const route = useRoute();
  const router = useRouter();
  const types = options.types || {};
  const validators = options.validators || {};

  function parseOne(key, raw) {
    const def = defaults[key];
    const v = firstVal(raw);
    if (v === undefined || v === null || v === '') return def;

    const str = String(v);
    if (isUnsafeParam(str)) return def;

    let parsed = str;
    const type = types[key] || (typeof def === 'number' ? 'number' : typeof def === 'boolean' ? 'boolean' : 'string');
    if (type === 'number') {
      const n = Number(str);
      if (!Number.isFinite(n)) return def;
      parsed = n;
    } else if (type === 'boolean') {
      parsed = str === '1' || str === 'true';
    } else if (type === 'date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return def;
      parsed = str;
    }

    const rule = validators[key];
    if (Array.isArray(rule) && !rule.includes(parsed)) return def;
    if (typeof rule === 'function' && !rule(parsed)) return def;
    return parsed;
  }

  function readFromQuery(query) {
    const out = {};
    for (const key of Object.keys(defaults)) {
      out[key] = parseOne(key, query?.[key]);
    }
    return out;
  }

  const state = reactive(readFromQuery(route.query));

  function serializeQuery(base, patch = {}) {
    const next = { ...base };
    for (const [k, raw] of Object.entries(patch)) {
      const def = Object.prototype.hasOwnProperty.call(defaults, k) ? defaults[k] : '';
      if (isEmpty(raw) || String(raw) === String(def ?? '')) {
        delete next[k];
      } else {
        next[k] = typeof raw === 'boolean' ? (raw ? '1' : '') : String(raw);
        if (!next[k]) delete next[k];
      }
    }
    return next;
  }

  function sameQuery(a, b) {
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    if (ka.length !== kb.length) return false;
    return ka.every((k, i) => k === kb[i] && String(firstVal(a[k]) ?? '') === String(firstVal(b[k]) ?? ''));
  }

  function sync(patch) {
    const target = patch || Object.fromEntries(Object.keys(defaults).map((k) => [k, state[k]]));
    for (const [k, v] of Object.entries(target)) {
      if (Object.prototype.hasOwnProperty.call(defaults, k)) {
        state[k] = isEmpty(v) ? defaults[k] : v;
      }
    }
    const next = serializeQuery(route.query, target);
    if (sameQuery(route.query, next)) return Promise.resolve();
    return router.replace({ path: route.path, query: next });
  }

  function reset() {
    return sync(Object.fromEntries(Object.keys(defaults).map((k) => [k, defaults[k]])));
  }

  watch(
    () => route.query,
    (q) => {
      const parsed = readFromQuery(q);
      for (const key of Object.keys(defaults)) {
        if (state[key] !== parsed[key]) {
          state[key] = parsed[key];
        }
      }
    }
  );

  return { state, sync, reset, route, router };
}

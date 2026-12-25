// Đồng bộ thẻ / bản ghi / bộ lọc của `/citizen` với địa chỉ trang.
// QUY TẮC PII: chỉ đưa lên URL mã thẻ, id bản ghi và điều kiện lọc không chứa dữ liệu công dân.
// Từ khóa tìm kiếm (họ tên, số CCCD) KHÔNG BAO GIỜ được ghi vào đây.
import { useRoute, useRouter } from 'vue-router';

let pending = null;

export function qv(v) {
  const x = Array.isArray(v) ? v[0] : v;
  return x === undefined || x === null ? '' : String(x);
}

export function useCitizenQuery() {
  const route = useRoute();
  const router = useRouter();

  /** Gộp nhiều lần sửa trong cùng một nhịp thành một lần `replace`. */
  function patch(obj) {
    if (!pending) {
      pending = {};
      queueMicrotask(() => {
        const next = pending;
        pending = null;
        const cur = router.currentRoute.value;
        if (cur.path !== '/citizen') return;
        const query = { ...cur.query, ...next };
        for (const k of Object.keys(query)) if (query[k] === '' || query[k] === null || query[k] === undefined) delete query[k];
        const same = Object.keys(query).length === Object.keys(cur.query).length && Object.keys(query).every((k) => qv(query[k]) === qv(cur.query[k]));
        if (!same) router.replace({ path: '/citizen', query });
      });
    }
    Object.assign(pending, obj);
  }

  /** Chuyển thẻ (có lưu lịch sử trình duyệt); `extra` là bộ lọc đặt sẵn. */
  function go(tab, extra = {}) {
    return router.push({ path: '/citizen', query: { tab, ...extra } });
  }

  return { route, patch, go };
}

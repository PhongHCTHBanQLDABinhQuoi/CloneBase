// Đồng bộ thẻ, bộ lọc và bản ghi đang mở của phân hệ Dự án đầu tư lên chuỗi truy vấn `/ipm?...`
// để gửi được liên kết màn hình đang xem và nút Quay lại trả về đúng bộ lọc cũ.
// CHỈ đưa mã lọc và số định danh lên đường dẫn — không đưa tên người, số tiền.
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';

// Gộp nhiều thay đổi trong cùng một nhịp (router chưa kịp cập nhật `route.query`).
let pending = null;

export function useIpmQuery() {
  const route = useRoute();
  const router = useRouter();

  function patch(changes, { replace = false } = {}) {
    if (route.path !== '/ipm') return;
    const base = pending || route.query;
    const next = { ...base };
    Object.entries(changes).forEach(([k, v]) => {
      if (v === null || v === undefined || v === '') delete next[k];
      else next[k] = String(v);
    });
    if (JSON.stringify(next) === JSON.stringify(base)) return;
    pending = next;
    Promise.resolve(router[replace ? 'replace' : 'push']({ path: '/ipm', query: next })).finally(() => {
      if (pending === next) pending = null;
    });
  }

  /** Một tham số đọc/ghi được; `def` (giá trị hoặc hàm) không ghi lên đường dẫn. */
  function param(key, def = '', { num = false, allow = null } = {}) {
    const fallback = () => (typeof def === 'function' ? def() : def);
    return computed({
      get() {
        const raw = route.query[key];
        if (typeof raw !== 'string' || raw === '') return fallback();
        const v = num ? Number(raw) : raw;
        if (num && !Number.isInteger(v)) return fallback();
        if (allow && !allow.includes(v)) return fallback();
        return v;
      },
      set(v) {
        patch({ [key]: v === fallback() ? null : v });
      }
    });
  }

  return { route, patch, param };
}

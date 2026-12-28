import { computed, ref } from 'vue';

// Chọn cột hiển thị của một sổ, ghi nhớ theo máy (khóa `docs.cols.<sổ>`); luôn còn ít nhất một cột.
export function useDocColumns(kind, all) {
  const storageKey = `docs.cols.${kind}`;
  const read = () => {
    try {
      const v = JSON.parse(localStorage.getItem(storageKey));
      return Array.isArray(v) ? v : null;
    } catch {
      return null;
    }
  };
  const chosen = ref(read());
  const selected = computed(() => {
    const keys = all.value.filter((c) => (chosen.value ? chosen.value.includes(c.key) : !c.optional)).map((c) => c.key);
    return keys.length ? keys : all.value.filter((c) => !c.optional).map((c) => c.key);
  });
  const columns = computed(() => all.value.filter((c) => selected.value.includes(c.key)));
  function toggle(key, show) {
    const next = show ? [...selected.value, key] : selected.value.filter((k) => k !== key);
    if (!next.length) return;
    chosen.value = next;
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* trình duyệt chặn lưu: chỉ giữ trong phiên */
    }
  }
  return { columns, selected, toggle };
}

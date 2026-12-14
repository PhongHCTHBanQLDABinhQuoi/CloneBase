import { defineStore } from 'pinia';
import { computed, ref } from 'vue';

const STORAGE_KEY = 'bql_ui_theme';

export const useThemeStore = defineStore('theme', () => {
  const theme = ref('light');
  const isDark = computed(() => theme.value === 'dark');

  function apply(next) {
    const mode = next === 'dark' ? 'dark' : 'light';
    theme.value = mode;
    if (typeof document !== 'undefined') {
      const root = document.documentElement;
      root.dataset.theme = mode;
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) {
        meta.setAttribute('content', mode === 'dark' ? '#090d16' : '#0b1220');
      }
    }
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // Bỏ qua khi storage bị hạn chế
    }
  }

  function init() {
    let saved = 'light';
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw === 'dark' || raw === 'light') {
        saved = raw;
      }
    } catch {
      // Mặc định light
    }
    apply(saved);
  }

  function toggle() {
    apply(theme.value === 'dark' ? 'light' : 'dark');
  }

  return {
    theme,
    isDark,
    init,
    apply,
    toggle
  };
});

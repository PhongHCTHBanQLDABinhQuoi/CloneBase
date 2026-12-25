<template>
  <div class="gs-wrap" ref="wrapRef">
    <AppIcon name="search" :size="15" class="gs-ic" />
    <input
      v-model="q"
      type="search"
      class="gs-input"
      placeholder="Tìm công việc, văn bản, đề xuất..."
      aria-label="Tìm kiếm toàn hệ thống"
      autocomplete="off"
      @focus="onFocus"
      @keydown.esc="clearAndClose"
    />
    <div v-if="open && q.trim().length >= 2" class="gs-dd" role="listbox">
      <div v-if="loading" class="gs-state">Đang tìm...</div>
      <div v-else-if="!results.length" class="gs-state">Không tìm thấy kết quả cho “{{ q.trim() }}”</div>
      <button
        v-for="(r, i) in results"
        :key="i"
        type="button"
        class="gs-item"
        role="option"
        @click="pick(r)"
      >
        <StatusChip tone="todo">{{ r.type }}</StatusChip>
        <span class="gs-txt">
          <span class="gs-title">{{ r.title }}</span>
          <span v-if="r.subtitle" class="gs-sub">{{ r.subtitle }}</span>
        </span>
      </button>
    </div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatusChip from '@/components/ui/StatusChip.vue';

const router = useRouter();
const auth = useAuthStore();

const wrapRef = ref(null);
const q = ref('');
const open = ref(false);
const loading = ref(false);
const results = ref([]);
let timer = null;
let ctrl = null;

async function runSearch() {
  const term = q.value.trim();
  if (term.length < 2 || auth.previewMode || !auth.isAuthenticated) {
    results.value = [];
    loading.value = false;
    return;
  }
  if (ctrl) ctrl.abort();
  ctrl = new AbortController();
  loading.value = true;
  open.value = true;
  try {
    const res = await api.get('/api/search', { query: { q: term }, signal: ctrl.signal });
    results.value = Array.isArray(res) ? res : [];
  } catch (e) {
    if (e.name !== 'AbortError') results.value = [];
  } finally {
    loading.value = false;
  }
}

watch(q, () => {
  clearTimeout(timer);
  if (q.value.trim().length < 2) {
    results.value = [];
    open.value = false;
    return;
  }
  timer = setTimeout(runSearch, 300);
});

function onFocus() {
  if (q.value.trim().length >= 2) open.value = true;
}

function clearAndClose() {
  q.value = '';
  open.value = false;
  results.value = [];
}

function pick(r) {
  open.value = false;
  if (!r?.link) return;
  const clean = String(r.link).replace(/^#/, '');
  router.push(clean.startsWith('/') ? clean : `/${clean}`);
}

function onDocClick(e) {
  if (wrapRef.value && !wrapRef.value.contains(e.target)) {
    open.value = false;
  }
}

onMounted(() => document.addEventListener('click', onDocClick));
onBeforeUnmount(() => {
  clearTimeout(timer);
  if (ctrl) ctrl.abort();
  document.removeEventListener('click', onDocClick);
});
</script>

<style scoped>
.gs-wrap {
  position: relative;
  width: 240px;
  max-width: 100%;
}
.gs-ic {
  position: absolute;
  left: 10px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--ink-faint);
  pointer-events: none;
}
.gs-input {
  width: 100%;
  height: 34px;
  padding: 0 10px 0 31px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: var(--ink);
  font-size: 13px;
  transition: border-color var(--t-fast), background var(--t-fast);
}
.gs-input:focus {
  border-color: var(--focus-outline, var(--accent));
  background: var(--surface);
  box-shadow: var(--focus-ring);
}
.gs-input:focus-visible {
  outline: 2px solid var(--focus-outline, var(--accent));
  outline-offset: 1px;
}
.gs-dd {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  width: min(400px, 90vw);
  max-height: 60vh;
  overflow-y: auto;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r);
  box-shadow: var(--sh-2);
  z-index: 60;
  padding: 4px;
}
.gs-state {
  padding: 14px 10px;
  font-size: 12.5px;
  color: var(--ink-faint);
  text-align: center;
}
.gs-item {
  width: 100%;
  border: none;
  background: transparent;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: var(--r-xs);
  text-align: left;
}
.gs-item:hover { background: var(--row-hover); }
.gs-txt { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.gs-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gs-sub {
  font-size: 11.5px;
  color: var(--ink-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
@media (max-width: 1023px) {
  .gs-wrap { width: 170px; }
}
@media (max-width: 768px) {
  .gs-wrap { display: none; }
}
</style>

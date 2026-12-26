<template>
  <BaseModal :open="mode === 'commands'" title="Bảng lệnh" width="520px" @close="close">
    <input
      ref="input" v-model="q" class="cp-input" type="text" placeholder="Gõ tên trang hoặc nội dung cần tìm..."
      role="combobox" aria-expanded="true" aria-controls="cp-list" :aria-activedescendant="items.length ? `cp-${active}` : undefined" aria-label="Tìm lệnh"
      @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)" @keydown.enter.prevent="run(items[active])"
    />
    <ul id="cp-list" class="cp-list" role="listbox">
      <li v-for="(it, i) in items" :id="`cp-${i}`" :key="it.to" role="option" :aria-selected="i === active" :class="{ on: i === active }" @mouseenter="active = i" @click="run(it)">
        <AppIcon :name="it.icon" :size="15" />
        <span class="cp-label">{{ it.label }}</span>
        <small>{{ it.group }}</small>
      </li>
      <li v-if="!items.length" class="faint">Không có mục phù hợp.</li>
    </ul>
  </BaseModal>

  <BaseModal :open="mode === 'help'" title="Phím tắt" width="420px" @close="close">
    <dl class="cp-help">
      <template v-for="[keys, text] in HELP" :key="keys"><dt><kbd>{{ keys }}</kbd></dt><dd>{{ text }}</dd></template>
    </dl>
  </BaseModal>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { allowed, navGroups } from './nav';

const GO = { n: '/notifications', t: '/tasks', r: '/requests', h: '/home' };
const HELP = [
  ['Ctrl + K', 'Tìm nhanh toàn hệ thống (máy Mac: ⌘ K)'], ['Ctrl + Shift + K', 'Mở bảng lệnh'], ['?', 'Xem phím tắt'], ['g rồi h', 'Trang chủ'], ['g rồi n', 'Thông báo'],
  ['g rồi t', 'Công việc'], ['g rồi r', 'Đề xuất'], ['Esc', 'Đóng hộp thoại']
];

const router = useRouter();
const auth = useAuthStore();
const mode = ref('');
const q = ref('');
const active = ref(0);
const input = ref(null);
const found = ref([]);
let gAt = 0;
let timer;
let seq = 0;

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
const pages = computed(() => navGroups(auth).flatMap((g) => g.items.map((i) => ({ ...i, group: g.title }))));
const items = computed(() => {
  const n = norm(q.value.trim());
  return [...(n ? pages.value.filter((p) => norm(p.label).includes(n)) : pages.value), ...found.value];
});

// Ngoài tên trang, tìm luôn nội dung (máy chủ tự lọc theo quyền của người đang dùng).
watch(q, () => {
  active.value = 0;
  clearTimeout(timer);
  found.value = [];
  const term = q.value.trim();
  const mine = ++seq;
  if (term.length < 2 || auth.previewMode) return;
  timer = setTimeout(async () => {
    try {
      const res = await api.get('/api/search', { query: { q: term } });
      if (mine !== seq || !Array.isArray(res)) return;
      found.value = res.filter((r) => r.link).slice(0, 8).map((r) => {
        const path = String(r.link).replace(/^#/, '');
        return { to: path.startsWith('/') ? path : `/${path}`, label: r.title, icon: 'file', group: 'Kết quả tìm' };
      });
    } catch { /* không tìm được thì vẫn còn danh sách trang */ }
  }, 300);
});

function open(next) {
  mode.value = next;
  q.value = '';
  active.value = 0;
  if (next === 'commands') nextTick(() => setTimeout(() => input.value?.focus(), 50));
}
function close() { mode.value = ''; }
function move(step) {
  if (!items.value.length) return;
  active.value = (active.value + step + items.value.length) % items.value.length;
  nextTick(() => document.getElementById(`cp-${active.value}`)?.scrollIntoView({ block: 'nearest' }));
}
function run(item) {
  if (!item) return;
  close();
  router.push(item.to);
}

function onKey(e) {
  // HCTH đã chốt 26/12/2026: Ctrl+K dành cho CommandPalette (tìm nhanh toàn hệ thống),
  // bảng lệnh này dùng Ctrl+Shift+K. KHÔNG đổi lại thành Ctrl+K.
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (mode.value === 'commands') close(); else open('commands');
    return;
  }
  // Đang gõ trong ô nhập hoặc đang mở hộp thoại thì không coi là phím tắt.
  const el = e.target;
  if (e.ctrlKey || e.metaKey || e.altKey || mode.value || el?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el?.tagName) || el?.closest?.('[role="dialog"]')) return;
  if (e.key === '?') { e.preventDefault(); open('help'); return; }
  const to = GO[e.key.toLowerCase()];
  if (to && Date.now() - gAt < 1200) {
    gAt = 0;
    if (allowed(auth, to)) { e.preventDefault(); router.push(to); }
    return;
  }
  gAt = e.key.toLowerCase() === 'g' ? Date.now() : 0;
}

onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => { window.removeEventListener('keydown', onKey); clearTimeout(timer); });
</script>

<style scoped>
.cp-input { width: 100%; padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--r-xs); background: var(--surface); color: var(--ink); font-size: 14px; }
.cp-list { list-style: none; margin: 8px 0 0; padding: 0; max-height: 50vh; overflow-y: auto; }
.cp-list li { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: var(--r-xs); cursor: pointer; }
.cp-list li.on { background: var(--row-hover); }
.cp-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cp-list small { color: var(--ink-faint); }
.cp-help { display: grid; grid-template-columns: max-content 1fr; gap: 8px 16px; margin: 0; }
.cp-help dd { margin: 0; }
kbd { border: 1px solid var(--border); border-radius: var(--r-xs); padding: 1px 6px; font-size: 12px; }
</style>

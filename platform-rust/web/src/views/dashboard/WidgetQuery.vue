<template>
  <section class="wq">
    <div class="wq-head">
      <h3>{{ config?.title || fallbackTitle }}</h3>
      <span v-if="data" class="faint">Tổng {{ data.total }}</span>
    </div>
    <div v-if="loading" class="faint">Đang tải…</div>
    <div v-else-if="error" class="faint" role="alert">{{ error }}</div>
    <div v-else-if="!data?.rows.length" class="faint">Không có số liệu trong kỳ.</div>
    <table v-else-if="config.chart === 'table'" class="wq-table">
      <thead><tr><th>Nhóm</th><th>Số lượng</th></tr></thead>
      <tbody><tr v-for="r in data.rows" :key="String(r.key)"><td>{{ r.label }}</td><td class="tabular">{{ r.n }}</td></tr></tbody>
    </table>
    <div v-else-if="config.chart === 'donut'" class="wq-donut">
      <svg viewBox="0 0 42 42" role="img" :aria-label="summary">
        <title>{{ summary }}</title>
        <circle v-for="s in slices" :key="s.label" cx="21" cy="21" r="15.915" fill="none" :stroke="s.color" stroke-width="7" :stroke-dasharray="`${s.pct} ${100 - s.pct}`" :stroke-dashoffset="s.offset" />
      </svg>
      <ul>
        <li v-for="s in slices" :key="s.label"><i :style="{ background: s.color }" />{{ s.label }} <b class="tabular">{{ s.n }}</b></li>
      </ul>
    </div>
    <div v-else>
      <div v-for="r in data.rows" :key="String(r.key)" class="wq-row">
        <span class="wq-name" :title="r.label">{{ r.label }}</span>
        <span class="wq-bar"><span :style="{ width: `${(r.n / max) * 100}%` }" /></span>
        <b class="tabular">{{ r.n }}</b>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { dashboardApi } from '@/api/dashboard';

const props = defineProps({
  config: { type: Object, default: null },
  range: { type: Object, default: () => ({}) },
  deptId: { type: Number, default: null },
  fallbackTitle: { type: String, default: 'Câu hỏi dữ liệu' }
});
const COLORS = ['var(--accent)', 'var(--ok)', 'var(--warn)', 'var(--danger)', '#7c6fb0', '#3f8f9b', '#a0704a', '#8a8f98'];
const data = ref(null);
const loading = ref(true);
const error = ref('');
const max = computed(() => Math.max(1, ...(data.value?.rows || []).map((r) => r.n)));
const slices = computed(() => {
  const rows = data.value?.rows || [];
  const top = rows.slice(0, 7);
  const rest = rows.slice(7).reduce((a, r) => a + r.n, 0);
  if (rest) top.push({ label: 'Khác', n: rest });
  const total = top.reduce((a, r) => a + r.n, 0) || 1;
  let done = 0;
  return top.map((r, i) => {
    const pct = (r.n / total) * 100;
    const s = { label: r.label, n: r.n, pct, offset: 25 - done, color: COLORS[i % COLORS.length] };
    done += pct;
    return s;
  });
});
const summary = computed(() => (data.value?.rows || []).map((r) => `${r.label}: ${r.n}`).join(', '));

let seq = 0;
async function load() {
  if (!props.config) {
    loading.value = false;
    error.value = 'Widget chưa được cấu hình.';
    return;
  }
  const mine = ++seq;
  loading.value = true;
  error.value = '';
  try {
    const res = await dashboardApi.query({ source: props.config.source, group: props.config.group, from: props.range.from, to: props.range.to, department_id: props.deptId || undefined });
    if (mine === seq) data.value = res;
  } catch (e) {
    if (mine === seq) error.value = e.message || 'Không tải được số liệu.';
  } finally {
    if (mine === seq) loading.value = false;
  }
}
onMounted(load);
watch(() => [props.config?.source, props.config?.group, props.range.from, props.range.to, props.deptId], load);
</script>

<style scoped>
.wq { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); box-shadow: var(--sh-1); padding: 16px; min-width: 0; }
.wq-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 10px; }
.wq-head h3 { font-size: 14.5px; }
.wq-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.wq-table th, .wq-table td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); }
.wq-row { display: grid; grid-template-columns: minmax(0, 40%) 1fr auto; gap: 8px; align-items: center; font-size: 12.5px; padding: 3px 0; }
.wq-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wq-bar { height: 9px; background: var(--surface-3); border-radius: var(--r-pill); overflow: hidden; }
.wq-bar span { display: block; height: 100%; background: var(--accent); }
.wq-donut { display: flex; flex-wrap: wrap; gap: 16px; align-items: center; }
.wq-donut svg { width: 130px; height: 130px; }
.wq-donut ul { list-style: none; margin: 0; padding: 0; font-size: 12.5px; }
.wq-donut i { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 6px; }
</style>

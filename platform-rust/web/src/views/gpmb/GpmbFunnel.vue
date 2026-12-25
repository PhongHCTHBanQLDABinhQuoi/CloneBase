<template>
  <ul class="fn">
    <li v-for="s in bars" :key="s.key">
      <span class="fn-k">{{ s.label }}</span>
      <span class="fn-track" aria-hidden="true"><span :class="['fn-fill', { ok: s.ok }]" :style="{ width: `${s.width}%` }"></span></span>
      <span class="fn-v tabular">{{ s.text }}</span>
    </li>
  </ul>
</template>

<script setup>
// Phễu 6 chặng + % diện tích đã bàn giao của một dòng báo cáo. Chỉ dùng số hồ sơ, diện tích — không có tiền, không có người dân.
import { computed } from 'vue';
import { fmtNum } from './gpmbShared';

const STAGES = [
  ['counted', 'Đã kiểm đếm'],
  ['listed', 'Đã niêm yết dự thảo phương án'],
  ['approved', 'Đã phê duyệt phương án'],
  ['paid', 'Đã chi trả'],
  ['recovered_decision', 'Đã có QĐ thu hồi đất'],
  ['handed', 'Đã bàn giao mặt bằng']
];

const props = defineProps({ row: { type: Object, required: true } });

const clamp = (n) => Math.max(0, Math.min(100, Number(n) || 0));
const bars = computed(() => {
  const r = props.row;
  const out = STAGES.map(([key, label]) => ({
    key,
    label,
    ok: key === 'handed',
    width: r.total ? clamp((r[key] / r.total) * 100) : 0,
    text: `${fmtNum(r[key])}/${fmtNum(r.total)}`
  }));
  out.push({ key: 'area', label: 'Diện tích đã bàn giao', ok: true, width: clamp(r.area_pct), text: `${fmtNum(r.area_pct, 1)}%` });
  return out;
});
</script>

<style scoped>
.fn {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.fn li {
  display: grid;
  grid-template-columns: minmax(0, 13em) minmax(0, 1fr) 6em;
  align-items: center;
  gap: 10px;
  font-size: 12.5px;
}
.fn-k {
  color: var(--ink-soft);
}
.fn-track {
  display: block;
  height: 8px;
  border-radius: var(--r-pill);
  background: var(--border);
  overflow: hidden;
}
.fn-fill {
  display: block;
  height: 100%;
  background: var(--accent);
}
.fn-fill.ok {
  background: var(--ok);
}
.fn-v {
  text-align: right;
  color: var(--ink);
  font-weight: 600;
}
@media (max-width: 560px) {
  .fn li {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .fn-track {
    grid-column: 1 / -1;
    grid-row: 2;
  }
}
</style>

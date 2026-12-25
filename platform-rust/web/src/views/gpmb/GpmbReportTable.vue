<template>
  <table :class="print ? 'ps-table ps-compact' : 'rt'">
    <thead>
      <tr>
        <th v-for="c in cols" :key="c.key" scope="col">{{ c.label }}</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="(r, i) in rows" :key="r.project_id ?? r.team_id ?? i">
        <td v-for="c in cols" :key="c.key" :class="{ num: c.type === 'number' }">{{ cellText(c, r) }}</td>
      </tr>
      <tr v-if="total" class="total">
        <td v-for="(c, i) in cols" :key="c.key" :class="{ num: c.type === 'number' }">{{ i === 0 ? 'Tổng cộng' : cellText(c, total) }}</td>
      </tr>
    </tbody>
  </table>
</template>

<script setup>
// Bảng ngang của báo cáo tiến độ: vẽ đúng theo `columns` máy chủ trả (người không có quyền tài chính thì không có cột tiền).
import { computed } from 'vue';
import { fmtNum } from './gpmbShared';

const props = defineProps({
  columns: { type: Array, required: true },
  rows: { type: Array, required: true },
  total: { type: Object, default: null },
  firstKey: { type: String, default: 'project' },
  firstLabel: { type: String, default: 'Dự án' },
  print: { type: Boolean, default: false }
});

const cols = computed(() => [{ key: props.firstKey, label: props.firstLabel }, ...props.columns.slice(1)]);

function cellText(c, row) {
  const v = row[c.key];
  if (c.type !== 'number') return v || '';
  return fmtNum(v, c.key.startsWith('area') ? 1 : 0);
}
</script>

<style scoped>
.rt {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
}
.rt th,
.rt td {
  border: 1px solid var(--border);
  padding: 7px 9px;
  vertical-align: top;
  min-width: 88px;
}
.rt th {
  background: var(--surface-2);
  color: var(--ink-soft);
  font-weight: 700;
  text-align: center;
  vertical-align: middle;
}
.rt th:first-child,
.rt td:first-child {
  min-width: 180px;
  text-align: left;
}
.num {
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.total td {
  font-weight: 700;
}
</style>

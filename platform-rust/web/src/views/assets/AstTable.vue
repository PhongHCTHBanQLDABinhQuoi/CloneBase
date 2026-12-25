<template>
  <div class="table-wrap ast-wrap">
    <table class="ast-table">
      <thead>
        <tr><th v-for="c in columns" :key="c.key" :class="c.align">{{ c.label }}</th></tr>
      </thead>
      <tbody>
        <tr v-for="(row, i) in rows" :key="row.id ?? row.key ?? i" :class="[{ click: clickable }, rowClass?.(row)]" :tabindex="clickable ? 0 : undefined" @click="pick($event, row)" @keydown.enter="pick($event, row)">
          <td v-for="c in columns" :key="c.key" :class="c.align">
            <slot :name="`cell-${c.key}`" :row="row" :index="i">{{ show(row, c) }}</slot>
          </td>
        </tr>
        <tr v-if="!rows.length"><td :colspan="columns.length" class="faint empty">{{ emptyText }}</td></tr>
      </tbody>
      <tfoot v-if="totals && rows.length">
        <tr><td v-for="(c, i) in columns" :key="c.key" :class="c.align">{{ i === 0 ? 'Tổng cộng' : totals[c.key] !== undefined ? show(totals, c) : '' }}</td></tr>
      </tfoot>
    </table>
  </div>
</template>

<script setup>
import { dash, fmtDate, fmtMoney } from './assetsShared';

const props = defineProps({
  columns: { type: Array, required: true }, // [{ key, label, type?: 'money'|'date', align? }]
  rows: { type: Array, required: true },
  totals: { type: Object, default: null },
  clickable: { type: Boolean, default: false },
  rowClass: { type: Function, default: null },
  emptyText: { type: String, default: 'Chưa có dữ liệu.' }
});
const emit = defineEmits(['row-click']);

// Bấm vào nút / ô nhập trong dòng thì không mở chi tiết.
function pick(e, row) {
  if (props.clickable && !e.target.closest('button, a, input, label, [data-stop-row]')) emit('row-click', row);
}

function show(row, c) {
  const v = row[c.key];
  if (c.type === 'money') return fmtMoney(v);
  if (c.type === 'date') return fmtDate(v);
  return dash(v);
}
</script>

<style scoped>
.ast-wrap { overflow-x: auto; }
.ast-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.ast-table th, .ast-table td { padding: 8px 10px; border-bottom: 1px solid var(--border); text-align: left; vertical-align: top; }
.ast-table th { font-weight: 600; color: var(--ink-faint); white-space: nowrap; }
.ast-table .right { text-align: right; white-space: nowrap; }
.ast-table tfoot td { font-weight: 700; }
.ast-table tr.click { cursor: pointer; }
.ast-table tr.click:hover { background: var(--accent-soft); }
.empty { text-align: center; padding: 18px; }
</style>

<template>
  <div class="dd-grid">
    <template v-for="f in fields" :key="f.key">
      <h4 v-if="f.type === 'title'" class="dd-section">{{ f.label }}</h4>
      <div v-else :class="['dd-row', { full: isFull(f) }]">
        <div class="dd-k">
          <span>{{ f.label }}</span>
          <span v-if="f.approver_step" class="dd-badge">Người duyệt</span>
        </div>
        <div class="dd-v">
          <span v-if="isHidden(f)" class="faint">Bảo mật — bạn không được xem</span>
          <span v-else-if="isEmpty(data[f.key])" class="faint">—</span>

          <template v-else-if="f.type === 'money' || (f.type === 'formula' && f.format === 'money')">
            <div class="bold tabular">{{ fmtMoney(data[f.key]) }}</div>
            <div class="dd-words">{{ moneyToWords(data[f.key]) }}</div>
          </template>

          <span v-else-if="f.type === 'number' || f.type === 'formula'" class="tabular">{{ fmtNumber(data[f.key]) }}</span>
          <span v-else-if="f.type === 'date'">{{ fmtDate(data[f.key]) }}</span>
          <span v-else-if="f.type === 'datetime'">{{ fmtDateTime(data[f.key]) }}</span>
          <span v-else-if="f.type === 'checkbox'">{{ data[f.key] ? 'Có' : 'Không' }}</span>
          <span v-else-if="f.type === 'user'">{{ dir.userName(data[f.key]) }}</span>
          <div v-else-if="f.type === 'users'" class="dd-chips">
            <span v-for="uid in asArr(data[f.key])" :key="uid" class="dd-chip">{{ dir.userName(uid) }}</span>
          </div>
          <span v-else-if="f.type === 'table_ref'">
            {{ typeof data[f.key] === 'object' ? (data[f.key].label || `#${data[f.key].id}`) : data[f.key] }}
          </span>
          <div v-else-if="f.type === 'richtext'" class="dd-html" v-html="sanitizeHtml(data[f.key])" />
          <div v-else-if="f.type === 'files'" class="dd-chips">
            <a
              v-for="fid in asArr(data[f.key])"
              :key="fid"
              :href="`/api/files/${fid}`"
              class="dd-file"
            >
              <AppIcon name="paperclip" :size="12" />
              <span>{{ filesMeta?.[fid]?.original_name || `Tệp #${fid}` }}</span>
            </a>
          </div>
          <div v-else-if="f.type === 'table'" class="table-wrap">
            <table class="dd-table">
              <thead>
                <tr>
                  <th>TT</th>
                  <th v-for="c in f.columns || []" :key="c.key">{{ c.label }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(r, i) in asArr(data[f.key])" :key="i">
                  <td class="tabular">{{ i + 1 }}</td>
                  <td v-for="c in f.columns || []" :key="c.key" :class="{ tabular: c.type === 'number' || c.type === 'money' }">
                    {{ formatCell(c, r?.[c.key]) }}
                  </td>
                </tr>
              </tbody>
              <tfoot v-if="(f.columns || []).some((c) => c.total)">
                <tr>
                  <td><b>Tổng</b></td>
                  <td v-for="c in f.columns || []" :key="c.key" class="tabular">
                    <b v-if="c.total">{{ c.type === 'money' ? fmtMoney(totals(f)[c.key]) : fmtNumber(totals(f)[c.key]) }}</b>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          <span v-else class="dd-pre">{{ data[f.key] }}</span>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
import { useDirectoryStore } from '@/stores/directory';
import { fmtDate, fmtDateTime, fmtMoney, fmtNumber, moneyToWords, sanitizeHtml } from '@/utils/format';
import { tableColumnTotals } from './requestsShared';
import AppIcon from '@/components/ui/AppIcon.vue';

const props = defineProps({
  fields: { type: Array, default: () => [] },
  data: { type: Object, default: () => ({}) },
  filesMeta: { type: Object, default: () => ({}) }
});

const dir = useDirectoryStore();

const isFull = (f) => ['textarea', 'richtext', 'table', 'files'].includes(f.type);
const isHidden = (f) => f.hidden || props.data?.[f.key] === '***';
const isEmpty = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
const asArr = (v) => (Array.isArray(v) ? v : []);
const totals = (f) => tableColumnTotals(f, props.data?.[f.key]);

function formatCell(c, v) {
  if (v === null || v === undefined || v === '') return '—';
  if (c.type === 'money') return fmtMoney(v);
  if (c.type === 'number') return fmtNumber(v);
  if (c.type === 'date') return fmtDate(v);
  return String(v);
}
</script>

<style scoped>
.dd-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px 20px;
}
.dd-section {
  grid-column: 1 / -1;
  font-size: 13.5px;
  font-weight: 700;
  color: var(--accent-strong);
  padding-bottom: 5px;
  margin: 6px 0 0;
  border-bottom: 1px solid var(--border);
}
.dd-row { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.dd-row.full { grid-column: 1 / -1; }
.dd-k {
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-faint);
  display: flex;
  align-items: center;
  gap: 6px;
}
.dd-badge {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: var(--r-pill);
  background: var(--info-soft);
  color: var(--info);
}
.dd-v { font-size: 13.5px; color: var(--ink); word-break: break-word; }
.dd-pre { white-space: pre-wrap; }
.dd-words { font-size: 12px; font-style: italic; color: var(--ink-faint); }
.dd-chips { display: flex; flex-wrap: wrap; gap: 5px; }
.dd-chip,
.dd-file {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: var(--r-xs);
  border: 1px solid var(--border);
  background: var(--surface-2);
  font-size: 12.5px;
}
.dd-file { color: var(--accent-strong); }
.dd-html :deep(p) { margin: 0 0 6px; }
.dd-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
  border: 1px solid var(--border);
}
.dd-table th,
.dd-table td {
  padding: 6px 9px;
  border: 1px solid var(--border);
  text-align: left;
}
.dd-table th { background: var(--surface-2); font-weight: 700; color: var(--ink-soft); }
.dd-table tfoot td { background: var(--surface-2); }
@media (max-width: 768px) {
  .dd-grid { grid-template-columns: 1fr; }
}
</style>

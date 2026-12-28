<template>
  <div class="ig-wrap">
    <table class="ig-table" :style="{ minWidth: `${minWidth}px` }">
      <thead>
        <tr>
          <th v-if="checkable" class="ig-chk">
            <input
              type="checkbox"
              :checked="allChecked"
              :indeterminate="someChecked"
              aria-label="Chọn tất cả dòng trên trang"
              @change="toggleAll($event.target.checked)"
            />
          </th>
          <th class="ig-seq">
            <button type="button" class="ig-th-btn" @click="$emit('toggle-sort', '_seq')">
              <span>STT</span>
              <span class="ig-sort">{{ sortArrow('_seq') }}</span>
            </button>
          </th>
          <th
            v-for="c in columns"
            :key="c.id"
            :style="{ width: `${c.width || (c.type === 'longtext' ? 260 : 175)}px` }"
          >
            <button
              v-if="isSortable(c)"
              type="button"
              class="ig-th-btn"
              :title="`Sắp xếp theo ${c.name}`"
              @click="$emit('toggle-sort', c.key)"
            >
              <span class="ig-th-lbl">{{ c.name }}</span>
              <span class="ig-sort">{{ sortArrow(c.key) }}</span>
            </button>
            <span v-else class="ig-th-lbl">{{ c.name }}</span>
          </th>
          <th class="ig-open-col" />
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.id" :class="{ selected: checkedSet.has(row.id) }">
          <td v-if="checkable" class="ig-chk" @click.stop>
            <input
              type="checkbox"
              :checked="checkedSet.has(row.id)"
              :aria-label="`Chọn bản ghi ${row.seq}`"
              @change="toggleOne(row.id, $event.target.checked)"
            />
          </td>
          <td class="ig-seq tabular" @click="$emit('open', row.id)">
            {{ row.seq }}
          </td>
          <td
            v-for="c in columns"
            :key="c.id"
            :class="[
              'ig-cell',
              {
                'ig-editable': canInlineEdit(c),
                'ig-editing': isEditing(row.id, c.key),
                'ig-saving': savingKey === `${row.id}:${c.key}`
              }
            ]"
            @click="onCellClick(row, c)"
          >
            <!-- Checkbox: bật/tắt bằng một cú bấm -->
            <template v-if="c.type === 'checkbox'">
              <button
                v-if="editable"
                type="button"
                class="ig-bool-btn"
                :disabled="savingKey === `${row.id}:${c.key}`"
                :aria-label="`Đổi trạng thái ${c.name}`"
                @click.stop="toggleCheckbox(row, c)"
              >
                <span :class="['ig-box', { on: !!row.data?.[c.key] }]">{{ row.data?.[c.key] ? '✓' : '' }}</span>
              </button>
              <CellValue v-else :column="c" :record="row" />
            </template>

            <!-- Đang sửa trực tiếp trong ô -->
            <template v-else-if="isEditing(row.id, c.key)">
              <select
                v-if="c.type === 'select'"
                ref="editorRef"
                v-model="draft"
                class="ig-input"
                @click.stop
                @change="commit(row, c)"
                @blur="commit(row, c)"
                @keydown.esc.stop.prevent="cancel"
              >
                <option value="">— Trống —</option>
                <option v-for="opt in c.options?.choices || []" :key="opt.label" :value="opt.label">
                  {{ opt.label }}
                </option>
              </select>
              <textarea
                v-else-if="c.type === 'longtext'"
                ref="editorRef"
                v-model="draft"
                class="ig-input ig-textarea"
                rows="3"
                @click.stop
                @blur="commit(row, c)"
                @keydown.enter.exact.prevent="commit(row, c)"
                @keydown.esc.stop.prevent="cancel"
              />
              <input
                v-else-if="c.type === 'date'"
                ref="editorRef"
                v-model="draft"
                :type="c.options?.with_time ? 'datetime-local' : 'date'"
                class="ig-input"
                @click.stop
                @blur="commit(row, c)"
                @keydown.enter.prevent="commit(row, c)"
                @keydown.esc.stop.prevent="cancel"
              />
              <input
                v-else
                ref="editorRef"
                v-model="draft"
                :type="c.type === 'number' || c.type === 'currency' ? 'number' : 'text'"
                :step="c.type === 'number' || c.type === 'currency' ? 'any' : undefined"
                class="ig-input"
                @click.stop
                @blur="commit(row, c)"
                @keydown.enter.prevent="commit(row, c)"
                @keydown.esc.stop.prevent="cancel"
              />
            </template>

            <!-- Cột chính: in đậm, bấm (hoặc Enter) để mở bản ghi -->
            <button v-else-if="c.is_primary" type="button" class="ig-primary" @click.stop="$emit('open', row.id)">
              <CellValue :column="c" :record="row" />
            </button>

            <!-- Hiển thị giá trị -->
            <CellValue v-else :column="c" :record="row" />
          </td>
          <td class="ig-open-col">
            <button
              type="button"
              class="ig-open-btn"
              title="Mở chi tiết bản ghi"
              aria-label="Mở chi tiết bản ghi"
              @click.stop="$emit('open', row.id)"
            >
              <AppIcon name="external" :size="13" />
            </button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<script setup>
import { computed, nextTick, ref } from 'vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import CellValue from './CellValue.vue';

const props = defineProps({
  columns: { type: Array, required: true },
  rows: { type: Array, required: true },
  sort: { type: Array, default: () => [] },
  checkable: { type: Boolean, default: false },
  checkedKeys: { type: Array, default: () => [] },
  editable: { type: Boolean, default: false },
  savingKey: { type: String, default: '' }
});

const emit = defineEmits(['update:checkedKeys', 'open', 'toggle-sort', 'save-cell']);

const INLINE_TYPES = new Set(['text', 'longtext', 'number', 'currency', 'date', 'select']);
const UNSORTABLE_TYPES = new Set(['multiselect', 'file', 'link']);

const editing = ref(null); // { rid, key }
const draft = ref('');
const originalVal = ref(null);
const editorRef = ref(null);
let cancelling = false;

const checkedSet = computed(() => new Set(props.checkedKeys));
const allChecked = computed(() => props.rows.length > 0 && props.rows.every((r) => checkedSet.value.has(r.id)));
const someChecked = computed(() => !allChecked.value && props.rows.some((r) => checkedSet.value.has(r.id)));
const minWidth = computed(() => props.columns.reduce((s, c) => s + (c.width || (c.type === 'longtext' ? 260 : 175)), 150));

const isSortable = (c) => !UNSORTABLE_TYPES.has(c.type);
const canInlineEdit = (c) => props.editable && INLINE_TYPES.has(c.type);
const isEditing = (rid, key) => editing.value?.rid === rid && editing.value?.key === key;

function sortArrow(key) {
  const s = (props.sort || []).find((x) => x.col === key);
  if (!s) return '↕';
  return s.dir === 'asc' ? '↑' : '↓';
}

function toggleAll(checked) {
  emit('update:checkedKeys', checked ? props.rows.map((r) => r.id) : []);
}
function toggleOne(id, checked) {
  const next = new Set(checkedSet.value);
  if (checked) next.add(id);
  else next.delete(id);
  emit('update:checkedKeys', [...next]);
}

function normalizeForInput(col, v) {
  if (v === null || v === undefined) return '';
  if (col.type === 'date' && col.options?.with_time) {
    return String(v).replace(' ', 'T').slice(0, 16);
  }
  return String(v);
}

function normalizeForSave(col, raw) {
  if (col.type === 'number' || col.type === 'currency') {
    const s = String(raw ?? '').trim();
    if (!s) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }
  if (col.type === 'date') {
    const s = String(raw ?? '').trim();
    if (!s) return null;
    return col.options?.with_time ? s.replace('T', ' ').slice(0, 16) : s.slice(0, 10);
  }
  if (col.type === 'select') {
    return raw ? String(raw) : null;
  }
  return String(raw ?? '');
}

async function onCellClick(row, col) {
  if (col.type === 'checkbox') return;
  if (!canInlineEdit(col)) {
    emit('open', row.id);
    return;
  }
  if (isEditing(row.id, col.key)) return;
  cancelling = false;
  originalVal.value = row.data?.[col.key] ?? null;
  draft.value = normalizeForInput(col, originalVal.value);
  editing.value = { rid: row.id, key: col.key };
  await nextTick();
  const el = Array.isArray(editorRef.value) ? editorRef.value[0] : editorRef.value;
  el?.focus?.();
  if (el?.select && col.type !== 'select' && col.type !== 'date') el.select();
}

function cancel() {
  cancelling = true;
  editing.value = null;
}

function commit(row, col) {
  if (cancelling || !isEditing(row.id, col.key)) return;
  editing.value = null;
  const nextVal = normalizeForSave(col, draft.value);
  const prevNorm = originalVal.value === undefined ? null : originalVal.value;
  if (JSON.stringify(nextVal ?? null) === JSON.stringify(prevNorm === '' ? null : prevNorm)) {
    if (!(nextVal === '' && prevNorm === null)) return;
  }
  if (String(nextVal ?? '') === String(prevNorm ?? '')) return;
  emit('save-cell', { row, col, value: nextVal });
}

function toggleCheckbox(row, col) {
  emit('save-cell', { row, col, value: !row.data?.[col.key] });
}
</script>

<style scoped>
.ig-wrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--border);
  border-radius: var(--r-lg);
  background: var(--surface);
}
.ig-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  table-layout: fixed;
}
.ig-table th,
.ig-table td {
  border-bottom: 1px solid var(--border);
  border-right: 1px solid var(--border);
  padding: 7px 10px;
  text-align: left;
  vertical-align: top;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ig-table th:last-child,
.ig-table td:last-child {
  border-right: 0;
}
.ig-table thead th {
  background: var(--surface-2);
  font-size: 11.5px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--ink-soft);
  padding: 6px 8px;
  position: sticky;
  top: 0;
  z-index: 2;
}
.ig-table tbody tr:hover td {
  background: var(--row-hover);
}
.ig-table tbody tr.selected td {
  background: var(--row-selected);
}
.ig-chk {
  width: 40px;
  text-align: center !important;
  padding: 7px 4px !important;
}
.ig-primary {
  width: 100%;
  border: 0;
  background: transparent;
  padding: 0;
  text-align: left;
  font: inherit;
  font-weight: 700;
  color: var(--ink);
  cursor: pointer;
}
.ig-primary:hover { color: var(--accent-strong); }
.ig-seq {
  width: 68px;
  color: var(--ink-faint);
  cursor: pointer;
}
.ig-open-col {
  width: 38px;
  text-align: center !important;
  padding: 5px 4px !important;
}
.ig-open-btn {
  border: 0;
  background: transparent;
  color: var(--ink-faint);
  padding: 4px;
  border-radius: 5px;
  display: inline-grid;
  place-items: center;
}
.ig-open-btn:hover {
  color: var(--accent);
  background: var(--surface-3);
}
.ig-th-btn {
  width: 100%;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-transform: inherit;
  letter-spacing: inherit;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  cursor: pointer;
}
.ig-th-btn:hover {
  color: var(--accent-strong);
}
.ig-th-lbl {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ig-sort {
  font-size: 11px;
  opacity: 0.7;
  flex-shrink: 0;
}
.ig-editable {
  cursor: cell;
}
.ig-editing {
  padding: 2px !important;
  background: var(--surface) !important;
  overflow: visible !important;
}
.ig-saving {
  opacity: 0.6;
}
.ig-input {
  width: 100%;
  min-height: 30px;
  padding: 4px 7px;
  border: 2px solid var(--accent);
  border-radius: 5px;
  background: var(--surface);
  color: var(--ink);
  font-size: 13px;
  outline: none;
}
.ig-textarea {
  resize: vertical;
  min-height: 64px;
}
.ig-bool-btn {
  border: 0;
  background: transparent;
  padding: 0;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
}
.ig-box {
  width: 18px;
  height: 18px;
  border-radius: 4px;
  border: 1.5px solid var(--border-strong);
  display: inline-grid;
  place-items: center;
  font-size: 12px;
  font-weight: 700;
  color: #fff;
  background: var(--surface);
}
.ig-box.on {
  background: var(--accent);
  border-color: var(--accent);
}
</style>

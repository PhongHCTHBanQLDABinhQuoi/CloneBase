<template>
  <div class="df-wrap">
    <div v-for="field in visibleFields" :key="field.key" :class="['df-item', { full: isFullWidth(field) }]">
      <h4 v-if="field.type === 'title'" class="df-section-title">{{ field.label }}</h4>

      <template v-else>
        <label :for="`df-${field.key}`" class="df-label">
          <span>{{ field.label }}</span>
          <span v-if="field.required" class="df-req">*</span>
          <span v-if="field.approver_step" class="df-badge">Người duyệt</span>
        </label>

        <!-- Short text -->
        <NInput
          v-if="field.type === 'text'"
          :id="`df-${field.key}`"
          :value="stringVal(field.key)"
          :disabled="disabled"
          :placeholder="field.placeholder || field.label"
          @update:value="(v) => setVal(field.key, v)"
        />

        <!-- Textarea -->
        <NInput
          v-else-if="field.type === 'textarea'"
          :id="`df-${field.key}`"
          type="textarea"
          :rows="3"
          :value="stringVal(field.key)"
          :disabled="disabled"
          :placeholder="field.placeholder || field.label"
          @update:value="(v) => setVal(field.key, v)"
        />

        <!-- Rich text -->
        <RichTextEditor
          v-else-if="field.type === 'richtext'"
          :model-value="stringVal(field.key)"
          :disabled="disabled"
          :placeholder="field.placeholder || 'Nhập nội dung định dạng...'"
          @update:model-value="(v) => setVal(field.key, v)"
        />

        <!-- Number -->
        <NInputNumber
          v-else-if="field.type === 'number'"
          :value="numVal(field.key)"
          :disabled="disabled"
          style="width: 100%"
          :placeholder="field.label"
          @update:value="(v) => setVal(field.key, v)"
        />

        <!-- Money + Vietnamese words -->
        <div v-else-if="field.type === 'money'">
          <NInputNumber
            :value="numVal(field.key)"
            :disabled="disabled"
            style="width: 100%"
            :parse="parseMoney"
            :format="formatMoneyInput"
            placeholder="0"
            @update:value="(v) => setVal(field.key, v === null ? null : Math.round(v))"
          >
            <template #suffix>đồng</template>
          </NInputNumber>
          <div v-if="numVal(field.key) !== null" class="df-words">
            {{ moneyToWords(numVal(field.key)) }}
          </div>
        </div>

        <!-- Formula (read-only live computed) -->
        <div v-else-if="field.type === 'formula'" class="df-formula">
          <b class="tabular">{{ formatFormula(field, formulaValues[field.key]) }}</b>
          <span v-if="field.format === 'money' && formulaValues[field.key] !== null" class="df-words">
            {{ moneyToWords(formulaValues[field.key]) }}
          </span>
        </div>

        <!-- Date -->
        <NDatePicker
          v-else-if="field.type === 'date'"
          :formatted-value="dateVal(field.key)"
          type="date"
          value-format="yyyy-MM-dd"
          format="dd/MM/yyyy"
          clearable
          :disabled="disabled"
          style="width: 100%"
          @update:formatted-value="(v) => setVal(field.key, v || null)"
        />

        <!-- DateTime -->
        <NDatePicker
          v-else-if="field.type === 'datetime'"
          :formatted-value="dateVal(field.key)"
          type="datetime"
          value-format="yyyy-MM-dd HH:mm"
          format="dd/MM/yyyy HH:mm"
          clearable
          :disabled="disabled"
          style="width: 100%"
          @update:formatted-value="(v) => setVal(field.key, v || null)"
        />

        <!-- Select -->
        <NSelect
          v-else-if="field.type === 'select'"
          :value="modelValue[field.key] || null"
          :options="selectOpts(field)"
          clearable
          filterable
          :disabled="disabled"
          :placeholder="`Chọn ${field.label.toLowerCase()}...`"
          @update:value="(v) => setVal(field.key, v || null)"
        />

        <!-- Checkbox -->
        <NCheckbox
          v-else-if="field.type === 'checkbox'"
          :checked="Boolean(modelValue[field.key])"
          :disabled="disabled"
          @update:checked="(v) => setVal(field.key, v)"
        >
          Có
        </NCheckbox>

        <!-- Single User / Multi Users -->
        <UserSelect
          v-else-if="field.type === 'user'"
          :model-value="modelValue[field.key]"
          :disabled="disabled"
          @update:model-value="(v) => setVal(field.key, v)"
        />
        <UserSelect
          v-else-if="field.type === 'users'"
          :model-value="modelValue[field.key]"
          multiple
          :disabled="disabled"
          @update:model-value="(v) => setVal(field.key, v)"
        />

        <!-- Reference from Tables module -->
        <NSelect
          v-else-if="field.type === 'table_ref'"
          :value="refVal(field.key)"
          :options="tableRefOptions[field.key] || []"
          filterable
          remote
          clearable
          :disabled="disabled"
          :loading="tableRefLoading[field.key]"
          :placeholder="`Tìm trong ${field.table_name || 'bảng dữ liệu'}...`"
          @search="(q) => searchTableRef(field, q)"
          @focus="() => searchTableRef(field, '')"
          @update:value="(v) => onSelectTableRef(field, v)"
        />

        <!-- Multi files field -->
        <div v-else-if="field.type === 'files'" class="df-files">
          <div v-for="fid in fileIdsOf(field.key)" :key="fid" class="df-file-chip">
            <AppIcon name="paperclip" :size="13" />
            <span>{{ fileName(fid) }}</span>
            <button v-if="!disabled" type="button" class="df-chip-x" aria-label="Bỏ tệp" @click="removeFile(field.key, fid)">
              <AppIcon name="x" :size="11" />
            </button>
          </div>
          <label v-if="!disabled" class="df-upload-btn">
            <AppIcon name="upload" :size="14" />
            <span>Tải tệp lên</span>
            <input type="file" multiple hidden @change="(e) => onUploadFieldFiles(field.key, e)" />
          </label>
        </div>

        <!-- Multi-row Table -->
        <div v-else-if="field.type === 'table'" class="df-table-wrap">
          <div class="df-table-scroll">
            <table class="df-table">
              <thead>
                <tr>
                  <th style="width: 38px">#</th>
                  <th v-for="col in field.columns || []" :key="col.key">
                    {{ col.label }}<span v-if="col.required" class="df-req">*</span>
                  </th>
                  <th v-if="!disabled" style="width: 40px" />
                </tr>
              </thead>
              <tbody>
                <tr v-for="(row, rIdx) in tableRows(field.key)" :key="rIdx">
                  <td class="tabular faint">{{ rIdx + 1 }}</td>
                  <td v-for="col in field.columns || []" :key="col.key">
                    <NSelect
                      v-if="col.type === 'select'"
                      size="small"
                      :value="row[col.key] || null"
                      :options="(col.options || []).map((o) => ({ value: o, label: o }))"
                      clearable
                      :disabled="disabled"
                      @update:value="(v) => setCell(field.key, rIdx, col.key, v || '')"
                    />
                    <NDatePicker
                      v-else-if="col.type === 'date'"
                      size="small"
                      type="date"
                      value-format="yyyy-MM-dd"
                      format="dd/MM/yyyy"
                      :formatted-value="row[col.key] || null"
                      :disabled="disabled"
                      @update:formatted-value="(v) => setCell(field.key, rIdx, col.key, v || '')"
                    />
                    <NInputNumber
                      v-else-if="col.type === 'number' || col.type === 'money'"
                      size="small"
                      :show-button="false"
                      :value="row[col.key] === '' || row[col.key] === undefined ? null : Number(row[col.key])"
                      :disabled="disabled"
                      :format="col.type === 'money' ? formatMoneyInput : undefined"
                      :parse="col.type === 'money' ? parseMoney : undefined"
                      @update:value="(v) => setCell(field.key, rIdx, col.key, v)"
                    />
                    <NInput
                      v-else
                      size="small"
                      :value="String(row[col.key] ?? '')"
                      :disabled="disabled"
                      @update:value="(v) => setCell(field.key, rIdx, col.key, v)"
                    />
                  </td>
                  <td v-if="!disabled">
                    <button type="button" class="df-del-row" aria-label="Xóa dòng" @click="removeRow(field.key, rIdx)">
                      <AppIcon name="trash" :size="14" />
                    </button>
                  </td>
                </tr>
              </tbody>
              <tfoot v-if="hasTableTotal(field)">
                <tr>
                  <td class="bold">Tổng</td>
                  <td v-for="col in field.columns || []" :key="col.key" class="tabular bold">
                    <template v-if="col.total">
                      {{ col.type === 'money' ? fmtMoney(totalsOf(field)[col.key]) : fmtNumber(totalsOf(field)[col.key]) }}
                    </template>
                  </td>
                  <td v-if="!disabled" />
                </tr>
              </tfoot>
            </table>
          </div>
          <div v-if="!disabled" class="df-table-actions">
            <BaseButton variant="secondary" size="sm" @click="addRow(field)">
              <AppIcon name="plus" :size="13" />
              <span>Thêm dòng</span>
            </BaseButton>
            <label class="df-upload-btn">
              <AppIcon name="fileSpreadsheet" :size="13" />
              <span>Nhập Excel/CSV</span>
              <input type="file" accept=".xlsx,.xls,.csv" hidden @change="(e) => importTableExcel(field, e)" />
            </label>
          </div>
        </div>

        <!-- Fallback text -->
        <NInput
          v-else
          :id="`df-${field.key}`"
          :value="stringVal(field.key)"
          :disabled="disabled"
          @update:value="(v) => setVal(field.key, v)"
        />

        <div v-if="field.help" class="df-help">{{ field.help }}</div>
        <div v-if="errors[field.key]" class="df-err" role="alert">{{ errors[field.key] }}</div>
      </template>
    </div>
    <BaseModal :open="!!pendingImport" title="Nhập dữ liệu vào bảng" width="440px" @close="pendingImport = null">
      <p v-if="pendingImport" style="margin: 0">Đọc được {{ pendingImport.rows.length }} dòng. Bảng đang có dữ liệu — thêm vào cuối hay thay toàn bộ?</p>
      <template #footer>
        <BaseButton variant="ghost" @click="pendingImport = null">Hủy</BaseButton>
        <BaseButton variant="danger" @click="applyImport(pendingImport.field, pendingImport.rows, true)">Thay toàn bộ</BaseButton>
        <BaseButton variant="primary" @click="applyImport(pendingImport.field, pendingImport.rows, false)">Thêm vào cuối</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, reactive, ref } from 'vue';
import { NCheckbox, NDatePicker, NInput, NInputNumber, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { requestsApi } from '@/api/requests';
import { useToastStore } from '@/stores/toast';
import { fileToBase64, fmtMoney, fmtNumber, moneyToWords } from '@/utils/format';
import { computeAllFormulas, tableColumnTotals } from './requestsShared';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import RichTextEditor from '@/components/shared/RichTextEditor.vue';

const props = defineProps({
  fields: { type: Array, default: () => [] },
  modelValue: { type: Object, default: () => ({}) },
  errors: { type: Object, default: () => ({}) },
  filesMeta: { type: Object, default: () => ({}) },
  disabled: { type: Boolean, default: false },
  includeApproverFields: { type: Boolean, default: false },
  onlyKeys: { type: Array, default: null }
});

const emit = defineEmits(['update:modelValue', 'files-meta']);
const toast = useToastStore();

const localFilesMeta = reactive({});
const tableRefOptions = reactive({});
const tableRefLoading = reactive({});

const visibleFields = computed(() => {
  const only = Array.isArray(props.onlyKeys) ? new Set(props.onlyKeys) : null;
  return (props.fields || []).filter((f) => {
    if (only) return only.has(f.key);
    if (!props.includeApproverFields && f.approver_step) return false;
    return true;
  });
});

const formulaValues = computed(() => computeAllFormulas(props.fields, props.modelValue));

function isFullWidth(f) {
  return ['title', 'textarea', 'richtext', 'table', 'files'].includes(f.type);
}

function stringVal(k) {
  const v = props.modelValue?.[k];
  return v === null || v === undefined ? '' : String(v);
}

function numVal(k) {
  const v = props.modelValue?.[k];
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function dateVal(k) {
  return props.modelValue?.[k] ? String(props.modelValue[k]) : null;
}

function selectOpts(field) {
  return (field.options || []).map((o) =>
    typeof o === 'object' ? { value: o.value, label: o.label } : { value: o, label: o }
  );
}

function setVal(key, val) {
  emit('update:modelValue', { ...props.modelValue, [key]: val });
}

function formatMoneyInput(v) {
  if (v === null || v === undefined || Number.isNaN(v)) return '';
  return Math.round(v).toLocaleString('vi-VN');
}

function parseMoney(input) {
  const s = String(input || '').replace(/[^\d-]/g, '');
  return s ? Number(s) : null;
}

function formatFormula(field, val) {
  if (val === null || val === undefined) return '—';
  return field.format === 'money' ? fmtMoney(val) : fmtNumber(val);
}

function fileIdsOf(key) {
  const v = props.modelValue?.[key];
  return Array.isArray(v) ? v : [];
}

function fileName(id) {
  return localFilesMeta[id]?.original_name || props.filesMeta?.[id]?.original_name || `Tệp #${id}`;
}

async function onUploadFieldFiles(key, e) {
  const list = e.target.files;
  if (!list || !list.length) return;
  try {
    const uploaded = await api.upload(list);
    const metaPatch = {};
    const ids = [...fileIdsOf(key)];
    for (const f of uploaded || []) {
      localFilesMeta[f.id] = f;
      metaPatch[f.id] = f;
      ids.push(f.id);
    }
    emit('files-meta', metaPatch);
    setVal(key, ids);
  } catch (err) {
    toast.push(err.message || 'Không tải được tệp.', 'error');
  } finally {
    e.target.value = '';
  }
}

function removeFile(key, fid) {
  setVal(key, fileIdsOf(key).filter((id) => id !== fid));
}

function refVal(key) {
  const v = props.modelValue?.[key];
  if (v && typeof v === 'object') return v.id ?? null;
  return v ?? null;
}

async function searchTableRef(field, q) {
  if (!field.table_id) return;
  tableRefLoading[field.key] = true;
  try {
    const res = await requestsApi.tableOptions(field.table_id, q || '');
    const items = Array.isArray(res) ? res : (res?.items || []);
    tableRefOptions[field.key] = items.map((x) => ({ value: x.id, label: x.label || `#${x.id}` }));
  } catch {
    tableRefOptions[field.key] = [];
  } finally {
    tableRefLoading[field.key] = false;
  }
}

function onSelectTableRef(field, val) {
  if (!val) {
    setVal(field.key, null);
    return;
  }
  const opt = (tableRefOptions[field.key] || []).find((o) => o.value === val);
  setVal(field.key, { id: val, label: opt?.label || `#${val}` });
}

function tableRows(key) {
  const v = props.modelValue?.[key];
  return Array.isArray(v) ? v : [];
}

function addRow(field) {
  const max = field.max_rows || 200;
  const rows = [...tableRows(field.key)];
  if (rows.length >= max) {
    toast.push(`Tối đa ${max} dòng.`, 'warning');
    return;
  }
  const emptyRow = {};
  for (const c of field.columns || []) emptyRow[c.key] = '';
  rows.push(emptyRow);
  setVal(field.key, rows);
}

function removeRow(key, idx) {
  const rows = tableRows(key).filter((_, i) => i !== idx);
  setVal(key, rows);
}

function setCell(key, rIdx, colKey, val) {
  const rows = tableRows(key).map((r, i) => (i === rIdx ? { ...r, [colKey]: val } : r));
  setVal(key, rows);
}

function hasTableTotal(field) {
  return (field.columns || []).some((c) => c.total);
}

function totalsOf(field) {
  return tableColumnTotals(field, tableRows(field.key));
}

const pendingImport = ref(null);
function applyImport(field, parsed, replace) {
  const max = field.max_rows || 200;
  const all = replace ? parsed : [...tableRows(field.key), ...parsed];
  setVal(field.key, all.slice(0, max));
  pendingImport.value = null;
  if (all.length > max) toast.push(`Chỉ giữ ${max} dòng đầu (giới hạn của bảng).`, 'warning');
  else toast.push(`Đã nhập ${parsed.length} dòng từ tệp.`, 'success');
}

async function importTableExcel(field, e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  if (file.size > 3 * 1024 * 1024) {
    toast.push('Tệp vượt quá giới hạn 3 MB.', 'error');
    return;
  }
  try {
    const b64 = await fileToBase64(file);
    const res = await requestsApi.tableParse({ name: file.name, data: b64, columns: field.columns || [] });
    const parsed = Array.isArray(res?.rows) ? res.rows : [];
    if (!parsed.length) {
      toast.push('Không đọc được dòng dữ liệu nào trong tệp.', 'warning');
      return;
    }
    if (res?.warnings?.length) toast.push(res.warnings[0], 'warning');
    // Bảng đang có dữ liệu thì hỏi: thêm vào cuối hay thay toàn bộ.
    if (tableRows(field.key).some((r) => Object.values(r).some((v) => v !== '' && v !== null))) pendingImport.value = { field, rows: parsed };
    else applyImport(field, parsed, true);
  } catch (err) {
    toast.push(err.message || 'Không nhập được tệp bảng.', 'error');
  }
}
</script>

<style scoped>
.df-wrap {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}
.df-item {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}
.df-item.full {
  grid-column: 1 / -1;
}
.df-section-title {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--accent-strong);
  margin: 8px 0 0;
  padding-bottom: 5px;
  border-bottom: 1px solid var(--border);
}
.df-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-soft);
}
.df-req { color: var(--danger); }
.df-badge {
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: var(--r-pill);
  background: var(--info-soft);
  color: var(--info);
}
.df-words {
  font-size: 12px;
  font-style: italic;
  color: var(--ink-faint);
  margin-top: 3px;
}
.df-formula {
  padding: 8px 12px;
  border-radius: var(--r-sm);
  background: var(--surface-2);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
}
.df-help { font-size: 11.5px; color: var(--ink-faint); }
.df-err { font-size: 12px; color: var(--danger); }
.df-files { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.df-file-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  border-radius: var(--r-xs);
  border: 1px solid var(--border);
  background: var(--surface-2);
  font-size: 12px;
}
.df-chip-x {
  border: none;
  background: transparent;
  color: var(--ink-faint);
  padding: 0;
  display: grid;
  place-items: center;
}
.df-upload-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: var(--r-sm);
  border: 1px dashed var(--border-strong);
  background: var(--surface);
  color: var(--ink-soft);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}
.df-upload-btn:hover { border-color: var(--accent); color: var(--accent-strong); }
.df-table-wrap { border: 1px solid var(--border); border-radius: var(--r-sm); overflow: hidden; }
.df-table-scroll { overflow-x: auto; }
.df-table { width: 100%; border-collapse: collapse; min-width: 520px; }
.df-table th,
.df-table td {
  padding: 6px 8px;
  border-bottom: 1px solid var(--border);
  text-align: left;
  font-size: 12.5px;
}
.df-table th { background: var(--surface-2); font-weight: 700; color: var(--ink-soft); }
.df-table tfoot td { background: var(--surface-2); border-bottom: none; }
.df-del-row {
  border: none;
  background: transparent;
  color: var(--ink-faint);
  padding: 4px;
}
.df-del-row:hover { color: var(--danger); }
.df-table-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 10px;
  background: var(--surface-2);
}
@media (max-width: 768px) {
  .df-wrap { grid-template-columns: 1fr; }
}
</style>

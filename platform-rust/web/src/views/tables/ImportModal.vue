<template>
  <BaseModal :open="open" title="Nhập dữ liệu" width="820px" @close="close">
    <template v-if="!rows.length">
      <div class="field-group">
        <label>Tệp Excel (.xlsx, tối đa 3,5 MB) hoặc CSV</label>
        <input type="file" accept=".xlsx,.csv,.tsv,.txt" :disabled="busy" @change="pick" />
      </div>
      <div class="field-group">
        <label>Hoặc dán dữ liệu</label>
        <NInput v-model:value="pasted" type="textarea" :autosize="{ minRows: 4, maxRows: 10 }" />
      </div>
      <div class="opts">
        <NCheckbox v-model:checked="hasHeader">Dòng đầu tiên là tiêu đề cột</NCheckbox>
      </div>
      <BaseButton size="sm" :disabled="!pasted.trim()" :loading="busy" @click="useText(pasted, 'dữ liệu dán')">Đọc dữ liệu dán</BaseButton>
    </template>

    <template v-else>
      <div v-if="sheets.length > 1" class="field-group">
        <label>Trang tính</label>
        <NSelect :value="sheetIndex" :options="sheets.map((s, i) => ({ value: i, label: `${s.name} (${s.total} dòng)` }))" :disabled="busy" @update:value="useSheet" />
      </div>
      <p class="faint">{{ dataRows.length }} dòng dữ liệu. Ghép cột của tệp với cột của bảng (bắt buộc ghép cột “{{ primary?.name }}”).</p>
      <div class="map">
        <div v-for="(h, i) in headers" :key="i" class="map-row">
          <span class="map-h">{{ h }}<small class="faint">{{ dataRows[0]?.[i] }}</small></span>
          <NSelect :value="mapping[i] ?? null" :options="targets" clearable placeholder="Bỏ qua" size="small" style="width: 260px" @update:value="(v) => setMap(i, v)" />
        </div>
      </div>
      <div class="preview" tabindex="0" aria-label="Xem trước dữ liệu">
        <table>
          <caption class="faint">Xem trước {{ Math.min(8, dataRows.length) }} dòng đầu</caption>
          <thead><tr><th v-for="(h, i) in headers" :key="i">{{ h }}</th></tr></thead>
          <tbody><tr v-for="(r, n) in dataRows.slice(0, 8)" :key="n"><td v-for="(h, i) in headers" :key="i">{{ r[i] }}</td></tr></tbody>
        </table>
      </div>
      <div class="opts">
        <NCheckbox v-model:checked="hasHeader">Dòng đầu tiên là tiêu đề cột</NCheckbox>
        <NCheckbox v-if="table.perm?.manage" v-model:checked="addChoices" @update:checked="report = null">Tự thêm lựa chọn mới</NCheckbox>
        <NCheckbox v-model:checked="skipErrors">Bỏ qua dòng lỗi</NCheckbox>
      </div>
      <div v-if="report" class="report">
        <b>{{ report.valid }} dòng hợp lệ, {{ report.errorCount }} dòng lỗi.</b>
        <div v-for="(n, i) in report.newChoices" :key="`n${i}`">Lựa chọn mới — {{ n }}</div>
        <div v-for="(e, i) in report.errors" :key="i" class="err">Dòng {{ e.line }}: {{ e.error }}</div>
      </div>
    </template>

    <p v-if="progress" class="faint" role="status">Đang nhập {{ progress.done }}/{{ progress.total }} dòng…</p>

    <template #footer>
      <BaseButton v-if="rows.length" variant="secondary" :disabled="busy" @click="reset">Chọn tệp khác</BaseButton>
      <BaseButton variant="ghost" :disabled="busy" @click="close">Đóng</BaseButton>
      <BaseButton v-if="rows.length" variant="secondary" :loading="busy" :disabled="!canRun" @click="check">Kiểm tra</BaseButton>
      <BaseButton v-if="report" :loading="busy" :disabled="!report.valid || (report.errorCount > 0 && !skipErrors)" @click="run">Nhập {{ report.valid }} dòng</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import { tablesApi } from '@/api/tables';
import { useToastStore } from '@/stores/toast';
import { fileToBase64, normText } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';

const CHUNK = 2000;

const props = defineProps({
  open: { type: Boolean, default: false },
  table: { type: Object, required: true }
});
const emit = defineEmits(['close', 'imported']);
const toast = useToastStore();

const busy = ref(false);
const pasted = ref('');
const fileName = ref('');
const sheets = ref([]);
const sheetIndex = ref(0);
// `rows` = toàn bộ dòng đọc được từ tệp/dữ liệu dán, CHƯA tách dòng tiêu đề.
const rows = ref([]);
// Dòng 1 của tệp có phải tiêu đề cột không (mặc định bật, như giao diện cũ public/js/modules/tables.js).
// Tắt đi thì cột được đặt tên “Cột n” và dòng 1 cũng là một bản ghi (trước đây bị mất không báo gì).
const hasHeader = ref(true);
const mapping = ref([]);
const addChoices = ref(false);
const skipErrors = ref(false);
const report = ref(null);
const progress = ref(null);

// Bề rộng lấy theo 50 dòng đầu (khớp bản cũ): tệp Excel hay có dòng ngắn hơn hàng tiêu đề.
const width = computed(() => Math.max(0, ...rows.value.slice(0, 50).map((r) => r.length)));
const headers = computed(() =>
  Array.from({ length: width.value }, (_, i) =>
    (hasHeader.value ? String(rows.value[0]?.[i] ?? '').trim() : '') || `Cột ${i + 1}`)
);
const dataRows = computed(() => (hasHeader.value ? rows.value.slice(1) : rows.value));

const usable = computed(() => props.table.columns.filter((c) => !['formula', 'lookup', 'rollup', 'file'].includes(c.type) && !c.readonly));
const primary = computed(() => props.table.columns.find((c) => c.is_primary));
const targets = computed(() => usable.value.map((c) => ({ value: c.id, label: `${c.name} (${c.type_label})`, disabled: mapping.value.includes(c.id) })));
const canRun = computed(() => dataRows.value.length > 0 && mapping.value.includes(primary.value?.id));

function reset() {
  rows.value = [];
  sheets.value = [];
  mapping.value = [];
  pasted.value = '';
  report.value = null;
}
function close() {
  if (!busy.value) emit('close');
}
function setRows(list) {
  const need = hasHeader.value ? 2 : 1;
  if (list.length < need) {
    toast.push(hasHeader.value ? 'Cần ít nhất một dòng tiêu đề và một dòng dữ liệu' : 'Cần ít nhất một dòng dữ liệu', 'danger');
    return;
  }
  rows.value = list;
  report.value = null;
  autoMap();
}
/**
 * Ghép cột tự động. Có tiêu đề: khớp theo tên cột. Không có tiêu đề: ghép theo thứ tự cột
 * (giống bản cũ — cột thứ i của tệp vào cột thứ i của bảng).
 */
function autoMap() {
  if (!hasHeader.value) {
    mapping.value = headers.value.map((_, i) => usable.value[i]?.id ?? null);
    return;
  }
  const used = new Set();
  mapping.value = headers.value.map((h) => {
    const c = usable.value.find((x) => !used.has(x.id) && normText(x.name).trim() === normText(h).trim());
    if (!c) return null;
    used.add(c.id);
    return c.id;
  });
}
function parseDelimited(text) {
  const first = text.split('\n', 1)[0];
  const sep = first.includes('\t') ? '\t' : first.split(';').length > first.split(',').length ? ';' : ',';
  const out = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && !cell) quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); out.push(row); row = []; cell = ''; }
    else if (ch !== '\r') cell += ch;
  }
  row.push(cell);
  out.push(row);
  return out.filter((r) => r.some((c) => c.trim()));
}
function useText(text, name) {
  fileName.value = name;
  sheets.value = [];
  setRows(parseDelimited(text.replace(/^\uFEFF/, '')));
}
function useSheet(i) {
  sheetIndex.value = i;
  setRows(sheets.value[i].rows);
}
async function pick(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  busy.value = true;
  try {
    if (/\.xlsx$/i.test(file.name)) {
      const res = await tablesApi.parseImport(props.table.id, await fileToBase64(file));
      fileName.value = file.name;
      sheets.value = (res.sheets || []).filter((s) => s.rows.length);
      if (sheets.value.length) useSheet(0);
      else toast.push('Tệp không có dữ liệu', 'danger');
    } else {
      useText(await file.text(), file.name);
    }
  } catch (err) {
    toast.push(err.message, 'danger');
  } finally {
    busy.value = false;
  }
}
function setMap(i, v) {
  mapping.value[i] = v;
  report.value = null;
}
function chunks() {
  const data = dataRows.value;
  // Số dòng báo lỗi phải khớp số dòng trong tệp: có tiêu đề thì dữ liệu bắt đầu ở dòng 2, không thì dòng 1.
  const first = hasHeader.value ? 2 : 1;
  const out = [];
  for (let i = 0; i < data.length; i += CHUNK) {
    out.push({ rows: data.slice(i, i + CHUNK), mapping: mapping.value.map((m) => m || null), start_line: i + first, add_choices: addChoices.value, file_name: fileName.value });
  }
  return out;
}
async function check() {
  busy.value = true;
  try {
    const r = { valid: 0, errorCount: 0, errors: [], newChoices: [] };
    const news = {};
    for (const body of chunks()) {
      const res = await tablesApi.importRows(props.table.id, { ...body, dry_run: true });
      r.valid += res.valid;
      r.errorCount += res.error_count;
      r.errors = r.errors.concat(res.errors || []).slice(0, 200);
      for (const [cid, labels] of Object.entries(res.new_choices || {})) news[cid] = new Set([...(news[cid] || []), ...labels]);
    }
    r.newChoices = Object.entries(news).map(([cid, set]) => `${props.table.columns.find((c) => c.id === Number(cid))?.name}: ${[...set].join(', ')}`);
    report.value = r;
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}
async function run() {
  busy.value = true;
  let created = 0;
  let skipped = 0;
  progress.value = { done: 0, total: dataRows.value.length };
  try {
    for (const body of chunks()) {
      const res = await tablesApi.importRows(props.table.id, { ...body, skip_errors: skipErrors.value });
      created += res.created;
      skipped += res.skipped || 0;
      progress.value = { done: progress.value.done + body.rows.length, total: progress.value.total };
    }
    toast.push(`Đã nhập ${created} bản ghi${skipped ? `, bỏ qua ${skipped} dòng` : ''}`, 'ok');
    emit('imported');
    emit('close');
  } catch (e) {
    toast.push(created ? `${e.message} (đã nhập ${created} bản ghi trước khi lỗi)` : e.message, 'danger');
    if (created) { emit('imported'); reset(); }
  } finally {
    busy.value = false;
    progress.value = null;
  }
}

// Đổi lựa chọn tiêu đề: ghép lại cột và bỏ kết quả kiểm tra cũ (số dòng/sẽ nhập đã khác).
watch(hasHeader, () => {
  report.value = null;
  if (rows.value.length) autoMap();
});
watch(() => props.open, (o) => { if (o) { hasHeader.value = true; reset(); } });
</script>

<style scoped>
.map { max-height: 300px; overflow: auto; }
.map-row { display: flex; gap: 10px; justify-content: space-between; align-items: center; padding: 6px 0; border-bottom: 1px solid var(--border); flex-wrap: wrap; }
.map-h { display: flex; flex-direction: column; max-width: 320px; overflow: hidden; white-space: nowrap; }
.preview { max-height: 220px; overflow: auto; margin-top: 10px; }
.preview table { border-collapse: collapse; font-size: 12px; }
.preview caption { text-align: left; font-size: 12px; }
.preview th, .preview td { border: 1px solid var(--border); padding: 3px 8px; white-space: nowrap; max-width: 200px; overflow: hidden; text-overflow: ellipsis; }
.opts { display: flex; flex-wrap: wrap; gap: 16px; margin: 12px 0; }
.report { max-height: 200px; overflow: auto; font-size: 13px; }
.err { color: #dc2626; }
</style>

<template>
  <BaseModal :open="open" title="Nhập dữ liệu" width="820px" @close="close">
    <template v-if="!rows.length">
      <div class="field-group">
        <label>Tệp Excel (.xlsx, tối đa 3,5 MB) hoặc CSV</label>
        <input type="file" accept=".xlsx,.csv,.tsv,.txt" :disabled="busy" @change="pick" />
      </div>
      <div class="field-group">
        <label>Hoặc dán dữ liệu (dòng đầu là tiêu đề)</label>
        <NInput v-model:value="pasted" type="textarea" :autosize="{ minRows: 4, maxRows: 10 }" />
      </div>
      <BaseButton size="sm" :disabled="!pasted.trim()" :loading="busy" @click="useText(pasted, 'dữ liệu dán')">Đọc dữ liệu dán</BaseButton>
    </template>

    <template v-else>
      <div v-if="sheets.length > 1" class="field-group">
        <label>Trang tính</label>
        <NSelect :value="sheetIndex" :options="sheets.map((s, i) => ({ value: i, label: `${s.name} (${s.total} dòng)` }))" :disabled="busy" @update:value="useSheet" />
      </div>
      <p class="faint">{{ rows.length - 1 }} dòng dữ liệu. Ghép cột của tệp với cột của bảng (bắt buộc ghép cột “{{ primary?.name }}”).</p>
      <div class="map">
        <div v-for="(h, i) in rows[0]" :key="i" class="map-row">
          <span class="map-h">{{ h || `Cột ${i + 1}` }}<small class="faint">{{ rows[1]?.[i] }}</small></span>
          <NSelect :value="mapping[i] ?? null" :options="targets" clearable placeholder="Bỏ qua" size="small" style="width: 260px" @update:value="(v) => setMap(i, v)" />
        </div>
      </div>
      <div class="opts">
        <NCheckbox v-if="table.perm?.manage" v-model:checked="addChoices" @update:checked="report = null">Tự thêm lựa chọn mới</NCheckbox>
        <NCheckbox v-model:checked="skipErrors">Bỏ qua dòng lỗi</NCheckbox>
      </div>
      <div v-if="report" class="report">
        <b>{{ report.valid }} dòng hợp lệ, {{ report.errorCount }} dòng lỗi.</b>
        <div v-for="(n, i) in report.newChoices" :key="`n${i}`">Lựa chọn mới — {{ n }}</div>
        <div v-for="(e, i) in report.errors" :key="i" class="err">Dòng {{ e.line }}: {{ e.error }}</div>
      </div>
    </template>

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
const rows = ref([]);
const mapping = ref([]);
const addChoices = ref(false);
const skipErrors = ref(false);
const report = ref(null);

const usable = computed(() => props.table.columns.filter((c) => c.type !== 'formula' && c.type !== 'file'));
const primary = computed(() => props.table.columns.find((c) => c.is_primary));
const targets = computed(() => usable.value.map((c) => ({ value: c.id, label: `${c.name} (${c.type_label})`, disabled: mapping.value.includes(c.id) })));
const canRun = computed(() => rows.value.length > 1 && mapping.value.includes(primary.value?.id));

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
  if (list.length < 2) {
    toast.push('Cần ít nhất một dòng tiêu đề và một dòng dữ liệu', 'danger');
    return;
  }
  rows.value = list;
  report.value = null;
  const used = new Set();
  mapping.value = list[0].map((h) => {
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
  const data = rows.value.slice(1);
  const out = [];
  for (let i = 0; i < data.length; i += CHUNK) {
    out.push({ rows: data.slice(i, i + CHUNK), mapping: mapping.value.map((m) => m || null), start_line: i + 2, add_choices: addChoices.value, file_name: fileName.value });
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
  try {
    for (const body of chunks()) {
      const res = await tablesApi.importRows(props.table.id, { ...body, skip_errors: skipErrors.value });
      created += res.created;
    }
    toast.push(`Đã nhập ${created} bản ghi`, 'ok');
    emit('imported');
    emit('close');
  } catch (e) {
    toast.push(created ? `${e.message} (đã nhập ${created} bản ghi trước khi lỗi)` : e.message, 'danger');
    if (created) { emit('imported'); reset(); }
  } finally {
    busy.value = false;
  }
}

watch(() => props.open, (o) => { if (o) reset(); });
</script>

<style scoped>
.map { max-height: 300px; overflow: auto; }
.map-row { display: flex; gap: 10px; justify-content: space-between; align-items: center; padding: 6px 0; border-bottom: 1px solid var(--border); flex-wrap: wrap; }
.map-h { display: flex; flex-direction: column; max-width: 320px; overflow: hidden; white-space: nowrap; }
.opts { display: flex; gap: 16px; margin: 12px 0; }
.report { max-height: 200px; overflow: auto; font-size: 13px; }
.err { color: #dc2626; }
</style>

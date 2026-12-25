<template>
  
    <PageHeader title="Nhập văn bản từ Excel" subtitle="Nhập hàng loạt văn bản đến hoặc văn bản đi đã phát hành">
      <template #actions>
        <RouterLink to="/docs"><BaseButton variant="ghost"><AppIcon name="arrowLeft" :size="14" /><span>Văn thư</span></BaseButton></RouterLink>
        <BaseButton variant="secondary" @click="downloadTpl">Tải mẫu .xlsx</BaseButton>
      </template>
    </PageHeader>
    <section class="di-card">
      <div class="field-row">
        <div class="field-group"><label>Loại sổ</label><NSelect v-model:value="kind" :options="[{ value: 'in', label: 'Văn bản đến' }, { value: 'out', label: 'Văn bản đi đã phát hành' }]" /></div>
        <div class="field-group"><label>Chọn tệp .xlsx</label><input type="file" accept=".xlsx" @change="onFile" /></div>
      </div>
      <BaseButton variant="primary" :disabled="!fileId" :loading="checking" @click="doPreview">Xem trước</BaseButton>
    </section>
    <section v-if="preview" class="di-card" style="margin-top: 14px">
      <div style="display: flex; gap: 14px; align-items: center; flex-wrap: wrap; margin-bottom: 10px">
        <span>Tổng: <b>{{ preview.total }}</b></span>
        <span style="color: var(--ok)">Hợp lệ: <b>{{ preview.ok }}</b></span>
        <span style="color: var(--danger)">Lỗi: <b>{{ preview.errors }}</b></span>
        <span style="color: var(--warn)">Nghi trùng: <b>{{ preview.duplicates }}</b></span>
        <BaseButton variant="primary" style="margin-left: auto" :loading="committing" @click="doCommit">Ghi vào sổ</BaseButton>
      </div>
      <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 10px; align-items: center">
        <button v-for="g in groups" :key="g.key" type="button" :class="['di-chip', { active: group === g.key }]" :aria-pressed="group === g.key" @click="group = g.key">{{ g.label }} ({{ g.rows.length }})</button>
        <NCheckbox v-model:checked="skipDup" style="margin-left: auto">Bỏ qua dòng nghi trùng khi ghi</NCheckbox>
      </div>
      <DataTable :columns="cols" :rows="shown" row-key="row" :clickable="false">
        <template #cell-errors="{ row }">
          <div v-for="(e, i) in row.errors || []" :key="`e${i}`" class="di-err">{{ e }}</div>
          <div v-for="(w, i) in row.warnings || []" :key="`w${i}`" class="di-warn">{{ w }}</div>
          <span v-if="!(row.errors || []).length && !(row.warnings || []).length">—</span>
        </template>
        <template #cell-duplicate="{ row }">{{ row.duplicate ? 'Có' : '' }}</template>
      </DataTable>
    </section>
  
</template>

<script setup>
import { computed, ref } from 'vue';
import { fmtDate } from '@/utils/format';
import { RouterLink } from 'vue-router';
import { NCheckbox, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import DataTable from '@/components/ui/DataTable.vue';

const toast = useToastStore();
const kind = ref('in');
const fileId = ref(null);
const preview = ref(null);
const checking = ref(false);
const committing = ref(false);
const group = ref('all');
const skipDup = ref(true);
const meta = ref(null);
docsApi.meta().then((m) => { meta.value = m; }).catch(() => {});
// Trường máy chủ tự đặt khi ghi, không phải dữ liệu trong tệp.
const HIDDEN = ['status', 'year'];
const show = (k, v) => {
  if (v === null || v === undefined || v === '') return '—';
  if (/_date$/.test(k)) return fmtDate(v);
  if (k === 'type_code') return (meta.value?.types || []).find((t) => t.code === v)?.name || v;
  if (k === 'secrecy') return meta.value?.secrecy?.[v] || v;
  if (k === 'urgency') return meta.value?.urgency?.[v] || (v === 'normal' ? 'Thường' : v);
  return v;
};
const FIELDS = {
  auto_number: 'Số (tự cấp)', number: 'Số',
  received_date: 'Ngày đến', symbol: 'Số ký hiệu', doc_date: 'Ngày văn bản', issuer: 'Cơ quan ban hành', issued_date: 'Ngày ban hành', type_code: 'Loại',
  summary: 'Trích yếu', urgency: 'Độ khẩn', secrecy: 'Độ mật', pages: 'Số trang', due_date: 'Hạn xử lý', recipients: 'Nơi nhận', note: 'Ghi chú'
};
// Cột theo đúng dữ liệu máy chủ đọc được từ tệp; nhãn lạ giữ nguyên tên trường.
const cols = computed(() => {
  const keys = [...new Set((preview.value?.rows || []).flatMap((r) => Object.keys(r.data || {}).filter((k) => !HIDDEN.includes(k) && r.data[k] !== null && r.data[k] !== '')))];
  return [
    { key: 'row', label: 'Dòng', width: 70 },
    ...keys.map((k) => ({ key: k, label: FIELDS[k] || k, width: k === 'summary' ? 240 : 130 })),
    { key: 'errors', label: 'Lỗi, cảnh báo', width: 240 },
    { key: 'duplicate', label: 'Trùng', width: 75 }
  ];
});
const flat = computed(() => (preview.value?.rows || []).map((r) => ({ ...Object.fromEntries(Object.entries(r.data || {}).map(([k, v]) => [k, show(k, v)])), row: r.row, errors: r.errors, warnings: r.warnings, duplicate: r.duplicate })));
const groups = computed(() => [
  { key: 'all', label: 'Tất cả', rows: flat.value },
  { key: 'ok', label: 'Hợp lệ', rows: flat.value.filter((r) => !r.errors?.length) },
  { key: 'error', label: 'Lỗi', rows: flat.value.filter((r) => r.errors?.length) },
  { key: 'dup', label: 'Nghi trùng', rows: flat.value.filter((r) => r.duplicate) }
]);
const shown = computed(() => groups.value.find((g) => g.key === group.value)?.rows || []);

async function downloadTpl() { try { await docsApi.importTemplate(kind.value); } catch (e) { toast.push(e.message, 'error'); } }
async function onFile(e) {
  const f = e.target.files?.[0];
  if (!f) return;
  try { const r = await api.upload([f]); fileId.value = r?.[0]?.id || null; } catch (err) { toast.push(err.message, 'error'); }
}
async function doPreview() {
  checking.value = true;
  try { preview.value = await docsApi.importPreview({ kind: kind.value, file_id: fileId.value }); }
  catch (e) { toast.push(e.message, 'error'); }
  finally { checking.value = false; }
}
async function doCommit() {
  committing.value = true;
  try { const r = await docsApi.importCommit({ kind: kind.value, file_id: fileId.value, skip_warnings: skipDup.value }); toast.push(`Đã nhập ${r?.created || 0} văn bản.`, 'success'); preview.value = null; }
  catch (e) { toast.push(e.message, 'error'); }
  finally { committing.value = false; }
}
</script>

<style scoped>
.di-chip { padding: 4px 10px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); font-size: 12.5px; }
.di-chip.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); font-weight: 600; }
.di-err { color: var(--danger); }
.di-warn { color: var(--warn); }
.di-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 18px 20px; }
</style>

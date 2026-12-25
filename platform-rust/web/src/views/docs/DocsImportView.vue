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
      <DataTable :columns="cols" :rows="preview.rows || []" row-key="row" :clickable="false">
        <template #cell-summary="{ row }">{{ row.data?.summary || '—' }}</template>
        <template #cell-errors="{ row }">{{ [...(row.errors || []), ...(row.warnings || [])].join('; ') || '—' }}</template>
        <template #cell-duplicate="{ row }">{{ row.duplicate ? 'Có' : '' }}</template>
      </DataTable>
    </section>
  
</template>

<script setup>
import { ref } from 'vue';
import { RouterLink } from 'vue-router';
import { NSelect } from 'naive-ui';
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
const cols = [
  { key: 'row', label: 'Dòng', width: 70 },
  { key: 'summary', label: 'Trích yếu', minWidth: 220 },
  { key: 'errors', label: 'Lỗi, cảnh báo', minWidth: 220 },
  { key: 'duplicate', label: 'Trùng', width: 75 }
];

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
  try { const r = await docsApi.importCommit({ kind: kind.value, file_id: fileId.value, skip_warnings: true }); toast.push(`Đã nhập ${r?.created || 0} văn bản.`, 'success'); preview.value = null; }
  catch (e) { toast.push(e.message, 'error'); }
  finally { committing.value = false; }
}
</script>

<style scoped>
.di-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 18px 20px; }
</style>

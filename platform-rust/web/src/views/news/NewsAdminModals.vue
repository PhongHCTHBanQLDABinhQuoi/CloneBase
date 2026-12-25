<template>
  <!-- Review Queue -->
  <BaseModal :open="mode === 'review'" title="Hàng chờ kiểm duyệt bài viết" width="760px" @close="$emit('close')">
    <DataTable :columns="revCols" :rows="reviewRows" :clickable="false" :pagination="false">
      <template #cell-_actions="{ row }">
        <div style="display: flex; gap: 4px">
          <BaseButton variant="primary" size="sm" @click="doReview(row.id, 'approve')">Duyệt</BaseButton>
          <BaseButton variant="danger" size="sm" @click="returnId = row.id">Trả lại</BaseButton>
        </div>
      </template>
    </DataTable>
  </BaseModal>

  <!-- Trash (FIXED: restore/purge by kind!) -->
  <BaseModal :open="mode === 'trash'" title="Thùng rác (tự xóa sau 30 ngày)" width="760px" @close="$emit('close')">
    <DataTable :columns="trashCols" :rows="trashRows" :clickable="false" :pagination="false">
      <template #cell-_actions="{ row }">
        <div style="display: flex; gap: 4px">
          <BaseButton variant="secondary" size="sm" @click="restore(row)">Khôi phục</BaseButton>
          <BaseButton variant="danger" size="sm" @click="purgeTarget = row">Xóa vĩnh viễn</BaseButton>
        </div>
      </template>
    </DataTable>
  </BaseModal>

  <!-- Categories CRUD -->
  <BaseModal :open="mode === 'categories'" title="Quản lý chuyên mục bảng tin" width="640px" @close="$emit('close')">
    <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px">
      <NInput v-model:value="catForm.name" placeholder="Tên chuyên mục..." style="flex: 1" />
      <NCheckbox v-model:checked="catForm.review_required">Cần duyệt</NCheckbox>
      <BaseButton variant="primary" :disabled="!catForm.name.trim()" @click="saveCat">Thêm</BaseButton>
    </div>
    <DataTable :columns="catCols" :rows="categories" :clickable="false" :pagination="false">
      <template #cell-review_required="{ row }">{{ row.review_required ? 'Có' : 'Không' }}</template>
      <template #cell-_actions="{ row }"><BaseButton variant="ghost" size="sm" @click="delCat(row.id)">Xóa</BaseButton></template>
    </DataTable>
  </BaseModal>

  <!-- Interaction Report -->
  <BaseModal :open="mode === 'report'" title="Báo cáo tương tác bảng tin" width="760px" @close="$emit('close')">
    <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 12px">
      <NDatePicker v-model:formatted-value="repForm.from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" />
      <NDatePicker v-model:formatted-value="repForm.to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" />
      <BaseButton variant="primary" size="sm" @click="loadReport">Xem</BaseButton>
      <BaseButton variant="secondary" size="sm" @click="exportReport">Xuất Excel</BaseButton>
    </div>
    <div v-if="reportData" class="nam-tiles">
      <StatTile label="Tổng bài" :value="reportData.totals?.posts ?? 0" />
      <StatTile label="Lượt xem" :value="reportData.totals?.views ?? 0" tone="info" />
      <StatTile label="Lượt thích" :value="reportData.totals?.likes ?? 0" tone="accent" />
      <StatTile label="Bình luận" :value="reportData.totals?.comments ?? 0" tone="done" />
    </div>
  </BaseModal>

  <ConfirmModal :open="!!returnId" title="Trả lại bài viết" reason-mode="required" ok-text="Trả lại" danger @close="returnId = null" @confirm="confirmReturn" />
  <ConfirmModal :open="!!purgeTarget" title="Xóa vĩnh viễn" message="Thao tác này không thể hoàn tác!" ok-text="Xóa vĩnh viễn" danger @close="purgeTarget = null" @confirm="confirmPurge" />
</template>

<script setup>
import { reactive, ref, watch } from 'vue';
import { NCheckbox, NDatePicker, NInput } from 'naive-ui';
import { newsApi } from '@/api/news';
import { useToastStore } from '@/stores/toast';
import { todayIso, yearStartIso } from '@/utils/format';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatTile from '@/components/ui/StatTile.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';

const props = defineProps({
  mode: { type: String, default: '' },
  categories: { type: Array, default: () => [] }
});
const emit = defineEmits(['close', 'changed']);
const toast = useToastStore();

const reviewRows = ref([]);
const trashRows = ref([]);
const returnId = ref(null);
const purgeTarget = ref(null);
const catForm = reactive({ name: '', review_required: false });
const repForm = reactive({ from: yearStartIso(), to: todayIso() });
const reportData = ref(null);

const revCols = [
  { key: 'title', label: 'Tiêu đề', minWidth: 200 },
  { key: 'author_name', label: 'Tác giả', width: 130 },
  { key: '_actions', label: 'Thao tác', width: 165, sortable: false }
];
const trashCols = [
  { key: 'type_name', label: 'Loại', width: 110 },
  { key: 'title', label: 'Tiêu đề', minWidth: 200 },
  { key: 'days_left', label: 'Còn (ngày)', width: 95, align: 'right' },
  { key: '_actions', label: 'Thao tác', width: 200, sortable: false }
];
const catCols = [
  { key: 'name', label: 'Chuyên mục', minWidth: 200 },
  { key: 'post_count', label: 'Số bài', width: 85, align: 'right' },
  { key: 'review_required', label: 'Duyệt trước', width: 105 },
  { key: '_actions', label: '', width: 80, sortable: false }
];

async function loadReview() { const r = await newsApi.reviewQueue().catch(() => []); reviewRows.value = Array.isArray(r) ? r : (r?.items || []); }
async function loadTrash() { const r = await newsApi.trash().catch(() => ({})); trashRows.value = r?.items || (Array.isArray(r) ? r : []); }
async function loadReport() { reportData.value = await newsApi.report({ ...repForm }).catch(() => null); }

watch(() => props.mode, (m) => {
  if (m === 'review') loadReview();
  else if (m === 'trash') loadTrash();
  else if (m === 'report') loadReport();
});

async function doReview(id, action, note = '') {
  try { await newsApi.reviewPost(id, action, note); toast.push('Đã xử lý duyệt.', 'success'); loadReview(); emit('changed'); }
  catch (e) { toast.push(e.message, 'error'); }
}
async function confirmReturn(note) { await doReview(returnId.value, 'return', note); returnId.value = null; }
async function restore(row) { try { await newsApi.trashRestore(row.kind || 'post', row.id); toast.push('Đã khôi phục.', 'success'); loadTrash(); emit('changed'); } catch (e) { toast.push(e.message, 'error'); } }
async function confirmPurge() { try { await newsApi.trashPurge(purgeTarget.value.kind || 'post', purgeTarget.value.id); purgeTarget.value = null; loadTrash(); } catch (e) { toast.push(e.message, 'error'); } }
async function saveCat() { try { await newsApi.createCategory({ ...catForm }); catForm.name = ''; catForm.review_required = false; emit('changed'); } catch (e) { toast.push(e.message, 'error'); } }
async function delCat(cid) { try { await newsApi.deleteCategory(cid); emit('changed'); } catch (e) { toast.push(e.message, 'error'); } }
async function exportReport() { try { await newsApi.exportReport({ ...repForm }); } catch (e) { toast.push(e.message, 'error'); } }
</script>

<style scoped>
.nam-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
@media (max-width: 720px) { .nam-tiles { grid-template-columns: repeat(2, 1fr); } }
</style>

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
  <BaseModal :open="mode === 'categories'" title="Quản lý chuyên mục bảng tin" width="760px" @close="$emit('close')">
    <fieldset class="nam-form">
      <legend>{{ catForm.id ? 'Sửa chuyên mục' : 'Thêm chuyên mục' }}</legend>
      <div class="field-row">
        <div class="field-group"><label>Tên *</label><NInput v-model:value="catForm.name" placeholder="Tên chuyên mục..." /></div>
        <div class="field-group nam-narrow"><label>Thứ tự</label><NInputNumber v-model:value="catForm.sort_order" :min="0" clearable /></div>
        <div class="field-group nam-narrow"><label for="nam-color">Màu</label><input id="nam-color" v-model="catForm.color" type="color" class="nam-color" /></div>
      </div>
      <div class="field-group"><label>Mô tả</label><NInput v-model:value="catForm.description" /></div>
      <NCheckbox v-model:checked="catForm.review_required">Duyệt bài trước khi đăng</NCheckbox>
      <div v-if="catForm.review_required" class="field-group" style="margin-top: 8px"><label>Người duyệt</label><UserSelect v-model="catForm.reviewer_ids" multiple /></div>
      <div class="nam-row">
        <BaseButton variant="primary" size="sm" :disabled="!catForm.name.trim()" @click="saveCat">{{ catForm.id ? 'Lưu' : 'Thêm' }}</BaseButton>
        <BaseButton v-if="catForm.id" variant="ghost" size="sm" @click="resetCat">Hủy sửa</BaseButton>
      </div>
    </fieldset>
    <DataTable :columns="catCols" :rows="categories" :clickable="false" :pagination="false">
      <template #cell-name="{ row }">
        <span class="nam-dot" :style="{ background: row.color || 'var(--border-strong)' }" aria-hidden="true" /> <b>{{ row.name }}</b>
        <div v-if="row.description" class="faint">{{ row.description }}</div>
      </template>
      <template #cell-review_required="{ row }">
        {{ row.review_required ? 'Có' : 'Không' }}
        <div v-if="row.review_required && row.reviewer_ids?.length" class="faint">{{ row.reviewer_ids.map((i) => dir.userName(i)).join(', ') }}</div>
      </template>
      <template #cell-_actions="{ row }">
        <BaseButton variant="ghost" size="sm" @click="editCat(row)">Sửa</BaseButton>
        <BaseButton variant="ghost" size="sm" @click="delCat(row.id)">Xóa</BaseButton>
      </template>
    </DataTable>
  </BaseModal>

  <!-- Interaction Report -->
  <BaseModal :open="mode === 'report'" title="Báo cáo tương tác bảng tin" width="880px" @close="$emit('close')">
    <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 12px">
      <NDatePicker v-model:formatted-value="repForm.from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" />
      <NDatePicker v-model:formatted-value="repForm.to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" />
      <NSelect v-model:value="repForm.category_id" :options="categories.map((c) => ({ value: c.id, label: c.name }))" clearable placeholder="Chuyên mục" style="width: 170px" />
      <NSelect v-model:value="repForm.type" :options="TYPE_OPTS" clearable placeholder="Loại bài" style="width: 140px" />
      <BaseButton variant="primary" size="sm" @click="loadReport(1)">Xem</BaseButton>
      <BaseButton variant="secondary" size="sm" @click="exportReport">Xuất Excel</BaseButton>
    </div>
    <div v-if="reportData" class="nam-tiles">
      <StatTile label="Tổng bài" :value="reportData.totals?.posts ?? 0" />
      <StatTile label="Lượt xem" :value="reportData.totals?.views ?? 0" tone="info" />
      <StatTile label="Lượt thích" :value="reportData.totals?.likes ?? 0" tone="accent" />
      <StatTile label="Bình luận" :value="reportData.totals?.comments ?? 0" tone="done" />
    </div>
    <template v-if="reportData">
      <h4 class="nam-h">Số bài theo {{ reportData.group === 'day' ? 'ngày' : 'tháng' }}</h4>
      <p v-if="!reportData.byTime?.length" class="faint">Không có bài trong khoảng đã chọn.</p>
      <ul v-else class="nam-chart">
        <li v-for="b in reportData.byTime" :key="b.key">
          <span class="nam-lbl tabular">{{ b.key }}</span>
          <span class="nam-bar"><span :style="{ width: `${barPct(b.posts)}%` }" /></span>
          <span class="tabular">{{ b.posts }} bài · {{ b.views }} lượt mở</span>
        </li>
      </ul>

      <h4 class="nam-h">Bài nổi bật</h4>
      <ol class="nam-featured">
        <li v-for="x in reportData.featured || []" :key="x.id"><b>{{ x.title }}</b> <span class="faint">{{ x.viewers }} người xem · {{ x.likes }} thích · {{ x.comments }} bình luận</span></li>
      </ol>

      <h4 class="nam-h">Theo chuyên mục</h4>
      <DataTable :columns="byCatCols" :rows="reportData.byCategory || []" :clickable="false" :pagination="false" />

      <h4 class="nam-h">Theo bài ({{ reportData.total || 0 }})</h4>
      <DataTable :columns="byPostCols" :rows="reportData.rows || []" :clickable="false" :pagination="false" />
      <div v-if="(reportData.total || 0) > (reportData.size || 20)" class="nam-row">
        <BaseButton variant="secondary" size="sm" :disabled="reportData.page <= 1" @click="loadReport(reportData.page - 1)">Trước</BaseButton>
        <span class="faint tabular">Trang {{ reportData.page }} / {{ Math.ceil(reportData.total / reportData.size) }}</span>
        <BaseButton variant="secondary" size="sm" :disabled="reportData.page * reportData.size >= reportData.total" @click="loadReport(reportData.page + 1)">Sau</BaseButton>
      </div>
    </template>
  </BaseModal>

  <ConfirmModal :open="!!returnId" title="Trả lại bài viết" reason-mode="required" ok-text="Trả lại" danger @close="returnId = null" @confirm="confirmReturn" />
  <ConfirmModal :open="!!purgeTarget" title="Xóa vĩnh viễn" message="Thao tác này không thể hoàn tác!" ok-text="Xóa vĩnh viễn" danger @close="purgeTarget = null" @confirm="confirmPurge" />
</template>

<script setup>
import { reactive, ref, watch } from 'vue';
import { NCheckbox, NDatePicker, NInput, NInputNumber, NSelect } from 'naive-ui';
import { newsApi } from '@/api/news';
import { useToastStore } from '@/stores/toast';
import { fmtDateTime, todayIso, yearStartIso } from '@/utils/format';
import { useDirectoryStore } from '@/stores/directory';
import UserSelect from '@/components/shared/UserSelect.vue';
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
const dir = useDirectoryStore();
const TYPE_OPTS = [
  { value: 'post', label: 'Tin tức' }, { value: 'announcement', label: 'Thông báo' }, { value: 'event', label: 'Sự kiện' },
  { value: 'poll', label: 'Bình chọn' }, { value: 'question', label: 'Hỏi – đáp' }, { value: 'idea', label: 'Sáng kiến' }
];
const EMPTY_CAT = { id: null, name: '', description: '', color: '#2563eb', sort_order: null, review_required: false, reviewer_ids: [] };

const reviewRows = ref([]);
const trashRows = ref([]);
const returnId = ref(null);
const purgeTarget = ref(null);
const catForm = reactive({ ...EMPTY_CAT });
const repForm = reactive({ from: yearStartIso(), to: todayIso(), category_id: null, type: null });
const reportData = ref(null);

const revCols = [
  { key: 'title', label: 'Tiêu đề', minWidth: 200 },
  { key: 'place', label: 'Nơi đăng', width: 130 },
  { key: 'author_name', label: 'Tác giả', width: 130 },
  { key: 'sent', label: 'Gửi lúc', width: 135 },
  { key: 'scheduled_at', label: 'Hẹn đăng', width: 135 },
  { key: '_actions', label: 'Thao tác', width: 165, sortable: false }
];
const trashCols = [
  { key: 'type_name', label: 'Loại', width: 110 },
  { key: 'title', label: 'Tiêu đề', minWidth: 200 },
  { key: 'author_name', label: 'Tác giả', width: 130 },
  { key: 'deleted_by_name', label: 'Người xóa', width: 130 },
  { key: 'days_left', label: 'Còn (ngày)', width: 95, align: 'right' },
  { key: '_actions', label: 'Thao tác', width: 200, sortable: false }
];
const catCols = [
  { key: 'name', label: 'Chuyên mục', minWidth: 200 },
  { key: 'post_count', label: 'Số bài', width: 85, align: 'right' },
  { key: 'review_required', label: 'Duyệt trước', width: 105 },
  { key: '_actions', label: '', width: 80, sortable: false }
];

async function loadReview() {
  const r = await newsApi.reviewQueue().catch(() => []);
  // Bài "hẹn đăng" là bài có giờ đăng ở sau lúc gửi duyệt.
  reviewRows.value = (Array.isArray(r) ? r : (r?.items || [])).map((x) => ({
    ...x,
    place: x.channel_name ? `Kênh ${x.channel_name}` : x.category_name || 'Bảng tin chung',
    sent: fmtDateTime(x.submitted_at),
    scheduled_at: x.publish_at && x.publish_at > (x.submitted_at || '') ? fmtDateTime(x.publish_at) : '—'
  }));
}
async function loadTrash() { const r = await newsApi.trash().catch(() => ({})); trashRows.value = r?.items || (Array.isArray(r) ? r : []); }
const repQuery = () => ({ from: repForm.from, to: repForm.to, category_id: repForm.category_id || '', type: repForm.type || '' });
async function loadReport(page = 1) {
  try { reportData.value = await newsApi.report({ ...repQuery(), page }); } catch (e) { reportData.value = null; toast.push(e.message, 'error'); }
}
const barPct = (n) => Math.round((n * 100) / Math.max(1, ...(reportData.value?.byTime || []).map((b) => b.posts)));
const num = (key, label) => ({ key, label, width: 90, align: 'right' });
const byCatCols = [{ key: 'key', label: 'Chuyên mục', minWidth: 160 }, num('posts', 'Số bài'), num('viewers', 'Người xem'), num('likes', 'Thích'), num('comments', 'Bình luận')];
const byPostCols = [{ key: 'title', label: 'Tiêu đề', minWidth: 200 }, { key: 'type_name', label: 'Loại', width: 100 }, num('viewers', 'Người xem'), num('likes', 'Thích'), num('comments', 'Bình luận')];

watch(() => props.mode, (m) => {
  if (m === 'review') loadReview();
  else if (m === 'categories') { dir.load(); resetCat(); }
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
function resetCat() { Object.assign(catForm, EMPTY_CAT, { reviewer_ids: [] }); }
function editCat(c) { Object.assign(catForm, EMPTY_CAT, { id: c.id, name: c.name, description: c.description || '', color: c.color || EMPTY_CAT.color, sort_order: c.sort_order ?? null, review_required: Boolean(c.review_required), reviewer_ids: [...(c.reviewer_ids || [])] }); }
async function saveCat() {
  const { id, ...body } = catForm;
  if (body.sort_order === null) delete body.sort_order;
  try {
    if (id) await newsApi.updateCategory(id, body); else await newsApi.createCategory(body);
    resetCat(); emit('changed');
  } catch (e) { toast.push(e.message, 'error'); }
}
async function delCat(cid) { try { await newsApi.deleteCategory(cid); emit('changed'); } catch (e) { toast.push(e.message, 'error'); } }
async function exportReport() { try { await newsApi.exportReport(repQuery()); } catch (e) { toast.push(e.message, 'error'); } }
</script>

<style scoped>
.nam-form { border: 1px solid var(--border); border-radius: var(--r); padding: 10px 12px; margin: 0 0 12px; min-width: 0; }
.nam-form legend { font-size: 13px; font-weight: 600; padding: 0 4px; }
.nam-narrow { max-width: 120px; }
.nam-color { width: 56px; height: 34px; border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface); }
.nam-row { display: flex; gap: 8px; align-items: center; margin-top: 8px; flex-wrap: wrap; }
.nam-dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; }
.nam-h { margin: 16px 0 8px; font-size: 13.5px; }
.nam-chart { list-style: none; margin: 0; padding: 0; font-size: 12.5px; }
.nam-chart li { display: flex; gap: 8px; align-items: center; margin-bottom: 4px; }
.nam-lbl { min-width: 76px; }
.nam-bar { flex: 1; height: 9px; border-radius: 9px; background: var(--surface-3); overflow: hidden; }
.nam-bar span { display: block; height: 100%; background: var(--accent); }
.nam-featured { margin: 0; padding-left: 20px; font-size: 13px; }
.nam-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
@media (max-width: 720px) { .nam-tiles { grid-template-columns: repeat(2, 1fr); } }
</style>

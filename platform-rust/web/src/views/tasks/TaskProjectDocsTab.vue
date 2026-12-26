<template>
  <div class="pdoc-wrap">
    <aside class="pdoc-side">
      <div class="pdoc-side-head">
        <b>Thư mục</b>
        <BaseButton v-if="canUpload" variant="ghost" size="sm" :aria-label="activeFolderId === null ? 'Tạo thư mục' : 'Tạo thư mục con'" :title="activeFolderId === null ? 'Tạo thư mục' : 'Tạo thư mục con trong thư mục đang chọn'" @click="openFolder(null)">
          <AppIcon name="plus" :size="14" />
        </BaseButton>
      </div>
      <button type="button" :class="['pdoc-folder', { active: activeFolderId === null }]" @click="activeFolderId = null">
        <AppIcon name="folder" :size="14" />
        <span>Tất cả tài liệu</span>
      </button>
      <div v-for="f in tree" :key="f.id" :class="['pdoc-folder-row', { active: activeFolderId === f.id }]">
        <button type="button" class="pdoc-folder-btn" :style="{ paddingLeft: `${f.depth * 14}px` }" @click="activeFolderId = f.id">
          <AppIcon name="folder" :size="14" />
          <span>{{ f.name }}</span>
          <span v-if="f.file_count" class="faint tabular">{{ f.file_count }}</span>
        </button>
        <div v-if="canManage || Number(f.created_by) === Number(auth.user?.id)" class="pdoc-f-acts">
          <button type="button" class="pdoc-ic" aria-label="Đổi tên thư mục" @click.stop="openFolder(f)"><AppIcon name="edit" :size="12" /></button>
          <button type="button" class="pdoc-ic" aria-label="Xóa thư mục" @click.stop="delFolder = f"><AppIcon name="trash" :size="12" /></button>
        </div>
      </div>
    </aside>

    <div class="pdoc-main">
      <div class="pdoc-bar">
        <b>{{ activeFolderName }} ({{ filteredFiles.length }})</b>
        <label v-if="canUpload" class="pdoc-up">
          <AppIcon name="upload" :size="14" />
          <span>{{ uploading ? 'Đang tải...' : 'Tải tệp lên' }}</span>
          <input type="file" multiple hidden :disabled="uploading" @change="onUpload" />
        </label>
      </div>

      <StateView :state="viewState" :message="errorMsg" icon="folder" title="Chưa có tài liệu nào" @retry="load">
        <DataTable :columns="fileCols" :rows="filteredFiles" :clickable="false">
          <template #cell-original_name="{ row }">
            <button v-if="isPreviewable(row)" type="button" class="pdoc-lnk" @click="previewFile = row">{{ row.original_name }}</button>
            <span v-else>{{ row.original_name }}</span>
          </template>
          <template #cell-size="{ row }">{{ fmtSize(row.size) }}</template>
          <template #cell-folder="{ row }">{{ folderName(row.folder_id) }}</template>
          <template #cell-_actions="{ row }">
            <div style="display: flex; gap: 4px; flex-wrap: wrap">
              <a :href="`/api/files/${row.id}`" class="pdoc-a-btn" target="_blank" rel="noopener">Tải</a>
              <BaseButton v-if="canManage && folders.length" variant="ghost" size="sm" @click="openMove(row)">Chuyển</BaseButton>
              <BaseButton v-if="row.can_delete" variant="ghost" size="sm" @click="delFile = row">Xóa</BaseButton>
            </div>
          </template>
        </DataTable>
      </StateView>

      <section v-if="taskFiles.length" class="pdoc-task-files">
        <h4>Tệp đính kèm của công việc ({{ taskFiles.length }})</h4>
        <div class="pdoc-tf-list">
          <div v-for="tf in taskFiles" :key="`${tf.task_id}-${tf.id}`" class="pdoc-tf-row">
            <a :href="`/api/files/${tf.id}`" target="_blank" rel="noopener" class="pdoc-lnk">{{ tf.original_name }}</a>
            <RouterLink v-if="tf.task_id" :to="`/tasks/${tf.task_id}`" class="faint">{{ tf.task_code || `#${tf.task_id}` }} · {{ tf.task_title || '' }}</RouterLink>
          </div>
        </div>
      </section>
    </div>

    <BaseModal :open="folderModal" :title="editFolder ? 'Đổi tên thư mục' : 'Tạo thư mục'" width="400px" @close="folderModal = false">
      <div class="field-group" style="margin-bottom: 0"><label>Tên thư mục *</label><NInput v-model:value="folderNameInput" @keydown.enter.prevent="saveFolder" /></div>
      <template #footer><BaseButton variant="ghost" @click="folderModal = false">Hủy</BaseButton><BaseButton variant="primary" :disabled="!folderNameInput.trim()" @click="saveFolder">Lưu</BaseButton></template>
    </BaseModal>

    <BaseModal :open="!!moveTarget" title="Chuyển tệp sang thư mục" width="400px" @close="moveTarget = null">
      <NSelect v-model:value="moveFolderId" :options="[{ value: 0, label: 'Thư mục gốc' }, ...tree.map((f) => ({ value: f.id, label: `${'— '.repeat(f.depth)}${f.name}` }))]" />
      <template #footer><BaseButton variant="ghost" @click="moveTarget = null">Hủy</BaseButton><BaseButton variant="primary" @click="doMove">Chuyển</BaseButton></template>
    </BaseModal>

    <BaseModal :open="!!previewFile" :title="previewFile?.original_name || 'Xem nhanh'" width="860px" @close="previewFile = null">
      <template v-if="previewFile">
        <img v-if="/^image\//.test(previewFile.mime || '')" :src="`/api/files/${previewFile.id}?inline=1`" :alt="previewFile.original_name" style="max-width: 100%; max-height: 70vh; display: block; margin: 0 auto" />
        <iframe v-else :src="`/api/files/${previewFile.id}?inline=1`" :title="previewFile.original_name" style="width: 100%; height: 70vh; border: 1px solid var(--border); border-radius: var(--r-sm)" />
      </template>
    </BaseModal>

    <ConfirmModal :open="!!delFolder" title="Xóa thư mục" :message="delFolder ? `Xóa thư mục “${delFolder.name}”?` : ''" ok-text="Xóa" danger @close="delFolder = null" @confirm="confirmDelFolder" />
    <ConfirmModal :open="!!delFile" title="Xóa tệp" :message="delFile ? `Xóa tệp “${delFile.original_name}”?` : ''" ok-text="Xóa" danger @close="delFile = null" @confirm="confirmDelFile" />
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { NInput, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { tasksApi } from '@/api/tasks';
import { useToastStore } from '@/stores/toast';
import { useAuthStore } from '@/stores/auth';
import { fmtSize } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';

const props = defineProps({ projectId: { type: [Number, String], required: true } });
const toast = useToastStore();
const auth = useAuthStore();

const loading = ref(true);
const errorMsg = ref('');
const uploading = ref(false);
const folders = ref([]);
const files = ref([]);
const taskFiles = ref([]);
const canUpload = ref(false);
const canManage = ref(false);
const activeFolderId = ref(null);

const folderModal = ref(false);
const editFolder = ref(null);
const folderNameInput = ref('');
const delFolder = ref(null);
const delFile = ref(null);
const moveTarget = ref(null);
const moveFolderId = ref(0);
const previewFile = ref(null);

const fileCols = [
  { key: 'original_name', label: 'Tên tệp', minWidth: 220 },
  { key: 'folder', label: 'Thư mục', width: 140 },
  { key: 'size', label: 'Kích thước', width: 100, align: 'right' },
  { key: '_actions', label: 'Thao tác', width: 165, sortable: false }
];

// Cây thư mục: duyệt theo parent_id (máy chủ đã sắp theo tên).
const tree = computed(() => {
  const out = [];
  const ids = new Set(folders.value.map((f) => Number(f.id)));
  const walk = (parent, depth) => {
    for (const f of folders.value) {
      const p = ids.has(Number(f.parent_id)) ? Number(f.parent_id) : 0;
      if (p !== parent || depth > 10) continue;
      out.push({ ...f, depth });
      walk(Number(f.id), depth + 1);
    }
  };
  walk(0, 0);
  return out;
});
const filteredFiles = computed(() => (activeFolderId.value === null ? files.value : files.value.filter((f) => Number(f.folder_id) === Number(activeFolderId.value))));
const activeFolderName = computed(() => (activeFolderId.value === null ? 'Tất cả tài liệu' : folderName(activeFolderId.value)));
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !filteredFiles.value.length ? 'empty' : 'ready'));
const folderName = (fid) => folders.value.find((f) => Number(f.id) === Number(fid))?.name || 'Gốc';
const isPreviewable = (row) => /^(image\/|application\/pdf)/.test(row.mime || '') || /\.(pdf|png|jpe?g|gif|webp)$/i.test(row.original_name || '');

async function load() {
  loading.value = true;
  errorMsg.value = '';
  try {
    const r = await tasksApi.projectDocs(props.projectId);
    folders.value = Array.isArray(r?.folders) ? r.folders : [];
    files.value = Array.isArray(r?.files) ? r.files : [];
    taskFiles.value = Array.isArray(r?.task_files) ? r.task_files : [];
    canUpload.value = Boolean(r?.can_upload);
    canManage.value = Boolean(r?.can_manage);
  } catch (e) {
    errorMsg.value = e.message || 'Không tải được tài liệu dự án.';
  } finally {
    loading.value = false;
  }
}

function openFolder(f) {
  editFolder.value = f;
  folderNameInput.value = f ? f.name : '';
  folderModal.value = true;
}
async function saveFolder() {
  try {
    if (editFolder.value) await tasksApi.updateFolder(editFolder.value.id, { name: folderNameInput.value.trim() });
    else await tasksApi.addFolder(props.projectId, { name: folderNameInput.value.trim(), parent_id: activeFolderId.value || null });
    folderModal.value = false;
    load();
  } catch (e) { toast.push(e.message, 'error'); }
}
async function confirmDelFolder() {
  const id = delFolder.value.id;
  delFolder.value = null;
  try {
    await tasksApi.deleteFolder(id);
    if (activeFolderId.value === id) activeFolderId.value = null;
    load();
  } catch (e) { toast.push(e.message, 'error'); }
}
async function onUpload(e) {
  const list = e.target.files;
  if (!list?.length) return;
  uploading.value = true;
  try {
    const uploaded = await api.upload(list);
    const ids = (uploaded || []).map((f) => f.id);
    if (ids.length) {
      await tasksApi.addProjectDocs(props.projectId, { file_ids: ids, folder_id: activeFolderId.value || null });
      toast.push(`Đã tải lên ${ids.length} tệp.`, 'success');
      load();
    }
  } catch (err) { toast.push(err.message || 'Lỗi tải tệp.', 'error'); }
  finally { uploading.value = false; e.target.value = ''; }
}
function openMove(row) {
  moveTarget.value = row;
  moveFolderId.value = row.folder_id ? Number(row.folder_id) : 0;
}
async function doMove() {
  try {
    await tasksApi.moveProjectDoc(props.projectId, moveTarget.value.id, moveFolderId.value || null);
    moveTarget.value = null;
    load();
  } catch (e) { toast.push(e.message, 'error'); }
}
async function confirmDelFile() {
  const id = delFile.value.id;
  delFile.value = null;
  try { await api.del(`/api/files/${id}`); load(); }
  catch (e) { toast.push(e.message, 'error'); }
}

watch(() => props.projectId, load, { immediate: true });
</script>

<style scoped>
.pdoc-wrap { display: grid; grid-template-columns: 230px minmax(0, 1fr); gap: 14px; align-items: start; }
.pdoc-side, .pdoc-main { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 12px; min-width: 0; }
.pdoc-side-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.pdoc-folder, .pdoc-folder-row { width: 100%; display: flex; align-items: center; gap: 6px; padding: 6px 8px; border-radius: var(--r-sm); border: none; background: transparent; color: var(--ink-soft); font-size: 13px; text-align: left; }
.pdoc-folder.active, .pdoc-folder-row.active { background: var(--accent-soft); color: var(--accent-strong); font-weight: 600; }
.pdoc-folder-btn { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; border: none; background: transparent; text-align: left; padding: 0; }
.pdoc-f-acts { display: flex; gap: 2px; }
.pdoc-ic { border: none; background: transparent; color: var(--ink-faint); padding: 2px; }
.pdoc-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 10px; flex-wrap: wrap; }
.pdoc-up { display: inline-flex; align-items: center; gap: 5px; padding: 6px 12px; border-radius: var(--r-sm); background: var(--accent); color: #fff; font-size: 13px; font-weight: 600; cursor: pointer; }
.pdoc-lnk { border: none; background: transparent; color: var(--accent-strong); font-weight: 600; padding: 0; text-align: left; }
.pdoc-a-btn { font-size: 12.5px; color: var(--accent-strong); font-weight: 600; padding: 4px 8px; }
.pdoc-task-files { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--border); }
.pdoc-task-files h4 { margin: 0 0 8px; font-size: 13.5px; }
.pdoc-tf-list { display: flex; flex-direction: column; gap: 6px; }
.pdoc-tf-row { display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; font-size: 13px; padding: 6px 8px; background: var(--surface-2); border-radius: var(--r-xs); }
@media (max-width: 768px) { .pdoc-wrap { grid-template-columns: 1fr; } }
</style>

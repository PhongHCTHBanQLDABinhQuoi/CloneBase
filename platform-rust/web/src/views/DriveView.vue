<template>
  <div>
    <DriveDocEditor v-if="docId" :key="`d${docId}`" :file-id="docId" @close="closeEditor" />
    <DriveTextEditor v-else-if="textId" :key="`t${textId}`" :file-id="textId" @close="closeEditor" />

    <div v-else>
      <PageHeader title="Kho tệp &amp; Tài liệu" subtitle="Lưu trữ, soạn thảo, chia sẻ tài liệu cá nhân, của phòng và của cơ quan">
        <template #actions>
          <BaseButton v-if="canExport" variant="secondary" @click="exportList"><AppIcon name="download" :size="15" /><span>Kiểm kê Excel</span></BaseButton>
          <BaseButton variant="secondary" @click="statsOpen = true"><AppIcon name="chart" :size="15" /><span>Dung lượng</span></BaseButton>
          <BaseButton v-if="quota?.can_manage" variant="secondary" @click="quotaOpen = true"><AppIcon name="sliders" :size="15" /><span>Hạn mức</span></BaseButton>
          <template v-if="canAdd">
            <BaseButton variant="secondary" @click="openPrompt('mkdir')"><AppIcon name="folder" :size="15" /><span>Tạo thư mục</span></BaseButton>
            <BaseButton variant="secondary" @click="openPrompt('newdoc')"><AppIcon name="edit" :size="15" /><span>Tài liệu soạn thảo</span></BaseButton>
            <BaseButton variant="secondary" :disabled="!!uploading" @click="folderInput.click()"><AppIcon name="folder" :size="15" /><span>Tải thư mục lên</span></BaseButton>
            <BaseButton :loading="!!uploading" @click="fileInput.click()"><AppIcon name="upload" :size="15" /><span>Tải lên</span></BaseButton>
          </template>
        </template>
      </PageHeader>
      <input ref="fileInput" type="file" multiple hidden @change="onPick" />
      <input ref="folderInput" type="file" webkitdirectory hidden @change="onPickFolder" />

      <SubNav :model-value="tab" :tabs="tabs" aria-label="Không gian tài liệu" @update:model-value="goSpace" />

      <div v-if="quota" class="stat-grid">
        <StatTile label="Mục đang hiển thị" :value="rows.length" icon="folder" tone="accent" :hint="data ? `${data.folders.length} thư mục, ${data.files.length} tệp` : ''" />
        <StatTile label="Tài liệu của tôi" :value="fmtSize(quota.user.used)" icon="user" tone="info" :hint="quotaHint(quota.user)" />
        <StatTile v-if="myDept" :label="`Phòng ${myDept.name}`" :value="fmtSize(myDept.used)" icon="users" tone="ok" :hint="quotaHint(myDept)" />
      </div>

      <FilterBar v-model="search" placeholder="Tìm tài liệu theo tên trong phạm vi bạn được xem..." @update:model-value="onSearch">
        <NSelect
          v-if="!term && tab === 'dept' && data && !data.folder && spaces.depts.length > 1"
          :value="data.dept_id"
          :options="spaces.depts.map((d) => ({ value: d.id, label: d.mine ? `${d.name} (phòng tôi)` : d.name }))"
          style="width: 230px"
          @update:value="(v) => go({ space: 'dept', dept: v })"
        />
        <BaseButton variant="ghost" size="sm" @click="load"><AppIcon name="refresh" :size="14" /><span>Tải lại</span></BaseButton>
        <BaseButton v-if="!term && tab === 'trash' && rows.some((r) => r.can.purge)" variant="danger" size="sm" @click="confirm = { kind: 'purgeAll' }">
          <AppIcon name="trash" :size="14" /><span>Dọn sạch thùng rác</span>
        </BaseButton>
      </FilterBar>

      <div v-if="term" class="drv-result">
        <h2>Kết quả tìm kiếm “{{ term }}” ({{ results.length }})</h2>
        <BaseButton variant="ghost" size="sm" @click="clearSearch">Xóa tìm kiếm</BaseButton>
      </div>

      <DriveQuotaBar v-if="targetQuota" :info="targetQuota.info" :label="targetQuota.label" class="drv-quota-line" />

      <!-- Đường dẫn -->
      <div v-if="!term && data" class="drv-crumbs">
        <button type="button" class="crumb-btn" @click="goRoot">{{ rootLabel }}</button>
        <template v-for="c in data.crumbs" :key="c.id">
          <AppIcon name="chevronRight" :size="14" />
          <button type="button" class="crumb-btn" @click="go({ folder: c.id })">{{ c.name }}</button>
        </template>
        <template v-if="data.folder">
          <StatusChip :tone="levelMeta(data.level).tone">{{ levelMeta(data.level).label }}</StatusChip>
          <BaseButton variant="ghost" size="sm" @click="runAction('favorite', data.folder)"><AppIcon name="star" :size="14" /><span>{{ data.folder.favorite ? 'Bỏ yêu thích' : 'Yêu thích' }}</span></BaseButton>
          <BaseButton variant="ghost" size="sm" @click="runAction('link', data.folder)"><AppIcon name="link" :size="14" /><span>Liên kết</span></BaseButton>
          <BaseButton variant="ghost" size="sm" @click="runAction('detail', data.folder)"><AppIcon name="info" :size="14" /><span>Chi tiết</span></BaseButton>
          <BaseButton v-if="data.folder.can?.manage" variant="ghost" size="sm" @click="runAction('share', data.folder)"><AppIcon name="share" :size="14" /><span>Chia sẻ</span></BaseButton>
        </template>
      </div>
      <p v-if="!term && data?.folder?.description" class="faint">{{ data.folder.description }}</p>
      <p v-if="!term && tab === 'org' && data && !data.can_add && !spaces.org_manage" class="faint">
        Bạn có quyền xem, tải tài liệu chung. Việc cập nhật do người được giao quản lý Tài liệu chung cơ quan thực hiện.
      </p>
      <p v-if="!term && tab === 'trash' && data" class="faint">Mục trong thùng rác tự động xóa vĩnh viễn sau {{ data.trash_days || 30 }} ngày.</p>

      <!-- Chọn nhiều -->
      <div v-if="selected.length" class="drv-bulk">
        <b>Đã chọn {{ selected.length }} mục</b>
        <template v-if="tab === 'trash' && !term">
          <BaseButton v-if="selected.every((x) => x.can.restore)" variant="secondary" size="sm" @click="restore(selected)">Khôi phục</BaseButton>
          <BaseButton v-if="selected.every((x) => x.can.purge)" variant="danger" size="sm" @click="confirm = { kind: 'purge', items: selected }">Xóa vĩnh viễn</BaseButton>
        </template>
        <template v-else>
          <BaseButton variant="secondary" size="sm" @click="downloadZip(selected)">Tải dạng nén</BaseButton>
          <BaseButton variant="secondary" size="sm" @click="openMove('copy', selected)">Sao chép</BaseButton>
          <template v-if="selected.every((x) => x.can.edit)">
            <BaseButton variant="secondary" size="sm" @click="openMove('move', selected)">Di chuyển</BaseButton>
            <BaseButton variant="danger" size="sm" @click="confirm = { kind: 'trash', items: selected }">Xóa</BaseButton>
          </template>
          <span v-else class="faint">Bạn không có quyền chỉnh sửa tất cả mục đã chọn</span>
        </template>
        <BaseButton variant="ghost" size="sm" @click="checked = []">Bỏ chọn</BaseButton>
      </div>

      <div :class="['drv-layout', { 'with-tree': showTree }]">
        <div
          :class="['drv-main', { over: dragOver }]"
          @dragover="onDragOver"
          @dragleave="onDragLeave"
          @drop="onDrop"
        >
          <div v-if="uploading" class="drv-drop" role="status">{{ uploading }}</div>
          <button v-else-if="canAdd" type="button" class="drv-drop" @click="fileInput.click()">
            <AppIcon name="upload" :size="15" />
            <span>Kéo thả tệp vào đây để tải lên (nhiều tệp cùng lúc) hoặc bấm để chọn tệp</span>
          </button>

          <StateView :state="state" icon="folder" :title="state === 'empty' ? emptyTitle : ''" :message="errorMsg" @retry="load">
            <DataTable
              v-model:checked-keys="checked"
              checkable
              row-key="key"
              :columns="columns"
              :rows="rows"
              :selected-key="detailTarget ? `${detailTarget.type}:${detailTarget.id}` : null"
              @row-click="onRow"
            >
              <template #cell-name="{ row }">
                <div class="cell-flex" :draggable="!!row.can?.edit && !(tab === 'trash' && !term)" @dragstart="onDragItem($event, row)">
                  <AppIcon :name="itemIcon(row)" :size="17" />
                  <div class="cell-text">
                    <div class="cell-primary">
                      {{ row.name }}
                      <StatusChip v-if="isDoc(row)" tone="accent">Soạn thảo</StatusChip>
                      <StatusChip v-if="row.type === 'file' && row.version > 1" tone="todo">v{{ row.version }}</StatusChip>
                      <StatusChip v-if="row.sign_locked" tone="review" icon="lock">Khóa trình ký</StatusChip>
                      <AppIcon v-if="row.favorite" name="star" :size="13" title="Yêu thích" />
                      <AppIcon v-if="row.shared" name="users" :size="13" title="Đang được chia sẻ" />
                    </div>
                    <div v-if="row.description" class="faint">{{ row.description }}</div>
                    <div v-if="row.location && !(tab === 'trash' && !term)" class="faint">{{ row.location }}</div>
                  </div>
                </div>
              </template>
              <template #cell-created_by_name="{ row }">{{ row.created_by_name || '—' }}</template>
              <template #cell-shared_by_name="{ row }">{{ row.shared_by_name || '—' }}<span v-if="row.share_target === 'dept'" class="faint"> (qua phòng)</span></template>
              <template #cell-level="{ row }"><StatusChip :tone="levelMeta(row.level).tone">{{ levelMeta(row.level).label }}</StatusChip></template>
              <template #cell-updated_at="{ row }">
                <span :title="fmtDateTime(row.updated_at)">{{ relTime(row.updated_at) }}</span>
                <div v-if="row.type === 'file' && row.updated_by_name" class="faint">{{ row.updated_by_name }}</div>
              </template>
              <template #cell-shared_at="{ row }">{{ fmtDateTime(row.shared_at) }}</template>
              <template #cell-viewed_at="{ row }">{{ relTime(row.viewed_at) }}</template>
              <template #cell-favorited_at="{ row }">{{ relTime(row.favorited_at) }}</template>
              <template #cell-deleted_at="{ row }">{{ fmtDateTime(row.deleted_at) }}</template>
              <template #cell-location="{ row }">{{ row.location }}</template>
              <template #cell-days_left="{ row }"><StatusChip :tone="row.days_left <= 3 ? 'danger' : 'todo'">{{ row.days_left }} ngày</StatusChip></template>
              <template #cell-size_sort="{ row }"><span class="tabular">{{ row.type === 'folder' ? (row.item_count === undefined ? '—' : `${row.item_count} mục`) : fmtSize(row.size) }}</span></template>
              <template #cell-_actions="{ row }">
                <div v-if="tab === 'trash' && !term" class="drv-acts">
                  <BaseButton v-if="row.can.restore" variant="secondary" size="sm" @click="restore([row])">Khôi phục</BaseButton>
                  <BaseButton v-if="row.can.purge" variant="ghost" size="sm" @click="confirm = { kind: 'purge', items: [row] }">Xóa hẳn</BaseButton>
                </div>
                <NDropdown v-else trigger="click" :options="menuFor(row)" @select="(k) => runAction(k, row)">
                  <button type="button" class="drv-more" aria-label="Thao tác"><AppIcon name="more" :size="16" /></button>
                </NDropdown>
              </template>
            </DataTable>
          </StateView>
        </div>
        <DriveTree
          v-if="showTree"
          :rows="tree"
          :current-id="data.folder ? data.folder.id : null"
          :root-label="rootLabel"
          @open="(fid) => (fid ? go({ folder: fid }) : goRoot())"
          @move="moveByDrag"
        />
      </div>

      <DriveFileDrawer :target="detailTarget" :refresh-key="refreshKey" @close="closeDetail" @action="runAction" @changed="load" />
      <DriveNameModal
        :open="!!prompt"
        :title="prompt?.title"
        :label="prompt?.label"
        :initial="prompt?.initial"
        :placeholder="prompt?.placeholder"
        :ok-text="prompt?.okText"
        :multiline="prompt?.multiline"
        :required="prompt?.required"
        :maxlength="prompt?.multiline ? 2000 : 255"
        :loading="busy"
        @close="prompt = null"
        @confirm="submitPrompt"
      />
      <ConfirmModal
        :open="!!confirm"
        :title="confirmText.title"
        :message="confirmText.message"
        :ok-text="confirmText.ok"
        danger
        :loading="busy"
        @close="confirm = null"
        @confirm="doConfirm"
      />
      <DriveVersionModal :target="versionTarget" @close="versionTarget = null" @done="versionTarget = null; afterChange()" />
      <DriveShareModal :target="shareTarget" @close="shareTarget = null; load()" />
      <DriveMoveModal :job="moveJob" @close="moveJob = null" @done="moveJob = null; checked = []; afterChange()" />
      <DriveStatsModal :open="statsOpen" @close="statsOpen = false" />
      <DriveQuotaModal :open="quotaOpen" @close="quotaOpen = false" @changed="loadQuota" />
      <BaseModal :open="!!imagePreview" :title="imagePreview?.name || ''" width="900px" @close="imagePreview = null">
        <img v-if="imagePreview" class="drv-preview" :src="fileUrl(imagePreview.current_file_id, true)" :alt="imagePreview.name" />
      </BaseModal>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { NDropdown, NSelect } from 'naive-ui';
import { driveApi } from '@/api/drive';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { copyToClipboard, fmtDateTime, relTime } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import DriveDocEditor from './drive/DriveDocEditor.vue';
import DriveTextEditor from './drive/DriveTextEditor.vue';
import DriveTree from './drive/DriveTree.vue';
import DriveFileDrawer from './drive/DriveFileDrawer.vue';
import DriveNameModal from './drive/DriveNameModal.vue';
import DriveVersionModal from './drive/DriveVersionModal.vue';
import DriveShareModal from './drive/DriveShareModal.vue';
import DriveMoveModal from './drive/DriveMoveModal.vue';
import DriveStatsModal from './drive/DriveStatsModal.vue';
import DriveQuotaModal from './drive/DriveQuotaModal.vue';
import DriveQuotaBar from './drive/DriveQuotaBar.vue';
import { DRAG_TYPE, isPdf, asRef, canPreview, canTextOpen, fileUrl, fmtSize, IMG_MIME, isDoc, itemIcon, itemKey, levelMeta, triggerDownload, typeLabel } from './drive/driveUtils';

const UPLOAD_BATCH = 10;
const SPACE_LABELS = {
  my: 'Tài liệu của tôi', dept: 'Tài liệu phòng', org: 'Tài liệu chung cơ quan', shared: 'Được chia sẻ với tôi',
  favorites: 'Yêu thích', recent: 'Gần đây', trash: 'Thùng rác'
};

const auth = useAuthStore();
const toast = useToastStore();
const { route, router, setQuery, getParam } = useUrlQuery();

// ── Trạng thái theo URL (thông báo, tìm kiếm toàn cục dẫn tới ?folder= / ?file=) ──
const posInt = (k) => {
  const n = Number(getParam(k));
  return Number.isInteger(n) && n > 0 ? n : null;
};
const docId = computed(() => posInt('doc'));
const textId = computed(() => posInt('text'));
const space = computed(() => (SPACE_LABELS[getParam('space')] ? getParam('space') : 'my'));
const folderId = computed(() => posInt('folder'));
const term = computed(() => getParam('q').trim());

const go = (query) => {
  const preview = getParam('preview');
  router.push({ path: route.path, query: preview ? { ...query, preview } : query });
};
const goSpace = (s) => go({ space: s });
const closeEditor = () => setQuery({ doc: null, text: null }, { replace: false });

// ── Dữ liệu ──
const spaces = ref({ depts: [], org_manage: false, default_dept: null });
const data = ref(null);
const results = ref([]);
const tree = ref([]);
const quota = ref(null);
const state = ref('loading');
const errorMsg = ref('');
const checked = ref([]);
const search = ref(term.value);
let seq = 0;

const tab = computed(() => data.value?.tab || space.value);
const tabs = computed(() => Object.entries(SPACE_LABELS)
  .filter(([k]) => k !== 'dept' || spaces.value.depts.length)
  .map(([key, label]) => ({ key, label })));

const withKey = (it) => ({ ...it, key: itemKey(it), size_sort: it.type === 'folder' ? (it.item_count ?? 0) : (it.size || 0) });
const rows = computed(() => {
  if (term.value) return results.value.map(withKey);
  if (!data.value) return [];
  const list = [...data.value.folders, ...data.value.files];
  if (tab.value === 'recent') list.sort((a, b) => String(b.viewed_at).localeCompare(String(a.viewed_at)));
  return list.map(withKey);
});
const selected = computed(() => rows.value.filter((r) => checked.value.includes(r.key)));

const canAdd = computed(() => !!(data.value?.can_add && !term.value && (['my', 'dept', 'org'].includes(tab.value) || data.value.folder)));
const showTree = computed(() => !term.value && !!data.value && ['my', 'dept', 'org'].includes(tab.value));

const rootLabel = computed(() => {
  const d = data.value;
  if (!d) return '';
  if (tab.value === 'dept') return `Tài liệu phòng: ${d.dept_name || ''}`;
  if (tab.value === 'my' && d.folder) return d.space_name;
  return SPACE_LABELS[tab.value];
});
function goRoot() {
  go(tab.value === 'dept' ? { space: 'dept', dept: data.value.dept_id } : { space: tab.value });
}

const emptyTitle = computed(() => {
  if (term.value) return 'Không tìm thấy tài liệu phù hợp';
  return {
    shared: 'Chưa có tài liệu nào được chia sẻ với bạn', trash: 'Thùng rác trống', favorites: 'Chưa có tài liệu yêu thích', recent: 'Chưa xem tài liệu nào gần đây'
  }[tab.value] || 'Thư mục trống';
});

const columns = computed(() => {
  const name = { key: 'name', label: 'Tên', minWidth: 260 };
  const size = { key: 'size_sort', label: 'Kích thước', width: 110 };
  const acts = { key: '_actions', label: '', width: 60 };
  const level = { key: 'level', label: 'Quyền', width: 130 };
  if (term.value) return [name, level, { key: 'updated_at', label: 'Cập nhật', width: 150 }, size, acts];
  if (tab.value === 'trash') {
    return [name, { key: 'location', label: 'Vị trí gốc' }, { key: 'deleted_by_name', label: 'Người xóa', width: 130 },
      { key: 'deleted_at', label: 'Thời gian xóa', width: 140 }, { key: 'days_left', label: 'Tự xóa sau', width: 100 }, { ...acts, width: 210 }];
  }
  if (tab.value === 'shared' && !data.value?.folder) {
    return [name, { key: 'shared_by_name', label: 'Người chia sẻ', width: 160 }, level, { key: 'shared_at', label: 'Ngày chia sẻ', width: 140 }, size, acts];
  }
  if (tab.value === 'recent') return [name, level, { key: 'viewed_at', label: 'Xem lúc', width: 130 }, size, acts];
  if (tab.value === 'favorites') return [name, level, { key: 'favorited_at', label: 'Thêm lúc', width: 130 }, size, acts];
  return [name, { key: 'created_by_name', label: 'Người tạo', width: 150 }, { key: 'updated_at', label: 'Cập nhật', width: 150 }, size, acts];
});

async function loadQuota() {
  quota.value = await driveApi.quota().catch(() => null);
}

async function loadSpaces() {
  try {
    spaces.value = await driveApi.spaces();
  } catch {
    // danh sách vẫn tải được; lỗi thật (nếu có) hiện ở khung chính
  }
}

async function load() {
  if (docId.value || textId.value) return;
  const my = ++seq;
  checked.value = [];
  errorMsg.value = '';
  state.value = 'loading';
  tree.value = [];
  try {
    if (term.value) {
      const r = await driveApi.search(term.value);
      if (my !== seq) return;
      results.value = r;
      data.value = null;
    } else {
      let dept = posInt('dept');
      if (space.value === 'dept' && !dept && !spaces.value.default_dept) dept = spaces.value.depts[0]?.id || null;
      const d = await driveApi.list(folderId.value ? { folder: folderId.value } : { space: space.value, dept });
      if (my !== seq) return;
      data.value = d;
      if (['my', 'dept', 'org'].includes(d.tab)) {
        const t = await driveApi.tree({ space: d.space, dept: d.space === 'dept' ? d.dept_id : null }).catch(() => []);
        if (my !== seq) return;
        tree.value = t;
      }
    }
    state.value = rows.value.length ? 'ready' : 'empty';
  } catch (e) {
    if (my !== seq) return;
    data.value = null;
    errorMsg.value = e.message;
    state.value = e.status === 403 ? 'forbidden' : e.status === 404 ? 'not-found' : 'error';
  }
}

function afterChange() {
  refreshKey.value++;
  loadQuota();
  return load();
}

// Chỉ tải lại khi đổi vị trí / từ khóa / thoát trình soạn (mở ngăn chi tiết không tải lại danh sách)
watch(
  () => (route.path === '/drive' ? [space.value, getParam('dept'), folderId.value, term.value, docId.value, textId.value].join('|') : null),
  (v) => {
    if (v === null) return;
    search.value = term.value;
    load();
  }
);

onMounted(async () => {
  await loadSpaces();
  loadQuota();
  load();
});

let searchTimer = null;
function onSearch(v) {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => setQuery({ q: v.trim() }), 350);
}
onBeforeUnmount(() => clearTimeout(searchTimer));

// ── Hạn mức ──
const quotaHint = (q) => (q.unlimited ? 'Không giới hạn' : `${String(q.pct).replace('.', ',')}% của ${fmtSize(q.quota_bytes)}`);
const myDept = computed(() => quota.value?.depts.find((d) => d.mine) || null);
/** Hạn mức áp dụng cho vị trí đang xem (chỉ biết với tài liệu của tôi và phòng mình truy cập được). */
const targetQuota = computed(() => {
  const d = data.value;
  const q = quota.value;
  if (!d || !q || term.value) return null;
  if (d.space === 'my' && ['my', 'shared'].includes(tab.value) && (!d.folder || d.folder.owner_id === auth.user?.id)) {
    return { info: q.user, label: 'Tài liệu của tôi' };
  }
  if (d.space === 'dept') {
    const info = q.depts.find((x) => x.id === d.dept_id);
    return info ? { info, label: `Tài liệu phòng ${info.name}` } : null;
  }
  return null;
});

// ── Tải lên ──
const fileInput = ref(null);
const uploading = ref('');
const dragOver = ref(false);
const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');

function onPick(e) {
  const list = Array.from(e.target.files || []);
  e.target.value = '';
  upload(list);
}
function onDragOver(e) {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragOver.value = canAdd.value;
}
function onDragLeave(e) {
  if (!e.currentTarget.contains(e.relatedTarget)) dragOver.value = false;
}
function onDrop(e) {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragOver.value = false;
  upload(Array.from(e.dataTransfer.files));
}

function currentTarget() {
  const d = data.value;
  return { folder_id: d.folder ? d.folder.id : null, space: d.space, dept_id: d.dept_id || null };
}

async function upload(list) {
  if (!list.length || uploading.value) return;
  if (!canAdd.value) {
    toast.push('Bạn không có quyền tải tài liệu lên đây', 'warn');
    return;
  }
  const q = targetQuota.value?.info;
  const total = list.reduce((s, f) => s + f.size, 0);
  if (q && !q.unlimited && q.used + total > q.quota_bytes) {
    toast.push(`Vượt hạn mức dung lượng: còn trống ${fmtSize(Math.max(0, q.quota_bytes - q.used))}, cần ${fmtSize(total)}. Hãy dọn bớt tài liệu (kể cả thùng rác) hoặc đề nghị nâng hạn mức.`, 'danger', 8000);
    return;
  }
  const target = currentTarget();
  let done = 0;
  try {
    for (let i = 0; i < list.length; i += UPLOAD_BATCH) {
      uploading.value = `Đang tải lên ${done}/${list.length} tệp...`;
      const up = await driveApi.upload(list.slice(i, i + UPLOAD_BATCH));
      await driveApi.createFiles({ ...target, file_ids: up.map((f) => f.id) });
      done += up.length;
    }
    toast.push(`Đã tải lên ${done} tệp`, 'ok');
  } catch (e) {
    toast.push(done ? `${e.message} (đã tải lên ${done}/${list.length} tệp)` : e.message, 'danger', 7000);
  } finally {
    uploading.value = '';
    await afterChange();
  }
}

// ── Ngăn chi tiết (theo URL ?file=, thư mục theo trạng thái cục bộ) ──
const folderDetail = ref(null);
const refreshKey = ref(0);
const detailTarget = computed(() => folderDetail.value || (posInt('file') ? { type: 'file', id: posInt('file') } : null));
function openDetail(it) {
  // GET /folders/{id} không trả cờ favorite → mang theo từ dòng danh sách
  if (it.type === 'folder') folderDetail.value = { ...asRef(it), favorite: !!it.favorite };
  else setQuery({ file: it.id });
}
function closeDetail() {
  folderDetail.value = null;
  if (posInt('file')) setQuery({ file: null });
}

function onRow(row) {
  if (tab.value === 'trash' && !term.value) {
    if (row.type === 'file') openDetail(row);
    return;
  }
  if (row.type === 'folder') go({ folder: row.id });
  else if (isDoc(row)) go({ ...route.query, doc: row.id });
  else openDetail(row);
}

// ── Thao tác trên mục ──
const folderInput = ref(null);
const canExport = computed(() => !term.value && !!data.value && (['my', 'dept', 'org'].includes(tab.value) || !!data.value.folder));
async function exportList() {
  const d = data.value;
  try {
    await driveApi.exportList(d.folder ? { folder: d.folder.id } : { space: d.space, dept: d.dept_id || '' });
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}
async function downloadZip(items) {
  try {
    await driveApi.zip(items.map(asRef));
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}
function onDragItem(e, row) {
  const picked = checked.value.includes(row.key) ? selected.value.filter((x) => x.can?.edit) : [row];
  e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(picked.map(asRef)));
  e.dataTransfer.effectAllowed = 'move';
}
async function moveByDrag({ folderId: target, items }) {
  const d = data.value;
  // Thư mục đang chứa sẵn thì máy chủ bỏ qua; quyền và vòng lặp thư mục cũng do máy chủ kiểm.
  try {
    const r = await driveApi.move({ items, folder_id: target, space: d.space, dept_id: d.dept_id || null });
    if (r.moved) toast.push(`Đã di chuyển ${r.moved} mục`, 'ok');
    checked.value = [];
    await afterChange();
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}
/** Tải cả thư mục: tạo lại cây thư mục rồi tải tệp vào đúng chỗ. */
async function onPickFolder(e) {
  const list = Array.from(e.target.files || []);
  e.target.value = '';
  if (!list.length || uploading.value || !canAdd.value) return;
  if (list.length > 500) {
    toast.push('Mỗi lần tải tối đa 500 tệp trong một thư mục', 'warn');
    return;
  }
  const root = currentTarget();
  const made = new Map([['', root.folder_id]]);
  const groups = new Map();
  for (const f of list) {
    const dir = (f.webkitRelativePath || f.name).split('/').slice(0, -1).join('/');
    if (!groups.has(dir)) groups.set(dir, []);
    groups.get(dir).push(f);
  }
  let done = 0;
  try {
    for (const [dir, files] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
      let path = '';
      let parent = root.folder_id;
      for (const part of dir ? dir.split('/') : []) {
        path = path ? `${path}/${part}` : part;
        if (!made.has(path)) {
          uploading.value = `Đang tạo thư mục ${path}...`;
          const created = await driveApi.createFolder({ name: part, parent_id: parent, space: root.space, dept_id: root.dept_id });
          made.set(path, created.id);
        }
        parent = made.get(path);
      }
      for (let i = 0; i < files.length; i += UPLOAD_BATCH) {
        uploading.value = `Đang tải lên ${done}/${list.length} tệp...`;
        const up = await driveApi.upload(files.slice(i, i + UPLOAD_BATCH));
        await driveApi.createFiles({ folder_id: parent, space: root.space, dept_id: root.dept_id, file_ids: up.map((x) => x.id) });
        done += up.length;
      }
    }
    toast.push(`Đã tải lên ${done} tệp`, 'ok');
  } catch (err) {
    toast.push(`${err.message} (đã tải lên ${done}/${list.length} tệp)`, 'danger', 7000);
  } finally {
    uploading.value = '';
    await afterChange();
  }
}
async function sendToEsign(it) {
  try {
    const r = await driveApi.sendToEsign(it.id);
    const title = String(r.name || it.name).replace(/\.pdf$/i, '');
    router.push({ path: '/esign', query: { new: '1', file_id: r.file_id, title } });
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}

function menuFor(it) {
  const c = it.can || {};
  const out = [];
  const add = (key, label) => out.push({ key, label });
  if (it.type === 'folder') add('open', 'Mở thư mục');
  else {
    if (isDoc(it)) add('doc', c.edit ? 'Mở trình soạn thảo' : 'Xem tài liệu');
    if (canTextOpen(it)) add('text', c.edit ? 'Sửa trực tiếp' : 'Xem nội dung');
    if (canPreview(it)) add('preview', 'Xem trước');
    add('download', isDoc(it) ? 'Xuất Word (.docx)' : 'Tải xuống');
  }
  add('detail', it.type === 'folder' ? 'Chi tiết thư mục' : 'Chi tiết và lịch sử phiên bản');
  add('favorite', it.favorite ? 'Bỏ khỏi Yêu thích' : 'Thêm vào Yêu thích');
  add('link', 'Sao chép liên kết nội bộ');
  if (c.edit && it.type === 'file' && !isDoc(it) && !it.sign_locked) add('version', 'Tải phiên bản mới...');
  if (isPdf(it) && auth.hasPerm('esign.use')) add('esign', 'Gửi trình ký');
  add('zip', 'Tải dạng nén (.zip)');
  if (c.edit) {
    add('rename', 'Đổi tên');
    add('describe', 'Sửa mô tả');
    add('move', 'Di chuyển...');
  }
  add('copy', 'Sao chép tới...');
  if (c.manage) add('share', 'Chia sẻ...');
  if (c.edit && !it.sign_locked) out.push({ type: 'divider', key: 'sep' }, { key: 'trash', label: 'Xóa (vào thùng rác)' });
  return out;
}

const versionTarget = ref(null);
const shareTarget = ref(null);
const moveJob = ref(null);
const statsOpen = ref(false);
const quotaOpen = ref(false);
const imagePreview = ref(null);

function openMove(mode, items) {
  moveJob.value = { mode, items: items.map(asRef) };
}

function runAction(action, it) {
  switch (action) {
    case 'open': closeDetail(); go({ folder: it.id }); break;
    case 'doc': folderDetail.value = null; go({ ...route.query, file: undefined, doc: it.id }); break;
    case 'text': folderDetail.value = null; go({ ...route.query, file: undefined, text: it.id }); break;
    case 'preview':
      if (IMG_MIME.test(it.mime || '')) imagePreview.value = it;
      else window.open(fileUrl(it.current_file_id, true), '_blank', 'noopener');
      break;
    case 'download': download(it); break;
    case 'esign': sendToEsign(it); break;
    case 'zip': downloadZip([it]); break;
    case 'detail': openDetail(it); break;
    case 'favorite': toggleFavorite(it); break;
    case 'link': copyLink(it); break;
    case 'version': versionTarget.value = it; break;
    case 'rename': openPrompt('rename', it); break;
    case 'describe': openPrompt('describe', it); break;
    case 'move': openMove('move', [it]); break;
    case 'copy': openMove('copy', [it]); break;
    case 'share': shareTarget.value = { type: it.type, id: it.id, name: it.name }; break;
    case 'trash': confirm.value = { kind: 'trash', items: [it] }; break;
    default: break;
  }
}

async function download(it) {
  if (!isDoc(it)) {
    triggerDownload(fileUrl(it.current_file_id));
    return;
  }
  try {
    await driveApi.exportDoc(it.id, it.name, false);
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}

async function toggleFavorite(it) {
  try {
    const r = await driveApi.favorite(it.type, it.id, !it.favorite);
    toast.push(r.favorite ? 'Đã thêm vào Yêu thích' : 'Đã bỏ khỏi Yêu thích', 'ok');
    if (it.type === 'folder' && folderDetail.value?.id === it.id) folderDetail.value.favorite = r.favorite;
    refreshKey.value++;
    await load();
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}

function clearSearch() {
  search.value = '';
  onSearch('');
}

async function copyLink(it) {
  const query = it.type === 'folder' ? { folder: it.id } : isDoc(it) ? { doc: it.id } : { space: 'shared', file: it.id };
  let path = router.resolve({ path: '/drive', query }).href;
  // Tệp: máy chủ trả liên kết đúng ngữ cảnh (thư mục đang chứa) cho người đang hỏi.
  if (it.type !== 'folder' && !isDoc(it)) {
    const folderLink = await driveApi.file(it.id).then((r) => r.folder_link).catch(() => null);
    if (folderLink) path = router.resolve(folderLink).href;
  }
  const url = new URL(path, window.location.origin).href;
  const ok = await copyToClipboard(url);
  toast.push(ok ? 'Đã sao chép liên kết nội bộ (chỉ người có quyền mới mở được)' : url, ok ? 'ok' : 'info', ok ? 2800 : 10000);
}

// ── Hộp nhập tên / mô tả ──
const prompt = ref(null);
const busy = ref(false);

function openPrompt(kind, it = null) {
  const base = { kind, item: it, initial: '', placeholder: '', okText: 'Lưu', multiline: false, required: true };
  if (kind === 'mkdir') prompt.value = { ...base, title: 'Tạo thư mục', label: 'Tên thư mục', okText: 'Tạo' };
  else if (kind === 'newdoc') prompt.value = { ...base, title: 'Tạo tài liệu soạn thảo', label: 'Tên tài liệu', okText: 'Tạo và soạn thảo', placeholder: 'VD: Dự thảo kế hoạch công tác' };
  else if (kind === 'rename') prompt.value = { ...base, title: `Đổi tên ${typeLabel(it)}`, label: 'Tên mới', initial: it.name };
  else prompt.value = { ...base, title: 'Mô tả', label: `Mô tả cho "${it.name}"`, initial: it.description || '', multiline: true, required: false };
}

async function submitPrompt(value) {
  const p = prompt.value;
  const update = (body) => (p.item.type === 'folder' ? driveApi.updateFolder(p.item.id, body) : driveApi.updateFile(p.item.id, body));
  busy.value = true;
  try {
    if (p.kind === 'mkdir') {
      const t = currentTarget();
      await driveApi.createFolder({ name: value, parent_id: t.folder_id, space: t.space, dept_id: t.dept_id });
      toast.push('Đã tạo thư mục', 'ok');
    } else if (p.kind === 'newdoc') {
      const r = await driveApi.createDoc({ name: value, ...currentTarget() });
      prompt.value = null;
      go({ ...route.query, doc: r.id });
      return;
    } else if (p.kind === 'rename') {
      if (value !== p.item.name) {
        await update({ name: value });
        toast.push('Đã đổi tên', 'ok');
      }
    } else {
      await update({ description: value });
      toast.push('Đã lưu mô tả', 'ok');
    }
    prompt.value = null;
    await afterChange();
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}

// ── Thùng rác ──
const confirm = ref(null);
const confirmText = computed(() => {
  const c = confirm.value;
  if (!c) return { title: '', message: '', ok: '' };
  if (c.kind === 'trash') {
    const what = c.items.length === 1 ? `"${c.items[0].name}"` : `${c.items.length} mục`;
    return { title: 'Chuyển vào thùng rác', message: `Chuyển ${what} vào thùng rác? Có thể khôi phục trong vòng 30 ngày.`, ok: 'Xóa' };
  }
  const message = c.kind === 'purgeAll'
    ? 'Xóa VĨNH VIỄN toàn bộ tài liệu bạn có quyền xóa trong thùng rác? Thao tác này KHÔNG thể hoàn tác.'
    : `Xóa VĨNH VIỄN ${c.items.length} mục (kèm toàn bộ nội dung bên trong và mọi phiên bản)? Thao tác này KHÔNG thể hoàn tác.`;
  return { title: 'Xóa vĩnh viễn', message, ok: 'Xóa vĩnh viễn' };
});

async function doConfirm() {
  const c = confirm.value;
  busy.value = true;
  try {
    if (c.kind === 'trash') {
      await driveApi.trash(c.items.map(asRef));
      toast.push('Đã chuyển vào thùng rác', 'ok');
      closeDetail();
    } else {
      const r = c.kind === 'purgeAll' ? await driveApi.purgeAll() : await driveApi.purge(c.items.map(asRef));
      toast.push(`Đã xóa vĩnh viễn ${r.count} mục`, 'ok');
      closeDetail();
    }
    confirm.value = null;
    await afterChange();
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}

async function restore(items) {
  try {
    const r = await driveApi.restore(items.map(asRef));
    toast.push(`Đã khôi phục ${r.count} mục`, 'ok');
    await afterChange();
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}
</script>

<style scoped>
.drv-result { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.drv-result h2 { margin: 0; font-size: 15px; overflow-wrap: anywhere; }
.stat-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; margin: 14px 0; }
.drv-quota-line { margin-bottom: 10px; }
.drv-crumbs { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 10px; font-size: 13px; color: var(--ink-soft); }
.crumb-btn { border: 0; background: transparent; padding: 3px 6px; border-radius: 6px; color: var(--accent-strong); font-weight: 600; cursor: pointer; }
.crumb-btn:hover { background: var(--accent-soft); }
.drv-bulk { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; border: 1px solid var(--border); border-radius: 10px; padding: 8px 12px; margin-bottom: 10px; }
.drv-layout { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; }
.drv-layout.with-tree { grid-template-columns: minmax(0, 1fr) 250px; }
.drv-main { min-width: 0; border: 2px dashed transparent; border-radius: 12px; }
.drv-main.over { border-color: var(--accent-strong); background: var(--accent-soft); }
.drv-drop { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; border: 1px dashed var(--border); background: transparent; color: var(--ink-soft); border-radius: 10px; padding: 10px; margin-bottom: 10px; font-size: 13px; cursor: pointer; }
.cell-flex { display: flex; align-items: center; gap: 10px; }
.cell-text { min-width: 0; overflow-wrap: anywhere; }
.cell-primary { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; font-weight: 600; color: var(--ink); }
.drv-acts { display: flex; gap: 4px; flex-wrap: wrap; }
.drv-more { border: 0; background: transparent; color: var(--ink-soft); padding: 5px; border-radius: 6px; cursor: pointer; }
.drv-more:hover { background: var(--accent-soft); }
.drv-preview { display: block; max-width: 100%; max-height: 72vh; margin: 0 auto; }
@media (max-width: 1023px) {
  .drv-layout.with-tree { grid-template-columns: minmax(0, 1fr); }
  .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 560px) { .stat-grid { grid-template-columns: minmax(0, 1fr); } }
</style>

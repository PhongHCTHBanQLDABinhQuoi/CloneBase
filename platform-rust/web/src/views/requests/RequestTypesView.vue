<template>
  
    <PageHeader title="Loại đề xuất" subtitle="Quản lý danh mục, biểu mẫu, luồng duyệt, nhãn và công cụ thay người duyệt">
      <template #actions>
        <RouterLink to="/requests"><BaseButton variant="ghost"><AppIcon name="arrowLeft" :size="14" /><span>Đề xuất</span></BaseButton></RouterLink>
        <template v-if="meta?.canManageTypes">
          <BaseButton variant="secondary" @click="labelsModal = true"><AppIcon name="tag" :size="14" /><span>Nhãn</span></BaseButton>
          <BaseButton variant="secondary" @click="replaceModal = true">Thay người duyệt</BaseButton>
          <BaseButton variant="secondary" @click="checkSla">Kiểm tra quá hạn</BaseButton>
          <BaseButton variant="secondary" @click="loadBaseModal = true">Nạp bộ mẫu</BaseButton>
          <RouterLink to="/requests/types/new"><BaseButton variant="primary"><AppIcon name="plus" :size="14" /><span>Thêm loại</span></BaseButton></RouterLink>
        </template>
      </template>
    </PageHeader>

    <StateView :state="viewState" icon="layers" title="Chưa có loại đề xuất nào" :message="errorMsg" @retry="load">
      <div class="rt-groups">
        <section v-for="g in grouped" :key="g.category" class="rt-group">
          <h3 class="rt-cat">{{ g.category }} ({{ g.items.length }})</h3>
          <DataTable :columns="columns" :rows="g.items" :clickable="false" :pagination="false">
            <template #cell-name="{ row }">
              <div>
                <b>{{ row.name }}</b>
                <div v-if="row.description" class="faint">{{ row.description }}</div>
              </div>
            </template>
            <template #cell-scope="{ row }">
              <span class="faint">{{ row.scope_text || (row.restricted ? 'Giới hạn' : 'Tất cả') }}</span>
            </template>
            <template #cell-counter="{ row }">
              <span v-if="row.counter_enabled" class="mono">{{ row.counter_pattern || 'Có' }}</span>
              <span v-else class="faint">—</span>
            </template>
            <template #cell-fields="{ row }">
              <span class="tabular">{{ (row.fields || []).length }} trường{{ row.attach_required ? ' · BB tệp' : '' }}</span>
            </template>
            <template #cell-flow="{ row }">
              <span class="faint">{{ summarizeFlowSteps(row.steps) }}</span>
            </template>
            <template #cell-is_active="{ row }">
              <StatusChip :tone="row.is_active ? 'done' : 'todo'">{{ row.is_active ? 'Đang dùng' : 'Đã ngừng' }}</StatusChip>
            </template>
            <template #cell-_actions="{ row }">
              <div v-if="meta?.canManageTypes" class="rt-acts">
                <RouterLink :to="`/requests/types/${row.id}`"><BaseButton variant="ghost" size="sm">Sửa</BaseButton></RouterLink>
                <RouterLink :to="`/requests/types/new?clone=${row.id}`"><BaseButton variant="ghost" size="sm">Nhân bản</BaseButton></RouterLink>
                <BaseButton variant="ghost" size="sm" @click="toggleActive(row)">{{ row.is_active ? 'Ngừng' : 'Dùng lại' }}</BaseButton>
                <BaseButton variant="ghost" size="sm" @click="delTarget = row">Xóa</BaseButton>
              </div>
            </template>
          </DataTable>
        </section>
      </div>
    </StateView>

    <!-- Nhãn theo nhóm -->
    <BaseModal :open="labelsModal" title="Quản lý nhãn đề xuất" width="540px" @close="labelsModal = false">
      <div class="rt-add-lbl">
        <NInput v-model:value="newLabel.name" placeholder="Tên nhãn mới..." style="flex: 1" />
        <NSelect v-model:value="newLabel.color" :options="LABEL_COLORS.map((c) => ({ value: c.key, label: c.label }))" style="width: 140px" />
        <BaseButton variant="primary" :disabled="!newLabel.name.trim()" @click="addLabel">Thêm</BaseButton>
      </div>
      <div v-if="!labels.length" class="faint">Chưa có nhãn nào.</div>
      <div v-else class="rt-lbl-list">
        <div v-for="l in labels" :key="l.id" class="rt-lbl-row">
          <span class="rt-lbl-chip" :style="labelColorStyle(l.color)">{{ l.name }}</span>
          <span class="faint">{{ l.group_name || 'Dùng chung' }}<template v-if="l.usage_count ?? l.request_count"> · {{ l.usage_count ?? l.request_count }} phiếu</template></span>
          <BaseButton variant="ghost" size="sm" @click="delLabel(l.id)">Xóa</BaseButton>
        </div>
      </div>
    </BaseModal>

    <!-- Nạp bộ loại mẫu -->
    <BaseModal :open="!!loadBaseResult" title="Kết quả nạp bộ loại đề xuất mẫu" width="560px" @close="loadBaseResult = null">
      <div v-if="loadBaseResult" class="rt-lbl-list">
        <div><b>Đã thêm ({{ (loadBaseResult.created || []).length }}):</b> {{ (loadBaseResult.created || []).join(', ') || 'Không có' }}</div>
        <div><b>Giữ nguyên ({{ (loadBaseResult.skipped || []).length }}):</b> {{ (loadBaseResult.skipped || []).join(', ') || 'Không có' }}</div>
        <div v-if="(loadBaseResult.deactivated || []).length"><b>Đã ngừng ({{ loadBaseResult.deactivated.length }}):</b> {{ loadBaseResult.deactivated.join(', ') }}</div>
        <div v-if="(loadBaseResult.warnings || []).length" style="color: var(--warn)"><b>Lưu ý:</b> {{ loadBaseResult.warnings.join('; ') }}</div>
      </div>
    </BaseModal>

    <ConfirmModal
      :open="loadBaseModal"
      title="Nạp bộ loại đề xuất mẫu"
      message="Hệ thống sẽ nạp các loại đề xuất mẫu phổ biến cho cơ quan. Các loại đã có sẽ được giữ nguyên."
      ok-text="Nạp mẫu"
      @close="loadBaseModal = false"
      @confirm="doLoadBase"
    >
      <NCheckbox v-model:checked="deactivateOld" style="margin-top: 10px">Ngừng các loại mẫu cũ không còn dùng</NCheckbox>
    </ConfirmModal>

    <!-- Thay người duyệt hàng loạt -->
    <BaseModal :open="replaceModal" title="Thay thế người duyệt hàng loạt" width="540px" @close="replaceModal = false">
      <div class="field-group">
        <label>Người duyệt cũ</label>
        <UserSelect v-model="repForm.from_user_id" @update:model-value="previewReplace" />
      </div>
      <div v-if="repPreview" class="rt-prev-box">
        <div>Sẽ ảnh hưởng: <b>{{ (repPreview.requests || []).length }}</b> phiếu đang chờ và <b>{{ (repPreview.types || []).length }}</b> loại đề xuất.</div>
        <ul v-if="(repPreview.requests || []).length" style="margin: 6px 0 0; padding-left: 18px; max-height: 110px; overflow-y: auto">
          <li v-for="rq in repPreview.requests.slice(0, 10)" :key="rq.id">{{ rq.code || `#${rq.id}` }} — {{ rq.title }}</li>
        </ul>
      </div>
      <div v-if="repResult" class="rt-prev-box" style="margin-top: 8px">
        <b>Kết quả:</b> Đã thay {{ (repResult.requests || []).length }} phiếu, bỏ qua {{ (repResult.skipped || []).length }}, cập nhật {{ (repResult.types || []).length }} loại.
      </div>
      <div class="field-group">
        <label>Người duyệt mới</label>
        <UserSelect v-model="repForm.to_user_id" />
      </div>
      <NCheckbox v-model:checked="repForm.include_types">Cập nhật luôn cấu hình loại đề xuất</NCheckbox>
      <template #footer>
        <BaseButton variant="ghost" @click="replaceModal = false">Hủy</BaseButton>
        <BaseButton variant="primary" :disabled="!repForm.from_user_id || !repForm.to_user_id" @click="doReplace">Thực hiện thay thế</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="!!loadBaseResult" title="Kết quả nạp bộ loại đề xuất mẫu" width="560px" @close="loadBaseResult = null">
      <div v-if="loadBaseResult" class="rt-lbl-list">
        <div><b>Đã thêm ({{ (loadBaseResult.created || []).length }}):</b> {{ (loadBaseResult.created || []).join(', ') || 'Không có' }}</div>
        <div><b>Giữ nguyên ({{ (loadBaseResult.skipped || []).length }}):</b> {{ (loadBaseResult.skipped || []).join(', ') || 'Không có' }}</div>
        <div v-if="(loadBaseResult.deactivated || []).length"><b>Đã ngừng ({{ loadBaseResult.deactivated.length }}):</b> {{ loadBaseResult.deactivated.join(', ') }}</div>
        <div v-if="(loadBaseResult.warnings || []).length" style="color: var(--warn)"><b>Lưu ý:</b> {{ loadBaseResult.warnings.join('; ') }}</div>
      </div>
    </BaseModal>

    <ConfirmModal
      :open="!!delTarget"
      title="Xóa loại đề xuất"
      :message="delTarget ? `Bạn có chắc muốn xóa loại “${delTarget.name}”?` : ''"
      ok-text="Xóa"
      danger
      @close="delTarget = null"
      @confirm="doDelete"
    />
  
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import { requestsApi } from '@/api/requests';
import { useToastStore } from '@/stores/toast';
import { LABEL_COLORS, labelColorStyle } from '@/utils/status';
import { groupTypesByCategory, summarizeFlowSteps } from './requestsShared';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';

const toast = useToastStore();
const meta = ref(null);
const types = ref([]);
const labels = ref([]);
const loading = ref(true);
const errorMsg = ref('');

const labelsModal = ref(false);
const newLabel = reactive({ name: '', color: 'blue' });
const loadBaseModal = ref(false);
const loadBaseResult = ref(null);
const deactivateOld = ref(false);
const replaceModal = ref(false);
const repForm = reactive({ from_user_id: null, to_user_id: null, include_types: true });
const repPreview = ref(null);
const repResult = ref(null);
const delTarget = ref(null);

const grouped = computed(() => groupTypesByCategory(types.value));
const viewState = computed(() => {
  if (loading.value) return 'loading';
  if (errorMsg.value) return 'error';
  if (!types.value.length) return 'empty';
  return 'ready';
});

const columns = [
  { key: 'name', label: 'Tên loại đề xuất', minWidth: 200 },
  { key: 'scope', label: 'Phạm vi', width: 130, sortable: false },
  { key: 'counter', label: 'Bộ đếm', width: 130, sortable: false },
  { key: 'fields', label: 'Biểu mẫu', width: 120, sortable: false },
  { key: 'flow', label: 'Luồng duyệt', minWidth: 180, sortable: false },
  { key: 'request_count', label: 'Số phiếu', width: 85, align: 'right' },
  { key: 'is_active', label: 'Trạng thái', width: 110 },
  { key: '_actions', label: 'Thao tác', width: 250, sortable: false }
];

async function load() {
  loading.value = true;
  errorMsg.value = '';
  try {
    const [m, t, l] = await Promise.all([
      requestsApi.meta().catch(() => null),
      requestsApi.types({ all: 1 }),
      requestsApi.labels('').catch(() => [])
    ]);
    meta.value = m;
    types.value = Array.isArray(t) ? t : [];
    labels.value = Array.isArray(l) ? l : [];
  } catch (e) {
    errorMsg.value = e.message || 'Không tải được danh sách loại đề xuất.';
  } finally {
    loading.value = false;
  }
}

async function toggleActive(row) {
  try {
    await requestsApi.updateType(row.id, { ...row, is_active: row.is_active ? 0 : 1 });
    toast.push('Đã cập nhật trạng thái loại.', 'success');
    await load();
  } catch (e) { toast.push(e.message || 'Lỗi cập nhật.', 'error'); }
}

async function doDelete() {
  if (!delTarget.value) return;
  try {
    await requestsApi.deleteType(delTarget.value.id);
    delTarget.value = null;
    toast.push('Đã xóa loại đề xuất.', 'success');
    await load();
  } catch (e) { toast.push(e.message || 'Không xóa được.', 'error'); }
}

async function addLabel() {
  try {
    await requestsApi.createLabel({ name: newLabel.name.trim(), color: newLabel.color });
    newLabel.name = '';
    const l = await requestsApi.labels('');
    labels.value = Array.isArray(l) ? l : [];
  } catch (e) { toast.push(e.message || 'Không thêm được nhãn.', 'error'); }
}

async function delLabel(lid) {
  try {
    await requestsApi.deleteLabel(lid);
    labels.value = labels.value.filter((x) => x.id !== lid);
  } catch (e) { toast.push(e.message || 'Không xóa được nhãn.', 'error'); }
}

async function checkSla() {
  try {
    const r = await requestsApi.slaCheck();
    toast.push(`Kiểm tra quá hạn: ${r?.overdue ?? 0} phiếu quá hạn, đã nhắc ${r?.reminded ?? 0} lượt.`, 'info', 4500);
  } catch (e) { toast.push(e.message || 'Không kiểm tra được SLA.', 'error'); }
}

async function doLoadBase() {
  try {
    const r = await requestsApi.loadBaseTypes(deactivateOld.value);
    loadBaseModal.value = false;
    loadBaseResult.value = r || {};
    await load();
  } catch (e) { toast.push(e.message || 'Không nạp được bộ mẫu.', 'error'); }
}

async function previewReplace(uid) {
  repPreview.value = null;
  if (!uid) return;
  try { repPreview.value = await requestsApi.replacePreview(uid); } catch { /* ignore */ }
}

async function doReplace() {
  try {
    const r = await requestsApi.replaceApprover({ ...repForm });
    repResult.value = r || {};
    toast.push(`Đã thay người duyệt trên ${(r?.requests || []).length} phiếu.`, 'success');
    await load();
  } catch (e) { toast.push(e.message || 'Không thay thế được.', 'error'); }
}

onMounted(load);
</script>

<style scoped>
.rt-groups { display: flex; flex-direction: column; gap: 18px; }
.rt-cat { font-size: 14px; font-weight: 700; margin: 0 0 8px; color: var(--ink-soft); }
.rt-acts { display: flex; gap: 4px; flex-wrap: wrap; }
.rt-add-lbl { display: flex; gap: 8px; margin-bottom: 14px; flex-wrap: wrap; }
.rt-lbl-list { display: flex; flex-direction: column; gap: 8px; }
.rt-lbl-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 6px 10px; border-radius: var(--r-sm); background: var(--surface-2); }
.rt-lbl-chip { padding: 2px 9px; border-radius: var(--r-pill); border: 1px solid; font-size: 12.5px; font-weight: 600; }
.rt-prev-box { padding: 9px 12px; border-radius: var(--r-sm); background: var(--info-soft); color: var(--info); font-size: 13px; margin-bottom: 12px; }
</style>

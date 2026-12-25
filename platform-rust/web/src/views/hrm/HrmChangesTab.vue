<template>
  <div>
    <SubNav :model-value="status" :tabs="statusTabs" aria-label="Trạng thái đề xuất" @update:model-value="pickStatus" />
    <FilterBar v-model="q" placeholder="Tìm theo tên, nội dung..." @update:model-value="debounced">
      <NSelect v-model:value="kind" :options="kindOpts" clearable placeholder="Loại" style="width: 210px" @update:value="apply" />
      <label class="ht-check"><NCheckbox v-model:checked="mine" @update:checked="apply" /> Của tôi</label>
      <BaseButton variant="ghost" size="sm" @click="exportFile('csv')"><AppIcon name="download" :size="14" /><span>CSV</span></BaseButton>
      <BaseButton variant="ghost" size="sm" title="Excel cần máy chủ Node đang chạy" @click="exportFile('xlsx')"><AppIcon name="download" :size="14" /><span>Excel</span></BaseButton>
      <template v-if="data?.can_review && checked.length">
        <BaseButton size="sm" variant="ok" @click="ask('approve', checked)">Duyệt {{ checked.length }}</BaseButton>
        <BaseButton size="sm" variant="danger" @click="ask('reject', checked)">Từ chối</BaseButton>
      </template>
    </FilterBar>

    <p v-if="data" class="faint">{{ data.total }} đề xuất</p>
    <StateView :state="viewState" icon="inbox" title="Không có đề xuất" :message="error" @retry="load">
      <DataTable
        :columns="cols"
        :rows="data?.rows || []"
        :checkable="!!data?.can_review"
        :checked-keys="checked"
        :row-selectable="(r) => r.status === 'pending'"
        :pagination="false"
        @update:checked-keys="(v) => (checked = v)"
        @row-click="(r) => openDetail(r.id)"
      >
        <template #cell-user_name="{ row }">
          <div>{{ row.user_name || '—' }}</div>
          <div class="faint">{{ row.department_name }}</div>
        </template>
        <template #cell-kind_label="{ row }">
          {{ row.kind_label }}
          <StatusChip v-if="row.source === 'onboarding'" tone="info">Từ hội nhập</StatusChip>
        </template>
        <template #cell-summary="{ row }">
          <div>{{ row.summary }}</div>
          <div v-if="row.note" class="faint">{{ row.note }}</div>
        </template>
        <template #cell-reviewer_name="{ row }">
          <div>{{ row.reviewer_name || '—' }}</div>
          <div class="faint">{{ row.review_note }}</div>
        </template>
        <template #cell-status="{ row }"><StatusChip :tone="STATE_TONE[row.status]">{{ row.status_label }}</StatusChip></template>
        <template #cell-created_at="{ row }">{{ fmtDateTime(row.created_at) }}</template>
      </DataTable>
      <NPagination v-if="(data?.total || 0) > size" v-model:page="page" :page-size="size" :item-count="data.total" style="margin-top: 12px" @update:page="load" />
    </StateView>

    <BaseModal :open="!!detail" :title="detail ? `Đề xuất #${detail.id} – ${detail.user_name || ''}` : ''" width="720px" @close="detail = null">
      <template v-if="detail">
        <p>
          <StatusChip :tone="STATE_TONE[detail.status]">{{ detail.status_label }}</StatusChip>
          {{ detail.kind_label }} · {{ detail.action_label }}
          <span class="faint">· gửi bởi {{ detail.created_by_name || '—' }} lúc {{ fmtDateTime(detail.created_at) }}</span>
        </p>
        <p>{{ detail.summary }}</p>
        <div class="table-wrap">
          <table class="ht-diff">
            <thead><tr><th>Trường</th><th>Hiện tại</th><th>Đề nghị</th></tr></thead>
            <tbody>
              <tr v-for="l in detail.lines" :key="l.key">
                <td>{{ l.label }} <StatusChip v-if="l.sensitive" tone="danger">Nhạy cảm</StatusChip></td>
                <td>{{ show(l.before) }}</td>
                <td><b v-if="detail.action === 'delete'" class="hrm-danger">Xóa</b><b v-else>{{ show(l.after) }}</b></td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="detail.note" class="faint">Ghi chú người gửi: {{ detail.note }}</p>
        <p v-if="detail.reviewed_at || detail.review_note" class="faint">
          {{ detail.reviewer_name || 'Người duyệt' }}<template v-if="detail.reviewed_at"> · {{ fmtDateTime(detail.reviewed_at) }}</template><template v-if="detail.review_note">: {{ detail.review_note }}</template>
        </p>
        <ul v-if="detail.files?.length">
          <li v-for="f in detail.files" :key="f.id"><a :href="`/api/files/${f.id}`">{{ f.original_name }}</a></li>
        </ul>
        <CommentsPanel :key="detail.id" entity="hrm_change_request" :entity-id="detail.id" />
      </template>
      <template #footer>
        <BaseButton v-if="detail" variant="ghost" @click="openProfile">Mở hồ sơ</BaseButton>
        <BaseButton v-if="detail?.can?.cancel" variant="secondary" @click="ask('cancel', [detail.id])">Hủy đề xuất</BaseButton>
        <BaseButton v-if="detail?.can?.decide" variant="danger" @click="ask('reject', [detail.id])">Từ chối</BaseButton>
        <BaseButton v-if="detail?.can?.decide" variant="ok" @click="ask('approve', [detail.id])">Duyệt</BaseButton>
      </template>
    </BaseModal>

    <ConfirmModal
      :open="!!pending"
      :title="{ approve: 'Duyệt đề xuất', reject: 'Từ chối đề xuất', cancel: 'Hủy đề xuất' }[pending?.action]"
      :reason-mode="pending?.action === 'reject' ? 'required' : pending?.action === 'approve' ? 'optional' : 'none'"
      reason-label="Ý kiến"
      :danger="pending?.action !== 'approve'"
      :loading="busy"
      @close="pending = null"
      @confirm="decide"
    />
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { NCheckbox, NPagination, NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import StateView from '@/components/shared/StateView.vue';
import { fmtDateTime } from '@/utils/format';
import { hrmApi } from '@/api/hrm';
import { STATE_TONE, show, useAction, useLoader } from './hrmShared';

const props = defineProps({ initialId: { type: Number, default: null } });
const emit = defineEmits(['changed', 'open']);
const { busy, run, toast } = useAction();

const q = ref('');
const status = ref(props.initialId ? 'all' : 'pending');
const counts = ref({});
const kind = ref(null);
const mine = ref(false);
const page = ref(1);
const size = 50;
const checked = ref([]);
const detail = ref(null);
const pending = ref(null);
let timer = null;

const STATUSES = [['pending', 'Chờ duyệt'], ['approved', 'Đã duyệt'], ['rejected', 'Từ chối'], ['cancelled', 'Đã hủy'], ['all', 'Tất cả']];
const statusTabs = computed(() => STATUSES.map(([key, label]) => ({ key, label, count: counts.value[key] })));
const kindOpts = [['profile', 'Thông tin hồ sơ'], ['dependent', 'Người phụ thuộc, gia đình'], ['document', 'Giấy tờ']].map(([value, label]) => ({ value, label }));
const cols = [
  { key: 'user_name', label: 'Nhân sự', width: 170 },
  { key: 'kind_label', label: 'Loại', width: 160 },
  { key: 'summary', label: 'Nội dung', minWidth: 220 },
  { key: 'created_at', label: 'Ngày gửi', width: 140 },
  { key: 'status', label: 'Trạng thái', width: 120 },
  { key: 'reviewer_name', label: 'Người duyệt, ý kiến', width: 180 }
];

const query = () => ({ q: q.value.trim(), status: status.value === 'all' ? '' : status.value, kind: kind.value, mine: mine.value ? '1' : '' });
const loader = useLoader(() => hrmApi.changes({ ...query(), page: page.value, size }));
const { data, error, load } = loader;
const viewState = loader.view(() => !data.value?.rows?.length);

/** Máy chủ không trả số đếm theo trạng thái ⇒ hỏi `total` từng trạng thái (size=1). */
async function loadCounts() {
  const base = query();
  const res = await Promise.allSettled(STATUSES.map(([s]) => hrmApi.changes({ ...base, status: s === 'all' ? '' : s, size: 1 })));
  counts.value = Object.fromEntries(res.map((r, i) => [STATUSES[i][0], r.status === 'fulfilled' ? r.value.total : null]));
}
function apply() { page.value = 1; checked.value = []; load(); loadCounts(); }
function pickStatus(s) { status.value = s; page.value = 1; checked.value = []; load(); }
function openProfile() {
  const id = detail.value.user_id;
  detail.value = null;
  emit('open', id);
}
watch(() => props.initialId, (v) => { if (v) openDetail(v); });
function debounced() { clearTimeout(timer); timer = setTimeout(apply, 300); }
async function openDetail(id) {
  try { detail.value = await hrmApi.change(id); } catch (e) { toast.push(e.message, 'danger'); }
}
function ask(action, ids) { pending.value = { action, ids: [...ids] }; }

async function decide(note) {
  const { action, ids } = pending.value;
  const ok = await run(async () => {
    if (action === 'cancel') await hrmApi.cancelChange(ids[0]);
    else if (ids.length > 1) return hrmApi.bulkChanges({ ids, action, note });
    else if (action === 'approve') await hrmApi.approveChange(ids[0], note);
    else await hrmApi.rejectChange(ids[0], note);
  }, (r) => (r?.done !== undefined ? `Đã xử lý ${r.done}, lỗi ${r.failed}.` : 'Đã xử lý.'));
  if (ok) {
    pending.value = null;
    detail.value = null;
    checked.value = [];
    load();
    loadCounts();
    emit('changed');
  }
}
async function exportFile(format) {
  try { await hrmApi.exportChanges({ ...query(), size: 500 }, format); } catch (e) { toast.push(e.message, 'danger'); }
}

onMounted(() => {
  load();
  loadCounts();
  if (props.initialId) openDetail(props.initialId);
});
</script>

<style scoped>
.ht-check { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--ink-soft); }
.ht-diff { width: 100%; border-collapse: collapse; font-size: 13px; }
.ht-diff th, .ht-diff td { text-align: left; padding: 7px 8px; border-bottom: 1px solid var(--border); overflow-wrap: anywhere; }
</style>

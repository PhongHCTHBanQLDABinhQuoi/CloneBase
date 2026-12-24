<template>
  <div>
    <FilterBar v-model="q" placeholder="Tìm theo tên, nội dung..." @update:model-value="debounced">
      <NSelect v-model:value="status" :options="statusOpts" clearable placeholder="Trạng thái" style="width: 150px" @update:value="apply" />
      <NSelect v-model:value="kind" :options="kindOpts" clearable placeholder="Loại" style="width: 210px" @update:value="apply" />
      <label class="ht-check"><NCheckbox v-model:checked="mine" @update:checked="apply" /> Của tôi</label>
      <BaseButton variant="ghost" size="sm" @click="exportCsv"><AppIcon name="download" :size="14" /><span>CSV</span></BaseButton>
      <template v-if="data?.can_review && checked.length">
        <BaseButton size="sm" variant="ok" @click="ask('approve', checked)">Duyệt {{ checked.length }}</BaseButton>
        <BaseButton size="sm" variant="danger" @click="ask('reject', checked)">Từ chối</BaseButton>
      </template>
    </FilterBar>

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
              <tr v-for="l in detail.lines" :key="l.key"><td>{{ l.label }}</td><td>{{ show(l.before) }}</td><td><b>{{ show(l.after) }}</b></td></tr>
            </tbody>
          </table>
        </div>
        <p v-if="detail.note" class="faint">Ghi chú người gửi: {{ detail.note }}</p>
        <p v-if="detail.review_note" class="faint">Ý kiến {{ detail.reviewer_name || 'người duyệt' }}: {{ detail.review_note }}</p>
        <ul v-if="detail.files?.length">
          <li v-for="f in detail.files" :key="f.id"><a :href="`/api/files/${f.id}`">{{ f.original_name }}</a></li>
        </ul>
      </template>
      <template #footer>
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
import { computed, onMounted, ref } from 'vue';
import { NCheckbox, NPagination, NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import StateView from '@/components/shared/StateView.vue';
import { fmtDateTime } from '@/utils/format';
import { hrmApi } from '@/api/hrm';
import { STATE_TONE, show, useAction, useLoader } from './hrmShared';

const props = defineProps({ initialId: { type: Number, default: null } });
const emit = defineEmits(['changed']);
const { busy, run, toast } = useAction();

const q = ref('');
const status = ref(props.initialId ? null : 'pending');
const kind = ref(null);
const mine = ref(false);
const page = ref(1);
const size = 50;
const checked = ref([]);
const detail = ref(null);
const pending = ref(null);
let timer = null;

const statusOpts = [['pending', 'Chờ duyệt'], ['approved', 'Đã duyệt'], ['rejected', 'Từ chối'], ['cancelled', 'Đã hủy']].map(([value, label]) => ({ value, label }));
const kindOpts = [['profile', 'Thông tin hồ sơ'], ['dependent', 'Người phụ thuộc, gia đình'], ['document', 'Giấy tờ']].map(([value, label]) => ({ value, label }));
const cols = [
  { key: 'user_name', label: 'Nhân sự', width: 170 },
  { key: 'kind_label', label: 'Loại', width: 160 },
  { key: 'summary', label: 'Nội dung', minWidth: 220 },
  { key: 'created_at', label: 'Ngày gửi', width: 140 },
  { key: 'status', label: 'Trạng thái', width: 120 }
];

const query = () => ({ q: q.value.trim(), status: status.value, kind: kind.value, mine: mine.value ? '1' : '' });
const loader = useLoader(() => hrmApi.changes({ ...query(), page: page.value, size }));
const { data, error, load } = loader;
const viewState = loader.view(() => !data.value?.rows?.length);

function apply() { page.value = 1; checked.value = []; load(); }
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
    emit('changed');
  }
}
async function exportCsv() {
  try { await hrmApi.exportChanges({ ...query(), size: 500 }); } catch (e) { toast.push(e.message, 'danger'); }
}

onMounted(() => {
  load();
  if (props.initialId) openDetail(props.initialId);
});
</script>

<style scoped>
.ht-check { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--ink-soft); }
.ht-diff { width: 100%; border-collapse: collapse; font-size: 13px; }
.ht-diff th, .ht-diff td { text-align: left; padding: 7px 8px; border-bottom: 1px solid var(--border); overflow-wrap: anywhere; }
</style>

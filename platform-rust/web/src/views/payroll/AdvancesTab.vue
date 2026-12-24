<template>
  <div>
    <FilterBar v-model="search" placeholder="Tìm theo người đề xuất, lý do...">
      <NSelect v-if="scopeOptions.length > 1" v-model:value="scope" :options="scopeOptions" aria-label="Phạm vi xem" class="filter-sel" />
      <NSelect v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc theo trạng thái" class="filter-sel" />
      <BaseButton @click="openCreate">
        <AppIcon name="plus" :size="16" />
        <span>Đề xuất ứng lương</span>
      </BaseButton>
    </FilterBar>

    <StateBlock :loading="loading" :error="error" label="Không tải được đề xuất ứng lương" @retry="load">
      <EmptyState
        v-if="!filtered.length"
        icon="send"
        :title="search || statusFilter !== 'all' ? 'Không có đề xuất phù hợp bộ lọc' : scope === 'mine' ? 'Bạn chưa có đề xuất ứng lương nào' : 'Không có đề xuất ứng lương nào'"
        description="Đề xuất ứng lương được người có thẩm quyền duyệt và khấu trừ vào kỳ lương của tháng được chọn."
      />
      <DataTable v-else :columns="columns" :rows="filtered" :selected-key="drawerOpen && detail ? detail.id : null" @row-click="openDetail">
        <template #cell-user_name="{ row }">
          <div class="cell-primary">{{ row.user_name || '—' }}</div>
          <div class="faint">{{ row.department_name || 'Chưa xếp phòng' }}</div>
        </template>
        <template #cell-amount="{ row }">
          <strong class="tabular">{{ fmtMoney(row.amount) }}</strong>
        </template>
        <template #cell-reason="{ row }">
          <div class="reason">{{ row.reason || '—' }}</div>
          <div class="faint tabular">Gửi {{ fmtDateTime(row.created_at) }}<template v-if="row.needed_date"> · cần nhận {{ fmtDate(row.needed_date) }}</template></div>
        </template>
        <template #cell-status="{ row }">
          <div class="chip-row">
            <StatusChip :tone="statusTone(ADVANCE_STATUS, row.status)">{{ statusLabel(ADVANCE_STATUS, row.status) }}</StatusChip>
            <span v-if="row.deduct_ym" class="faint tabular">Trừ lương tháng {{ ymLabel(row.deduct_ym) }}</span>
          </div>
        </template>
      </DataTable>
    </StateBlock>

    <!-- Chi tiết đề xuất -->
    <DetailDrawer :open="drawerOpen" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 class="drawer-h">Đề xuất ứng lương</h3>
          <div v-if="detail" class="chip-row" style="margin-top: 6px">
            <span class="faint">{{ detail.user_name || '—' }}</span>
            <StatusChip :tone="statusTone(ADVANCE_STATUS, detail.status)">{{ statusLabel(ADVANCE_STATUS, detail.status) }}</StatusChip>
          </div>
        </div>
      </template>
      <div v-if="detail" class="kv-list">
        <div class="kv"><span class="kv-k">Số tiền đề nghị</span><span class="kv-v tabular"><strong>{{ fmtMoney(detail.amount) }}</strong> đồng</span></div>
        <div class="kv"><span class="kv-k">Người đề xuất</span><span class="kv-v">{{ detail.user_name || '—' }}<template v-if="detail.department_name"> · {{ detail.department_name }}</template></span></div>
        <div class="kv"><span class="kv-k">Ngày gửi</span><span class="kv-v tabular">{{ fmtDateTime(detail.created_at) }}</span></div>
        <div class="kv"><span class="kv-k">Ngày cần nhận</span><span class="kv-v tabular">{{ fmtDate(detail.needed_date) }}</span></div>
        <div class="kv"><span class="kv-k">Lý do</span><span class="kv-v pre">{{ detail.reason || '—' }}</span></div>
        <div v-if="detail.decided_at" class="kv"><span class="kv-k">Người quyết định</span><span class="kv-v">{{ detail.decided_by_name || '—' }} · <span class="tabular">{{ fmtDateTime(detail.decided_at) }}</span></span></div>
        <div v-if="detail.decision_note" class="kv"><span class="kv-k">Ý kiến</span><span class="kv-v pre">{{ detail.decision_note }}</span></div>
        <div v-if="detail.deduct_ym" class="kv"><span class="kv-k">Khấu trừ vào</span><span class="kv-v tabular">Lương tháng {{ ymLabel(detail.deduct_ym) }}</span></div>
        <div v-if="detail.deducted_period_name" class="kv"><span class="kv-k">Đã trừ ở kỳ</span><span class="kv-v">{{ detail.deducted_period_name }}</span></div>
      </div>
      <template #footer>
        <template v-if="detail">
          <BaseButton v-if="detail.can_decide" variant="ok" size="sm" @click="openAction('approve')">
            <AppIcon name="check" :size="15" />
            <span>Duyệt</span>
          </BaseButton>
          <BaseButton v-if="detail.can_decide" variant="secondary" size="sm" @click="openAction('reject')">Không duyệt</BaseButton>
          <BaseButton v-if="detail.can_set_deduct" variant="secondary" size="sm" @click="openAction('deduct')">Đổi tháng khấu trừ</BaseButton>
          <BaseButton v-if="detail.can_cancel" variant="danger" size="sm" @click="openAction('cancel')">
            <AppIcon name="x" :size="15" />
            <span>Hủy đề xuất</span>
          </BaseButton>
          <span v-if="!detail.can_decide && !detail.can_set_deduct && !detail.can_cancel" class="faint">Chỉ xem theo phạm vi quyền</span>
        </template>
      </template>
    </DetailDrawer>

    <!-- Tạo đề xuất -->
    <BaseModal :open="createOpen" title="Đề xuất ứng lương" @close="createOpen = false">
      <form id="pr-adv-form" @submit.prevent="submitCreate">
        <div class="field-row">
          <div class="field-group">
            <label for="pr-adv-amount">Số tiền đề nghị ứng (đồng) *</label>
            <NInputNumber
              v-model:value="form.amount"
              :min="1000"
              :max="10000000000"
              :step="100000"
              :show-button="false"
              :format="fmtInput"
              :parse="parseInput"
              placeholder="Ví dụ 2.000.000"
              :input-props="{ id: 'pr-adv-amount', inputmode: 'numeric' }"
            />
          </div>
          <div class="field-group">
            <label for="pr-adv-date">Ngày cần nhận</label>
            <NInput v-model:value="form.needed_date" placeholder="" :input-props="{ id: 'pr-adv-date', type: 'date' }" />
          </div>
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="pr-adv-reason">Lý do *</label>
          <NInput v-model:value="form.reason" type="textarea" maxlength="2000" :autosize="{ minRows: 3, maxRows: 5 }" :input-props="{ id: 'pr-adv-reason', required: true }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="pr-adv-form" :loading="acting">Gửi đề xuất</BaseButton>
      </template>
    </BaseModal>

    <!-- Duyệt / không duyệt / đổi tháng khấu trừ / hủy -->
    <BaseModal :open="!!actionKind" :title="ACTION_TITLE[actionKind] || ''" width="460px" @close="actionKind = ''">
      <p v-if="actionKind === 'cancel'" class="flow-msg">Hủy đề xuất ứng lương đang chờ duyệt này? Thao tác không hoàn tác được.</p>
      <div v-if="actionKind === 'approve' || actionKind === 'deduct'" class="field-group">
        <label for="pr-adv-ym">Khấu trừ vào lương tháng *</label>
        <NInput v-model:value="actionYm" placeholder="" :input-props="{ id: 'pr-adv-ym', type: 'month', required: true }" />
      </div>
      <div v-if="actionKind === 'approve' || actionKind === 'reject'" class="field-group" style="margin-bottom: 0">
        <label for="pr-adv-note">{{ actionKind === 'approve' ? 'Ý kiến (không bắt buộc)' : 'Lý do không duyệt *' }}</label>
        <NInput v-model:value="actionNote" type="textarea" maxlength="2000" :autosize="{ minRows: 3, maxRows: 5 }" :input-props="{ id: 'pr-adv-note', required: actionKind === 'reject' }" />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="actionKind = ''">Đóng</BaseButton>
        <BaseButton :variant="actionKind === 'cancel' ? 'danger' : actionKind === 'approve' ? 'ok' : 'accent'" :loading="acting" @click="submitAction">Xác nhận</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, inject, onMounted, reactive, ref, watch } from 'vue';
import { NInput, NInputNumber, NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateBlock from './StateBlock.vue';
import { PAYROLL_STORE, usePayroll } from './payrollApi';
import { ADVANCE_STATUS, errInfo, fmtDate, fmtDateTime, fmtMoney, statusLabel, statusTone, ymLabel } from './payrollUtil';

const props = defineProps({
  initialScope: { type: String, default: '' }
});

const pr = usePayroll();
const perms = pr.perms;
const store = inject(PAYROLL_STORE);

const ACTION_TITLE = { approve: 'Duyệt đề xuất ứng lương', reject: 'Không duyệt đề xuất', deduct: 'Đổi tháng khấu trừ', cancel: 'Hủy đề xuất ứng lương' };

const scopeOptions = computed(() => [
  { label: 'Của tôi', value: 'mine' },
  ...(perms.value.read ? [{ label: 'Chờ duyệt (toàn Ban)', value: 'pending' }, { label: 'Tất cả (toàn Ban)', value: 'all' }] : [])
]);
const scope = ref(perms.value.read && ['pending', 'all'].includes(props.initialScope) ? props.initialScope : 'mine');
const search = ref('');
const statusFilter = ref('all');
const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  ...Object.entries(ADVANCE_STATUS).map(([value, [label]]) => ({ label, value }))
];

const columns = [
  { key: 'user_name', label: 'Người đề xuất' },
  { key: 'amount', label: 'Số tiền (đồng)', align: 'right', width: '150px' },
  { key: 'reason', label: 'Lý do' },
  { key: 'status', label: 'Trạng thái' }
];

const list = ref([]);
const loading = ref(false);
const error = ref(null);

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase();
  return list.value.filter((a) => {
    if (statusFilter.value !== 'all' && a.status !== statusFilter.value) return false;
    return !q || `${a.user_name || ''} ${a.department_name || ''} ${a.reason || ''}`.toLowerCase().includes(q);
  });
});

async function load() {
  loading.value = true;
  error.value = null;
  try {
    const res = await pr.get(`/advances?scope=${scope.value}`);
    list.value = Array.isArray(res) ? res : [];
    if (detail.value) detail.value = list.value.find((a) => a.id === detail.value.id) || null;
    if (!detail.value) drawerOpen.value = false;
  } catch (e) {
    error.value = errInfo(e);
    list.value = [];
  } finally {
    loading.value = false;
  }
}

// ── Chi tiết + thao tác ────────────────────────────────────────────────────
const drawerOpen = ref(false);
const detail = ref(null);
const acting = ref(false);
const actionKind = ref('');
const actionNote = ref('');
const actionYm = ref('');

function openDetail(row) {
  detail.value = row;
  drawerOpen.value = true;
}
function thisMonth() {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`;
}
function openAction(kind) {
  if (pr.blockedInPreview()) return;
  actionNote.value = '';
  const a = detail.value;
  actionYm.value = a?.deduct_ym || (a?.needed_date ? String(a.needed_date).slice(0, 7) : thisMonth());
  actionKind.value = kind;
}
async function submitAction() {
  const a = detail.value;
  const kind = actionKind.value;
  if (!a || !kind) return;
  const note = (actionNote.value || '').trim();
  const ym = (actionYm.value || '').trim();
  if (kind === 'reject' && !note) {
    pr.toast.push('Vui lòng nêu lý do không duyệt.', 'danger');
    return;
  }
  if ((kind === 'approve' || kind === 'deduct') && !/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) {
    pr.toast.push('Vui lòng chọn tháng khấu trừ hợp lệ.', 'danger');
    return;
  }
  acting.value = true;
  try {
    if (kind === 'approve') {
      await pr.post(`/advances/${a.id}/decide`, { approve: true, deduct_ym: ym, ...(note ? { note } : {}) });
      pr.toast.push('Đã duyệt đề xuất ứng lương', 'ok');
    } else if (kind === 'reject') {
      await pr.post(`/advances/${a.id}/decide`, { approve: false, note });
      pr.toast.push('Đã ghi nhận không duyệt', 'ok');
    } else if (kind === 'deduct') {
      await pr.put(`/advances/${a.id}/deduct`, { deduct_ym: ym });
      pr.toast.push('Đã đổi tháng khấu trừ', 'ok');
    } else if (kind === 'cancel') {
      await pr.post(`/advances/${a.id}/cancel`);
      pr.toast.push('Đã hủy đề xuất ứng lương', 'ok');
    }
    actionKind.value = '';
    await load();
  } catch (e) {
    pr.toast.push(e?.message || 'Thao tác không thành công', 'danger');
  } finally {
    acting.value = false;
  }
}

// ── Tạo đề xuất ────────────────────────────────────────────────────────────
const createOpen = ref(false);
const form = reactive({ amount: null, needed_date: '', reason: '' });
const nf = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const fmtInput = (v) => (v === null || v === undefined ? '' : nf.format(v));
const parseInput = (s) => {
  const digits = String(s || '').replace(/[^\d]/g, '');
  return digits ? Number(digits) : null;
};

function openCreate() {
  createOpen.value = true;
}
async function submitCreate() {
  if (pr.blockedInPreview()) {
    createOpen.value = false;
    return;
  }
  const reason = (form.reason || '').trim();
  if (!form.amount || form.amount < 1000 || !reason) {
    pr.toast.push('Vui lòng nhập số tiền (tối thiểu 1.000 đồng) và lý do.', 'danger');
    return;
  }
  acting.value = true;
  try {
    const body = { amount: form.amount, reason };
    if (form.needed_date) body.needed_date = form.needed_date;
    await pr.post('/advances', body);
    pr.toast.push('Đã gửi đề xuất ứng lương', 'ok');
    createOpen.value = false;
    form.amount = null;
    form.needed_date = '';
    form.reason = '';
    if (scope.value !== 'mine') scope.value = 'mine';
    else await load();
  } catch (e) {
    pr.toast.push(e?.message || 'Không gửi được đề xuất', 'danger');
  } finally {
    acting.value = false;
  }
}

watch(scope, load);
watch(() => store.tick, load);
onMounted(load);
</script>

<style scoped>
.filter-sel { width: 190px; }
.cell-primary { font-weight: 600; color: var(--ink); }
.reason { max-width: 360px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chip-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.drawer-h { font-size: 17px; font-weight: 700; margin: 0; }
.kv-list { display: flex; flex-direction: column; }
.kv { display: flex; gap: 14px; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.kv-k { width: 132px; flex-shrink: 0; color: var(--ink-faint); font-weight: 500; }
.kv-v { flex: 1; min-width: 0; color: var(--ink); }
.kv-v.pre { white-space: pre-wrap; overflow-wrap: anywhere; }
.flow-msg { margin: 0; color: var(--ink-soft); font-size: 13.5px; line-height: 1.55; }
@media (max-width: 560px) {
  .filter-sel { width: 100%; }
}
</style>

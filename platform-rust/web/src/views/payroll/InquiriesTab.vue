<template>
  <div>
    <FilterBar v-model="search" placeholder="Tìm theo người gửi, kỳ lương...">
      <NSelect v-model:value="status" :options="statusOptions" aria-label="Lọc trạng thái" style="width: 190px" />
    </FilterBar>
    <StateBlock :loading="loading" :error="error" label="Không tải được thắc mắc" @retry="load">
      <EmptyState v-if="!filtered.length" icon="comment" title="Không có thắc mắc nào" description="Thắc mắc người lao động gửi từ phiếu lương sẽ hiện ở đây." />
      <DataTable v-else :columns="columns" :rows="filtered" :selected-key="thread?.id ?? null" @row-click="(r) => open(r.id)">
        <template #cell-user_name="{ row }">
          <div><b>{{ row.user_name || '—' }}</b></div>
          <div class="faint">{{ row.department_name || 'Chưa xếp phòng' }}</div>
        </template>
        <template #cell-period_name="{ row }">
          <div>{{ row.period_name }}</div>
          <div class="faint">Tháng {{ monthLabel(row) }} · {{ row.message_count }} tin</div>
        </template>
        <template #cell-last_message_at="{ row }"><span class="tabular">{{ fmtDateTime(row.last_message_at) }}</span></template>
        <template #cell-status="{ row }">
          <StatusChip :tone="statusTone(INQUIRY_STATUS, row.status)">{{ statusLabel(INQUIRY_STATUS, row.status) }}</StatusChip>
        </template>
      </DataTable>
    </StateBlock>

    <DetailDrawer :open="drawer" :width="520" @close="drawer = false">
      <template #header>
        <div>
          <h3 style="margin: 0; font-size: 17px">{{ thread?.user_name || 'Thắc mắc phiếu lương' }}</h3>
          <div v-if="thread" class="faint">{{ thread.period_name }}</div>
        </div>
      </template>
      <StateBlock :loading="threadLoading" :error="threadError" label="Không tải được thắc mắc" @retry="open(openId)">
        <template v-if="thread">
          <div v-for="m in thread.messages || []" :key="m.id" class="msg" :class="{ mine: m.mine }">
            <div class="msg-head"><b>{{ m.user_name || '—' }}</b><span class="mono">{{ fmtDateTime(m.created_at) }}</span></div>
            <div class="msg-body">{{ m.body }}</div>
          </div>
          <NInput v-model:value="reply" type="textarea" maxlength="4000" :autosize="{ minRows: 3, maxRows: 6 }" placeholder="Nội dung trả lời" />
        </template>
      </StateBlock>
      <template #footer>
        <template v-if="thread">
          <BaseButton size="sm" variant="secondary" :loading="slipLoading" @click="openSlip">Xem phiếu lương người gửi</BaseButton>
          <BaseButton size="sm" :loading="busy" :disabled="!reply.trim()" @click="send">Gửi trả lời</BaseButton>
          <BaseButton size="sm" variant="secondary" :loading="busy" @click="toggleClose">{{ thread.status === 'closed' ? 'Mở lại' : 'Đóng thắc mắc' }}</BaseButton>
        </template>
      </template>
    </DetailDrawer>

    <BaseModal :open="!!slip" title="Phiếu lương để đối chiếu" width="560px" @close="slip = null">
      <SlipSheet v-if="slip" :slip="slip" />
      <template #footer>
        <BaseButton variant="ghost" @click="slip = null">Đóng</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, inject, onMounted, ref, watch } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SlipSheet from './SlipSheet.vue';
import StateBlock from './StateBlock.vue';
import { PAYROLL_STORE, usePayroll } from './payrollApi';
import { INQUIRY_STATUS, errInfo, fmtDateTime, monthLabel, statusLabel, statusTone } from './payrollUtil';

const props = defineProps({ initialId: { type: Number, default: null } });
const pr = usePayroll();
const store = inject(PAYROLL_STORE);

const columns = [
  { key: 'user_name', label: 'Người gửi' },
  { key: 'period_name', label: 'Kỳ lương' },
  { key: 'last_message_at', label: 'Tin mới nhất', width: '170px' },
  { key: 'status', label: 'Trạng thái' }
];
const statusOptions = [{ label: 'Mọi trạng thái', value: 'all' }, ...Object.entries(INQUIRY_STATUS).map(([value, [label]]) => ({ value, label }))];
const status = ref('all');
const search = ref('');
const list = ref([]);
const loading = ref(false);
const error = ref(null);
const filtered = computed(() => {
  const q = search.value.trim().toLowerCase();
  return q ? list.value.filter((r) => `${r.user_name || ''} ${r.department_name || ''} ${r.period_name || ''}`.toLowerCase().includes(q)) : list.value;
});

async function load() {
  loading.value = true;
  error.value = null;
  try {
    const res = await pr.get(status.value === 'all' ? '/inquiries' : `/inquiries?status=${status.value}`);
    list.value = Array.isArray(res) ? res : [];
  } catch (e) {
    error.value = errInfo(e);
    list.value = [];
  } finally {
    loading.value = false;
  }
}

const drawer = ref(false);
const openId = ref(null);
const thread = ref(null);
const threadLoading = ref(false);
const threadError = ref(null);
const reply = ref('');
const busy = ref(false);

async function open(id) {
  openId.value = id;
  drawer.value = true;
  thread.value = null;
  reply.value = '';
  threadError.value = null;
  threadLoading.value = true;
  try {
    thread.value = await pr.get(`/inquiries/${id}`);
  } catch (e) {
    threadError.value = errInfo(e);
  } finally {
    threadLoading.value = false;
  }
}
const slip = ref(null);
const slipLoading = ref(false);
async function openSlip() {
  const t = thread.value;
  if (!t?.period_id || !t?.user_id) return;
  slipLoading.value = true;
  try {
    const res = await pr.get(`/periods/${t.period_id}/slips/${t.user_id}`);
    drawer.value = false;
    slip.value = res;
  } catch (e) {
    pr.toast.push(e?.message || 'Không mở được phiếu lương', 'danger');
  } finally {
    slipLoading.value = false;
  }
}
async function act(fn) {
  busy.value = true;
  try {
    await fn();
    await Promise.all([open(openId.value), load()]);
  } catch (e) {
    pr.toast.push(e?.message || 'Thao tác không thành công', 'danger');
  } finally {
    busy.value = false;
  }
}
const send = () => act(() => pr.post(`/inquiries/${openId.value}/messages`, { body: reply.value.trim() }));
const toggleClose = () => act(() => pr.post(`/inquiries/${openId.value}/close`, { reopen: thread.value.status === 'closed' }));

watch(status, load);
watch(() => store.tick, load);
onMounted(() => Promise.all([load(), props.initialId ? open(props.initialId) : null]));
</script>

<style scoped>
.msg { padding: 9px 11px; border: 1px solid var(--border); border-radius: var(--r-sm); margin-bottom: 8px; }
.msg.mine { background: var(--accent-soft); }
.msg-head { display: flex; justify-content: space-between; gap: 8px; font-size: 12.5px; }
.msg-body { white-space: pre-wrap; overflow-wrap: anywhere; margin-top: 3px; }
</style>

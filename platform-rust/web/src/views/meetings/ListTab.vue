<template>
  <div class="mt-stack">
    <SubNav :model-value="scope" :tabs="scopes" aria-label="Phạm vi danh sách" @update:model-value="setScope" />
    <FilterBar v-model="filters.q" placeholder="Tìm tiêu đề, nội dung, địa điểm..." @update:model-value="debounced">
      <NSelect v-model:value="filters.when" :options="whenOpts" class="mt-sel" aria-label="Thời điểm" @update:value="load" />
      <NSelect v-model:value="filters.kind" :options="optionsOf(meta.kinds)" clearable placeholder="Loại họp" class="mt-sel" @update:value="load" />
      <NSelect v-model:value="filters.status" :options="statusOpts" clearable placeholder="Trạng thái" class="mt-sel" @update:value="load" />
      <NSelect v-model:value="filters.room_id" :options="roomOpts" clearable placeholder="Phòng họp" class="mt-sel" @update:value="load" />
      <DeptSelect v-model="filters.dept_id" class="mt-sel" @update:model-value="load" />
      <input v-model="filters.from" type="date" class="mt-input" aria-label="Từ ngày" @change="load" />
      <input v-model="filters.to" type="date" class="mt-input" aria-label="Đến ngày" @change="load" />
      <BaseButton variant="secondary" size="sm" @click="exportCsv"><AppIcon name="download" :size="14" /><span>Xuất CSV</span></BaseButton>
    </FilterBar>

    <div v-if="pendingInvites.length && scope !== 'invites'" class="mt-card mt-soft">
      <div class="mt-between" style="margin-bottom: 6px">
        <b>Lời mời chờ phản hồi ({{ pendingInvites.length }})</b>
        <button type="button" class="mt-link" @click="setScope('invites')">Xem tất cả</button>
      </div>
      <div v-for="inv in pendingInvites.slice(0, 5)" :key="inv.id" class="mt-between" style="padding: 5px 0; border-top: 1px solid var(--border)">
        <button type="button" class="mt-link" @click="$emit('open', inv.id)">
          {{ inv.title }} <span class="faint">· {{ whenText(inv) }} · {{ inv.place || inv.chair_name || '' }}</span>
        </button>
        <div class="mt-row">
          <BaseButton variant="ok" size="sm" @click="quickAccept(inv)">Tham dự</BaseButton>
          <BaseButton variant="secondary" size="sm" @click="quickDecline(inv)">Không dự</BaseButton>
        </div>
      </div>
    </div>

    <StateView :state="state" :message="error" title="" icon="video" @retry="load">
      <DataTable :columns="cols" :rows="rows" @row-click="(r) => $emit('open', r.id)">
        <template #cell-title="{ row }">
          <div class="mt-title-cell">{{ row.title }}</div>
          <div class="faint">{{ row.kind_name }}<template v-if="row.series_id"> · Lặp lại</template></div>
        </template>
        <template #cell-start_at="{ row }"><span class="tabular">{{ whenText(row) }}</span></template>
        <template #cell-place="{ row }">
          <div>{{ row.place || '—' }}</div>
          <div class="faint">{{ row.chair_name || row.chair_text || '' }}</div>
        </template>
        <template #cell-member_count="{ row }">
          <span class="tabular">{{ row.accept_count }}/{{ row.member_count }}</span>
        </template>
        <template #cell-status="{ row }">
          <div class="mt-row">
            <StatusChip :tone="MEETING_STATUS[row.status]?.tone">{{ MEETING_STATUS[row.status]?.label || row.status }}</StatusChip>
            <template v-if="filters.when === 'past' && row.my_attendance">
              <StatusChip :tone="myAttendMeta(row).tone">{{ myAttendMeta(row).label }}</StatusChip>
            </template>
            <StatusChip v-else-if="row.my_response" :tone="RESPONSE[row.my_response]?.tone">{{ RESPONSE[row.my_response]?.label }}</StatusChip>
          </div>
          <div v-if="scope === 'invites' && row.status === 'scheduled'" class="mt-row" style="margin-top: 4px" @click.stop>
            <BaseButton variant="ok" size="sm" @click="quickAccept(row)">Tham dự</BaseButton>
            <BaseButton variant="secondary" size="sm" @click="quickDecline(row)">Không dự</BaseButton>
          </div>
        </template>
      </DataTable>
    </StateView>

    <template v-if="showPast">
      <h4 class="mt-h">Đã diễn ra (30 ngày qua)</h4>
      <p v-if="!pastRows.length" class="faint">Không có cuộc họp nào trong 30 ngày qua.</p>
      <DataTable v-else :columns="pastCols" :rows="pastRows" @row-click="(r) => $emit('open', r.id)">
        <template #cell-title="{ row }">
          <div class="mt-title-cell">{{ row.title }}</div>
          <div class="faint">{{ row.kind_name }}<template v-if="row.series_id"> · Lặp lại</template></div>
        </template>
        <template #cell-start_at="{ row }"><span class="tabular">{{ whenText(row) }}</span></template>
        <template #cell-my_attendance="{ row }">
          <StatusChip v-if="row.status === 'cancelled'" tone="cancelled">Đã hủy</StatusChip>
          <StatusChip v-else-if="row.my_attendance" :tone="myAttendMeta(row).tone">{{ myAttendMeta(row).label }}</StatusChip>
          <span v-else class="faint">Chưa điểm danh</span>
        </template>
      </DataTable>
    </template>
    <ConfirmModal v-bind="confirm.bind.value" @close="confirm.close" @confirm="confirm.confirm" />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import { meetingsApi } from '@/api/meetings';
import SubNav from '@/components/ui/SubNav.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { todayIso } from '@/utils/format';
import { MEETING_STATUS, RESPONSE, addDays, optionsOf, useAct, useConfirm, whenText } from './util';

const props = defineProps({
  meta: { type: Object, required: true },
  scope: { type: String, default: 'mine' }
});
const emit = defineEmits(['open', 'update:scope']);
const { run } = useAct();
const confirm = useConfirm();

const scopes = computed(() => {
  const list = [
    { key: 'mine', label: 'Của tôi' },
    { key: 'invites', label: 'Lời mời chờ phản hồi' },
    { key: 'created', label: 'Tôi tổ chức' },
    { key: 'org', label: 'Lịch cơ quan' }
  ];
  if (props.meta?.perms?.viewAll) list.push({ key: 'all', label: 'Tất cả' });
  return list;
});
const pendingInvites = ref([]);
const pastRows = ref([]);
const showPast = computed(() => props.scope === 'mine' && filters.when === 'upcoming' && !loading.value && !error.value);
const pastCols = [
  { key: 'title', label: 'Cuộc họp', minWidth: 220 },
  { key: 'start_at', label: 'Thời gian', width: 190 },
  { key: 'my_attendance', label: 'Điểm danh của tôi', width: 200 }
];
function myAttendMeta(row) {
  const a = row.my_attendance;
  if (a === 'present') return { label: 'Có mặt', tone: 'done' };
  if (a === 'late') {
    const mins = Number(row.my_late_minutes) || 0;
    const thr = Number(props.meta?.lateThreshold) || 15;
    const bad = mins >= thr && !row.my_excused;
    return { label: `Muộn ${mins}′${row.my_excused ? ' (được phép)' : ''}`, tone: bad ? 'danger' : 'review' };
  }
  if (a === 'absent') return { label: row.my_excused ? 'Vắng có lý do' : 'Vắng không lý do', tone: row.my_excused ? 'review' : 'danger' };
  return { label: a, tone: 'todo' };
}
const whenOpts = [
  { value: 'upcoming', label: 'Sắp và đang diễn ra' },
  { value: 'past', label: 'Đã diễn ra' },
  { value: '', label: 'Mọi thời điểm' }
];
const statusOpts = Object.entries(MEETING_STATUS).map(([value, v]) => ({ value, label: v.label }));
const roomOpts = computed(() => (props.meta.rooms || []).map((r) => ({ value: r.id, label: r.name })));
const cols = [
  { key: 'title', label: 'Cuộc họp', minWidth: 220 },
  { key: 'start_at', label: 'Thời gian', width: 190 },
  { key: 'place', label: 'Địa điểm / Chủ trì', width: 180 },
  { key: 'member_count', label: 'Nhận dự', width: 100, align: 'right' },
  { key: 'status', label: 'Trạng thái', width: 200 }
];

const filters = reactive({ q: '', when: 'upcoming', kind: null, status: null, room_id: null, dept_id: null, from: '', to: '' });
const rows = ref([]);
const loading = ref(true);
const error = ref('');
let seq = 0;
let timer = null;

const state = computed(() => (loading.value ? 'loading' : error.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));
const query = () => ({
  ...filters,
  q: filters.q.trim(),
  scope: props.scope === 'all' ? '' : props.scope
});

async function load() {
  const my = ++seq;
  loading.value = true;
  error.value = '';
  try {
    const [r, inv, past] = await Promise.all([
      meetingsApi.list(query()),
      props.scope === 'mine' ? meetingsApi.list({ scope: 'invites', when: 'upcoming' }).catch(() => []) : Promise.resolve([]),
      props.scope === 'mine' ? meetingsApi.list({ scope: 'mine', when: 'past', from: addDays(todayIso(), -30) }).catch(() => []) : Promise.resolve([])
    ]);
    if (my === seq) {
      rows.value = Array.isArray(r) ? r : [];
      if (props.scope === 'mine') pendingInvites.value = Array.isArray(inv) ? inv : [];
      pastRows.value = Array.isArray(past) ? past : [];
    }
  } catch (e) {
    if (my === seq) error.value = e.message;
  } finally {
    if (my === seq) loading.value = false;
  }
}
function debounced() { clearTimeout(timer); timer = setTimeout(load, 300); }
function setScope(s) { emit('update:scope', s); }
function exportCsv() { run(() => meetingsApi.exportList(query())); }
async function quickAccept(row) {
  if (await run(() => meetingsApi.respond(row.id, { response: 'accept' }), 'Đã xác nhận tham dự')) load();
}
function quickDecline(row) {
  confirm.ask({ title: 'Báo không tham dự', message: row.title, okText: 'Gửi', reasonMode: 'required', reasonLabel: 'Lý do không tham dự' }, async (note) => {
    const ok = await run(() => meetingsApi.respond(row.id, { response: 'decline', note }), 'Đã ghi nhận không tham dự');
    if (ok) load();
    return ok;
  });
}

watch(() => props.scope, load);
onMounted(load);
onBeforeUnmount(() => clearTimeout(timer));
</script>

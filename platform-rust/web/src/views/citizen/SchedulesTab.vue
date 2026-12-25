<template>
  <div>
    <FilterBar :searchable="false">
      <div class="tool-row">
        <BaseButton variant="secondary" size="sm" aria-label="Tháng trước" @click="shiftMonth(-1)">
          <span class="flip"><AppIcon name="chevronRight" :size="15" /></span>
        </BaseButton>
        <span class="month-label tabular">Tháng {{ month.slice(5, 7) }}/{{ month.slice(0, 4) }}</span>
        <BaseButton variant="secondary" size="sm" aria-label="Tháng sau" @click="shiftMonth(1)">
          <AppIcon name="chevronRight" :size="15" />
        </BaseButton>
        <BaseButton v-if="month !== thisMonth" variant="ghost" size="sm" @click="month = thisMonth">Tháng này</BaseButton>
      </div>
      <NSelect v-model:value="kindFilter" :options="kindOptions" aria-label="Lọc theo hình thức tiếp" class="filter-sel" />
      <NCheckbox v-model:checked="mineOnly">Lịch của tôi</NCheckbox>
      <BaseButton v-if="canEdit" variant="secondary" size="sm" @click="openGenerate">
        <AppIcon name="calendar" :size="15" />
        <span>Tạo lịch lặp</span>
      </BaseButton>
      <BaseButton v-if="canEdit" size="sm" @click="openForm(null)">
        <AppIcon name="plus" :size="15" />
        <span>Thêm lịch tiếp</span>
      </BaseButton>
      <BaseButton variant="secondary" size="sm" :disabled="loading" @click="printing = true">
        <AppIcon name="printer" :size="15" />
        <span>In lịch tháng</span>
      </BaseButton>
    </FilterBar>

    <div v-if="forbidden" class="ct-deny">
      <EmptyState icon="shield" title="Bạn không đủ quyền xem lịch tiếp công dân" :description="forbidden" />
    </div>

    <div v-else-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được lịch tiếp công dân:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="load">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-else-if="loading" :count="3" :height="56" />

    <EmptyState
      v-else-if="!rows.length"
      icon="calendar"
      title="Chưa có lịch tiếp công dân trong tháng này"
      :description="canEdit ? 'Thêm lịch tiếp thường xuyên, định kỳ của lãnh đạo để công khai và phân công người tiếp.' : 'Lịch tiếp do Tổ Tiếp dân lập sẽ hiển thị tại đây.'"
    >
      <template v-if="canEdit" #action>
        <BaseButton size="sm" @click="openForm(null)">
          <AppIcon name="plus" :size="15" />
          <span>Thêm lịch tiếp</span>
        </BaseButton>
      </template>
    </EmptyState>

    <BaseCard v-else>
      <div v-for="day in days" :key="day.date" class="sd">
        <div class="sd-date">
          <div>{{ weekdayName(day.date) }}</div>
          <strong class="tabular">{{ fmtDate(day.date) }}</strong>
        </div>
        <div class="sd-items">
          <div v-for="s in day.items" :key="s.id" :class="['sd-item', s.kind, { cancelled: s.status === 'cancelled' }]">
            <span class="sd-time tabular">{{ s.start_time }}–{{ s.end_time }}</span>
            <div class="sd-main">
              <div class="chip-row" style="margin-top: 0">
                <StatusChip :tone="kindTone(s.kind)">{{ shortLabel(L(meta, 'reception_kind', s.kind)) }}</StatusChip>
                <strong class="sd-title">{{ s.title || '—' }}</strong>
                <StatusChip v-if="s.status !== 'planned'" :tone="s.status === 'done' ? 'done' : 'cancelled'">{{ L(meta, 'schedule_status', s.status) }}</StatusChip>
              </div>
              <div class="faint">{{ subLine(s) }}</div>
              <div v-if="s.note" class="sd-note">{{ s.note }}</div>
            </div>
            <div v-if="canEdit" class="sub-act">
              <BaseButton v-if="meta?.perms?.can_receive && s.status !== 'cancelled'" variant="secondary" size="sm" title="Vào sổ lượt tiếp theo buổi lịch này" @click="openReception(s)">
                <AppIcon name="plus" :size="14" />
                <span>Lượt tiếp</span>
              </BaseButton>
              <BaseButton variant="ghost" size="sm" aria-label="Sửa lịch tiếp" @click="openForm(s)"><AppIcon name="pen" :size="14" /></BaseButton>
              <BaseButton variant="ghost" size="sm" aria-label="Xóa lịch tiếp" @click="openDelete(s)"><AppIcon name="x" :size="14" /></BaseButton>
            </div>
          </div>
        </div>
      </div>
    </BaseCard>
    <p class="faint sd-rule">
      Giờ tiếp công dân theo Nội quy tiếp công dân của Ban: Thứ Hai đến Thứ Sáu, sáng 07:30 đến 11:30, chiều 13:00 đến 17:00. Giám đốc Ban tiếp công dân định kỳ theo lịch niêm yết công khai tại trụ sở.
    </p>

    <SchedulePrint v-if="printing" :open="printing" :meta="meta" :month="month" :kind="kindFilter === 'all' ? '' : kindFilter" @close="closePrint" />
    <ReceptionForm :open="recOpen" :meta="meta" :preset="recPreset" :user-options="userOptions" @close="recOpen = false" @saved="onReceptionSaved" />

    <FormDialog
      :open="dlg.open"
      :title="dlg.title"
      :intro="dlg.intro"
      :intro-tone="dlg.introTone"
      :fields="dlg.fields"
      :initial="dlg.initial"
      :submit-text="dlg.submitText"
      :variant="dlg.variant"
      :busy="acting"
      :error="dlg.error"
      form-id="ct-schedule-dialog"
      @close="dlg.open = false"
      @submit="submitDialog"
    />
  </div>
</template>

<script setup>
// Lịch tiếp công dân theo tháng, gom theo ngày: xem, thêm, sửa, xóa (cờ `can_edit`), vào sổ lượt tiếp theo buổi, in lịch.
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { NCheckbox, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { citizenApi } from '@/api/citizen';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import FormDialog from './FormDialog.vue';
import ReceptionForm from './ReceptionForm.vue';
import SchedulePrint from './SchedulePrint.vue';
import { qv, useCitizenQuery } from './query';
import { L, fmtDate, kindTone, loadUserNames, loadUserOptions, optsOf, shortLabel, todayStr, weekdayName } from './shared';

const props = defineProps({
  meta: { type: Object, default: null }
});
const emit = defineEmits(['changed']);

const toast = useToastStore();

const { route, patch, go } = useCitizenQuery();
const q0 = route.query;
const thisMonth = todayStr().slice(0, 7);
const month = ref(/^\d{4}-\d{2}$/.test(qv(q0.month)) ? qv(q0.month) : thisMonth);
const kindFilter = ref(qv(q0.kind) || 'all');
const mineOnly = ref(qv(q0.mine) === '1');
const printing = ref(qv(q0.print) === '1');
const names = ref(new Map());
const recOpen = ref(false);
const recPreset = ref(null);
const loading = ref(false);
const loadError = ref('');
const forbidden = ref('');
const rows = ref([]);
const canEdit = ref(false);
const acting = ref(false);
const userOptions = ref([]);
const dlg = reactive({ open: false, title: '', intro: '', introTone: 'info', fields: [], initial: {}, submitText: 'Lưu', variant: 'accent', error: '', run: null });

const days = computed(() => {
  const by = new Map();
  for (const s of rows.value) {
    if (!by.has(s.date)) by.set(s.date, []);
    by.get(s.date).push(s);
  }
  return [...by.entries()].map(([date, items]) => ({ date, items }));
});
function subLine(s) {
  const members = (s.member_ids || []).map((id) => names.value.get(id) || `#${id}`).join(', ');
  return [
    s.host_name ? `Chủ trì: ${s.host_name}` : '', members ? `Người tiếp: ${members}` : '', s.location,
    s.reception_count ? `đã tiếp ${s.reception_count} lượt` : ''
  ].filter(Boolean).join('; ');
}

async function openReception(s) {
  await ensureUsers();
  recPreset.value = { schedule_id: s.id, kind: s.kind, host_id: s.host_id, received_at: `${s.date} ${s.start_time}` };
  recOpen.value = true;
}
function onReceptionSaved(res) {
  recOpen.value = false;
  emit('changed');
  if (res?.id) go('receptions', { id: String(res.id) });
}
function closePrint() {
  printing.value = false;
  patch({ print: '' });
}
const kindOptions = computed(() => [{ label: 'Mọi hình thức tiếp', value: 'all' }, ...optsOf(props.meta?.labels?.reception_kind, true)]);

function monthRange(m) {
  const [y, mo] = m.split('-').map(Number);
  const last = new Date(y, mo, 0).getDate();
  return { from: `${m}-01`, to: `${m}-${String(last).padStart(2, '0')}` };
}
function shiftMonth(d) {
  const [y, mo] = month.value.split('-').map(Number);
  const x = new Date(y, mo - 1 + d, 1);
  month.value = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`;
}

async function load() {
  loadError.value = '';
  forbidden.value = '';
  loading.value = true;
  try {
    const { from, to } = monthRange(month.value);
    const qs = new URLSearchParams({ from, to });
    if (kindFilter.value !== 'all') qs.set('kind', kindFilter.value);
    if (mineOnly.value) qs.set('mine', '1');
    const res = await api.get(`/api/citizen/schedules?${qs.toString()}`);
    rows.value = Array.isArray(res?.items) ? res.items : [];
    canEdit.value = !!res?.can_edit;
  } catch (e) {
    rows.value = [];
    if (e?.status === 403) forbidden.value = e?.message || 'Tài khoản chưa được cấp quyền phân hệ Tiếp công dân – Đơn thư.';
    else loadError.value = e?.message || 'Lỗi kết nối máy chủ';
  } finally {
    loading.value = false;
  }
}
watch([month, kindFilter, mineOnly], () => {
  load();
  patch({ month: month.value === thisMonth ? '' : month.value, kind: kindFilter.value === 'all' ? '' : kindFilter.value, mine: mineOnly.value ? '1' : '' });
});
// Bấm một buổi lịch ở tổng quan hoặc liên kết trong thông báo khi đang đứng ở thẻ này.
watch(() => [qv(route.query.tab), qv(route.query.month)], ([tab, m]) => {
  if (tab === 'schedules' && /^\d{4}-\d{2}$/.test(m) && m !== month.value) month.value = m;
});

async function ensureUsers() {
  if (userOptions.value.length) return;
  try {
    userOptions.value = await loadUserOptions();
  } catch {
    toast.push('Không tải được danh bạ người dùng', 'danger');
  }
}

function openDialog(cfg) {
  Object.assign(dlg, { intro: '', introTone: 'info', fields: [], initial: {}, submitText: 'Lưu', variant: 'accent', error: '', run: null }, cfg, { open: true });
}

async function submitDialog(vals) {
  if (!dlg.run) return;
  dlg.error = '';
  acting.value = true;
  try {
    await dlg.run(vals);
    dlg.open = false;
    await load();
    emit('changed');
  } catch (e) {
    dlg.error = e?.status === 403 ? (e?.message || 'Bạn không đủ quyền thực hiện thao tác này') : (e?.message || 'Thao tác thất bại');
  } finally {
    acting.value = false;
  }
}

async function openForm(row) {
  await ensureUsers();
  const lb = props.meta?.labels || {};
  const inMonth = month.value === thisMonth ? todayStr() : `${month.value}-01`;
  openDialog({
    title: row ? 'Sửa lịch tiếp công dân' : 'Thêm lịch tiếp công dân',
    fields: [
      { name: 'kind', label: 'Hình thức tiếp', type: 'select', options: optsOf(lb.reception_kind), required: true },
      { name: 'title', label: 'Tên buổi tiếp', type: 'text', max: 300, hint: 'Để trống: hệ thống đặt theo hình thức tiếp.' },
      { name: 'date', label: 'Ngày tiếp', type: 'date', required: true },
      { name: 'start_time', label: 'Giờ bắt đầu', type: 'time', required: true },
      { name: 'end_time', label: 'Giờ kết thúc', type: 'time', required: true },
      { name: 'location', label: 'Địa điểm', type: 'text', max: 300 },
      { name: 'host_id', label: 'Lãnh đạo chủ trì', type: 'select', options: userOptions.value },
      { name: 'member_ids', label: 'Người tham gia tiếp', type: 'select', multiple: true, options: userOptions.value },
      ...(row ? [{ name: 'status', label: 'Trạng thái', type: 'select', options: optsOf(lb.schedule_status), required: true }] : []),
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 }
    ],
    initial: row
      ? { ...row, member_ids: [...(row.member_ids || [])] }
      : { kind: 'periodic', date: inMonth, start_time: '07:30', end_time: '11:30', member_ids: [] },
    submitText: row ? 'Lưu thay đổi' : 'Thêm lịch',
    run: async (vals) => {
      const body = { ...vals, member_ids: vals.member_ids || [] };
      if (row) await api.put(`/api/citizen/schedules/${row.id}`, body);
      else await api.post('/api/citizen/schedules', body);
      toast.push(row ? 'Đã lưu lịch tiếp' : 'Đã thêm lịch tiếp', 'ok');
    }
  });
}

function openDelete(row) {
  openDialog({
    title: 'Xóa lịch tiếp công dân',
    intro: `Xóa buổi tiếp ngày ${fmtDate(row.date)} (${row.start_time}–${row.end_time})? ${Number(row.reception_count) ? `Buổi này đã có ${row.reception_count} lượt tiếp trong sổ; các lượt tiếp không bị xóa.` : 'Thao tác không hoàn tác được từ giao diện.'}`,
    introTone: 'warn',
    fields: row.series_id ? [{ name: 'series', label: 'Phạm vi', type: 'checkbox', checkLabel: 'Xóa cả các buổi sau trong chuỗi lịch lặp này' }] : [],
    submitText: 'Xóa lịch',
    variant: 'danger',
    run: async (vals) => {
      const res = await api.del(`/api/citizen/schedules/${row.id}${vals.series ? '?series=1' : ''}`);
      toast.push(`Đã xóa ${res?.deleted ?? 1} buổi lịch tiếp`, 'ok');
    }
  });
}

async function openGenerate() {
  await ensureUsers();
  const today = todayStr();
  const weekdays = [1, 2, 3, 4, 5, 6].map((d) => ({ value: d, label: ['', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'][d] }));
  openDialog({
    title: 'Tạo lịch tiếp lặp lại',
    fields: [
      { name: 'kind', label: 'Hình thức tiếp', type: 'select', options: optsOf(props.meta?.labels?.reception_kind), required: true },
      { name: 'title', label: 'Tên buổi tiếp', type: 'text', max: 300 },
      {
        name: 'rule', label: 'Cách lặp', type: 'select', required: true,
        options: [
          { value: 'monthly_weekday', label: 'Hằng tháng theo thứ' }, { value: 'monthly_day', label: 'Hằng tháng theo ngày' },
          { value: 'weekly', label: 'Hằng tuần' }, { value: 'daily', label: 'Mọi ngày làm việc' }
        ]
      },
      { name: 'weekday', label: 'Thứ', type: 'select', options: weekdays, required: true, show: (v) => ['weekly', 'monthly_weekday'].includes(v.rule) },
      {
        name: 'nth', label: 'Tuần trong tháng', type: 'select', required: true, show: (v) => v.rule === 'monthly_weekday',
        options: [{ value: 1, label: 'Tuần thứ nhất' }, { value: 2, label: 'Tuần thứ hai' }, { value: 3, label: 'Tuần thứ ba' }, { value: 4, label: 'Tuần thứ tư' }, { value: -1, label: 'Tuần cuối tháng' }]
      },
      { name: 'day', label: 'Ngày trong tháng', type: 'number', min: 1, max: 31, required: true, show: (v) => v.rule === 'monthly_day' },
      { name: 'from', label: 'Từ ngày', type: 'date', required: true },
      { name: 'to', label: 'Đến ngày (tối đa 13 tháng)', type: 'date', required: true },
      { name: 'start_time', label: 'Giờ bắt đầu', type: 'time', required: true },
      { name: 'end_time', label: 'Giờ kết thúc', type: 'time', required: true },
      { name: 'location', label: 'Địa điểm', type: 'text', max: 300 },
      { name: 'holiday', label: 'Trùng ngày nghỉ', type: 'select', options: [{ value: 'next', label: 'Dời sang ngày làm việc kế tiếp' }, { value: 'skip', label: 'Bỏ qua' }], show: (v) => v.rule !== 'daily' },
      { name: 'host_id', label: 'Người chủ trì', type: 'select', options: userOptions.value },
      { name: 'member_ids', label: 'Người tham gia tiếp', type: 'select', multiple: true, options: userOptions.value }
    ],
    initial: { kind: 'periodic', rule: 'monthly_weekday', weekday: 4, nth: 2, from: today, to: `${today.slice(0, 4)}-12-31`, start_time: '07:30', end_time: '11:30', holiday: 'next', member_ids: [] },
    submitText: 'Tạo lịch',
    run: async (vals) => {
      const res = await citizenApi.generateSchedules({ ...vals, member_ids: vals.member_ids || [] });
      toast.push(`Đã tạo ${res?.created ?? 0} buổi lịch${res?.skipped ? `, bỏ qua ${res.skipped} buổi đã có` : ''}`, 'ok');
    }
  });
}

onMounted(async () => {
  load();
  try {
    names.value = await loadUserNames();
  } catch {
    toast.push('Không tải được danh bạ người dùng', 'danger');
  }
});
defineExpose({ reload: load });
</script>

<style scoped src="./citizen.css"></style>
<style scoped>
.sd { display: grid; grid-template-columns: 120px minmax(0, 1fr); gap: 14px; padding: 10px 0; border-top: 1px solid var(--border); }
.sd:first-child { border-top: 0; padding-top: 0; }
.sd-date { font-size: 13px; color: var(--ink-soft); }
.sd-items { display: flex; flex-direction: column; gap: 8px; }
.sd-item { display: flex; align-items: flex-start; flex-wrap: wrap; gap: 10px; padding: 8px 12px; border: 1px solid var(--border); border-left: 3px solid var(--accent); border-radius: var(--r-sm); background: var(--surface-2); font-size: 13.5px; }
.sd-item.regular { border-left-color: var(--info); }
.sd-item.adhoc { border-left-color: var(--warn); }
.sd-item.cancelled .sd-title, .sd-item.cancelled .sd-time { text-decoration: line-through; color: var(--ink-faint); }
.sd-time { font-weight: 600; min-width: 92px; }
.sd-main { flex: 1; min-width: 200px; overflow-wrap: anywhere; }
.sd-note { font-size: 12.5px; white-space: pre-wrap; }
.sd-rule { margin: 12px 2px 0; font-size: 12.5px; }
@media (max-width: 560px) {
  .sd { grid-template-columns: 1fr; gap: 6px; }
}
.flip {
  display: inline-flex;
  transform: rotate(180deg);
}
</style>

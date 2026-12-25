<template>
  <div>
    <div class="att-bar">
      <input v-model="f.month" type="month" class="att-inp" aria-label="Tháng" @change="reload" />
      <DeptSelect v-model="f.department_id" class="sel" @update:model-value="reload" />
      <NSelect v-model:value="f.group_id" class="sel" clearable placeholder="Nhóm phân ca" :options="(meta.groups || []).map((g) => ({ value: g.id, label: g.name }))" @update:value="reload" />
      <input v-model.trim="f.q" class="att-inp" placeholder="Tìm tên..." aria-label="Tìm tên" @keydown.enter="reload" />
      <span class="grow" />
      <BaseButton size="sm" variant="ghost" @click="r.run(() => att.timesheetFile(f, 'csv'))">CSV</BaseButton>
      <BaseButton size="sm" variant="ghost" @click="r.run(() => att.timesheetFile(f, 'xlsx'))">Excel</BaseButton>
      <BaseButton size="sm" variant="secondary" :loading="r.state.busy" @click="print">In</BaseButton>
    </div>

    <StateView :state="t.s.state" :message="t.s.message" @retry="t.load">
      <template v-if="x">
        <div class="att-card">
          <div class="att-row">
            <span>Trạng thái: <StatusChip :tone="x.sheet.status === 'approved' ? 'done' : x.sheet.status === 'locked' ? 'review' : 'todo'">{{ SHEET[x.sheet.status] }}</StatusChip>
              <span v-if="x.sheet.return_reason && x.sheet.status === 'open'" class="faint"> Trả lại: {{ x.sheet.return_reason }}</span></span>
            <span class="att-acts">
              <BaseButton v-if="x.can.lock" size="sm" @click="ask('lock', 'Chốt bảng công', 'optional')">Chốt</BaseButton>
              <BaseButton v-if="x.can.approve" size="sm" variant="ok" @click="ask('approve', 'Duyệt bảng công', 'optional')">Duyệt</BaseButton>
              <BaseButton v-if="x.can.reject" size="sm" variant="danger" @click="ask('reject', 'Trả lại bảng công', 'required')">Trả lại</BaseButton>
              <BaseButton v-if="x.can.unlock" size="sm" variant="warn" @click="ask('unlock', 'Mở lại bảng công', 'required')">Mở lại</BaseButton>
            </span>
          </div>
          <div v-for="l in x.approval.levels" :key="l.key" class="att-row">
            <span>{{ l.label }}
              <span class="faint">{{ l.approvals.map((a) => a.full_name).join(', ') }}</span>
              <span v-for="dp in l.departments || []" :key="dp.id" class="faint"> · {{ dp.name }}: {{ dp.approved_by || 'chưa duyệt' }}</span>
            </span>
            <StatusChip :tone="l.status === 'done' ? 'done' : l.status === 'current' ? 'review' : 'todo'">{{ l.status === 'done' ? 'Đã duyệt' : l.status === 'current' ? 'Đang chờ' : 'Chưa đến' }}</StatusChip>
          </div>
        </div>

        <div class="att-scroll">
          <table class="att-matrix">
            <thead>
              <tr>
                <th class="name">Nhân sự</th>
                <th v-for="d in x.days" :key="d.date" :class="{ off: d.dow === 0 || d.holiday }" :title="d.holiday || ''">{{ d.date.slice(8) }}<br />{{ DOW[d.dow] }}</th>
                <th v-for="c in SUM" :key="c[0]">{{ c[1] }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in x.rows" :key="row.user.id">
                <td class="name"><button type="button" class="ts-name" :aria-label="`Mở lịch công của ${row.user.full_name}`" @click="openPerson(row.user.id)">{{ row.user.full_name }}</button><div class="faint">{{ row.user.department_name }}</div></td>
                <td v-for="(c, i) in row.days" :key="i" :class="{ bad: ['absent', 'incomplete'].includes(c.status), warn: (c.late || c.early) && !c.excused, excused: c.excused && (c.late || c.early), 'ts-leave': c.status === 'leave', 'ts-biz': ['business', 'leave_business'].includes(c.status) }" :title="cellTitle(c)">{{ c.code }}</td>
                <td v-for="c in SUM" :key="c[0]" :class="{ bad: c[0] === 'viol_over30' && row.summary.demote_flag }">{{ num(row.summary[c[0]] || 0) }}<span v-if="c[0] === 'viol_over30' && row.summary.demote_flag" title="Đủ điều kiện hạ 01 bậc xếp loại"> ⚑</span></td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="!x.rows.length" class="faint">Không có nhân sự khớp bộ lọc.</p>
        <p class="faint"><span v-for="l in x.legend" :key="l.code" style="margin-right: 12px"><b>{{ l.code }}</b> {{ l.label }}</span></p>

        <div v-if="conf" class="att-card">
          <div class="att-row">
            <h3 style="margin: 0">Xác nhận của nhân sự — {{ conf.stats.agree }} đồng ý, {{ conf.stats.comment }} ý kiến, {{ conf.stats.none }} chưa</h3>
            <BaseButton v-if="conf.can_remind && conf.sheet_status === 'open'" size="sm" variant="secondary" @click="remindOpen = true">{{ picked.length ? `Nhắc ${picked.length} người đã chọn` : 'Nhắc mọi người chưa xác nhận' }}</BaseButton>
          </div>
          <NSelect v-model:value="confFilter" class="sel" clearable placeholder="Mọi tình trạng" aria-label="Lọc tình trạng xác nhận" :options="CONF_OPTS" />
          <DataTable v-model:checked-keys="picked" :columns="confCols" :rows="confRows" row-key="user_id" :clickable="false" :checkable="conf.can_remind && conf.sheet_status === 'open'" :row-selectable="(row) => row.status === 'none'">
            <template #cell-status="{ value }"><StatusChip :tone="value === 'agree' ? 'done' : value === 'comment' ? 'review' : 'todo'">{{ value === 'agree' ? 'Đồng ý' : value === 'comment' ? 'Có ý kiến' : 'Chưa' }}</StatusChip></template>
            <template #cell-comment="{ row }">{{ row.comment || '' }}<div v-if="row.response" class="faint">Phản hồi: {{ row.response }}</div></template>
            <template #cell-reminded_at="{ row }">{{ row.reminded_at ? `${dmhm(row.reminded_at)} (${row.remind_count})` : '—' }}</template>
            <template #cell-_actions="{ row }"><BaseButton v-if="meta.perms.manage && row.status !== 'none'" size="sm" variant="ghost" @click="respondTo = row">Phản hồi</BaseButton></template>
          </DataTable>
        </div>

        <div v-if="meta.perms.view_all" class="att-card">
          <div class="att-row">
            <h3 style="margin: 0">Số liệu chuyển tính lương</h3>
            <BaseButton size="sm" variant="ghost" :loading="r.state.busy" @click="loadSummary">Xem</BaseButton>
          </div>
          <DataTable v-if="summary" :columns="payCols" :rows="summary" row-key="user_id" :clickable="false">
            <template #cell-name="{ row }">{{ nameOf(row.user_id) }}</template>
          </DataTable>
        </div>
      </template>
    </StateView>

    <ConfirmModal :open="!!pending" :title="pending?.title || ''" :message="pendingMessage" :reason-mode="pending?.mode || 'none'" :reason-label="pending?.mode === 'required' ? 'Lý do' : 'Ghi chú'" :loading="r.state.busy" @close="pending = null" @confirm="doAction" />
    <BaseModal :open="deptOpen" title="Duyệt bảng công — chọn phòng" @close="deptOpen = false">
      <div v-for="d in myDepts" :key="d.id" class="att-row"><label><input v-model="deptIds" type="checkbox" :value="d.id" /> {{ d.name }}</label></div>
      <input v-model.trim="deptNote" class="att-inp" style="width: 100%; margin-top: 10px" placeholder="Ý kiến (không bắt buộc)" aria-label="Ý kiến duyệt" />
      <template #footer>
        <BaseButton variant="ghost" @click="deptOpen = false">Hủy</BaseButton>
        <BaseButton variant="ok" :disabled="!deptIds.length" :loading="r.state.busy" @click="approveDepts">Duyệt {{ deptIds.length }} phòng</BaseButton>
      </template>
    </BaseModal>
    <FormModal :open="remindOpen" title="Nhắc xác nhận bảng công" :fields="remindFields" :busy="r.state.busy" ok-text="Gửi nhắc" @close="remindOpen = false" @submit="remind" />
    <ConfirmModal :open="!!respondTo" :title="`Phản hồi ${respondTo?.full_name || ''}`" :message="respondTo?.comment || ''" reason-mode="required" reason-label="Nội dung phản hồi" :loading="r.state.busy" @close="respondTo = null" @confirm="respond" />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { att } from '@/api/attendance';
import { useDirectoryStore } from '@/stores/directory';
import { useUrlQuery } from '@/composables/useUrlQuery';
import FormModal from './FormModal.vue';
import { printTimesheet } from './print';
import { DOW, dmhm, num, thisMonth, useLoader, useRunner } from './shared';

const props = defineProps({ meta: { type: Object, required: true } });
const dir = useDirectoryStore();
const { getParam, setQuery } = useUrlQuery();
const r = useRunner();
const SHEET = { open: 'Đang mở', locked: 'Đã chốt, chờ duyệt', approved: 'Đã duyệt' };
const SUM = [['units_standard', 'Công chuẩn'], ['units_actual', 'Công thực'], ['units_leave', 'Nghỉ'], ['units_business', 'Công tác'], ['absent_days', 'Vắng'], ['incomplete', 'Thiếu chấm'], ['viol_under30', '<30′'], ['viol_over30', '≥30′'], ['ot_hours', 'Giờ thêm']];
const f = reactive({ month: getParam('month') || thisMonth(), department_id: null, group_id: null, q: '' });
const t = useLoader(() => att.timesheet({ ...f }));
const x = computed(() => t.s.data);
const conf = ref(null);
const summary = ref(null);
const pending = ref(null);
const remindOpen = ref(false);
const respondTo = ref(null);
const picked = ref([]);
const confFilter = ref(null);
const CONF_OPTS = [{ value: 'agree', label: 'Đồng ý' }, { value: 'comment', label: 'Có ý kiến' }, { value: 'none', label: 'Chưa xác nhận' }];
const confRows = computed(() => (conf.value?.rows || []).filter((x) => !confFilter.value || x.status === confFilter.value));
const deptOpen = ref(false);
const deptIds = ref([]);
const deptNote = ref('');
const myDepts = computed(() => {
  const can = x.value?.approval?.can?.departments || [];
  return (x.value?.approval?.levels || []).flatMap((l) => l.departments || []).filter((d) => can.includes(d.id));
});
// Trước khi chốt, nói rõ còn bao nhiêu việc treo.
const openPending = ref(0);
const lockNone = ref(undefined);
const pendingMessage = computed(() => {
  if (pending.value?.name !== 'lock') return `Tháng ${f.month}`;
  const rest = lockNone.value;
  return `Tháng ${f.month}: còn ${openPending.value} đề xuất (chấm công, làm thêm) chờ duyệt${rest === undefined ? '' : `, ${rest} người chưa xác nhận`}. Sau khi chốt không chấm công, phân ca hay đề xuất cho tháng này được nữa.`;
});
function openPerson(id) { setQuery({ tab: 'my', user_id: id, month: f.month }); }
const confCols = [
  { key: 'full_name', label: 'Nhân sự' }, { key: 'department_name', label: 'Phòng' }, { key: 'status', label: 'Ý kiến' },
  { key: 'comment', label: 'Nội dung', minWidth: 200 }, { key: 'reminded_at', label: 'Đã nhắc' }, { key: '_actions', label: '' }
];
const payCols = [
  { key: 'name', label: 'Nhân sự', sortable: false }, { key: 'standard_days', label: 'Công chuẩn' }, { key: 'work_days', label: 'Công thực' },
  { key: 'paid_leave_days', label: 'Nghỉ có lương' }, { key: 'unpaid_leave_days', label: 'Nghỉ không lương' }, { key: 'ot_hours_weighted', label: 'Giờ thêm quy đổi' }, { key: 'ot_comp_hours', label: 'Giờ nghỉ bù' }, { key: 'absent_days', label: 'Vắng' }
];
const remindFields = [{ key: 'deadline', label: 'Hạn xác nhận', type: 'date' }, { key: 'note', label: 'Lời nhắn', type: 'textarea' }];
const nameOf = (id) => dir.users.find((u) => Number(u.id) === id)?.full_name || `#${id}`;
const cellTitle = (c) => [c.shift, c.late ? `muộn ${c.late}′` : '', c.early ? `sớm ${c.early}′` : '', c.excused ? 'đã giải trình' : '', c.pending ? 'có đề xuất chờ duyệt' : ''].filter(Boolean).join(' · ');

async function loadConf() {
  try { conf.value = await att.confirmations({ month: f.month, department_id: f.department_id }); } catch { conf.value = null; }
}
function reload() {
  summary.value = null;
  conf.value = null;
  picked.value = [];
  t.s.data = null;
  t.load();
  loadConf();
}
async function ask(name, title, mode) {
  if (name === 'approve' && x.value.approval?.current === 'dept_head' && myDepts.value.length > 1) {
    deptIds.value = myDepts.value.map((d) => d.id);
    deptNote.value = '';
    deptOpen.value = true;
    return;
  }
  if (name === 'lock') {
    const q = { scope: 'all', status: 'pending', month: f.month };
    const [co, ot] = await Promise.allSettled([att.list('corrections', q), att.list('overtime', q)]);
    openPending.value = [co, ot].reduce((n, x) => n + (x.status === 'fulfilled' ? (Array.isArray(x.value) ? x.value : x.value?.rows || []).length : 0), 0);
    // Chốt là toàn cơ quan nên đếm người chưa xác nhận không theo phòng đang lọc.
    try { lockNone.value = (await att.confirmations({ month: f.month })).stats?.none; } catch { lockNone.value = undefined; }
  }
  pending.value = { name, title, mode };
}
async function approveDepts() {
  if (!(await r.run(() => att.timesheetAction('approve', { month: f.month, note: deptNote.value, department_ids: deptIds.value }), 'Đã duyệt'))) return;
  deptOpen.value = false;
  t.load();
}
async function doAction(text) {
  const { name } = pending.value;
  const body = name === 'reject' || name === 'unlock' ? { month: f.month, reason: text } : { month: f.month, note: text };
  const res = await r.run(() => att.timesheetAction(name, body), 'Đã thực hiện');
  if (!res) return;
  if (name === 'lock' && (res.pending_requests || res.unconfirmed)) r.toast.push(`Đã chốt khi còn ${res.pending_requests || 0} đề xuất chờ duyệt, ${res.unconfirmed || 0} người chưa xác nhận`, 'warn');
  pending.value = null;
  t.load();
  loadConf();
}
async function remind(b) {
  const res = await r.run(() => att.remind({ month: f.month, ...b, ...(picked.value.length ? { user_ids: picked.value } : {}) }));
  if (!res) return;
  r.toast.push(`Đã nhắc ${res.reminded} người`, 'ok');
  remindOpen.value = false;
  picked.value = [];
  loadConf();
}
async function respond(text) {
  if (!(await r.run(() => att.respond(respondTo.value.user_id, { month: f.month, response: text }), 'Đã phản hồi'))) return;
  respondTo.value = null;
  loadConf();
}
async function loadSummary() {
  const res = await r.run(() => att.monthSummary({ month: f.month }));
  if (res) summary.value = res.rows || [];
}
async function print() {
  // Mở cửa sổ ngay trong thao tác bấm để trình duyệt không chặn.
  const win = window.open('', '_blank');
  if (!win) return r.toast.push('Trình duyệt đã chặn cửa sổ in.', 'danger');
  const data = await r.run(() => att.print({ month: f.month, department_id: f.department_id }));
  if (!data) return win.close();
  printTimesheet(win, data);
}
onMounted(reload);
</script>

<style scoped>
.att-matrix td.ts-leave { background-color: rgba(37, 99, 235, 0.12); }
.att-matrix td.ts-biz { background-color: rgba(8, 145, 178, 0.16); }
.ts-name { text-align: left; color: var(--accent-strong); text-decoration: underline; padding: 0; cursor: pointer; }
.att-matrix td.excused { background: var(--surface-3); color: var(--ink-soft); }
</style>

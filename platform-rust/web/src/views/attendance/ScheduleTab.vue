<template>
  <div>
    <div class="att-bar">
      <NSelect v-model:value="gid" class="sel" :options="groups.map((g) => ({ value: g.id, label: g.name }))" placeholder="Chọn nhóm phân ca" @update:value="reload" />
      <input v-model="month" type="month" class="att-inp" aria-label="Tháng" @change="reload" />
      <span class="grow" />
      <BaseButton v-if="meta.perms.schedule" size="sm" variant="secondary" @click="openGroup(null)">Thêm nhóm</BaseButton>
      <template v-if="data?.can_edit">
        <BaseButton size="sm" variant="ghost" @click="openGroup(data.group)">Sửa nhóm</BaseButton>
        <BaseButton size="sm" variant="ghost" @click="confirm = { title: 'Xóa nhóm phân ca', msg: data.group.name, fn: () => att.delGroup(gid), after: afterGroupDelete }">Xóa nhóm</BaseButton>
      </template>
      <BaseButton size="sm" variant="ghost" @click="modal = 'unavail'">Khai không sẵn sàng</BaseButton>
    </div>

    <div class="att-card">
      <h3>Khai báo không sẵn sàng sắp tới của tôi</h3>
      <div v-for="u in mine" :key="u.id" class="att-row">
        <span>{{ fmtDate(u.from_date) }} → {{ fmtDate(u.to_date) }} {{ u.from_time ? `${u.from_time}–${u.to_time}` : '' }} <span class="faint">{{ u.reason }}</span></span>
        <BaseButton size="sm" variant="ghost" @click="act(() => att.delUnavailability(u.id), 'Đã xóa')">Xóa</BaseButton>
      </div>
      <p v-if="!mine.length" class="faint">Chưa khai báo.</p>
    </div>
    <div v-if="!gid" class="att-card faint">Chưa có nhóm phân ca nào trong phạm vi của bạn.<BaseButton v-if="meta.perms.schedule" size="sm" style="margin-left: 8px" @click="openGroup(null)">Tạo nhóm</BaseButton></div>
    <StateView v-else :state="s.s.state" :message="s.s.message" @retry="s.load">
      <template v-if="data">
        <div v-if="data.locked" class="info-banner">Bảng công tháng này đã chốt.</div>
        <div v-if="data.can_edit" class="att-bar">
          <NSelect v-model:value="brush" class="sel" clearable placeholder="Không chọn bút" :options="brushOpts" />
          <span class="faint">Bấm ô để chọn ca từ danh sách; hoặc chọn “bút” rồi bấm nhiều ô, hay kéo ca mẫu vào ô. Xong thì lưu nháp.</span>
          <span class="grow" />
          <BaseButton size="sm" :disabled="!changeCount" :loading="r.state.busy" @click="save">Lưu {{ changeCount || '' }} ô</BaseButton>
          <BaseButton v-if="changeCount" size="sm" variant="ghost" @click="changes = {}">Bỏ thay đổi</BaseButton>
          <BaseButton size="sm" variant="secondary" @click="modal = 'copy'">Sao chép tuần</BaseButton>
          <BaseButton size="sm" variant="ok" :disabled="!data.drafts" @click="confirm = { title: 'Xuất bản lịch', msg: `${data.drafts} ô chưa xuất bản. Thành viên sẽ nhận thông báo.`, fn: () => att.publish({ group_id: gid, month }) }">Xuất bản ({{ data.drafts }})</BaseButton>
          <BaseButton size="sm" variant="ghost" @click="modal = 'lock'">Khóa phân ca</BaseButton>
        </div>
        <p class="faint">Nhóm <b>{{ data.group.name }}</b> · {{ data.members.length }} người · phụ trách: {{ data.group.manager_name || 'chưa chỉ định' }}<template v-if="data.group.schedule_only"> · chỉ làm theo lịch phân ca</template> · {{ data.drafts ? `${data.drafts} ô chưa xuất bản` : data.cells.length ? 'đã xuất bản' : 'chưa có lịch' }}</p>
        <div v-if="data.can_edit" class="att-acts sc-palette" role="list" aria-label="Ca mẫu (kéo thả vào lưới)">
          <span v-for="o in brushOpts" :key="o.value" role="listitem" draggable="true" :class="['sc-chip', `sc-${shiftById[o.value]?.color || 'none'}`, { on: brush === o.value }]" @dragstart="(e) => e.dataTransfer.setData('text/plain', String(o.value))" @click="brush = brush === o.value ? null : o.value">{{ o.label }}</span>
        </div>
        <div class="att-scroll">
          <table class="att-matrix">
            <thead><tr><th class="name">Nhân sự</th><th v-for="d in data.days" :key="d.date" :class="{ off: !d.working, locked: isLocked(d.date) }" :title="[d.holiday, isLocked(d.date) ? 'Đã khóa phân ca' : ''].filter(Boolean).join(' · ')">{{ d.date.slice(8) }}<br />{{ DOW[d.dow] }}</th></tr></thead>
            <tbody>
              <tr v-for="m in data.members" :key="m.id">
                <td class="name">{{ m.full_name }}</td>
                <td v-for="d in data.days" :key="d.date" :class="[`sc-${cell(m.id, d.date).color}`, { off: !d.working, unavail: unavailOf(m.id, d.date), locked: isLocked(d.date), dash: cell(m.id, d.date).draft }]" :title="unavailOf(m.id, d.date) ? `Không sẵn sàng: ${unavailOf(m.id, d.date).reason || 'không nêu lý do'}` : ''">
                  <button type="button" :disabled="!canCell(d.date)" :class="{ draft: cell(m.id, d.date).draft }" :aria-label="`${m.full_name} ngày ${d.date}: ${cell(m.id, d.date).text}`" @click="paint($event, m, d.date)" @contextmenu.prevent="openMenu($event, m, d.date)" @dragover.prevent @drop.prevent="drop($event, m.id, d.date)">{{ cell(m.id, d.date).text }}</button>
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td class="name">Số người có ca</td>
                <td v-for="d in data.days" :key="d.date" :class="{ bad: data.group.schedule_only && !countOn(d.date) }">{{ countOn(d.date) }}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p class="faint">Viền nét đứt, chữ nghiêng: chưa xuất bản. Gạch chéo: báo không sẵn sàng. Cột xám đậm: đã khóa. “N”: nghỉ.</p>

        <div class="att-grid2">
          <div class="att-card">
            <div class="att-row"><h3 style="margin: 0">Ca mở</h3><BaseButton v-if="data.can_edit" size="sm" variant="secondary" @click="modal = 'open'">Đăng ca mở</BaseButton></div>
            <div v-for="o in open" :key="o.id" style="border-bottom: 1px solid var(--border); padding: 8px 0">
              <div class="att-row" style="border: 0; padding: 0">
                <span>{{ fmtDate(o.date) }} · {{ o.shift_name }} ({{ o.approved_count }}/{{ o.slots }})<span v-if="o.note" class="faint"> — {{ o.note }}</span></span>
                <span class="att-acts">
                  <span v-if="o.my_claim" class="faint">{{ REQ_LABEL[o.my_claim.status] }}</span>
                  <BaseButton v-if="o.can_claim" size="sm" @click="act(() => att.openShiftAction(o.id, 'claim'), 'Đã đăng ký')">Nhận ca</BaseButton>
                  <BaseButton v-if="o.my_claim?.status === 'pending'" size="sm" variant="ghost" @click="act(() => att.claimAction(o.my_claim.id, 'cancel'), 'Đã hủy đăng ký')">Hủy đăng ký</BaseButton>
                  <BaseButton v-if="o.can_schedule && o.status === 'open'" size="sm" variant="ghost" @click="confirm = { title: 'Hủy ca mở', msg: `${o.shift_name} ngày ${fmtDate(o.date)}`, fn: () => att.openShiftAction(o.id, 'cancel') }">Hủy ca</BaseButton>
                </span>
              </div>
              <template v-if="o.can_schedule">
                <div v-for="c in o.claims" :key="c.id" class="att-row" style="border: 0; padding: 4px 0 0 12px">
                  <span>{{ c.full_name }} <span class="faint">{{ REQ_LABEL[c.status] }}</span></span>
                  <span v-if="c.status === 'pending'" class="att-acts">
                    <BaseButton size="sm" variant="ok" @click="act(() => att.claimAction(c.id, 'approve'), 'Đã chấp nhận')">Nhận</BaseButton>
                    <BaseButton size="sm" variant="danger" @click="rejectClaim = c.id">Từ chối</BaseButton>
                  </span>
                </div>
              </template>
            </div>
            <p v-if="!open.length" class="faint">Không có ca mở trong tháng.</p>
          </div>
          <div class="att-card">
            <h3>Không sẵn sàng</h3>
            <div v-for="u in data.unavailable" :key="u.id" class="att-row">
              <span>{{ memberName(u.user_id) }}: {{ fmtDate(u.from_date) }} → {{ fmtDate(u.to_date) }} {{ u.from_time ? `${u.from_time}–${u.to_time}` : '' }} <span class="faint">{{ u.reason }}</span></span>
              <BaseButton v-if="u.user_id === me || meta.perms.manage" size="sm" variant="ghost" @click="act(() => att.delUnavailability(u.id), 'Đã xóa')">Xóa</BaseButton>
            </div>
            <p v-if="!data.unavailable.length" class="faint">Không có khai báo.</p>
            <h3 style="margin-top: 14px">Khóa phân ca</h3>
            <div v-for="l in data.schedule_locks" :key="l.id" class="att-row">
              <span>{{ fmtDate(l.from_date) }} → {{ fmtDate(l.to_date) }} · {{ l.group_id ? data.group.name : 'Toàn cơ quan' }} <span class="faint">{{ l.reason }}</span></span>
              <BaseButton v-if="l.group_id ? data.can_edit : meta.perms.manage" size="sm" variant="ghost" @click="act(() => att.delLock(l.id), 'Đã mở khóa')">Mở khóa</BaseButton>
            </div>
            <p v-if="!data.schedule_locks.length" class="faint">Không có khóa.</p>
            <template v-if="data.swaps.length">
              <h3 style="margin-top: 14px">Đổi ca đang chờ duyệt</h3>
              <button v-for="w in data.swaps" :key="w.id" type="button" class="att-row sc-swap" @click="setQuery({ tab: 'requests', type: 'swap', open: w.id, group_id: '' })"><span>{{ w.requester_name }} ↔ {{ w.target_name }}</span><span class="faint">{{ fmtDate(w.date) }} ›</span></button>
            </template>
          </div>
        </div>
      </template>
    </StateView>

    <BaseModal :open="!!menu" :title="menu ? `${menu.name} — ${fmtDate(menu.date)}` : ''" width="360px" @close="menu = null">
      <div class="sc-menu">
        <BaseButton v-for="o in brushOpts" :key="o.value" variant="secondary" @click="assign(menu.uid, menu.date, o.value); menu = null">{{ o.label }}</BaseButton>
      </div>
    </BaseModal>
    <FormModal :open="!!modal" :title="form.title" :fields="form.fields" :initial="form.initial" :busy="r.state.busy" @close="modal = ''" @submit="submit" />
    <ConfirmModal :open="!!confirm" :title="confirm?.title || ''" :message="confirm?.msg || ''" :loading="r.state.busy" @close="confirm = null" @confirm="doConfirm" />
    <ConfirmModal :open="!!rejectClaim" title="Từ chối đăng ký ca" reason-mode="required" reason-label="Lý do" danger :loading="r.state.busy" @close="rejectClaim = null" @confirm="doReject" />
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { att } from '@/api/attendance';
import { fmtDate } from '@/utils/format';
import { useAuthStore } from '@/stores/auth';
import { useUrlQuery } from '@/composables/useUrlQuery';
import FormModal from './FormModal.vue';
import { DOW, REQ_LABEL, thisMonth, todayStr, useLoader, useRunner } from './shared';

const props = defineProps({ meta: { type: Object, required: true } });
const emit = defineEmits(['meta-changed']);
const auth = useAuthStore();
const me = computed(() => Number(auth.user?.id));
const { getParam, setQuery } = useUrlQuery();
const r = useRunner();

const groups = ref(props.meta.groups || []);
const gid = ref(Number(getParam('group_id')) || groups.value[0]?.id || null);
const month = ref(getParam('month') || thisMonth());
const s = useLoader(() => att.schedule({ group_id: gid.value, month: month.value }));
const data = computed(() => s.s.data);
const open = ref([]);
const changes = ref({});
const brush = ref(null);
const modal = ref('');
const confirm = ref(null);
const rejectClaim = ref(null);
const editGroup = ref(null);
const menu = ref(null);
const mine = ref([]);

const changeCount = computed(() => Object.keys(changes.value).length);
const shiftById = computed(() => Object.fromEntries((data.value?.shifts || []).map((x) => [x.id, x])));
const cellMap = computed(() => Object.fromEntries((data.value?.cells || []).map((c) => [`${c.user_id}|${c.date}`, c])));
const brushOpts = computed(() => [
  ...(data.value?.shifts || []).map((x) => ({ value: x.id, label: `${x.code} — ${x.name}` })),
  { value: 'off', label: 'Nghỉ' },
  { value: 'clear', label: 'Xóa ô' }
]);

function cell(uid, date) {
  const k = `${uid}|${date}`;
  const ch = changes.value[k];
  const c = ch || cellMap.value[k];
  if (!c || (!c.shift_id && !c.is_off)) return { text: ch ? '×' : '·', draft: !!ch, color: 'none' };
  const sh = shiftById.value[c.shift_id];
  return { text: c.shift_id ? sh?.code || '?' : 'N', draft: !!ch || c.status !== 'published', color: sh?.color || 'none' };
}
const isLocked = (date) => data.value?.locked || (data.value?.schedule_locks || []).some((l) => l.from_date <= date && l.to_date >= date);
const canCell = (date) => !!data.value?.can_edit && !isLocked(date);
function assign(uid, date, b) {
  if (!canCell(date)) return;
  changes.value = { ...changes.value, [`${uid}|${date}`]: { user_id: uid, date, shift_id: typeof b === 'number' ? b : null, is_off: b === 'off' } };
}
const paint = (e, m, date) => (brush.value === null ? openMenu(e, m, date) : assign(m.id, date, brush.value));
function drop(e, uid, date) {
  const v = e.dataTransfer.getData('text/plain');
  if (v) assign(uid, date, Number(v) || v);
}
function openMenu(e, m, date) {
  if (canCell(date)) menu.value = { uid: m.id, name: m.full_name, date };
}
const unavailOf = (uid, date) => (data.value?.unavailable || []).find((u) => u.user_id === uid && u.from_date <= date && u.to_date >= date);
const countOn = (date) => (data.value?.members || []).filter((m) => !['·', '×', 'N'].includes(cell(m.id, date).text)).length;
async function loadMine() {
  try { mine.value = await att.unavailability({ from: todayStr() }); } catch { mine.value = []; }
}
const memberName = (uid) => data.value?.members.find((m) => m.id === uid)?.full_name || '';

async function loadGroups() {
  try { groups.value = await att.groups(); } catch { /* giữ danh sách từ meta */ }
}
function reload() {
  changes.value = {};
  s.s.data = null;
  open.value = [];
  if (!gid.value) return;
  refresh();
}
async function refresh() {
  s.load();
  try { open.value = await att.openShifts({ group_id: gid.value, month: month.value }); } catch { open.value = []; }
}
async function act(fn, msg) {
  if (await r.run(fn, msg)) { loadMine(); if (gid.value) refresh(); }
}
async function save() {
  if (await r.run(() => att.saveSchedule({ group_id: gid.value, items: Object.values(changes.value) }), 'Đã lưu nháp')) {
    changes.value = {};
    refresh();
  }
}
function openGroup(g) { editGroup.value = g; modal.value = 'group'; }
async function afterGroupDelete() {
  await loadGroups();
  gid.value = groups.value[0]?.id || null;
  emit('meta-changed');
  reload();
}
async function doConfirm() {
  const c = confirm.value;
  if (!(await r.run(c.fn, 'Đã thực hiện'))) return;
  confirm.value = null;
  if (c.after) c.after(); else refresh();
}
async function doReject(reason) {
  if (!(await r.run(() => att.claimAction(rejectClaim.value, 'reject', { reason }), 'Đã từ chối'))) return;
  rejectClaim.value = null;
  refresh();
}

const form = computed(() => {
  switch (modal.value) {
    case 'group':
      return { title: editGroup.value ? 'Sửa nhóm phân ca' : 'Thêm nhóm phân ca', initial: editGroup.value, fields: [
        { key: 'name', label: 'Tên nhóm', required: true },
        { key: 'manager_id', label: 'Người phụ trách phân ca', type: 'user' },
        { key: 'description', label: 'Mô tả', type: 'textarea' },
        { key: 'member_ids', label: 'Thành viên', type: 'users' },
        { key: 'schedule_only', label: 'Chỉ làm theo lịch phân (không áp ca mặc định)', type: 'check' }
      ] };
    case 'copy':
      return { title: 'Sao chép lịch tuần', initial: null, fields: [
        { key: 'source_start', label: 'Tuần nguồn (một ngày bất kỳ)', type: 'date', required: true },
        { key: 'target_start', label: 'Tuần đích', type: 'date', required: true },
        { key: 'weeks', label: 'Số tuần (1–8)', type: 'number', default: 1 }
      ] };
    case 'lock':
      return { title: 'Khóa phân ca', initial: null, fields: [
        { key: 'from_date', label: 'Từ ngày', type: 'date', required: true },
        { key: 'to_date', label: 'Đến ngày', type: 'date', required: true },
        ...(props.meta.perms.manage ? [{ key: 'all', label: 'Áp dụng toàn cơ quan', type: 'check' }] : []),
        { key: 'reason', label: 'Lý do', type: 'textarea' }
      ] };
    case 'open':
      return { title: 'Đăng ca mở', initial: { date: todayStr() }, fields: [
        { key: 'date', label: 'Ngày', type: 'date', required: true },
        { key: 'shift_id', label: 'Ca', type: 'select', required: true, options: (data.value?.shifts || []).map((x) => ({ value: x.id, label: x.label || x.name })) },
        { key: 'slots', label: 'Số người cần', type: 'number', default: 1 },
        { key: 'note', label: 'Ghi chú', type: 'textarea' }
      ] };
    default:
      return { title: 'Khai báo không sẵn sàng', initial: { from_date: todayStr() }, fields: [
        { key: 'from_date', label: 'Từ ngày', type: 'date', required: true },
        { key: 'to_date', label: 'Đến ngày', type: 'date' },
        { key: 'from_time', label: 'Từ giờ (trống = cả ngày)', type: 'time' },
        { key: 'to_time', label: 'Đến giờ', type: 'time' },
        { key: 'reason', label: 'Lý do', type: 'textarea' }
      ] };
  }
});

async function submit(b) {
  const kind = modal.value;
  const res = await r.run(() => {
    if (kind === 'group') return att.saveGroup(editGroup.value?.id, { ...b, manager_id: b.manager_id || null, schedule_only: b.schedule_only ? 1 : 0 });
    if (kind === 'copy') return att.copyWeek({ group_id: gid.value, ...b, weeks: b.weeks || 1 });
    if (kind === 'lock') { const { all, ...rest } = b; return att.addLock({ group_id: all ? null : gid.value, ...rest }); }
    if (kind === 'open') return att.createOpenShift({ group_id: gid.value, ...b });
    return att.addUnavailability(b);
  }, 'Đã lưu');
  if (!res) return;
  modal.value = '';
  if (kind === 'unavail') loadMine();
  if (kind === 'group') {
    await loadGroups();
    if (res.id) gid.value = res.id;
    emit('meta-changed');
    reload();
  } else if (gid.value) refresh();
}

onMounted(() => {
  loadGroups();
  reload();
  loadMine();
  if (getParam('unavail')) { modal.value = 'unavail'; setQuery({ unavail: '' }); }
});
</script>

<style scoped>
.sc-palette { margin-bottom: 8px; }
.sc-chip { padding: 3px 9px; border: 1px solid var(--border-strong); border-radius: var(--r-xs); font-size: 12px; cursor: grab; background: var(--surface); }
.sc-chip.on { outline: 2px solid var(--accent); }
.att-matrix td.sc-blue, .sc-chip.sc-blue { background-color: rgba(37, 99, 235, 0.16); }
.att-matrix td.sc-green, .sc-chip.sc-green { background-color: rgba(22, 163, 74, 0.18); }
.att-matrix td.sc-orange, .sc-chip.sc-orange { background-color: rgba(234, 88, 12, 0.18); }
.att-matrix td.sc-red, .sc-chip.sc-red { background-color: rgba(220, 38, 38, 0.16); }
.att-matrix td.sc-gray, .sc-chip.sc-gray { background-color: rgba(100, 116, 139, 0.2); }
.att-matrix td.sc-violet, .sc-chip.sc-violet { background-color: rgba(124, 58, 237, 0.16); }
.att-matrix td.sc-cyan, .sc-chip.sc-cyan { background-color: rgba(8, 145, 178, 0.18); }
.att-matrix td.unavail { background-image: repeating-linear-gradient(45deg, transparent 0 4px, rgba(180, 83, 9, 0.45) 4px 6px); }
.att-matrix th.locked, .att-matrix td.locked { background-color: var(--border-strong); }
.att-matrix td.dash { outline: 1px dashed var(--warn); outline-offset: -3px; }
.att-matrix tfoot td { font-weight: 700; background: var(--surface-2); }
.sc-swap { width: 100%; border-left: 0; border-right: 0; border-top: 0; background: transparent; cursor: pointer; text-align: left; }
.sc-menu { display: grid; gap: 6px; }
</style>

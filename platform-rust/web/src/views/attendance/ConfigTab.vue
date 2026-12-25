<template>
  <div>
    <SubNav v-model="view" :tabs="views" @update:model-value="reload" />
    <div class="att-bar">
      <span class="grow" />
      <BaseButton v-if="view === 'shifts'" size="sm" @click="edit(null)">Thêm ca</BaseButton>
      <BaseButton v-if="view === 'locations'" size="sm" @click="edit(null)">Thêm địa điểm</BaseButton>
      <BaseButton v-if="view === 'groups'" size="sm" @click="edit(null)">Thêm nhóm</BaseButton>
      <BaseButton v-if="view === 'policies'" size="sm" @click="edit(null)">Thêm chính sách</BaseButton>
      <template v-if="view === 'settings' && data">
        <BaseButton size="sm" variant="secondary" @click="edit(data, 'symbols')">Ký hiệu bảng công</BaseButton>
        <BaseButton size="sm" @click="edit(data)">Sửa thiết lập</BaseButton>
      </template>
    </div>

    <StateView :state="list.s.state" :message="list.s.message" @retry="list.load">
      <template v-if="data">
        <DataTable v-if="view !== 'settings'" :columns="cols" :rows="rows" @row-click="(row) => edit(row)">
          <template #cell-schedule_only="{ value }">{{ value ? 'Chỉ theo lịch phân' : 'Có ca mặc định' }}</template>
          <template #cell-members="{ row }">{{ (row.members || []).map((m) => m.full_name).join(', ') || '—' }}</template>
          <template #cell-active="{ value }">{{ value ? 'Đang dùng' : 'Ngừng' }}</template>
          <template #cell-_actions="{ row }"><BaseButton size="sm" variant="ghost" @click="toDelete = row">Xóa</BaseButton></template>
        </DataTable>
        <div v-else class="att-card">
          <dl class="att-kv" style="grid-template-columns: minmax(220px, 1fr) 2fr">
            <template v-for="f in settingFields" :key="f.key"><dt>{{ f.label }}</dt><dd>{{ show(f) }}</dd></template>
          </dl>
          <p class="faint">IP hiện tại của bạn: {{ data.my_ip || '—' }}</p>
        </div>
        <p v-if="view === 'policies'" class="faint">Mặc định toàn cơ quan: {{ data.modes[data.default_mode] || data.default_mode }} (đổi trong Thiết lập chung).</p>
      </template>
    </StateView>

    <FormModal :open="!!form" :title="form?.title || ''" :fields="form?.fields || []" :initial="form?.initial" :busy="r.state.busy" width="680px" @close="form = null" @submit="submit">
      <template #default="{ model }">
        <BaseButton v-if="view === 'locations'" size="sm" variant="ghost" @click="here(model)">Lấy vị trí hiện tại</BaseButton>
      </template>
    </FormModal>
    <ConfirmModal :open="!!toDelete" title="Xác nhận xóa" :message="toDelete?.name || toDelete?.target_name || ''" danger :loading="r.state.busy" @close="toDelete = null" @confirm="del" />
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { att } from '@/api/attendance';
import { useDirectoryStore } from '@/stores/directory';
import FormModal from './FormModal.vue';
import { toOptions, useLoader, useRunner } from './shared';

const props = defineProps({ meta: { type: Object, required: true } });
const emit = defineEmits(['meta-changed']);
const dir = useDirectoryStore();
const r = useRunner();
const views = [{ key: 'shifts', label: 'Ca làm việc' }, { key: 'groups', label: 'Nhóm phân ca' }, { key: 'locations', label: 'Địa điểm' }, { key: 'policies', label: 'Cách chấm công' }, { key: 'settings', label: 'Thiết lập chung' }];
const view = ref('shifts');
const list = useLoader(() => ({ shifts: () => att.shifts(true), groups: att.groups, locations: () => att.locations(true), policies: att.policies, settings: att.settings })[view.value]());
const data = computed(() => list.s.data);
const rows = computed(() => (view.value === 'policies' ? data.value?.rows || [] : Array.isArray(data.value) ? data.value : []));
const form = ref(null);
const toDelete = ref(null);
let editing = null;

const cols = computed(() => {
  const x = { key: '_actions', label: '' };
  if (view.value === 'shifts') return [{ key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên ca' }, { key: 'label', label: 'Khung giờ', minWidth: 180 }, { key: 'work_units', label: 'Công' }, { key: 'active', label: 'Trạng thái' }, x];
  if (view.value === 'locations') return [{ key: 'name', label: 'Địa điểm' }, { key: 'address', label: 'Địa chỉ' }, { key: 'radius', label: 'Bán kính (m)' }, { key: 'active', label: 'Trạng thái' }, x];
  if (view.value === 'groups') return [{ key: 'name', label: 'Nhóm' }, { key: 'manager_name', label: 'Phụ trách' }, { key: 'schedule_only', label: 'Chế độ' }, { key: 'members', label: 'Thành viên', minWidth: 240, sortable: false }, x];
  return [{ key: 'target_name', label: 'Áp dụng cho' }, { key: 'mode_label', label: 'Cách kiểm tra' }, { key: 'note', label: 'Ghi chú' }, x];
});

const n = (key, label) => ({ key, label, type: 'number' });
const c = (key, label) => ({ key, label, type: 'check' });
const settingFields = computed(() => {
  const d = data.value || {};
  return [
    { key: 'punch_mode', label: 'Cách kiểm tra chấm công', type: 'select', options: toOptions(d.punch_modes) },
    n('gps_max_accuracy', 'Sai số vị trí tối đa (m)'),
    { key: 'allowed_ips', label: 'Dải IP được phép (mỗi dòng một dải)', type: 'textarea' },
    n('window_before', 'Chấm vào sớm tối đa (phút)'), n('window_after', 'Chấm ra muộn tối đa (phút)'),
    n('punch_dedupe_seconds', 'Gộp lần chấm trùng (giây)'), n('correction_month_limit', 'Tự đề xuất tối đa mỗi tháng'),
    c('leave_excuses_whole_day', 'Nghỉ một phần ngày miễn tính muộn/sớm cả ngày'),
    { key: 'ot_comp_policy', label: 'Quy đổi làm thêm giờ', type: 'select', options: toOptions(d.ot_comp) },
    n('ot_both_comp_percent', 'Tỷ lệ nghỉ bù khi áp dụng cả hai (%)'), n('ot_comp_hour_ratio', 'Giờ nghỉ bù cho 1 giờ làm thêm'),
    n('ot_rate_normal', 'Hệ số ngày thường (%)'), n('ot_rate_weekend', 'Hệ số ngày nghỉ tuần (%)'), n('ot_rate_holiday', 'Hệ số ngày lễ (%)'),
    n('ot_night_bonus', 'Phụ cấp ban đêm (%)'), n('ot_night_day_extra', 'Trả thêm khi làm thêm đêm (%)'),
    { key: 'night_start', label: 'Đêm bắt đầu', type: 'time' }, { key: 'night_end', label: 'Đêm kết thúc', type: 'time' },
    n('ot_day_limit', 'Giới hạn giờ làm/ngày'), n('ot_month_limit', 'Giới hạn làm thêm/tháng'), n('ot_year_limit', 'Giới hạn làm thêm/năm'),
    c('ot_limit_block', 'Chặn đăng ký vượt giới hạn'), c('ot_require_actual', 'Bắt buộc xác nhận giờ làm thêm thực tế'),
    n('ot_actual_tolerance', 'Ngưỡng lệch giờ thực tế (phút)'),
    { key: 'approval_levels', label: 'Cấp duyệt bảng công', type: 'multi', options: toOptions(d.approval_level_labels) }
  ];
});
function show(f) {
  const v = data.value[f.key];
  if (f.type === 'check') return v ? 'Có' : 'Không';
  if (f.type === 'select') return f.options.find((o) => o.value === v)?.label || v;
  if (f.type === 'multi') return (v || []).map((k) => f.options.find((o) => o.value === k)?.label || k).join(' → ') || 'Không';
  return v === '' || v === null || v === undefined ? '—' : v;
}

function edit(row, mode) {
  editing = row;
  const title = row ? 'Sửa' : 'Thêm';
  if (view.value === 'shifts') {
    form.value = { title: `${title} ca làm việc`, initial: row, fields: [
      { key: 'code', label: 'Mã ca', required: true }, { key: 'name', label: 'Tên ca', required: true },
      { key: 'start_time', label: 'Giờ vào', type: 'time', required: true }, { key: 'end_time', label: 'Giờ ra', type: 'time', required: true },
      { key: 'break_start', label: 'Nghỉ giữa ca từ', type: 'time' }, { key: 'break_end', label: 'Đến', type: 'time' },
      n('break_minutes', 'Phút nghỉ giữa ca'), { ...n('work_units', 'Số công'), default: 1 },
      n('late_grace', 'Cho phép đi muộn (phút)'), n('early_grace', 'Cho phép về sớm (phút)'),
      { key: 'color', label: 'Màu', type: 'select', options: ['blue', 'green', 'orange', 'red', 'gray', 'violet', 'cyan'].map((v) => ({ value: v, label: v })) },
      n('sort_order', 'Thứ tự'), c('is_default', 'Ca mặc định'), { ...c('active', 'Đang sử dụng'), default: true },
      { key: 'note', label: 'Ghi chú', type: 'textarea' }
    ] };
  } else if (view.value === 'groups') {
    form.value = { title: `${title} nhóm phân ca`, initial: row, fields: [
      { key: 'name', label: 'Tên nhóm', required: true },
      { key: 'manager_id', label: 'Người phụ trách phân ca', type: 'user' },
      { key: 'description', label: 'Mô tả', type: 'textarea' },
      { key: 'member_ids', label: 'Thành viên', type: 'users' },
      { key: 'schedule_only', label: 'Chỉ làm theo lịch phân (không áp ca mặc định)', type: 'check' }
    ] };
  } else if (view.value === 'locations') {
    form.value = { title: `${title} địa điểm`, initial: row, fields: [
      { key: 'name', label: 'Tên địa điểm', required: true, wide: true }, { key: 'address', label: 'Địa chỉ', wide: true },
      { ...n('lat', 'Vĩ độ'), required: true }, { ...n('lng', 'Kinh độ'), required: true },
      { ...n('radius', 'Bán kính (10–5000 m)'), required: true, default: 100 }, { ...c('active', 'Đang sử dụng'), default: true },
      { key: 'note', label: 'Ghi chú', type: 'textarea' }
    ] };
  } else if (view.value === 'policies') {
    form.value = { title: `${title} chính sách chấm công`, initial: row, fields: [
      { key: 'scope', label: 'Phạm vi', type: 'select', required: true, options: [{ value: 'group', label: 'Nhóm phân ca' }, { value: 'user', label: 'Một nhân sự' }], default: 'group' },
      { key: 'target_id', label: 'Đối tượng', type: 'select', required: true, options: [
        ...(props.meta.groups || []).map((g) => ({ value: g.id, label: g.name, scope: 'group' })),
        ...dir.activeUsers.map((u) => ({ value: Number(u.id), label: u.full_name, scope: 'user' }))
      ], hint: 'Chọn đúng loại đối tượng theo Phạm vi.' },
      { key: 'mode', label: 'Cách kiểm tra', type: 'select', required: true, options: toOptions(data.value.modes) },
      { key: 'location_ids', label: 'Địa điểm (trống = tất cả)', type: 'multi', options: locOpts.value },
      { key: 'note', label: 'Ghi chú', type: 'textarea' }
    ] };
    // Tách danh sách đối tượng theo phạm vi để không trùng mã nhóm với mã người.
    const all = form.value.fields[1].options;
    form.value.fields.splice(1, 1,
      { key: 'group_target', label: 'Nhóm', type: 'select', options: all.filter((o) => o.scope === 'group'), show: (m) => m.scope === 'group' },
      { key: 'user_target', label: 'Nhân sự', type: 'user', show: (m) => m.scope === 'user' });
    if (row) form.value.initial = { ...row, [row.scope === 'user' ? 'user_target' : 'group_target']: row.target_id };
  } else if (mode === 'symbols') {
    const s = data.value.symbols || {};
    editing = 'symbols';
    form.value = { title: 'Ký hiệu bảng công', initial: {
      ...Object.fromEntries(Object.entries(s.codes || {}).map(([k, v]) => [`codes.${k}`, v])),
      ...Object.fromEntries(Object.entries(s.types || {}).map(([k, v]) => [`types.${k}`, v])),
      ...Object.fromEntries(Object.entries(s.priority || {}).map(([k, v]) => [`priority.${k}`, v])),
      marks: s.marks, shift_code: s.shift_code
    }, fields: [
      ...Object.entries(data.value.symbol_labels || {}).map(([k, label]) => ({ key: `codes.${k}`, label })),
      ...(data.value.leave_types || []).map((t) => ({ key: `types.${t.code}`, label: `Loại nghỉ: ${t.name}` })),
      c('marks', 'Đánh dấu đi muộn / về sớm'), c('shift_code', 'Hiện mã ca'),
      // Số ưu tiên: ký hiệu nào nhỏ hơn thì đứng trước khi một ngày có nhiều ký hiệu.
      ...[...new Set([...Object.values(s.codes || {}), ...Object.values(s.types || {}), ...Object.keys(s.priority || {})])].filter(Boolean).map((k) => ({ key: `priority.${k}`, label: `Ưu tiên của “${k}” (0–999)`, type: 'number' }))
    ] };
  } else {
    form.value = { title: 'Thiết lập chấm công', initial: data.value, fields: settingFields.value };
  }
}
const locOpts = ref([]);

function here(model) {
  navigator.geolocation?.getCurrentPosition(
    (p) => { model.lat = p.coords.latitude; model.lng = p.coords.longitude; },
    () => r.toast.push('Không lấy được vị trí thiết bị.', 'danger'),
    { enableHighAccuracy: true }
  );
}
function symbolsBody(b) {
  const out = { codes: {}, types: {}, priority: { ...(data.value.symbols?.priority || {}) }, marks: b.marks, shift_code: b.shift_code };
  for (const [k, v] of Object.entries(b)) {
    const dot = k.indexOf('.');
    if (dot < 0) continue;
    const group = k.slice(0, dot);
    // Gửi cả chuỗi rỗng để xóa trắng được ký hiệu; ô ưu tiên bỏ trống thì giữ số cũ.
    if (group !== 'priority') out[group][k.slice(dot + 1)] = v ?? '';
    else if (v !== '' && v !== null) out.priority[k.slice(dot + 1)] = v;
  }
  return { symbols: out };
}
async function submit(b) {
  const res = await r.run(() => {
    if (view.value === 'shifts') return att.saveShift(editing?.id, Object.fromEntries(Object.entries(b).filter(([k, v]) => !(['color', 'sort_order'].includes(k) && (v === null || v === '')))));
    if (view.value === 'locations') return att.saveLocation(editing?.id, b);
    if (view.value === 'groups') return att.saveGroup(editing?.id, { ...b, manager_id: b.manager_id || null, schedule_only: b.schedule_only ? 1 : 0 });
    if (view.value === 'policies') {
      const { group_target, user_target, ...rest } = b;
      return att.savePolicy({ ...rest, target_id: b.scope === 'user' ? user_target : group_target });
    }
    return att.saveSettings(editing === 'symbols' ? symbolsBody(b) : b);
  }, 'Đã lưu');
  if (!res) return;
  form.value = null;
  list.load();
  emit('meta-changed');
}
async function del() {
  const id = toDelete.value.id;
  const fn = { shifts: att.delShift, groups: att.delGroup, locations: att.delLocation, policies: att.delPolicy }[view.value];
  if (!(await r.run(() => fn(id), 'Đã xóa'))) return;
  toDelete.value = null;
  list.load();
  emit('meta-changed');
}
async function loadLocOpts() {
  try { locOpts.value = (await att.locations()).map((l) => ({ value: l.id, label: l.name })); } catch { locOpts.value = []; }
}
function reload() {
  list.s.data = null;
  list.load();
  if (view.value === 'policies') loadLocOpts();
}
onMounted(reload);
</script>

<template>
  <div class="tt-card">
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px">
      <h3 style="margin: 0; font-size: 15px">Danh mục loại nghỉ / công tác</h3>
      <BaseButton v-if="isManage" variant="primary" size="sm" @click="openForm(null)"><AppIcon name="plus" :size="14" /><span>Thêm loại</span></BaseButton>
    </div>
    <DataTable :columns="cols" :rows="types" :clickable="false" :scroll-x="1400">
      <template #cell-code="{ row }"><span :class="['tt-code', `tt-${row.color || 'gray'}`, { off: row.active === 0 }]">{{ row.code }}</span></template>
      <template #cell-name="{ row }">
        <div :class="{ off: row.active === 0 }">
          <b>{{ row.name }}</b><span v-if="row.active === 0" class="faint"> (ngừng sử dụng)</span>
          <div v-if="row.description" class="faint tt-desc" :title="row.description">{{ row.description }}</div>
          <div v-if="row.note" class="faint tt-desc" :title="row.note">Lưu ý: {{ row.note }}</div>
          <div v-if="row.max_days || row.max_per_month" class="faint">{{ row.max_days ? `Tối đa ${row.max_days} ngày/đơn` : '' }} {{ row.max_per_month ? `· ${row.max_per_month} đơn/tháng` : '' }}</div>
        </div>
      </template>
      <template #cell-kind="{ row }">{{ row.kind === 'business' ? 'Công tác' : 'Nghỉ' }}</template>
      <template #cell-approver_rule="{ row }">{{ row.approver_rule === 'user' ? dir.userName(row.approver_user_id) : RULE[row.approver_rule] || '—' }}</template>
      <template #cell-advance_days="{ row }">{{ row.advance_days ? `${row.advance_days} ngày (${row.late_policy === 'warn' ? 'cảnh báo' : 'chặn'})` : '—' }}</template>
      <template #cell-paid="{ row }">{{ yn(row.paid) }}</template>
      <template #cell-fund_mode="{ row }">{{ FUND[row.fund_mode] || '—' }}</template>
      <template #cell-allow_hourly="{ row }">{{ yn(row.allow_hourly) }}</template>
      <template #cell-counts_as_working="{ row }">{{ yn(row.counts_as_working) }}</template>
      <template #cell-require_attachment="{ row }">{{ yn(row.require_attachment) }}</template>
      <template #cell-allow_urgent="{ row }">{{ yn(row.allow_urgent) }}</template>
      <template #cell-_actions="{ row }">
        <div v-if="isManage" style="display: flex; gap: 4px">
          <BaseButton variant="ghost" size="sm" @click="openForm(row)">Sửa</BaseButton>
          <BaseButton variant="ghost" size="sm" @click="toDelete = row">Xóa</BaseButton>
        </div>
      </template>
    </DataTable>

    <BaseModal :open="modalOpen" :title="editId ? 'Sửa loại nghỉ' : 'Thêm loại nghỉ'" width="640px" @close="modalOpen = false">
      <div class="tt-form">
        <div class="field-group"><label>Mã *</label><NInput v-model:value="form.code" /></div>
        <div class="field-group"><label>Tên loại *</label><NInput v-model:value="form.name" /></div>
        <div class="field-group"><label>Nhóm</label><NSelect v-model:value="form.kind" :options="[{ value: 'leave', label: 'Nghỉ' }, { value: 'business', label: 'Công tác' }]" /></div>
        <div class="field-group"><label>Trừ quỹ</label><NSelect v-model:value="form.fund_mode" :options="opts(FUND)" /></div>
        <div class="field-group"><label>Người duyệt</label><NSelect v-model:value="form.approver_rule" :options="opts(RULE)" /></div>
        <div v-if="form.approver_rule === 'user'" class="field-group"><label>Người duyệt chỉ định *</label><UserSelect v-model="form.approver_user_id" /></div>
        <div class="field-group"><label>Nộp trước (ngày làm việc)</label><NInputNumber v-model:value="form.advance_days" :min="0" :max="60" style="width: 100%" /></div>
        <div class="field-group"><label>Khi nộp muộn</label><NSelect v-model:value="form.late_policy" :options="[{ value: 'block', label: 'Chặn' }, { value: 'warn', label: 'Cảnh báo' }]" /></div>
        <div class="field-group"><label>Tối đa ngày / đơn</label><NInputNumber v-model:value="form.max_days" clearable :min="0" :max="400" style="width: 100%" /></div>
        <div class="field-group"><label>Tối đa đơn / tháng</label><NInputNumber v-model:value="form.max_per_month" clearable :min="1" :max="100" style="width: 100%" /></div>
        <div class="field-group"><label>Màu</label><NSelect v-model:value="form.color" :options="opts(COLOR)" /></div>
        <div class="field-group"><label>Thứ tự</label><NInputNumber v-model:value="form.sort_order" style="width: 100%" /></div>
        <div class="tt-checks">
          <NCheckbox v-model:checked="form.paid">Hưởng lương</NCheckbox>
          <NCheckbox v-model:checked="form.counts_as_working">Tính ngày làm việc thực tế</NCheckbox>
          <NCheckbox v-model:checked="form.require_attachment">Cần giấy tờ</NCheckbox>
          <NCheckbox v-model:checked="form.allow_hourly">Cho nghỉ theo giờ</NCheckbox>
          <NCheckbox v-model:checked="form.allow_urgent">Cho đăng ký đột xuất</NCheckbox>
          <NCheckbox v-model:checked="form.active">Đang sử dụng</NCheckbox>
        </div>
        <div class="field-group tt-wide"><label>Mô tả</label><NInput v-model:value="form.description" type="textarea" :rows="2" /></div>
        <div class="field-group tt-wide"><label>Lưu ý khi đăng ký</label><NInput v-model:value="form.note" type="textarea" :rows="2" /></div>
      </div>
      <template #footer><BaseButton variant="ghost" @click="modalOpen = false">Hủy</BaseButton><BaseButton variant="primary" @click="save">Lưu</BaseButton></template>
    </BaseModal>
    <ConfirmModal :open="!!toDelete" title="Xóa loại nghỉ" :message="toDelete ? `Xóa “${toDelete.name}”? Loại đã có đơn sẽ chỉ chuyển sang ngừng sử dụng.` : ''" danger @close="toDelete = null" @confirm="del" />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import { timeoffApi } from '@/api/timeoff';
import { useAuthStore } from '@/stores/auth';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import DataTable from '@/components/ui/DataTable.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';

defineProps({ types: { type: Array, default: () => [] } });
const emit = defineEmits(['changed']);
const auth = useAuthStore();
const dir = useDirectoryStore();
const toast = useToastStore();
const isManage = computed(() => auth.hasPerm('timeoff.manage') || auth.user?.is_admin);

const RULE = { duration: 'Theo thời lượng', dept_head: 'Phụ trách phòng', leader: 'Lãnh đạo Ban phụ trách', director: 'Giám đốc', user: 'Người chỉ định' };
const FUND = { none: 'Không trừ', pool: 'Phép năm', comp: 'Nghỉ bù' };
const COLOR = { blue: 'Xanh dương', green: 'Xanh lá', orange: 'Cam', red: 'Đỏ', gray: 'Xám', violet: 'Tím', cyan: 'Xanh ngọc' };
const opts = (m) => Object.entries(m).map(([value, label]) => ({ value, label }));
const yn = (v) => (v ? 'Có' : '—');
const BOOLS = ['paid', 'counts_as_working', 'require_attachment', 'allow_hourly', 'allow_urgent', 'active'];
const blank = () => ({ code: '', name: '', kind: 'leave', fund_mode: 'none', approver_rule: 'duration', approver_user_id: null, advance_days: 0, late_policy: 'block', max_days: null, max_per_month: null, color: 'blue', sort_order: 0, paid: true, counts_as_working: false, require_attachment: false, allow_hourly: false, allow_urgent: true, active: true, description: '', note: '' });

const modalOpen = ref(false);
const editId = ref(null);
const toDelete = ref(null);
const form = reactive(blank());
const cols = [
  { key: 'code', label: 'Mã', width: 90 }, { key: 'name', label: 'Tên loại', width: 320 }, { key: 'kind', label: 'Nhóm', width: 90 },
  { key: 'approver_rule', label: 'Người duyệt', width: 140 }, { key: 'advance_days', label: 'Nộp trước', width: 110 },
  { key: 'paid', label: 'Hưởng lương', width: 80 }, { key: 'fund_mode', label: 'Trừ quỹ', width: 90 }, { key: 'allow_hourly', label: 'Theo giờ', width: 70 },
  { key: 'counts_as_working', label: 'Ngày làm việc', width: 80 }, { key: 'require_attachment', label: 'Giấy tờ', width: 70 },
  { key: 'allow_urgent', label: 'Đột xuất', width: 70 }, { key: '_actions', label: '', width: 120, sortable: false }
];

function openForm(r) {
  editId.value = r?.id || null;
  const next = blank();
  if (r) {
    for (const k of Object.keys(next)) {
      if (BOOLS.includes(k)) next[k] = Boolean(r[k]);
      else if (r[k] !== null && r[k] !== undefined) next[k] = r[k];
    }
  }
  Object.assign(form, next);
  modalOpen.value = true;
}
async function save() {
  try {
    const body = { ...form, max_days: form.max_days ?? null, max_per_month: form.max_per_month ?? null };
    if (editId.value) await timeoffApi.updateType(editId.value, body);
    else await timeoffApi.createType(body);
    modalOpen.value = false;
    emit('changed');
  } catch (e) { toast.push(e.message, 'error'); }
}
async function del() {
  try {
    const r = await timeoffApi.deleteType(toDelete.value.id);
    toast.push(r?.deactivated ? 'Loại đã có đơn nên chỉ chuyển sang ngừng sử dụng.' : 'Đã xóa loại nghỉ.', r?.deactivated ? 'warning' : 'success');
    toDelete.value = null;
    emit('changed');
  } catch (e) { toast.push(e.message, 'error'); }
}
onMounted(() => dir.load());
</script>

<style scoped>
.tt-desc { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 12px; }
.tt-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 15px 17px; }
.tt-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 12px; max-height: 66vh; overflow-y: auto; }
.tt-wide, .tt-checks { grid-column: 1 / -1; }
.tt-checks { display: flex; flex-wrap: wrap; gap: 10px 18px; margin-bottom: 12px; }
.tt-code { padding: 2px 8px; border-radius: var(--r-xs); font-weight: 700; font-size: 12px; }
.tt-blue { background: rgba(37, 99, 235, 0.16); } .tt-green { background: rgba(22, 163, 74, 0.18); } .tt-orange { background: rgba(234, 88, 12, 0.18); }
.tt-red { background: rgba(220, 38, 38, 0.16); } .tt-gray { background: rgba(100, 116, 139, 0.2); } .tt-violet { background: rgba(124, 58, 237, 0.16); } .tt-cyan { background: rgba(8, 145, 178, 0.18); }
.off { opacity: 0.5; }
@media (max-width: 560px) { .tt-form { grid-template-columns: 1fr; } }
</style>

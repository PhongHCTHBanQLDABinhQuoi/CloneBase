<template>
  <div class="adm-bar">
    <div class="adm-row">
      <NSelect v-model:value="year" clearable placeholder="Mọi năm" :options="yearOptions" class="adm-sel" @update:value="reload" />
      <span v-if="year && list.state === 'ready'" class="faint">Năm {{ year }}: <b>{{ totals.off }}</b> ngày nghỉ, <b>{{ totals.makeup }}</b> ngày làm bù</span>
    </div>
    <div v-if="canManage" class="adm-row">
      <BaseButton size="sm" variant="secondary" :disabled="!rows.length" @click="openCopy">Sao chép sang năm khác</BaseButton>
      <BaseButton size="sm" variant="secondary" @click="openBulk">Khai báo hàng loạt</BaseButton>
      <BaseButton size="sm" @click="openForm(null)">Thêm ngày</BaseButton>
    </div>
  </div>
  <div v-if="notes.length" class="adm-note">{{ notes.join('; ') }}</div>
  <StateView :state="list.state === 'ready' && !rows.length ? 'empty' : list.state" :message="list.message" icon="calendar" title="" @retry="list.load">
    <DataTable :columns="cols" :rows="rows" :clickable="canManage" :scroll-x="480" @row-click="openForm">
      <template #cell-date="{ row }">{{ fmtDate(row.date) }}</template>
      <template #cell-weekday="{ row }">{{ weekday(row.date) }}</template>
      <template #cell-kind="{ row }"><StatusChip :tone="badge(row).tone">{{ badge(row).label }}</StatusChip></template>
    </DataTable>
  </StateView>

  <BaseModal :open="open" :title="editing ? 'Sửa ngày' : 'Thêm ngày'" width="440px" @close="open = false">
    <div class="field-group"><label>Ngày *</label><NDatePicker v-model:formatted-value="f.date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
    <div class="field-group"><label>Tên *</label><NInput v-model:value="f.name" :maxlength="200" /></div>
    <div class="field-group"><label>Loại ngày</label><NSelect v-model:value="f.kind" :options="kindOptions" /></div>
    <div v-if="f.kind !== 'makeup'" class="field-group" style="margin-bottom: 0"><label>Buổi nghỉ</label><NSelect v-model:value="f.part" :options="partOptions" /></div>
    <template #footer>
      <BaseButton v-if="editing" variant="danger" @click="remove">Xóa</BaseButton>
      <BaseButton variant="ghost" @click="open = false">Hủy</BaseButton>
      <BaseButton :loading="busy" @click="submit">Lưu</BaseButton>
    </template>
  </BaseModal>

  <BaseModal :open="copyOpen" title="Sao chép sang năm khác" width="520px" @close="copyOpen = false">
    <p class="faint" style="margin-top: 0">
      Chỉ ngày theo dương lịch cố định mới chép được. Ngày theo âm lịch (Tết, Giỗ Tổ), ngày nghỉ bù và làm bù khác nhau mỗi năm nên phải khai riêng.
      Căn cứ Điều 112 Bộ luật Lao động 2019 và thông báo nghỉ lễ, hoán đổi hằng năm.
    </p>
    <fieldset class="hl-pick">
      <legend>Ngày cần chép</legend>
      <label v-for="h in rows" :key="h.id"><input v-model="checked" type="checkbox" :value="h.id" /> {{ fmtDate(h.date) }} · {{ h.name }}</label>
    </fieldset>
    <div class="field-group" style="margin: 10px 0 0"><label>Sang các năm</label><NSelect v-model:value="targetYears" multiple :options="yearOptions" /></div>
    <template #footer>
      <BaseButton variant="ghost" @click="copyOpen = false">Hủy</BaseButton>
      <BaseButton :loading="busy" :disabled="!checked.length || !targetYears.length" @click="askCopy">Sao chép {{ checked.length }} ngày</BaseButton>
    </template>
  </BaseModal>

  <BaseModal :open="bulkOpen" title="Khai báo hàng loạt" width="560px" @close="bulkOpen = false">
    <p class="faint" style="margin-top: 0">Mỗi dòng: <code>ngày; tên; buổi (sáng/chiều/cả ngày); loại (nghỉ/làm bù)</code>. Ngày dạng dd/mm/yyyy hoặc yyyy-mm-dd. Ngày đã có sẽ được cập nhật. Tối đa 400 dòng.</p>
    <NInput v-model:value="bulkText" type="textarea" :rows="8" />
    <template #footer>
      <BaseButton variant="ghost" @click="bulkOpen = false">Hủy</BaseButton>
      <BaseButton :loading="busy" :disabled="!bulkText.trim()" @click="submitBulk">Khai báo</BaseButton>
    </template>
  </BaseModal>
  <ConfirmModal v-bind="confirm.state" @close="confirm.close" @confirm="confirm.confirm" />
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NDatePicker, NInput, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { adminApi } from '@/api/admin';
import { useAuthStore } from '@/stores/auth';
import { fmtDate } from '@/utils/format';
import { listOf, toOptions, useAction, useConfirm, useLoader } from './shared';

const PARTS = { full: 'Cả ngày', morning: 'Buổi sáng', afternoon: 'Buổi chiều' };
const KINDS = { holiday: 'Ngày nghỉ', makeup: 'Làm bù' };
const partOptions = toOptions(PARTS);
const kindOptions = toOptions(KINDS);
const auth = useAuthStore();
const canManage = computed(() => auth.hasPerm('admin.settings.manage'));
const now = new Date().getFullYear();
const year = ref(now);
const yearOptions = Array.from({ length: 6 }, (_, i) => now - 2 + i).map((y) => ({ value: y, label: `Năm ${y}` }));
const list = useLoader(async () => listOf(await adminApi.holidays(year.value)));
const rows = computed(() => list.data || []);
const checked = ref([]);
const targetYears = ref([]);
const notes = ref([]);
const cols = [{ key: 'date', label: 'Ngày', width: 125 }, { key: 'weekday', label: 'Thứ', width: 60, sortable: false }, { key: 'name', label: 'Tên ngày' }, { key: 'kind', label: 'Loại', width: 150 }];
const weekday = (d) => ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][new Date(`${String(d).slice(0, 10)}T00:00:00`).getDay()];
function badge(row) {
  if (row.kind === 'makeup') return { tone: 'done', label: 'Làm bù' };
  if (row.part === 'morning') return { tone: 'info', label: 'Nghỉ buổi sáng' };
  if (row.part === 'afternoon') return { tone: 'info', label: 'Nghỉ buổi chiều' };
  return { tone: 'danger', label: 'Nghỉ cả ngày' };
}
// Nghỉ nửa ngày tính 0,5.
const totals = computed(() => {
  const sum = (kind) => rows.value.filter((h) => (h.kind === 'makeup') === (kind === 'makeup'))
    .reduce((n, h) => n + (h.part && h.part !== 'full' ? 0.5 : 1), 0).toLocaleString('vi-VN');
  return { off: sum('holiday'), makeup: sum('makeup') };
});

const copyOpen = ref(false);
const SOLAR = ['01-01', '04-30', '05-01', '09-02'];
function openCopy() {
  checked.value = rows.value.filter((h) => h.kind !== 'makeup' && SOLAR.includes(String(h.date).slice(5, 10))).map((h) => h.id);
  targetYears.value = [(year.value || now) + 1];
  copyOpen.value = true;
}

function reload() {
  checked.value = [];
  list.load();
}
const { busy, run, toast } = useAction();
const confirm = useConfirm();

const open = ref(false);
const editing = ref(null);
const f = reactive({ date: null, name: '', part: 'full', kind: 'holiday' });
function openForm(row) {
  editing.value = row;
  Object.assign(f, { date: row?.date || null, name: row?.name || '', part: row?.part || 'full', kind: row?.kind || 'holiday' });
  open.value = true;
}
async function submit() {
  if (!f.date || !f.name.trim()) return toast.push('Nhập ngày và tên', 'warn');
  const body = { date: f.date, name: f.name.trim(), part: f.part, kind: f.kind };
  const ok = await run(() => (editing.value ? adminApi.updateHoliday(editing.value.id, body) : adminApi.createHoliday(body)), 'Đã lưu');
  if (ok) {
    open.value = false;
    reload();
  }
}
function remove() {
  const h = editing.value;
  confirm.ask({
    title: 'Xóa ngày',
    message: `Xóa "${h.name}" (${fmtDate(h.date)})? Lịch chấm công và nghỉ phép sẽ tính lại theo đó.`,
    okText: 'Xóa',
    action: async () => {
      const ok = await run(() => adminApi.deleteHoliday(h.id), 'Đã xóa');
      if (ok) {
        open.value = false;
        reload();
      }
      return ok;
    }
  });
}

const bulkOpen = ref(false);
const bulkText = ref('');
function openBulk() {
  bulkText.value = '';
  bulkOpen.value = true;
}
async function submitBulk() {
  await run(async () => {
    const out = await adminApi.bulkHolidays({ text: bulkText.value });
    notes.value = listOf(out?.errors);
    toast.push(`Thêm ${out?.created ?? 0}, cập nhật ${out?.updated ?? 0}`, 'ok');
    bulkOpen.value = false;
    reload();
  });
}
function askCopy() {
  const body = { ids: [...checked.value], years: [...targetYears.value] };
  confirm.ask({
    title: 'Sao chép ngày lễ',
    message: `Sao chép ${body.ids.length} ngày sang năm ${body.years.join(', ')}? Ngày trùng ở năm đích sẽ bị ghi đè.`,
    danger: false,
    action: () => run(async () => {
      const out = await adminApi.copyHolidays(body);
      notes.value = listOf(out?.skipped).map((s) => `Bỏ qua ${s}`);
      copyOpen.value = false;
      toast.push(`Thêm ${out?.created ?? 0}, cập nhật ${out?.updated ?? 0}`, 'ok');
      reload();
    })
  });
}

onMounted(list.load);
</script>

<style scoped>
.hl-pick { max-height: 240px; overflow: auto; border: 1px solid var(--border); border-radius: var(--r-sm); padding: 6px 10px; }
.hl-pick label { display: flex; gap: 8px; align-items: center; min-height: 30px; font-size: 13px; }
</style>

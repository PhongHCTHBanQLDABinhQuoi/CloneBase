<template>
  <div>
    <SubNav v-model="view" :tabs="views" @update:model-value="reload" />
    <div class="att-bar">
      <template v-if="view === 'log'">
        <UserSelect v-model="userId" class="sel" :placeholder="meta.perms.view_all ? 'Mọi nhân sự' : 'Chọn nhân sự'" @update:model-value="reload" />
        <input v-model="from" type="date" class="att-inp" aria-label="Từ ngày" @change="reload" />
        <input v-model="to" type="date" class="att-inp" aria-label="Đến ngày" @change="reload" />
        <NSelect v-model:value="source" class="sel" clearable placeholder="Nguồn" :options="[{ value: 'web', label: 'Web' }, { value: 'device', label: 'Máy chấm công' }]" @update:value="reload" />
      </template>
      <input v-if="view === 'proxy'" v-model="month" type="month" class="att-inp" aria-label="Tháng" @change="reload" />
      <span class="grow" />
      <BaseButton v-if="meta.perms.proxy" size="sm" variant="secondary" @click="proxyOpen = true">Chấm công hộ</BaseButton>
    </div>

    <div v-if="view === 'import'" class="att-card">
      <h3>Nhập dữ liệu máy chấm công (CSV)</h3>
      <p class="faint">Cột: tên đăng nhập hoặc mã nhân viên, ngày giờ, loại, thiết bị. Tệp UTF-8, tối đa 4 MB.</p>
      <input type="file" accept=".csv,.txt" aria-label="Chọn tệp CSV" @change="pick" />
      <BaseButton size="sm" variant="ghost" @click="sample">Tải tệp CSV mẫu</BaseButton>
      <template v-if="preview">
        <p>{{ preview.total }} dòng · hợp lệ {{ preview.valid }} · trùng {{ preview.duplicates }} · lỗi {{ preview.error_count }} · {{ preview.users }} người</p>
        <div v-for="e in preview.errors" :key="e.line" class="faint" style="color: var(--danger)">Dòng {{ e.line }}: {{ e.reason }}</div>
        <div v-for="p in preview.preview" :key="p.line" class="att-row"><span>{{ p.full_name }}</span><span class="faint">{{ dmhm(p.ts) }} {{ KIND_VI[p.kind] || p.kind }} {{ p.device }}</span></div>
        <BaseButton size="sm" :disabled="!preview.valid" :loading="r.state.busy" style="margin-top: 10px" @click="commit">Nhập {{ preview.valid }} lần chấm</BaseButton>
      </template>
    </div>

    <div v-if="view === 'log' && !meta.perms.view_all && !userId" class="att-card faint">Chọn một nhân sự thuộc phạm vi phụ trách để xem.</div>
    <StateView v-else :state="list.s.state" :message="list.s.message" @retry="list.load">
      <DataTable v-if="list.s.data" :columns="cols" :rows="list.s.data" :clickable="false">
        <template #cell-kind="{ value }">{{ KIND_VI[value] || value }}</template>
        <template #cell-source="{ value }">{{ SOURCE_VI[value] || value }}</template>
        <template #cell-ts="{ value }">{{ dmhm(value) }}</template>
        <template #cell-created_at="{ value }">{{ dmhm(value) }}</template>
        <template #cell-errors="{ row }"><span :title="(row.errors_list || []).map((e) => `Dòng ${e.line}: ${e.reason}`).join('\n')">{{ row.errors }}</span></template>
        <template #cell-_actions="{ row }"><BaseButton v-if="meta.perms.manage" size="sm" variant="ghost" @click="delId = row.id">Xóa</BaseButton></template>
      </DataTable>
    </StateView>

    <FormModal :open="proxyOpen" title="Chấm công hộ" :fields="proxyFields" :initial="{ date: todayStr() }" :busy="r.state.busy" ok-text="Chấm công" @close="proxyOpen = false" @submit="proxy" />
    <ConfirmModal :open="!!delId" title="Xóa lần chấm công" reason-mode="required" reason-label="Lý do xóa" danger :loading="r.state.busy" @close="delId = null" @confirm="del" />
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { att } from '@/api/attendance';
import FormModal from './FormModal.vue';
import { dmhm, thisMonth, todayStr, useLoader, useRunner } from './shared';

const props = defineProps({ meta: { type: Object, required: true } });
const r = useRunner();
const p = props.meta.perms;
const views = computed(() => [
  (p.view_all || p.timesheet) && { key: 'log', label: 'Nhật ký chấm' },
  p.proxy && { key: 'proxy', label: 'Đã chấm hộ' },
  p.manage && { key: 'import', label: 'Nhập máy chấm công' }
].filter(Boolean));
const view = ref(views.value[0]?.key || 'proxy');
const userId = ref(null);
const from = ref('');
const to = ref('');
const source = ref(null);
const KIND_VI = { in: 'Vào', out: 'Ra', auto: 'Tự nhận' };
const SOURCE_VI = { web: 'Web', device: 'Máy chấm công', proxy: 'Chấm hộ', correction: 'Đề xuất bổ sung' };
const month = ref(thisMonth());
const proxyOpen = ref(false);
const delId = ref(null);
const preview = ref(null);
let file = null;

const list = useLoader(() => {
  if (view.value === 'proxy') return att.proxyPunches({ month: month.value });
  if (view.value === 'import') return att.imports();
  return att.punches({ user_id: userId.value, from: from.value, to: to.value, source: source.value });
});
const cols = computed(() => {
  if (view.value === 'proxy') return [{ key: 'full_name', label: 'Nhân sự' }, { key: 'ts', label: 'Thời điểm' }, { key: 'kind', label: 'Loại' }, { key: 'note', label: 'Lý do', minWidth: 200 }, { key: 'created_by_name', label: 'Người chấm hộ' }, { key: 'created_at', label: 'Lúc' }];
  if (view.value === 'import') return [{ key: 'file_name', label: 'Tệp' }, { key: 'imported', label: 'Đã nhập' }, { key: 'duplicates', label: 'Trùng' }, { key: 'errors', label: 'Lỗi' }, { key: 'date_from', label: 'Từ' }, { key: 'date_to', label: 'Đến' }, { key: 'created_by_name', label: 'Người nhập' }, { key: 'created_at', label: 'Lúc' }];
  return [{ key: 'full_name', label: 'Nhân sự' }, { key: 'department_name', label: 'Phòng' }, { key: 'ts', label: 'Thời điểm' }, { key: 'kind', label: 'Loại' }, { key: 'source', label: 'Nguồn' }, { key: 'ip', label: 'IP' }, { key: 'device', label: 'Thiết bị' }, { key: 'note', label: 'Ghi chú' }, { key: '_actions', label: '' }];
});
const proxyFields = [
  { key: 'user_ids', label: 'Nhân sự', type: 'users', required: true },
  { key: 'date', label: 'Ngày', type: 'date', required: true },
  { key: 'check_in', label: 'Giờ vào', type: 'time' },
  { key: 'check_out', label: 'Giờ ra', type: 'time' },
  { key: 'reason', label: 'Lý do chấm công hộ', type: 'textarea', required: true }
];

function reload() {
  list.s.data = null;
  if (view.value === 'log' && !p.view_all && !userId.value) return;
  list.load();
}
async function pick(e) {
  preview.value = null;
  const f = e.target.files?.[0];
  if (!f) return;
  if (f.size > 4 * 1024 * 1024) return r.toast.push('Tệp quá 4 MB.', 'danger');
  file = { content: await f.text(), file_name: f.name };
  preview.value = await r.run(() => att.importCsv({ ...file, dry_run: true }));
}
function sample() {
  const day = todayStr();
  const text = `\uFEFFusername,datetime,type,device\r\nnhanvien.mau,${day} 07:58,in,May-01\r\nnhanvien.mau,${day} 17:02,out,May-01\r\n`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  a.download = 'mau-nhap-cham-cong.csv';
  a.click();
  URL.revokeObjectURL(a.href);
}
async function commit() {
  const res = await r.run(() => att.importCsv({ ...file, dry_run: false }), 'Đã nhập dữ liệu');
  if (!res) return;
  preview.value = null;
  list.load();
}
async function proxy(b) {
  const res = await r.run(() => att.proxyPunch(b));
  if (!res) return;
  r.toast.push(`Đã chấm hộ ${res.done}/${res.total} người`, res.done === res.total ? 'ok' : 'warn');
  (res.results || []).filter((x) => !x.ok).forEach((x) => r.toast.push(`${x.full_name || '#' + x.user_id}: ${x.error}`, 'danger', 5000));
  proxyOpen.value = false;
  reload();
}
async function del(reason) {
  if (!(await r.run(() => att.delPunch(delId.value, reason), 'Đã xóa'))) return;
  delId.value = null;
  list.load();
}
onMounted(reload);
</script>

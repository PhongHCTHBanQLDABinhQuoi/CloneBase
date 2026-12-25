<template>
  <div>
    <div class="kpi-bar">
      <input v-model="q" type="search" placeholder="Tìm mã, tên, đầu ra..." aria-label="Tìm" @keyup.enter="load()" />
      <DeptSelect v-model="dept" class="kpi-select" @update:model-value="load()" />
      <label class="kpi-check"><input v-model="activeOnly" type="checkbox" @change="load()" /> Chỉ còn hiệu lực</label>
      <BaseButton variant="secondary" size="sm" @click="load()">Tìm</BaseButton>
      <span class="kpi-spacer" />
      <BaseButton variant="secondary" size="sm" :loading="busy" @click="run(() => kpiApi.exportCatalog(query()))">Xuất Excel</BaseButton>
      <template v-if="data?.can_manage">
        <BaseButton variant="secondary" size="sm" @click="run(() => kpiApi.catalogTemplate())">Tệp mẫu</BaseButton>
        <label class="kpi-file">Nhập Excel<input type="file" accept=".xlsx" @change="pick" /></label>
        <BaseButton size="sm" @click="openForm()">Thêm sản phẩm</BaseButton>
      </template>
    </div>
    <StateView :state="view.state" :message="view.message" title="" @retry="load">
      <DataTable :columns="cols" :rows="data?.rows || []" :clickable="!!data?.can_manage" :scroll-x="1300" @row-click="openForm">
        <template #cell-name="{ row }"><b>{{ row.name }}</b><span v-if="!row.active" class="faint"> (Ngừng áp dụng)</span><div class="faint">{{ row.output }}</div></template>
        <template #cell-deadline_text="{ row }">{{ row.deadline_text || (row.deadline_days != null && row.deadline_days !== '' ? `${row.deadline_days} ngày làm việc` : '—') }}</template>
        <template #cell-std_points="{ row }">{{ num(row.std_points) }}</template>
        <template #cell-difficulty="{ row }">{{ num(row.difficulty) }}%</template>
        <template #cell-work_type="{ row }">{{ data.work_types[row.work_type] }}</template>
        <template #cell-active="{ row }">{{ row.active ? 'Hiệu lực' : 'Ngưng' }}</template>
      </DataTable>
    </StateView>

    <BaseModal :open="!!form" :title="form?.id ? 'Sửa sản phẩm' : 'Thêm sản phẩm'" width="680px" @close="form = null">
      <div v-if="form" class="kpi-form">
        <label>Mã<input v-model="form.code" maxlength="40" /></label>
        <label>Loại<select v-model="form.work_type"><option v-for="(l, k) in data.work_types" :key="k" :value="k">{{ l }}</option></select></label>
        <label class="kpi-wide">Tên công việc<input v-model="form.name" maxlength="500" /></label>
        <label class="kpi-wide">Kết quả đầu ra<textarea v-model="form.output" rows="2" maxlength="1000" /></label>
        <label>Thời hạn (mô tả)<input v-model="form.deadline_text" maxlength="200" /></label>
        <label>Thời hạn (ngày làm việc)<input v-model="form.deadline_days" type="number" min="0" max="365" /></label>
        <label>Điểm chuẩn<input v-model="form.std_points" type="number" min="0" max="1000" /></label>
        <label>Hệ số độ khó (%)<input v-model="form.difficulty" type="number" min="1" max="1000" /></label>
        <label>Phòng áp dụng<DeptSelect v-model="form.department_id" placeholder="Toàn Ban" /></label>
        <label>Vị trí việc làm<input v-model="form.position_text" maxlength="300" /></label>
        <label class="kpi-wide">Ghi chú<textarea v-model="form.note" rows="2" maxlength="2000" /></label>
        <label class="kpi-check"><input v-model="form.active" type="checkbox" /> Còn hiệu lực</label>
      </div>
      <template #footer>
        <BaseButton v-if="form?.id" variant="danger" @click="remove">Xóa</BaseButton>
        <BaseButton variant="secondary" @click="form = null">Hủy</BaseButton>
        <BaseButton :loading="busy" @click="save">Lưu</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="!!preview" title="Xem trước nhập Excel" width="680px" @close="preview = null">
      <template v-if="preview">
        <p>{{ preview.count }} dòng hợp lệ.</p>
        <p v-for="(e, i) in preview.errors" :key="i" class="kpi-warn">{{ e }}</p>
        <p v-for="(r, i) in preview.preview || []" :key="`r${i}`">{{ r.code }} {{ r.name }} — {{ num(r.std_points) }} điểm × {{ num(r.difficulty) }}%</p>
      </template>
      <template #footer>
        <BaseButton variant="secondary" @click="preview = null">Đóng</BaseButton>
        <BaseButton :loading="busy" :disabled="!preview?.count || !!preview?.errors?.length" @click="doImport">Nhập</BaseButton>
      </template>
    </BaseModal>
    <KpiConfirm ref="confirm" />
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import KpiConfirm from './KpiConfirm.vue';
import { api } from '@/api/client';
import { kpiApi } from '@/api/kpi';
import { num, useLoad, useRun } from './kpiShared';

const { busy, run } = useRun();
const q = ref('');
const dept = ref(null);
const activeOnly = ref(false);
const query = () => ({ q: q.value, dept_id: dept.value, active: activeOnly.value ? 1 : '' });
const { data, view, load } = useLoad(() => kpiApi.catalog(query()), { isEmpty: (r) => !r?.rows?.length && !r?.can_manage });
const cols = [
  { key: 'code', label: 'Mã', width: 100 },
  { key: 'name', label: 'Tên công việc', minWidth: 280 },
  { key: 'deadline_text', label: 'Thời hạn', width: 150 },
  { key: 'work_type', label: 'Loại', width: 120 },
  { key: 'std_points', label: 'Điểm chuẩn', width: 100, align: 'right' },
  { key: 'difficulty', label: 'Hệ số độ khó', width: 110, align: 'right' },
  { key: 'max_points', label: 'Điểm tối đa', width: 110, align: 'right' },
  { key: 'department_name', label: 'Phòng', width: 160 },
  { key: 'active', label: 'Trạng thái', width: 100 }
];
const FIELDS = ['code', 'name', 'output', 'deadline_text', 'deadline_days', 'work_type', 'std_points', 'difficulty', 'department_id', 'position_text', 'note'];
const form = ref(null);
const preview = ref(null);
const fileId = ref(null);
const confirm = ref(null);

function openForm(row) {
  const base = row || { work_type: 'regular', std_points: 10, difficulty: 100, active: 1 };
  form.value = { id: row?.id, active: !!base.active };
  for (const k of FIELDS) form.value[k] = base[k] ?? (k === 'department_id' ? null : '');
}
async function save() {
  const { id, ...body } = form.value;
  if (await run(() => (id ? kpiApi.updateCatalog(id, body) : kpiApi.createCatalog(body)), 'Đã lưu.')) { form.value = null; load({ silent: true }); }
}
function remove() {
  const id = form.value.id;
  confirm.value.ask({ title: 'Xóa sản phẩm này?', danger: true, done: 'Đã xóa.', run: async () => { await kpiApi.deleteCatalog(id); form.value = null; await load({ silent: true }); } });
}
async function pick(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  await run(async () => {
    const uploaded = await api.upload([file]);
    fileId.value = uploaded?.[0]?.id;
    preview.value = await kpiApi.importCatalog(fileId.value, true);
  });
}
async function doImport() {
  if (await run(() => kpiApi.importCatalog(fileId.value, false), 'Đã nhập danh mục.')) { preview.value = null; load({ silent: true }); }
}
onMounted(load);
</script>

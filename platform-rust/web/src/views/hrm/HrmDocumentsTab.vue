<template>
  <div>
    <SubNav v-if="viewState !== 'forbidden'" :model-value="filters.status || 'all'" :tabs="statusTabs" aria-label="Tình trạng giấy tờ" @update:model-value="pickStatus" />
    <FilterBar v-model="q" placeholder="Tìm tên, loại giấy tờ..." @update:model-value="debounced">
      <NSelect v-model:value="filters.type_id" :options="typeOpts" clearable placeholder="Loại giấy tờ" style="width: 200px" @update:value="apply" />
      <DeptSelect v-model="filters.department_id" style="width: 180px" @update:model-value="apply" />
      <BaseButton variant="ghost" size="sm" @click="exportFile('csv')"><AppIcon name="download" :size="14" /><span>CSV</span></BaseButton>
      <BaseButton variant="ghost" size="sm" title="Excel cần máy chủ Node đang chạy" @click="exportFile('xlsx')"><AppIcon name="download" :size="14" /><span>Excel</span></BaseButton>
      <BaseButton variant="secondary" size="sm" @click="bulkOpen = true; bulk = null"><AppIcon name="upload" :size="14" /><span>Tải lên hàng loạt</span></BaseButton>
      <BaseButton variant="secondary" size="sm" :loading="busy" @click="remind">Gửi nhắc hết hạn</BaseButton>
    </FilterBar>

    <StateView :state="viewState" icon="file" title="Chưa có giấy tờ" :message="error" @retry="load">
      <DataTable :columns="cols" :rows="data?.rows || []" :pagination="false" :scroll-x="1150" @row-click="(r) => $emit('open', r.user_id, 'documents')">
        <template #cell-full_name="{ row }">
          <div>{{ row.full_name }}</div>
          <div class="faint">{{ row.department_name }}</div>
        </template>
        <template #cell-issue_date="{ row }">
          <div>{{ fmtDate(row.issue_date) }}</div>
          <div class="faint">{{ row.issue_place }}</div>
        </template>
        <template #cell-file_count="{ row }">{{ row.file_count ?? 0 }}</template>
        <template #cell-expiry_date="{ row }">{{ fmtDate(row.expiry_date) }}</template>
        <template #cell-status="{ row }">
          <StatusChip :tone="DOC_STATUS[row.status]?.tone">{{ DOC_STATUS[row.status]?.label }}</StatusChip>
          <div class="faint">{{ dayText(row.days_left) }}</div>
        </template>
      </DataTable>
      <NPagination v-if="(data?.total || 0) > size" v-model:page="page" :page-size="size" :item-count="data.total" style="margin-top: 12px" @update:page="load" />
    </StateView>

    <BaseModal :open="bulkOpen" title="Tải lên giấy tờ hàng loạt" width="760px" @close="bulkOpen = false">
      <p class="faint">Đặt tên tệp dạng <code>mãNV_mãLoại</code> (tối đa 300 tệp). Hệ thống nhận diện trước, bạn xác nhận rồi mới ghi.</p>
      <input type="file" multiple :disabled="busy" @change="pick" />
      <template v-if="bulk">
        <p>Khớp {{ bulk.matched }} · Lỗi {{ bulk.failed }}<span v-if="bulk.created"> · Đã tạo {{ bulk.created.length }} giấy tờ</span></p>
        <ul class="dc-list">
          <li v-for="it in bulk.items" :key="it.file_id">
            {{ it.file_name }} — <span v-if="it.error" class="dc-err">{{ it.error }}</span><span v-else>{{ it.user_name }} · {{ it.type_name }}</span>
          </li>
        </ul>
      </template>
      <template #footer>
        <BaseButton variant="ghost" @click="bulkOpen = false">Đóng</BaseButton>
        <BaseButton v-if="bulk && !bulk.created && bulk.matched" :loading="busy" @click="commit">Ghi {{ bulk.matched }} tệp</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NPagination, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import StateView from '@/components/shared/StateView.vue';
import { fmtDate } from '@/utils/format';
import { hrmApi } from '@/api/hrm';
import { DOC_STATUS, dayText, useAction, useLoader } from './hrmShared';

defineEmits(['open']);
const { busy, run, toast } = useAction();

const q = ref('');
const filters = reactive({ type_id: null, status: 'expiring', department_id: null });
const page = ref(1);
const size = 50;
const typeOpts = ref([]);
const bulkOpen = ref(false);
const bulk = ref(null);
let fileIds = [];
let timer = null;

const cols = [
  { key: 'full_name', label: 'Nhân sự', width: 180 },
  { key: 'type_name', label: 'Loại giấy tờ', minWidth: 180 },
  { key: 'doc_no', label: 'Số hiệu', width: 130 },
  { key: 'issue_date', label: 'Ngày cấp, nơi cấp', width: 160 },
  { key: 'expiry_date', label: 'Hết hạn', width: 110 },
  { key: 'status', label: 'Tình trạng', width: 140 },
  { key: 'file_count', label: 'Số tệp', width: 80 }
];
const query = () => ({ q: q.value.trim(), ...filters });
const loader = useLoader(() => hrmApi.documents({ ...query(), page: page.value, size }));
const { data, error, load } = loader;
const viewState = loader.view(() => !data.value?.rows?.length);

const statusTabs = computed(() => [...['expiring', 'expired', 'valid', 'noexpiry'].map((k) => [k, DOC_STATUS[k].label]), ['all', 'Tất cả']].map(([key, label]) => ({
  key, label,
  count: key === 'all' ? Object.values(data.value?.counts || {}).reduce((a, b) => a + Number(b || 0), 0) : data.value?.counts?.[key]
})));
function pickStatus(s) { filters.status = s === 'all' ? null : s; apply(); }
function apply() { page.value = 1; load(); }
function debounced() { clearTimeout(timer); timer = setTimeout(apply, 300); }
async function pick(e) {
  const files = e.target.files;
  if (!files?.length) return;
  await run(async () => {
    fileIds = (await api.upload(files)).map((x) => x.id);
    bulk.value = await hrmApi.bulkDocuments({ file_ids: fileIds, dry_run: true });
  });
  e.target.value = '';
}
async function commit() {
  const ok = await run(async () => { bulk.value = await hrmApi.bulkDocuments({ file_ids: fileIds }); }, 'Đã tải giấy tờ vào hồ sơ.');
  if (ok) load();
}
const remind = () => run(() => hrmApi.runDocReminders(), (r) => `Đã gửi nhắc ${r.sent} giấy tờ.`);
async function exportFile(format) {
  try { await hrmApi.exportDocuments(query(), format); } catch (e) { toast.push(e.message, 'danger'); }
}
onMounted(async () => {
  load();
  try { typeOpts.value = (await hrmApi.docTypes.list()).map((t) => ({ value: t.id, label: t.name })); } catch { typeOpts.value = []; }
});
</script>

<style scoped>
.dc-list { max-height: 40vh; overflow-y: auto; font-size: 13px; }
.dc-err { color: var(--danger); }
</style>

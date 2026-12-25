<template>
  <BaseModal :open="open" title="Hạn mức dung lượng Tài liệu" width="860px" @close="$emit('close')">
    <StateView :state="state" :message="error" @retry="load">
      <template v-if="data">
        <div class="drv-box">
          <b>Hạn mức mặc định</b>
          <div class="drv-row">
            <label>Mỗi người (MB) <NInputNumber v-model:value="defUser" :min="0" :precision="0" style="width: 160px" /></label>
            <label>Mỗi phòng (MB) <NInputNumber v-model:value="defDept" :min="0" :precision="0" style="width: 160px" /></label>
            <BaseButton size="sm" :loading="busy" :disabled="defUser === null || defDept === null" @click="saveDefaults">Lưu mặc định</BaseButton>
          </div>
          <div class="faint">Nhập 0 để không giới hạn. Hạn mức tính cả phiên bản cũ và mục trong thùng rác; Tài liệu chung cơ quan không giới hạn.</div>
        </div>

        <SubNav v-model="tab" :tabs="tabs" aria-label="Phạm vi hạn mức" />
        <FilterBar v-model="q" placeholder="Lọc theo tên..." />
        <DataTable :columns="columns" :rows="rows" :clickable="false" :page-size="10" :scroll-x="640">
          <template #cell-label="{ row }">
            <div>{{ row.label }}<div v-if="row.department_name" class="faint">{{ row.department_name }}</div></div>
          </template>
          <template #cell-used="{ row }"><span class="tabular">{{ fmtSize(row.used) }}<template v-if="!row.unlimited"> ({{ String(row.pct).replace('.', ',') }}%)</template></span></template>
          <template #cell-quota_mb="{ row }">
            <span class="tabular">{{ mbText(row.quota_mb) }}</span>
            <StatusChip v-if="row.custom" tone="accent">Riêng</StatusChip>
          </template>
          <template #cell-_actions="{ row }">
            <BaseButton variant="ghost" size="sm" @click="startEdit(row)">Đổi</BaseButton>
          </template>
        </DataTable>
      </template>
    </StateView>
    <template #footer>
      <BaseButton @click="$emit('close')">Đóng</BaseButton>
    </template>
  </BaseModal>

  <BaseModal :open="!!edit" :title="`Hạn mức: ${edit?.label || ''}`" width="460px" @close="edit = null">
    <NRadioGroup v-model:value="mode">
      <NRadio value="default">Theo mặc định ({{ mbText(tab === 'users' ? data?.defaults.user_mb : data?.defaults.dept_mb) }})</NRadio>
      <NRadio value="custom">Đặt riêng</NRadio>
    </NRadioGroup>
    <div v-if="mode === 'custom'" class="field-group" style="margin: 12px 0 0">
      <label>Hạn mức riêng (MB, 0 = không giới hạn)</label>
      <NInputNumber v-model:value="custom" :min="0" :precision="0" />
    </div>
    <template #footer>
      <BaseButton variant="ghost" @click="edit = null">Hủy</BaseButton>
      <BaseButton :loading="busy" :disabled="mode === 'custom' && custom === null" @click="saveOne">Lưu</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NInputNumber, NRadio, NRadioGroup } from 'naive-ui';
import { driveApi } from '@/api/drive';
import { useToastStore } from '@/stores/toast';
import { normText } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import { fmtSize } from './driveUtils';

const props = defineProps({ open: { type: Boolean, default: false } });
const emit = defineEmits(['close', 'changed']);
const toast = useToastStore();

const data = ref(null);
const state = ref('loading');
const error = ref('');
const busy = ref(false);
const tab = ref('users');
const q = ref('');
const defUser = ref(null);
const defDept = ref(null);
const edit = ref(null);
const mode = ref('default');
const custom = ref(null);

const mbText = (n) => (n ? `${Number(n).toLocaleString('vi-VN')} MB` : 'Không giới hạn');
const tabs = computed(() => [
  { key: 'users', label: 'Theo người', count: data.value?.users.length },
  { key: 'depts', label: 'Theo phòng', count: data.value?.depts.length }
]);
const columns = computed(() => [
  { key: 'label', label: tab.value === 'users' ? 'Người dùng' : 'Phòng' },
  { key: 'used', label: 'Đã dùng' },
  { key: 'quota_mb', label: 'Hạn mức' },
  { key: '_actions', label: '', width: 80 }
]);
const rows = computed(() => {
  const nq = normText(q.value.trim());
  return (data.value?.[tab.value] || [])
    .map((r) => ({ ...r, label: r.full_name || r.name }))
    .filter((r) => !nq || normText(`${r.label} ${r.username || ''} ${r.department_name || ''}`).includes(nq));
});

async function load() {
  if (!data.value) state.value = 'loading';
  try {
    data.value = await driveApi.quotas();
    defUser.value = data.value.defaults.user_mb;
    defDept.value = data.value.defaults.dept_mb;
    state.value = 'ready';
  } catch (e) {
    error.value = e.message;
    state.value = e.status === 403 ? 'forbidden' : 'error';
  }
}

watch(() => props.open, (o) => { if (o) load(); });

async function save(fn, message) {
  busy.value = true;
  try {
    await fn();
    toast.push(message, 'ok');
    edit.value = null;
    await load();
    emit('changed');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}

const saveDefaults = () => save(() => driveApi.setQuotaDefaults({ user_mb: defUser.value, dept_mb: defDept.value }), 'Đã lưu hạn mức mặc định');

function startEdit(row) {
  edit.value = row;
  mode.value = row.custom ? 'custom' : 'default';
  custom.value = row.quota_mb;
}

const saveOne = () => save(
  () => driveApi.setQuota({
    scope: tab.value === 'users' ? 'user' : 'dept',
    target_id: edit.value.id,
    quota_mb: mode.value === 'custom' ? custom.value : null
  }),
  'Đã cập nhật hạn mức'
);
</script>

<style scoped>
.drv-box { border: 1px solid var(--border); border-radius: 10px; padding: 12px; margin-bottom: 14px; }
.drv-row { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end; margin: 8px 0; }
.drv-row label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
</style>

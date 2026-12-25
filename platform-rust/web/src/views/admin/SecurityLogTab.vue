<template>
  <FilterBar v-model="f.q" placeholder="Tìm theo đường dẫn..." @update:model-value="debounced">
    <NDatePicker v-model:formatted-value="f.from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Từ ngày" class="adm-sel" @update:formatted-value="apply" />
    <NDatePicker v-model:formatted-value="f.to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Đến ngày" class="adm-sel" @update:formatted-value="apply" />
    <UserSelect v-model="f.user_id" include-inactive placeholder="Người dùng" class="adm-sel" @update:model-value="apply" />
    <NSelect v-model:value="f.result" clearable placeholder="Kết quả" :options="results" class="adm-sel" @update:value="apply" />
  </FilterBar>

  <StateView :state="list.state === 'ready' && !list.data.items.length ? 'empty' : list.state" :message="list.message" icon="list" @retry="list.load">
    <DataTable :columns="cols" :rows="list.data?.items || []" :pagination="false" :loading="list.loading">
      <template #cell-created_at="{ row }">{{ fmtDateTime(row.created_at) }}</template>
      <template #cell-path="{ row }"><span class="mono">{{ row.method }} {{ row.path }}</span></template>
      <template #cell-status="{ row }">
        <StatusChip :tone="row.status < 400 ? 'done' : 'danger'">{{ row.status < 400 ? 'Thành công' : row.status === 403 ? 'Bị từ chối' : 'Lỗi' }} · {{ row.status }}</StatusChip>
      </template>
    </DataTable>
    <div class="adm-pager">
      <NPagination v-model:page="page" :page-size="50" :item-count="list.data?.total || 0" @update:page="list.load"><template #prefix>{{ list.data?.total }} dòng</template></NPagination>
    </div>
  </StateView>
</template>

<script setup>
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { NDatePicker, NPagination, NSelect } from 'naive-ui';
import DataTable from '@/components/ui/DataTable.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { adminApi } from '@/api/admin';
import { fmtDateTime } from '@/utils/format';
import { useLoader } from './shared';

const f = reactive({ q: '', from: null, to: null, user_id: null, result: null });
const page = ref(1);
const results = [{ value: 'ok', label: 'Thành công' }, { value: 'denied', label: 'Bị từ chối (403)' }, { value: 'error', label: 'Lỗi khác' }];
const cols = [{ key: 'created_at', label: 'Thời điểm', width: 140 }, { key: 'user_name', label: 'Người thực hiện', width: 170 }, { key: 'path', label: 'Thao tác', minWidth: 260 }, { key: 'status', label: 'Kết quả', width: 160 }];

const list = useLoader(() => {
  const q = { page: page.value };
  for (const [k, v] of Object.entries(f)) if (v) q[k] = v;
  return adminApi.securityLog(q);
});
let timer;
function apply() { page.value = 1; list.load(); }
function debounced() { clearTimeout(timer); timer = setTimeout(apply, 350); }
onMounted(list.load);
onBeforeUnmount(() => clearTimeout(timer));
</script>

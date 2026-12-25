<template>
  <div class="tr-toolbar">
    <NInputNumber v-model:value="year" :min="2000" :max="2100" :precision="0" clearable placeholder="Mọi năm" class="tr-sel" @update:value="() => load()" />
    <span class="tr-grow" />
    <BaseButton v-if="meta.perms.manage" size="sm" @click="formOpen = true">Lập kế hoạch</BaseButton>
  </div>
  <StateView :state="state" :message="message" icon="calendar" :title="state === 'empty' ? 'Chưa có kế hoạch' : ''" @retry="load">
    <DataTable :columns="cols" :rows="data || []" @row-click="(r) => nav.openPlan(r.id)">
      <template #cell-title="{ row }"><div class="tr-strong">{{ row.title }}</div><div class="faint">{{ row.created_by_name }}</div></template>
      <template #cell-total_budget="{ value }"><span class="tabular">{{ fmtMoney(value) }}</span></template>
      <template #cell-status="{ value }"><StatusChip :tone="PLAN_TONE[value]">{{ meta.plan_status[value] || value }}</StatusChip></template>
    </DataTable>
  </StateView>
  <PlanFormModal :open="formOpen" @close="formOpen = false" @saved="onSaved" />
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { NInputNumber } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import PlanFormModal from './PlanFormModal.vue';
import { fmtMoney } from '@/utils/format';
import { trainingApi } from '@/api/training';
import { PLAN_TONE, useLoader, useNav } from './trainingShared';

defineProps({ meta: { type: Object, required: true } });
const nav = useNav();
const year = ref(null);
const formOpen = ref(false);
const { data, state, message, load } = useLoader(() => trainingApi.plans({ year: year.value }), { isEmpty: (d) => !d?.length });
const cols = [
  { key: 'title', label: 'Kế hoạch', minWidth: 260 },
  { key: 'year', label: 'Năm', width: 80, align: 'right' },
  { key: 'item_count', label: 'Số lớp', width: 90, align: 'right' },
  { key: 'total_budget', label: 'Kinh phí dự kiến', width: 160, align: 'right' },
  { key: 'status', label: 'Trạng thái', width: 130 }
];
const onSaved = (id) => { formOpen.value = false; nav.openPlan(id); };
onMounted(() => load());
</script>

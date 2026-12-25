<template>
  <div class="kpi">
    <PageHeader title="Đánh giá KPI (QĐ 09)" subtitle="Đánh giá, xếp loại chất lượng theo hiệu quả công việc" />
    <StateView :state="view.state" :message="view.message" @retry="load">
      <template v-if="meta">
        <SubNav :model-value="activeTab" :tabs="tabs" aria-label="Phân mục KPI" @update:model-value="(k) => go({ tab: k })" />
        <div :key="pageKey" class="kpi-page">
          <KpiEvaluation v-if="tab === 'eval' && id" :id="id" :meta="meta" />
          <KpiPeer v-else-if="tab === 'peer' && id" :id="id" />
          <KpiPeriodDetail v-else-if="tab === 'periods' && id" :id="id" :meta="meta" />
          <KpiPeriodsTab v-else-if="tab === 'periods'" :meta="meta" />
          <KpiViolationsTab v-else-if="tab === 'violations'" :meta="meta" />
          <KpiQuarterTab v-else-if="tab === 'quarter'" />
          <KpiAnnualDetail v-else-if="tab === 'annual' && id" :id="id" :meta="meta" />
          <KpiAnnualTab v-else-if="tab === 'annual'" />
          <KpiProductSheet v-else-if="tab === 'products' && id" :id="id" />
          <KpiProductsTab v-else-if="tab === 'products'" :meta="meta" />
          <KpiCompareTab v-else-if="tab === 'compare'" :meta="meta" />
          <KpiMatrixTab v-else-if="tab === 'matrix'" />
          <KpiRulesTab v-else-if="tab === 'rules'" :meta="meta" />
          <KpiHomeTab v-else :statuses="meta.statuses" :meta="meta" />
        </div>
      </template>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import PageHeader from '@/components/ui/PageHeader.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import KpiHomeTab from './kpi/KpiHomeTab.vue';
import KpiPeriodsTab from './kpi/KpiPeriodsTab.vue';
import KpiPeriodDetail from './kpi/KpiPeriodDetail.vue';
import KpiEvaluation from './kpi/KpiEvaluation.vue';
import KpiPeer from './kpi/KpiPeer.vue';
import KpiViolationsTab from './kpi/KpiViolationsTab.vue';
import KpiQuarterTab from './kpi/KpiQuarterTab.vue';
import KpiAnnualTab from './kpi/KpiAnnualTab.vue';
import KpiAnnualDetail from './kpi/KpiAnnualDetail.vue';
import KpiProductsTab from './kpi/KpiProductsTab.vue';
import KpiProductSheet from './kpi/KpiProductSheet.vue';
import KpiCompareTab from './kpi/KpiCompareTab.vue';
import KpiMatrixTab from './kpi/KpiMatrixTab.vue';
import KpiRulesTab from './kpi/KpiRulesTab.vue';
import { kpiApi } from '@/api/kpi';
import { useKpiNav, useLoad } from './kpi/kpiShared';

const route = useRoute();
const go = useKpiNav();
const { data: meta, view, load } = useLoad(() => kpiApi.meta());

const tab = computed(() => String(route.query.tab || 'home'));
const id = computed(() => Number(route.query.id) || null);
const activeTab = computed(() => (tab.value === 'eval' || tab.value === 'peer' ? 'periods' : tab.value));
// Sổ vi phạm tự đọc query khi đổi bộ lọc nên không dựng lại theo query.
const pageKey = computed(() => (tab.value === 'violations' ? tab.value : `${tab.value}:${id.value || ''}`));

const tabs = computed(() => {
  const p = meta.value?.perms || {};
  return [
    { key: 'home', label: 'Của tôi' },
    ...(p.viewAll || p.manage || p.managedDeptIds?.length ? [{ key: 'periods', label: 'Kỳ đánh giá' }] : []),
    { key: 'violations', label: 'Sổ vi phạm' },
    { key: 'quarter', label: 'Tổng hợp quý' },
    { key: 'annual', label: 'Đánh giá năm' },
    { key: 'products', label: 'Sản phẩm công việc' },
    { key: 'compare', label: 'So sánh' },
    ...(p.viewAll || p.approve || p.managedDeptIds?.length ? [{ key: 'matrix', label: 'Ma trận 9 ô' }] : []),
    { key: 'rules', label: 'Quy chế & cấu hình' }
  ];
});

onMounted(load);
</script>

<style>
.kpi .kpi-page { margin-top: 14px; }
/* Dùng cả trong modal/drawer (teleport ra ngoài .kpi) nên chỉ dùng tiền tố kpi- */
.kpi-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 12px; }
.kpi-spacer, .kpi-grow { flex: 1; }
.kpi-select { width: 210px; max-width: 100%; }
.kpi-score { width: 84px; }
.kpi-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin-bottom: 14px; }
.kpi-block { display: block; margin-bottom: 14px; }
.kpi-row { display: flex; width: 100%; justify-content: space-between; align-items: center; gap: 10px; text-align: left; padding: 10px 0; border: none; border-bottom: 1px solid var(--border); background: transparent; }
.kpi-sub { display: block; }
.kpi-item { border-bottom: 1px solid var(--border); padding: 8px 0; }
.kpi-warn { color: var(--warn); font-size: 13px; margin: 4px 0; }
.kpi-pre { white-space: pre-wrap; font-weight: 400; color: var(--ink); display: block; }
.kpi-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-bottom: 12px; border: none; padding: 0; min-width: 0; }
.kpi-form > label { display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; font-weight: 600; color: var(--ink-soft); }
.kpi-form > label.kpi-check, .kpi-check { display: flex; flex-direction: row; align-items: center; gap: 7px; font-size: 13px; }
.kpi-form .kpi-wide { grid-column: 1 / -1; }
.kpi-form > label > input:not([type='checkbox']), .kpi-form > label > select, .kpi-form > label > textarea,
.kpi-bar > input:not([type='checkbox']), .kpi-bar > select, .kpi-block > input, .kpi-block > select,
.kpi-table input:not([type='checkbox']), .kpi-table select {
  border: 1px solid var(--border-strong); border-radius: var(--r); background: var(--surface); padding: 6px 9px; max-width: 100%; font-weight: 400;
}
.kpi-table { width: 100%; border-collapse: collapse; font-size: 13.5px; background: var(--surface); }
.kpi-table th, .kpi-table td { border-bottom: 1px solid var(--border); padding: 8px; text-align: left; vertical-align: top; }
.kpi-table .r { text-align: right; }
.kpi-table .kpi-crit { min-width: 260px; }
.kpi-table .kpi-crit input { width: 100%; margin-top: 4px; }
.kpi-group td { background: var(--surface-3); font-weight: 600; }
.kpi-link { border: none; background: transparent; color: var(--accent); padding: 0; text-decoration: underline; }
.kpi-file { border: 1px solid var(--border-strong); border-radius: var(--r); padding: 4px 10px; font-size: 13px; cursor: pointer; background: var(--surface); }
.kpi-file input { display: none; }
.kpi-actions { margin-top: 4px; }
.kpi-matrix { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-bottom: 14px; }
.kpi-cell { border: 1px solid var(--border); border-radius: var(--r); background: var(--surface); padding: 10px; min-height: 90px; overflow-wrap: anywhere; }
@media (max-width: 720px) {
  .kpi-form { grid-template-columns: 1fr; }
  .kpi-matrix { grid-template-columns: 1fr; }
}
</style>

<!-- Vốn và giải ngân một năm của riêng dự án. Chỉ dựng khi `perms.finance` (tuyến trả 403 nếu không). -->
<template>
  <div class="ipm-sec">
    <div class="ipm-sec-head">
      <span class="ipm-sec-kicker">Giải ngân theo năm</span>
      <NSelect v-model:value="year" :options="years" size="small" aria-label="Năm kế hoạch vốn" style="width: 130px" />
    </div>
    <SkeletonBlock v-if="loading" :count="2" :height="56" />
    <div v-else-if="error" class="error-banner" role="alert">
      <span>{{ error }}</span>
      <BaseButton variant="secondary" size="sm" @click="load">Thử lại</BaseButton>
    </div>
    <template v-else-if="data">
      <div class="ipm-fig-grid" style="margin-bottom: 12px">
        <div class="ipm-fig"><div class="ipm-fig-label">Kế hoạch vốn năm {{ data.year }}</div><div class="ipm-fig-val">{{ fmtMoney(data.total.plan) }}</div></div>
        <div class="ipm-fig"><div class="ipm-fig-label">Đã giải ngân</div><div class="ipm-fig-val">{{ fmtMoney(data.total.disbursed) }}</div></div>
        <div class="ipm-fig">
          <div class="ipm-fig-label">Tỷ lệ so chỉ tiêu</div>
          <div class="ipm-fig-val">{{ data.total.plan ? fmtPct(data.total.rate) : '—' }}<template v-if="data.total.target"> / {{ fmtPct(data.total.target) }}</template></div>
          <StatusChip v-if="data.total.late" tone="danger">Chậm</StatusChip>
        </div>
        <div class="ipm-fig"><div class="ipm-fig-label">Còn lại</div><div class="ipm-fig-val">{{ data.total.plan ? fmtMoney(data.total.plan - data.total.disbursed) : '—' }}</div></div>
      </div>
      <IpmMonthChart :chart="data.chart" />
    </template>
  </div>
</template>

<script setup>
import { inject, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import { ipmApi } from '@/api/ipm';
import IpmMonthChart from './IpmMonthChart.vue';
import { errText, fmtMoney, fmtPct, todayStr, yearChoices } from './ipmUtil';

const props = defineProps({ projectId: { type: Number, required: true } });
const ipm = inject('ipmCtx');

const thisYear = Number(todayStr(ipm.meta.value).slice(0, 4));
const year = ref(thisYear);
const years = yearChoices(thisYear);
const data = ref(null);
const loading = ref(false);
const error = ref('');
let seq = 0;

async function load(quiet) {
  seq += 1;
  const my = seq;
  error.value = '';
  loading.value = quiet !== true;
  try {
    const r = await ipmApi.capitalSummary({ year: year.value, project_id: props.projectId });
    if (my === seq) data.value = r;
  } catch (e) {
    if (my === seq) {
      data.value = null;
      error.value = errText(e, 'Không tải được số liệu giải ngân');
    }
  } finally {
    if (my === seq) loading.value = false;
  }
}

watch([year, () => props.projectId], () => load(), { immediate: true });
watch(() => ipm.version.value, () => load(true));
</script>

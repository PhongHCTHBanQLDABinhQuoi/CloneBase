<template>
  <StateView :state="view.state" :message="view.message" @retry="load">
    <template v-if="data">
      <div class="kpi-tiles">
        <StatTile label="Việc cần xử lý" :value="inbox.length" icon="inbox" tone="warn" />
        <StatTile label="Điểm kỳ đang mở" :value="num(data.current?.official)" icon="target" :hint="data.current ? data.current.period_name + (data.current.provisional ? ' · tạm tính' : '') : 'Chưa có kỳ mở'" />
        <StatTile label="Xếp loại kỳ đang mở" :value="rankLabel(data.current?.rank)" icon="star" tone="info" />
      </div>

      <BaseCard class="kpi-block">
        <h3>Việc cần xử lý</h3>
        <p v-if="!inbox.length" class="faint">Không có việc nào đang chờ bạn.</p>
        <button v-for="(it, i) in inbox" :key="i" type="button" class="kpi-row" @click="go(linkToQuery(it.link))">
          <span><b>{{ it.title }}</b><span class="faint kpi-sub">{{ it.subtitle }}</span></span>
          <StatusChip :tone="it.badgeColor === 'red' ? 'danger' : 'review'">{{ it.badge }}</StatusChip>
        </button>
      </BaseCard>

      <BaseCard class="kpi-block">
        <h3>Phiếu đánh giá của tôi</h3>
        <p v-if="!data.history?.length" class="faint">Bạn chưa có phiếu đánh giá nào.</p>
        <DataTable v-else :columns="cols" :rows="data.history" @row-click="(r) => go({ tab: 'eval', id: r.id })">
          <template #cell-status="{ row }"><StatusChip :tone="EVAL_TONES[row.status]">{{ statuses[row.status] || row.status }}</StatusChip></template>
          <template #cell-official="{ row }">{{ num(row.official) }}<span v-if="row.provisional && row.official != null" class="faint"> (tạm)</span></template>
          <template #cell-rank="{ row }">{{ rankLabel(row.rank) }}</template>
        </DataTable>
      </BaseCard>

      <BaseCard v-if="data.quarters?.length" class="kpi-block">
        <h3>Kết quả quý đã công bố</h3>
        <button v-for="q in data.quarters" :key="q.id" type="button" class="kpi-row" @click="go({ tab: 'quarter', year: q.year, quarter: q.quarter })">
          <span><b>{{ q.period_name }}</b><span class="faint kpi-sub">Điểm bình quân {{ num(q.average) }} · TNTT {{ num(q.tntt) }}%</span></span>
          <StatusChip :tone="rankTone(q.rank)">{{ rankLabel(q.rank) }}</StatusChip>
        </button>
      </BaseCard>
    </template>
  </StateView>
</template>

<script setup>
import { computed, onMounted } from 'vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import { kpiApi } from '@/api/kpi';
import { EVAL_TONES, linkToQuery, num, rankLabel, rankTone, useKpiNav, useLoad } from './kpiShared';

defineProps({ statuses: { type: Object, default: () => ({}) } });
const go = useKpiNav();
const { data, view, load } = useLoad(() => kpiApi.home());
const inbox = computed(() => data.value?.inbox || []);
const cols = [
  { key: 'period_name', label: 'Kỳ', minWidth: 160 },
  { key: 'status', label: 'Trạng thái', minWidth: 220 },
  { key: 'official', label: 'Điểm', width: 120, align: 'right' },
  { key: 'rank', label: 'Xếp loại', width: 180 }
];
onMounted(load);
</script>

<template>
  <StateView :state="view.state" :message="view.message" @retry="load">
    <template v-if="data">
      <div v-if="meta.perms?.manage" class="kpi-bar"><span class="kpi-spacer" /><BaseButton @click="go({ tab: 'periods', new: '1' })">Mở kỳ đánh giá</BaseButton></div>
      <BaseCard v-if="data.current" class="kpi-block">
        <div class="kpi-bar">
          <h3>Phiếu kỳ hiện tại — {{ data.current.period_name }}</h3>
          <StatusChip :tone="EVAL_TONES[data.current.status]">{{ statuses[data.current.status] || data.current.status }}</StatusChip>
          <StatusChip v-if="data.current.returned_at && data.current.status !== 'approved'" tone="danger">Bị trả lại</StatusChip>
        </div>
        <p v-if="data.current.return_note && data.current.status !== 'approved'" class="kpi-warn">Lý do trả lại: {{ data.current.return_note }}</p>
        <p class="faint">Hạn nộp {{ fmtDate(data.current.deadline) }} · {{ formName(data.current.form_code) }}</p>
        <p>Tự chấm: <b>{{ num(data.current.selfOfficial) }}</b> {{ data.current.selfRank ? `(${rankLabel(data.current.selfRank)})` : '' }} · Điểm chính thức: <b>{{ num(data.current.official) }}</b> {{ data.current.rank ? `(${rankLabel(data.current.rank)})` : '' }}<span v-if="data.current.provisional && data.current.official != null" class="faint"> — tạm tính</span></p>
        <BaseButton @click="go({ tab: 'eval', id: data.current.id })">{{ data.current.status === 'draft' ? 'Tự chấm điểm, nộp phiếu' : 'Xem phiếu' }}</BaseButton>
      </BaseCard>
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
          <template #cell-selfOfficial="{ row }">{{ num(row.selfOfficial) }}</template>
          <template #cell-rank="{ row }">{{ rankLabel(row.rank) }} <StatusChip v-if="row.demoted" tone="danger">Hạ bậc</StatusChip></template>
          <template #cell-tntt="{ row }">{{ row.rank && !row.provisional ? `${num(row.tntt)}%` : '—' }}</template>
        </DataTable>
      </BaseCard>

      <BaseCard v-if="data.quarters?.length" class="kpi-block">
        <h3>Kết quả quý đã công bố</h3>
        <button v-for="q in data.quarters" :key="q.id" type="button" class="kpi-row" @click="go({ tab: 'quarter', year: q.year, quarter: q.quarter })">
          <span><b>{{ q.period_name }}</b><span class="faint kpi-sub">Điểm bình quân {{ num(q.average) }} · TNTT {{ num(q.tntt) }}%</span></span>
          <StatusChip :tone="rankTone(q.rank)">{{ rankLabel(q.rank) }}</StatusChip>
        </button>
      </BaseCard>

      <BaseCard class="kpi-block">
        <h3>Quy trình đánh giá (Quy chế Điều 10)</h3>
        <ol><li v-for="s in meta.steps || []" :key="s">{{ statuses[s] || s }}</li></ol>
        <table class="kpi-table">
          <thead><tr><th>Mức điểm</th><th>Xếp loại</th><th class="r">TNTT</th></tr></thead>
          <tbody><tr v-for="k in meta.rankOrder ? ['HTXS', 'HTT', 'HT', 'KHT'] : []" :key="k"><td>{{ meta.ranks?.[k]?.range }}</td><td>{{ meta.ranks?.[k]?.label }}</td><td class="r">{{ meta.ranks?.[k]?.tntt }}%</td></tr></tbody>
        </table>
        <p class="faint">Điều 8: có văn bản phê bình không xếp loại Hoàn thành xuất sắc; bị kỷ luật xếp loại Không hoàn thành. Điều 11: Hoàn thành tốt hưởng tối đa 80% mức thu nhập tăng thêm của Hoàn thành xuất sắc.</p>
      </BaseCard>
    </template>
  </StateView>
</template>

<script setup>
import { computed, onMounted } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import { kpiApi } from '@/api/kpi';
import { fmtDate } from '@/utils/format';
import { EVAL_TONES, linkToQuery, num, rankLabel, rankTone, useKpiNav, useLoad } from './kpiShared';

const props = defineProps({ statuses: { type: Object, default: () => ({}) }, meta: { type: Object, default: () => ({}) } });
const formName = (code) => props.meta.forms?.[code]?.name || (Array.isArray(props.meta.forms) ? props.meta.forms.find((f) => f.code === code)?.name : '') || code;
const go = useKpiNav();
const { data, view, load } = useLoad(() => kpiApi.home());
const inbox = computed(() => data.value?.inbox || []);
const cols = [
  { key: 'period_name', label: 'Kỳ', minWidth: 160 },
  { key: 'status', label: 'Trạng thái', minWidth: 220 },
  { key: 'selfOfficial', label: 'Tự chấm', width: 100, align: 'right' },
  { key: 'official', label: 'Điểm', width: 120, align: 'right' },
  { key: 'rank', label: 'Xếp loại', width: 200 },
  { key: 'tntt', label: 'TNTT', width: 80, align: 'right' }
];
onMounted(load);
</script>

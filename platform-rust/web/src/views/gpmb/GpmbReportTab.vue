<template>
  <div>
    <div v-if="error" class="error-banner" role="alert">
      <span><strong>{{ forbidden ? 'Không đủ quyền xem báo cáo:' : 'Không tải được báo cáo tiến độ:' }}</strong> {{ error }}</span>
      <BaseButton variant="secondary" size="sm" @click="$emit('retry')">Thử lại</BaseButton>
    </div>
    <SkeletonBlock v-else-if="loading && !report" :count="3" :height="96" />
    <EmptyState
      v-else-if="!report || !report.rows.length"
      icon="chart"
      title="Chưa có số liệu báo cáo"
      description="Báo cáo tiến độ được tổng hợp từ hồ sơ bồi thường của từng dự án."
    />
    <template v-else>
      <p v-if="!report.money" class="faint rep-note">Giá trị phương án và số tiền đã chi trả chỉ hiển thị với người có quyền tài chính bồi thường.</p>

      <div class="rep-tiles">
        <StatTile label="Tổng hồ sơ" :value="fmtNum(total.total)" icon="folder" tone="accent" />
        <StatTile label="Đã bàn giao mặt bằng" :value="fmtNum(total.handed)" icon="landmark" tone="ok" />
        <StatTile
          label="Diện tích đã bàn giao / tổng (m²)"
          :value="`${fmtNum(total.area_handed, 1)} / ${fmtNum(total.area_total, 1)}`"
          :hint="`${fmtNum(total.area_pct, 1)}%`"
          icon="chart"
          tone="info"
        />
        <StatTile
          v-if="report.money"
          label="Đã chi trả"
          :value="fmtMoney(total.paid_amount)"
          :hint="`Giá trị phương án: ${fmtMoney(total.plan_total)}`"
          icon="check"
          tone="ok"
        />
        <StatTile v-else label="Hồ sơ vướng mắc" :value="fmtNum(total.blocked)" icon="alert" :tone="total.blocked ? 'warn' : 'info'" />
      </div>

      <div class="rep-cards">
        <BaseCard v-for="r in report.rows" :key="r.project_id">
          <div class="rep-head">
            <h3 class="rep-h">{{ r.project }}</h3>
            <span class="faint tabular">{{ fmtNum(r.total) }} hồ sơ</span>
          </div>
          <GpmbFunnel :row="r" />
          <div v-if="r.blocked || r.overdue_payment" class="rep-flags">
            <StatusChip v-if="r.blocked" tone="review" icon="alert">{{ r.blocked }} vướng mắc</StatusChip>
            <span v-if="r.blocked && r.issues_text" class="faint">{{ r.issues_text }}</span>
            <StatusChip v-if="r.overdue_payment" tone="danger" icon="clock">{{ r.overdue_payment }} quá hạn chi trả</StatusChip>
          </div>
        </BaseCard>
      </div>

      <div class="sec-kicker rep-sec">Bảng tổng hợp theo dự án</div>
      <div class="rep-scroll">
        <GpmbReportTable :columns="report.columns" :rows="report.rows" :total="report.total" />
      </div>

      <template v-if="singleProject && report.teams.length">
        <div class="sec-kicker rep-sec">Theo Tổ phụ trách</div>
        <div class="rep-scroll">
          <GpmbReportTable :columns="report.columns" :rows="report.teams" first-key="team" first-label="Tổ phụ trách" />
        </div>
      </template>
    </template>

    <PrintSheet
      :open="printing"
      landscape
      title="Báo cáo tiến độ bồi thường, giải phóng mặt bằng"
      file-title="bao-cao-tien-do-gpmb"
      :doc-title="'Báo cáo tiến độ bồi thường, giải phóng mặt bằng'"
      :doc-subtitle="printSubtitle"
      :place="org.place"
      :date-text="fmtLongDate(today)"
      :loading="loading"
      :error="error"
      :print-disabled="!report || !report.rows.length"
      @close="printing = false"
    >
      <template v-if="report && report.rows.length">
        <GpmbReportTable :columns="report.columns" :rows="report.rows" :total="report.total" print />
        <template v-if="singleProject && report.teams.length">
          <div class="ps-sec-title">Theo Tổ phụ trách</div>
          <GpmbReportTable :columns="report.columns" :rows="report.teams" first-key="team" first-label="Tổ phụ trách" print />
        </template>
        <div v-if="!report.money" class="ps-note">Bản in không gồm giá trị phương án và số tiền đã chi trả (theo quyền của người lập).</div>
        <PrintSignatures :columns="signColumns" />
      </template>
    </PrintSheet>
  </div>
</template>

<script setup>
// Báo cáo tiến độ GPMB: ô tổng, phễu theo dự án, bảng ngang, bản in. Số liệu tổng hợp, không có thông tin người dân.
import { computed, ref } from 'vue';
import { PrintSheet, PrintSignatures, fmtLongDate, fmtPrintDateTime, useOrgInfo } from '@/components/print';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import GpmbFunnel from './GpmbFunnel.vue';
import GpmbReportTable from './GpmbReportTable.vue';
import { fmtMoney, fmtNum } from './gpmbShared';

const props = defineProps({
  report: { type: Object, default: null },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
  forbidden: { type: Boolean, default: false },
  singleProject: { type: Boolean, default: false },
  today: { type: String, default: '' }
});
defineEmits(['retry']);

const org = useOrgInfo();
const printing = ref(false);
const total = computed(() => (props.report && props.report.total) || {});

const printSubtitle = computed(() => {
  const r = props.report;
  if (!r) return '';
  const scope = props.singleProject && r.rows.length ? `Dự án ${r.rows[0].project}` : 'Tất cả dự án';
  return r.generated_at ? `${scope}. Số liệu lúc ${fmtPrintDateTime(r.generated_at)}` : scope;
});
const signColumns = [
  { title: 'NGƯỜI LẬP BIỂU', note: '(Ký, ghi rõ họ tên)' },
  { title: 'THỦ TRƯỞNG ĐƠN VỊ', note: '(Ký tên, đóng dấu)' }
];

defineExpose({
  openPrint: () => {
    printing.value = true;
  }
});
</script>

<style scoped>
.rep-note {
  margin: 0 0 12px;
}
.rep-tiles {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 16px;
}
.rep-cards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}
.rep-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 12px;
}
.rep-h {
  font-size: 15px;
  font-weight: 700;
  margin: 0;
  color: var(--ink);
  overflow-wrap: anywhere;
}
.rep-flags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
  font-size: 12.5px;
}
.rep-sec {
  margin: 20px 0 10px;
}
.sec-kicker {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--ink-faint);
}
.rep-scroll {
  overflow-x: auto;
}
@media (max-width: 1023px) {
  .rep-tiles {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .rep-cards {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 560px) {
  .rep-tiles {
    grid-template-columns: 1fr;
  }
}
</style>

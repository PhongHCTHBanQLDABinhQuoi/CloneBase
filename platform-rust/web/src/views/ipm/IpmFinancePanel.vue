<template>
  <div>
    <EmptyState
      v-if="!can.finance"
      icon="shield"
      title="Không đủ quyền xem vốn và giải ngân"
      description="Kế hoạch vốn, giải ngân và bảo lãnh chỉ dành cho người được cấp trực tiếp quyền tài chính dự án (ipm.finance). Tài khoản quản trị hệ thống không mặc nhiên có quyền này."
    />

    <template v-else>
      <FilterBar :searchable="false">
        <NSelect v-model:value="year" :options="yearOptions" aria-label="Năm kế hoạch vốn" class="ipm-filter-sel" />
        <NSelect v-model:value="projectFilter" :options="projectOptions" filterable aria-label="Lọc theo dự án" class="ipm-filter-sel" />
        <NSelect v-model:value="source" :options="sourceOptions" aria-label="Lọc theo nguồn vốn" class="ipm-filter-sel" />
        <BaseButton variant="secondary" size="sm" @click="ipm.exportReport('disbursement', { year })">
          <AppIcon name="external" :size="15" />
          <span>Xuất báo cáo giải ngân (Excel)</span>
        </BaseButton>
        <BaseButton variant="secondary" size="sm" @click="ipm.actions.addPlan(preset({ year, funding_source: source || undefined }))">
          <AppIcon name="plus" :size="15" />
          <span>Thêm kế hoạch vốn</span>
        </BaseButton>
        <BaseButton size="sm" @click="ipm.actions.addDisbursement(preset({}))">
          <AppIcon name="plus" :size="15" />
          <span>Ghi nhận giải ngân</span>
        </BaseButton>
      </FilterBar>

      <div v-if="error" class="error-banner ipm-block" role="alert">
        <span><strong>Không tải được số liệu vốn, giải ngân:</strong> {{ error }}</span>
        <BaseButton variant="secondary" size="sm" @click="load">Thử lại</BaseButton>
      </div>

      <SkeletonBlock v-else-if="loading" :count="4" :height="60" />

      <template v-else>
        <BaseCard class="ipm-block">
          <div class="ipm-card-head">
            <div>
              <h3 class="ipm-card-title">Tổng hợp năm {{ summary.year || year }}</h3>
              <p class="faint" style="margin: 2px 0 0">Kế hoạch vốn và giải ngân lũy kế so với chỉ tiêu tháng {{ total.month || '—' }}</p>
            </div>
            <StatusChip v-if="total.late" tone="danger">Chậm so với chỉ tiêu {{ fmtPct(total.target) }}</StatusChip>
            <StatusChip v-else-if="total.plan" tone="done">Đạt chỉ tiêu giải ngân</StatusChip>
          </div>
          <div class="ipm-fig-grid">
            <div class="ipm-fig"><div class="ipm-fig-label">Kế hoạch vốn năm</div><div class="ipm-fig-val">{{ fmtMoney(total.plan) }}</div></div>
            <div class="ipm-fig"><div class="ipm-fig-label">Đã giải ngân</div><div class="ipm-fig-val">{{ fmtMoney(total.disbursed) }}</div></div>
            <div class="ipm-fig"><div class="ipm-fig-label">Tỷ lệ giải ngân</div><div class="ipm-fig-val">{{ fmtPct(total.rate) }}</div></div>
            <div class="ipm-fig"><div class="ipm-fig-label">Chỉ tiêu lũy kế</div><div class="ipm-fig-val">{{ total.target ? fmtPct(total.target) : '—' }}</div></div>
          </div>
        </BaseCard>

        <BaseCard class="ipm-block">
          <div class="ipm-card-head">
            <div>
              <h3 class="ipm-card-title">Giải ngân theo tháng</h3>
              <p class="faint" style="margin: 2px 0 0">Tỷ lệ so với kế hoạch vốn năm</p>
            </div>
          </div>
          <IpmMonthChart :chart="summary.chart" />
        </BaseCard>

        <h3 class="ipm-card-title ipm-report-h">Theo nguồn vốn</h3>
        <div v-if="!sources.length" class="ipm-empty-line ipm-block">Năm {{ year }} chưa có kế hoạch vốn hay giải ngân.</div>
        <DataTable v-else class="ipm-block" :columns="sourceColumns" :rows="sources" row-key="source_name" :clickable="false" :scroll-x="900">
          <template v-for="k in SOURCE_MONEY" :key="k" #[`cell-${k}`]="{ row }"><span class="ipm-money">{{ fmtMoney(row[k], false) }}</span></template>
          <template #cell-rate="{ row }">
            <span class="ipm-chips">
              <span class="tabular">{{ fmtPct(row.rate) }}</span>
              <StatusChip v-if="row.late" tone="danger">Chậm</StatusChip>
            </span>
          </template>
        </DataTable>

        <BaseCard class="ipm-block">
          <div class="ipm-card-head">
            <div>
              <h3 class="ipm-card-title">Bảo lãnh sắp hết hạn</h3>
              <p class="faint" style="margin: 2px 0 0">
                Còn hiệu lực, hết hạn trong {{ days }} ngày tới (gồm cả bảo lãnh đã quá hạn chưa giải tỏa).
                <template v-if="remindDays.length">Hệ thống tự nhắc khi còn {{ remindDays.join(', ') }} ngày.</template>
              </p>
            </div>
            <div class="ipm-sec-actions">
              <NSelect v-model:value="days" :options="dayOptions" size="small" aria-label="Số ngày tới hết hạn" style="width: 150px" />
              <BaseButton variant="secondary" size="sm" @click="ipm.actions.runReminders()">Gửi nhắc hạn ngay</BaseButton>
            </div>
          </div>
          <div v-if="guaranteeError" class="ipm-empty-line">{{ guaranteeError }}</div>
          <div v-else-if="guarantees.length" class="ipm-item-list">
            <button v-for="g in guarantees" :key="g.id" type="button" class="ipm-item" @click="ipm.openRecord('contract', g.contract_id)">
              <div class="ipm-item-top">
                <span class="ipm-item-title">{{ g.kind_name }}</span>
                <span class="ipm-item-side">
                  <StatusChip :tone="g.days_left < 0 ? 'danger' : g.days_left <= 7 ? 'danger' : 'review'">
                    {{ g.days_left < 0 ? `Hết hạn ${Math.abs(g.days_left)} ngày` : `Còn ${g.days_left} ngày` }}
                  </StatusChip>
                </span>
              </div>
              <div class="ipm-item-meta">HĐ {{ g.contract_number }} · {{ g.contractor_name || '—' }} · {{ g.project_code }}</div>
              <div class="ipm-item-meta ipm-money">{{ g.bank }} · {{ fmtMoney(g.value) }} · đến {{ fmtDate(g.expiry_date) }}</div>
            </button>
          </div>
          <div v-else class="ipm-empty-line">Không có bảo lãnh nào hết hạn trong {{ days }} ngày tới.</div>
        </BaseCard>

        <h3 class="ipm-card-title" style="margin: 4px 0 10px">Theo dự án và nguồn vốn</h3>
        <EmptyState
          v-if="!rows.length"
          icon="banknote"
          :title="`Năm ${year} chưa có kế hoạch vốn`"
          description="Thêm kế hoạch vốn cho dự án để theo dõi tỷ lệ giải ngân so với chỉ tiêu."
        />
        <DataTable v-else class="ipm-block" :columns="summaryColumns" :rows="rows" row-key="_key" @row-click="(r) => ipm.openProject(r.project_id)">
          <template #cell-project_code="{ row }">
            <div class="ipm-cell-primary">{{ row.project_code }}</div>
            <div class="faint ipm-cell-sub">{{ row.project_name }}</div>
          </template>
          <template #cell-plan="{ row }"><span class="ipm-money">{{ fmtMoney(row.plan, false) }}</span></template>
          <template #cell-disbursed="{ row }"><span class="ipm-money">{{ fmtMoney(row.disbursed, false) }}</span></template>
          <template #cell-rate="{ row }">
            <div class="ipm-progress-cell">
              <div class="ipm-bar" aria-hidden="true"><div :class="['ipm-bar-fill', { late: row.late }]" :style="{ width: `${clampPct(row.rate)}%` }"></div></div>
              <span class="tabular">{{ fmtPct(row.rate) }}</span>
            </div>
          </template>
          <template #cell-late="{ row }">
            <StatusChip v-if="row.late" tone="danger">Chậm (chỉ tiêu {{ fmtPct(row.target) }})</StatusChip>
            <StatusChip v-else-if="row.plan" tone="done">Đạt</StatusChip>
            <span v-else class="faint">—</span>
          </template>
        </DataTable>

        <div class="ipm-sec-head" style="margin-top: 22px">
          <h3 class="ipm-card-title">Giải ngân từng lần</h3>
          <NSelect v-model:value="kindFilter" :options="kindOptions" aria-label="Lọc loại giải ngân" class="ipm-filter-sel" />
        </div>
        <SkeletonBlock v-if="disbLoading" :count="2" :height="52" />
        <EmptyState
          v-else-if="!disbursements.length"
          icon="banknote"
          :title="kindFilter !== 'all' ? 'Không có lần giải ngân thuộc loại này' : `Năm ${year} chưa có lần giải ngân nào`"
          description="Ghi nhận tạm ứng, thanh toán khối lượng hoặc chi khác để cập nhật tỷ lệ giải ngân."
        />
        <p v-if="!disbLoading && disbursements.length" class="ipm-sum-line">
          {{ disbursements.length }} lần giải ngân theo bộ lọc, tổng <strong class="ipm-money">{{ fmtMoney(sum(disbursements)) }}</strong>
        </p>
        <DataTable v-if="!disbLoading && disbursements.length" class="ipm-block" :columns="disbColumns" :rows="disbursements" :clickable="false">
          <template #cell-pay_date="{ row }"><span class="tabular">{{ fmtDate(row.pay_date) }}</span></template>
          <template #cell-kind_name="{ row }">
            <div class="ipm-cell-primary">{{ row.kind_name }}</div>
            <div class="faint ipm-cell-sub">{{ row.project_code }}<template v-if="row.contract_number"> · HĐ {{ row.contract_number }}</template></div>
          </template>
          <template #cell-source_name="{ row }">
            <div>{{ row.source_name || '—' }}</div>
            <div v-if="row.voucher_no" class="faint ipm-cell-sub">Chứng từ {{ row.voucher_no }}</div>
          </template>
          <template #cell-amount="{ row }">
            <div class="ipm-money"><strong>{{ fmtMoney(row.amount, false) }}</strong></div>
            <div v-if="row.advance_recovered" class="faint ipm-cell-sub ipm-money">Thu hồi tạm ứng {{ fmtMoney(row.advance_recovered, false) }}</div>
          </template>
          <template #cell-_act="{ row }">
            <BaseButton variant="ghost" size="sm" @click="ipm.actions.editDisbursement(row)">Sửa</BaseButton>
            <BaseButton variant="ghost" size="sm" @click="ipm.actions.deleteDisbursement(row)">Xóa</BaseButton>
          </template>
        </DataTable>

        <h3 class="ipm-card-title" style="margin: 22px 0 10px">Kế hoạch vốn năm {{ year }}</h3>
        <EmptyState v-if="!plans.length" icon="banknote" :title="`Năm ${year} chưa giao kế hoạch vốn`" description="Dùng nút “Thêm kế hoạch vốn” để nhập số vốn giao đầu năm, điều chỉnh hoặc bổ sung." />
        <p v-if="plans.length" class="ipm-sum-line">Tổng kế hoạch vốn theo bộ lọc: <strong class="ipm-money">{{ fmtMoney(sum(plans)) }}</strong></p>
        <DataTable v-if="plans.length" :columns="planColumns" :rows="plans" :clickable="false">
          <template #cell-project_code="{ row }">
            <div class="ipm-cell-primary">{{ row.project_code }}</div>
            <div class="faint ipm-cell-sub">{{ row.project_name }}</div>
          </template>
          <template #cell-decision_no="{ row }">{{ docRef(row.decision_no, row.decision_date) }}</template>
          <template #cell-amount="{ row }"><span class="ipm-money"><strong>{{ fmtMoney(row.amount, false) }}</strong></span></template>
          <template #cell-_act="{ row }">
            <BaseButton variant="ghost" size="sm" @click="ipm.actions.editPlan(row)">Sửa</BaseButton>
            <BaseButton variant="ghost" size="sm" @click="ipm.actions.deletePlan(row)">Xóa</BaseButton>
          </template>
        </DataTable>
      </template>
    </template>
  </div>
</template>

<script setup>
import { computed, inject, onMounted, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import DataTable from '@/components/ui/DataTable.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import { ipmApi } from '@/api/ipm';
import IpmMonthChart from './IpmMonthChart.vue';
import { useIpmQuery } from './useIpmQuery';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import { catalogOptions, clampPct, docRef, enumOptions, errText, fmtDate, fmtMoney, fmtPct, todayStr, yearChoices } from './ipmUtil';

const ipm = inject('ipmCtx');

const can = computed(() => ipm.perms.value || {});
const { param } = useIpmQuery();
const thisYear = Number(todayStr(ipm.meta.value).slice(0, 4));
const year = param('year', thisYear, { num: true });
const yearOptions = yearChoices(thisYear);
const projectFilter = param('project_id', '');
const source = param('source', '');
const projectOptions = computed(() => [{ label: 'Mọi dự án', value: '' }, ...ipm.lists.projects.map((p) => ({ label: `${p.code} — ${p.name}`, value: String(p.id) }))]);
const sourceOptions = computed(() => [{ label: 'Mọi nguồn vốn', value: '' }, ...catalogOptions(ipm.meta.value, 'funding_sources')]);

// Cửa sổ "sắp hết hạn": mặc định theo mốc nhắc lớn nhất của cấu hình.
const remindDays = computed(() => ipm.meta.value?.options?.guarantee_remind_days || []);
const defaultDays = () => Math.max(30, ...remindDays.value);
const days = param('days', defaultDays, { num: true });
const dayOptions = computed(() => [...new Set([7, 15, 30, 60, 90, 180, 365, defaultDays(), days.value])]
  .sort((a, b) => a - b)
  .map((d) => ({ label: `${d} ngày tới`, value: d })));

const SOURCE_MONEY = ['initial', 'adjust', 'supplement', 'plan', 'disbursed'];
const sourceColumns = [
  { key: 'source_name', label: 'Nguồn vốn' },
  { key: 'initial', label: 'Giao đầu năm (đồng)', align: 'right' },
  { key: 'adjust', label: 'Điều chỉnh', align: 'right' },
  { key: 'supplement', label: 'Bổ sung', align: 'right' },
  { key: 'plan', label: 'Tổng kế hoạch', align: 'right' },
  { key: 'disbursed', label: 'Đã giải ngân', align: 'right' },
  { key: 'rate', label: 'Tỷ lệ', width: '130px' }
];

const sum = (list) => list.reduce((t, x) => t + (Number(x.amount) || 0), 0);
function preset(extra) {
  return projectFilter.value ? { ...extra, project_id: Number(projectFilter.value) } : extra;
}

const loading = ref(false);
const error = ref('');
const summary = ref({});
const plans = ref([]);
const disbursements = ref([]);
const disbLoading = ref(false);
const guarantees = ref([]);
const guaranteeError = ref('');
const kindFilter = param('kind', 'all');
let seq = 0;

const total = computed(() => summary.value.total || {});
const sources = computed(() => summary.value.sources || []);
const rows = computed(() => (summary.value.rows || []).map((r) => ({ ...r, _key: `${r.project_id}-${r.funding_source || ''}` })));

const kindOptions = computed(() => [{ label: 'Mọi loại giải ngân', value: 'all' }, ...enumOptions(ipm.meta.value, 'disb_kinds')]);

const summaryColumns = [
  { key: 'project_code', label: 'Dự án' },
  { key: 'source_name', label: 'Nguồn vốn' },
  { key: 'plan', label: 'Kế hoạch năm (đồng)', align: 'right' },
  { key: 'disbursed', label: 'Đã giải ngân (đồng)', align: 'right' },
  { key: 'rate', label: 'Tỷ lệ', width: '150px' },
  { key: 'late', label: 'So với chỉ tiêu', sortable: false }
];
const disbColumns = [
  { key: 'pay_date', label: 'Ngày', width: '110px' },
  { key: 'kind_name', label: 'Loại / Dự án, hợp đồng' },
  { key: 'source_name', label: 'Nguồn vốn, chứng từ' },
  { key: 'amount', label: 'Số tiền (đồng)', align: 'right' },
  { key: '_act', label: '', width: '140px', sortable: false }
];
const planColumns = [
  { key: 'project_code', label: 'Dự án' },
  { key: 'source_name', label: 'Nguồn vốn' },
  { key: 'kind_name', label: 'Loại kế hoạch' },
  { key: 'decision_no', label: 'Quyết định giao vốn' },
  { key: 'amount', label: 'Số vốn (đồng)', align: 'right' },
  { key: '_act', label: '', width: '140px', sortable: false }
];

function baseQuery() {
  return { year: year.value, project_id: projectFilter.value, source: source.value };
}
function disbQuery() {
  return { ...baseQuery(), kind: kindFilter.value === 'all' ? '' : kindFilter.value };
}

async function load() {
  if (!can.value.finance) return;
  seq += 1;
  const my = seq;
  error.value = '';
  loading.value = true;
  try {
    const [s, k, d] = await Promise.all([
      ipmApi.capitalSummary(baseQuery()),
      ipmApi.plans(baseQuery()),
      ipmApi.disbursements(disbQuery())
    ]);
    if (my !== seq) return;
    summary.value = s || {};
    plans.value = Array.isArray(k) ? k : [];
    disbursements.value = Array.isArray(d) ? d : [];
  } catch (e) {
    if (my === seq) error.value = errText(e, 'Lỗi tải dữ liệu');
  } finally {
    if (my === seq) loading.value = false;
  }
  loadGuarantees();
}

// Bảo lãnh tải riêng: lỗi ở đây không chặn phần số liệu vốn.
async function loadGuarantees() {
  if (!can.value.finance) return;
  const want = days.value;
  try {
    const g = await ipmApi.guarantees({ days: want });
    if (want !== days.value) return;
    guarantees.value = Array.isArray(g) ? g : [];
    guaranteeError.value = '';
  } catch (e) {
    guaranteeError.value = errText(e, 'Không tải được danh sách bảo lãnh');
  }
}

async function loadDisbursements() {
  if (!can.value.finance) return;
  const my = seq;
  disbLoading.value = true;
  try {
    const d = await ipmApi.disbursements(disbQuery());
    if (my === seq) disbursements.value = Array.isArray(d) ? d : [];
  } catch (e) {
    if (my === seq) error.value = errText(e, 'Lỗi tải danh sách giải ngân');
  } finally {
    disbLoading.value = false;
  }
}

watch([year, projectFilter, source], load);
watch(days, loadGuarantees);
watch(kindFilter, loadDisbursements);
watch(() => ipm.version.value, load);
watch(() => can.value.finance, (ok) => { if (ok) load(); });
onMounted(load);
</script>

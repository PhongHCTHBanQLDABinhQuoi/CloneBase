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
        <BaseButton variant="secondary" size="sm" @click="ipm.exportReport('disbursement', { year })">
          <AppIcon name="external" :size="15" />
          <span>Xuất báo cáo giải ngân (Excel)</span>
        </BaseButton>
        <BaseButton variant="secondary" size="sm" @click="ipm.actions.addPlan({ year })">
          <AppIcon name="plus" :size="15" />
          <span>Thêm kế hoạch vốn</span>
        </BaseButton>
        <BaseButton size="sm" @click="ipm.actions.addDisbursement({})">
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

        <BaseCard v-if="months.length" class="ipm-block">
          <div class="ipm-card-head">
            <div>
              <h3 class="ipm-card-title">Giải ngân lũy kế theo tháng</h3>
              <p class="faint" style="margin: 2px 0 0">Tỷ lệ lũy kế so với chỉ tiêu từng tháng</p>
            </div>
          </div>
          <div class="ipm-month-list">
            <div v-for="m in months" :key="m.m" class="ipm-month">
              <span class="tabular">T{{ m.m }}</span>
              <div class="ipm-bar" aria-hidden="true"><div :class="['ipm-bar-fill', { late: m.m <= (summary.chart.ref_month || 0) && m.rate < m.target }]" :style="{ width: `${clampPct(m.rate)}%` }"></div></div>
              <span class="tabular">{{ fmtPct(m.rate) }} / {{ fmtPct(m.target) }}</span>
              <span class="ipm-money faint">{{ fmtMoney(m.amount) }}</span>
            </div>
          </div>
        </BaseCard>

        <div class="ipm-card-grid">
          <BaseCard>
            <div class="ipm-card-head">
              <div>
                <h3 class="ipm-card-title">Theo nguồn vốn</h3>
                <p class="faint" style="margin: 2px 0 0">Kế hoạch và giải ngân gộp theo từng nguồn</p>
              </div>
            </div>
            <div v-if="sources.length" class="ipm-item-list">
              <div v-for="s in sources" :key="s.funding_source || 'none'" class="ipm-item">
                <div class="ipm-item-top">
                  <span class="ipm-item-title">{{ s.source_name }}</span>
                  <span class="ipm-item-side">
                    <strong class="tabular">{{ fmtPct(s.rate) }}</strong>
                    <StatusChip v-if="s.late" tone="danger">Chậm</StatusChip>
                  </span>
                </div>
                <div class="ipm-bar" aria-hidden="true" style="margin: 8px 0 6px">
                  <div :class="['ipm-bar-fill', { late: s.late }]" :style="{ width: `${clampPct(s.rate)}%` }"></div>
                </div>
                <div class="ipm-item-meta ipm-money">{{ fmtMoney(s.disbursed) }} / {{ fmtMoney(s.plan) }}</div>
              </div>
            </div>
            <div v-else class="ipm-empty-line">Năm {{ year }} chưa có kế hoạch vốn hay giải ngân.</div>
          </BaseCard>

          <BaseCard>
            <div class="ipm-card-head">
              <div>
                <h3 class="ipm-card-title">Bảo lãnh đang hiệu lực</h3>
                <p class="faint" style="margin: 2px 0 0">Sắp theo ngày hết hiệu lực</p>
              </div>
            </div>
            <div v-if="guaranteeError" class="ipm-empty-line">{{ guaranteeError }}</div>
            <div v-else-if="guarantees.length" class="ipm-item-list">
              <button v-for="g in guarantees" :key="g.id" type="button" class="ipm-item" @click="ipm.openRecord('contract', g.contract_id)">
                <div class="ipm-item-top">
                  <span class="ipm-item-title">{{ g.kind_name }}</span>
                  <span class="ipm-item-side">
                    <StatusChip :tone="g.days_left < 0 ? 'danger' : g.days_left <= 30 ? 'review' : 'doing'">
                      {{ g.days_left < 0 ? `Hết hạn ${Math.abs(g.days_left)} ngày` : `Còn ${g.days_left} ngày` }}
                    </StatusChip>
                  </span>
                </div>
                <div class="ipm-item-meta">HĐ {{ g.contract_number }} · {{ g.contractor_name || '—' }} · {{ g.project_code }}</div>
                <div class="ipm-item-meta ipm-money">{{ g.bank }} · {{ fmtMoney(g.value) }} · đến {{ fmtDate(g.expiry_date) }}</div>
              </button>
            </div>
            <div v-else class="ipm-empty-line">Không có bảo lãnh nào đang hiệu lực.</div>
          </BaseCard>
        </div>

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
        <DataTable v-else class="ipm-block" :columns="disbColumns" :rows="disbursements" :clickable="false">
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
        <DataTable v-else :columns="planColumns" :rows="plans" :clickable="false">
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
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import { clampPct, docRef, enumOptions, errText, fmtDate, fmtMoney, fmtPct, todayStr } from './ipmUtil';

const ipm = inject('ipmCtx');

const can = computed(() => ipm.perms.value || {});
const thisYear = Number(todayStr(ipm.meta.value).slice(0, 4));
const year = ref(thisYear);
const yearOptions = [1, 0, -1, -2, -3].map((d) => ({ label: `Năm ${thisYear + d}`, value: thisYear + d }));

const loading = ref(false);
const error = ref('');
const summary = ref({});
const plans = ref([]);
const disbursements = ref([]);
const disbLoading = ref(false);
const guarantees = ref([]);
const guaranteeError = ref('');
const kindFilter = ref('all');
let seq = 0;

const total = computed(() => summary.value.total || {});
const months = computed(() => (summary.value.chart && (summary.value.chart.plan || summary.value.chart.disbursed) && summary.value.chart.months) || []);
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

function disbQuery() {
  return { year: year.value, kind: kindFilter.value === 'all' ? '' : kindFilter.value };
}

async function load() {
  if (!can.value.finance) return;
  seq += 1;
  const my = seq;
  error.value = '';
  loading.value = true;
  try {
    const [s, k, d] = await Promise.all([
      ipmApi.capitalSummary({ year: year.value }),
      ipmApi.plans({ year: year.value }),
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
  // Bảo lãnh tải riêng: lỗi ở đây không chặn phần số liệu vốn.
  try {
    const g = await ipmApi.guarantees({ all: 1 });
    if (my !== seq) return;
    guarantees.value = Array.isArray(g) ? g : [];
    guaranteeError.value = '';
  } catch (e) {
    if (my === seq) guaranteeError.value = errText(e, 'Không tải được danh sách bảo lãnh');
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

watch(year, load);
watch(kindFilter, loadDisbursements);
watch(() => ipm.version.value, load);
watch(() => can.value.finance, (ok) => { if (ok) load(); });
onMounted(load);
</script>

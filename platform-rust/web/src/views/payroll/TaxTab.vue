<template>
  <div>
    <FilterBar v-model="search" placeholder="Tìm theo họ tên, phòng...">
      <NSelect v-model:value="year" :options="yearOptions" aria-label="Chọn năm quyết toán" class="filter-sel" />
      <NSelect v-model:value="quick" :options="QUICK" aria-label="Lọc nhanh" class="filter-sel wide" />
      <BaseButton v-if="perms.manage" variant="secondary" @click="exportXlsx">
        <AppIcon name="file" :size="15" />
        <span>Xuất bảng kê (.xlsx)</span>
      </BaseButton>
    </FilterBar>

    <StateBlock :loading="loading" :error="error" label="Không tải được bảng quyết toán thuế" @retry="load">
      <template v-if="data">
        <div class="info-banner" role="note">
          <AppIcon name="alert" :size="16" />
          <span>
            Bảng hỗ trợ quyết toán thuế TNCN năm {{ data.year }}, cộng từ {{ (data.periods || []).length }} kỳ lương đã duyệt hoặc đã gửi phiếu theo vai trò cột.
            Cần đối chiếu chứng từ trước khi kê khai.
            <span v-if="data.gt" class="expl">Giảm trừ bản thân {{ fmtMoney(data.gt.self) }} đồng/tháng<template v-if="basisText(data.gt.self_basis)"> ({{ basisText(data.gt.self_basis) }})</template>; mỗi người phụ thuộc {{ fmtMoney(data.gt.npt) }} đồng/tháng<template v-if="basisText(data.gt.npt_basis) && basisText(data.gt.npt_basis) !== basisText(data.gt.self_basis)"> ({{ basisText(data.gt.npt_basis) }})</template>.</span>
            <span class="expl">Số người phụ thuộc lấy từ {{ data.dependents_source === 'hrm' ? 'hồ sơ nhân sự' : 'cột người phụ thuộc của các kỳ lương hằng tháng' }}.</span>
            <span class="expl"><template v-if="data.tax">Biểu thuế áp dụng từ {{ fmtDate(data.tax.from) }}<template v-if="data.tax.basis">: {{ data.tax.basis }}</template>.</template><template v-else>Chưa cấu hình biểu thuế cho năm này — cột thuế phải nộp không dùng được.</template></span>
          </span>
        </div>
        <div v-if="(data.warnings || []).length" class="warn-banner" role="status">
          <AppIcon name="alert" :size="16" />
          <div>
            <div v-for="(w, i) in data.warnings" :key="i">{{ w }}</div>
          </div>
        </div>

        <div class="sum-grid">
          <div v-for="s in summary" :key="s.label" class="sum-item">
            <span class="meta-k">{{ s.label }}</span>
            <span class="sum-v tabular">{{ s.value }}</span>
          </div>
        </div>

        <EmptyState
          v-if="!filtered.length"
          icon="scroll"
          :title="search || quick !== 'all' ? 'Không có người phù hợp điều kiện lọc' : `Chưa có số liệu quyết toán năm ${data.year}`"
          description="Số liệu lấy từ các kỳ lương của năm đã được duyệt hoặc đã gửi phiếu."
        />
        <div v-else class="tx-wrap" tabindex="0" role="region" aria-label="Bảng tổng hợp quyết toán thuế theo người">
          <table class="tx-table">
            <thead>
              <tr>
                <th class="tx-name" scope="col">Họ và tên</th>
                <th scope="col">Số kỳ</th>
                <th scope="col">Số tháng</th>
                <th scope="col">Người phụ thuộc</th>
                <th scope="col">Tổng thu nhập</th>
                <th scope="col">Bảo hiểm</th>
                <th scope="col">TN chịu thuế</th>
                <th scope="col">Người phụ thuộc</th>
                <th scope="col">Giảm trừ gia cảnh</th>
                <th scope="col">TN tính thuế</th>
                <th scope="col">Thuế phải nộp</th>
                <th scope="col">Đã khấu trừ</th>
                <th scope="col">Còn phải nộp</th>
                <th scope="col">Nộp thừa</th>
                <th scope="col" class="left">Ủy quyền</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in filtered" :key="r.user_id" class="tx-row" :class="{ selected: detail && detail.user_id === r.user_id && drawerOpen }" tabindex="0" @click="openDetail(r)" @keydown.enter.prevent="openDetail(r)">
                <th class="tx-name" scope="row">
                  <div class="cell-primary">{{ r.full_name || '—' }}</div>
                  <div class="faint">{{ r.department_name || 'Chưa xếp phòng' }}</div>
                </th>
                <td>{{ r.periods ?? '—' }}</td>
                <td>{{ r.months ?? '—' }}</td>
                <td>{{ r.npt_count ?? '—' }}</td>
                <td>{{ fmtMoney(r.gross) }}</td>
                <td>{{ fmtMoney(r.insurance) }}</td>
                <td>{{ fmtMoney(r.taxable) }}</td>
                <td>{{ r.npt_count ?? '—' }}</td>
                <td>{{ fmtMoney(r.family) }}</td>
                <td>{{ fmtMoney(r.assessable) }}</td>
                <td>{{ fmtMoney(r.tax_due) }}</td>
                <td>{{ fmtMoney(r.withheld) }}</td>
                <td>
                  {{ fmtMoney(r.payable) }}
                  <div v-if="r.exempt_small" class="faint tx-exempt">được miễn</div>
                </td>
                <td>{{ fmtMoney(r.refund) }}</td>
                <td class="left">
                  <StatusChip v-if="r.authorized" tone="done">{{ r.self_registered ? 'Tự đăng ký' : 'Đã ủy quyền' }}</StatusChip>
                  <span v-else class="faint">Tự quyết toán</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </StateBlock>

    <DetailDrawer :open="drawerOpen" :width="600" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 class="drawer-h">{{ detail ? detail.full_name : 'Chi tiết thu nhập năm' }}</h3>
          <div v-if="detail" class="faint" style="margin-top: 4px">{{ detail.department_name || 'Chưa xếp phòng' }} · Năm {{ data ? data.year : '' }}</div>
        </div>
      </template>
      <div v-if="detail">
        <div class="kv-list">
          <div class="kv"><span class="kv-k">Số kỳ / số tháng</span><span class="kv-v tabular">{{ detail.periods ?? '—' }} kỳ · {{ detail.months ?? '—' }} tháng</span></div>
          <div class="kv"><span class="kv-k">Người phụ thuộc</span><span class="kv-v tabular">{{ detail.npt_count ?? '—' }} người · {{ detail.npt_months ?? '—' }} tháng giảm trừ</span></div>
          <div class="kv"><span class="kv-k">Thực lĩnh cả năm</span><span class="kv-v tabular">{{ fmtMoney(detail.net) }}</span></div>
          <div v-if="detail.exempt_small" class="kv"><span class="kv-k">Ghi chú</span><span class="kv-v">Số thuế còn phải nộp nhỏ, thuộc diện được miễn sau quyết toán</span></div>
        </div>
        <div class="sec-kicker" style="margin-top: 18px">Theo từng kỳ lương</div>
        <div class="table-wrap">
          <table class="mini-table">
            <thead>
              <tr><th>Kỳ lương</th><th class="num">Tổng thu nhập</th><th class="num">Bảo hiểm</th><th class="num">TN chịu thuế</th><th class="num">Thuế</th></tr>
            </thead>
            <tbody>
              <tr v-for="x in detail.detail || []" :key="x.period_id">
                <td>{{ x.name }}<div class="faint tabular">Tháng {{ String(x.month).padStart(2, '0') }}</div></td>
                <td class="num">{{ fmtMoney(x.gross) }}</td>
                <td class="num">{{ fmtMoney(x.insurance) }}</td>
                <td class="num">{{ fmtMoney(x.taxable) }}</td>
                <td class="num">{{ fmtMoney(x.tax) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <template #footer>
        <BaseButton v-if="detail && data && data.can_edit" size="sm" variant="secondary" :loading="saving" @click="toggleAuthorize">
          {{ detail.authorized ? 'Bỏ đánh dấu ủy quyền' : 'Đánh dấu đã ủy quyền' }}
        </BaseButton>
        <span class="faint">Ô "—" nghĩa là kỳ lương không có cột giữ vai trò tương ứng.</span>
      </template>
    </DetailDrawer>
  </div>
</template>

<script setup>
import { computed, inject, onMounted, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateBlock from './StateBlock.vue';
import { PAYROLL_STORE, usePayroll } from './payrollApi';
import { errInfo, fmtDate, fmtMoney, openDownload, yearOptionsFrom } from './payrollUtil';

const props = defineProps({ initialYear: { type: Number, default: null } });
const pr = usePayroll();
const perms = pr.perms;
const store = inject(PAYROLL_STORE);

const curYear = new Date().getFullYear();
const year = ref(props.initialYear || curYear);
const search = ref('');
const data = ref(null);
const loading = ref(false);
const error = ref(null);

const yearOptions = computed(() => yearOptionsFrom([curYear, curYear - 1, year.value, ...(store.periods || []).map((p) => p.year)], false));

// Máy chủ trả căn cứ dạng { basis, from, note }.
const basisText = (b) => (typeof b === 'string' ? b : b?.basis || '');

const quick = ref('all');
const QUICK = [
  { label: 'Tất cả', value: 'all' },
  { label: 'Đã ủy quyền quyết toán', value: 'auth' },
  { label: 'Chưa ủy quyền', value: 'noauth' },
  { label: 'Phải nộp thêm', value: 'payable' },
  { label: 'Nộp thừa', value: 'refund' }
];
const QUICK_FN = {
  auth: (r) => !!r.authorized,
  noauth: (r) => !r.authorized,
  payable: (r) => Number(r.payable) > 0,
  refund: (r) => Number(r.refund) > 0
};

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase();
  const rows = (data.value?.rows || []).filter(QUICK_FN[quick.value] || (() => true));
  return q ? rows.filter((r) => `${r.full_name || ''} ${r.username || ''} ${r.department_name || ''}`.toLowerCase().includes(q)) : rows;
});

const summary = computed(() => {
  const t = data.value?.totals;
  if (!t) return [];
  return [
    { label: 'Số người', value: t.count ?? '—' },
    { label: 'Tổng thu nhập', value: fmtMoney(t.gross) },
    { label: 'Thu nhập chịu thuế', value: fmtMoney(t.taxable) },
    { label: 'Thuế đã khấu trừ', value: fmtMoney(t.withheld) },
    { label: 'Còn phải nộp', value: fmtMoney(t.payable) },
    { label: 'Nộp thừa', value: fmtMoney(t.refund) },
    { label: 'Đã ủy quyền quyết toán', value: t.authorized ?? '—' }
  ];
});

async function load() {
  loading.value = true;
  error.value = null;
  drawerOpen.value = false;
  try {
    data.value = await pr.get(`/tax/settlement?year=${year.value}`);
  } catch (e) {
    error.value = errInfo(e);
    data.value = null;
  } finally {
    loading.value = false;
  }
}

const drawerOpen = ref(false);
const detail = ref(null);
function openDetail(r) {
  detail.value = r;
  drawerOpen.value = true;
}

const saving = ref(false);
async function toggleAuthorize() {
  saving.value = true;
  try {
    await pr.put('/tax/settlement/authorize', { year: data.value.year, user_id: detail.value.user_id, authorized: !detail.value.authorized });
    await load();
  } catch (e) {
    pr.toast.push(e?.message || 'Không lưu được', 'danger');
  } finally {
    saving.value = false;
  }
}

function exportXlsx() {
  if (pr.blockedInPreview()) return;
  openDownload(`/tax/settlement/export?year=${year.value}`);
}

watch(year, load);
watch(() => store.tick, load);
onMounted(load);
</script>

<style scoped>
.filter-sel { width: 150px; }
.filter-sel.wide { width: 220px; }
.expl { display: block; margin-top: 3px; }
.warn-banner {
  padding: 13px 16px;
  border-radius: var(--r);
  border: 1px solid var(--warn-border);
  border-left: 4px solid var(--warn);
  background: var(--warn-soft);
  color: var(--warn);
  display: flex;
  align-items: flex-start;
  gap: 12px;
  margin-bottom: 16px;
  font-size: 13.5px;
}
.tx-exempt { font-size: 11.5px; line-height: 1.3; }
.sum-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 16px; }
.sum-item { display: flex; flex-direction: column; gap: 3px; padding: 10px 12px; border-radius: var(--r-sm); background: var(--surface); border: 1px solid var(--border); box-shadow: var(--sh-1); }
.meta-k { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-faint); }
.sum-v { font-size: 16px; font-weight: 700; color: var(--ink); }

.tx-wrap { overflow: auto; max-height: min(68vh, 760px); background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); box-shadow: var(--sh-1); }
.tx-wrap:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.tx-table { border-collapse: separate; border-spacing: 0; min-width: 100%; width: max-content; font-size: 13px; }
.tx-table th, .tx-table td { padding: 9px 12px; border-bottom: 1px solid var(--border); text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; color: var(--ink); background: var(--surface); }
.tx-table thead th { position: sticky; top: 0; z-index: 2; background: var(--surface-2); font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: var(--ink-soft); border-bottom: 1px solid var(--border-strong); }
.tx-table .left { text-align: left; }
.tx-table .tx-name { position: sticky; left: 0; z-index: 1; text-align: left; font-weight: 400; min-width: 200px; max-width: 260px; white-space: normal; border-right: 1px solid var(--border); }
.tx-table thead .tx-name { z-index: 3; }
.cell-primary { font-weight: 600; color: var(--ink); }
.tx-row { cursor: pointer; }
.tx-row:hover > *, .tx-row:focus-visible > * { background: var(--row-hover); }
.tx-row:focus-visible { outline: none; }
.tx-row:focus-visible > .tx-name { box-shadow: inset 3px 0 0 var(--accent); }
.tx-row.selected > * { background: var(--row-selected); }

.drawer-h { font-size: 17px; font-weight: 700; margin: 0; }
.kv-list { display: flex; flex-direction: column; }
.kv { display: flex; gap: 14px; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.kv-k { width: 140px; flex-shrink: 0; color: var(--ink-faint); font-weight: 500; }
.kv-v { flex: 1; min-width: 0; color: var(--ink); }
.sec-kicker { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-faint); margin-bottom: 6px; }
.mini-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.mini-table th { text-align: left; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--ink-soft); padding: 8px 10px; border-bottom: 1px solid var(--border-strong); white-space: nowrap; }
.mini-table td { padding: 8px 10px; border-bottom: 1px solid var(--border); color: var(--ink); }
.mini-table .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
@media (max-width: 560px) {
  .filter-sel { width: 100%; }
  .tx-table .tx-name { min-width: 148px; max-width: 170px; }
}
</style>

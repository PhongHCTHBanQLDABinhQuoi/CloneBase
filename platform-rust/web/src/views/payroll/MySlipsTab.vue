<template>
  <div>
    <!-- Phiếu lương của tôi: chỉ gọi endpoint dành cho chính chủ; backend chỉ trả kỳ đã gửi phiếu -->
    <div class="mask-bar">
      <BaseButton size="sm" variant="secondary" :aria-pressed="!masked" @click="masked = !masked">{{ masked ? 'Hiện số tiền' : 'Ẩn số tiền' }}</BaseButton>
    </div>
    <StateBlock
      :loading="store.slipsLoading && !store.slips"
      :error="store.slipsError"
      label="Không tải được phiếu lương của bạn"
      @retry="store.reloadSlips()"
    >
      <EmptyState
        v-if="!rows.length"
        icon="file"
        title="Bạn chưa có phiếu lương nào"
        description="Phiếu lương xuất hiện ở đây sau khi bảng lương được duyệt và gửi phiếu cho từng người."
      />
      <DataTable v-else :columns="columns" :rows="rows" :selected-key="drawerOpen ? openPid : null" @row-click="(row) => openSlip(row.id)">
        <template #cell-name="{ row }">
          <div class="cell-primary">{{ row.name }}</div>
          <div class="faint">Gửi ngày {{ fmtDateTime(row.sent_at) }}</div>
        </template>
        <template #cell-ky="{ row }">
          <span class="tabular">{{ monthLabel(row) }}</span>
          <StatusChip v-if="row.kind === 'summary'" tone="accent" style="margin-left: 6px">Tổng hợp</StatusChip>
        </template>
        <template #cell-state="{ row }">
          <div class="chip-row">
            <StatusChip v-if="row.confirmed_at" tone="done">Đã xác nhận</StatusChip>
            <StatusChip v-else-if="row.viewed" tone="info">Đã xem, chưa xác nhận</StatusChip>
            <StatusChip v-else tone="review">Chưa xem</StatusChip>
            <StatusChip v-if="row.inquiry_status" :tone="statusTone(INQUIRY_STATUS, row.inquiry_status)">{{ statusLabel(INQUIRY_STATUS, row.inquiry_status) }}</StatusChip>
          </div>
        </template>
      </DataTable>
    </StateBlock>

    <!-- Thu nhập năm của tôi -->
    <BaseCard class="income-card">
      <div class="card-head">
        <div>
          <h3 class="sec-h">Thu nhập năm của tôi</h3>
          <p class="faint" style="margin: 2px 0 0">Cộng từ các kỳ lương đã gửi phiếu trong năm — bảng hỗ trợ, không thay chứng từ khấu trừ thuế.</p>
        </div>
        <NSelect v-model:value="incomeYear" :options="incomeYearOptions" aria-label="Chọn năm" class="year-sel" />
      </div>
      <ReauthPrompt v-if="incomeLocked" @done="unlocked" />
      <StateBlock v-else :loading="incomeLoading" :error="incomeError" label="Không tải được thu nhập năm" :skeleton-count="2" @retry="loadIncome">
        <template v-if="income && income.row">
          <div class="sum-grid">
            <div v-for="s in incomeSummary" :key="s.label" class="sum-item">
              <span class="meta-k">{{ s.label }}</span>
              <span class="sum-v tabular">{{ s.value }}</span>
            </div>
          </div>
          <div class="chip-row" style="margin: 12px 0">
            <StatusChip :tone="income.authorization && income.authorization.authorized ? 'done' : 'todo'">
              {{ income.authorization && income.authorization.authorized ? 'Đã đăng ký ủy quyền quyết toán thuế' : 'Chưa đăng ký ủy quyền quyết toán thuế' }}
            </StatusChip>
          </div>
          <p v-if="authorMark" class="faint" style="margin: -6px 0 10px">{{ authorMark }}</p>
          <BaseButton size="sm" variant="secondary" style="margin-bottom: 12px" :loading="authorizing" @click="toggleAuthorize">
            {{ income.authorization && income.authorization.authorized ? 'Hủy đăng ký ủy quyền' : 'Đăng ký ủy quyền quyết toán' }}
          </BaseButton>
          <div class="est">
            <h4 class="sec-h">Ước tính quyết toán thuế TNCN năm {{ income.year }}</h4>
            <p v-if="!estimate" class="faint">Chưa ước tính được: {{ estimateBlocked }}</p>
            <template v-else>
              <p v-if="estimatePartial" class="warn-text" role="status">Có kỳ lương không có đủ cột thu nhập chịu thuế hoặc thuế đã khấu trừ — ước tính có thể thiếu.</p>
              <dl class="est-list">
                <template v-for="l in estimate" :key="l.k">
                  <dt>{{ l.k }}</dt>
                  <dd class="tabular" :class="{ strong: l.strong }">{{ l.v }}</dd>
                </template>
              </dl>
              <p class="faint">
                Ước tính từ phiếu lương tại đơn vị, chưa gồm thu nhập nơi khác, khoản từ thiện, khuyến học.
                <template v-if="income.tax && income.tax.basis">Biểu thuế: {{ income.tax.basis }}.</template>
              </p>
            </template>
          </div>
          <div class="table-wrap">
            <table class="mini-table">
              <thead>
                <tr>
                  <th>Kỳ lương</th><th>Tháng</th>
                  <th class="num">Tổng thu nhập</th><th class="num">Bảo hiểm</th><th class="num">TN chịu thuế</th><th class="num">Thuế TNCN</th><th class="num">Thực lĩnh</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="x in income.detail || []" :key="x.period_id" class="clickable" tabindex="0" @click="openSlip(x.period_id)" @keydown.enter.prevent="openSlip(x.period_id)">
                  <td>{{ x.name }}</td>
                  <td class="tabular">{{ String(x.month).padStart(2, '0') }}/{{ income.year }}</td>
                  <td class="num" data-label="Tổng thu nhập">{{ money(x.gross) }}</td>
                  <td class="num" data-label="Bảo hiểm">{{ money(x.insurance) }}</td>
                  <td class="num" data-label="TN chịu thuế">{{ money(x.taxable) }}</td>
                  <td class="num" data-label="Thuế TNCN">{{ money(x.tax) }}</td>
                  <td class="num" data-label="Thực lĩnh">{{ money(x.net) }}</td>
                </tr>
              </tbody>
              <tfoot v-if="income.row">
                <tr>
                  <td>Cộng năm {{ income.year }}</td>
                  <td class="tabular">{{ income.row.periods ?? (income.detail || []).length }} kỳ</td>
                  <td class="num" data-label="Tổng thu nhập">{{ money(income.row.gross) }}</td>
                  <td class="num" data-label="Bảo hiểm">{{ money(income.row.insurance) }}</td>
                  <td class="num" data-label="TN chịu thuế">{{ money(income.row.taxable) }}</td>
                  <td class="num" data-label="Thuế TNCN">{{ money(income.row.withheld) }}</td>
                  <td class="num" data-label="Thực lĩnh">{{ money(income.row.net) }}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </template>
        <p v-else class="faint" style="margin: 0">Chưa có thu nhập năm {{ incomeYear }} từ các kỳ lương đã gửi phiếu.</p>
      </StateBlock>
    </BaseCard>

    <!-- Ngăn chi tiết phiếu lương -->
    <DetailDrawer :open="drawerOpen" :width="540" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 class="drawer-h">{{ slip ? slip.period.name : 'Phiếu lương' }}</h3>
          <div v-if="slip" class="chip-row" style="margin-top: 6px">
            <span class="faint">Tháng {{ monthLabel(slip.period) }}</span>
            <StatusChip v-if="slip.ack && slip.ack.confirmed_at" tone="done">Đã xác nhận {{ fmtDateTime(slip.ack.confirmed_at) }}</StatusChip>
            <StatusChip v-else tone="review">Chưa xác nhận</StatusChip>
          </div>
        </div>
      </template>

      <ReauthPrompt v-if="slipLocked" @done="unlocked" />
      <StateBlock v-else :loading="slipLoading" :error="slipError" label="Không tải được phiếu lương" :skeleton-count="4" :skeleton-height="44" @retry="openSlip(openPid)">
        <template v-if="slip">
          <SlipSheet :slip="slip" :masked="masked" />
          <div v-if="slip.ack && slip.ack.confirm_note" class="note-box">
            <div class="sec-kicker">Ghi chú khi xác nhận</div>
            {{ slip.ack.confirm_note }}
          </div>
          <div v-if="slip.inquiry" class="inq">
            <div class="sec-kicker">Thắc mắc về phiếu lương — {{ INQUIRY_SHORT[slip.inquiry.status] || slip.inquiry.status }}</div>
            <div v-for="m in slip.inquiry.messages || []" :key="m.id" class="inq-msg" :class="{ mine: m.mine }">
              <div class="inq-head"><b>{{ m.mine ? 'Tôi' : m.user_name || '—' }}</b><span class="mono">{{ fmtDateTime(m.created_at) }}</span></div>
              <div class="inq-body">{{ m.body }}</div>
            </div>
          </div>
          <div class="inq">
            <div class="sec-kicker">{{ slip.inquiry ? 'Gửi thêm nội dung' : 'Có thắc mắc về phiếu này?' }}</div>
            <NInput v-model:value="inquiryText" type="textarea" maxlength="4000" :autosize="{ minRows: 2, maxRows: 5 }" placeholder="Nội dung thắc mắc" />
            <BaseButton size="sm" variant="secondary" style="margin-top: 8px" :loading="sending" :disabled="!inquiryText.trim()" @click="sendInquiry">Gửi thắc mắc</BaseButton>
          </div>
        </template>
      </StateBlock>

      <template #footer>
        <template v-if="slip">
          <BaseButton size="sm" variant="ghost" @click="masked = !masked">{{ masked ? 'Hiện số tiền' : 'Ẩn số tiền' }}</BaseButton>
          <BaseButton size="sm" variant="secondary" @click="printMine">In phiếu</BaseButton>
          <BaseButton size="sm" variant="secondary" :loading="downloading" @click="downloadPdf">Tải PDF</BaseButton>
          <BaseButton v-if="!(slip.ack && slip.ack.confirmed_at)" size="sm" @click="askConfirm">
            <AppIcon name="check" :size="15" />
            <span>Xác nhận đã nhận phiếu</span>
          </BaseButton>
          <span v-else class="faint">Bạn đã xác nhận phiếu lương này.</span>
        </template>
      </template>
    </DetailDrawer>

    <PrintOverlay v-if="printSlips.length" :slips="printSlips" @close="printSlips = []" />

    <BaseModal :open="confirmOpen" title="Xác nhận đã nhận phiếu lương" width="460px" @close="confirmOpen = false">
      <p class="flow-msg">Xác nhận bạn đã nhận và xem phiếu lương này. Mỗi phiếu chỉ xác nhận một lần.</p>
      <div class="field-group" style="margin: 14px 0 0">
        <label for="pr-ack-note">Ghi chú (không bắt buộc)</label>
        <NInput v-model:value="confirmNote" type="textarea" maxlength="1000" :autosize="{ minRows: 2, maxRows: 4 }" :input-props="{ id: 'pr-ack-note' }" />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="confirmOpen = false">Đóng</BaseButton>
        <BaseButton variant="ok" :loading="confirming" @click="doConfirm">Xác nhận</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, inject, onMounted, ref, watch } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SlipSheet from './SlipSheet.vue';
import PrintOverlay from './PrintOverlay.vue';
import ReauthPrompt from './ReauthPrompt.vue';
import { api } from '@/api/client';
import StateBlock from './StateBlock.vue';
import { PAYROLL_STORE, usePayroll } from './payrollApi';
import { INQUIRY_STATUS, errInfo, fmtDateTime, fmtMoney, monthLabel, statusLabel, statusTone, yearOptionsFrom } from './payrollUtil';

const props = defineProps({
  initialSlipId: { type: Number, default: null }
});

const pr = usePayroll();
const store = inject(PAYROLL_STORE);

const INQUIRY_SHORT = { open: 'đang chờ trả lời', answered: 'đã được trả lời', closed: 'đã đóng' };

const columns = [
  { key: 'name', label: 'Phiếu lương' },
  { key: 'ky', label: 'Tháng', width: '150px' },
  { key: 'state', label: 'Trạng thái', sortable: false }
];
const rows = computed(() => (store.slips || []).map((s) => ({ ...s, ky: Number(s.year) * 100 + Number(s.month) })));

// ── Chi tiết một phiếu ─────────────────────────────────────────────────────
const drawerOpen = ref(false);
const openPid = ref(null);
const slip = ref(null);
const slipLoading = ref(false);
const slipError = ref(null);

// Số tiền ẩn mặc định mỗi lần mở trang.
const masked = ref(true);
const money = (v) => (masked.value ? '••••••' : fmtMoney(v));
const slipLocked = ref(false);
const incomeLocked = ref(false);
const needsReauth = (e) => e?.data?.code === 'PAYROLL_REAUTH';
async function unlocked() {
  await Promise.all([incomeLocked.value ? loadIncome() : null, slipLocked.value ? openSlip(openPid.value) : null]);
}
const downloading = ref(false);
async function downloadPdf() {
  if (pr.blockedInPreview()) return;
  downloading.value = true;
  try {
    await api.download(`/api/payroll/slips/${openPid.value}/pdf`, 'phieu-luong.pdf');
  } catch (e) {
    if (needsReauth(e)) slipLocked.value = true;
    else pr.toast.push(e?.message || 'Không tải được PDF', 'danger');
  } finally {
    downloading.value = false;
  }
}

async function openSlip(pid) {
  if (!pid) return;
  openPid.value = pid;
  drawerOpen.value = true;
  slipLoading.value = true;
  slipError.value = null;
  slipLocked.value = false;
  slip.value = null;
  try {
    slip.value = await pr.get(`/slips/${pid}`);
    // Mở phiếu = backend ghi nhận "đã xem" → cập nhật lại danh sách (không chặn giao diện).
    const item = (store.slips || []).find((s) => s.id === pid);
    if (item && !item.viewed) store.reloadSlips();
  } catch (e) {
    if (needsReauth(e)) slipLocked.value = true;
    else slipError.value = errInfo(e);
  } finally {
    slipLoading.value = false;
  }
}

const printSlips = ref([]);
function printMine() {
  printSlips.value = [slip.value];
  drawerOpen.value = false;
}
const inquiryText = ref('');
const sending = ref(false);
watch(openPid, () => { inquiryText.value = ''; });
async function sendInquiry() {
  sending.value = true;
  try {
    slip.value.inquiry = await pr.post(`/slips/${openPid.value}/inquiry`, { body: inquiryText.value.trim() });
    inquiryText.value = '';
    pr.toast.push('Đã gửi thắc mắc', 'ok');
    store.reloadSlips();
  } catch (e) {
    pr.toast.push(e?.message || 'Không gửi được thắc mắc', 'danger');
  } finally {
    sending.value = false;
  }
}
const authorizing = ref(false);
async function toggleAuthorize() {
  authorizing.value = true;
  try {
    await pr.post('/my/tax-authorization', { year: income.value.year, authorized: !income.value.authorization?.authorized });
    await loadIncome();
  } catch (e) {
    pr.toast.push(e?.message || 'Không đăng ký được', 'danger');
  } finally {
    authorizing.value = false;
  }
}

const confirmOpen = ref(false);
const confirmNote = ref('');
const confirming = ref(false);

function askConfirm() {
  if (pr.blockedInPreview()) return;
  confirmNote.value = '';
  confirmOpen.value = true;
}
async function doConfirm() {
  if (!openPid.value) return;
  confirming.value = true;
  try {
    const note = (confirmNote.value || '').trim();
    await pr.post(`/slips/${openPid.value}/confirm`, note ? { note } : {});
    pr.toast.push('Đã xác nhận nhận phiếu lương', 'ok');
    confirmOpen.value = false;
    store.reloadSlips();
    await openSlip(openPid.value);
  } catch (e) {
    pr.toast.push(e?.message || 'Không xác nhận được phiếu lương', 'danger');
  } finally {
    confirming.value = false;
  }
}

// ── Thu nhập năm của tôi ───────────────────────────────────────────────────
const curYear = new Date().getFullYear();
const incomeYear = ref(curYear);
const income = ref(null);
const incomeLoading = ref(false);
const incomeError = ref(null);
const incomeYears = ref([]);

const incomeYearOptions = computed(() => yearOptionsFrom([curYear, incomeYear.value, ...incomeYears.value], false));
const incomeSummary = computed(() => {
  const r = income.value?.row;
  if (!r) return [];
  const fmtMoney = money;
  return [
    { label: 'Tổng thu nhập', value: fmtMoney(r.gross) },
    { label: 'Bảo hiểm bắt buộc', value: fmtMoney(r.insurance) },
    { label: 'Thu nhập chịu thuế', value: fmtMoney(r.taxable) },
    { label: 'Thuế TNCN đã khấu trừ', value: fmtMoney(r.withheld) },
    { label: 'Thực lĩnh', value: fmtMoney(r.net) },
    { label: 'Số kỳ đã nhận', value: r.periods ?? '—' }
  ];
});

// Ai đánh dấu ủy quyền và lúc nào: `self_registered` phân biệt người lao động tự đăng ký với phòng
// phụ trách lương đánh dấu thay, `at` là thời điểm ghi nhận. Chỉ hiện khi đã đăng ký.
const authorMark = computed(() => {
  const a = income.value?.authorization;
  if (!a || !a.authorized) return '';
  const ai = a.self_registered ? 'Bạn tự đăng ký' : 'Phòng phụ trách lương đánh dấu';
  return a.at ? `${ai} lúc ${fmtDateTime(a.at)}.` : `${ai}.`;
});

// Mọi số do máy chủ tính; hai dòng giảm trừ dùng đúng công thức của hệ thống (mức × 12, mức × số tháng).
const hasAny = (k) => (income.value?.detail || []).some((x) => x[k] !== null && x[k] !== undefined);
const estimateBlocked = computed(() => {
  if (!income.value?.tax) return 'hệ thống chưa cấu hình biểu thuế cho năm này.';
  if (!hasAny('taxable')) return 'bảng lương trong năm không có cột thu nhập chịu thuế.';
  return '';
});
const estimatePartial = computed(() => (income.value?.detail || []).some((x) => x.taxable === null || x.tax === null));
const estimate = computed(() => {
  const r = income.value?.row;
  const gt = income.value?.gt;
  if (!r || !gt || estimateBlocked.value) return null;
  const fmtMoney = money;
  let diff = 'Không chênh lệch';
  if (r.payable) diff = `Phải nộp thêm ${fmtMoney(r.payable)}${r.exempt_small ? ' (thuộc diện được miễn)' : ''}`;
  else if (r.refund) diff = `Nộp thừa ${fmtMoney(r.refund)}`;
  return [
    { k: 'Thu nhập chịu thuế', v: fmtMoney(r.taxable) },
    { k: 'Giảm trừ bản thân (12 tháng)', v: fmtMoney(Number(gt.self || 0) * 12) },
    { k: `Giảm trừ người phụ thuộc (${r.npt_months ?? 0} tháng)`, v: fmtMoney(Number(gt.npt || 0) * Number(r.npt_months || 0)) },
    { k: 'Bảo hiểm bắt buộc được trừ', v: fmtMoney(r.insurance) },
    { k: 'Thu nhập tính thuế', v: fmtMoney(r.assessable) },
    { k: 'Thuế phải nộp cả năm', v: fmtMoney(r.tax_due) },
    { k: 'Thuế đã khấu trừ', v: hasAny('tax') ? fmtMoney(r.withheld) : '—' },
    { k: 'Chênh lệch', v: hasAny('tax') ? diff : '—', strong: true }
  ];
});

async function loadIncome() {
  incomeLoading.value = true;
  incomeError.value = null;
  incomeLocked.value = false;
  try {
    const res = await pr.get(`/my/income?year=${incomeYear.value}`);
    income.value = res;
    incomeYears.value = Array.isArray(res?.years) ? res.years : [];
  } catch (e) {
    if (needsReauth(e)) incomeLocked.value = true;
    else incomeError.value = errInfo(e);
    income.value = null;
  } finally {
    incomeLoading.value = false;
  }
}

watch(incomeYear, loadIncome);
watch(() => store.tick, loadIncome);
onMounted(() => Promise.all([loadIncome(), props.initialSlipId ? openSlip(props.initialSlipId) : null]));
</script>

<style scoped>
.cell-primary { font-weight: 600; color: var(--ink); }
.chip-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.income-card { margin-top: 18px; }
.card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 14px; flex-wrap: wrap; }
.sec-h { font-size: 15.5px; font-weight: 700; margin: 0; }
.year-sel { width: 140px; }
.est { margin: 4px 0 16px; padding: 12px 14px; border: 1px solid var(--border); border-radius: var(--r-sm); }
.est-list { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px 16px; margin: 10px 0; font-size: 13.5px; }
.est-list dt { color: var(--ink-soft); }
.est-list dd { margin: 0; text-align: right; color: var(--ink); font-weight: 600; }
.est-list dd.strong { font-weight: 800; }
.warn-text { color: var(--warn); font-size: 13px; margin: 6px 0 0; }
.sum-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px 18px; }
.sum-item { display: flex; flex-direction: column; gap: 3px; padding: 10px 12px; border-radius: var(--r-sm); background: var(--surface-2); border: 1px solid var(--border); }
.meta-k { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-faint); }
.sum-v { font-size: 16px; font-weight: 700; color: var(--ink); }
.mini-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.mini-table th { text-align: left; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--ink-soft); padding: 8px 10px; border-bottom: 1px solid var(--border-strong); white-space: nowrap; }
.mini-table td { padding: 8px 10px; border-bottom: 1px solid var(--border); color: var(--ink); white-space: nowrap; }
.mini-table .num { text-align: right; font-variant-numeric: tabular-nums; }
.mini-table tfoot td { font-weight: 700; border-top: 1px solid var(--border-strong); border-bottom: none; }
.mini-table tr.clickable { cursor: pointer; }
.mini-table tr.clickable:hover > td, .mini-table tr.clickable:focus-visible > td { background: var(--row-hover); }
.mini-table tr.clickable:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.drawer-h { font-size: 17px; font-weight: 700; margin: 0; }
.sec-kicker { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-faint); margin-bottom: 6px; }
.note-box { padding: 10px 12px; border-radius: var(--r-sm); background: var(--surface-2); border: 1px solid var(--border); font-size: 13.5px; color: var(--ink); margin-bottom: 16px; }
.inq { margin-top: 6px; }
.inq-msg { padding: 9px 12px; border-radius: var(--r-sm); background: var(--surface-2); border: 1px solid var(--border); margin-bottom: 8px; font-size: 13.5px; }
.inq-msg.mine { background: var(--accent-soft); border-color: transparent; }
.inq-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12.5px; color: var(--ink); }
.inq-body { margin-top: 3px; color: var(--ink); white-space: pre-wrap; overflow-wrap: anywhere; }
.flow-msg { margin: 0; color: var(--ink-soft); font-size: 13.5px; line-height: 1.55; }
.mask-bar { display: flex; justify-content: flex-end; margin-bottom: 8px; }
@media (max-width: 560px) {
  .year-sel { width: 100%; }
}
/* Màn hẹp: mỗi kỳ lương thành một thẻ, không phải cuộn ngang. */
@media (max-width: 768px) {
  .mini-table thead { display: none; }
  .mini-table, .mini-table tbody, .mini-table tfoot, .mini-table tr, .mini-table td { display: block; width: 100%; }
  .mini-table tr { border: 1px solid var(--border); border-radius: var(--r-sm); margin-bottom: 8px; padding: 4px 0; }
  .mini-table td { border: none; padding: 3px 10px; white-space: normal; text-align: left; }
  .mini-table td[data-label] { display: flex; justify-content: space-between; gap: 12px; }
  .mini-table td[data-label]::before { content: attr(data-label); color: var(--ink-soft); }
}
</style>

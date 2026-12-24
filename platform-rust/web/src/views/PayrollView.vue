<template>
  <div>
    <PageHeader
      title="Tiền lương &amp; Phụ cấp"
      subtitle="Kỳ lương, phiếu lương cá nhân, ứng lương và quyết toán thuế — hiển thị đúng theo quyền được cấp"
      badge="payroll"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="store.periodsLoading || store.slipsLoading" @click="reloadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile v-for="t in tiles" :key="t.label" :label="t.label" :value="t.value" :icon="t.icon" :tone="t.tone" :hint="t.hint" />
    </div>

    <div v-if="perms.wildcardOnly" class="info-banner" role="note">
      <AppIcon name="shield" :size="16" />
      <span>
        Tài khoản quản trị không tự động xem được bảng lương của Ban. Chỉ người được cấp quyền lập, duyệt hoặc xem toàn bộ bảng lương
        mới thấy các mục quản lý; bạn vẫn xem được phiếu lương của chính mình.
      </span>
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục tiền lương" />

    <PeriodsTab v-if="activeTab === 'periods'" :initial-period-id="initialPeriodId" />
    <MySlipsTab v-else-if="activeTab === 'slips'" :initial-slip-id="initialSlipId" />
    <AdvancesTab v-else-if="activeTab === 'advances'" :initial-scope="initialScope" />
    <TaxTab v-else-if="activeTab === 'tax'" :initial-year="initialYear" />
    <ConfigTab v-else-if="activeTab === 'config'" />
    <InquiriesTab v-else-if="activeTab === 'inquiries'" :initial-id="initialInquiryId" />
  </div>
</template>

<script setup>
import { computed, onMounted, provide, ref } from 'vue';
import { useRoute } from 'vue-router';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import StatTile from '@/components/ui/StatTile.vue';
import SubNav from '@/components/ui/SubNav.vue';
import AdvancesTab from './payroll/AdvancesTab.vue';
import ConfigTab from './payroll/ConfigTab.vue';
import InquiriesTab from './payroll/InquiriesTab.vue';
import MySlipsTab from './payroll/MySlipsTab.vue';
import PeriodsTab from './payroll/PeriodsTab.vue';
import TaxTab from './payroll/TaxTab.vue';
import { PAYROLL_STORE, createPayrollStore, usePayroll } from './payroll/payrollApi';
import { monthLabel } from './payroll/payrollUtil';

const route = useRoute();
const pr = usePayroll();
const perms = pr.perms;
const store = createPayrollStore(pr);
provide(PAYROLL_STORE, store);

const navTabs = computed(() => {
  const tabs = [];
  if (perms.value.read) tabs.push({ key: 'periods', label: 'Kỳ lương', count: pendingCount.value });
  tabs.push({ key: 'slips', label: 'Phiếu lương của tôi', count: unconfirmedCount.value });
  tabs.push({ key: 'advances', label: 'Ứng lương' });
  if (perms.value.manage) tabs.push({ key: 'inquiries', label: 'Thắc mắc' });
  if (perms.value.read) tabs.push({ key: 'tax', label: 'Quyết toán thuế' });
  if (perms.value.read) tabs.push({ key: 'config', label: 'Cấu hình' });
  return tabs;
});

// Liên kết sâu từ thông báo của hệ thống: /payroll?tab=advances&scope=pending, ?tab=tax, ?tab=inquiries&open=<id>, ?period=<id>, ?slip=<id>.
const TAB_ALIAS = { income: 'slips', templates: 'config' };
function intParam(v) {
  const n = Number.parseInt(String(v ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}
const initialPeriodId = intParam(route.query.period);
const initialSlipId = intParam(route.query.slip);
const initialInquiryId = intParam(route.query.open);
const initialYear = intParam(route.query.year);
const initialScope = typeof route.query.scope === 'string' ? route.query.scope : '';

function pickInitialTab() {
  let want = typeof route.query.tab === 'string' ? route.query.tab : '';
  want = TAB_ALIAS[want] || want;
  if (!want && initialPeriodId) want = 'periods';
  if (!want && initialSlipId) want = 'slips';
  const allowed = ['slips', 'advances', ...(perms.value.read ? ['periods', 'tax', 'config'] : []), ...(perms.value.manage ? ['inquiries'] : [])];
  if (allowed.includes(want)) return want;
  return perms.value.read ? 'periods' : 'slips';
}
const activeTab = ref(pickInitialTab());

// Ô thống kê: chỉ là SỐ ĐẾM từ dữ liệu thật; chưa tải được thì hiện "—" (không coi là 0).
const curYear = new Date().getFullYear();
const count = (list, fn) => (Array.isArray(list) ? list.filter(fn).length : '—');
const pendingCount = computed(() => (Array.isArray(store.periods) ? store.periods.filter((p) => p.status === 'pending').length : null));
const unconfirmedCount = computed(() => (Array.isArray(store.slips) ? store.slips.filter((s) => !s.confirmed_at).length : null));

const tiles = computed(() => {
  const slips = store.slips;
  const myUnconfirmed = { label: 'Phiếu của tôi chưa xác nhận', value: count(slips, (s) => !s.confirmed_at), icon: 'file', tone: 'info', hint: 'Mở phiếu để xem và xác nhận' };
  if (perms.value.read) {
    const ps = store.periods;
    return [
      { label: `Kỳ lương năm ${curYear}`, value: count(ps, (p) => Number(p.year) === curYear), icon: 'banknote', tone: 'accent', hint: Array.isArray(ps) ? `Tổng cộng ${ps.length} kỳ đã lập` : 'Theo danh sách kỳ lương' },
      { label: 'Chờ duyệt', value: count(ps, (p) => p.status === 'pending'), icon: 'clock', tone: 'warn', hint: 'Bảng lương đã trình' },
      { label: 'Đã duyệt, chưa gửi phiếu', value: count(ps, (p) => p.status === 'approved'), icon: 'send', tone: 'ok', hint: 'Sẵn sàng gửi phiếu lương' },
      myUnconfirmed
    ];
  }
  const latest = Array.isArray(slips) && slips.length ? monthLabel(slips[0]) : '—';
  return [
    { label: 'Phiếu lương đã nhận', value: count(slips, () => true), icon: 'banknote', tone: 'accent', hint: 'Các kỳ đã gửi phiếu' },
    myUnconfirmed,
    { label: 'Kỳ gần nhất', value: latest, icon: 'calendar', tone: 'ok', hint: 'Tháng/năm của phiếu mới nhất' },
    { label: 'Thắc mắc đang mở', value: count(slips, (s) => s.inquiry_status === 'open' || s.inquiry_status === 'answered'), icon: 'comment', tone: 'warn', hint: 'Theo phiếu lương của tôi' }
  ];
});

async function reloadAll() {
  store.tick += 1; // các tab theo dõi `tick` để tải lại dữ liệu riêng của mình
  await store.reloadAll();
}

onMounted(() => store.reloadAll());
</script>

<style scoped>
.stat-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 18px;
}
@media (max-width: 1023px) {
  .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 560px) {
  .stat-grid { grid-template-columns: 1fr; }
}
</style>

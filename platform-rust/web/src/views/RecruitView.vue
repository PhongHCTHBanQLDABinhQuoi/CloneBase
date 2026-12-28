<template>
  <div>
    <PageHeader
      title="Tuyển dụng nhân sự"
      subtitle="Đợt tuyển dụng, hồ sơ ứng viên, lịch kiểm tra – phỏng vấn, chấm điểm và kết quả xét chọn"
      badge="recruit"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="rc.baseLoading" @click="reload">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton v-if="rc.perms.admin" @click="openCreate">
          <AppIcon name="plus" :size="16" />
          <span>Lập đợt tuyển dụng</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="rc-stat-grid">
      <StatTile label="Đợt đang triển khai" :value="stats.active" icon="briefcase" tone="accent" clickable :hint="`${rc.allCampaigns.length} đợt trong phạm vi được xem`" @click="jumpStat('active')" />
      <StatTile label="Phiếu chờ tôi chấm" :value="rc.counts.sheets || 0" icon="pen" tone="warn" clickable hint="Theo lịch được phân công" @click="jumpStat('scoring')" />
      <StatTile label="Đề nghị chờ duyệt" :value="rc.counts.requests || 0" icon="fileText" tone="info" clickable hint="Từ các phòng đề xuất" @click="jumpStat('requests')" />
      <StatTile label="Kế hoạch chờ duyệt" :value="rc.counts.plans || 0" icon="table" tone="ok" clickable hint="Chờ lãnh đạo phê duyệt" @click="jumpStat('plans')" />
    </div>

    <!-- Lỗi nền: không tải được meta / danh sách đợt -->
    <EmptyState
      v-if="rc.baseForbidden || noAccess"
      icon="shield"
      title="Bạn không đủ quyền xem phân hệ Tuyển dụng"
      description="Phân hệ chỉ mở cho người có quyền xem tuyển dụng, lãnh đạo Ban và thành viên hội đồng của đợt. Liên hệ Phòng Hành chính – Tổng hợp nếu cần được cấp quyền."
    >
      <template #action>
        <BaseButton variant="secondary" size="sm" @click="reload">Thử lại</BaseButton>
      </template>
    </EmptyState>

    <template v-else>
      <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục tuyển dụng" />

      <!-- Tab: Đợt tuyển dụng -->
      <template v-if="activeTab === 'campaigns'">
        <FilterBar v-model="search" placeholder="Tìm theo tên đợt, số hiệu...">
          <NSelect v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc theo trạng thái đợt" class="rc-filter-sel" />
          <NSelect v-model:value="yearFilter" :options="yearOptions" aria-label="Lọc theo năm" class="rc-year-sel" />
        </FilterBar>

        <div v-if="listError" class="error-banner" role="alert">
          <span><strong>Không tải được danh sách đợt tuyển dụng:</strong> {{ listError }}</span>
          <BaseButton variant="secondary" size="sm" @click="reload">Thử lại</BaseButton>
        </div>

        <SkeletonBlock v-else-if="rc.baseLoading || listLoading" :count="4" :height="60" />

        <EmptyState
          v-else-if="!rows.length"
          icon="briefcase"
          :title="hasFilter ? 'Không có đợt tuyển dụng phù hợp bộ lọc' : 'Chưa có đợt tuyển dụng nào'"
          :description="rc.perms.admin ? 'Lập đợt tuyển dụng mới hoặc đổi điều kiện lọc.' : 'Danh sách hiển thị các đợt bạn được xem hoặc tham gia hội đồng.'"
        >
          <template #action>
            <div class="rc-chips" style="justify-content: center">
              <BaseButton v-if="hasFilter" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
              <BaseButton v-if="rc.perms.admin" size="sm" @click="openCreate">
                <AppIcon name="plus" :size="15" />
                <span>Lập đợt tuyển dụng</span>
              </BaseButton>
            </div>
          </template>
        </EmptyState>

        <DataTable
          v-else
          :columns="columns"
          :rows="rows"
          :selected-key="rc.ui.campaignDrawer ? rc.selectedId : null"
          @row-click="(row) => rc.openCampaign(row.id)"
        >
          <template #cell-title="{ row }">
            <div class="rc-cell-primary">{{ row.title }}</div>
            <div class="faint rc-cell-sub">{{ row.code || '—' }} · {{ rc.labels.methods[row.method] || row.method }} · Năm {{ row.year }}</div>
          </template>
          <template #cell-apply_from="{ row }">
            <span class="tabular">{{ applySpan(row) || '—' }}</span>
          </template>
          <template #cell-quota="{ row }">
            <span class="tabular"><strong>{{ row.quota ?? 0 }}</strong> / {{ row.position_count ?? 0 }} vị trí</span>
          </template>
          <template #cell-candidate_count="{ row }">
            <span class="tabular"><strong>{{ row.candidate_count ?? 0 }}</strong></span>
            <div v-if="row.passed_count" class="faint rc-cell-sub tabular">{{ row.passed_count }} trúng tuyển</div>
          </template>
          <template #cell-status="{ row }">
            <div class="rc-chips">
              <StatusChip :tone="CAMPAIGN_TONE[row.status] || 'todo'">{{ rc.labels.status[row.status] || row.status }}</StatusChip>
              <StatusChip v-if="row.my_role" tone="accent">{{ rc.labels.roles[row.my_role] || 'Hội đồng' }}</StatusChip>
            </div>
          </template>
        </DataTable>
      </template>

      <RecruitPlansTab v-else-if="activeTab === 'plans'" />
      <RecruitRequestsTab v-else-if="activeTab === 'requests'" />
      <RecruitSettingsTab v-else-if="activeTab === 'settings'" />
      <RecruitCandidatesTab v-else-if="activeTab === 'candidates'" />
      <RecruitSchedulesTab v-else-if="activeTab === 'schedules'" />
      <RecruitScoringTab v-else-if="activeTab === 'scoring'" />
      <RecruitReportsTab v-else-if="activeTab === 'reports'" />
    </template>

    <RecruitCampaignDrawer />
    <RecruitCandidateDrawer />
    <RecruitCampaignForm />
    <RecruitPositionForm />
    <RecruitCouncilForm />
    <RecruitCandidateForm />
    <RecruitScheduleForm />
    <RecruitScoreSheet />
    <RecruitConfirm />
    <p v-if="rc.meta?.legal_basis" class="rc-hint" style="margin-top: 20px; border-top: 1px solid var(--border); padding-top: 10px">
      Căn cứ pháp lý: {{ rc.meta.legal_basis }}
    </p>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import { useRoute } from 'vue-router';
import FilterBar from '@/components/ui/FilterBar.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';
import RecruitCampaignDrawer from './recruit/RecruitCampaignDrawer.vue';
import RecruitCampaignForm from './recruit/RecruitCampaignForm.vue';
import RecruitCandidateDrawer from './recruit/RecruitCandidateDrawer.vue';
import RecruitCandidateForm from './recruit/RecruitCandidateForm.vue';
import RecruitCandidatesTab from './recruit/RecruitCandidatesTab.vue';
import RecruitConfirm from './recruit/RecruitConfirm.vue';
import RecruitCouncilForm from './recruit/RecruitCouncilForm.vue';
import RecruitPositionForm from './recruit/RecruitPositionForm.vue';
import RecruitPlansTab from './recruit/RecruitPlansTab.vue';
import RecruitRequestsTab from './recruit/RecruitRequestsTab.vue';
import RecruitSettingsTab from './recruit/RecruitSettingsTab.vue';
import RecruitReportsTab from './recruit/RecruitReportsTab.vue';
import RecruitSchedulesTab from './recruit/RecruitSchedulesTab.vue';
import RecruitScheduleForm from './recruit/RecruitScheduleForm.vue';
import RecruitScoreSheet from './recruit/RecruitScoreSheet.vue';
import RecruitScoringTab from './recruit/RecruitScoringTab.vue';
import { CAMPAIGN_TONE, applySpan, errText, optionsOf } from './recruit/recruitShared';
import { RECRUIT_KEY, createRecruit } from './recruit/useRecruit';
import './recruit/recruit.css';

const rc = createRecruit();
provide(RECRUIT_KEY, rc);

const route = useRoute();
const activeTab = ref('campaigns');
// Liên kết sâu ?tab=… (vd thông báo trả lại phiếu chấm → /recruit/scoring → ?tab=scoring): áp khi tab đã có trên thanh.
let wantedTab = typeof route.query.tab === 'string' ? route.query.tab : '';
// Chuyển hướng /recruit/campaigns/{id} → ?tab=campaigns&id={id}: mở đúng đợt chứ không chỉ đúng tab.
let wantedId = Number(route.query.id) || 0;
const search = ref('');
const statusFilter = ref('all');
const yearFilter = ref(0);

// Lọc phía máy chủ (GET /api/recruit/campaigns?status=&year=&q=); không lọc thì dùng danh sách đầy đủ đã tải.
const filtered = ref([]);
const listLoading = ref(false);
const rowsError = ref('');
let searchTimer = null;
let listSeq = 0;

const listError = computed(() => (rc.baseError && !rc.baseForbidden ? rc.baseError : rowsError.value));
const hasFilter = computed(() => !!search.value.trim() || statusFilter.value !== 'all' || !!yearFilter.value);
const rows = computed(() => (hasFilter.value ? filtered.value : rc.allCampaigns));

const noAccess = computed(() => {
  if (!rc.meta) return false;
  return !rc.perms.view && !rc.perms.admin && !rc.perms.request && !rc.perms.leader && !(rc.meta.council_campaign_ids || []).length && !rc.allCampaigns.length;
});
const isCouncil = computed(() => (rc.meta?.council_campaign_ids || []).length > 0 || (rc.counts.sheets || 0) > 0);

const stats = computed(() => {
  const list = rc.allCampaigns;
  const sum = (arr, k) => arr.reduce((s, c) => s + (Number(c[k]) || 0), 0);
  return {
    active: list.filter((c) => ['open', 'in_progress', 'finalized'].includes(c.status)).length,
    quota: sum(list.filter((c) => c.status !== 'cancelled'), 'quota'),
    candidates: sum(list, 'candidate_count'),
    passed: sum(list, 'passed_count')
  };
});

function jumpStat(target) {
  if (target === 'active') {
    activeTab.value = 'campaigns';
  } else if (target === 'scoring' && isCouncil.value) {
    activeTab.value = 'scoring';
  } else if (target === 'requests' && (rc.perms.view || rc.perms.request || rc.perms.leader)) {
    activeTab.value = 'requests';
  } else if (target === 'plans' && rc.perms.view) {
    activeTab.value = 'plans';
  }
}

const navTabs = computed(() => [
  { key: 'campaigns', label: 'Đợt tuyển dụng', count: rc.allCampaigns.length || null },
  ...(rc.perms.view ? [{ key: 'plans', label: 'Kế hoạch năm', count: rc.counts.plans || null }] : []),
  ...(rc.perms.view || rc.perms.request || rc.perms.leader ? [{ key: 'requests', label: 'Đề nghị tuyển', count: rc.counts.requests || null }] : []),
  { key: 'candidates', label: 'Ứng viên' },
  { key: 'schedules', label: 'Lịch kiểm tra, phỏng vấn' },
  ...(isCouncil.value ? [{ key: 'scoring', label: 'Phiếu chấm của tôi', count: rc.counts.sheets || null }] : []),
  ...(rc.perms.view ? [{ key: 'reports', label: 'Báo cáo' }] : []),
  ...(rc.perms.admin ? [{ key: 'settings', label: 'Cấu hình' }] : [])
]);

const statusOptions = computed(() => [{ label: 'Mọi trạng thái', value: 'all' }, ...optionsOf(rc.labels.status)]);
const yearOptions = computed(() => {
  const years = [...new Set(rc.allCampaigns.map((c) => Number(c.year)).filter(Boolean))].sort((a, b) => b - a);
  return [{ label: 'Mọi năm', value: 0 }, ...years.map((y) => ({ label: `Năm ${y}`, value: y }))];
});

const columns = [
  { key: 'title', label: 'Đợt tuyển dụng' },
  { key: 'apply_from', label: 'Nhận hồ sơ', width: '210px' },
  { key: 'quota', label: 'Chỉ tiêu', align: 'right', width: '130px' },
  { key: 'candidate_count', label: 'Hồ sơ', align: 'right', width: '110px' },
  { key: 'status', label: 'Trạng thái', width: '230px' }
];

async function loadRows() {
  rowsError.value = '';
  if (!hasFilter.value) {
    listLoading.value = false;
    return;
  }
  const seq = ++listSeq;
  listLoading.value = true;
  const qs = new URLSearchParams();
  if (statusFilter.value !== 'all') qs.set('status', statusFilter.value);
  if (yearFilter.value) qs.set('year', String(yearFilter.value));
  if (search.value.trim()) qs.set('q', search.value.trim());
  try {
    const list = await rc.get(`/api/recruit/campaigns?${qs.toString()}`);
    if (seq !== listSeq) return;
    filtered.value = Array.isArray(list) ? list : [];
  } catch (e) {
    if (seq !== listSeq) return;
    filtered.value = [];
    rowsError.value = errText(e, 'Lỗi kết nối máy chủ');
  } finally {
    if (seq === listSeq) listLoading.value = false;
  }
}

function resetFilters() {
  search.value = '';
  statusFilter.value = 'all';
  yearFilter.value = 0;
}
function openCreate() {
  rc.ui.campaignForm.campaign = null;
  rc.ui.campaignForm.open = true;
}
async function reload() {
  await rc.reloadAll();
}
/** Mở hộp chi tiết đợt theo ?id= (chỉ ở tab Đợt tuyển dụng; các tab khác không nhận id đợt). */
function openWantedCampaign() {
  if (!wantedId || activeTab.value !== 'campaigns') return;
  const id = wantedId;
  wantedId = 0;
  if (rc.ui.campaignDrawer && rc.selectedId === id) return;
  rc.openCampaign(id);
}

watch([statusFilter, yearFilter], loadRows);
watch(search, () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadRows, 300);
});
watch(() => rc.version, loadRows);
watch(activeTab, (tab) => {
  if (tab === 'candidates' || tab === 'schedules') rc.ensureSelected();
});
// Liên kết từ thông báo: ?tab=&id= (đợt) và ?candidate= (hồ sơ ứng viên), kể cả khi đang đứng sẵn ở trang này.
// So theo giá trị (chuỗi): đổi ?sec= của ngăn đợt không được kéo người dùng về tab cũ.
watch(() => [route.query.tab, route.query.id, route.query.candidate].join('|'), () => {
  if (route.path !== '/recruit') return;
  const { tab, id, candidate } = route.query;
  if (navTabs.value.some((t) => t.key === tab)) activeTab.value = tab;
  wantedId = Number(id) || 0;
  openWantedCampaign();
  if (candidate) rc.openCandidate(candidate);
});
watch(navTabs, (tabs) => {
  if (wantedTab && tabs.some((t) => t.key === wantedTab)) {
    activeTab.value = wantedTab;
    wantedTab = '';
    openWantedCampaign();
    return;
  }
  if (!tabs.some((t) => t.key === activeTab.value)) activeTab.value = 'campaigns';
  openWantedCampaign();
}, { immediate: true });

onMounted(() => {
  rc.loadBase();
  if (route.query.candidate) rc.openCandidate(route.query.candidate);
});
onBeforeUnmount(() => clearTimeout(searchTimer));
</script>

<style scoped>
.rc-year-sel {
  width: 130px;
}
@media (max-width: 560px) {
  .rc-year-sel { width: 100%; }
}
</style>

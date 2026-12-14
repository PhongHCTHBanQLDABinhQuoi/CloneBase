<template>
  <div>
    <PageHeader
      title="Hồ sơ nhân sự"
      subtitle="Quản lý danh mục cán bộ, hợp đồng lao động, quá trình công tác và biến động nhân sự"
      badge="hrm"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton v-if="!auth.previewMode" variant="secondary" size="sm" @click="exportCsv">
          <AppIcon name="external" :size="15" />
          <span>Xuất CSV</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Tổng hồ sơ hiển thị" :value="rows.length" icon="users" tone="accent" hint="Theo quyền xem" />
      <StatTile label="Đang công tác" :value="activeCount" icon="userCheck" tone="ok" hint="Trạng thái làm việc" />
      <StatTile label="Phòng ban" :value="deptCount" icon="building" tone="info" hint="Đơn vị trực thuộc" />
      <StatTile label="Chế độ bảo vệ" :value="'RBAC 3 tầng'" icon="shield" tone="warn" hint="Máy chủ kiểm soát PII" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục nhân sự" />

    <template v-if="activeTab === 'reports'">
      <div v-if="loadError" class="error-banner" role="alert" style="margin-bottom: 16px">
        <span><strong>Không tải được báo cáo nhân sự:</strong> {{ loadError }}</span>
        <BaseButton variant="secondary" size="sm" @click="loadAll">Thử lại</BaseButton>
      </div>
      <SkeletonBlock v-else-if="loading" :count="2" :height="90" />
      <BaseCard v-else>
        <h3 class="sec-h">Báo cáo tổng hợp nhân sự</h3>
        <div class="kv-list">
          <div class="kv"><span class="kv-k">Tổng số cán bộ</span><span class="kv-v tabular">{{ reportData?.total ?? rows.length }}</span></div>
          <div class="kv"><span class="kv-k">Đang làm việc</span><span class="kv-v tabular">{{ reportData?.active ?? activeCount }}</span></div>
          <div class="kv"><span class="kv-k">Hợp đồng sắp hết hạn</span><span class="kv-v tabular">{{ reportData?.expiring_contracts ?? 0 }}</span></div>
        </div>
      </BaseCard>
    </template>

    <template v-else>
      <FilterBar v-model="search" placeholder="Tìm theo mã cán bộ, họ tên, phòng ban..." />

      <div v-if="loadError" class="error-banner" role="alert">
        <span><strong>Không tải được danh sách nhân sự:</strong> {{ loadError }}</span>
        <BaseButton variant="secondary" size="sm" @click="loadPeople">Thử lại</BaseButton>
      </div>

      <SkeletonBlock v-else-if="loading" :count="4" :height="58" />

      <EmptyState v-else-if="!filteredRows.length" icon="users" title="Không có hồ sơ nhân sự hiển thị" description="Chỉ hiển thị hồ sơ thuộc phạm vi quyền truy cập được backend cấp.">
        <template v-if="search" #action>
          <BaseButton variant="secondary" size="sm" @click="search = ''">Xóa tìm kiếm</BaseButton>
        </template>
      </EmptyState>

      <DataTable v-else :columns="columns" :rows="filteredRows" row-key="uid" :selected-key="detail?.uid ?? null" @row-click="openDetail">
        <template #cell-full_name="{ row }">
          <div class="cell-primary">{{ row.full_name || row.username || '—' }}</div>
          <div class="faint">{{ row.employee_code || `#${row.uid || row.id}` }} · {{ row.title || 'Chuyên viên' }}</div>
        </template>
        <template #cell-status="{ value }">
          <StatusChip :tone="value === 'active' ? 'done' : 'todo'">{{ value === 'active' ? 'Đang công tác' : (value || '—') }}</StatusChip>
        </template>
      </DataTable>
    </template>

    <DetailDrawer :open="drawerOpen" :title="detail?.full_name || 'Chi tiết hồ sơ'" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 17px; font-weight: 700; margin: 0">{{ detail?.full_name || 'Chi tiết hồ sơ' }}</h3>
          <div v-if="detail" class="faint" style="margin-top: 4px">{{ detail.department_name || '—' }} · {{ detail.title || '—' }}</div>
        </div>
      </template>

      <SubNav v-model="subTab" :tabs="subTabs" aria-label="Thẻ con hồ sơ" />

      <SkeletonBlock v-if="detailLoading" :count="3" :height="44" />
      <div v-else-if="subTab === 'info' && detail" class="kv-list">
        <div class="kv"><span class="kv-k">Mã nhân sự</span><span class="kv-v mono">{{ detail.employee_code || detail.uid || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Phòng ban</span><span class="kv-v">{{ detail.department_name || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Chức danh</span><span class="kv-v">{{ detail.title || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Trạng thái</span><span class="kv-v">{{ detail.status || 'active' }}</span></div>
        <div v-if="canViewSensitive && detail.cccd_masked" class="kv"><span class="kv-k">CCCD (đã che)</span><span class="kv-v mono">{{ detail.cccd_masked }}</span></div>
        <div v-if="canViewSensitive && detail.bhxh_no" class="kv"><span class="kv-k">Mã BHXH</span><span class="kv-v mono">{{ detail.bhxh_no }}</span></div>
      </div>
      <div v-else class="sub-list">
        <div v-for="(item, idx) in subRows" :key="idx" class="sub-row">
          <strong>{{ item.title || item.contract_no || item.name || 'Bản ghi' }}</strong>
          <div class="faint">{{ item.period || item.effective_date || item.note || '—' }}</div>
        </div>
        <EmptyState v-if="!subRows.length" icon="inbox" title="Chưa có dữ liệu mục này" description="Dữ liệu chi tiết chỉ hiển thị theo thẩm quyền hồ sơ." />
      </div>
      <template #footer>
        <span class="faint">
          {{ canViewSensitive ? 'Đang xem theo quyền quản trị nhân sự' : 'Trường nhạy cảm (CCCD/BHXH/Lương) ẩn theo phân quyền 3 tầng từ máy chủ' }}
        </span>
      </template>
    </DetailDrawer>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';

const auth = useAuthStore();

const activeTab = ref('people');
const search = ref('');
const loading = ref(false);
const loadError = ref('');
const rows = ref([]);
const reportData = ref(null);

const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const subTab = ref('info');
const subRows = ref([]);

const navTabs = [
  { key: 'people', label: 'Danh sách nhân sự' },
  { key: 'reports', label: 'Báo cáo tổng hợp' }
];

const canViewSensitive = computed(() => !!(detail.value?.perm?.sensitive || detail.value?.perm?.manage || detail.value?.perm?.hr_sensitive));

const subTabs = computed(() => {
  const base = [
    { key: 'info', label: 'Thông tin chung' },
    { key: 'work', label: 'Công tác' },
    { key: 'rewards', label: 'Khen thưởng' },
    { key: 'trainings', label: 'Đào tạo' }
  ];
  if (canViewSensitive.value) {
    base.splice(1, 0, { key: 'contracts', label: 'Hợp đồng' });
    base.splice(3, 0, { key: 'salary', label: 'Diễn biến lương' });
  }
  return base;
});

const columns = [
  { key: 'full_name', label: 'Cán bộ / Chức danh' },
  { key: 'department_name', label: 'Phòng ban' },
  { key: 'status', label: 'Trạng thái' }
];

const filteredRows = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) return rows.value;
  return rows.value.filter((p) => `${p.full_name || ''} ${p.employee_code || ''} ${p.department_name || ''}`.toLowerCase().includes(q));
});

const activeCount = computed(() => rows.value.filter((p) => (p.status || 'active') === 'active').length);
const deptCount = computed(() => new Set(rows.value.map((p) => p.department_name).filter(Boolean)).size);

function exportCsv() {
  window.open('/api/hrm/export', '_blank', 'noopener');
}

function loadSample() {
  rows.value = [
    { uid: 1, employee_code: 'CB-M01', full_name: 'Hồ sơ mẫu A (phi-PII)', department_name: 'Phòng HC-TH', title: 'Chuyên viên', status: 'active' },
    { uid: 2, employee_code: 'CB-M02', full_name: 'Hồ sơ mẫu B (phi-PII)', department_name: 'Phòng KT-DA', title: 'Kỹ sư dự án', status: 'active' }
  ];
  reportData.value = { total: 2, active: 2, expiring_contracts: 0 };
}

async function loadPeople() {
  loadError.value = '';
  loading.value = true;
  if (auth.previewMode) { loadSample(); loading.value = false; return; }
  try {
    const res = await api.get('/api/hrm/people');
    rows.value = Array.isArray(res) ? res : (res?.people || res?.items || []);
  } catch (e) {
    loadError.value = e?.message || 'Không tải được hồ sơ nhân sự';
    rows.value = [];
  } finally {
    loading.value = false;
  }
}

async function loadAll() {
  if (auth.previewMode) { loadSample(); return; }
  api.get('/api/hrm/reports').then((r) => { reportData.value = r; }).catch(() => {});
  await loadPeople();
}

async function openDetail(row) {
  drawerOpen.value = true;
  subTab.value = 'info';
  if (auth.previewMode) { detail.value = row; subRows.value = []; return; }
  detailLoading.value = true;
  try {
    const uid = row.uid || row.id;
    const res = await api.get(`/api/hrm/people/${uid}`);
    if (res?.user) {
      detail.value = {
        ...res.user,
        ...(res.profile || {}),
        perm: res.perm,
        contracts: res.contracts || [],
        work: res.work || [],
        salary: res.salary || [],
        rewards: res.rewards || [],
        trainings: res.trainings || []
      };
    } else {
      detail.value = res;
    }
  } catch {
    detail.value = row;
  } finally {
    detailLoading.value = false;
  }
}

watch(subTab, async (tab) => {
  if (!detail.value || tab === 'info') { subRows.value = []; return; }
  if (auth.previewMode) {
    subRows.value = [{ title: `Dữ liệu thẻ "${tab}" mẫu (phi-PII)`, effective_date: '2026-12-01' }];
    return;
  }
  const uid = detail.value.uid || detail.value.id;
  try {
    const res = await api.get(`/api/hrm/people/${uid}/${tab}`);
    subRows.value = Array.isArray(res) ? res : (res?.items || []);
  } catch {
    subRows.value = [];
  }
});

onMounted(loadAll);
</script>

<style scoped>
.stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
.sec-h { font-size: 15.5px; font-weight: 700; margin-bottom: 12px; }
.cell-primary { font-weight: 600; color: var(--ink); }
.kv-list { display: flex; flex-direction: column; }
.kv { display: flex; gap: 14px; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.kv-k { width: 126px; flex-shrink: 0; color: var(--ink-faint); font-weight: 500; }
.kv-v { flex: 1; color: var(--ink); }
.sub-list { display: flex; flex-direction: column; gap: 8px; }
.sub-row { padding: 10px 12px; border-radius: var(--r-sm); background: var(--surface-2); border: 1px solid var(--border); }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } }
</style>

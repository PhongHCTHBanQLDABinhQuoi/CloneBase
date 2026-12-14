<template>
  <div>
    <PageHeader
      title="Quản trị hệ thống"
      subtitle="Giám sát tài khoản người dùng nền tảng, ma trận phân quyền RBAC và trạng thái máy chủ Axum Rust"
      badge="admin"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Tài khoản hiển thị" :value="users.length" icon="users" tone="accent" hint="/api/_platform/users" />
      <StatTile label="Đang hoạt động" :value="activeUserCount" icon="userCheck" tone="ok" hint="Trạng thái active" />
      <StatTile label="Cổng Rust Axum" :value="healthOk ? 'Trực tuyến' : 'Kiểm tra'" icon="shield" :tone="healthOk ? 'ok' : 'warn'" hint="/health" />
      <StatTile label="Kiểm soát quyền" :value="'RBAC + Scope'" icon="settings" tone="info" hint="Backend quyết định" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục quản trị" />

    <template v-if="activeTab === 'health'">
      <SkeletonBlock v-if="loading" :count="2" :height="90" />
      <BaseCard v-else>
        <div class="card-top">
          <div>
            <h3 class="sec-h">Trạng thái dịch vụ nền tảng</h3>
            <p class="faint" style="margin: 2px 0 0">Kiểm tra kết nối trực tiếp từ cổng Rust (`/health`)</p>
          </div>
          <StatusChip :tone="healthOk ? 'done' : 'warn'">{{ healthOk ? 'Hoạt động bình thường' : 'Chưa xác nhận' }}</StatusChip>
        </div>
        <div class="kv-list">
          <div class="kv"><span class="kv-k">Dịch vụ</span><span class="kv-v">platform-web (Axum + SQLite WAL)</span></div>
          <div class="kv"><span class="kv-k">Giao diện SPA</span><span class="kv-v">Vue 3 + Naive UI (MIT) tại `/ui/`</span></div>
          <div class="kv"><span class="kv-k">Chi tiết /health</span><span class="kv-v mono">{{ healthText }}</span></div>
        </div>
      </BaseCard>
    </template>

    <template v-else>
      <FilterBar v-model="search" placeholder="Tìm tài khoản, tên hiển thị...">
        <NSelect v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc trạng thái" class="filter-sel" />
      </FilterBar>

      <div v-if="loadError" class="error-banner" role="alert">
        <span><strong>Không tải được danh sách tài khoản:</strong> {{ loadError }}</span>
        <BaseButton variant="secondary" size="sm" @click="loadAll">Thử lại</BaseButton>
      </div>

      <SkeletonBlock v-else-if="loading" :count="4" :height="58" />

      <EmptyState
        v-else-if="!filteredUsers.length"
        icon="users"
        title="Không có tài khoản hiển thị"
        description="Danh sách chỉ hiển thị khi tài khoản có quyền admin.users.view."
      />

      <DataTable v-else :columns="columns" :rows="filteredUsers" :selected-key="detail?.id ?? null" @row-click="openDetail">
        <template #cell-full_name="{ row }">
          <div class="cell-primary">{{ row.full_name || row.username }}</div>
          <div class="faint cell-sub mono">@{{ row.username }}</div>
        </template>
        <template #cell-is_active="{ row }">
          <StatusChip :tone="isActive(row) ? 'done' : 'cancelled'">{{ isActive(row) ? 'Hoạt động' : 'Tạm khóa' }}</StatusChip>
        </template>
      </DataTable>
    </template>

    <DetailDrawer :open="drawerOpen" :title="detail?.full_name || 'Chi tiết tài khoản'" @close="drawerOpen = false">
      <div v-if="detail" class="kv-list">
        <div class="kv"><span class="kv-k">Tên hiển thị</span><span class="kv-v">{{ detail.full_name || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Tên đăng nhập</span><span class="kv-v mono">@{{ detail.username }}</span></div>
        <div class="kv"><span class="kv-k">Trạng thái</span><span class="kv-v">{{ isActive(detail) ? 'Đang hoạt động' : 'Đã khóa' }}</span></div>
      </div>
      <template #footer>
        <span class="faint">Thay đổi vai trò / khóa tài khoản quản lý tại phân hệ Admin lõi</span>
      </template>
    </DetailDrawer>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NSelect } from 'naive-ui';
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
const activeTab = ref('users');
const search = ref('');
const statusFilter = ref('all');
const loading = ref(false);
const loadError = ref('');
const users = ref([]);
const healthOk = ref(false);
const healthText = ref('Chưa kiểm tra');
const drawerOpen = ref(false);
const detail = ref(null);

const navTabs = [
  { key: 'users', label: 'Tài khoản nền tảng' },
  { key: 'health', label: 'Trạng thái dịch vụ' }
];
const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Đang hoạt động', value: 'active' },
  { label: 'Tạm khóa', value: 'locked' }
];
const columns = [
  { key: 'full_name', label: 'Tên hiển thị / Tài khoản' },
  { key: 'is_active', label: 'Trạng thái' }
];

function isActive(u) {
  return u.is_active === 1 || u.is_active === true || u.status === 'active';
}

const activeUserCount = computed(() => users.value.filter(isActive).length);
const filteredUsers = computed(() => {
  const q = search.value.trim().toLowerCase();
  return users.value.filter((u) => {
    if (statusFilter.value === 'active' && !isActive(u)) return false;
    if (statusFilter.value === 'locked' && isActive(u)) return false;
    return !q || `${u.full_name || ''} ${u.username || ''}`.toLowerCase().includes(q);
  });
});

function loadSample() {
  users.value = [
    { id: 1, username: 'admin_sample', full_name: 'Tài khoản mẫu quản trị (phi-PII)', is_active: 1 },
    { id: 2, username: 'staff_sample', full_name: 'Cán bộ mẫu phòng KT-DA (phi-PII)', is_active: 1 }
  ];
  healthOk.value = true;
  healthText.value = 'OK (chế độ xem mẫu)';
}

async function loadAll() {
  loadError.value = '';
  loading.value = true;
  if (auth.previewMode) { loadSample(); loading.value = false; return; }
  try {
    const [uRes, hRes] = await Promise.allSettled([
      api.get('/api/_platform/users'),
      api.get('/health')
    ]);
    if (uRes.status === 'fulfilled') {
      users.value = Array.isArray(uRes.value) ? uRes.value : (uRes.value?.users || uRes.value?.items || []);
    } else {
      loadError.value = uRes.reason?.message || 'Cần quyền admin.users.view để xem danh sách tài khoản';
      users.value = [];
    }
    if (hRes.status === 'fulfilled') {
      healthOk.value = true;
      healthText.value = typeof hRes.value === 'string' ? hRes.value : JSON.stringify(hRes.value);
    }
  } finally {
    loading.value = false;
  }
}

function openDetail(row) { detail.value = row; drawerOpen.value = true; }
onMounted(loadAll);
</script>

<style scoped>
.stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
.filter-sel { width: 190px; }
.cell-primary { font-weight: 600; color: var(--ink); }
.cell-sub { margin-top: 2px; }
.card-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
.sec-h { font-size: 15.5px; font-weight: 700; margin: 0; }
.kv-list { display: flex; flex-direction: column; }
.kv { display: flex; gap: 14px; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.kv-k { width: 130px; flex-shrink: 0; color: var(--ink-faint); font-weight: 500; }
.kv-v { flex: 1; color: var(--ink); word-break: break-word; }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .filter-sel { width: 100%; } }
</style>

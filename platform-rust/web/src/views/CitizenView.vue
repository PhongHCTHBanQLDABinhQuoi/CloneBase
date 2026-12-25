<template>
  <div>
    <PageHeader
      title="Tiếp công dân – Đơn thư"
      subtitle="Sổ tiếp công dân, sổ đơn thư khiếu nại, tố cáo, kiến nghị, phản ánh; theo dõi thời hạn xử lý và lập văn bản"
      badge="citizen"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="reloadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <template v-if="meta?.perms?.can_receive">
          <BaseButton variant="secondary" size="sm" @click="startCreate('receptions')">
            <AppIcon name="plus" :size="15" />
            <span>Vào sổ tiếp công dân</span>
          </BaseButton>
          <BaseButton size="sm" @click="startCreate('petitions')">
            <AppIcon name="plus" :size="15" />
            <span>Vào sổ đơn</span>
          </BaseButton>
        </template>
      </template>
    </PageHeader>

    <SkeletonBlock v-if="loading && !meta" :count="4" :height="72" />

    <EmptyState
      v-else-if="forbidden"
      icon="shield"
      title="Bạn không đủ quyền truy cập phân hệ Tiếp công dân – Đơn thư"
      :description="forbidden"
    >
      <template #action>
        <BaseButton variant="secondary" size="sm" @click="reloadAll">Thử lại</BaseButton>
      </template>
    </EmptyState>

    <div v-else-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được dữ liệu phân hệ:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="reloadAll">Thử lại</BaseButton>
    </div>

    <template v-else-if="meta">
      <div v-if="noRole" class="info-banner" role="status">
        <AppIcon name="shield" :size="16" />
        <span>
          Tài khoản của bạn chưa được cấp quyền nghiệp vụ tiếp công dân, xử lý đơn thư nên chỉ thấy các bản ghi do chính bạn vào sổ hoặc được giao xử lý.
          Quyền quản trị hệ thống không tự bao gồm quyền xem dữ liệu công dân; liên hệ người quản lý công tác tiếp công dân nếu cần cấp quyền.
        </span>
      </div>

      <SubNav :model-value="activeTab" :tabs="navTabs" aria-label="Phân mục tiếp công dân, đơn thư" @update:model-value="setTab" />

      <OverviewTab v-if="activeTab === 'overview'" :meta="meta" :counts="counts" :mine="mine" :upcoming="upcoming" :error="overviewError" />
      <PetitionsTab v-else-if="activeTab === 'petitions'" ref="tabRef" :meta="meta" @changed="loadOverview" />
      <ReceptionsTab v-else-if="activeTab === 'receptions'" ref="tabRef" :meta="meta" @changed="loadOverview" @open-petition="openPetition" />
      <SchedulesTab v-else-if="activeTab === 'schedules'" ref="tabRef" :meta="meta" @changed="loadOverview" />
      <TemplatesTab v-else-if="activeTab === 'templates'" ref="tabRef" :meta="meta" />
      <ReportsTab v-else-if="activeTab === 'reports'" ref="tabRef" :meta="meta" />
      <SettingsTab v-else-if="activeTab === 'settings'" ref="tabRef" :meta="meta" @saved="loadMeta(true)" />
    </template>
  </div>
</template>

<script setup>
// Phân hệ Tiếp công dân – Đơn thư (`/api/citizen/*`).
// PII: trang chỉ hiển thị đúng giá trị API trả về (đã che theo quyền ở backend); không lưu cục bộ, không ghi console,
// không đưa dữ liệu công dân vào URL. Quyền thao tác lấy từ cờ API (`meta.perms`, `can`, `can_*`).
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { api } from '@/api/client';
import { citizenApi } from '@/api/citizen';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import SubNav from '@/components/ui/SubNav.vue';
import PetitionsTab from './citizen/PetitionsTab.vue';
import ReceptionsTab from './citizen/ReceptionsTab.vue';
import ReportsTab from './citizen/ReportsTab.vue';
import SchedulesTab from './citizen/SchedulesTab.vue';
import TemplatesTab from './citizen/TemplatesTab.vue';
import SettingsTab from './citizen/SettingsTab.vue';
import OverviewTab from './citizen/OverviewTab.vue';
import { qv, useCitizenQuery } from './citizen/query';

const router = useRouter();
const loading = ref(false);
const loadError = ref('');
const forbidden = ref('');
const overviewError = ref('');
const meta = ref(null);
const counts = ref({});
const mine = ref([]);
const upcoming = ref([]);
const tabRef = ref(null);

const { route, go } = useCitizenQuery();
const TAB_KEYS = ['overview', 'petitions', 'receptions', 'schedules', 'templates', 'reports', 'settings'];
const activeTab = computed(() => {
  const t = qv(route.query.tab);
  return TAB_KEYS.includes(t) ? t : 'overview';
});
function setTab(tab) {
  if (tab !== activeTab.value) go(tab);
}
// Liên kết dạng cũ: `?petition=123` (thông báo), `?tab=schedule`.
watch(() => [route.path, route.query.petition, route.query.tab], () => {
  if (route.path !== '/citizen') return;
  const petition = qv(route.query.petition);
  if (petition) router.replace({ path: '/citizen', query: { tab: 'petitions', id: petition } });
  else if (qv(route.query.tab) === 'schedule') router.replace({ path: '/citizen', query: { ...route.query, tab: 'schedules' } });
}, { immediate: true });

const hasCounts = computed(() => Object.keys(counts.value || {}).length > 0);
const noRole = computed(() => {
  const p = meta.value?.perms || {};
  return !p.see_all && !p.can_receive && !p.can_handle;
});

const navTabs = computed(() => {
  const open = hasCounts.value ? (Number(counts.value.new) || 0) + (Number(counts.value.processing) || 0) + (Number(counts.value.suspended) || 0) : null;
  const p = meta.value?.perms || {};
  const tabs = [
    { key: 'overview', label: 'Tổng quan' },
    { key: 'petitions', label: p.see_all ? 'Sổ đơn thư' : 'Đơn được giao', ...(open !== null ? { count: open } : {}) }
  ];
  if (p.see_all || p.can_receive) tabs.push({ key: 'receptions', label: 'Sổ tiếp công dân' });
  tabs.push({ key: 'schedules', label: 'Lịch tiếp công dân' });
  if (p.config || p.see_all || p.can_handle) tabs.push({ key: 'templates', label: 'Mẫu văn bản' });
  if (p.report) tabs.push({ key: 'reports', label: 'Báo cáo định kỳ' });
  if (p.config || p.see_all || p.can_handle) tabs.push({ key: 'settings', label: 'Cấu hình' });
  return tabs;
});

async function loadOverview() {
  overviewError.value = '';
  try {
    const res = await citizenApi.overview();
    counts.value = res?.counts && typeof res.counts === 'object' ? res.counts : {};
    mine.value = res?.mine || [];
    upcoming.value = res?.schedules || [];
  } catch (e) {
    counts.value = {};
    mine.value = [];
    upcoming.value = [];
    overviewError.value = e?.message || 'Lỗi kết nối máy chủ';
  }
}

async function loadMeta(quiet = false) {
  loadError.value = '';
  forbidden.value = '';
  loading.value = quiet !== true;
  try {
    meta.value = await api.get('/api/citizen/meta');
    await loadOverview();
  } catch (e) {
    meta.value = null;
    if (e?.status === 403) {
      forbidden.value = e?.message || 'Tài khoản chưa được cấp quyền phân hệ này. Quyền quản trị hệ thống không tự bao gồm quyền xem dữ liệu công dân.';
    } else loadError.value = e?.message || 'Lỗi kết nối máy chủ';
  } finally {
    loading.value = false;
  }
}

async function reloadAll() {
  const hadMeta = !!meta.value;
  await loadMeta();
  if (hadMeta && meta.value) tabRef.value?.reload?.();
}

async function startCreate(tab) {
  if (activeTab.value !== tab) {
    await go(tab);
    await nextTick();
  }
  tabRef.value?.openCreate?.();
}

function openPetition(id) {
  go('petitions', { id: String(id) });
}

// Đổi thẻ thì làm mới số đếm trên thanh thẻ và tổng quan.
watch(activeTab, (t) => { if (t === 'overview' && meta.value) loadOverview(); });

onMounted(() => loadMeta());
</script>

<style scoped>
.info-banner {
  flex-wrap: nowrap;
  align-items: flex-start;
}
.info-banner :deep(svg) {
  flex-shrink: 0;
  margin-top: 2px;
}
</style>

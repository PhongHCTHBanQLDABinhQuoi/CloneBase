<template>
  <div>
    <PageHeader title="Cổng thông tin cá nhân" :subtitle="subtitle">
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="14" /><span>Làm mới</span>
        </BaseButton>
        <BaseButton variant="primary" size="sm" @click="icalOpen = true">
          <AppIcon name="calendar" :size="14" /><span>Đồng bộ lịch .ics</span>
        </BaseButton>
      </template>
    </PageHeader>

    <PinnedApps :key="pinKey" />
    <ActionCenter />

    <div class="stat-grid">
      <StatTile label="Khối thông tin" :value="blocks.length" icon="grid" tone="accent" />
      <StatTile label="Trạng thái iCal" :value="icalStatus?.active ? 'Đang bật' : 'Chưa tạo'" icon="shield" :tone="icalStatus?.active ? 'ok' : 'warn'" />
      <StatTile label="Vai trò của tôi" :value="(profile?.roles || []).length" icon="user" tone="info" />
      <StatTile label="Đồng nghiệp cùng phòng" :value="profile?.colleagues ?? 0" icon="users" tone="ok" />
    </div>

    <div class="pt-tabs" role="tablist">
      <button type="button" role="tab" :aria-selected="activeTab === 'apps'" :class="['pt-tab', { active: activeTab === 'apps' }]" @click="switchTab('apps')">Kho ứng dụng</button>
      <button type="button" role="tab" :class="['pt-tab', { active: activeTab === 'overview' }]" @click="switchTab('overview')">Tổng quan cá nhân</button>
      <button type="button" role="tab" :class="['pt-tab', { active: activeTab === 'calendar' }]" @click="switchTab('calendar')">Lịch của tôi</button>
    </div>

    <PortalAppsTab v-if="activeTab === 'apps'" @pinned="pinKey += 1" />

    <template v-else-if="activeTab === 'overview'">
      <PortalQuickLinks />
      <StateView :state="viewState" icon="grid" title="Chưa có dữ liệu cổng thông tin" :message="errorMsg" @retry="loadAll">
        <PortalOverviewTab :profile="profile" :blocks="blocks" />
      </StateView>
    </template>
    <PortalCalendarTab v-else />

    <PortalIcalModal :open="icalOpen" @close="icalOpen = false" @changed="(s) => icalStatus = s" />
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { portalApi } from '@/api/portal';
import { fmtDateTime } from '@/utils/format';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StateView from '@/components/shared/StateView.vue';
import PortalOverviewTab from './portal/PortalOverviewTab.vue';
import PortalCalendarTab from './portal/PortalCalendarTab.vue';
import PortalIcalModal from './portal/PortalIcalModal.vue';
import PortalAppsTab from './portal/PortalAppsTab.vue';
import PortalQuickLinks from './portal/PortalQuickLinks.vue';
import PinnedApps from '@/components/portal/PinnedApps.vue';
import ActionCenter from '@/components/portal/ActionCenter.vue';

const route = useRoute();
const router = useRouter();

const tabOf = (q) => (q.tab === 'apps' ? 'apps' : q.tab === 'calendar' || q.view || q.date ? 'calendar' : 'overview');
const activeTab = ref(tabOf(route.query));
watch(() => route.query, (q) => { activeTab.value = tabOf(q); });
const pinKey = ref(0);
const loading = ref(true);
const errorMsg = ref('');
const profile = ref(null);
const blocks = ref([]);
const generatedAt = ref('');
const icalStatus = ref(null);
const icalOpen = ref(false);

const subtitle = computed(() =>
  generatedAt.value
    ? `Thông tin, công việc và lịch công tác cá nhân · Cập nhật ${fmtDateTime(generatedAt.value)}`
    : 'Thông tin, công việc, lịch công tác cá nhân và đồng bộ iCal'
);
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !profile.value && !blocks.value.length ? 'empty' : 'ready'));

function switchTab(t) {
  activeTab.value = t;
  router.replace({ path: route.path, query: t === 'overview' ? {} : { tab: t } });
}

async function loadAll() {
  loading.value = true; errorMsg.value = '';
  try {
    const [ov, ic] = await Promise.allSettled([portalApi.overview(), portalApi.icalGet()]);
    if (ov.status === 'fulfilled') {
      profile.value = ov.value?.profile || null;
      blocks.value = ov.value?.blocks || [];
      generatedAt.value = ov.value?.generated_at || '';
    } else {
      errorMsg.value = ov.reason?.message || 'Không tải được cổng thông tin.';
    }
    if (ic.status === 'fulfilled') icalStatus.value = ic.value;
  } finally {
    loading.value = false;
  }
}

onMounted(loadAll);
</script>

<style scoped>
.pt-tabs { display: flex; gap: 6px; margin-bottom: 14px; border-bottom: 1px solid var(--border); padding-bottom: 10px; }
.pt-tab { padding: 6px 14px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 13px; font-weight: 600; }
.pt-tab.active { background: var(--accent); border-color: var(--accent); color: #fff; }
.stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
@media (max-width: 820px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 520px) { .stat-grid { grid-template-columns: 1fr; } }
</style>

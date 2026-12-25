<template>
  <div>
    <PageHeader title="Chấm công &amp; Phân ca" subtitle="Chấm công, đề xuất, lịch làm việc và bảng công tháng" />
    <StateView :state="meta.s.state" :message="meta.s.message" @retry="meta.load">
      <template v-if="meta.s.data">
        <SubNav :model-value="tab" :tabs="tabs" aria-label="Phân mục chấm công" @update:model-value="go" />
        <TodayTab v-if="tab === 'today'" :meta="meta.s.data" @changed="loadCounts" @go="go" />
        <MyTab v-else-if="tab === 'my'" :meta="meta.s.data" />
        <RequestsTab v-else-if="tab === 'requests'" :meta="meta.s.data" :counts="counts" @changed="loadCounts" />
        <ScheduleTab v-else-if="tab === 'schedule'" :meta="meta.s.data" @meta-changed="meta.load" />
        <TimesheetTab v-else-if="tab === 'timesheet'" :meta="meta.s.data" />
        <PunchesTab v-else-if="tab === 'punches'" :meta="meta.s.data" />
        <ConfigTab v-else-if="tab === 'config'" :meta="meta.s.data" @meta-changed="meta.load" />
      </template>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import { att } from '@/api/attendance';
import { useDirectoryStore } from '@/stores/directory';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { useLoader } from './attendance/shared';
import TodayTab from './attendance/TodayTab.vue';
import MyTab from './attendance/MyTab.vue';
import RequestsTab from './attendance/RequestsTab.vue';
import ScheduleTab from './attendance/ScheduleTab.vue';
import TimesheetTab from './attendance/TimesheetTab.vue';
import PunchesTab from './attendance/PunchesTab.vue';
import ConfigTab from './attendance/ConfigTab.vue';
import './attendance/att.css';

const dir = useDirectoryStore();
const { route, setQuery, getParam } = useUrlQuery();
const meta = useLoader(() => att.meta());
const counts = ref({});

const tabs = computed(() => {
  const p = meta.s.data?.perms || {};
  const pending = ['corrections_approve', 'overtime_approve', 'swaps_approve', 'overtime_actual'].reduce((n, k) => n + (counts.value[k] || 0), 0);
  return [
    { key: 'today', label: 'Hôm nay' },
    { key: 'my', label: 'Bảng công' },
    { key: 'requests', label: 'Đề xuất', count: pending },
    (p.schedule || meta.s.data?.groups?.length) && { key: 'schedule', label: 'Lịch làm việc', count: counts.value.claims_approve },
    p.timesheet && { key: 'timesheet', label: 'Bảng công tổng hợp' },
    (p.manage || p.view_all || p.proxy) && { key: 'punches', label: 'Dữ liệu chấm công' },
    p.manage && { key: 'config', label: 'Thiết lập' }
  ].filter(Boolean);
});

function inferTab() {
  if (getParam('tab') && getParam('tab') !== 'confirm') return getParam('tab');
  if (getParam('type')) return 'requests';
  if (getParam('group_id')) return 'schedule';
  if (getParam('month')) return 'my';
  return 'today';
}
const wanted = ref(inferTab());
const tab = computed(() => (tabs.value.some((t) => t.key === wanted.value) ? wanted.value : 'today'));
watch(() => route.query, () => { wanted.value = inferTab(); });

function go(key) {
  wanted.value = key;
  setQuery({ tab: key === 'today' ? '' : key, type: '', open: '', group_id: '', user_id: '', new: '', date: '', unavail: '' });
}
async function loadCounts() {
  try { counts.value = await att.counts(); } catch { counts.value = {}; }
}

onMounted(() => {
  dir.load();
  meta.load();
  loadCounts();
});
</script>

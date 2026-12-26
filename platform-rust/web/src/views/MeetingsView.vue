<template>
  <div>
    <PageHeader title="Cuộc họp &amp; Lịch công tác" subtitle="Lịch tuần, phòng họp, chương trình, biên bản và kết luận giao việc">
      <template #actions>
        <BaseButton variant="secondary" @click="reload">
          <AppIcon name="refresh" :size="15" /><span>Tải lại</span>
        </BaseButton>
        <BaseButton @click="openCreate()">
          <AppIcon name="plus" :size="15" /><span>Tạo cuộc họp</span>
        </BaseButton>
      </template>
    </PageHeader>

    <SubNav :model-value="tab" :tabs="tabs" aria-label="Phân mục cuộc họp" @update:model-value="switchTab" />

    <StateView :state="metaState" :message="metaError" @retry="loadMeta">
      <div class="mt-tiles">
        <button type="button" class="mt-tile" @click="goList('invites')">
          <StatTile label="Lời mời chờ tôi phản hồi" :value="counts.invites ?? '—'" icon="clock" tone="warn" />
        </button>
        <button type="button" class="mt-tile" @click="goList('mine')">
          <StatTile label="Cuộc họp sắp tới của tôi" :value="counts.mine ?? '—'" icon="video" tone="accent" />
        </button>
        <button type="button" class="mt-tile" @click="goList('created')">
          <StatTile label="Tôi tổ chức (sắp tới)" :value="counts.created ?? '—'" icon="userCheck" tone="info" />
        </button>
        <button type="button" class="mt-tile" @click="switchTab('rooms')">
          <StatTile label="Phòng họp đang dùng" :value="activeRooms" icon="building" tone="ok" />
        </button>
      </div>

      <WeekTab v-if="tab === 'week'" :key="`w${version}`" :meta="meta" @open="openDetail" @create="openCreate" />
      <ListTab v-else-if="tab === 'list'" :key="`l${version}`" v-model:scope="listScope" :meta="meta" @open="openDetail" />
      <RoomsTab v-else-if="tab === 'rooms'" :key="`r${version}`" :meta="meta" @open="openDetail" @create="openCreate" @changed="loadMeta" />
      <SeriesTab v-else-if="tab === 'series'" :key="`s${version}`" :meta="meta" @open="openSeries" @create="openCreate" @changed="reload" />
      <StatsTab v-else-if="tab === 'stats' && meta.perms.stats" :meta="meta" />
      <TemplatesTab v-else-if="tab === 'templates' && meta.perms.templates" :meta="meta" />
    </StateView>

    <MeetingFormModal
      :open="form.open"
      :mode="form.mode"
      :meeting="form.meeting"
      :series="form.series"
      :prefill="form.prefill"
      :meta="meta"
      @close="form.open = false"
      @saved="onSaved"
    />
    <SeriesResultModal />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { meetingsApi } from '@/api/meetings';
import { useDirectoryStore } from '@/stores/directory';
import { useUrlQuery } from '@/composables/useUrlQuery';
import PageHeader from '@/components/ui/PageHeader.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StatTile from '@/components/ui/StatTile.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import WeekTab from './meetings/WeekTab.vue';
import ListTab from './meetings/ListTab.vue';
import RoomsTab from './meetings/RoomsTab.vue';
import SeriesTab from './meetings/SeriesTab.vue';
import StatsTab from './meetings/StatsTab.vue';
import TemplatesTab from './meetings/TemplatesTab.vue';
import SeriesResultModal from './meetings/SeriesResultModal.vue';
import MeetingFormModal from './meetings/MeetingFormModal.vue';
import './meetings/meetings.css';

const dir = useDirectoryStore();
const { router, setQuery, getParam } = useUrlQuery();

const meta = ref({ kinds: {}, perms: {}, rooms: [], series: {} });
const metaLoading = ref(true);
const metaError = ref('');
const counts = ref({});
const version = ref(0);

const tabs = computed(() => {
  const list = [
    { key: 'week', label: 'Lịch tuần' },
    { key: 'list', label: 'Cuộc họp', count: counts.value.invites || null },
    { key: 'rooms', label: 'Phòng họp' },
    { key: 'series', label: 'Lặp lại' }
  ];
  if (meta.value.perms?.stats) list.push({ key: 'stats', label: 'Thống kê' });
  if (meta.value.perms?.templates) list.push({ key: 'templates', label: 'Mẫu văn bản' });
  return list;
});

const tab = ref(getParam('tab', 'week'));
const listScope = ref(getParam('scope', 'mine'));
const form = reactive({ open: false, mode: 'create', meeting: null, series: null, prefill: null });

const metaState = computed(() => (metaLoading.value ? 'loading' : metaError.value ? 'error' : 'ready'));
const activeRooms = computed(() => (meta.value.rooms || []).filter((r) => r.active).length);

function switchTab(next) { tab.value = next; setQuery({ tab: next === 'week' ? '' : next }); }
function goList(scope) { listScope.value = scope; switchTab('list'); }
function openDetail(id) { router.push(`/meetings/${id}`); }
function openSeries(id) { router.push(`/meetings/series/${id}`); }

function openForm(mode, extra = {}) {
  Object.assign(form, { mode, meeting: null, series: null, prefill: null }, extra, { open: true });
}
function openCreate(prefill) { openForm('create', { prefill: prefill || null }); }

function onSaved({ id, seriesId: sid }) {
  form.open = false;
  reload();
  if (id) openDetail(id);
  else if (sid) openSeries(sid);
}

async function loadCounts() {
  try { counts.value = await meetingsApi.counts(); } catch { counts.value = {}; }
}
async function loadMeta() {
  metaError.value = '';
  try {
    const m = await meetingsApi.meta();
    meta.value = { ...m, perms: m?.perms || {}, rooms: m?.rooms || [] };
  } catch (e) {
    metaError.value = e.message;
  } finally {
    metaLoading.value = false;
  }
}
function reload() {
  version.value += 1;
  loadMeta();
  loadCounts();
}

onMounted(() => {
  // Liên kết kiểu cũ /meetings?id= và ?series= chuyển sang trang riêng.
  const oldId = Number(getParam('id'));
  const oldSeries = Number(getParam('series'));
  if (oldId) { router.replace(`/meetings/${oldId}`); return; }
  if (oldSeries) { router.replace(`/meetings/series/${oldSeries}`); return; }
  dir.load();
  loadMeta();
  loadCounts();
  if (getParam('new') === '1') openCreate();
});
</script>


<template>
  <div>
    <PageHeader title="Đặt phòng &amp; xe" subtitle="Đặt xe công, thiết bị, phòng họp dùng chung; người quản lý tài nguyên duyệt">
      <template #actions>
        <BaseButton v-if="meta?.perms.manage" variant="secondary" size="sm" @click="setupOpen = true">Thiết lập</BaseButton>
        <BaseButton variant="secondary" size="sm" @click="refreshAll"><AppIcon name="refresh" :size="15" /><span>Tải lại</span></BaseButton>
        <BaseButton v-if="meta" @click="openCreate(null)"><AppIcon name="plus" :size="16" /><span>Đặt lịch</span></BaseButton>
      </template>
    </PageHeader>

    <StateView :state="state" :message="errorMsg" @retry="loadMeta">
      <template v-if="meta">
        <div class="bk-tiles">
          <button type="button" class="bk-tile" @click="goList('mine')">
            <StatTile label="Lịch sắp tới của tôi" :value="counts.mine ?? '—'" icon="pin" />
          </button>
          <button v-if="meta.perms.approver" type="button" class="bk-tile" @click="goList('approve')">
            <StatTile label="Chờ tôi duyệt" :value="counts.approve ?? '—'" icon="clock" tone="warn" />
          </button>
        </div>

        <SubNav :model-value="tab" :tabs="tabs" aria-label="Phân mục đặt lịch" @update:model-value="switchTab" />

        <BookingWeekTab v-if="tab === 'week'" :kinds="meta.kinds" :version="version" @open="openDetail" @create="openCreate" />
        <BookingListTab
          v-else-if="tab === 'list'"
          :kinds="meta.kinds"
          :is-approver="meta.perms.approver"
          :counts="counts"
          :initial-scope="listScope"
          :version="version"
          @open="openDetail"
          @changed="onChanged"
        />
        <BookingResourcesTab
          v-else-if="tab === 'resources'"
          :meta="meta"
          :kinds="meta.kinds"
          :version="version"
          @open="openDetail"
          @open-week="(k) => { tab = 'week'; setQuery({ tab: '', kind: k }); }"
          @changed="onChanged"
          @meta-changed="loadMeta(true)"
        />
        <BookingReportTab v-else-if="tab === 'report'" :key="version" :kinds="meta.kinds" />
      </template>
    </StateView>

    <BookingDetailDrawer
      :booking-id="detailId"
      :crumb="tabs.find((t) => t.key === tab)?.label"
      :version="detailVersion"
      @close="closeDetail"
      @changed="onChanged"
      @edit="openEdit"
      @navigate="openDetail"
    />

    <BookingSetupModal :open="setupOpen" @close="setupOpen = false; onChanged()" />
    <BookingFormModal :open="formOpen" :booking="editItem" :initial="prefill" @close="formOpen = false" @saved="onSaved" />
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { bookingApi } from '@/api/booking';
import { useDirectoryStore } from '@/stores/directory';
import { useUrlQuery } from '@/composables/useUrlQuery';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import StatTile from '@/components/ui/StatTile.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import BookingWeekTab from './booking/BookingWeekTab.vue';
import BookingListTab from './booking/BookingListTab.vue';
import BookingResourcesTab from './booking/BookingResourcesTab.vue';
import BookingReportTab from './booking/BookingReportTab.vue';
import BookingDetailDrawer from './booking/BookingDetailDrawer.vue';
import BookingFormModal from './booking/BookingFormModal.vue';
import BookingSetupModal from './booking/BookingSetupModal.vue';

const dir = useDirectoryStore();
const { route, router, setQuery, getParam } = useUrlQuery();

const meta = ref(null);
const counts = ref({});
const errorMsg = ref('');
const errorStatus = ref(0);
const tab = ref(getParam('tab', 'week'));
const listScope = ref(getParam('scope', 'mine'));
const version = ref(0);
const detailId = ref(Number(getParam('id')) || null);
const detailVersion = ref(0);
const formOpen = ref(false);
const setupOpen = ref(false);
const editItem = ref(null);
const prefill = ref(null);

const state = computed(() => (meta.value ? 'ready' : errorMsg.value ? (errorStatus.value === 403 ? 'forbidden' : 'error') : 'loading'));
const tabs = computed(() => [
  { key: 'week', label: 'Lịch tuần' },
  { key: 'list', label: 'Danh sách', count: counts.value.approve || null },
  { key: 'resources', label: 'Tài nguyên' },
  ...(meta.value?.perms.manage ? [{ key: 'report', label: 'Báo cáo sử dụng' }] : [])
]);

async function loadMeta(silent = false) {
  if (silent !== true) errorMsg.value = '';
  try {
    meta.value = await bookingApi.meta();
    if (!tabs.value.some((t) => t.key === tab.value)) tab.value = 'week';
  } catch (e) {
    errorStatus.value = e.status;
    errorMsg.value = e.message;
  }
}

async function loadCounts() {
  try {
    counts.value = await bookingApi.counts();
  } catch {
    counts.value = {};
  }
}

function switchTab(key) {
  tab.value = key;
  setQuery({ tab: key === 'week' ? '' : key, scope: '' });
}
function goList(scope) {
  listScope.value = scope;
  tab.value = 'list';
  setQuery({ tab: 'list', scope });
}

// Mở chi tiết thêm một mục lịch sử duyệt để nút Lùi đóng ngăn kéo; chuyển giữa các lượt thì thay tại chỗ.
let pushedDetail = false;
function openDetail(id) {
  const fresh = !detailId.value;
  detailId.value = Number(id);
  if (fresh) pushedDetail = true;
  setQuery({ id }, { replace: !fresh });
}
function closeDetail() {
  detailId.value = null;
  if (pushedDetail) router.back();
  else setQuery({ id: '' });
  pushedDetail = false;
}

function openCreate(initial) {
  editItem.value = null;
  prefill.value = initial;
  formOpen.value = true;
}
function openEdit(booking) {
  editItem.value = booking;
  prefill.value = null;
  formOpen.value = true;
}

function onChanged() {
  version.value += 1;
  loadCounts();
}
function onSaved(id) {
  const wasEdit = !!editItem.value;
  formOpen.value = false;
  onChanged();
  if (wasEdit) detailVersion.value += 1;
  else if (id) openDetail(id);
}
async function refreshAll() {
  await loadMeta();
  onChanged();
}

// Liên kết từ thông báo / trang khác khi đang đứng sẵn ở trang này.
watch(() => [route.query.tab, route.query.scope], ([t, s]) => {
  if (route.name !== 'booking') return;
  tab.value = tabs.value.some((x) => x.key === t) ? t : 'week';
  if (s) listScope.value = s;
});
watch(() => route.query.id, (v) => {
  if (route.name !== 'booking') return;
  detailId.value = Number(v) || null;
  if (!v) pushedDetail = false;
});

onMounted(async () => {
  dir.load();
  loadCounts();
  await loadMeta();
  if (getParam('new') === '1') {
    setQuery({ new: '' });
    openCreate(null);
  }
});
</script>

<style scoped>
.bk-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
.bk-tile { border: 0; background: transparent; padding: 0; text-align: left; cursor: pointer; }
@media (max-width: 820px) { .bk-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>

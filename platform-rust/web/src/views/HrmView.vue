<template>
  <div>
    <PageHeader title="Hồ sơ nhân sự" subtitle="Hồ sơ cán bộ, hợp đồng, quyết định, giấy tờ và biến động nhân sự">
      <template #actions>
        <BaseButton v-if="myId" variant="secondary" @click="openPerson(myId)">
          <AppIcon name="user" :size="15" /><span>Hồ sơ của tôi</span>
        </BaseButton>
      </template>
    </PageHeader>

    <HrmApprovals />

    <SubNav :model-value="tab" :tabs="tabs" aria-label="Phân mục nhân sự" @update:model-value="switchTab" />

    <HrmPeopleTab v-if="tab === 'people'" ref="peopleTab" :pending-changes="pendingChanges" @open="openPerson" />
    <HrmChangesTab v-else-if="tab === 'changes'" :initial-id="changeId" @changed="loadContext" @open="openPerson" />
    <HrmDecisionsTab v-else-if="tab === 'decisions'" :initial-id="decisionId" />
    <HrmLeavesTab v-else-if="tab === 'leaves'" />
    <HrmDocumentsTab v-else-if="tab === 'documents'" @open="openPerson" />
    <HrmPositionsTab v-else-if="tab === 'positions'" :can-manage="canManage" :initial-id="positionId" @open="openPerson" />
    <HrmReportsTab v-else-if="tab === 'reports'" :can-manage="canManage" @open="openPerson" @config="switchTab('catalog')" />
    <HrmCatalogTab v-else-if="tab === 'catalog'" />

    <HrmPersonDrawer :uid="uid" :initial-tab="personTab" @close="closePerson" @changed="peopleTab?.reload()" />
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import SubNav from '@/components/ui/SubNav.vue';
import { useAuthStore } from '@/stores/auth';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { hrmApi } from '@/api/hrm';
import HrmApprovals from './hrm/HrmApprovals.vue';
import HrmCatalogTab from './hrm/HrmCatalogTab.vue';
import HrmChangesTab from './hrm/HrmChangesTab.vue';
import HrmDecisionsTab from './hrm/HrmDecisionsTab.vue';
import HrmDocumentsTab from './hrm/HrmDocumentsTab.vue';
import HrmLeavesTab from './hrm/HrmLeavesTab.vue';
import HrmPeopleTab from './hrm/HrmPeopleTab.vue';
import HrmPersonDrawer from './hrm/HrmPersonDrawer.vue';
import HrmPositionsTab from './hrm/HrmPositionsTab.vue';
import HrmReportsTab from './hrm/HrmReportsTab.vue';

const auth = useAuthStore();
const { route, setQuery, getParam } = useUrlQuery();

// Cờ quyền do backend trả: decisions.can_manage (hrm.manage), changes.can_review (đúng quyền nhạy cảm).
const canManage = ref(false);
const canReview = ref(false);
const pendingChanges = ref(null);
const peopleTab = ref(null);

const myId = computed(() => Number(auth.user?.id) || null);
const tabs = computed(() => [
  { key: 'people', label: 'Nhân sự' },
  { key: 'changes', label: 'Đề xuất cập nhật', count: pendingChanges.value },
  { key: 'decisions', label: 'Quyết định' },
  { key: 'leaves', label: 'Tạm nghỉ' },
  ...(canReview.value ? [{ key: 'documents', label: 'Giấy tờ' }] : []),
  { key: 'positions', label: 'Vị trí việc làm' },
  { key: 'reports', label: 'Báo cáo' },
  ...(canManage.value ? [{ key: 'catalog', label: 'Danh mục & cấu hình' }] : [])
]);

const TAB_KEYS = ['people', 'changes', 'decisions', 'leaves', 'documents', 'positions', 'reports', 'catalog'];
const tab = ref('people');
const uid = ref(null);
const personTab = ref('info');
const changeId = ref(null);
const decisionId = ref(null);
const positionId = ref(null);

function readQuery() {
  const t = getParam('tab');
  tab.value = TAB_KEYS.includes(t) ? t : 'people';
  changeId.value = Number(getParam('change')) || null;
  decisionId.value = Number(getParam('dec')) || null;
  positionId.value = Number(getParam('pos')) || null;
  personTab.value = getParam('ptab', 'info');
  uid.value = Number(getParam('uid')) || null;
}
function switchTab(next) { setQuery({ tab: next === 'people' ? '' : next, change: '', dec: '', pos: '' }); }
function openPerson(id, sub = '') { setQuery({ uid: id, ptab: sub }); }
function closePerson() { setQuery({ uid: '', ptab: '' }); }
watch(() => route.query, () => { if (route.name === 'hrm') readQuery(); }, { immediate: true });

async function loadContext() {
  const [m, c] = await Promise.allSettled([hrmApi.meta(), hrmApi.changes({ status: 'pending', size: 1 })]);
  let manage = m.status === 'fulfilled' && !!m.value?.can_manage;
  // Máy chủ chưa có /api/hrm/meta: đọc cờ can_manage từ danh sách quyết định như trước.
  if (m.status !== 'fulfilled') manage = !!(await hrmApi.decisions({ user_id: myId.value }).catch(() => null))?.can_manage;
  canManage.value = manage;
  canReview.value = c.status === 'fulfilled' && !!c.value?.can_review;
  pendingChanges.value = c.status === 'fulfilled' ? c.value?.total ?? 0 : null;
}
/** Người không có phạm vi xem danh sách (chỉ thấy chính mình) được đưa thẳng tới hồ sơ của mình. */
async function openSelfIfOnlySelf() {
  if (tab.value !== 'people' || uid.value) return;
  try {
    const rows = await hrmApi.people({});
    if (rows.length === 1 && rows[0].id === myId.value) openPerson(myId.value);
  } catch { /* bảng Nhân sự tự báo lỗi */ }
}
onMounted(() => { loadContext(); openSelfIfOnlySelf(); });
</script>

<style>
/* Tô cảnh báo hạn dùng chung cho các bảng và khối tóm tắt của phân hệ nhân sự. */
.hrm-danger { color: var(--danger); font-weight: 700; }
.hrm-warn { color: var(--warn); font-weight: 700; }
</style>

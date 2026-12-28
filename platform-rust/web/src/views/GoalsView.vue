<template>
  <div>
    <template v-if="goalId">
      <GoalDetail v-if="meta" :goal-id="goalId" :meta="meta" @back="closeGoal" @open="openGoal" @changed="onDetailChanged" />
      <StateView v-else :state="metaState" :message="metaError" @retry="loadMeta" />
    </template>

    <template v-else>
      <PageHeader title="Mục tiêu OKR" subtitle="Mục tiêu và kết quả then chốt của Ban, các phòng và từng cá nhân">
        <template v-if="meta" #actions>
          <BaseButton v-if="period" variant="secondary" @click="exportGoals">
            <AppIcon name="download" :size="14" /><span>Xuất Excel</span>
          </BaseButton>
          <BaseButton v-if="period && canAddTo(period)" variant="secondary" @click="importOpen = true">
            <AppIcon name="upload" :size="14" /><span>Nhập Excel</span>
          </BaseButton>
          <BaseButton v-if="period && canAddTo(period) && meta.periods.length > 1" variant="secondary" @click="copyOpen = true">
            <AppIcon name="copy" :size="14" /><span>Sao chép kỳ trước</span>
          </BaseButton>
          <BaseButton v-if="!period || canAddTo(period)" @click="formOpen = true">
            <AppIcon name="plus" :size="15" /><span>Tạo mục tiêu</span>
          </BaseButton>
        </template>
      </PageHeader>

      <StateView :state="metaState" :message="metaError" @retry="loadMeta">
        <template v-if="meta">
          <SubNav :model-value="tab" :tabs="tabs" aria-label="Phân mục mục tiêu" @update:model-value="(v) => setQuery({ tab: v === 'tree' ? '' : v })" />

          <PeriodsTab
            v-if="tab === 'periods'"
            :periods="meta.periods"
            :current-id="meta.current_period_id"
            :can-manage="!!meta.perms.manage_periods"
            @changed="loadMeta"
            @select="(id) => setQuery({ tab: '', period: id })"
          />

          <template v-else>
            <FilterBar v-model="search" placeholder="Tìm mục tiêu, người phụ trách…">
              <NSelect :value="periodKey" :options="periodOptions" class="go-select" aria-label="Kỳ mục tiêu" placeholder="Chưa có kỳ" @update:value="(v) => setQuery({ period: v })" />
              <template v-if="tab !== 'score'">
                <NSelect v-model:value="level" :options="toOptions(LEVEL)" class="go-select" clearable placeholder="Mọi cấp" />
                <DeptSelect v-model="deptId" class="go-select" placeholder="Mọi phòng" />
                <UserSelect v-if="tab !== 'mine'" v-model="ownerId" class="go-select" placeholder="Mọi người phụ trách" />
              </template>
            </FilterBar>

            <p v-if="period" class="faint go-note">
              {{ period.name }}: {{ fmtDate(period.start_date) }} đến {{ fmtDate(period.end_date) }}<template v-if="period.status === 'closed'">, kỳ đã đóng</template><template v-if="period.tree_locked">, cây mục tiêu đã khóa</template>
            </p>

            <ScoreboardTab
              v-if="tab === 'score'"
              :period-id="period?.id ?? null"
              :type="scoreType"
              :search="search"
              @open="openGoal"
              @update:type="(v) => setQuery({ type: v === 'dept' ? v : '' })"
            />

            <template v-else>
              <div class="go-tiles">
                <StatTile label="Mục tiêu" :value="filtered.length" icon="flag" />
                <StatTile label="Tiến độ bình quân" :value="averageProgress" icon="chart" tone="info" />
                <StatTile label="Đúng hướng" :value="onTrackCount" icon="check" tone="ok" />
                <StatTile label="Có rủi ro" :value="riskCount" icon="alertTriangle" tone="danger" />
                <StatTile label="Chệch hướng" :value="offCount" icon="alertTriangle" tone="danger" />
                <StatTile label="Chưa check-in" :value="neverCount" icon="edit" />
                <StatTile label="Đến hạn check-in" :value="dueCount" icon="clock" tone="warn" />
              </div>

              <div class="go-tools">
                <label class="go-check"><input v-model="staleOnly" type="checkbox" /> Chỉ mục tiêu quá 7 ngày chưa check-in ({{ staleCount }})</label>
                <div v-if="tab === 'tree'" class="go-views" role="group" aria-label="Kiểu hiển thị">
                  <BaseButton size="sm" :variant="asMap ? 'ghost' : 'secondary'" :aria-pressed="!asMap" @click="asMap = false">Danh sách</BaseButton>
                  <BaseButton size="sm" :variant="asMap ? 'secondary' : 'ghost'" :aria-pressed="asMap" @click="asMap = true">Sơ đồ căn chỉnh</BaseButton>
                </div>
              </div>

              <StateView
                :state="listState"
                :message="listError"
                icon="target"
                :title="listState === 'empty' ? (hasFilter ? 'Không có mục tiêu phù hợp bộ lọc' : 'Chưa có mục tiêu') : ''"
                @retry="loadList"
              >
                <GoalMap v-if="asMap && tab === 'tree'" :roots="mapRoots" @open="openGoal" />
                <div v-else-if="tab === 'mine'" class="go-cards">
                  <article v-for="g in filtered" :key="g.id" class="go-card">
                    <div class="go-row">
                      <StatusChip :tone="LEVEL[g.level]?.tone">{{ LEVEL[g.level]?.label }}</StatusChip>
                      <button type="button" class="go-title" @click="openGoal(g.id)">{{ g.title }}</button>
                      <BaseButton v-if="g.can_checkin && g.status === 'active'" size="sm" :loading="preparing === g.id" @click="quickCheckin(g)">Check-in</BaseButton>
                    </div>
                    <ProgressBar :value="g.progress" :confidence="g.confidence" />
                    <div class="go-row">
                      <StatusChip v-if="g.status !== 'active'" :tone="GOAL_STATUS[g.status]?.tone">{{ GOAL_STATUS[g.status]?.label }}</StatusChip>
                      <StatusChip v-else-if="g.confidence" :tone="CONFIDENCE[g.confidence]?.tone">{{ CONFIDENCE[g.confidence]?.label }}</StatusChip>
                      <StatusChip v-if="g.needs_checkin" tone="review">Đến hạn check-in</StatusChip>
                      <span v-else-if="g.next_checkin" class="faint">Check-in kế tiếp {{ fmtDate(g.next_checkin) }}</span>
                    </div>
                    <div class="faint">{{ [g.owner_name, g.department_name].filter(Boolean).join(', ') }}</div>
                    <div v-for="k in g.krs" :key="k.id" class="go-kr">
                      <div>{{ k.title }}<div class="faint">{{ krValueText(k) }}</div></div>
                      <div class="go-kr-bar"><ProgressBar :value="k.progress" /></div>
                    </div>
                    <div v-if="!g.krs?.length" class="faint">Chưa có kết quả then chốt</div>
                  </article>
                </div>

                <template v-else>
                  <div v-if="!isFlat" class="go-tree-actions">
                    <BaseButton size="sm" variant="ghost" @click="collapseAll">Thu gọn tất cả</BaseButton>
                    <BaseButton size="sm" variant="ghost" @click="collapsed = new Set()">Mở rộng tất cả</BaseButton>
                  </div>
                  <template v-if="tab === 'dept'">
                    <section v-for="s in deptSections" :key="s.id" class="go-tree">
                      <header class="go-dept"><b>{{ s.name }}</b><span class="faint">{{ s.count }} mục tiêu, tiến độ bình quân {{ pct(s.avg) }}</span></header>
                      <GoalTreeNode v-for="n in s.nodes" :key="n.id" :node="n" :collapsed="collapsed" @open="openGoal" @toggle="toggle" />
                    </section>
                    <StateView v-if="!deptSections.length" state="empty" title="Chưa có mục tiêu gắn với phòng trong kỳ này" icon="users" />
                  </template>
                  <div v-else class="go-tree">
                    <GoalTreeNode v-for="n in treeNodes" :key="n.id" :node="n" :collapsed="collapsed" @open="openGoal" @toggle="toggle" />
                  </div>
                </template>
              </StateView>
            </template>
          </template>

          <GoalFormModal :open="formOpen" :meta="meta" :initial="{ period_id: period?.id }" @close="formOpen = false" @saved="onCreated" />
          <CopyModal :open="copyOpen" :period="period" :periods="meta.periods" @close="copyOpen = false" @done="onCopied" />
          <ImportModal :open="importOpen" :period="period" @close="importOpen = false" @done="onImported" />
          <CheckinModal :open="!!checkinGoal" :goal="checkinGoal" :proxy="!!checkinGoal?.perm?.proxy_checkin" @close="checkinGoal = null" @saved="onCheckedIn" />
        </template>
      </StateView>
    </template>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import { goalsApi } from '@/api/goals';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { fmtDate, normText } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import CheckinModal from './goals/CheckinModal.vue';
import CopyModal from './goals/CopyModal.vue';
import GoalMap from './goals/GoalMap.vue';
import GoalDetail from './goals/GoalDetail.vue';
import GoalFormModal from './goals/GoalFormModal.vue';
import GoalTreeNode from './goals/GoalTreeNode.vue';
import ImportModal from './goals/ImportModal.vue';
import PeriodsTab from './goals/PeriodsTab.vue';
import ProgressBar from './goals/ProgressBar.vue';
import ScoreboardTab from './goals/ScoreboardTab.vue';
import { useAuthStore } from '@/stores/auth';
import { CONFIDENCE, GOAL_STATUS, LEVEL, buildTree, isStale, krValueText, pct, toOptions } from './goals/goalsShared';

const TABS = ['tree', 'dept', 'mine', 'score', 'periods'];

const dir = useDirectoryStore();
const auth = useAuthStore();
const toast = useToastStore();
const { route, setQuery, getParam } = useUrlQuery();

const meta = ref(null);
const metaLoading = ref(true);
const metaError = ref('');
const rows = ref([]);
const loading = ref(false);
const listError = ref('');
const search = ref('');
const level = ref(null);
const deptId = ref(null);
const ownerId = ref(null);
const collapsed = ref(new Set());
const formOpen = ref(false);
const importOpen = ref(false);
const copyOpen = ref(false);
const asMap = ref(false);
const staleOnly = ref(false);
const checkinGoal = ref(null);
const preparing = ref(null);
let seq = 0;

const goalId = computed(() => {
  const n = Number(getParam('id'));
  return Number.isInteger(n) && n > 0 ? n : null;
});
const tab = computed(() => (TABS.includes(getParam('tab')) ? getParam('tab') : 'tree'));
const scoreType = computed(() => (getParam('type') === 'dept' ? 'dept' : 'personal'));
const periodKey = computed(() => {
  if (getParam('period') === 'all') return 'all';
  return Number(getParam('period')) || meta.value?.current_period_id || null;
});
const period = computed(() => meta.value?.periods.find((p) => p.id === periodKey.value) || null);
const periodOptions = computed(() => {
  const list = (meta.value?.periods || []).map((p) => ({ value: p.id, label: p.status === 'closed' ? `${p.name} (đã đóng)` : p.name }));
  return list.length && tab.value !== 'score' ? [{ value: 'all', label: 'Tất cả kỳ đang mở' }, ...list] : list;
});
const metaState = computed(() => (metaLoading.value && !meta.value ? 'loading' : metaError.value && !meta.value ? 'error' : 'ready'));

const hasFilter = computed(() => !!(search.value.trim() || level.value || deptId.value || ownerId.value || staleOnly.value));
const matched = computed(() => {
  const s = normText(search.value.trim());
  return rows.value.filter((g) => {
    if (tab.value === 'mine' && !g.mine) return false;
    if (tab.value === 'dept' && !g.department_id) return false;
    if (level.value && g.level !== level.value) return false;
    if (deptId.value && g.department_id !== deptId.value) return false;
    if (tab.value !== 'mine' && ownerId.value && g.owner_id !== ownerId.value) return false;
    return !s || normText(`${g.title} ${g.owner_name || ''} ${g.department_name || ''}`).includes(s);
  });
});
const staleCount = computed(() => matched.value.filter((g) => isStale(g, period.value)).length);
const filtered = computed(() => (staleOnly.value ? matched.value.filter((g) => isStale(g, period.value)) : matched.value));
const mapRoots = computed(() => buildTree(filtered.value));
const listState = computed(() => (loading.value ? 'loading' : listError.value ? 'error' : filtered.value.length ? 'ready' : 'empty'));
const tabs = computed(() => [
  { key: 'tree', label: 'Toàn Ban' },
  { key: 'dept', label: 'Theo phòng' },
  { key: 'mine', label: 'Mục tiêu của tôi', count: rows.value.filter((g) => g.mine).length },
  { key: 'score', label: 'Bảng điểm, xếp hạng' },
  { key: 'periods', label: 'Kỳ mục tiêu' }
]);

const average = (list) => (list.length ? list.reduce((a, g) => a + (Number(g.progress) || 0), 0) / list.length : null);
const averageProgress = computed(() => pct(average(filtered.value)));
const riskCount = computed(() => filtered.value.filter((g) => g.status === 'active' && g.confidence === 'at_risk').length);
const offCount = computed(() => filtered.value.filter((g) => g.status === 'active' && g.confidence === 'off_track').length);
const onTrackCount = computed(() => filtered.value.filter((g) => g.status === 'active' && g.confidence === 'on_track').length);
const neverCount = computed(() => filtered.value.filter((g) => g.status === 'active' && !g.confidence).length);
// Vào thẻ Theo phòng thì chọn sẵn phòng mình quản lý, không có thì phòng mình (một lần; người dùng bỏ chọn được).
let deptPicked = false;
watch([tab, rows, () => dir.users.length, () => dir.departments.length], () => {
  if (tab.value !== 'dept' || deptPicked || !rows.value.length || !dir.users.length || !dir.departments.length) return;
  deptPicked = true;
  const deputy = dir.departments.filter((d) => d.deputy_user_id === auth.user?.id).map((d) => d.id);
  const mine = [...dir.managedDeptIds(auth.user?.id), ...deputy, dir.users.find((u) => u.id === auth.user?.id)?.department_id].find((id) => rows.value.some((g) => g.department_id === id));
  if (mine && !deptId.value) deptId.value = mine;
});
watch(tab, (next, prev) => { if (prev === 'dept') { deptId.value = null; deptPicked = false; } });
const dueCount = computed(() => filtered.value.filter((g) => g.needs_checkin).length);

/** Khi đang lọc theo chữ/cấp/người thì hiện danh sách phẳng, kèm tên mục tiêu cha. */
const isFlat = computed(() => !!(search.value.trim() || level.value || ownerId.value || staleOnly.value));
const withNotes = (list) => {
  const inList = new Set(list.map((g) => g.id));
  const byId = new Map(rows.value.map((g) => [g.id, g]));
  return list.map((g) => {
    const parent = byId.get(g.parent_id);
    return parent && (isFlat.value || !inList.has(parent.id)) ? { ...g, note: `căn chỉnh vào: ${parent.title}` } : g;
  });
};
const nodesOf = (list) => (isFlat.value ? withNotes(list).map((g) => ({ ...g, kids: [] })) : buildTree(withNotes(list)));
const treeNodes = computed(() => nodesOf(filtered.value));
const deptSections = computed(() => {
  const groups = new Map();
  for (const g of filtered.value) {
    if (!groups.has(g.department_id)) groups.set(g.department_id, []);
    groups.get(g.department_id).push(g);
  }
  return [...groups]
    .map(([id, list]) => ({ id, name: list[0].department_name || 'Phòng', count: list.length, avg: average(list), nodes: nodesOf(list) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
});

function toggle(id) {
  const next = new Set(collapsed.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  collapsed.value = next;
}
function collapseAll() {
  collapsed.value = new Set(rows.value.map((g) => g.id));
}
function canAddTo(p) {
  return !p.tree_locked && (p.status === 'open' || !!meta.value?.perms.manage);
}

async function loadMeta() {
  metaLoading.value = true;
  metaError.value = '';
  try {
    const res = await goalsApi.meta();
    meta.value = { ...res, periods: res?.periods || [], perms: res?.perms || {} };
  } catch (e) {
    metaError.value = e.message;
    if (meta.value) toast.push(e.message, 'danger');
  } finally {
    metaLoading.value = false;
  }
}
async function loadList() {
  if (!meta.value) return;
  const mine = ++seq;
  loading.value = true;
  listError.value = '';
  try {
    const res = await goalsApi.list({ period_id: periodKey.value });
    if (mine === seq) rows.value = res?.rows || [];
  } catch (e) {
    if (mine === seq) {
      rows.value = [];
      listError.value = e.message;
    }
  } finally {
    if (mine === seq) loading.value = false;
  }
}

function openGoal(id) {
  setQuery({ id }, { replace: false });
}
function closeGoal() {
  setQuery({ id: '' }, { replace: false });
}
function onDetailChanged() {
  loadMeta();
  loadList();
}
function onCreated(id) {
  formOpen.value = false;
  toast.push('Đã tạo mục tiêu. Hãy thêm kết quả then chốt để đo tiến độ.', 'ok');
  onDetailChanged();
  if (id) openGoal(id);
}
function onCopied() {
  copyOpen.value = false;
  onDetailChanged();
}
function onImported() {
  importOpen.value = false;
  onDetailChanged();
}
/** Check-in từ thẻ: lấy chi tiết trước để có cờ `perm` và giá trị KR mới nhất. */
async function quickCheckin(g) {
  preparing.value = g.id;
  try {
    const res = await goalsApi.detail(g.id);
    if (res?.perm?.checkin) checkinGoal.value = res;
    else toast.push('Bạn không còn quyền check-in mục tiêu này.', 'warn');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    preparing.value = null;
  }
}
function onCheckedIn() {
  checkinGoal.value = null;
  loadList();
}
async function exportGoals() {
  try {
    await goalsApi.exportGoals(period.value.id);
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}

// Nạp danh sách khi đã có meta và mỗi lần đổi kỳ (kể cả mở bằng liên kết ?period=).
watch(() => (meta.value ? String(periodKey.value) : ''), (v) => v && loadList());

/** Liên kết trong thông báo có thể trỏ tới kỳ mới tạo: nạp lại meta nếu chưa thấy kỳ đó. */
watch(() => route.query.period, (v) => {
  if (route.path === '/goals' && Number(v) && meta.value && !period.value) loadMeta();
});

onMounted(() => {
  dir.load();
  loadMeta();
});
</script>

<style scoped>
.go-select { width: 190px; }
.go-tools { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 8px; }
.go-check { display: flex; align-items: center; gap: 6px; font-size: 13px; }
.go-views { display: flex; gap: 6px; }
.go-note { margin: 0 0 10px; font-size: 12.5px; }
.go-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
.go-tree-actions { display: flex; justify-content: flex-end; gap: 6px; margin-bottom: 6px; }
.go-tree { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); margin-bottom: 14px; overflow: hidden; }
.go-dept { display: flex; flex-wrap: wrap; gap: 10px; padding: 10px 14px; background: var(--surface-2); border-bottom: 1px solid var(--border); }
.go-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(380px, 100%), 1fr)); gap: 14px; }
.go-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 14px; display: flex; flex-direction: column; gap: 8px; font-size: 13.5px; }
.go-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.go-title { flex: 1 1 160px; border: none; background: transparent; padding: 0; text-align: left; font-weight: 700; color: var(--ink); cursor: pointer; }
.go-title:hover { color: var(--accent); }
.go-kr { display: flex; align-items: center; justify-content: space-between; gap: 10px; border-top: 1px solid var(--border); padding-top: 7px; }
.go-kr-bar { flex: 0 0 140px; }
@media (max-width: 900px) { .go-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .go-select { width: 100%; } }
</style>

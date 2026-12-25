<template>
  <div>
    <nav class="bv-crumb no-print">
      <RouterLink to="/dashboard">Bảng điều hành</RouterLink> /
      <RouterLink to="/dashboard/boards">Bảng tùy chỉnh</RouterLink>
      <template v-if="board"> / <span>{{ board.name }}</span></template>
    </nav>

    <PageHeader :title="board?.name || 'Bảng điều hành'" :subtitle="subtitle">
      <template v-if="board" #actions>
        <BaseButton variant="secondary" size="sm" class="no-print" :loading="dataLoading" @click="loadData">
          <AppIcon name="refresh" :size="14" /><span>Làm mới</span>
        </BaseButton>
        <BaseButton variant="ghost" size="sm" class="no-print" @click="printPage">
          <AppIcon name="printer" :size="14" /><span>In</span>
        </BaseButton>
        <BaseButton variant="ghost" size="sm" class="no-print" :loading="pinning" :aria-pressed="isHome" @click="toggleHome">
          <AppIcon name="pin" :size="14" /><span>{{ isHome ? 'Bỏ trang chủ' : 'Đặt làm trang chủ' }}</span>
        </BaseButton>
        <BaseButton v-if="board.can_edit" variant="primary" size="sm" class="no-print" @click="editorOpen = true">Sửa / chia sẻ</BaseButton>
        <BaseButton v-if="board.can_edit" variant="danger" size="sm" class="no-print" @click="delOpen = true">Xóa</BaseButton>
      </template>
    </PageHeader>

    <StateView
      :state="loading ? 'loading' : notFound ? 'not-found' : errorMsg && !data ? 'error' : 'ready'"
      :title="notFound ? errorMsg : ''"
      :message="notFound ? '' : errorMsg"
      @retry="load"
    >
      <template v-if="board">
        <p v-if="board.description" class="bv-desc">{{ board.description }}</p>

        <div class="bv-filters no-print">
          <NSelect :value="preset" :options="BOARD_PRESETS" style="width: 160px" @update:value="setPreset" />
          <NSelect
            v-if="depts.length > 1 || filter.dept"
            :value="deptId"
            :options="deptOptions"
            clearable
            :placeholder="seesAll ? 'Toàn Ban' : 'Các phòng tôi phụ trách'"
            style="width: 240px"
            @update:value="setDept"
          />
        </div>

        <div v-if="errorMsg" class="bv-err" role="alert">{{ errorMsg }}</div>

        <div v-if="data" class="bv-grid">
          <div v-for="(w, i) in board.widgets" :key="`${w.key}-${i}`" :class="{ 'bv-full': w.size === 'full' }">
            <WidgetProjects v-if="w.key === 'projects'" :dept-id="deptId" />
            <WidgetKpiRank v-else-if="w.key === 'kpi_rank'" />
            <WidgetQuery v-else-if="w.key === 'query'" :config="w.query" :range="presetRange(preset)" :dept-id="deptId" />
            <DashboardWidgets
              v-else
              :widget-key="w.key"
              :title="labelOf(w.key)"
              :dash="data.dashboard"
              :dash-error="data.dashboard_error || ''"
              :my-work="data.my_work || []"
              :my-work-error="data.my_work_error || ''"
            />
          </div>
        </div>
        <div v-if="data && !board.widgets.length" class="faint">Bảng chưa có widget nào.</div>
        <p class="faint bv-note">Số liệu tính theo quyền của bạn — mỗi người mở bảng này có thể thấy con số khác nhau.</p>
      </template>
    </StateView>

    <DashboardBoardEditor :open="editorOpen" :board="board" :library="library" :sources="sources" @close="editorOpen = false" @saved="onSaved" />
    <ConfirmModal
      :open="delOpen"
      title="Xóa bảng điều hành"
      :message="board ? `Xóa bảng “${board.name}”? Người được chia sẻ cũng sẽ không xem được nữa.` : ''"
      ok-text="Xóa bảng"
      danger
      :loading="deleting"
      @close="delOpen = false"
      @confirm="remove"
    />
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { NSelect } from 'naive-ui';
import { dashboardApi } from '@/api/dashboard';
import { useToastStore } from '@/stores/toast';
import { useUrlState } from '@/composables/useUrlState';
import { fmtDate, fmtDateTime } from '@/utils/format';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import DashboardWidgets from './DashboardWidgets.vue';
import DashboardBoardEditor from './DashboardBoardEditor.vue';
import WidgetProjects from './WidgetProjects.vue';
import WidgetKpiRank from './WidgetKpiRank.vue';
import WidgetQuery from './WidgetQuery.vue';
import { portalApi } from '@/api/portal';
import { BOARD_PRESETS, presetRange } from './boardUtils';

const toast = useToastStore();
// Rỗng = dùng kỳ mặc định của bảng.
const { state: filter, sync, route, router } = useUrlState(
  { preset: '', dept: '' },
  { validators: { preset: BOARD_PRESETS.map((p) => p.value) } }
);

const board = ref(null);
const data = ref(null);
const library = ref([]);
const sources = ref([]);
const homeId = ref(null);
const pinning = ref(false);
const isHome = computed(() => !!board.value && homeId.value === board.value.id);

async function toggleHome() {
  pinning.value = true;
  try {
    const res = await portalApi.savePrefs({ home_board_id: isHome.value ? null : board.value.id });
    homeId.value = res?.home_board_id ?? null;
    toast.push(isHome.value ? 'Bảng này sẽ mở khi bạn vào Bảng điều hành.' : 'Đã trả về bảng chung.', 'success');
  } catch (e) {
    toast.push(e.message || 'Không lưu được.', 'danger');
  } finally {
    pinning.value = false;
  }
}
const depts = ref([]);
const seesAll = ref(false);
const loading = ref(true);
const dataLoading = ref(false);
const notFound = ref(false);
const errorMsg = ref('');
const editorOpen = ref(false);
const delOpen = ref(false);
const deleting = ref(false);

const preset = computed(() => filter.preset || board.value?.preset || 'month');
const deptId = computed(() => Number(filter.dept) || null);
const deptOptions = computed(() => {
  const ids = new Set(depts.value.map((d) => d.id));
  return depts.value.map((d) => ({ value: d.id, label: d.parent_id && ids.has(d.parent_id) ? `— ${d.name}` : d.name }));
});
const labelOf = (k) => library.value.find((x) => x.key === k)?.label || k;

const subtitle = computed(() => {
  const b = board.value;
  if (!b) return '';
  const parts = [b.can_edit ? 'Bảng của bạn' : `Của ${b.owner_name || 'người khác'}`];
  if (data.value?.range) parts.push(`${data.value.scope?.label || ''} · ${fmtDate(data.value.range.from)} – ${fmtDate(data.value.range.to)}`);
  if (data.value) parts.push(`Cập nhật ${fmtDateTime(data.value.generated_at)}`);
  return parts.join(' · ');
});

// Chỉ nhận kết quả của lần gọi mới nhất (đổi bộ lọc / đổi bảng liên tiếp).
let seq = 0;

async function loadData() {
  const id = board.value?.id;
  if (!id) return;
  const mine = ++seq;
  dataLoading.value = true;
  errorMsg.value = '';
  try {
    const res = await dashboardApi.boardData(id, { ...presetRange(preset.value), department_id: deptId.value || undefined });
    if (mine !== seq) return;
    data.value = res;
    board.value = res.board;
    if (res.scope) {
      seesAll.value = res.scope.all;
      depts.value = res.scope.departments;
    }
  } catch (e) {
    if (mine !== seq) return;
    data.value = null;
    errorMsg.value = e.message || 'Không tải được số liệu của bảng.';
  } finally {
    if (mine === seq) dataLoading.value = false;
  }
}

async function load() {
  const id = route.params.id;
  const mine = ++seq;
  loading.value = true;
  notFound.value = false;
  errorMsg.value = '';
  board.value = null;
  data.value = null;
  depts.value = [];
  try {
    const [detail, lib, extra, prefs] = await Promise.all([
      dashboardApi.boardDetail(id),
      dashboardApi.widgets(),
      dashboardApi.extraWidgets().catch(() => null),
      portalApi.prefs().catch(() => null)
    ]);
    if (mine !== seq) return;
    board.value = detail;
    library.value = [...lib, ...(extra?.widgets || [])];
    sources.value = extra?.sources || [];
    homeId.value = prefs?.home_board_id ?? null;
    await loadData();
  } catch (e) {
    if (mine !== seq) return;
    notFound.value = e.status === 404;
    errorMsg.value = e.message || 'Không tải được bảng điều hành.';
  } finally {
    if (board.value?.id === Number(id) || mine === seq) loading.value = false;
  }
}

const setPreset = (v) => sync({ preset: v === board.value?.preset ? '' : v });
const setDept = (v) => sync({ dept: v ? String(v) : '' });

watch(() => route.params.id, (id) => { if (id && route.name === 'dashboard-board') load(); }, { immediate: true });
watch(() => [filter.preset, filter.dept], () => { if (route.name === 'dashboard-board') loadData(); });

function onSaved() {
  editorOpen.value = false;
  loadData(); // đọc lại để hiện đúng danh sách chia sẻ máy chủ đã lưu
}

async function remove() {
  deleting.value = true;
  try {
    await dashboardApi.deleteBoard(board.value.id);
    delOpen.value = false;
    toast.push('Đã xóa bảng điều hành.', 'success');
    router.replace('/dashboard/boards');
  } catch (e) {
    toast.push(e.message, 'error');
  } finally {
    deleting.value = false;
  }
}

function printPage() { window.print(); }
</script>

<style scoped>
.bv-crumb { font-size: 12.5px; color: var(--ink-faint); margin-bottom: 8px; }
.bv-crumb a { color: var(--accent-strong); }
.bv-desc { margin: -8px 0 14px; font-size: 13.5px; color: var(--ink-soft); white-space: pre-line; }
.bv-filters { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 14px; }
.bv-err { color: var(--danger); font-size: 13px; margin-bottom: 12px; }
.bv-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.bv-grid > div { min-width: 0; }
.bv-full { grid-column: 1 / -1; }
.bv-note { font-size: 12px; margin-top: 16px; }
@media (max-width: 960px) { .bv-grid { grid-template-columns: 1fr; } }
@media print { .no-print { display: none !important; } .bv-grid { grid-template-columns: 1fr; } }
</style>

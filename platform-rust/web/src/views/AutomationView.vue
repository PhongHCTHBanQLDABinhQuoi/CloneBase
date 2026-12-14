<template>
  <div>
    <PageHeader
      title="Tự động hóa &amp; Luật sự kiện"
      subtitle="Thiết lập luật kích hoạt theo sự kiện nghiệp vụ, gửi thông báo tự động, webhook nội bộ và nhật ký chạy"
      badge="automation"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton @click="createOpen = true">
          <AppIcon name="plus" :size="16" />
          <span>Tạo luật tự động</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Tổng luật tự động" :value="rules.length" icon="zap" tone="accent" hint="Đang cấu hình" />
      <StatTile label="Đang kích hoạt" :value="enabledCount" icon="check" tone="ok" hint="Tự chạy theo sự kiện" />
      <StatTile label="Lần chạy gần đây" :value="runs.length" icon="clock" tone="info" hint="Nhật ký thực thi" />
      <StatTile label="Mẫu gợi ý" :value="templates.length" icon="list" tone="warn" hint="Có thể áp dụng nhanh" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục tự động hóa" />

    <FilterBar v-model="search" placeholder="Tìm tên luật, mã sự kiện, trạng thái...">
      <NSelect v-if="activeTab === 'rules'" v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc trạng thái" class="filter-sel" />
    </FilterBar>

    <div v-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được dữ liệu tự động hóa:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-else-if="loading" :count="4" :height="58" />

    <EmptyState
      v-else-if="!filteredRows.length"
      icon="zap"
      :title="search || statusFilter !== 'all' ? 'Không có bản ghi phù hợp' : 'Chưa có luật tự động nào'"
      description="Tạo luật kích hoạt theo sự kiện hoặc chọn từ thư viện mẫu gợi ý."
    >
      <template #action>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
          <BaseButton v-if="search || statusFilter !== 'all'" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
          <BaseButton size="sm" @click="createOpen = true">Tạo luật tự động</BaseButton>
        </div>
      </template>
    </EmptyState>

    <DataTable
      v-else
      :columns="activeColumns"
      :rows="filteredRows"
      :selected-key="detail?.id ?? null"
      @row-click="openDetail"
    >
      <template #cell-name="{ row }">
        <div class="cell-primary">{{ row.name || row.rule_name || row.title || `Luật #${row.id}` }}</div>
        <div class="faint cell-sub">{{ row.event || row.trigger_event || '—' }}</div>
      </template>
      <template #cell-created_at="{ value }"><span class="mono">{{ formatDate(value) }}</span></template>
      <template #cell-enabled="{ row }">
        <StatusChip :tone="row.enabled ? 'done' : 'todo'">{{ row.enabled ? 'Đang bật' : 'Tạm tắt' }}</StatusChip>
      </template>
      <template #cell-status="{ value }">
        <StatusChip :tone="value === 'ok' || value === 'done' ? 'done' : (value === 'failed' ? 'danger' : 'review')">
          {{ value === 'ok' || value === 'done' ? 'Thành công' : (value === 'failed' ? 'Lỗi' : (value || 'Sẵn sàng')) }}
        </StatusChip>
      </template>
    </DataTable>

    <DetailDrawer :open="drawerOpen" :title="detail?.name || detail?.rule_name || 'Chi tiết tự động hóa'" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 16.5px; font-weight: 700; margin: 0">{{ detail?.name || detail?.rule_name || detail?.title || 'Chi tiết tự động hóa' }}</h3>
          <div v-if="detail" style="display: flex; align-items: center; gap: 8px; margin-top: 6px">
            <StatusChip v-if="detail.enabled != null" :tone="detail.enabled ? 'done' : 'todo'">{{ detail.enabled ? 'Đang bật' : 'Tạm tắt' }}</StatusChip>
            <span class="mono">{{ detail.event || detail.trigger_event || '' }}</span>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="3" :height="48" />
      <div v-else-if="detail" class="kv-list">
        <div class="kv"><span class="kv-k">Sự kiện</span><span class="kv-v mono">{{ detail.event || detail.trigger_event || '—' }}</span></div>
        <div v-if="detail.description" class="kv"><span class="kv-k">Mô tả</span><span class="kv-v">{{ detail.description }}</span></div>
        <div v-if="detail.actions?.length" class="kv"><span class="kv-k">Số hành động</span><span class="kv-v tabular">{{ detail.actions.length }} bước</span></div>
        <div v-if="detail.error" class="kv"><span class="kv-k">Thông báo lỗi</span><span class="kv-v">{{ detail.error }}</span></div>
      </div>

      <template #footer>
        <template v-if="activeTab === 'rules' && detail">
          <BaseButton variant="secondary" size="sm" :loading="acting" @click="ruleAct('toggle')">
            {{ detail.enabled ? 'Tạm tắt luật' : 'Bật luật' }}
          </BaseButton>
          <BaseButton variant="ok" size="sm" :loading="acting" @click="ruleAct('test')">Chạy thử</BaseButton>
        </template>
        <template v-else-if="activeTab === 'runs' && detail?.status === 'failed'">
          <BaseButton variant="accent" size="sm" :loading="acting" @click="retryRun">Chạy lại</BaseButton>
        </template>
      </template>
    </DetailDrawer>

    <BaseModal :open="createOpen" title="Tạo luật tự động mới" @close="createOpen = false">
      <form id="auto-create-form" @submit.prevent="submitCreate">
        <div class="field-group">
          <label for="au-name">Tên luật tự động *</label>
          <NInput v-model:value="form.name" placeholder="VD: Thông báo khi có đơn nghỉ phép mới" :input-props="{ id: 'au-name', required: true }" />
        </div>
        <div class="field-group">
          <label for="au-ev">Sự kiện kích hoạt *</label>
          <NSelect v-model:value="form.event" filterable :options="eventOptions" placeholder="Chọn sự kiện hệ thống..." :input-props="{ id: 'au-ev' }" />
        </div>
        <div class="field-group">
          <label for="au-title">Tiêu đề thông báo tự động *</label>
          <NInput v-model:value="form.notify_title" placeholder="VD: Có hồ sơ mới cần xem xét" :input-props="{ id: 'au-title', required: true }" />
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="au-desc">Mô tả luật</label>
          <NInput v-model:value="form.description" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" placeholder="Ghi chú mục đích luật tự động..." :input-props="{ id: 'au-desc' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="auto-create-form" :loading="creating">Lưu luật</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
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
const toast = useToastStore();

const activeTab = ref('rules');
const search = ref('');
const statusFilter = ref('all');
const loading = ref(false);
const loadError = ref('');

const rules = ref([]);
const runs = ref([]);
const templates = ref([]);
const metaEvents = ref([]);

const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);

const createOpen = ref(false);
const creating = ref(false);
const form = reactive({ name: '', event: 'timeoff.created', notify_title: '', description: '' });

const navTabs = [
  { key: 'rules', label: 'Luật tự động' },
  { key: 'runs', label: 'Nhật ký chạy' },
  { key: 'templates', label: 'Mẫu gợi ý' }
];

const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Đang bật', value: 'enabled' },
  { label: 'Tạm tắt', value: 'disabled' }
];

const ruleCols = [
  { key: 'name', label: 'Tên luật / Sự kiện' },
  { key: 'created_at', label: 'Ngày tạo' },
  { key: 'enabled', label: 'Trạng thái' }
];

const runCols = [
  { key: 'name', label: 'Lần chạy / Sự kiện' },
  { key: 'created_at', label: 'Thời điểm' },
  { key: 'status', label: 'Kết quả' }
];

const tplCols = [
  { key: 'name', label: 'Mẫu tự động hóa' },
  { key: 'description', label: 'Mô tả' }
];

const activeColumns = computed(() => {
  if (activeTab.value === 'runs') return runCols;
  if (activeTab.value === 'templates') return tplCols;
  return ruleCols;
});

const enabledCount = computed(() => rules.value.filter((r) => !!r.enabled).length);
const eventOptions = computed(() => {
  if (metaEvents.value.length) return metaEvents.value.map((e) => ({ label: `${e.label || e.name} (${e.key || e.event})`, value: e.key || e.event }));
  return [
    { label: 'Đơn nghỉ phép mới (timeoff.created)', value: 'timeoff.created' },
    { label: 'Công việc hoàn thành (tasks.done)', value: 'tasks.done' },
    { label: 'Đề xuất được duyệt (requests.approved)', value: 'requests.approved' }
  ];
});

const filteredRows = computed(() => {
  const list = activeTab.value === 'runs' ? runs.value : (activeTab.value === 'templates' ? templates.value : rules.value);
  const q = search.value.trim().toLowerCase();
  return list.filter((r) => {
    if (activeTab.value === 'rules' && statusFilter.value !== 'all') {
      if (statusFilter.value === 'enabled' && !r.enabled) return false;
      if (statusFilter.value === 'disabled' && r.enabled) return false;
    }
    if (!q) return true;
    return JSON.stringify(r).toLowerCase().includes(q);
  });
});

function formatDate(s) {
  if (!s) return '—';
  const p = String(s).slice(0, 10).split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s;
}
function resetFilters() {
  search.value = '';
  statusFilter.value = 'all';
}

function loadSample() {
  rules.value = [
    { id: 1, name: 'Nhắc duyệt đơn nghỉ phép quá 24h (mẫu)', event: 'timeoff.created', enabled: true, created_at: '2026-12-11', actions: [{ type: 'notify' }] }
  ];
  runs.value = [
    { id: 11, name: 'Thực thi luật #1 — Gửi thông báo nội bộ (mẫu)', event: 'timeoff.created', created_at: '2026-12-12', status: 'ok' }
  ];
  templates.value = [
    { id: 'tpl-1', name: 'Thông báo tự động khi giao việc mới (mẫu)', description: 'Gửi thông báo tới người phụ trách ngay khi có đầu việc.' }
  ];
}

async function loadTab() {
  loadError.value = '';
  loading.value = true;
  if (auth.previewMode) {
    loadSample();
    loading.value = false;
    return;
  }
  try {
    if (activeTab.value === 'runs') {
      const res = await api.get('/api/automation/runs');
      runs.value = Array.isArray(res) ? res : (res?.runs || res?.items || []);
    } else if (activeTab.value === 'templates') {
      const res = await api.get('/api/automation/templates');
      templates.value = Array.isArray(res) ? res : (res?.templates || res?.items || []);
    } else {
      const res = await api.get('/api/automation/rules');
      rules.value = Array.isArray(res) ? res : (res?.rules || res?.items || []);
    }
  } catch (e) {
    loadError.value = e?.message || 'Không tải được dữ liệu tự động hóa';
  } finally {
    loading.value = false;
  }
}

async function loadAll() {
  if (auth.previewMode) {
    loadSample();
    return;
  }
  api.get('/api/automation/meta').then((m) => { if (m?.events) metaEvents.value = m.events; }).catch(() => {});
  await loadTab();
}

async function openDetail(row) {
  detail.value = row;
  drawerOpen.value = true;
  if (auth.previewMode || activeTab.value !== 'rules') return;
  detailLoading.value = true;
  try {
    detail.value = await api.get(`/api/automation/rules/${row.id}`);
  } catch {
    detail.value = row;
  } finally {
    detailLoading.value = false;
  }
}

async function ruleAct(act) {
  if (!detail.value?.id) return;
  if (auth.previewMode) {
    if (act === 'toggle') detail.value.enabled = !detail.value.enabled;
    toast.push('Chế độ xem mẫu: đã cập nhật luật.', 'ok');
    return;
  }
  acting.value = true;
  try {
    await api.post(`/api/automation/rules/${detail.value.id}/${act}`, {});
    toast.push(act === 'toggle' ? 'Đã đổi trạng thái luật' : 'Đã chạy thử nghiệm luật', 'ok');
    drawerOpen.value = false;
    await loadTab();
  } catch (e) {
    toast.push(e?.message || 'Thao tác không thành công', 'danger');
  } finally {
    acting.value = false;
  }
}

async function retryRun() {
  if (!detail.value?.id || auth.previewMode) return;
  acting.value = true;
  try {
    await api.post(`/api/automation/runs/${detail.value.id}/retry`, {});
    toast.push('Đã kích hoạt chạy lại', 'ok');
    drawerOpen.value = false;
    await loadTab();
  } catch (e) {
    toast.push(e?.message || 'Không chạy lại được', 'danger');
  } finally {
    acting.value = false;
  }
}

async function submitCreate() {
  if (auth.previewMode) {
    createOpen.value = false;
    toast.push('Chế độ xem mẫu: đã đóng.', 'ok');
    return;
  }
  if (!form.name.trim() || !form.notify_title.trim()) return;
  creating.value = true;
  try {
    await api.post('/api/automation/rules', {
      name: form.name.trim(),
      event: form.event,
      description: form.description || '',
      conditions: { match: 'all', groups: [] },
      actions: [{ type: 'notify', config: { recipients: [{ kind: 'field', field: 'actor_id' }], title: form.notify_title.trim(), body: form.description || '', link: '/' } }]
    });
    toast.push('Đã tạo luật tự động', 'ok');
    createOpen.value = false;
    form.name = '';
    form.notify_title = '';
    form.description = '';
    await loadTab();
  } catch (e) {
    toast.push(e?.message || 'Không lưu được luật', 'danger');
  } finally {
    creating.value = false;
  }
}

watch(activeTab, loadTab);
onMounted(loadAll);
</script>

<style scoped>
.stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
.filter-sel { width: 190px; }
.cell-primary { font-weight: 600; color: var(--ink); }
.cell-sub { margin-top: 2px; }
.kv-list { display: flex; flex-direction: column; }
.kv { display: flex; gap: 14px; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.kv-k { width: 120px; flex-shrink: 0; color: var(--ink-faint); font-weight: 500; }
.kv-v { flex: 1; color: var(--ink); }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .filter-sel { width: 100%; } }
</style>

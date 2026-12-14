<template>
  <div>
    <PageHeader
      title="Tuyển dụng nhân sự"
      subtitle="Đề xuất nhu cầu tuyển dụng, tin đăng vị trí, vòng phỏng vấn và tiếp nhận ứng viên (vỏ phi-PII)"
      badge="recruit"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadTab">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton @click="createOpen = true">
          <AppIcon name="plus" :size="16" />
          <span>Tạo yêu cầu tuyển dụng</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Vị trí đang mở" :value="jobs.length" icon="briefcase" tone="accent" hint="Đợt tuyển dụng" />
      <StatTile label="Vòng phỏng vấn" :value="interviews.length" icon="clock" tone="info" hint="Lịch đánh giá" />
      <StatTile label="Tổng chỉ tiêu" :value="totalTarget" icon="users" tone="ok" hint="Theo kế hoạch" />
      <StatTile label="Trạng thái API" :value="plannedNotice ? 'Chờ backend' : 'Sẵn sàng'" icon="shield" :tone="plannedNotice ? 'warn' : 'ok'" hint="/api/recruit/*" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục tuyển dụng" />

    <FilterBar v-model="search" placeholder="Tìm vị trí tuyển dụng, phòng đề xuất...">
      <NSelect v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc trạng thái" class="filter-sel" />
    </FilterBar>

    <div v-if="plannedNotice" class="info-banner" role="status">
      <AppIcon name="alert" :size="16" />
      <div style="flex: 1">
        <strong>Phân hệ Tuyển dụng đang chờ port backend sang Rust:</strong>
        <span> Giao diện và biểu mẫu đã dựng hoàn chỉnh; hỗ trợ xem trước qua <code>?preview=sample</code>.</span>
      </div>
    </div>

    <div v-else-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được dữ liệu tuyển dụng:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-if="loading" :count="4" :height="58" />

    <EmptyState
      v-else-if="!plannedNotice && !loadError && !filteredRows.length"
      icon="briefcase"
      title="Chưa có dữ liệu tuyển dụng"
      description="Nhấn Tạo yêu cầu tuyển dụng để đề xuất nhu cầu nhân sự mới."
    >
      <template #action>
        <BaseButton size="sm" @click="createOpen = true">Tạo yêu cầu tuyển dụng</BaseButton>
      </template>
    </EmptyState>

    <DataTable v-else-if="filteredRows.length" :columns="activeColumns" :rows="filteredRows" :selected-key="detail?.id ?? null" @row-click="openDetail">
      <template #cell-title="{ row }">
        <div class="cell-primary">{{ row.title }}</div>
        <div class="faint cell-sub">{{ row.department_name || 'Nội bộ' }}</div>
      </template>
      <template #cell-deadline="{ value }"><span class="mono">{{ formatDate(value) }}</span></template>
      <template #cell-status="{ value }">
        <StatusChip :tone="value === 'done' || value === 'closed' ? 'done' : 'doing'">{{ statusLabel(value) }}</StatusChip>
      </template>
    </DataTable>

    <DetailDrawer :open="drawerOpen" :title="detail?.title || 'Chi tiết yêu cầu tuyển dụng'" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 16.5px; font-weight: 700; margin: 0">{{ detail?.title || 'Chi tiết yêu cầu' }}</h3>
          <div v-if="detail" style="display: flex; align-items: center; gap: 8px; margin-top: 6px">
            <StatusChip :tone="detail.status === 'done' ? 'done' : 'doing'">{{ statusLabel(detail.status) }}</StatusChip>
          </div>
        </div>
      </template>
      <div v-if="detail" class="kv-list">
        <div class="kv"><span class="kv-k">Phòng đề xuất</span><span class="kv-v">{{ detail.department_name || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Chỉ tiêu</span><span class="kv-v tabular">{{ detail.target_count ?? '—' }}</span></div>
        <div class="kv"><span class="kv-k">Hạn tiếp nhận</span><span class="kv-v mono">{{ formatDate(detail.deadline) }}</span></div>
        <div v-if="detail.reason" class="kv"><span class="kv-k">Yêu cầu</span><span class="kv-v">{{ detail.reason }}</span></div>
      </div>
      <template #footer>
        <span class="faint">Giao diện phi-PII, thao tác theo quyền backend khi kích hoạt</span>
      </template>
    </DetailDrawer>

    <BaseModal :open="createOpen" title="Tạo yêu cầu tuyển dụng" @close="createOpen = false">
      <form id="rc-create-form" @submit.prevent="submitCreate">
        <div class="field-group">
          <label for="rc-title">Vị trí cần tuyển *</label>
          <NInput v-model:value="form.title" placeholder="VD: Chuyên viên quản lý dự án đầu tư" :input-props="{ id: 'rc-title', required: true }" />
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="rc-dept">Phòng / Bộ phận</label>
            <NInput v-model:value="form.department_name" placeholder="VD: Phòng KT-DA" :input-props="{ id: 'rc-dept' }" />
          </div>
          <div class="field-group">
            <label for="rc-cnt">Số lượng chỉ tiêu</label>
            <NInput v-model:value="form.target_count" placeholder="VD: 1" :input-props="{ id: 'rc-cnt', type: 'number', min: '1' }" />
          </div>
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="rc-reason">Mô tả yêu cầu công việc</label>
          <NInput v-model:value="form.reason" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" placeholder="Tiêu chuẩn năng lực và mô tả vị trí..." :input-props="{ id: 'rc-reason' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="rc-create-form" :loading="creating">Gửi yêu cầu</BaseButton>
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

const activeTab = ref('jobs');
const search = ref('');
const statusFilter = ref('all');
const loading = ref(false);
const loadError = ref('');
const plannedNotice = ref(false);

const jobs = ref([]);
const interviews = ref([]);
const drawerOpen = ref(false);
const detail = ref(null);
const createOpen = ref(false);
const creating = ref(false);
const form = reactive({ title: '', department_name: '', target_count: '1', reason: '' });

const navTabs = [
  { key: 'jobs', label: 'Vị trí đang mở' },
  { key: 'interviews', label: 'Lịch phỏng vấn' }
];
const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Đang tuyển', value: 'doing' },
  { label: 'Hoàn tất', value: 'done' }
];
const jobCols = [
  { key: 'title', label: 'Vị trí / Phòng đề xuất' },
  { key: 'target_count', label: 'Chỉ tiêu', align: 'right', width: '100px' },
  { key: 'deadline', label: 'Hạn nộp' },
  { key: 'status', label: 'Trạng thái' }
];
const intCols = [
  { key: 'title', label: 'Đợt phỏng vấn' },
  { key: 'deadline', label: 'Ngày tổ chức' },
  { key: 'status', label: 'Trạng thái' }
];

const activeColumns = computed(() => (activeTab.value === 'interviews' ? intCols : jobCols));
const totalTarget = computed(() => jobs.value.reduce((s, j) => s + (parseInt(j.target_count, 10) || 0), 0));
const filteredRows = computed(() => {
  const list = activeTab.value === 'interviews' ? interviews.value : jobs.value;
  const q = search.value.trim().toLowerCase();
  return list.filter((r) => {
    if (statusFilter.value !== 'all' && r.status !== statusFilter.value) return false;
    return !q || JSON.stringify(r).toLowerCase().includes(q);
  });
});

function statusLabel(s) { return ({ doing: 'Đang tuyển', done: 'Đã đóng', open: 'Đang mở' })[s] || s || 'Đang mở'; }
function formatDate(s) { if (!s) return '—'; const p = String(s).slice(0, 10).split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s; }

function loadSample() {
  jobs.value = [{ id: 1, title: 'Kỹ sư giám sát công trình dân dụng (vỏ mẫu phi-PII)', department_name: 'Phòng KT-DA', target_count: 2, deadline: '2026-12-30', status: 'doing', reason: 'Nhu cầu giám sát công trình năm 2027.' }];
  interviews.value = [{ id: 10, title: 'Phỏng vấn chuyên môn đợt 1 (mẫu)', department_name: 'Hội đồng tuyển dụng', deadline: '2027-01-05', status: 'doing' }];
}

async function loadTab() {
  loadError.value = '';
  plannedNotice.value = false;
  loading.value = true;
  if (auth.previewMode) { loadSample(); loading.value = false; return; }
  try {
    const ep = activeTab.value === 'interviews' ? '/api/recruit/interviews' : '/api/recruit/jobs';
    const res = await api.get(ep);
    const list = Array.isArray(res) ? res : (res?.jobs || res?.interviews || res?.items || []);
    if (activeTab.value === 'interviews') interviews.value = list;
    else jobs.value = list;
  } catch (e) {
    if ([404, 501, 502].includes(e?.status)) plannedNotice.value = true;
    else loadError.value = e?.message || 'Lỗi tải dữ liệu';
  } finally {
    loading.value = false;
  }
}

function openDetail(row) { detail.value = row; drawerOpen.value = true; }

async function submitCreate() {
  if (auth.previewMode) { createOpen.value = false; toast.push('Chế độ xem mẫu: đã đóng.', 'ok'); return; }
  if (!form.title.trim()) return;
  creating.value = true;
  try {
    await api.post('/api/recruit/jobs', { ...form, target_count: Number(form.target_count || 1) });
    toast.push('Đã tạo yêu cầu tuyển dụng', 'ok');
    createOpen.value = false;
    form.title = '';
    await loadTab();
  } catch (e) {
    toast.push(e?.message || 'Chưa gửi được yêu cầu', 'danger');
  } finally {
    creating.value = false;
  }
}

watch(activeTab, loadTab);
onMounted(loadTab);
</script>

<style scoped>
.stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
.filter-sel { width: 190px; }
.cell-primary { font-weight: 600; color: var(--ink); }
.cell-sub { margin-top: 2px; }
.info-banner { padding: 13px 16px; border-radius: var(--r); border: 1px solid var(--info-border); border-left: 4px solid var(--info); background: var(--info-soft); color: var(--info); display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 16px; font-size: 13.5px; }
.kv-list { display: flex; flex-direction: column; }
.kv { display: flex; gap: 14px; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.kv-k { width: 120px; flex-shrink: 0; color: var(--ink-faint); font-weight: 500; }
.kv-v { flex: 1; color: var(--ink); }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .filter-sel { width: 100%; } }
</style>

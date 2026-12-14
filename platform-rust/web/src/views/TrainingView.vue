<template>
  <div>
    <PageHeader
      title="Đào tạo &amp; Bồi dưỡng"
      subtitle="Quản lý khóa học nội bộ, tài liệu phổ biến quy chế, kế hoạch đào tạo năm và kết quả học tập"
      badge="training"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton v-if="canManageTraining" @click="createOpen = true">
          <AppIcon name="plus" :size="16" />
          <span>Tạo khóa học</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Tổng khóa học" :value="courses.length" icon="book" tone="accent" hint="Đang mở & dự thảo" />
      <StatTile label="Khóa của tôi" :value="myCourses.length" icon="userCheck" tone="info" hint="Đang theo học" />
      <StatTile label="Kế hoạch đào tạo" :value="plans.length" icon="calendar" tone="ok" hint="Theo năm công tác" />
      <StatTile label="Chờ chấm bài" :value="counts.grading ?? 0" icon="clock" tone="warn" hint="Bài kiểm tra" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục đào tạo" />

    <FilterBar v-model="search" placeholder="Tìm mã khóa, tên khóa học, chuyên đề...">
      <NSelect v-if="activeTab === 'courses'" v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc trạng thái" class="filter-sel" />
    </FilterBar>

    <div v-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được dữ liệu đào tạo:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-else-if="loading" :count="4" :height="58" />

    <EmptyState
      v-else-if="!filteredRows.length"
      icon="book"
      :title="search || statusFilter !== 'all' ? 'Không có khóa học phù hợp' : 'Chưa có dữ liệu trong mục này'"
      description="Tạo khóa học mới hoặc đăng ký tham gia các khóa đang mở."
    >
      <template #action>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
          <BaseButton v-if="search || statusFilter !== 'all'" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
          <BaseButton v-if="canManageTraining" size="sm" @click="createOpen = true">Tạo khóa học</BaseButton>
        </div>
      </template>
    </EmptyState>

    <DataTable
      v-else
      :columns="activeColumns"
      :rows="filteredRows"
      :selected-key="detailCourse?.id ?? null"
      @row-click="openDetail"
    >
      <template #cell-title="{ row }">
        <div class="cell-primary">{{ row.title || row.name }}</div>
        <div class="faint cell-sub">{{ row.code || `#${row.id}` }}{{ row.category ? ` · ${row.category}` : '' }}</div>
      </template>
      <template #cell-hours="{ value }">
        <span class="tabular">{{ value ? `${value} giờ` : '—' }}</span>
      </template>
      <template #cell-status="{ value }">
        <StatusChip :tone="statusTone(value)">{{ statusLabel(value) }}</StatusChip>
      </template>
    </DataTable>

    <!-- Ngăn chi tiết khóa học -->
    <DetailDrawer :open="drawerOpen" :title="detailCourse?.title || 'Chi tiết khóa học'" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 16.5px; font-weight: 700; margin: 0">{{ detailCourse?.title || 'Chi tiết khóa học' }}</h3>
          <div v-if="detailCourse" style="display: flex; align-items: center; gap: 8px; margin-top: 6px; flex-wrap: wrap">
            <span class="mono">{{ detailCourse.code || `#${detailCourse.id}` }}</span>
            <StatusChip :tone="statusTone(detailCourse.status)">{{ statusLabel(detailCourse.status) }}</StatusChip>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="3" :height="48" />
      <div v-else-if="detailCourse">
        <div class="kv-list">
          <div class="kv"><span class="kv-k">Phân loại</span><span class="kv-v">{{ detailCourse.kind === 'policy' ? 'Tài liệu / Quy chế' : 'Khóa đào tạo' }}</span></div>
          <div class="kv"><span class="kv-k">Thời lượng</span><span class="kv-v tabular">{{ detailCourse.hours ? `${detailCourse.hours} giờ` : '—' }}</span></div>
          <div v-if="detailCourse.enrolled != null" class="kv"><span class="kv-k">Học viên</span><span class="kv-v tabular">{{ detailCourse.enrolled }} người</span></div>
          <div v-if="detailCourse.description" class="kv"><span class="kv-k">Nội dung</span><span class="kv-v">{{ detailCourse.description }}</span></div>
        </div>

        <div v-if="detail?.lessons?.length" style="margin-top: 20px">
          <div class="sec-kicker">Bài giảng ({{ detail.lessons.length }})</div>
          <div class="tr-list">
            <div v-for="l in detail.lessons" :key="l.id" class="tr-item">
              <strong>{{ l.title }}</strong>
              <span class="faint">{{ l.kind || 'Bài học' }}</span>
            </div>
          </div>
        </div>
      </div>

      <template #footer>
        <template v-if="detailCourse">
          <BaseButton v-if="detailCourse.self_enroll && activeTab !== 'plans'" variant="ok" size="sm" :loading="acting" @click="selfEnroll">
            <AppIcon name="check" :size="15" />
            <span>Đăng ký tham gia</span>
          </BaseButton>
          <span v-else class="faint">Quyền quản lý khóa học theo phân quyền từ máy chủ</span>
        </template>
      </template>
    </DetailDrawer>

    <!-- Modal tạo khóa học -->
    <BaseModal :open="createOpen" title="Tạo khóa đào tạo mới" @close="createOpen = false">
      <form id="tr-create-form" @submit.prevent="submitCreate">
        <div class="field-group">
          <label for="tr-title">Tên khóa đào tạo / Chuyên đề *</label>
          <NInput v-model:value="form.title" placeholder="VD: Tập huấn quy trình đấu thầu điện tử 2026" :input-props="{ id: 'tr-title', required: true }" />
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="tr-kind">Loại hình</label>
            <NSelect v-model:value="form.kind" :options="kindOptions" :input-props="{ id: 'tr-kind' }" />
          </div>
          <div class="field-group">
            <label for="tr-hours">Thời lượng (giờ)</label>
            <NInput v-model:value="form.hours" placeholder="VD: 8" :input-props="{ id: 'tr-hours', type: 'number', min: '0', step: '0.5' }" />
          </div>
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="tr-desc">Mục tiêu &amp; Nội dung</label>
          <NInput v-model:value="form.description" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" placeholder="Mô tả đối tượng tham gia và nội dung chính..." :input-props="{ id: 'tr-desc' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="tr-create-form" :loading="creating">Tạo khóa học</BaseButton>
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

const activeTab = ref('courses');
const search = ref('');
const statusFilter = ref('all');
const loading = ref(false);
const loadError = ref('');

const courses = ref([]);
const myCourses = ref([]);
const plans = ref([]);
const counts = ref({});
const metaCanManage = ref(null);
const canManageTraining = computed(() => {
  if (auth.previewMode) return true;
  if (typeof metaCanManage.value === 'boolean') return metaCanManage.value;
  return auth.hasPerm('training.manage');
});

const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);

const createOpen = ref(false);
const creating = ref(false);
const form = reactive({ title: '', kind: 'course', hours: '', description: '' });

const navTabs = computed(() => [
  { key: 'courses', label: 'Danh mục khóa học', count: courses.value.length || null },
  { key: 'my', label: 'Khóa của tôi', count: myCourses.value.length || null },
  { key: 'plans', label: 'Kế hoạch năm' }
]);

const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Đang mở', value: 'published' },
  { label: 'Dự thảo', value: 'draft' },
  { label: 'Đã lưu trữ', value: 'archived' }
];

const kindOptions = [
  { label: 'Khóa đào tạo / Tập huấn', value: 'course' },
  { label: 'Tài liệu quy chế cần xác nhận', value: 'policy' }
];

const courseColumns = [
  { key: 'title', label: 'Khóa học / Chuyên đề' },
  { key: 'hours', label: 'Thời lượng', align: 'right', width: '110px' },
  { key: 'enrolled', label: 'Học viên', align: 'right', width: '100px' },
  { key: 'status', label: 'Trạng thái' }
];

const planColumns = [
  { key: 'title', label: 'Kế hoạch đào tạo' },
  { key: 'year', label: 'Năm', align: 'right', width: '90px' },
  { key: 'status', label: 'Trạng thái' }
];

const activeColumns = computed(() => (activeTab.value === 'plans' ? planColumns : courseColumns));
const detailCourse = computed(() => detail.value?.course || detail.value);

const filteredRows = computed(() => {
  const list = activeTab.value === 'my' ? myCourses.value : (activeTab.value === 'plans' ? plans.value : courses.value);
  const q = search.value.trim().toLowerCase();
  return list.filter((r) => {
    if (activeTab.value === 'courses' && statusFilter.value !== 'all' && r.status !== statusFilter.value) return false;
    if (!q) return true;
    return JSON.stringify(r).toLowerCase().includes(q);
  });
});

function statusLabel(s) {
  return ({ published: 'Đang mở', draft: 'Dự thảo', archived: 'Lưu trữ', active: 'Đang học', completed: 'Hoàn thành', approved: 'Đã duyệt' })[s] || s || '—';
}
function statusTone(s) {
  return ({ published: 'done', completed: 'done', approved: 'done', active: 'doing', draft: 'review', archived: 'cancelled' })[s] || 'todo';
}
function resetFilters() {
  search.value = '';
  statusFilter.value = 'all';
}

function loadSample() {
  counts.value = { grading: 0 };
  courses.value = [
    { id: 1, code: 'KH-0001', title: 'Tập huấn Luật Đấu thầu sửa đổi (mẫu)', category: 'Nghiệp vụ đầu tư', kind: 'course', hours: 8, enrolled: 18, status: 'published', self_enroll: true, description: 'Bồi dưỡng nghiệp vụ đấu thầu điện tử.' },
    { id: 2, code: 'QC-0002', title: 'Phổ biến quy chế bảo mật thông tin cơ quan (mẫu)', category: 'Nội quy', kind: 'policy', hours: 2, enrolled: 25, status: 'published', self_enroll: false }
  ];
  myCourses.value = [{ id: 1, code: 'KH-0001', title: 'Tập huấn Luật Đấu thầu sửa đổi (mẫu)', hours: 8, enrolled: 18, status: 'active' }];
  plans.value = [{ id: 10, title: 'Kế hoạch đào tạo, bồi dưỡng cán bộ năm 2026 (mẫu)', year: 2026, status: 'approved' }];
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
    if (activeTab.value === 'my') {
      const res = await api.get('/api/training/my');
      myCourses.value = Array.isArray(res) ? res : (res?.enrollments || res?.courses || res?.items || []);
    } else if (activeTab.value === 'plans') {
      const res = await api.get('/api/training/plans');
      plans.value = Array.isArray(res) ? res : (res?.plans || res?.items || []);
    } else {
      const res = await api.get('/api/training/courses');
      courses.value = Array.isArray(res) ? res : (res?.courses || res?.items || []);
    }
  } catch (e) {
    loadError.value = e?.message || 'Không tải được dữ liệu đào tạo';
  } finally {
    loading.value = false;
  }
}

async function loadAll() {
  if (auth.previewMode) {
    loadSample();
    return;
  }
  api.get('/api/training/counts').then((c) => { if (c) counts.value = c; }).catch(() => {});
  api.get('/api/training/meta').then((m) => { if (typeof m?.can_manage === 'boolean') metaCanManage.value = m.can_manage; }).catch(() => {});
  await loadTab();
}

async function openDetail(row) {
  drawerOpen.value = true;
  if (auth.previewMode || activeTab.value === 'plans') {
    detail.value = row;
    return;
  }
  detailLoading.value = true;
  try {
    const cid = row.course_id || row.id;
    detail.value = await api.get(`/api/training/courses/${cid}`);
  } catch {
    detail.value = row;
  } finally {
    detailLoading.value = false;
  }
}

async function selfEnroll() {
  const cid = detailCourse.value?.id;
  if (!cid) return;
  if (auth.previewMode) {
    toast.push('Chế độ xem mẫu: đã mô phỏng đăng ký khóa học.', 'ok');
    drawerOpen.value = false;
    return;
  }
  acting.value = true;
  try {
    await api.post(`/api/training/courses/${cid}/self-enroll`, {});
    toast.push('Đã đăng ký tham gia khóa học', 'ok');
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không đăng ký được khóa học', 'danger');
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
  if (!form.title.trim()) return;
  creating.value = true;
  try {
    await api.post('/api/training/courses', {
      title: form.title.trim(),
      kind: form.kind,
      hours: form.hours ? Number(form.hours) : undefined,
      description: form.description || undefined
    });
    toast.push('Đã tạo khóa học mới', 'ok');
    createOpen.value = false;
    form.title = '';
    form.description = '';
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không tạo được khóa học', 'danger');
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
.sec-kicker { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-faint); margin-bottom: 10px; }
.tr-list { display: flex; flex-direction: column; gap: 8px; }
.tr-item { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; border-radius: var(--r-sm); background: var(--surface-2); border: 1px solid var(--border); font-size: 13px; }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .filter-sel { width: 100%; } }
</style>

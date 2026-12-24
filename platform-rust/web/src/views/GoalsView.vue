<template>
  <div>
    <PageHeader
      title="Mục tiêu OKR"
      subtitle="Theo dõi mục tiêu cấp Ban/Phòng/Cá nhân, các kết quả then chốt (KR) và cập nhật tiến độ định kỳ"
      badge="goals"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton @click="openCreate">
          <AppIcon name="plus" :size="16" />
          <span>Thêm mục tiêu</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Tổng mục tiêu" :value="goals.length" icon="flag" tone="accent" hint="Trong chu kỳ" />
      <StatTile label="Mục tiêu của tôi" :value="mineCount" icon="target" tone="info" hint="Tôi phụ trách / KR" />
      <StatTile label="Cần check-in" :value="checkinDueCount" icon="clock" tone="warn" hint="Đến hạn cập nhật" />
      <StatTile label="Chu kỳ OKR" :value="periods.length" icon="calendar" tone="ok" hint="Đang mở & lưu trữ" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục OKR" />

    <FilterBar v-model="search" placeholder="Tìm mục tiêu, người phụ trách, chu kỳ...">
      <NSelect v-if="activeTab !== 'periods'" v-model:value="levelFilter" :options="levelOptions" aria-label="Lọc cấp mục tiêu" class="filter-sel" />
    </FilterBar>

    <div v-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được dữ liệu OKR:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-else-if="loading" :count="4" :height="58" />

    <EmptyState
      v-else-if="!filteredRows.length"
      icon="flag"
      :title="search || levelFilter !== 'all' ? 'Không có mục tiêu phù hợp' : 'Chưa có mục tiêu nào'"
      description="Thêm mục tiêu mới theo chu kỳ OKR hiện tại."
    >
      <template #action>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
          <BaseButton v-if="search || levelFilter !== 'all'" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
          <BaseButton size="sm" @click="openCreate">Thêm mục tiêu</BaseButton>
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
      <template #cell-title="{ row }">
        <div class="cell-primary">{{ row.title || row.name }}</div>
        <div class="faint cell-sub">{{ levelLabel(row.level) }}{{ row.owner_name ? ` · ${row.owner_name}` : '' }}</div>
      </template>
      <template #cell-progress="{ value }">
        <span class="tabular"><strong>{{ Math.round(Number(value || 0)) }}%</strong></span>
      </template>
      <template #cell-status="{ value }">
        <StatusChip :tone="value === 'done' || value === 'achieved' ? 'done' : 'doing'">{{ statusLabel(value) }}</StatusChip>
      </template>
    </DataTable>

    <DetailDrawer :open="drawerOpen" :title="detail?.title || detail?.name || 'Chi tiết mục tiêu'" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 16.5px; font-weight: 700; margin: 0">{{ detail?.title || detail?.name || 'Chi tiết mục tiêu' }}</h3>
          <div v-if="detail" style="display: flex; align-items: center; gap: 8px; margin-top: 6px; flex-wrap: wrap">
            <span class="faint">{{ levelLabel(detail.level) }}</span>
            <StatusChip v-if="detail.status" :tone="detail.status === 'done' ? 'done' : 'doing'">{{ statusLabel(detail.status) }}</StatusChip>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="3" :height="48" />
      <div v-else-if="detail">
        <div class="kv-list">
          <div v-if="detail.owner_name" class="kv"><span class="kv-k">Phụ trách</span><span class="kv-v">{{ detail.owner_name }}</span></div>
          <div v-if="detail.period?.name || detail.period_name" class="kv"><span class="kv-k">Chu kỳ</span><span class="kv-v">{{ detail.period?.name || detail.period_name }}</span></div>
          <div v-if="detail.progress != null" class="kv"><span class="kv-k">Tiến độ</span><span class="kv-v tabular">{{ Math.round(Number(detail.progress || 0)) }}%</span></div>
          <div v-if="detail.confidence" class="kv"><span class="kv-k">Mức tự tin</span><span class="kv-v">{{ confidenceLabel(detail.confidence) }}</span></div>
          <div v-if="detail.next_checkin" class="kv"><span class="kv-k">Kỳ check-in kế</span><span class="kv-v mono">{{ detail.next_checkin }}</span></div>
          <div v-if="detail.description" class="kv"><span class="kv-k">Mô tả</span><span class="kv-v">{{ detail.description }}</span></div>
        </div>

        <div v-if="detail.krs?.length" style="margin-top: 20px">
          <div class="sec-kicker">Kết quả then chốt (KR)</div>
          <div class="kr-list">
            <div v-for="kr in detail.krs" :key="kr.id" class="kr-item">
              <div style="display: flex; justify-content: space-between; gap: 8px">
                <strong>{{ kr.title }}</strong>
                <span class="tabular">{{ Math.round(Number(kr.progress || 0)) }}%</span>
              </div>
              <div v-if="kr.target_value != null" class="faint mono" style="margin-top: 4px">
                Hiện tại: {{ kr.current_value ?? 0 }} / {{ kr.target_value }} {{ kr.unit || '' }}
              </div>
            </div>
          </div>
        </div>

        <div v-if="detail.ancestors?.length" style="margin-top: 18px">
          <div class="sec-kicker">Mục tiêu liên kết cấp trên</div>
          <div class="kr-list">
            <div v-for="anc in detail.ancestors" :key="anc.id" class="kr-item">
              <div><strong>{{ anc.title }}</strong></div>
              <div class="faint">{{ levelLabel(anc.level) }} · {{ Math.round(Number(anc.progress || 0)) }}%</div>
            </div>
          </div>
        </div>
      </div>

      <template #footer>
        <template v-if="detail && activeTab !== 'periods'">
          <BaseButton v-if="detail.can_checkin" variant="ok" size="sm" :loading="acting" @click="openCheckin">
            <AppIcon name="check" :size="15" />
            <span>Check-in tiến độ</span>
          </BaseButton>
          <BaseButton v-if="detail.can_edit" variant="secondary" size="sm" :loading="acting" @click="openEdit(detail)">Chỉnh sửa</BaseButton>
          <BaseButton v-if="detail.can_edit" variant="danger" size="sm" :loading="acting" @click="confirmDeleteOpen = true">Xóa</BaseButton>
          <span v-if="!detail.can_checkin && !detail.can_edit" class="faint">Quyền chỉnh sửa / check-in theo phân quyền OKR</span>
        </template>
      </template>
    </DetailDrawer>

    <BaseModal :open="confirmDeleteOpen" title="Xác nhận xóa mục tiêu" width="420px" @close="confirmDeleteOpen = false">
      <p style="margin: 0; color: var(--ink-soft)">Bạn có chắc chắn muốn xóa mục tiêu <strong>{{ detail?.title }}</strong>?</p>
      <template #footer>
        <BaseButton variant="ghost" @click="confirmDeleteOpen = false">Đóng</BaseButton>
        <BaseButton variant="danger" :loading="acting" @click="deleteGoal">Xóa mục tiêu</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="createOpen" :title="editingId ? 'Chỉnh sửa mục tiêu OKR' : 'Thêm mục tiêu OKR mới'" @close="closeForm">
      <form id="gl-create-form" @submit.prevent="submitCreate">
        <div class="field-group">
          <label for="gl-title">Tên mục tiêu (Objective) *</label>
          <NInput v-model:value="form.title" placeholder="VD: Hoàn thành 100% số hóa hồ sơ trình" :input-props="{ id: 'gl-title', required: true }" />
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="gl-level">Cấp mục tiêu</label>
            <NSelect v-model:value="form.level" :options="createLevelOptions" :input-props="{ id: 'gl-level' }" />
          </div>
          <div v-if="!editingId" class="field-group">
            <label for="gl-period">Chu kỳ OKR *</label>
            <NSelect v-model:value="form.period_id" :options="periodOptions" :input-props="{ id: 'gl-period' }" />
          </div>
          <div v-else class="field-group">
            <label for="gl-status">Trạng thái</label>
            <NSelect v-model:value="form.status" :options="[{ label: 'Đang thực hiện', value: 'active' }, { label: 'Đã hoàn thành', value: 'done' }, { label: 'Đã hủy', value: 'cancelled' }]" :input-props="{ id: 'gl-status' }" />
          </div>
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="gl-desc">Mô tả phạm vi</label>
          <NInput v-model:value="form.description" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" placeholder="Mô tả chỉ số đo lường..." :input-props="{ id: 'gl-desc' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="closeForm">Hủy</BaseButton>
        <BaseButton type="submit" form="gl-create-form" :loading="creating">{{ editingId ? 'Lưu thay đổi' : 'Tạo mục tiêu' }}</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="checkinOpen" title="Check-in tiến độ mục tiêu" width="480px" @close="checkinOpen = false">
      <div class="field-group">
        <label for="gl-ci-conf">Đánh giá mức độ đạt mục tiêu *</label>
        <NSelect v-model:value="ciForm.confidence" :options="confidenceOptions" :input-props="{ id: 'gl-ci-conf' }" />
      </div>
      <div v-if="detail?.krs?.length" class="field-group">
        <label>Cập nhật kết quả then chốt (KR)</label>
        <div class="kr-list">
          <div v-for="kr in detail.krs" :key="kr.id" class="kr-item">
            <div style="margin-bottom: 6px"><strong>{{ kr.title }}</strong> <span class="faint">(mục tiêu: {{ kr.target_value ?? 100 }} {{ kr.unit || '' }})</span></div>
            <NSelect
              v-if="kr.kind === 'boolean'"
              v-model:value="ciForm.values[String(kr.id)]"
              :options="[{ label: 'Chưa hoàn thành', value: 0 }, { label: 'Đã hoàn thành', value: 1 }]"
            />
            <NInput
              v-else
              :value="ciForm.values[String(kr.id)] != null ? String(ciForm.values[String(kr.id)]) : ''"
              @update:value="(v) => { ciForm.values[String(kr.id)] = v === '' ? null : Number(v); }"
              :placeholder="`Giá trị mới (${kr.unit || 'số'})`"
              :input-props="{ type: 'number', step: 'any' }"
            />
          </div>
        </div>
      </div>
      <div class="field-group" style="margin-bottom: 0">
        <label for="gl-ci-note">Nhận xét tiến độ</label>
        <NInput v-model:value="ciForm.note" type="textarea" :autosize="{ minRows: 3, maxRows: 4 }" :input-props="{ id: 'gl-ci-note' }" />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="checkinOpen = false">Đóng</BaseButton>
        <BaseButton :loading="acting" @click="submitCheckin">Lưu check-in</BaseButton>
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

const activeTab = ref('goals');
const search = ref('');
const levelFilter = ref('all');
const loading = ref(false);
const loadError = ref('');

const goals = ref([]);
const periods = ref([]);
const meta = ref({ perms: {} });

const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);
const confirmDeleteOpen = ref(false);

const createOpen = ref(false);
const editingId = ref(null);
const creating = ref(false);
const form = reactive({ title: '', level: 'personal', period_id: null, status: 'active', description: '' });

const checkinOpen = ref(false);
const ciForm = reactive({ confidence: 'on_track', values: {}, note: '' });

const navTabs = computed(() => [
  { key: 'goals', label: 'Mục tiêu OKR', count: goals.value.length || null },
  { key: 'mine', label: 'Của tôi' },
  { key: 'periods', label: 'Chu kỳ OKR' }
]);

const levelOptions = [
  { label: 'Mọi cấp', value: 'all' },
  { label: 'Cấp Ban', value: 'org' },
  { label: 'Cấp Phòng', value: 'dept' },
  { label: 'Cá nhân', value: 'personal' }
];

const createLevelOptions = computed(() => {
  const opts = [{ label: 'Cá nhân', value: 'personal' }];
  const p = meta.value?.perms || {};
  const canDept = auth.previewMode || p.manage || p.create_dept_ids === 'all' || (Array.isArray(p.create_dept_ids) && p.create_dept_ids.length > 0);
  const canOrg = auth.previewMode || p.manage || p.create_org;
  if (canDept) opts.push({ label: 'Cấp Phòng', value: 'dept' });
  if (canOrg) opts.push({ label: 'Cấp Ban', value: 'org' });
  return opts;
});

const confidenceOptions = [
  { label: 'Đúng hướng', value: 'on_track' },
  { label: 'Có rủi ro', value: 'at_risk' },
  { label: 'Chệch hướng', value: 'off_track' }
];

const goalCols = [
  { key: 'title', label: 'Mục tiêu / Cấp' },
  { key: 'kr_count', label: 'Số KR', align: 'right', width: '90px' },
  { key: 'progress', label: 'Tiến độ', align: 'right', width: '100px' },
  { key: 'status', label: 'Trạng thái' }
];

const periodCols = [
  { key: 'name', label: 'Tên chu kỳ OKR' },
  { key: 'start_date', label: 'Bắt đầu' },
  { key: 'end_date', label: 'Kết thúc' },
  { key: 'status', label: 'Trạng thái' }
];

const activeColumns = computed(() => (activeTab.value === 'periods' ? periodCols : goalCols));
const mineCount = computed(() => goals.value.filter((g) => g.mine).length);
const checkinDueCount = computed(() => goals.value.filter((g) => g.needs_checkin).length);
const periodOptions = computed(() => periods.value.map((p) => ({ label: p.name, value: p.id })));

const filteredRows = computed(() => {
  if (activeTab.value === 'periods') {
    const q = search.value.trim().toLowerCase();
    return q ? periods.value.filter((p) => JSON.stringify(p).toLowerCase().includes(q)) : periods.value;
  }
  const q = search.value.trim().toLowerCase();
  return goals.value.filter((g) => {
    if (activeTab.value === 'mine' && !g.mine) return false;
    if (levelFilter.value !== 'all' && g.level !== levelFilter.value) return false;
    if (!q) return true;
    return JSON.stringify(g).toLowerCase().includes(q);
  });
});

function levelLabel(l) {
  return ({ org: 'Cấp Ban', dept: 'Cấp Phòng', personal: 'Cá nhân' })[l] || 'Mục tiêu';
}
function confidenceLabel(c) {
  return ({ on_track: 'Đúng hướng', at_risk: 'Có rủi ro', off_track: 'Chệch hướng' })[c] || c || '—';
}
function statusLabel(s) {
  return ({ active: 'Đang thực hiện', open: 'Đang mở', done: 'Hoàn thành', closed: 'Đã đóng' })[s] || s || 'Đang mở';
}
function resetFilters() {
  search.value = '';
  levelFilter.value = 'all';
}

function loadSample() {
  meta.value = { current_period_id: 1, perms: { manage: true, create_org: true, create_dept_ids: 'all' } };
  periods.value = [{ id: 1, name: 'Quý IV / 2026 (mẫu)', start_date: '2026-10-01', end_date: '2026-12-31', status: 'open' }];
  goals.value = [
    {
      id: 1,
      title: 'Chuẩn hóa quy trình xử lý văn bản điện tử toàn Ban (mẫu)',
      level: 'org',
      owner_name: 'Phòng HC-TH',
      kr_count: 2,
      progress: 75,
      confidence: 'on_track',
      status: 'active',
      mine: true,
      can_edit: true,
      can_checkin: true,
      needs_checkin: true,
      krs: [{ id: 11, title: '100% văn bản đi ký số đúng hạn', current_value: 80, target_value: 100, unit: '%', progress: 80 }]
    }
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
    if (activeTab.value === 'periods') {
      const res = await api.get('/api/goals/periods');
      periods.value = Array.isArray(res) ? res : (res?.periods || res?.items || []);
    } else {
      const res = await api.get('/api/goals');
      goals.value = Array.isArray(res) ? res : (res?.rows || res?.goals || res?.items || []);
    }
  } catch (e) {
    loadError.value = e?.message || 'Không tải được dữ liệu OKR';
  } finally {
    loading.value = false;
  }
}

async function loadAll() {
  if (auth.previewMode) {
    loadSample();
    return;
  }
  api.get('/api/goals/meta').then((m) => {
    if (m) {
      meta.value = m;
      if (Array.isArray(m.periods)) periods.value = m.periods;
    }
  }).catch(() => {});
  api.get('/api/goals/periods').then((p) => { periods.value = Array.isArray(p) ? p : (p?.periods || p?.items || []); }).catch(() => {});
  await loadTab();
}

async function openDetail(row) {
  drawerOpen.value = true;
  if (auth.previewMode || activeTab.value === 'periods') {
    detail.value = row;
    return;
  }
  detailLoading.value = true;
  try {
    detail.value = await api.get(`/api/goals/${row.id}`);
  } catch {
    detail.value = row;
  } finally {
    detailLoading.value = false;
  }
}

function openCreate() {
  editingId.value = null;
  form.title = '';
  form.level = 'personal';
  form.status = 'active';
  form.description = '';
  form.period_id = meta.value?.current_period_id || periods.value[0]?.id || null;
  createOpen.value = true;
}

function openEdit(row) {
  editingId.value = row.id;
  form.title = row.title || '';
  form.level = row.level || 'personal';
  form.period_id = row.period_id || meta.value?.current_period_id || periods.value[0]?.id || null;
  form.status = row.status || 'active';
  form.description = row.description || '';
  createOpen.value = true;
}

function closeForm() {
  createOpen.value = false;
  editingId.value = null;
}

function openCheckin() {
  ciForm.confidence = detail.value?.confidence || 'on_track';
  ciForm.note = '';
  const vals = {};
  for (const kr of (detail.value?.krs || [])) {
    vals[String(kr.id)] = kr.current_value ?? null;
  }
  ciForm.values = vals;
  checkinOpen.value = true;
}

async function submitCreate() {
  if (auth.previewMode) {
    closeForm();
    toast.push('Chế độ xem mẫu: đã đóng.', 'ok');
    return;
  }
  if (!form.title.trim() || (!editingId.value && !form.period_id)) return;
  creating.value = true;
  try {
    if (editingId.value) {
      await api.put(`/api/goals/${editingId.value}`, {
        title: form.title.trim(),
        level: form.level,
        status: form.status,
        description: form.description || ''
      });
      toast.push('Đã cập nhật mục tiêu OKR', 'ok');
      drawerOpen.value = false;
    } else {
      await api.post('/api/goals', {
        title: form.title.trim(),
        level: form.level,
        period_id: form.period_id,
        description: form.description || undefined
      });
      toast.push('Đã thêm mục tiêu mới', 'ok');
    }
    closeForm();
    await loadAll();
  } catch (e) {
    toast.push(e?.status === 401 ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' : (e?.message || 'Không lưu được mục tiêu'), 'danger');
  } finally {
    creating.value = false;
  }
}

async function deleteGoal() {
  if (!detail.value?.id) return;
  if (auth.previewMode) {
    confirmDeleteOpen.value = false;
    drawerOpen.value = false;
    toast.push('Chế độ xem mẫu: đã mô phỏng xóa.', 'ok');
    return;
  }
  acting.value = true;
  try {
    await api.del(`/api/goals/${detail.value.id}`);
    toast.push('Đã xóa mục tiêu', 'ok');
    confirmDeleteOpen.value = false;
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.status === 401 ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' : (e?.message || 'Không xóa được mục tiêu'), 'danger');
  } finally {
    acting.value = false;
  }
}

async function submitCheckin() {
  if (!detail.value?.id) return;
  if (auth.previewMode) {
    checkinOpen.value = false;
    toast.push('Chế độ xem mẫu: đã cập nhật tiến độ.', 'ok');
    return;
  }
  acting.value = true;
  try {
    const cleanValues = {};
    for (const [k, v] of Object.entries(ciForm.values || {})) {
      if (v !== null && v !== undefined && v !== '') cleanValues[k] = Number(v);
    }
    await api.post(`/api/goals/${detail.value.id}/checkins`, {
      confidence: ciForm.confidence || 'on_track',
      values: cleanValues,
      note: ciForm.note || undefined
    });
    toast.push('Đã lưu check-in tiến độ', 'ok');
    checkinOpen.value = false;
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không check-in được', 'danger');
  } finally {
    acting.value = false;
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
.kr-list { display: flex; flex-direction: column; gap: 8px; }
.kr-item { padding: 10px 12px; border-radius: var(--r-sm); background: var(--surface-2); border: 1px solid var(--border); font-size: 13px; }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .filter-sel { width: 100%; } }
</style>

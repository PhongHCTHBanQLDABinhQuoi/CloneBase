<template>
  <div>
    <PageHeader
      title="Đánh giá KPI (QĐ 09)"
      subtitle="Quản lý kỳ chấm điểm hàng tháng, thẩm định xếp loại, khiếu nại và danh mục vi phạm"
      badge="kpi"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton v-if="canManageKpi" @click="createOpen = true">
          <AppIcon name="plus" :size="16" />
          <span>Tạo kỳ đánh giá</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Tổng kỳ đánh giá" :value="periods.length" icon="target" tone="accent" hint="Theo năm công tác" />
      <StatTile label="Kỳ đang mở" :value="openCount" icon="clock" tone="doing" hint="Đang nhận tự chấm" />
      <StatTile label="Vi phạm ghi nhận" :value="violations.length" icon="alert" tone="warn" hint="Theo danh mục QĐ 09" />
      <StatTile label="Danh mục tiêu chí" :value="catalog.length" icon="list" tone="ok" hint="Khung chuẩn trừ điểm" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục KPI" />

    <FilterBar v-model="search" placeholder="Tìm theo tên kỳ, tháng, nội dung..." />

    <div v-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được dữ liệu KPI:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-else-if="loading" :count="3" :height="58" />

    <EmptyState
      v-else-if="!filteredRows.length"
      icon="target"
      :title="search ? 'Không có dữ liệu phù hợp' : 'Chưa có dữ liệu trong mục này'"
      description="Tạo kỳ đánh giá mới hoặc kiểm tra danh mục quy chế."
    >
      <template #action>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
          <BaseButton v-if="search" variant="secondary" size="sm" @click="search = ''">Xóa tìm kiếm</BaseButton>
          <BaseButton v-if="canManageKpi && activeTab === 'periods'" size="sm" @click="createOpen = true">Tạo kỳ đánh giá</BaseButton>
        </div>
      </template>
    </EmptyState>

    <DataTable v-else :columns="activeColumns" :rows="filteredRows" :selected-key="detail?.id ?? null" @row-click="openDetail">
      <template #cell-status="{ value }">
        <StatusChip :tone="value === 'locked' || value === 'done' ? 'done' : 'doing'">
          {{ value === 'locked' ? 'Đã khóa kỳ' : (value === 'done' ? 'Hoàn tất' : 'Đang mở') }}
        </StatusChip>
      </template>
    </DataTable>

    <DetailDrawer :open="drawerOpen" :title="detail?.name || detail?.title || detail?.label || 'Chi tiết KPI'" @close="drawerOpen = false">
      <div v-if="detail" class="kv-list">
        <div class="kv"><span class="kv-k">Tên / Nội dung</span><span class="kv-v">{{ detail.name || detail.title || detail.label || '—' }}</span></div>
        <div v-if="detail.full_name" class="kv"><span class="kv-k">Nhân sự</span><span class="kv-v">{{ detail.full_name }}</span></div>
        <div v-if="detail.period_month || detail.from_date" class="kv"><span class="kv-k">Kỳ áp dụng</span><span class="kv-v mono">{{ detail.period_month || `${detail.from_date} → ${detail.to_date}` }}</span></div>
        <div v-if="detail.points != null || detail.points_deduct != null" class="kv"><span class="kv-k">Điểm trừ</span><span class="kv-v tabular">{{ detail.total_points ?? detail.points ?? detail.points_deduct }} điểm</span></div>
        <div class="kv"><span class="kv-k">Ghi chú</span><span class="kv-v">{{ detail.note || detail.description || '—' }}</span></div>
      </div>

      <template #footer>
        <template v-if="activeTab === 'periods' && detail && (canManageKpi || detail.perm)">
          <BaseButton v-if="(canManageKpi || detail.perm?.lock) && detail.status !== 'locked'" variant="warn" size="sm" :loading="acting" @click="periodAct('lock')">Khóa kỳ</BaseButton>
          <BaseButton v-if="(canManageKpi || detail.perm?.unlock) && detail.status === 'locked'" variant="secondary" size="sm" :loading="acting" @click="periodAct('unlock')">Mở khóa kỳ</BaseButton>
          <BaseButton v-if="canManageKpi || detail.perm?.sync" variant="accent" size="sm" :loading="acting" @click="periodAct('sync-users')">Đồng bộ nhân sự</BaseButton>
        </template>
        <span v-else class="faint">Thao tác quản trị kỳ kiểm soát theo quyền kpi.manage</span>
      </template>
    </DetailDrawer>

    <BaseModal :open="createOpen" title="Tạo kỳ đánh giá KPI" width="480px" @close="createOpen = false">
      <form id="kpi-create-form" @submit.prevent="submitPeriod">
        <div class="field-row">
          <div class="field-group">
            <label for="kp-year">Năm *</label>
            <NInput v-model:value="form.year" placeholder="2026" :input-props="{ id: 'kp-year', type: 'number', required: true }" />
          </div>
          <div class="field-group">
            <label for="kp-month">Tháng *</label>
            <NInput v-model:value="form.month" placeholder="12" :input-props="{ id: 'kp-month', type: 'number', min: '1', max: '12', required: true }" />
          </div>
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="kp-note">Ghi chú kỳ</label>
          <NInput v-model:value="form.note" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" placeholder="Ghi chú hướng dẫn..." :input-props="{ id: 'kp-note' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="kpi-create-form" :loading="creating">Tạo kỳ</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { NInput } from 'naive-ui';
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

const activeTab = ref('periods');
const search = ref('');
const loading = ref(false);
const loadError = ref('');

const periods = ref([]);
const violations = ref([]);
const catalog = ref([]);
const metaPerms = ref({});
const drawerOpen = ref(false);
const detail = ref(null);
const acting = ref(false);
const createOpen = ref(false);
const creating = ref(false);
const now = new Date();
const form = reactive({ year: String(now.getFullYear()), month: String(now.getMonth() + 1), note: '' });

const canManageKpi = computed(() => !!(auth.previewMode || metaPerms.value?.manage));

const navTabs = [
  { key: 'periods', label: 'Kỳ đánh giá' },
  { key: 'violations', label: 'Vi phạm QĐ 09' },
  { key: 'catalog', label: 'Danh mục tiêu chí' }
];

const activeColumns = computed(() => {
  if (activeTab.value === 'periods') {
    return [
      { key: 'name', label: 'Tên kỳ đánh giá' },
      { key: 'from_date', label: 'Từ ngày' },
      { key: 'status', label: 'Trạng thái' }
    ];
  }
  return [
    { key: 'label', label: 'Nội dung / Tiêu chí' },
    { key: 'points', label: 'Điểm trừ', align: 'right', width: '110px' },
    { key: 'status', label: 'Trạng thái' }
  ];
});

const rawRows = computed(() => {
  if (activeTab.value === 'violations') return violations.value;
  if (activeTab.value === 'catalog') return catalog.value;
  return periods.value;
});

const filteredRows = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) return rawRows.value;
  return rawRows.value.filter((r) => JSON.stringify(r).toLowerCase().includes(q));
});

const openCount = computed(() => periods.value.filter((p) => p.status !== 'locked').length);

function loadSample() {
  periods.value = [{ id: 1, name: 'Đánh giá công vụ tháng 12/2026 (mẫu)', period_month: '2026-12', status: 'open', note: 'Theo khung QĐ 09', perm: { lock: true, sync: true } }];
  violations.value = [];
  catalog.value = [{ id: 10, title: 'Chậm hạn xử lý hồ sơ quá 02 ngày (mẫu)', points_deduct: 2, status: 'done' }];
}

async function loadTab() {
  loadError.value = '';
  loading.value = true;
  if (auth.previewMode) { loadSample(); loading.value = false; return; }
  try {
    if (activeTab.value === 'periods') {
      const r = await api.get('/api/kpi/periods');
      periods.value = Array.isArray(r) ? r : (r?.periods || r?.items || []);
    } else if (activeTab.value === 'violations') {
      const r = await api.get('/api/kpi/violations');
      const list = r?.rows || r?.violations || r?.items || (Array.isArray(r) ? r : []);
      violations.value = list.map((v) => ({ ...v, label: v.label || v.description || v.code }));
    } else {
      const r = await api.get('/api/kpi/violations/catalog');
      const list = r?.catalog || r?.items || (Array.isArray(r) ? r : []);
      catalog.value = list.map((c) => ({ ...c, label: c.label || c.title || c.code, status: 'done' }));
    }
  } catch (e) {
    loadError.value = e?.message || 'Lỗi tải dữ liệu KPI';
  } finally {
    loading.value = false;
  }
}

async function loadAll() {
  if (auth.previewMode) { loadSample(); return; }
  api.get('/api/kpi/meta').then((m) => { if (m?.perms) metaPerms.value = m.perms; }).catch(() => {});
  await loadTab();
}

function openDetail(row) {
  detail.value = row;
  drawerOpen.value = true;
}

async function periodAct(act) {
  if (!detail.value || auth.previewMode) {
    if (auth.previewMode) { toast.push('Chế độ xem mẫu: đã mô phỏng thao tác.', 'ok'); drawerOpen.value = false; }
    return;
  }
  acting.value = true;
  try {
    await api.post(`/api/kpi/periods/${detail.value.id}/${act}`, {});
    toast.push('Đã cập nhật kỳ đánh giá', 'ok');
    drawerOpen.value = false;
    await loadTab();
  } catch (e) {
    toast.push(e?.message || 'Thao tác thất bại', 'danger');
  } finally {
    acting.value = false;
  }
}

async function submitPeriod() {
  if (auth.previewMode) { createOpen.value = false; toast.push('Chế độ xem mẫu: đã đóng.'); return; }
  creating.value = true;
  try {
    await api.post('/api/kpi/periods', {
      kind: 'month',
      year: Number(form.year),
      month: Number(form.month),
      note: form.note || undefined
    });
    toast.push('Đã tạo kỳ đánh giá', 'ok');
    createOpen.value = false;
    form.note = '';
    await loadTab();
  } catch (e) {
    toast.push(e?.message || 'Không tạo được kỳ', 'danger');
  } finally {
    creating.value = false;
  }
}

watch(activeTab, loadTab);
onMounted(loadAll);
</script>

<style scoped>
.stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
.kv-list { display: flex; flex-direction: column; }
.kv { display: flex; gap: 14px; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.kv-k { width: 126px; flex-shrink: 0; color: var(--ink-faint); font-weight: 500; }
.kv-v { flex: 1; color: var(--ink); }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } }
</style>

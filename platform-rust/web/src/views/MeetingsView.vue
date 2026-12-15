<template>
  <div>
    <PageHeader
      title="Cuộc họp &amp; Kết luận"
      subtitle="Lịch họp cơ quan, xác nhận tham dự, phòng họp trực tuyến và theo dõi kết luận giao việc"
      badge="meetings"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton @click="openCreate">
          <AppIcon name="plus" :size="16" />
          <span>Tạo cuộc họp</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Tổng cuộc họp" :value="meetings.length" icon="video" tone="accent" hint="Trong danh sách" />
      <StatTile label="Tuần này" :value="weekMeetings.length" icon="calendar" tone="info" hint="Theo lịch tuần" />
      <StatTile label="Chờ xác nhận" :value="counts.invites ?? pendingCount" icon="clock" tone="warn" hint="Phản hồi tham dự" />
      <StatTile label="Phòng họp" :value="rooms.length" icon="building" tone="ok" hint="Tài nguyên sẵn sàng" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục cuộc họp" />

    <FilterBar v-model="search" placeholder="Tìm chủ đề cuộc họp, địa điểm, người chủ trì...">
      <NSelect v-if="activeTab !== 'rooms'" v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc trạng thái" class="filter-sel" />
    </FilterBar>

    <div v-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được dữ liệu cuộc họp:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-else-if="loading" :count="4" :height="58" />

    <EmptyState
      v-else-if="!filteredRows.length"
      icon="video"
      :title="search || statusFilter !== 'all' ? 'Không có cuộc họp phù hợp' : 'Chưa có cuộc họp nào'"
      description="Tạo cuộc họp mới hoặc kiểm tra lịch phòng họp trong đơn vị."
    >
      <template #action>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
          <BaseButton v-if="search || statusFilter !== 'all'" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
          <BaseButton size="sm" @click="openCreate">Tạo cuộc họp</BaseButton>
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
        <div class="faint cell-sub">{{ row.room_name || row.location || 'Phòng họp nội bộ' }}{{ row.chair_name ? ` · ${row.chair_name}` : '' }}</div>
      </template>
      <template #cell-start_at="{ value }"><span class="mono">{{ formatDateTime(value) }}</span></template>
      <template #cell-status="{ value }">
        <StatusChip :tone="statusTone(value)">{{ statusLabel(value) }}</StatusChip>
      </template>
    </DataTable>

    <DetailDrawer :open="drawerOpen" :title="detail?.title || detail?.name || 'Chi tiết cuộc họp'" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 16.5px; font-weight: 700; margin: 0">{{ detail?.title || detail?.name || 'Chi tiết cuộc họp' }}</h3>
          <div v-if="detail" style="display: flex; align-items: center; gap: 8px; margin-top: 6px; flex-wrap: wrap">
            <span class="mono">{{ formatDateTime(detail.start_at) }}</span>
            <StatusChip v-if="detail.status" :tone="statusTone(detail.status)">{{ statusLabel(detail.status) }}</StatusChip>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="3" :height="48" />
      <div v-else-if="detail">
        <div class="kv-list">
          <div class="kv"><span class="kv-k">Địa điểm / Phòng</span><span class="kv-v">{{ detail.room_name || detail.location || '—' }}</span></div>
          <div v-if="detail.chair_name" class="kv"><span class="kv-k">Chủ trì</span><span class="kv-v">{{ detail.chair_name }}</span></div>
          <div v-if="detail.end_at" class="kv"><span class="kv-k">Kết thúc</span><span class="kv-v mono">{{ formatDateTime(detail.end_at) }}</span></div>
          <div v-if="detail.agenda || detail.description" class="kv"><span class="kv-k">Nội dung họp</span><span class="kv-v">{{ detail.agenda || detail.description }}</span></div>
          <div v-if="detail.minutes" class="kv"><span class="kv-k">Biên bản</span><span class="kv-v">{{ detail.minutes }}</span></div>
        </div>

        <div v-if="detail.conclusions?.length" style="margin-top: 20px">
          <div class="sec-kicker">Kết luận cuộc họp</div>
          <div class="mt-list">
            <div v-for="c in detail.conclusions" :key="c.id" class="mt-item">
              <strong>{{ c.content || c.title }}</strong>
              <div class="faint">{{ c.assignee_name || 'Chưa phân công' }}</div>
            </div>
          </div>
        </div>
      </div>

      <template #footer>
        <template v-if="detail && activeTab !== 'rooms'">
          <BaseButton v-if="detail.perm?.respond || detail.can_respond" variant="ok" size="sm" :loading="acting" @click="respondMeeting('accept')">
            <AppIcon name="check" :size="15" />
            <span>Xác nhận tham dự</span>
          </BaseButton>
          <BaseButton v-if="detail.perm?.respond || detail.can_respond" variant="secondary" size="sm" :loading="acting" @click="openActionPrompt('decline')">
            Báo bận
          </BaseButton>
          <BaseButton v-if="detail.perm?.edit && detail.status === 'scheduled'" variant="secondary" size="sm" :loading="acting" @click="openEdit(detail)">
            Chỉnh sửa
          </BaseButton>
          <BaseButton v-if="detail.perm?.cancel" variant="warn" size="sm" :loading="acting" @click="openActionPrompt('cancel')">Hủy cuộc họp</BaseButton>
          <BaseButton v-if="detail.perm?.remove" variant="danger" size="sm" :loading="acting" @click="confirmDeleteOpen = true">Xóa</BaseButton>
          <span v-if="!detail.perm?.respond && !detail.can_respond && !detail.perm?.edit && !detail.perm?.cancel && !detail.perm?.remove" class="faint">Thao tác hiển thị theo quyền từ máy chủ</span>
        </template>
      </template>
    </DetailDrawer>

    <BaseModal :open="confirmDeleteOpen" title="Xác nhận xóa cuộc họp" width="420px" @close="confirmDeleteOpen = false">
      <p style="margin: 0; color: var(--ink-soft)">Bạn có chắc chắn muốn xóa cuộc họp <strong>{{ detail?.title }}</strong>? Hành động này không thể hoàn tác.</p>
      <template #footer>
        <BaseButton variant="ghost" @click="confirmDeleteOpen = false">Đóng</BaseButton>
        <BaseButton variant="danger" :loading="acting" @click="deleteMeeting">Xóa cuộc họp</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="actionModal.open" :title="actionModal.act === 'cancel' ? 'Hủy cuộc họp' : 'Báo không tham dự'" width="440px" @close="actionModal.open = false">
      <div class="field-group" style="margin-bottom: 0">
        <label for="mt-act-reason">{{ actionModal.act === 'cancel' ? 'Lý do hủy cuộc họp *' : 'Lý do không tham dự *' }}</label>
        <NInput v-model:value="actionModal.text" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" placeholder="Nhập lý do chi tiết..." :input-props="{ id: 'mt-act-reason' }" />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="actionModal.open = false">Đóng</BaseButton>
        <BaseButton variant="danger" :loading="acting" @click="confirmActionPrompt">Xác nhận</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="createOpen" :title="editingId ? 'Chỉnh sửa cuộc họp' : 'Tạo cuộc họp mới'" @close="closeForm">
      <form id="mt-create-form" @submit.prevent="submitCreate">
        <div class="field-row">
          <div class="field-group">
            <label for="mt-title">Chủ đề cuộc họp *</label>
            <NInput v-model:value="form.title" placeholder="VD: Họp giao ban tiến độ tuần" :input-props="{ id: 'mt-title', required: true }" />
          </div>
          <div class="field-group">
            <label for="mt-kind">Loại cuộc họp *</label>
            <NSelect v-model:value="form.kind" :options="kindOptions" :input-props="{ id: 'mt-kind' }" />
          </div>
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="mt-date">Ngày họp *</label>
            <NInput v-model:value="form.date" placeholder="" :input-props="{ id: 'mt-date', type: 'date', required: true }" />
          </div>
          <div class="field-group">
            <label for="mt-room">Phòng họp</label>
            <NSelect v-model:value="form.room_id" clearable :options="roomOptions" placeholder="Chọn hoặc tự nhập địa điểm" :input-props="{ id: 'mt-room' }" />
          </div>
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="mt-start">Giờ bắt đầu *</label>
            <NInput v-model:value="form.start_time" placeholder="" :input-props="{ id: 'mt-start', type: 'time', required: true }" />
          </div>
          <div class="field-group">
            <label for="mt-end">Giờ kết thúc *</label>
            <NInput v-model:value="form.end_time" placeholder="" :input-props="{ id: 'mt-end', type: 'time', required: true }" />
          </div>
        </div>
        <div class="field-group">
          <label for="mt-loc">Địa điểm / Liên kết họp trực tuyến</label>
          <NInput v-model:value="form.location" placeholder="VD: Phòng họp 1 tầng 2" :input-props="{ id: 'mt-loc' }" />
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="mt-agenda">Nội dung dự kiến</label>
          <NInput v-model:value="form.agenda" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" placeholder="Chương trình và tài liệu cần chuẩn bị..." :input-props="{ id: 'mt-agenda' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="closeForm">Hủy</BaseButton>
        <BaseButton type="submit" form="mt-create-form" :loading="creating">{{ editingId ? 'Lưu thay đổi' : 'Tạo cuộc họp' }}</BaseButton>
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

const activeTab = ref('list');
const search = ref('');
const statusFilter = ref('all');
const loading = ref(false);
const loadError = ref('');

const meetings = ref([]);
const weekMeetings = ref([]);
const inviteMeetings = ref([]);
const rooms = ref([]);
const counts = ref({});
const meta = ref({ kinds: {}, perms: {} });

const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);
const confirmDeleteOpen = ref(false);
const actionModal = reactive({ open: false, act: 'decline', text: '' });

const createOpen = ref(false);
const editingId = ref(null);
const creating = ref(false);
const form = reactive({ title: '', kind: 'topic', date: '', start_time: '08:30', end_time: '10:00', room_id: null, location: '', agenda: '' });

const navTabs = computed(() => [
  { key: 'list', label: 'Danh sách cuộc họp', count: meetings.value.length || null },
  { key: 'invites', label: 'Chờ xác nhận', count: counts.value.invites || null },
  { key: 'week', label: 'Lịch tuần', count: weekMeetings.value.length || null },
  { key: 'rooms', label: 'Phòng họp' }
]);

const DEFAULT_KINDS = {
  weekly_briefing: 'Giao ban tuần',
  topic: 'Họp chuyên đề',
  dept: 'Họp phòng',
  external: 'Làm việc với đơn vị ngoài',
  citizen: 'Tiếp công dân',
  flag_ceremony: 'Lễ chào cờ đầu tuần',
  business_trip: 'Công tác ngoài cơ quan'
};

const kindOptions = computed(() => {
  const src = (meta.value?.kinds && Object.keys(meta.value.kinds).length) ? meta.value.kinds : DEFAULT_KINDS;
  return Object.entries(src).map(([value, label]) => ({ value, label }));
});

const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Đã lên lịch', value: 'scheduled' },
  { label: 'Đang diễn ra', value: 'ongoing' },
  { label: 'Đã kết thúc', value: 'done' },
  { label: 'Đã hủy', value: 'cancelled' }
];

const meetingCols = [
  { key: 'title', label: 'Cuộc họp / Địa điểm' },
  { key: 'start_at', label: 'Thời gian' },
  { key: 'status', label: 'Trạng thái' }
];

const roomCols = [
  { key: 'name', label: 'Tên phòng họp' },
  { key: 'capacity', label: 'Sức chứa', align: 'right', width: '110px' },
  { key: 'location', label: 'Vị trí' }
];

const activeColumns = computed(() => (activeTab.value === 'rooms' ? roomCols : meetingCols));
const pendingCount = computed(() => meetings.value.filter((m) => m.my_status === 'pending').length);
const roomOptions = computed(() => rooms.value.map((r) => ({ label: `${r.name}${r.capacity ? ` (${r.capacity} chỗ)` : ''}`, value: r.id })));

const filteredRows = computed(() => {
  const list = activeTab.value === 'week'
    ? weekMeetings.value
    : (activeTab.value === 'rooms' ? rooms.value : (activeTab.value === 'invites' ? inviteMeetings.value : meetings.value));
  const q = search.value.trim().toLowerCase();
  return list.filter((r) => {
    if (activeTab.value !== 'rooms' && statusFilter.value !== 'all' && r.status !== statusFilter.value) return false;
    if (!q) return true;
    return JSON.stringify(r).toLowerCase().includes(q);
  });
});

function statusLabel(s) {
  return ({ scheduled: 'Đã lên lịch', ongoing: 'Đang họp', done: 'Đã xong', completed: 'Đã xong', cancelled: 'Đã hủy' })[s] || s || 'Sẵn sàng';
}
function statusTone(s) {
  return ({ scheduled: 'info', ongoing: 'doing', done: 'done', completed: 'done', cancelled: 'cancelled' })[s] || 'done';
}
function formatDateTime(s) {
  if (!s) return '—';
  const p = String(s).slice(0, 10).split('-');
  const d = p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : String(s);
  return String(s).length > 10 ? `${d} ${String(s).slice(11, 16)}` : d;
}
function resetFilters() {
  search.value = '';
  statusFilter.value = 'all';
}

function loadSample() {
  counts.value = { mine: 1, invites: 1, created: 0 };
  rooms.value = [{ id: 1, name: 'Phòng họp lớn tầng 2', capacity: 24, location: 'Trụ sở chính' }];
  meetings.value = [
    {
      id: 1,
      title: 'Họp giao ban tiến độ giải ngân tháng 12 (mẫu)',
      room_name: 'Phòng họp lớn tầng 2',
      chair_name: 'Lãnh đạo Ban',
      start_at: '2026-12-15 08:30',
      end_at: '2026-12-15 10:00',
      status: 'scheduled',
      agenda: 'Kiểm điểm tiến độ các gói thầu xây lắp.',
      perm: { respond: true, edit: true, cancel: true, remove: false }
    }
  ];
  inviteMeetings.value = [...meetings.value];
  weekMeetings.value = [...meetings.value];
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
    if (activeTab.value === 'week') {
      const res = await api.get('/api/meetings/week');
      weekMeetings.value = Array.isArray(res) ? res : (res?.items || res?.meetings || []);
    } else if (activeTab.value === 'invites') {
      const res = await api.get('/api/meetings?scope=invites');
      inviteMeetings.value = Array.isArray(res) ? res : (res?.meetings || res?.items || []);
    } else if (activeTab.value === 'rooms') {
      const res = await api.get('/api/meetings/rooms');
      rooms.value = Array.isArray(res) ? res : (res?.rooms || res?.items || []);
    } else {
      const res = await api.get('/api/meetings');
      meetings.value = Array.isArray(res) ? res : (res?.meetings || res?.items || []);
    }
  } catch (e) {
    loadError.value = e?.message || 'Không tải được dữ liệu cuộc họp';
  } finally {
    loading.value = false;
  }
}

async function loadAll() {
  if (auth.previewMode) {
    loadSample();
    return;
  }
  api.get('/api/meetings/meta').then((m) => { if (m) meta.value = m; }).catch(() => {});
  api.get('/api/meetings/counts').then((c) => { if (c) counts.value = c; }).catch(() => {});
  api.get('/api/meetings/rooms').then((r) => { rooms.value = Array.isArray(r) ? r : (r?.rooms || r?.items || []); }).catch(() => {});
  await loadTab();
}

async function openDetail(row) {
  drawerOpen.value = true;
  if (auth.previewMode || activeTab.value === 'rooms') {
    detail.value = row;
    return;
  }
  detailLoading.value = true;
  try {
    detail.value = await api.get(`/api/meetings/${row.id}`);
  } catch {
    detail.value = row;
  } finally {
    detailLoading.value = false;
  }
}

function openCreate() {
  editingId.value = null;
  form.title = '';
  form.kind = 'topic';
  form.date = '';
  form.start_time = '08:30';
  form.end_time = '10:00';
  form.room_id = null;
  form.location = '';
  form.agenda = '';
  createOpen.value = true;
}

function openEdit(row) {
  editingId.value = row.id;
  form.title = row.title || '';
  form.kind = row.kind || 'topic';
  form.date = row.start_at ? String(row.start_at).slice(0, 10) : '';
  form.start_time = row.start_at && String(row.start_at).length >= 16 ? String(row.start_at).slice(11, 16) : '08:30';
  form.end_time = row.end_at && String(row.end_at).length >= 16 ? String(row.end_at).slice(11, 16) : '10:00';
  form.room_id = row.room_id ?? null;
  form.location = row.location || '';
  form.agenda = row.agenda || '';
  createOpen.value = true;
}

function closeForm() {
  createOpen.value = false;
  editingId.value = null;
}

async function submitCreate() {
  if (auth.previewMode) {
    closeForm();
    toast.push('Chế độ xem mẫu: đã đóng.', 'ok');
    return;
  }
  if (!form.title.trim() || !form.date || !form.kind) return;
  creating.value = true;
  try {
    const payload = {
      title: form.title.trim(),
      kind: form.kind,
      start_at: `${form.date} ${form.start_time || '08:30'}:00`,
      end_at: `${form.date} ${form.end_time || '10:00'}:00`,
      room_id: form.room_id || null,
      location: form.location || undefined,
      agenda: form.agenda || undefined
    };
    if (editingId.value) {
      await api.put(`/api/meetings/${editingId.value}`, payload);
      toast.push('Đã cập nhật cuộc họp', 'ok');
      drawerOpen.value = false;
    } else {
      await api.post('/api/meetings', payload);
      toast.push('Đã tạo cuộc họp mới', 'ok');
    }
    closeForm();
    await loadAll();
  } catch (e) {
    toast.push(e?.status === 401 ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' : (e?.message || 'Không lưu được cuộc họp'), 'danger');
  } finally {
    creating.value = false;
  }
}

async function deleteMeeting() {
  if (!detail.value?.id) return;
  if (auth.previewMode) {
    confirmDeleteOpen.value = false;
    drawerOpen.value = false;
    toast.push('Chế độ xem mẫu: đã mô phỏng xóa.', 'ok');
    return;
  }
  acting.value = true;
  try {
    await api.del(`/api/meetings/${detail.value.id}`);
    toast.push('Đã xóa cuộc họp', 'ok');
    confirmDeleteOpen.value = false;
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.status === 401 ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' : (e?.message || 'Không xóa được cuộc họp'), 'danger');
  } finally {
    acting.value = false;
  }
}

function openActionPrompt(act) {
  actionModal.act = act;
  actionModal.text = '';
  actionModal.open = true;
}

async function confirmActionPrompt() {
  const txt = actionModal.text.trim();
  if (!txt) {
    toast.push('Vui lòng nhập lý do thực hiện.', 'danger');
    return;
  }
  if (actionModal.act === 'cancel') {
    await cancelMeeting(txt);
  } else {
    await respondMeeting('decline', txt);
  }
  actionModal.open = false;
}

async function respondMeeting(response, note) {
  if (!detail.value?.id) return;
  if (auth.previewMode) {
    drawerOpen.value = false;
    toast.push('Chế độ xem mẫu: đã phản hồi tham dự.', 'ok');
    return;
  }
  acting.value = true;
  try {
    await api.post(`/api/meetings/${detail.value.id}/respond`, { response, note: note || undefined });
    toast.push('Đã ghi nhận phản hồi tham dự', 'ok');
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không phản hồi được', 'danger');
  } finally {
    acting.value = false;
  }
}

async function cancelMeeting(reason) {
  if (!detail.value?.id || auth.previewMode) return;
  acting.value = true;
  try {
    await api.post(`/api/meetings/${detail.value.id}/cancel`, { reason });
    toast.push('Đã hủy cuộc họp', 'ok');
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không hủy được cuộc họp', 'danger');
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
.mt-list { display: flex; flex-direction: column; gap: 8px; }
.mt-item { padding: 10px 12px; border-radius: var(--r-sm); background: var(--surface-2); border: 1px solid var(--border); font-size: 13px; }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .filter-sel { width: 100%; } }
</style>

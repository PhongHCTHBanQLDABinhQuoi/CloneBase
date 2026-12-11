<template>
  <div>
    <PageHeader
      title="Nghỉ phép &amp; Vắng mặt"
      subtitle="Đăng ký nghỉ, theo dõi quỹ phép năm, duyệt theo thẩm quyền và lịch nghỉ toàn phòng"
      badge="timeoff"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton @click="openCreateModal">
          <AppIcon name="plus" :size="16" />
          <span>Đăng ký nghỉ</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Quỹ phép còn lại" :value="balanceText" icon="calendar" tone="ok" hint="Kỳ năm hiện tại" />
      <StatTile label="Chờ tôi duyệt" :value="counts.approve || 0" icon="clock" tone="warn" hint="Đơn cần xử lý" />
      <StatTile label="Đơn của tôi" :value="counts.mine || rows.length" icon="inbox" tone="accent" hint="Trong mục đang xem" />
      <StatTile label="Nghỉ hôm nay" :value="todayCount" icon="users" tone="info" hint="Theo phạm vi được xem" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục nghỉ phép" />

    <!-- Tab 4: Quỹ phép & Lịch hôm nay -->
    <template v-if="activeTab === 'balance'">
      <div v-if="loadError" class="error-banner" role="alert" style="margin-bottom: 16px">
        <span><strong>Không tải được dữ liệu quỹ phép:</strong> {{ loadError }}</span>
        <BaseButton variant="secondary" size="sm" @click="loadAll">Thử lại</BaseButton>
      </div>

      <div class="bal-grid">
        <BaseCard>
          <div class="card-head">
            <div>
              <h3 class="sec-h">Quỹ phép cá nhân</h3>
              <p class="faint" style="margin: 2px 0 0">Tổng hạn mức và số ngày phép năm còn lại</p>
            </div>
          </div>
          <SkeletonBlock v-if="loading" :count="2" :height="64" />
          <div v-else-if="balances.length" class="bal-list">
            <div v-for="(b, i) in balances" :key="i" class="bal-item">
              <div class="bal-row-top">
                <div>
                  <strong>{{ b.type_name || b.name || 'Phép năm' }}</strong>
                  <div class="faint tabular">Đã dùng {{ fmtNum(b.used || 0) }} / Tổng {{ fmtNum(b.total || b.entitled || 0) }} ngày</div>
                </div>
                <StatusChip tone="done">{{ fmtNum(balRemaining(b)) }} ngày còn</StatusChip>
              </div>
              <div class="bal-track" aria-hidden="true">
                <div class="bal-fill" :style="{ width: `${balPercent(b)}%` }"></div>
              </div>
            </div>
          </div>
          <EmptyState v-else icon="calendar" title="Chưa có dữ liệu quỹ phép" description="Phân hệ sẽ hiển thị số ngày phép khi được cấp hạn mức năm." />
        </BaseCard>

        <BaseCard>
          <div class="card-head">
            <div>
              <h3 class="sec-h">Vắng mặt hôm nay</h3>
              <p class="faint" style="margin: 2px 0 0">Nhân sự có lịch nghỉ đã duyệt trong ngày</p>
            </div>
          </div>
          <SkeletonBlock v-if="loading" :count="2" :height="64" />
          <div v-else-if="todayList.length" class="bal-list">
            <div v-for="(t, i) in todayList" :key="i" class="bal-item">
              <div class="bal-row-top">
                <div>
                  <strong>{{ t.user_name || '—' }}</strong>
                  <div class="faint">{{ t.department_name || 'Nội bộ' }} · {{ spanText(t) }}</div>
                </div>
                <StatusChip tone="accent">{{ t.type_name || 'Nghỉ' }}</StatusChip>
              </div>
            </div>
          </div>
          <EmptyState v-else icon="users" title="Hôm nay nhân sự đi làm đầy đủ" description="Không có lịch nghỉ nào phát sinh trong hôm nay." />
        </BaseCard>
      </div>
    </template>

    <!-- Tab 1..3: Danh sách đơn nghỉ -->
    <template v-else>
      <FilterBar v-model="search" placeholder="Tìm theo loại nghỉ, người nghỉ, lý do...">
        <NSelect
          v-model:value="statusFilter"
          :options="statusOptions"
          aria-label="Lọc theo trạng thái"
          class="filter-sel"
        />
      </FilterBar>

      <div v-if="loadError" class="error-banner" role="alert">
        <span><strong>Không tải được dữ liệu nghỉ phép:</strong> {{ loadError }}</span>
        <BaseButton variant="secondary" size="sm" @click="loadRequests">Thử lại</BaseButton>
      </div>

      <SkeletonBlock v-else-if="loading" :count="4" :height="60" />

      <EmptyState
        v-else-if="!filteredRows.length"
        icon="inbox"
        :title="search || statusFilter !== 'all' ? 'Không tìm thấy đơn phù hợp' : 'Chưa có đơn nghỉ nào trong mục này'"
        description="Bạn có thể tạo đơn đăng ký nghỉ mới hoặc đổi điều kiện lọc."
      >
        <template #action>
          <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
            <BaseButton v-if="search || statusFilter !== 'all'" variant="secondary" size="sm" @click="resetFilters">
              Xóa bộ lọc
            </BaseButton>
            <BaseButton size="sm" @click="openCreateModal">
              <AppIcon name="plus" :size="15" />
              <span>Đăng ký nghỉ</span>
            </BaseButton>
          </div>
        </template>
      </EmptyState>

      <DataTable
        v-else
        :columns="columns"
        :rows="filteredRows"
        :selected-key="detail?.id ?? null"
        @row-click="openDetail"
      >
        <template #cell-who="{ row }">
          <div class="cell-primary">{{ activeTab === 'mine' ? (row.type_name || 'Nghỉ phép') : (row.user_name || '—') }}</div>
          <div class="faint cell-sub">{{ activeTab === 'mine' ? (row.reason || '—') : (row.type_name || 'Nghỉ phép') }}</div>
        </template>
        <template #cell-span="{ row }">
          <span class="tabular">{{ spanText(row) }}</span>
        </template>
        <template #cell-days="{ row }">
          <strong>{{ fmtNum(row.days) }}</strong> {{ row.unit === 'hour' ? 'giờ' : 'ngày' }}
        </template>
        <template #cell-status="{ row }">
          <div style="display: flex; gap: 6px; flex-wrap: wrap">
            <StatusChip :tone="statusTone(row.status)">{{ statusLabel(row.status) }}</StatusChip>
            <StatusChip v-if="row.is_urgent" tone="danger">Đột xuất</StatusChip>
            <StatusChip v-if="row.is_late" tone="review">Nộp muộn</StatusChip>
          </div>
        </template>
      </DataTable>
    </template>

    <!-- Ngăn chi tiết đơn nghỉ -->
    <DetailDrawer
      :open="drawerOpen"
      :title="detail?.type_name || 'Chi tiết đơn nghỉ'"
      @close="drawerOpen = false"
    >
      <template #header>
        <div>
          <h3 style="font-size: 17px; font-weight: 700; margin: 0">{{ detail?.type_name || 'Chi tiết đơn nghỉ' }}</h3>
          <div v-if="detail" style="display: flex; align-items: center; gap: 8px; margin-top: 6px; flex-wrap: wrap">
            <span class="faint">{{ detail.user_name || '—' }}</span>
            <StatusChip :tone="statusTone(detail.status)">{{ statusLabel(detail.status) }}</StatusChip>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="3" :height="48" />
      <div v-else-if="detail">
        <div class="kv-list">
          <div class="kv"><span class="kv-k">Thời gian</span><span class="kv-v tabular">{{ spanText(detail) }}</span></div>
          <div class="kv"><span class="kv-k">Tổng lượng</span><span class="kv-v tabular"><strong>{{ fmtNum(detail.days) }}</strong> ngày</span></div>
          <div v-if="detail.department_name" class="kv"><span class="kv-k">Phòng ban</span><span class="kv-v">{{ detail.department_name }}</span></div>
          <div v-if="detail.reason" class="kv"><span class="kv-k">Lý do</span><span class="kv-v">{{ detail.reason }}</span></div>
          <div v-if="detail.location" class="kv"><span class="kv-k">Địa điểm</span><span class="kv-v">{{ detail.location }}</span></div>
          <div v-if="detail.handover_name" class="kv"><span class="kv-k">Bàn giao cho</span><span class="kv-v">{{ detail.handover_name }}</span></div>
          <div v-if="detail.approver_name" class="kv"><span class="kv-k">Người duyệt</span><span class="kv-v">{{ detail.approver_name }}</span></div>
          <div v-if="detail.decision_note" class="kv"><span class="kv-k">Ý kiến duyệt</span><span class="kv-v">{{ detail.decision_note }}</span></div>
        </div>

        <div v-if="detail.history && detail.history.length" style="margin-top: 22px">
          <div class="sec-kicker">Lịch sử xử lý</div>
          <div class="hist-list">
            <div v-for="(h, i) in detail.history" :key="i" class="hist-row">
              <span class="hist-dot" aria-hidden="true"></span>
              <div class="hist-content">
                <div class="hist-actor">
                  <b>{{ h.user_name || 'Hệ thống' }}</b>
                  <span class="mono">{{ String(h.created_at || '').slice(0, 16).replace('T', ' ') }}</span>
                </div>
                <div v-if="h.note || h.text" class="hist-note">{{ h.note || h.text }}</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <template #footer>
        <template v-if="detail && detail.perm">
          <BaseButton v-if="detail.perm.decide" variant="ok" size="sm" :loading="acting" @click="doApprove">
            <AppIcon name="check" :size="15" />
            <span>Duyệt đơn</span>
          </BaseButton>
          <BaseButton v-if="detail.perm.decide" variant="secondary" size="sm" :loading="acting" @click="openActionPrompt('reject')">
            Không duyệt
          </BaseButton>
          <BaseButton v-if="detail.perm.cancel" variant="danger" size="sm" :loading="acting" @click="openActionPrompt('cancel')">
            <AppIcon name="x" :size="15" />
            <span>Hủy đơn</span>
          </BaseButton>
          <span v-if="!detail.perm.decide && !detail.perm.cancel" class="faint">Chỉ xem theo phạm vi quyền</span>
        </template>
      </template>
    </DetailDrawer>

    <!-- Modal Đăng ký nghỉ -->
    <BaseModal :open="createOpen" title="Đăng ký nghỉ / vắng mặt" @close="createOpen = false">
      <form id="timeoff-create-form" @submit.prevent="submitCreate">
        <div class="field-group">
          <label for="to-type">Loại nghỉ / vắng mặt *</label>
          <NSelect
            v-model:value="form.type_id"
            :options="types"
            label-field="name"
            value-field="id"
            :input-props="{ id: 'to-type' }"
            @update:value="refreshPreview"
          />
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="to-from">Từ ngày *</label>
            <NInput
              v-model:value="form.from_date"
              placeholder=""
              :input-props="{ id: 'to-from', type: 'date', required: true }"
              @update:value="refreshPreview"
            />
          </div>
          <div class="field-group">
            <label for="to-to">Đến ngày (trống nếu 1 ngày)</label>
            <NInput
              v-model:value="form.to_date"
              placeholder=""
              :input-props="{ id: 'to-to', type: 'date' }"
              @update:value="refreshPreview"
            />
          </div>
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="to-part">Buổi nghỉ</label>
            <NSelect
              v-model:value="form.part"
              :options="partOptions"
              :input-props="{ id: 'to-part' }"
              @update:value="refreshPreview"
            />
          </div>
          <div class="field-group">
            <label for="to-loc">Địa điểm (nếu công tác)</label>
            <NInput
              v-model:value="form.location"
              placeholder="Không bắt buộc"
              :input-props="{ id: 'to-loc' }"
            />
          </div>
        </div>
        <div v-if="previewInfo" class="preview-box">
          <strong>Dự kiến khấu trừ:</strong> {{ fmtNum(previewInfo.days) }} ngày
          <div v-if="previewInfo.warnings?.length" style="color: var(--warn); margin-top: 4px">{{ previewInfo.warnings[0] }}</div>
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="to-reason">Lý do / Nội dung *</label>
          <NInput
            v-model:value="form.reason"
            type="textarea"
            :autosize="{ minRows: 3, maxRows: 5 }"
            placeholder="Nhập lý do đề xuất nghỉ..."
            :input-props="{ id: 'to-reason', required: true }"
          />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="timeoff-create-form" :loading="creating">Gửi đơn</BaseButton>
      </template>
    </BaseModal>

    <!-- Modal nhập lý do Trả lại / Hủy -->
    <BaseModal :open="!!actionKind" :title="actionKind === 'reject' ? 'Không duyệt đơn' : 'Hủy đơn nghỉ'" width="460px" @close="actionKind = ''">
      <div class="field-group" style="margin-bottom: 0">
        <label for="to-act-note">{{ actionKind === 'reject' ? 'Lý do không duyệt *' : 'Lý do hủy (nếu có)' }}</label>
        <NInput
          v-model:value="actionNote"
          type="textarea"
          :autosize="{ minRows: 3, maxRows: 5 }"
          :input-props="{ id: 'to-act-note', required: actionKind === 'reject' }"
        />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="actionKind = ''">Đóng</BaseButton>
        <BaseButton :variant="actionKind === 'cancel' ? 'danger' : 'accent'" :loading="acting" @click="submitActionPrompt">
          Xác nhận
        </BaseButton>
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
import BaseCard from '@/components/ui/BaseCard.vue';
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

const activeTab = ref('mine');
const search = ref('');
const statusFilter = ref('all');
const loading = ref(false);
const loadError = ref('');

const rows = ref([]);
const counts = ref({ mine: 0, approve: 0, dept: 0 });
const types = ref([]);
const balances = ref([]);
const todayList = ref([]);

const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);

const createOpen = ref(false);
const creating = ref(false);
const previewInfo = ref(null);
const form = reactive({
  type_id: 1,
  from_date: '',
  to_date: '',
  part: 'full',
  location: '',
  reason: ''
});

const actionKind = ref('');
const actionNote = ref('');

const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Chờ duyệt', value: 'pending' },
  { label: 'Đã duyệt', value: 'approved' },
  { label: 'Không duyệt', value: 'rejected' },
  { label: 'Đã hủy', value: 'cancelled' }
];

const partOptions = [
  { label: 'Cả ngày', value: 'full' },
  { label: 'Buổi sáng', value: 'am' },
  { label: 'Buổi chiều', value: 'pm' }
];

const navTabs = computed(() => [
  { key: 'mine', label: 'Của tôi', count: null },
  { key: 'approve', label: 'Chờ tôi duyệt', count: counts.value.approve || 0 },
  { key: 'dept', label: 'Theo phòng', count: null },
  { key: 'balance', label: 'Quỹ phép & Lịch', count: null }
]);

const columns = [
  { key: 'who', label: 'Đơn nghỉ / Người đề xuất' },
  { key: 'span', label: 'Thời gian' },
  { key: 'days', label: 'Số ngày', align: 'right', width: '120px' },
  { key: 'status', label: 'Trạng thái' }
];

const filteredRows = computed(() => {
  const q = search.value.trim().toLowerCase();
  return rows.value.filter((d) => {
    if (statusFilter.value !== 'all' && d.status !== statusFilter.value) return false;
    if (!q) return true;
    return `${d.user_name || ''} ${d.type_name || ''} ${d.reason || ''}`.toLowerCase().includes(q);
  });
});

function balRemaining(b) {
  return b.remaining ?? ((b.total || b.entitled || 0) - (b.used || 0));
}

function balPercent(b) {
  const total = Number(b.total || b.entitled || 0);
  if (total <= 0) return 0;
  const rem = Math.max(0, Math.min(total, Number(balRemaining(b))));
  return Math.round((rem / total) * 100);
}

const balanceText = computed(() => {
  if (!balances.value.length) return '—';
  return `${fmtNum(balRemaining(balances.value[0]))} ngày`;
});

const todayCount = computed(() => todayList.value.length);

const STATUS_MAP = {
  pending: ['Chờ duyệt', 'review'],
  approved: ['Đã duyệt', 'done'],
  rejected: ['Không duyệt', 'danger'],
  cancelled: ['Đã hủy', 'cancelled']
};

function statusLabel(s) { return (STATUS_MAP[s] && STATUS_MAP[s][0]) || s || '—'; }
function statusTone(s) { return (STATUS_MAP[s] && STATUS_MAP[s][1]) || 'todo'; }
function fmtNum(n) { const v = Number(n || 0); return Number.isInteger(v) ? String(v) : v.toFixed(1); }
function fmtDate(s) {
  if (!s) return '';
  const p = String(s).slice(0, 10).split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s;
}
function spanText(d) {
  if (d.unit === 'hour') {
    return `${fmtDate(d.from_date)} ${d.from_time || ''}${d.to_time ? '–' + d.to_time : ''} · ${fmtNum(d.hours)} giờ`;
  }
  const partMap = { am: 'Buổi sáng', pm: 'Buổi chiều' };
  const from = fmtDate(d.from_date) + (d.from_part && partMap[d.from_part] ? ` (${partMap[d.from_part]})` : '');
  if (!d.to_date || d.to_date === d.from_date) return from;
  const to = fmtDate(d.to_date) + (d.to_part && partMap[d.to_part] ? ` (${partMap[d.to_part]})` : '');
  return `${from} → ${to}`;
}

function resetFilters() {
  search.value = '';
  statusFilter.value = 'all';
}

function loadSamplePreviewData() {
  counts.value = { mine: 2, approve: 2, dept: 3 };
  types.value = [{ id: 1, name: 'Nghỉ phép năm' }, { id: 2, name: 'Nghỉ ốm / việc riêng' }];
  balances.value = [{ type_name: 'Phép năm 2026', total: 12, used: 3.5, remaining: 8.5 }];
  todayList.value = [
    { user_name: 'Nhân sự mẫu A', department_name: 'Phòng HC-TH', type_name: 'Phép năm', from_date: '2026-12-11', from_part: 'full', days: 1 }
  ];
  const sampleAll = [
    {
      id: 101,
      user_name: 'Nhân sự mẫu B',
      type_name: 'Nghỉ phép năm',
      from_date: '2026-12-15',
      to_date: '2026-12-16',
      days: 2,
      status: 'pending',
      reason: 'Giải quyết việc gia đình (dữ liệu mẫu)',
      department_name: 'Phòng KT-DA',
      approver_name: 'Trưởng phòng mẫu',
      perm: { decide: true, cancel: false },
      history: [{ created_at: '2026-12-11T08:15', user_name: 'Nhân sự mẫu B', note: 'Gửi đơn đề xuất' }]
    },
    {
      id: 102,
      user_name: 'Chế độ xem mẫu',
      type_name: 'Nghỉ phép năm',
      from_date: '2026-12-21',
      to_date: '2026-12-21',
      from_part: 'am',
      to_part: 'am',
      days: 0.5,
      status: 'approved',
      reason: 'Khám sức khỏe định kỳ (mẫu)',
      department_name: 'Phòng HC-TH',
      approver_name: 'Lãnh đạo Ban',
      perm: { decide: false, cancel: true },
      history: [{ created_at: '2026-12-10T14:20', user_name: 'Lãnh đạo Ban', note: 'Đã phê duyệt' }]
    }
  ];
  rows.value = activeTab.value === 'approve' ? [sampleAll[0]] : sampleAll;
}

async function loadRequests() {
  if (activeTab.value === 'balance') return;
  loadError.value = '';
  loading.value = true;
  if (auth.previewMode) {
    loadSamplePreviewData();
    loading.value = false;
    return;
  }
  try {
    const res = await api.get(`/api/timeoff/requests?scope=${activeTab.value}`);
    rows.value = Array.isArray(res) ? res : (res?.items || []);
  } catch (e) {
    loadError.value = e?.message || 'Lỗi kết nối API';
    rows.value = [];
  } finally {
    loading.value = false;
  }
}

async function loadAll() {
  loadError.value = '';
  if (auth.previewMode) {
    loadSamplePreviewData();
    return;
  }
  loading.value = true;
  try {
    const [cntRes, balRes, todayRes] = await Promise.allSettled([
      api.get('/api/timeoff/requests/counts'),
      api.get('/api/timeoff/balances'),
      api.get('/api/timeoff/today')
    ]);
    if (cntRes.status === 'fulfilled' && cntRes.value) counts.value = cntRes.value;
    if (balRes.status === 'fulfilled' && balRes.value) {
      balances.value = Array.isArray(balRes.value) ? balRes.value : (balRes.value.items || [balRes.value]);
    }
    if (todayRes.status === 'fulfilled' && todayRes.value) {
      todayList.value = Array.isArray(todayRes.value) ? todayRes.value : (todayRes.value.items || []);
    }
  } catch (e) {
    loadError.value = e?.message || 'Lỗi tải dữ liệu tổng hợp';
  } finally {
    loading.value = false;
  }
  await loadRequests();
}

async function openDetail(row) {
  drawerOpen.value = true;
  if (auth.previewMode) {
    detail.value = row;
    return;
  }
  detailLoading.value = true;
  detail.value = null;
  try {
    detail.value = await api.get(`/api/timeoff/requests/${row.id}`);
  } catch (e) {
    toast.push(e?.message || 'Không tải được chi tiết đơn', 'danger');
    drawerOpen.value = false;
  } finally {
    detailLoading.value = false;
  }
}

async function openCreateModal() {
  createOpen.value = true;
  previewInfo.value = null;
  if (!types.value.length && !auth.previewMode) {
    try {
      const res = await api.get('/api/timeoff/types');
      types.value = (Array.isArray(res) ? res : (res?.items || [])).filter((t) => !t.deleted_at);
      if (types.value.length) form.type_id = types.value[0].id;
    } catch {
      toast.push('Không tải được danh mục loại nghỉ', 'danger');
    }
  }
}

async function refreshPreview() {
  if (!form.type_id || !form.from_date || auth.previewMode) return;
  const qs = new URLSearchParams({
    type_id: String(form.type_id),
    from_date: form.from_date,
    to_date: form.to_date || form.from_date,
    from_part: form.part,
    to_part: form.part
  });
  try {
    previewInfo.value = await api.get(`/api/timeoff/preview?${qs.toString()}`);
  } catch {
    previewInfo.value = null;
  }
}

async function submitCreate() {
  if (auth.previewMode) {
    toast.push('Đang ở chế độ xem mẫu — không gửi lên máy chủ.');
    createOpen.value = false;
    return;
  }
  const reason = (form.reason || '').trim();
  if (!form.from_date || !reason) {
    toast.push('Vui lòng nhập đầy đủ từ ngày và lý do nghỉ.', 'danger');
    return;
  }
  creating.value = true;
  try {
    const body = { type_id: form.type_id, from_date: form.from_date, reason };
    if (form.to_date) body.to_date = form.to_date;
    if (form.part !== 'full') { body.from_part = form.part; body.to_part = form.part; }
    if (form.location) body.location = form.location;
    const res = await api.post('/api/timeoff/requests', body);
    toast.push(`Đã gửi đơn — ${fmtNum(res?.days)} ngày`, 'ok');
    createOpen.value = false;
    form.reason = '';
    activeTab.value = 'mine';
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không gửi được đơn', 'danger');
  } finally {
    creating.value = false;
  }
}

async function doApprove() {
  if (!detail.value || auth.previewMode) {
    if (auth.previewMode) {
      toast.push('Chế độ xem mẫu: đã mô phỏng duyệt đơn.', 'ok');
      drawerOpen.value = false;
    }
    return;
  }
  acting.value = true;
  try {
    await api.post(`/api/timeoff/requests/${detail.value.id}/approve`, {});
    toast.push('Đã duyệt đơn nghỉ', 'ok');
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không duyệt được đơn', 'danger');
  } finally {
    acting.value = false;
  }
}

function openActionPrompt(kind) {
  actionKind.value = kind;
  actionNote.value = '';
}

async function submitActionPrompt() {
  if (!detail.value) return;
  if (auth.previewMode) {
    toast.push('Chế độ xem mẫu: thao tác mô phỏng hoàn tất.', 'ok');
    actionKind.value = '';
    drawerOpen.value = false;
    return;
  }
  const note = (actionNote.value || '').trim();
  if (actionKind.value === 'reject' && !note) {
    toast.push('Vui lòng nhập lý do không duyệt', 'danger');
    return;
  }
  acting.value = true;
  try {
    const endpoint = actionKind.value === 'reject' ? 'reject' : 'cancel';
    const body = note ? { reason: note } : {};
    await api.post(`/api/timeoff/requests/${detail.value.id}/${endpoint}`, body);
    toast.push(actionKind.value === 'reject' ? 'Đã ghi nhận không duyệt' : 'Đã hủy đơn', 'ok');
    actionKind.value = '';
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Thao tác thất bại', 'danger');
  } finally {
    acting.value = false;
  }
}

watch(activeTab, () => {
  loadRequests();
});

onMounted(loadAll);
</script>

<style scoped>
.stat-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 18px;
}
.bal-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}
.card-head {
  margin-bottom: 14px;
}
.sec-h {
  font-size: 15.5px;
  font-weight: 700;
}
.bal-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.bal-item {
  padding: 12px 14px;
  border-radius: var(--r-sm);
  background: var(--surface-2);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.bal-row-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.bal-track {
  height: 6px;
  border-radius: var(--r-pill);
  background: var(--surface-3);
  overflow: hidden;
}
.bal-fill {
  height: 100%;
  border-radius: var(--r-pill);
  background: var(--accent);
  transition: width var(--t-base);
}
.filter-sel {
  width: 190px;
}
.cell-primary {
  font-weight: 600;
  color: var(--ink);
}
.cell-sub {
  margin-top: 2px;
}
.kv-list {
  display: flex;
  flex-direction: column;
}
.kv {
  display: flex;
  gap: 14px;
  padding: 10px 0;
  border-bottom: 1px solid var(--border);
  font-size: 13.5px;
}
.kv-k {
  width: 118px;
  flex-shrink: 0;
  color: var(--ink-faint);
  font-weight: 500;
}
.kv-v {
  flex: 1;
  color: var(--ink);
}
.sec-kicker {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--ink-faint);
  margin-bottom: 12px;
}
.hist-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
  position: relative;
  padding-left: 16px;
}
.hist-list::before {
  content: '';
  position: absolute;
  left: 5px;
  top: 6px;
  bottom: 6px;
  width: 1.5px;
  background: var(--border-strong);
}
.hist-row {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.hist-dot {
  position: absolute;
  left: -15px;
  top: 5px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--accent);
  border: 2px solid var(--surface);
  box-shadow: 0 0 0 1px var(--accent);
}
.hist-content {
  flex: 1;
  min-width: 0;
}
.hist-actor {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
  color: var(--ink);
}
.hist-note {
  margin-top: 2px;
  font-size: 12.5px;
  color: var(--ink-soft);
}
.preview-box {
  padding: 10px 12px;
  border-radius: var(--r-sm);
  background: var(--accent-soft);
  border: 1px solid rgba(3, 105, 161, 0.25);
  color: var(--accent-strong);
  font-size: 13px;
  margin-bottom: 14px;
}

@media (max-width: 1023px) {
  .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .bal-grid { grid-template-columns: 1fr; }
}
@media (max-width: 560px) {
  .stat-grid { grid-template-columns: 1fr; }
  .filter-sel { width: 100%; }
}
</style>

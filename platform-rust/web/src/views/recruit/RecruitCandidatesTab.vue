<template>
  <div>
    <RecruitCampaignPicker>
      <a v-if="canAdd" class="rc-link" style="font-size: 12.5px" :href="`/api/recruit/campaigns/${rc.selectedId}/import-template`" target="_blank" rel="noopener">Tệp mẫu nhập (CSV)</a>
      <BaseButton v-if="canAdd" size="sm" @click="openAdd">
        <AppIcon name="plus" :size="15" />
        <span>Thêm ứng viên</span>
      </BaseButton>
    </RecruitCampaignPicker>

    <EmptyState
      v-if="!rc.allCampaigns.length"
      icon="briefcase"
      title="Chưa có đợt tuyển dụng nào"
      description="Hồ sơ ứng viên được quản lý theo từng đợt tuyển dụng."
    />
    <EmptyState v-else-if="!rc.selectedId" icon="users" title="Chọn một đợt tuyển dụng" description="Chọn đợt ở ô phía trên để xem danh sách ứng viên của đợt đó." />

    <template v-else>
      <SkeletonBlock v-if="rc.ctxLoading" :count="4" :height="58" />

      <div v-else-if="rc.ctxError" class="error-banner" role="alert">
        <span><strong>Không tải được danh sách ứng viên:</strong> {{ rc.ctxError }}</span>
        <BaseButton variant="secondary" size="sm" @click="rc.loadCtx()">Thử lại</BaseButton>
      </div>

      <EmptyState v-else-if="rc.candsDenied" icon="shield" title="Bạn không đủ quyền xem hồ sơ ứng viên của đợt này" :description="rc.candsDenied" />

      <template v-else-if="rc.cands">
        <div v-if="!rc.ctx?.access?.manageCandidates" class="info-banner" role="status" style="margin-bottom: 12px">
          <AppIcon name="shield" :size="16" />
          <span>Bạn xem hồ sơ với vai trò thành viên hội đồng; thông tin liên hệ cá nhân được ẩn.</span>
        </div>

        <FilterBar v-model="search" placeholder="Tìm theo họ tên, vị trí, chuyên ngành (không cần dấu)...">
          <NSelect v-model:value="stageFilter" :options="stageOptions" aria-label="Lọc theo vòng hoặc trạng thái" class="rc-filter-sel" />
          <NSelect v-if="positionOptions.length > 2" v-model:value="positionFilter" :options="positionOptions" aria-label="Lọc theo vị trí dự tuyển" class="rc-filter-sel" />
          <div class="rc-view-toggle" role="group" aria-label="Chế độ xem">
            <BaseButton :variant="viewMode === 'kanban' ? 'primary' : 'secondary'" size="sm" @click="viewMode = 'kanban'">Kanban</BaseButton>
            <BaseButton :variant="viewMode === 'list' ? 'primary' : 'secondary'" size="sm" @click="viewMode = 'list'">Danh sách</BaseButton>
          </div>
        </FilterBar>

        <EmptyState
          v-if="!filtered.length"
          icon="users"
          :title="items.length ? 'Không có ứng viên phù hợp bộ lọc' : 'Đợt chưa có hồ sơ ứng viên'"
          :description="items.length ? 'Đổi từ khóa hoặc điều kiện lọc.' : (canAdd ? 'Tiếp nhận hồ sơ đầu tiên cho đợt này.' : 'Hồ sơ sẽ hiển thị khi được tiếp nhận vào đợt.')"
        >
          <template #action>
            <div class="rc-chips" style="justify-content: center">
              <BaseButton v-if="items.length" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
              <BaseButton v-else-if="canAdd" size="sm" @click="openAdd">
                <AppIcon name="plus" :size="15" />
                <span>Thêm ứng viên</span>
              </BaseButton>
            </div>
          </template>
        </EmptyState>

        <div v-else-if="viewMode === 'kanban'">
          <p v-if="canDrag" class="rc-hint" style="margin: 0 0 8px">
            Kéo thả thẻ ứng viên giữa các cột vòng để chuyển vòng, kéo vào “Bị loại” để loại (sẽ hỏi lý do), hoặc kéo từ “Bị loại” về cột vòng để khôi phục.
          </p>
          <div class="rc-kanban">
            <div
              v-for="col in kanbanCols"
              :key="col.key"
              class="rc-kcol"
              :class="{ 'rc-kcol-over': dragOverKey === col.key }"
              @dragover.prevent="onDragOver(col.key)"
              @dragleave="onDragLeave(col.key)"
              @drop.prevent="onDrop(col)"
            >
              <div class="rc-kcol-head">
                <span class="rc-kcol-title">{{ col.label }}</span>
                <span class="rc-kcol-count tabular">{{ col.cards.length }}</span>
              </div>
              <div class="rc-kcol-body">
                <article
                  v-for="x in col.cards"
                  :key="x.id"
                  class="rc-kcard"
                  :class="{ 'rc-kcard-dragging': dragCard?.id === x.id }"
                  :draggable="canDrag"
                  tabindex="0"
                  role="button"
                  @keydown.enter="rc.openCandidate(x.id)"
                  @keydown.space.prevent="rc.openCandidate(x.id)"
                  @dragstart="onDragStart($event, x)"
                  @dragend="onDragEnd"
                  @click="rc.openCandidate(x.id)"
                >
                  <div class="rc-kcard-name">{{ x.rank_no ? `#${x.rank_no} ` : '' }}{{ x.full_name }}</div>
                  <div class="faint rc-kcard-meta">
                    {{ [birthYear(x.birth_date), x.gender].filter(Boolean).join(' · ') || '' }}
                    <template v-if="(birthYear(x.birth_date) || x.gender) && x.position_name"> · </template>
                    {{ x.position_name || '' }}
                  </div>
                  <div v-if="x.education_level || x.major" class="faint rc-kcard-meta">{{ [x.education_level, x.major].filter(Boolean).join(' · ') }}</div>
                  <div class="rc-chips" style="margin-top: 6px">
                    <StatusChip v-if="x.priority_code" tone="info">{{ x.priority_code }}</StatusChip>
                    <StatusChip v-if="x.duplicates" tone="review">Có thể trùng</StatusChip>
                    <StatusChip v-if="x.result === 'tie'" tone="review">Đồng điểm</StatusChip>
                    <StatusChip v-if="x.anonymized_at" tone="todo">Đã ẩn danh</StatusChip>
                    <span v-if="x.file_count" class="faint tabular" style="font-size: 11px">📎 {{ x.file_count }}</span>
                  </div>
                  <div v-if="(x.results || []).length" class="rc-kcard-results">
                    <span v-for="r in rounds" :key="r.id" class="rc-kres-chip" :title="r.name">
                      V{{ r.seq }}: {{ shortRoundResult(x, r) }}
                    </span>
                  </div>
                  <div v-if="x.total_score !== null && x.total_score !== undefined" class="rc-kcard-score tabular">
                    Tổng điểm: <b>{{ fmtNum(x.total_score) }}</b>
                  </div>
                </article>
                <div v-if="!col.cards.length" class="rc-kcol-empty">Trống</div>
              </div>
            </div>
          </div>
        </div>

        <DataTable v-else :columns="columns" :rows="filtered" :selected-key="rc.ui.candidateId" :page-size="50" @row-click="(row) => rc.openCandidate(row.id)">
          <template #cell-full_name="{ row }">
            <div class="rc-cell-primary">{{ row.full_name }}</div>
            <div class="faint rc-cell-sub">{{ [row.education_level, row.major].filter(Boolean).join(' · ') || '—' }}</div>
          </template>
          <template #cell-birth_year="{ row }"><span class="tabular">{{ birthYear(row.birth_date) || '—' }}</span></template>
          <template #cell-gender="{ row }">{{ row.gender || '—' }}</template>
          <template #cell-position_name="{ row }">{{ row.position_name || '—' }}</template>
          <template #cell-round_seq="{ row }">
            <div>{{ roundName(row) }}</div>
            <div class="rc-cell-sub">
              <StatusChip :tone="currentResult(row)[1]">{{ currentResult(row)[0] }}</StatusChip>
            </div>
          </template>
          <template #cell-all_results="{ row }">
            <div class="rc-chips">
              <StatusChip v-for="r in rounds" :key="r.id" :tone="roundRes(row, r)[1]" :title="r.name">
                V{{ r.seq }}: {{ shortRoundResult(row, r) }}
              </StatusChip>
            </div>
          </template>
          <template #cell-total_score="{ row }">
            <span class="tabular">{{ row.total_score === null || row.total_score === undefined ? '—' : fmtNum(row.total_score) }}</span>
          </template>
          <template #cell-status="{ row }">
            <div class="rc-chips">
              <StatusChip :tone="candidateState(row)[1]">{{ candidateState(row)[0] }}</StatusChip>
              <StatusChip v-if="row.priority_code" tone="info">{{ row.priority_code }}</StatusChip>
              <StatusChip v-if="row.duplicates" tone="review">Có thể trùng</StatusChip>
              <StatusChip v-if="row.anonymized_at" tone="todo">Đã ẩn danh</StatusChip>
            </div>
          </template>
        </DataTable>

        <BaseModal :open="!!rejectModal.cand" :title="`Loại hồ sơ: ${rejectModal.cand?.full_name || ''}`" width="460px" @close="rejectModal.cand = null">
          <div class="field-group">
            <label for="rc-k-rj-reason">Lý do loại *</label>
            <NSelect v-model:value="rejectModal.reason_id" :options="reasonOptions" placeholder="Chọn lý do" :input-props="{ id: 'rc-k-rj-reason' }" />
          </div>
          <div class="field-group" style="margin-bottom: 0">
            <label for="rc-k-rj-note">Ghi chú</label>
            <NInput v-model:value="rejectModal.note" type="textarea" :rows="2" maxlength="2000" :input-props="{ id: 'rc-k-rj-note' }" />
          </div>
          <template #footer>
            <BaseButton variant="ghost" @click="rejectModal.cand = null">Hủy</BaseButton>
            <BaseButton variant="danger" :loading="rejectModal.busy" @click="submitKanbanReject">Loại hồ sơ</BaseButton>
          </template>
        </BaseModal>
      </template>
    </template>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import RecruitCampaignPicker from './RecruitCampaignPicker.vue';
import { candidateState, fmtNum, roundResultState, stageOpen, stripVi } from './recruitShared';
import { useRecruit } from './useRecruit';

const rc = useRecruit();

const search = ref('');
const stageFilter = ref('all');
const positionFilter = ref(0);
const viewMode = ref('kanban');
const dragCard = ref(null);
const dragOverKey = ref('');
const rejectModal = reactive({ cand: null, reason_id: null, note: '', busy: false });

const items = computed(() => rc.cands?.items || []);
const rounds = computed(() => rc.cands?.rounds || []);
const canAdd = computed(() => !!rc.ctx?.access?.manageCandidates && stageOpen(rc.ctx?.status) && (rc.ctx?.positions || []).length > 0);
const canDrag = computed(() => !!rc.ctx?.access?.manageCandidates && ['draft', 'open', 'in_progress'].includes(rc.ctx?.status));
const reasonOptions = computed(() => (rc.meta?.reasons || []).map((r) => ({ value: r.id, label: r.name })));

const stageOptions = computed(() => [
  { label: 'Mọi vòng, mọi trạng thái', value: 'all' },
  ...rounds.value.map((r) => ({ label: `Đang ở vòng ${r.seq}`, value: `r${r.seq}` })),
  { label: 'Bị loại', value: 'rejected' },
  { label: 'Trúng tuyển', value: 'passed' },
  { label: 'Không trúng tuyển', value: 'not_passed' },
  { label: 'Đồng điểm', value: 'tie' }
]);
const positionOptions = computed(() => [
  { label: 'Mọi vị trí', value: 0 },
  ...(rc.cands?.positions || []).map((p) => ({ label: p.position_name, value: p.id }))
]);

const filtered = computed(() => {
  const q = stripVi(search.value.trim());
  return items.value.filter((x) => {
    if (stageFilter.value !== 'all' && candidateState(x)[2] !== stageFilter.value) return false;
    if (positionFilter.value && x.cpos_id !== positionFilter.value) return false;
    if (!q) return true;
    return stripVi(`${x.full_name || ''} ${x.position_name || ''} ${x.major || ''} ${x.education_level || ''}`).includes(q);
  });
});

const kanbanCols = computed(() => {
  const list = filtered.value;
  const colKeyOf = (x) => {
    if (x.status === 'rejected') return 'rejected';
    if (x.result === 'passed') return 'passed';
    if (x.result === 'not_passed' || x.result === 'tie') return 'not_passed';
    return `r${x.round_seq}`;
  };
  return [
    ...rounds.value.map((r) => ({ key: `r${r.seq}`, kind: 'round', seq: r.seq, label: r.name, cards: list.filter((x) => colKeyOf(x) === `r${r.seq}`) })),
    { key: 'passed', kind: 'result', label: 'Trúng tuyển', cards: list.filter((x) => colKeyOf(x) === 'passed') },
    { key: 'not_passed', kind: 'result', label: 'Không trúng tuyển', cards: list.filter((x) => colKeyOf(x) === 'not_passed') },
    { key: 'rejected', kind: 'rejected', label: 'Bị loại', cards: list.filter((x) => colKeyOf(x) === 'rejected') }
  ];
});

const columns = [
  { key: 'full_name', label: 'Ứng viên' },
  { key: 'birth_year', label: 'Năm sinh', width: '88px' },
  { key: 'gender', label: 'Giới tính', width: '88px' },
  { key: 'position_name', label: 'Vị trí dự tuyển' },
  { key: 'round_seq', label: 'Vòng hiện tại' },
  { key: 'all_results', label: 'Kết quả các vòng', sortable: false },
  { key: 'total_score', label: 'Tổng điểm', align: 'right', width: '100px' },
  { key: 'status', label: 'Trạng thái' }
];

function birthYear(d) {
  return d ? String(d).slice(0, 4) : '';
}
function roundOf(x) {
  return rounds.value.find((r) => r.seq === x.round_seq) || null;
}
function roundName(x) {
  const r = roundOf(x);
  return r ? r.name : `Vòng ${x.round_seq}`;
}
function roundRes(x, r) {
  return roundResultState((x.results || []).find((res) => res.round_id === r.id), r);
}
function shortRoundResult(x, r) {
  const res = (x.results || []).find((y) => y.round_id === r.id);
  if (!res || res.passed === null || res.passed === undefined) return '—';
  const mark = res.passed ? 'Đạt' : 'KĐ';
  if (r.scoring !== 'pass_fail' && res.score !== null && res.score !== undefined) return `${fmtNum(res.score)} (${mark})`;
  return mark;
}
function currentResult(x) {
  const r = roundOf(x);
  return roundResultState(r ? (x.results || []).find((res) => res.round_id === r.id) : null, r);
}
function onDragStart(e, x) {
  if (!canDrag.value) { e.preventDefault(); return; }
  dragCard.value = x;
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(x.id));
  }
}
function onDragOver(key) {
  if (dragCard.value) dragOverKey.value = key;
}
function onDragLeave(key) {
  if (dragOverKey.value === key) dragOverKey.value = '';
}
function onDragEnd() {
  dragCard.value = null;
  dragOverKey.value = '';
}
async function onDrop(col) {
  const x = dragCard.value;
  dragCard.value = null;
  dragOverKey.value = '';
  if (!x || !canDrag.value) return;
  if (col.kind === 'result') {
    rc.toast.push('Kết quả trúng tuyển được xác định ở bảng kết quả.', 'warn');
    return;
  }
  if (col.kind === 'rejected') {
    if (x.status === 'rejected') return;
    rejectModal.cand = x;
    rejectModal.reason_id = null;
    rejectModal.note = '';
    return;
  }
  if (col.kind === 'round') {
    if (x.status === 'rejected') {
      const r = await rc.mutate({ url: `/api/recruit/candidates/${x.id}/restore`, body: { round_seq: col.seq }, ok: `Đã khôi phục ${x.full_name} về ${col.label}` });
      rc.toastError(r);
      if (r.ok) await rc.refresh();
      return;
    }
    if (x.round_seq === col.seq) return;
    const r = await rc.mutate({ url: `/api/recruit/candidates/${x.id}/move`, body: { round_seq: col.seq }, ok: `Đã chuyển ${x.full_name} sang ${col.label}` });
    rc.toastError(r);
    if (r.ok) await rc.refresh();
  }
}
async function submitKanbanReject() {
  if (!rejectModal.cand || !rejectModal.reason_id) {
    rc.toast.push('Vui lòng chọn lý do loại hồ sơ.', 'warn');
    return;
  }
  rejectModal.busy = true;
  const r = await rc.mutate({
    url: `/api/recruit/candidates/${rejectModal.cand.id}/reject`,
    body: { reason_id: rejectModal.reason_id, note: (rejectModal.note || '').trim() },
    ok: 'Đã loại hồ sơ'
  });
  rejectModal.busy = false;
  rc.toastError(r);
  if (r.ok) {
    rejectModal.cand = null;
    await rc.refresh();
  }
}
function resetFilters() {
  search.value = '';
  stageFilter.value = 'all';
  positionFilter.value = 0;
}
function openAdd() {
  rc.ui.candidateForm.candidate = null;
  rc.ui.candidateForm.open = true;
}

watch(() => rc.selectedId, resetFilters);
</script>

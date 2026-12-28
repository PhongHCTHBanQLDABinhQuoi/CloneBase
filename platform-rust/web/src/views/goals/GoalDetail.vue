<template>
  <div>
    <div class="gd-back">
      <BaseButton variant="ghost" size="sm" @click="$emit('back')"><AppIcon name="arrowLeft" :size="14" /><span>Danh sách mục tiêu</span></BaseButton>
    </div>

    <StateView :state="state" :message="error" @retry="load">
      <template v-if="g">
        <nav v-if="g.ancestors?.length" class="gd-crumbs" aria-label="Mục tiêu cấp trên">
          <template v-for="a in g.ancestors" :key="a.id">
            <button type="button" class="gd-link" @click="$emit('open', a.id)">{{ a.title }}</button>
            <AppIcon name="chevronRight" :size="12" />
          </template>
        </nav>
        <PageHeader :title="g.title" :subtitle="subtitle">
          <template #actions>
            <BaseButton v-if="p.checkin && g.status === 'active'" @click="openCheckin(null)">
              <AppIcon name="check" :size="14" /><span>{{ p.proxy_checkin ? 'Check-in hộ' : 'Check-in' }}</span>
            </BaseButton>
            <BaseButton v-if="p.review" variant="secondary" @click="openReview">Đánh giá</BaseButton>
            <BaseButton v-if="p.edit" variant="secondary" @click="goalFormOpen = true">Sửa</BaseButton>
            <template v-if="p.edit">
              <BaseButton v-if="g.status === 'active'" variant="ok" @click="askStatus('done')">Hoàn thành</BaseButton>
              <BaseButton v-if="g.status === 'active'" variant="warn" @click="askStatus('cancelled')">Hủy mục tiêu</BaseButton>
              <BaseButton v-else variant="secondary" @click="askStatus('active')">Mở lại</BaseButton>
            </template>
            <BaseButton v-if="p.share" variant="ghost" @click="openShare"><AppIcon name="share" :size="14" /><span>Chia sẻ</span></BaseButton>
            <BaseButton variant="ghost" @click="copyGoalLink"><AppIcon name="link" :size="14" /><span>Sao chép liên kết</span></BaseButton>
            <BaseButton v-if="p.delete" variant="danger" @click="askDelete">Xóa</BaseButton>
          </template>
        </PageHeader>

        <div v-if="g.tree_locked" class="gd-lock" role="status">
          <AppIcon name="lock" :size="14" /> Cây mục tiêu kỳ {{ g.period_name }} đã khóa: không sửa mục tiêu, kết quả then chốt; vẫn check-in và đánh giá.
        </div>

        <div class="gd-grid">
          <div class="gd-col">
            <section class="gd-card">
              <div class="gd-chips">
                <StatusChip :tone="GOAL_STATUS[g.status]?.tone">{{ GOAL_STATUS[g.status]?.label || g.status }}</StatusChip>
                <StatusChip v-if="g.confidence" :tone="CONFIDENCE[g.confidence]?.tone">{{ CONFIDENCE[g.confidence]?.label }}</StatusChip>
                <StatusChip v-if="g.needs_checkin" tone="review">Đến hạn check-in</StatusChip>
              </div>
              <ProgressBar :value="g.progress" :confidence="g.confidence" />
              <div class="faint">
                {{ g.last_checkin_at ? `Check-in gần nhất ${fmtDateTime(g.last_checkin_at)}` : 'Chưa có lần check-in nào' }}<template v-if="g.next_checkin">, kế tiếp {{ fmtDate(g.next_checkin) }}</template>.
                Cách tính: {{ PROGRESS_MODE[g.progress_mode] || '—' }}.
              </div>
              <p v-if="g.description" class="gd-pre">{{ g.description }}</p>
            </section>

            <section class="gd-card">
              <header class="gd-head">
                <h3>Kết quả then chốt ({{ g.krs.length }})</h3>
                <BaseButton v-if="p.edit" size="sm" variant="secondary" @click="openKr(null)">Thêm</BaseButton>
              </header>
              <p v-if="!g.krs.length" class="faint">Chưa có kết quả then chốt.</p>
              <div v-for="k in g.krs" :key="k.id" class="gd-kr">
                <div class="gd-row">
                  <div class="gd-grow">
                    <b>{{ k.title }}</b>
                    <div class="faint">{{ krMeta(k) }}</div>
                  </div>
                  <div class="gd-bar"><ProgressBar :value="k.progress" /></div>
                </div>
                <div>{{ krValueText(k) }}</div>
                <div class="gd-chips">
                  <BaseButton v-if="p.checkin && k.can_update && !k.auto_tasks && g.status === 'active'" size="sm" variant="secondary" @click="openCheckin(k)">Cập nhật</BaseButton>
                  <BaseButton v-if="k.can_update" size="sm" variant="ghost" @click="openTasks(k)"><AppIcon name="link" :size="13" /><span>Công việc</span></BaseButton>
                  <BaseButton v-if="p.edit" size="sm" variant="ghost" @click="openKr(k)">Sửa</BaseButton>
                  <BaseButton v-if="p.edit" size="sm" variant="ghost" @click="askDeleteKr(k)">Xóa</BaseButton>
                </div>
                <div v-for="t in k.tasks || []" :key="t.id" class="gd-row gd-task">
                  <AppIcon name="tasks" :size="13" />
                  <RouterLink v-if="t.can_view" class="gd-grow" :to="`/tasks/${t.id}`">{{ t.title }}</RouterLink>
                  <span v-else class="gd-grow faint">{{ t.title }}</span>
                  <span class="faint">{{ dir.userName(t.assignee_id, '') }}<template v-if="t.due_date">, hạn {{ fmtDate(t.due_date) }}</template></span>
                  <StatusChip :tone="statusMeta(TASK_STATUS, t.status).tone">{{ statusMeta(TASK_STATUS, t.status).label }}</StatusChip>
                  <StatusChip v-if="t.overdue" tone="danger">Quá hạn</StatusChip>
                  <button v-if="k.can_update" type="button" class="gd-icon" aria-label="Gỡ liên kết công việc" @click="askUnlink(k, t)"><AppIcon name="x" :size="13" /></button>
                </div>
              </div>
            </section>

            <section class="gd-card">
              <header class="gd-head">
                <h3>Mục tiêu con căn chỉnh vào ({{ g.children.length }})</h3>
                <BaseButton v-if="p.add_child" size="sm" variant="secondary" @click="childFormOpen = true">Thêm mục tiêu con</BaseButton>
              </header>
              <p v-if="!g.children.length" class="faint">Chưa có mục tiêu con.</p>
              <div v-for="c in g.children" :key="c.id" class="gd-row gd-child">
                <StatusChip v-if="c.level" :tone="LEVEL[c.level]?.tone">{{ LEVEL[c.level]?.label }}</StatusChip>
                <div class="gd-grow">
                  <span v-if="c.hidden" class="faint">{{ c.title }}</span>
                  <button v-else type="button" class="gd-link" @click="$emit('open', c.id)">{{ c.title }}</button>
                  <div class="faint">{{ [c.owner_name, c.department_name, c.period_name !== g.period_name ? c.period_name : '', c.weight !== 1 ? `trọng số ${fmtNumber(c.weight)}` : ''].filter(Boolean).join(', ') }}</div>
                </div>
                <div v-if="!c.hidden" class="gd-bar"><ProgressBar :value="c.progress" :confidence="c.confidence" /></div>
                <BaseButton v-if="p.edit" size="sm" variant="ghost" @click="askDetach(c)">Gỡ căn chỉnh</BaseButton>
              </div>
            </section>

            <section class="gd-card">
              <header class="gd-head">
                <h3>Lãnh đạo đánh giá</h3>
                <BaseButton v-if="p.review" size="sm" variant="secondary" @click="openReview">{{ g.review ? 'Sửa đánh giá' : 'Đánh giá' }}</BaseButton>
              </header>
              <template v-if="g.review">
                <div><b class="gd-score">{{ pct(g.review.score) }}</b> điểm mục tiêu {{ fmtNumber(Math.round((Number(g.progress) || 0) * g.review.score / 10) / 10) }}</div>
                <p v-if="g.review.comment" class="gd-pre">{{ g.review.comment }}</p>
                <div class="faint">{{ g.review.reviewer_name }}, {{ fmtDateTime(g.review.updated_at) }}</div>
              </template>
              <p v-else class="faint">Chưa được đánh giá.</p>
            </section>

            <section class="gd-card">
              <header class="gd-head"><h3>Lịch sử check-in ({{ g.checkins.length }})</h3></header>
              <p v-if="!g.checkins.length" class="faint">Chưa có lần check-in nào.</p>
              <ProgressCurve :checkins="g.checkins" />
              <div class="gd-history">
                <div v-for="c in g.checkins" :key="c.id" class="gd-ci">
                  <div class="gd-chips">
                    <b>{{ c.user_name || 'Hệ thống' }}</b>
                    <span>{{ c.on_behalf_of ? `check-in hộ ${c.on_behalf_name || ''}` : 'check-in' }}</span>
                    <StatusChip v-if="c.confidence" :tone="CONFIDENCE[c.confidence]?.tone">{{ CONFIDENCE[c.confidence]?.label }}</StatusChip>
                    <span class="tabular">{{ pct(c.progress_before) }} → {{ pct(c.progress_after) }}</span>
                  </div>
                  <div v-for="v in c.values || []" :key="v.kr_id">{{ v.kr_title }}: {{ krAmount(v.value_before, v) }} → <b>{{ krAmount(v.value_after, v) }}</b></div>
                  <p v-if="c.note" class="gd-pre">{{ c.note }}</p>
                  <div class="faint">{{ fmtDateTime(c.created_at) }}</div>
                </div>
              </div>
            </section>

            <section class="gd-card"><CommentsPanel :key="`c${g.id}`" entity="goal" :entity-id="g.id" /></section>
          </div>

          <div class="gd-col">
            <section class="gd-card">
              <dl class="gd-dl">
                <dt>Kỳ mục tiêu</dt>
                <dd>{{ g.period_name }}<div v-if="g.period" class="faint">{{ fmtDate(g.period.start_date) }} – {{ fmtDate(g.period.end_date) }}<template v-if="g.period.status !== 'open'">, đã đóng</template></div></dd>
                <dt>Cấp</dt><dd>{{ LEVEL[g.level]?.label }}</dd>
                <template v-if="g.department_name"><dt>Phòng</dt><dd>{{ g.department_name }}</dd></template>
                <dt>Phụ trách</dt><dd>{{ g.owner_name || '—' }}</dd>
                <dt>Người tạo</dt><dd>{{ g.creator_name || '—' }}</dd>
                <dt>Trọng số</dt><dd>{{ fmtNumber(g.weight) }}</dd>
                <dt>Nhắc check-in</dt><dd>{{ FREQ[g.checkin_freq] || '—' }}</dd>
                <dt>Phạm vi xem</dt>
                <dd>{{ VISIBILITY[g.visibility] || VISIBILITY.public }}<div v-if="g.viewers?.length" class="faint">Chia sẻ riêng: {{ g.viewers.map((id) => dir.userName(id)).join(', ') }}</div></dd>
              </dl>
            </section>
            <section class="gd-card"><AttachmentsPanel :key="`a${g.id}`" entity="goal" :entity-id="g.id" :can-upload="!!p.checkin" /></section>
          </div>
        </div>

        <GoalFormModal :open="goalFormOpen" :meta="meta" :goal="g" @close="goalFormOpen = false" @saved="onGoalSaved" />
        <GoalFormModal :open="childFormOpen" :meta="meta" :initial="childInitial" @close="childFormOpen = false" @saved="onChildSaved" />
        <KrFormModal :open="krOpen" :goal="g" :kr="krEdit" @close="krOpen = false" @saved="onKrSaved" />
        <CheckinModal :open="checkinOpen" :goal="g" :kr="checkinKr" :proxy="!!p.proxy_checkin" @close="checkinOpen = false" @saved="onCheckinSaved" />
        <TaskLinkModal :open="tasksOpen" :goal-id="g.id" :kr="tasksKr" :can-create="!!p.create_task" @close="tasksOpen = false" @changed="reload" />

        <BaseModal :open="reviewOpen" title="Đánh giá mục tiêu" width="460px" @close="reviewOpen = false">
          <div class="gd-form">
            <label>Điểm đánh giá (%), để trống để bỏ đánh giá<NInputNumber v-model:value="reviewForm.score" :min="0" :max="100" clearable /></label>
            <label>Nhận xét<NInput v-model:value="reviewForm.comment" type="textarea" :maxlength="3000" :autosize="{ minRows: 3, maxRows: 6 }" /></label>
          </div>
          <template #footer>
            <BaseButton variant="ghost" @click="reviewOpen = false">Hủy</BaseButton>
            <BaseButton :loading="busy" @click="saveReview">Lưu</BaseButton>
          </template>
        </BaseModal>

        <BaseModal :open="shareOpen" title="Chia sẻ riêng mục tiêu" width="480px" @close="shareOpen = false">
          <p class="faint">Người được chọn xem được mục tiêu này khi phạm vi xem là Nội bộ phòng hoặc Hạn chế.</p>
          <UserSelect v-model="shareIds" multiple placeholder="Người được xem" />
          <template #footer>
            <BaseButton variant="ghost" @click="shareOpen = false">Hủy</BaseButton>
            <BaseButton :loading="busy" @click="saveShare">Lưu</BaseButton>
          </template>
        </BaseModal>

        <ConfirmModal
          :open="!!confirm"
          :title="confirm?.title"
          :message="confirm?.message"
          :danger="confirm?.danger"
          :loading="busy"
          @close="confirm = null"
          @confirm="runConfirm"
        />
      </template>
    </StateView>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { NInput, NInputNumber } from 'naive-ui';
import { goalsApi } from '@/api/goals';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { copyToClipboard, fmtDate, fmtDateTime, fmtNumber } from '@/utils/format';
import { statusMeta, TASK_STATUS } from '@/utils/status';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import ProgressBar from './ProgressBar.vue';
import ProgressCurve from './ProgressCurve.vue';
import GoalFormModal from './GoalFormModal.vue';
import KrFormModal from './KrFormModal.vue';
import CheckinModal from './CheckinModal.vue';
import TaskLinkModal from './TaskLinkModal.vue';
import { CONFIDENCE, FREQ, GOAL_STATUS, KR_KIND, LEVEL, PROGRESS_MODE, VISIBILITY, krAmount, krValueText, pct } from './goalsShared';

const props = defineProps({
  goalId: { type: Number, required: true },
  meta: { type: Object, required: true }
});
const emit = defineEmits(['back', 'open', 'changed']);

const dir = useDirectoryStore();
const toast = useToastStore();
const g = ref(null);
const loading = ref(true);
const error = ref('');
const errorStatus = ref(0);
const busy = ref(false);
const confirm = ref(null);
const goalFormOpen = ref(false);
const childFormOpen = ref(false);
const krOpen = ref(false);
const krEdit = ref(null);
const checkinOpen = ref(false);
const checkinKr = ref(null);
const tasksOpen = ref(false);
const tasksKr = ref(null);
const reviewOpen = ref(false);
const reviewForm = reactive({ score: null, comment: '' });
const shareOpen = ref(false);
const shareIds = ref([]);
let seq = 0;

const p = computed(() => g.value?.perm || {});
const state = computed(() => {
  if (loading.value) return 'loading';
  if (errorStatus.value === 403) return 'forbidden';
  if (errorStatus.value === 404) return 'not-found';
  return error.value ? 'error' : 'ready';
});
const subtitle = computed(() =>
  [LEVEL[g.value.level]?.label, g.value.department_name, `phụ trách: ${g.value.owner_name || '—'}`].filter(Boolean).join(', ')
);
const childInitial = computed(() => {
  if (!g.value) return {};
  const perms = props.meta.perms || {};
  const canDept = perms.create_dept_ids === 'all' || (perms.create_dept_ids || []).length > 0;
  let level = 'personal';
  if (g.value.level === 'org' && canDept) level = 'dept';
  return {
    level,
    period_id: g.value.period?.status === 'open' ? g.value.period_id : props.meta.current_period_id,
    parent: { id: g.value.id, title: g.value.title }
  };
});

function krMeta(k) {
  return [
    k.auto_tasks ? 'Tự tính theo công việc' : KR_KIND[k.kind],
    k.owner_name,
    k.weight !== 1 ? `trọng số ${fmtNumber(k.weight)}` : '',
    k.due_date ? `hạn ${fmtDate(k.due_date)}` : '',
    k.last_checkin_at ? `cập nhật ${fmtDateTime(k.last_checkin_at)}` : ''
  ].filter(Boolean).join(', ');
}

async function fetchGoal(silent) {
  const mine = ++seq;
  if (!silent) loading.value = true;
  error.value = '';
  errorStatus.value = 0;
  try {
    const res = await goalsApi.detail(props.goalId);
    if (mine !== seq) return;
    g.value = { ...res, krs: res.krs || [], children: res.children || [], checkins: res.checkins || [] };
  } catch (e) {
    if (mine !== seq) return;
    g.value = null;
    error.value = e.message;
    errorStatus.value = e.status;
  } finally {
    if (mine === seq) loading.value = false;
  }
}
const load = () => fetchGoal(false);
function reload() {
  emit('changed');
  return fetchGoal(true);
}

function openCheckin(k) { checkinKr.value = k; checkinOpen.value = true; }
function openKr(k) { krEdit.value = k; krOpen.value = true; }
function openTasks(k) { tasksKr.value = k; tasksOpen.value = true; }
function openReview() {
  reviewForm.score = g.value.review?.score ?? 100;
  reviewForm.comment = g.value.review?.comment || '';
  reviewOpen.value = true;
}
function openShare() {
  shareIds.value = [...(g.value.viewers || [])];
  shareOpen.value = true;
}

function onGoalSaved() { goalFormOpen.value = false; toast.push('Đã lưu mục tiêu', 'ok'); reload(); }
function onChildSaved(id) { childFormOpen.value = false; toast.push('Đã tạo mục tiêu con', 'ok'); emit('changed'); if (id) emit('open', id); }
function onKrSaved() { krOpen.value = false; toast.push('Đã lưu kết quả then chốt', 'ok'); reload(); }
function onCheckinSaved() { checkinOpen.value = false; reload(); }

async function act(fn, message, close) {
  busy.value = true;
  try {
    await fn();
    close();
    toast.push(message, 'ok');
    await reload();
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}
const saveReview = () => act(
  () => goalsApi.review(g.value.id, { score: reviewForm.score, comment: reviewForm.comment.trim() }),
  'Đã lưu đánh giá',
  () => (reviewOpen.value = false)
);
const saveShare = () => act(() => goalsApi.share(g.value.id, shareIds.value), 'Đã lưu chia sẻ', () => (shareOpen.value = false));

function ask(title, message, run, done, danger = false) {
  confirm.value = { title, message, run, done, danger };
}
function runConfirm() {
  const c = confirm.value;
  if (c.after) return remove(c);
  return act(c.run, c.done, () => (confirm.value = null));
}
async function remove(c) {
  busy.value = true;
  try {
    await c.run();
    confirm.value = null;
    toast.push(c.done, 'ok');
    emit('changed');
    c.after();
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}
function askStatus(status) {
  const id = g.value.id;
  const text = {
    done: ['Đánh dấu hoàn thành', 'Đánh dấu mục tiêu này đã hoàn thành?'],
    cancelled: ['Hủy mục tiêu', 'Mục tiêu đã hủy không được tính vào tiến độ mục tiêu cha.'],
    active: ['Mở lại mục tiêu', 'Mở lại mục tiêu này?']
  }[status];
  ask(text[0], text[1], () => goalsApi.update(id, { status }), 'Đã cập nhật trạng thái', status === 'cancelled');
}
function askDelete() {
  const id = g.value.id;
  confirm.value = {
    title: 'Xóa mục tiêu', message: 'Xóa mục tiêu này cùng các kết quả then chốt?', danger: true,
    run: () => goalsApi.remove(id), done: 'Đã xóa mục tiêu', after: () => emit('back')
  };
}
const askDeleteKr = (k) => ask('Xóa kết quả then chốt', `Xóa "${k.title}"? Tiến độ mục tiêu sẽ được tính lại.`, () => goalsApi.removeKr(k.id), 'Đã xóa', true);
const askUnlink = (k, t) => ask('Gỡ liên kết công việc', 'Công việc vẫn được giữ nguyên.', () => goalsApi.unlinkTask(k.id, t.id), 'Đã gỡ liên kết');
function askDetach(c) {
  const id = g.value.id;
  ask('Gỡ căn chỉnh mục tiêu con', 'Mục tiêu con vẫn được giữ, nhưng không còn tính vào tiến độ mục tiêu này.', () => goalsApi.update(id, { detach_children: [c.id] }), 'Đã gỡ căn chỉnh');
}
async function copyGoalLink() {
  const url = `${window.location.origin}/ui/goals/${g.value?.id || props.goalId}`;
  const ok = await copyToClipboard(url);
  toast.push(ok ? 'Đã sao chép liên kết mục tiêu.' : url, ok ? 'ok' : 'info');
}

watch(() => props.goalId, () => {
  g.value = null;
  confirm.value = null;
  goalFormOpen.value = childFormOpen.value = krOpen.value = checkinOpen.value = false;
  tasksOpen.value = reviewOpen.value = shareOpen.value = false;
  load();
}, { immediate: true });
dir.load();
</script>

<style scoped>
.gd-back { margin-bottom: 8px; }
.gd-crumbs { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-bottom: 6px; font-size: 12.5px; color: var(--ink-faint); }
.gd-grid { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); gap: 14px; }
.gd-col { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.gd-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; font-size: 13.5px; }
.gd-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.gd-head h3 { margin: 0; font-size: 14.5px; }
.gd-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.gd-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.gd-grow { flex: 1 1 200px; min-width: 0; }
.gd-bar { flex: 0 0 180px; }
.gd-kr, .gd-child, .gd-ci { border-top: 1px solid var(--border); padding-top: 9px; }
.gd-kr, .gd-ci { display: flex; flex-direction: column; gap: 5px; }
.gd-task { padding-left: 8px; font-size: 13px; }
.gd-history { max-height: 460px; overflow: auto; display: flex; flex-direction: column; gap: 8px; }
.gd-pre { white-space: pre-wrap; margin: 0; }
.gd-link { border: none; background: transparent; padding: 0; color: var(--accent); font-weight: 600; text-align: left; cursor: pointer; }
.gd-icon { border: none; background: transparent; color: var(--ink-faint); cursor: pointer; }
.gd-lock { background: var(--warn-soft); color: var(--warn); border-radius: var(--r-sm); padding: 9px 12px; margin-bottom: 12px; font-size: 13px; }
.gd-score { font-size: 20px; margin-right: 8px; }
.gd-dl { display: grid; grid-template-columns: 110px minmax(0, 1fr); gap: 8px; margin: 0; }
.gd-dl dt { color: var(--ink-faint); }
.gd-dl dd { margin: 0; }
.gd-form { display: flex; flex-direction: column; gap: 10px; }
.gd-form label { display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; font-weight: 600; color: var(--ink-soft); }
@media (max-width: 960px) { .gd-grid { grid-template-columns: 1fr; } .gd-bar { flex: 1 1 100%; } }
</style>

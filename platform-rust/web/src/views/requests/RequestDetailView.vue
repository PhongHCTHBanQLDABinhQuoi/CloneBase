<template>
  
    <div class="rd-back-row no-print">
      <RouterLink to="/requests" class="rd-back">
        <AppIcon name="arrowLeft" :size="15" />
        <span>Danh sách đề xuất</span>
      </RouterLink>
    </div>

    <StateView :state="viewState" :message="errorMsg" @retry="load">
      <template #action>
        <RouterLink to="/requests">
          <BaseButton variant="secondary">Quay lại danh sách</BaseButton>
        </RouterLink>
      </template>

      <div v-if="req" class="rd-page">
        <!-- Bản in hành chính (chỉ hiện khi in) -->
        <div class="rd-print-head print-only">
          <div style="text-align: center; font-weight: 700; text-transform: uppercase">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
          <div style="text-align: center; margin-bottom: 10px"><u>Độc lập - Tự do - Hạnh phúc</u></div>
          <div style="text-align: center; font-size: 16px; font-weight: 700; margin-top: 8px; text-transform: uppercase">PHIẾU ĐỀ XUẤT – TỜ TRÌNH</div>
          <div style="text-align: center; font-size: 12.5px; margin-bottom: 12px">{{ req.type_name }} · Mã: {{ req.code || '—' }}<template v-if="req.counter_label"> · {{ req.counter_label }}</template></div>
        </div>

        <header class="rd-header">
          <div class="rd-title-block">
            <div class="rd-badges">
              <button
                type="button"
                class="star-btn no-print"
                :aria-label="req.starred ? 'Bỏ đánh dấu sao' : 'Đánh dấu sao'"
                @click="toggleStar"
              >
                <AppIcon name="star" :size="17" :style="req.starred ? 'color: #d97706; fill: #fbbf24' : ''" />
              </button>
              <StatusChip v-if="req.urgent" tone="danger">Khẩn</StatusChip>
              <StatusChip :tone="statusMeta(REQUEST_STATUS, req.status).tone">
                {{ statusMeta(REQUEST_STATUS, req.status).label }}
              </StatusChip>
              <StatusChip v-if="req.overdue" tone="danger">Quá hạn</StatusChip>
              <span v-if="req.code" class="mono">{{ req.code }}</span>
              <span v-if="req.counter_label" class="mono">{{ req.counter_label }}</span>
            </div>
            <h1>{{ req.title }}</h1>
            <div class="faint">{{ req.type_name }} · Lập {{ relTime(req.created_at) }}</div>
          </div>

          <div class="rd-actions no-print">
            <BaseButton v-if="req.perm?.approve" variant="primary" @click="actionMode = 'approve'">
              <AppIcon name="check" :size="14" />
              <span>Phê duyệt</span>
            </BaseButton>
            <BaseButton v-if="req.perm?.approve" variant="secondary" @click="actionMode = 'return'">Trả lại</BaseButton>
            <BaseButton v-if="req.perm?.approve" variant="danger" @click="actionMode = 'reject'">Từ chối</BaseButton>
            <BaseButton v-if="req.perm?.submit" variant="primary" @click="confirmSubmitOpen = true">
              <AppIcon name="send" :size="14" />
              <span>{{ req.status === 'returned' ? 'Gửi lại' : 'Gửi duyệt' }}</span>
            </BaseButton>
            <BaseButton v-if="req.perm?.edit" variant="secondary" @click="openEdit">
              <AppIcon name="edit" :size="14" />
              <span>Sửa</span>
            </BaseButton>
            <BaseButton v-if="req.perm?.print && req.status !== 'draft'" variant="ghost" @click="doPrint">
              <AppIcon name="printer" :size="14" />
              <span>In</span>
            </BaseButton>
            <NDropdown v-if="moreOptions.length" :options="moreOptions" trigger="click" @select="onMore">
              <BaseButton variant="secondary" aria-label="Thêm thao tác">
                <AppIcon name="more" :size="16" />
              </BaseButton>
            </NDropdown>
          </div>
        </header>

        <!-- Banners -->
        <div v-if="req.perm?.approve" class="info-banner no-print">
          <AppIcon name="clock" :size="15" />
          <span>Đề xuất này đang chờ bạn phê duyệt.</span>
        </div>
        <div v-if="req.perm?.on_behalf_name" class="info-banner">
          <AppIcon name="key" :size="15" />
          <span>Bạn đang xử lý thay cho <b>{{ req.perm.on_behalf_name }}</b> theo ủy quyền.</span>
        </div>
        <div v-if="req.status === 'approved'" class="rd-banner ok">
          <b>Đã phê duyệt</b><template v-if="req.decided_at"> lúc {{ fmtDateTime(req.decided_at) }}</template>.
        </div>
        <div v-if="req.status === 'cancelled'" class="rd-banner muted">
          <b>Đã hủy đề xuất</b><template v-if="req.decided_note">: {{ req.decided_note }}</template>
        </div>
        <div v-if="req.status === 'returned'" class="rd-banner warn">
          <b>Bị trả lại bổ sung:</b> {{ req.decided_note || 'Vui lòng kiểm tra và cập nhật lại nội dung.' }}
        </div>
        <div v-if="req.status === 'rejected'" class="rd-banner danger">
          <b>Đã từ chối:</b> {{ req.decided_note || 'Không có lý do.' }}
        </div>
        <div v-if="req.status === 'invalidated'" class="rd-banner danger">
          <b>Đã vô hiệu</b> bởi {{ req.invalidated_by_name || '—' }} lúc {{ fmtDateTime(req.invalidated_at) }}.
          Lý do: {{ req.invalidate_reason || '—' }}
        </div>
        <div v-if="req.overdue" class="rd-banner danger">
          Bước hiện tại đang quá hạn xử lý.
        </div>

        <!-- StepBar for current round -->
        <section v-if="stepBarItems.length" class="rd-card">
          <StepBar :steps="stepBarItems" />
        </section>

        <div class="rd-grid">
          <div class="rd-main">
            <!-- Nội dung -->
            <section class="rd-card">
              <h3>Nội dung đề xuất</h3>
              <DynamicFieldDisplay :fields="req.fields || []" :data="req.data || {}" :files-meta="req.files_meta || {}" />
            </section>

            <!-- Luồng phê duyệt -->
            <section class="rd-card">
              <h3>Luồng phê duyệt</h3>
              <div v-if="!currentRoundSteps.length" class="faint">Không có bước duyệt.</div>
              <div v-else class="rd-steps">
                <div v-for="s in currentRoundSteps" :key="s.id || s.step_no" class="rd-step">
                  <div class="rd-step-head">
                    <div class="rd-step-title">
                      <span class="rd-sno">{{ s.step_no }}</span>
                      <b>{{ s.name }}</b>
                      <StatusChip :tone="statusMeta(STEP_STATUS_MAP, s.status).tone">
                        {{ statusMeta(STEP_STATUS_MAP, s.status).label }}
                      </StatusChip>
                      <StatusChip v-if="s.overdue && s.status === 'pending'" tone="danger">Quá hạn</StatusChip>
                      <StatusChip v-else-if="s.overdue" tone="warn">Duyệt trễ hạn</StatusChip>
                    </div>
                    <span class="faint">{{ MODE_LABELS[s.mode] || s.mode }}<template v-if="s.sla_hours"> · SLA {{ fmtHours(s.sla_hours) }}</template></span>
                  </div>
                  <div v-if="s.condition_text" class="faint">Điều kiện: {{ s.condition_text }}</div>
                  <div v-if="s.skip_reason" class="faint">Bỏ qua: {{ s.skip_reason }}</div>
                  <div v-if="s.activated_at && s.status === 'pending'" class="faint">Chờ từ {{ relTime(s.activated_at) }}</div>
                  <div v-if="s.due_at && s.status === 'pending'" class="faint">Hạn xử lý: {{ fmtDateTime(s.due_at) }}</div>
                  <ul v-if="(s.approvers || []).length" class="rd-approvers">
                    <li v-for="(ap, idx) in s.approvers" :key="idx" class="rd-ap">
                      <div class="rd-ap-top">
                        <b>{{ ap.user_name || dir.userName(ap.user_id) }}</b>
                        <StatusChip :tone="statusMeta(APPROVER_STATUS, ap.status).tone">
                          {{ statusMeta(APPROVER_STATUS, ap.status).label }}
                        </StatusChip>
                        <span v-if="ap.acted_at" class="faint">{{ fmtDateTime(ap.acted_at) }}</span>
                      </div>
                      <div v-if="ap.acted_by_name && ap.acted_by !== ap.user_id" class="faint">
                        {{ ap.acted_by_name }} xử lý thay (ủy quyền)
                      </div>
                      <div v-if="ap.added_by_name" class="faint">
                        Được {{ ap.added_by_name }} {{ ap.kind === 'forwarded' ? 'chuyển tiếp' : 'bổ sung' }}
                        <template v-if="ap.replaced_from_name"> (thay {{ ap.replaced_from_name }})</template>
                      </div>
                      <div v-if="ap.note" class="rd-ap-note">{{ ap.note }}</div>
                    </li>
                  </ul>
                </div>
              </div>

              <details v-if="previousRounds.length" class="rd-prev-rounds">
                <summary>Xem {{ previousRounds.length }} vòng duyệt trước</summary>
                <div v-for="pr in previousRounds" :key="pr.round" class="rd-pr-block">
                  <div class="bold" style="margin: 8px 0 4px">Vòng {{ pr.round }}</div>
                  <div v-for="s in pr.steps" :key="s.id || s.step_no" class="faint">
                    Bước {{ s.step_no }} ({{ s.name }}): {{ statusMeta(STEP_STATUS_MAP, s.status).label }}
                  </div>
                </div>
              </details>
            </section>

            <!-- Trao đổi -->
            <CommentsPanel
              class="no-print"
              entity="request"
              :entity-id="req.id"
              :disabled-message="req.status === 'draft' ? 'Trao đổi sẽ được mở sau khi gửi đề xuất.' : ''"
            />
          </div>

          <RequestDetailSide
            :req="req"
            @reload="load"
            @edit-followers="actionMode = 'followers'"
            @sign-approve="(docId) => { esignDocId = docId; actionMode = 'sign-approve'; }"
          />
        </div>

        <!-- Chữ ký bản in -->
        <div class="rd-print-sign print-only">
          <div>
            <b>NGƯỜI ĐỀ XUẤT</b>
            <div style="margin-top: 48px">{{ req.requester_name || dir.userName(req.requester_id) }}</div>
          </div>
          <div>
            <b>LÃNH ĐẠO PHÊ DUYỆT</b>
            <div style="margin-top: 48px">{{ lastApproverName }}</div>
          </div>
        </div>

        <!-- Mobile sticky approve bar -->
        <div v-if="req.perm?.approve" class="rd-sticky-bar no-print">
          <BaseButton variant="secondary" style="flex: 1; min-height: 44px" @click="actionMode = 'return'">Trả lại</BaseButton>
          <BaseButton variant="primary" style="flex: 1; min-height: 44px" @click="actionMode = 'approve'">Phê duyệt</BaseButton>
        </div>
      </div>
    </StateView>

    <ConfirmModal
      :open="confirmSubmitOpen"
      :title="req?.status === 'returned' ? 'Gửi lại đề xuất duyệt?' : 'Gửi đề xuất duyệt?'"
      message="Đề xuất sẽ được chuyển tới người duyệt theo luồng đã cấu hình."
      :ok-text="req?.status === 'returned' ? 'Gửi lại' : 'Gửi duyệt'"
      @close="confirmSubmitOpen = false"
      @confirm="() => { confirmSubmitOpen = false; submitDraft(); }"
    />
    <RequestActionModals
      :mode="actionMode"
      :req="req"
      :esign-doc-id="esignDocId"
      @close="actionMode = ''"
      @done="() => { actionMode = ''; load(); }"
      @deleted="router.replace('/requests')"
      @navigate="(nid) => { actionMode = ''; router.push(`/requests/${nid}`); }"
    />

    <RequestFormModal
      :open="formOpen"
      :request-type="formType"
      :edit-request="isCloneMode ? null : req"
      :clone-from="isCloneMode ? req : null"
      @close="formOpen = false"
      @saved="(nid) => { formOpen = false; if (nid && nid !== req?.id) router.push(`/requests/${nid}`); else load(); }"
    />
  
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { NDropdown } from 'naive-ui';
import { requestsApi } from '@/api/requests';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { copyToClipboard, fmtDateTime, relTime } from '@/utils/format';
import { statusMeta } from '@/utils/status';
import { APPROVER_STATUS, fmtHours, MODE_LABELS, REQUEST_STATUS, STEP_STATUS_MAP } from './requestsShared';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import StepBar from '@/components/shared/StepBar.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import DynamicFieldDisplay from './DynamicFieldDisplay.vue';
import RequestDetailSide from './RequestDetailSide.vue';
import RequestActionModals from './RequestActionModals.vue';
import RequestFormModal from './RequestFormModal.vue';

const route = useRoute();
const router = useRouter();
const dir = useDirectoryStore();
const toast = useToastStore();

const req = ref(null);
const loading = ref(true);
const errStatus = ref(0);
const errorMsg = ref('');
const actionMode = ref('');
const esignDocId = ref(null);
const formOpen = ref(false);
const formType = ref(null);
const isCloneMode = ref(false);
const confirmSubmitOpen = ref(false);
const lastApproverName = computed(() => {
  const approved = (req.value?.steps || []).flatMap((s) => s.approvers || []).filter((a) => a.status === 'approved');
  const last = approved[approved.length - 1];
  if (!last) return '';
  const name = last.user_name || dir.userName(last.user_id);
  return last.acted_by_name && last.acted_by !== last.user_id ? `${last.acted_by_name} (thay mặt ${name})` : name;
});

const viewState = computed(() => {
  if (loading.value) return 'loading';
  if (errStatus.value === 403) return 'forbidden';
  if (errStatus.value === 404) return 'not-found';
  if (errorMsg.value) return 'error';
  return 'ready';
});

const currentRound = computed(() => req.value?.round ?? 1);
const currentRoundSteps = computed(() =>
  (req.value?.steps || []).filter((s) => (s.round ?? 1) === currentRound.value)
);
const previousRounds = computed(() => {
  const map = new Map();
  for (const s of req.value?.steps || []) {
    const r = s.round ?? 1;
    if (r >= currentRound.value) continue;
    if (!map.has(r)) map.set(r, []);
    map.get(r).push(s);
  }
  return Array.from(map.entries()).map(([round, steps]) => ({ round, steps })).sort((a, b) => b.round - a.round);
});

const stepBarItems = computed(() =>
  currentRoundSteps.value.map((s) => ({
    key: s.id || s.step_no,
    label: s.name,
    sub: s.overdue ? 'Quá hạn' : statusMeta(STEP_STATUS_MAP, s.status).label,
    state: s.status === 'approved' ? 'done' : s.status === 'pending' ? 'active' : s.status === 'rejected' ? 'danger' : s.status === 'skipped' ? 'skipped' : 'todo'
  }))
);

const moreOptions = computed(() => {
  const p = req.value?.perm || {};
  const opts = [];
  if (p.approve) {
    opts.push({ label: 'Chuyển tiếp duyệt thay', key: 'forward' });
    opts.push({ label: 'Bổ sung người duyệt', key: 'add-approvers' });
  }
  if (p.transfer_step) opts.push({ label: 'Giao hẳn bước', key: 'transfer' });
  if (p.labels) opts.push({ label: 'Gắn nhãn', key: 'labels' });
  if (req.value?.status !== 'draft') {
    opts.push({ label: p.following ? 'Bỏ theo dõi' : 'Theo dõi đề xuất', key: 'follow' });
  }
  if (p.convert) opts.push({ label: 'Chuyển sang loại khác', key: 'convert' });
  opts.push({ label: 'Tạo đề xuất tương tự', key: 'clone' });
  opts.push({ label: 'Sao chép liên kết', key: 'copy-link' });
  for (const pt of req.value?.print_templates || []) {
    opts.push({ label: `In mẫu Word: ${pt.name}`, key: `print:${pt.id}` });
  }
  if (p.cancel) opts.push({ label: 'Hủy đề xuất', key: 'cancel' });
  if (p.invalidate) opts.push({ label: 'Vô hiệu hóa', key: 'invalidate' });
  if (p.remove) opts.push({ label: 'Xóa đề xuất nháp', key: 'delete' });
  return opts;
});

async function load() {
  const id = route.params.id;
  if (!id) return;
  loading.value = true;
  errStatus.value = 0;
  errorMsg.value = '';
  try {
    dir.load();
    req.value = await requestsApi.detail(id);
  } catch (e) {
    errStatus.value = e.status || 0;
    errorMsg.value = e.message || 'Không tải được đề xuất.';
  } finally {
    loading.value = false;
  }
}

async function toggleStar() {
  try {
    const next = !req.value.starred;
    await requestsApi.star(req.value.id, next);
    req.value.starred = next;
  } catch (e) {
    toast.push(e.message || 'Không đánh dấu được.', 'error');
  }
}

async function submitDraft() {
  try {
    await requestsApi.submit(req.value.id);
    toast.push('Đã gửi đề xuất duyệt.', 'success');
    await load();
  } catch (e) {
    toast.push(e.message || 'Không gửi được đề xuất.', 'error');
  }
}

async function openEdit() {
  isCloneMode.value = false;
  try {
    formType.value = await requestsApi.typeDetail(req.value.type_id);
    formOpen.value = true;
  } catch (e) {
    toast.push(e.message || 'Không tải được cấu hình loại đề xuất.', 'error');
  }
}

async function openClone() {
  isCloneMode.value = true;
  try {
    const t = await requestsApi.typeDetail(req.value.type_id);
    if (t?.is_active === 0) {
      toast.push('Loại đề xuất này đã ngừng sử dụng.', 'warning');
      return;
    }
    formType.value = t;
    formOpen.value = true;
  } catch (e) {
    toast.push(e.message || 'Không tải được cấu hình loại.', 'error');
  }
}

function doPrint() {
  window.print();
}

async function onMore(key) {
  if (key === 'copy-link') {
    const ok = await copyToClipboard(window.location.href);
    toast.push(ok ? 'Đã sao chép liên kết.' : 'Không sao chép được.', ok ? 'success' : 'error');
  } else if (key === 'follow') {
    try {
      if (req.value.perm?.following) await requestsApi.unfollow(req.value.id);
      else await requestsApi.follow(req.value.id);
      await load();
    } catch (e) { toast.push(e.message || 'Lỗi theo dõi.', 'error'); }
  } else if (key === 'clone') {
    await openClone();
  } else if (key.startsWith('print:')) {
    const pid = key.slice(6);
    try { await requestsApi.printDocx(req.value.id, pid); } catch (e) { toast.push(e.message || 'Không tải được mẫu in.', 'error'); }
  } else {
    actionMode.value = key;
  }
}

watch(() => route.params.id, load, { immediate: true });
</script>

<style scoped>
.rd-back-row { margin-bottom: 12px; }
.rd-back { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; color: var(--accent-strong); }
.rd-page { display: flex; flex-direction: column; gap: 14px; }
.rd-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.rd-title-block h1 { font-size: 21px; margin: 6px 0 3px; }
.rd-badges { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.star-btn { border: none; background: transparent; padding: 2px; color: var(--ink-faint); display: grid; place-items: center; }
.rd-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.rd-banner { padding: 10px 14px; border-radius: var(--r-sm); font-size: 13px; border: 1px solid; }
.rd-banner.warn { background: var(--warn-soft); border-color: var(--warn-border); color: var(--warn); }
.rd-banner.danger { background: var(--danger-soft); border-color: var(--danger-border); color: var(--danger); }
.rd-banner.ok { background: var(--ok-soft); border-color: var(--ok-border, var(--border)); color: var(--ok); }
.rd-banner.muted { background: var(--surface-2); border-color: var(--border); color: var(--ink-soft); }
.print-only { display: none; }
.rd-grid { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 16px; align-items: start; }
.rd-main { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.rd-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 16px 18px; }
.rd-card h3 { margin: 0 0 12px; font-size: 15px; }
.rd-steps { display: flex; flex-direction: column; gap: 12px; }
.rd-step { padding: 12px 14px; border-radius: var(--r); border: 1px solid var(--border); background: var(--surface-2); }
.rd-step-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-bottom: 6px; }
.rd-step-title { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.rd-sno {
  width: 20px; height: 20px; border-radius: 50%;
  background: var(--accent); color: #fff; font-size: 11px; font-weight: 700; display: grid; place-items: center;
}
.rd-approvers { list-style: none; margin: 8px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.rd-ap { padding: 7px 10px; border-radius: var(--r-sm); background: var(--surface); border: 1px solid var(--border); font-size: 13px; }
.rd-ap-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.rd-ap-note { margin-top: 4px; font-size: 12.5px; color: var(--ink-soft); font-style: italic; }
.rd-prev-rounds { margin-top: 12px; font-size: 13px; }
.rd-prev-rounds summary { cursor: pointer; font-weight: 600; color: var(--accent-strong); }
.rd-sticky-bar { display: none; }
@media (max-width: 960px) {
  .rd-grid { grid-template-columns: 1fr; }
}
@media (max-width: 768px) {
  .rd-sticky-bar {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    display: flex;
    gap: 10px;
    padding: 10px 14px;
    background: var(--surface);
    border-top: 1px solid var(--border);
    box-shadow: var(--sh-2);
    z-index: 40;
  }
  .rd-page { padding-bottom: 68px; }
}
@media print {
  .no-print { display: none !important; }
  .print-only { display: block !important; }
  .rd-print-sign { display: grid !important; grid-template-columns: 1fr 1fr; text-align: center; margin-top: 28px; page-break-inside: avoid; }
  .rd-grid { grid-template-columns: 1fr; }
}
</style>

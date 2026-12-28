<template>
  <div>
    <BaseButton variant="ghost" size="sm" @click="$emit('back')"><AppIcon name="arrowLeft" :size="15" /><span>Danh sách hồ sơ</span></BaseButton>
    <StateView :state="state" :message="errorMsg" :rows="5" @retry="load()">
      <template v-if="d">
        <PageHeader :title="d.title" :subtitle="`${d.code} · Trình bởi ${d.creator_name || '—'} · ${fmtDateTime(d.created_at)}`">
          <template #actions>
            <BaseButton v-if="perm.sign" variant="ok" @click="signMode = 'sign'">{{ d.me?.role === 'initial' ? 'Ký nháy' : 'Ký' }}</BaseButton>
            <BaseButton v-if="perm.approve" variant="ok" @click="signMode = 'approve'">Xác nhận</BaseButton>
            <BaseButton v-if="perm.number" variant="ok" @click="numberOpen = true">Điền số, ngày ban hành</BaseButton>
            <BaseButton v-if="perm.reject" variant="warn" @click="reasonKind = 'reject'">Từ chối</BaseButton>
            <BaseButton v-if="perm.handover" variant="secondary" :loading="acting === 'options'" @click="openHandover">Bàn giao lượt ký</BaseButton>
            <BaseButton v-if="perm.finalize" :loading="acting === 'finalize'" @click="finalize">Hoàn tất lại</BaseButton>
            <BaseButton v-if="perm.remind" variant="secondary" :loading="acting === 'remind'" @click="remind">Nhắc ký</BaseButton>
            <BaseButton v-if="perm.watchers" variant="secondary" @click="openWatchers">Người theo dõi</BaseButton>
            <BaseButton v-if="perm.replace" variant="secondary" @click="$emit('replace', d)">Tạo hồ sơ thay thế</BaseButton>
            <BaseButton v-if="d.final_file_id" @click="download(d.final_file_id)"><AppIcon name="download" :size="15" /><span>Tải bản đã ký</span></BaseButton>
            <BaseButton v-if="perm.void" variant="danger" @click="reasonKind = 'void'">Thu hồi</BaseButton>
          </template>
        </PageHeader>

        <div class="dt-tools">
          <StatusChip :tone="docStatus(d.status).tone">{{ docStatus(d.status).label }}</StatusChip>
          <StatusChip v-if="d.overdue" tone="danger">Quá hạn ký</StatusChip>
          <BaseButton variant="ghost" size="sm" @click="download(d.current_file_id)">Tải phiên bản hiện tại</BaseButton>
          <BaseButton variant="ghost" size="sm" @click="recordPdf">Biên bản ký (PDF)</BaseButton>
          <BaseButton variant="ghost" size="sm" @click="$emit('record', d.id)">Biên bản ký (bản in)</BaseButton>
          <BaseButton variant="ghost" size="sm" @click="copy(d.verify_url, 'liên kết xác minh')">Sao chép liên kết xác minh</BaseButton>
          <BaseButton variant="ghost" size="sm" @click="copy(currentHref, 'liên kết hồ sơ')">Sao chép liên kết hồ sơ</BaseButton>
          <BaseButton v-if="d.verify_token" variant="ghost" size="sm" @click="$emit('verify', d.verify_token)">Trang xác minh</BaseButton>
        </div>

        <div class="dt-note">{{ d.disclaimer }}</div>
        <div v-if="d.replaces" class="dt-note">
          Thay thế cho hồ sơ
          <button v-if="d.replaces.can_view" type="button" class="dt-link" @click="$emit('open', d.replaces.id)">{{ d.replaces.code }} – {{ d.replaces.title }}</button>
          <span v-else>{{ d.replaces.code }} (không có quyền xem)</span>
        </div>
        <div v-if="d.replaced_by" class="dt-note warn">
          Hồ sơ này đã được thay thế bởi
          <button v-if="d.replaced_by.can_view" type="button" class="dt-link" @click="$emit('open', d.replaced_by.id)">{{ d.replaced_by.code }} – {{ d.replaced_by.title }}</button>
          <span v-else>{{ d.replaced_by.code }} (không có quyền xem)</span>
        </div>
        <div v-if="perm.sign || perm.approve || perm.number" class="dt-note accent">
          <b>Đến lượt bạn.</b> {{ perm.approve ? 'Đọc tài liệu rồi bấm “Xác nhận”.' : 'Vị trí của bạn được viền liền trên tài liệu.' }}
        </div>
        <div v-if="d.status === 'rejected'" class="dt-note danger"><b>Đã từ chối</b> bởi {{ d.rejected_by_name || '—' }} lúc {{ fmtDateTime(d.rejected_at) }}: {{ d.reject_reason }}</div>
        <div v-if="d.status === 'voided'" class="dt-note"><b>Đã thu hồi / vô hiệu</b> bởi {{ d.voided_by_name || '—' }} lúc {{ fmtDateTime(d.voided_at) }}: {{ d.void_reason }}</div>
        <div v-if="d.status === 'completed'" class="dt-note ok">
          <b>Hoàn thành ký</b> lúc {{ fmtDateTime(d.completed_at) }}.
          <div class="mono dt-break">SHA-256 bản cuối: {{ d.final_sha256 }}</div>
        </div>

        <div class="dt-grid">
          <div class="dt-col">
            <section class="dt-card">
              <div class="dt-head">
                <h3>Tài liệu</h3>
                <NSelect v-model:value="versionFile" :options="versionOpts" size="small" style="width: 280px; max-width: 100%" aria-label="Phiên bản" />
              </div>
              <PdfViewer v-if="versionFile" :file-id="versionFile" :boxes="boxes" />
            </section>
            <section class="dt-card">
              <CommentsPanel :key="d.id" entity="esign_doc" :entity-id="d.id" />
            </section>
          </div>

          <div class="dt-col">
            <section class="dt-card">
              <h3>Thông tin</h3>
              <dl>
                <dt>Thứ tự ký</dt><dd>{{ d.sign_order === 'parallel' ? 'Song song' : 'Tuần tự' }}</dd>
                <dt>Hạn ký</dt><dd>{{ fmtDateTime(d.due_date) }}</dd>
                <dt>Số trang</dt><dd>{{ d.page_count ?? '—' }}</dd>
                <dt>Hình thức</dt><dd>{{ d.provider_name }}</dd>
                <dt>Mỗi lượt</dt><dd>{{ d.sla_hours }} giờ làm việc</dd>
                <template v-if="d.number_text"><dt>Số, ngày</dt><dd>{{ d.number_text }}, {{ fmtDate(d.number_date) }}</dd></template>
                <dt>Nơi ký</dt>
                <dd>
                  <template v-if="d.source">
                    <RouterLink v-if="sourceLink" :to="sourceLink">{{ sourceText }}</RouterLink>
                    <span v-else>{{ sourceText }}</span>
                  </template>
                  <span v-else>Tải lên trực tiếp</span>
                </dd>
                <dt>Theo dõi</dt><dd>{{ d.watchers?.length ? d.watchers.map((w) => dir.userName(w)).join(', ') : '—' }}</dd>
                <template v-if="d.description"><dt>Nội dung</dt><dd class="dt-pre">{{ d.description }}</dd></template>
              </dl>
            </section>
            <section class="dt-card">
              <h3>Người ký / xác nhận</h3>
              <div v-for="(s, i) in d.signers" :key="s.id" class="dt-signer">
                <div>
                  <b>{{ d.sign_order === 'parallel' ? '' : `${i + 1}. ` }}{{ s.full_name }}</b>
                  <div class="faint">{{ s.signer_title || s.user_title || s.position_name || '' }}</div>
                  <div v-if="s.acted_at" class="faint">{{ fmtDateTime(s.acted_at) }}{{ s.ip ? ` · IP ${s.ip}` : '' }}</div>
                  <div v-if="s.status === 'pending' && s.sla_due_at" class="faint">Hạn lượt: {{ fmtDateTime(s.sla_due_at) }}</div>
                  <div v-if="s.delegated_from" class="faint">Nhận bàn giao từ {{ dir.userName(s.delegated_from) }}</div>
                  <div v-if="s.note" class="faint">“{{ s.note }}”</div>
                  <div v-if="s.auto_placed && s.status !== 'signed' && s.role !== 'approve'" class="faint">Vị trí ký đặt tự động</div>
                </div>
                <div class="dt-chips">
                  <StatusChip :tone="roleMeta(s.role).tone">{{ roleMeta(s.role).label }}</StatusChip>
                  <StatusChip :tone="signerStatus(s.status).tone">{{ signerStatus(s.status).label }}</StatusChip>
                </div>
              </div>
            </section>
            <section class="dt-card">
              <h3>Phiên bản &amp; mã băm</h3>
              <div v-for="v in d.versions" :key="v.id" class="dt-ver">
                <div class="dt-head"><span><b>v{{ v.version }}</b> {{ versionLabel(v) }}</span><BaseButton variant="ghost" size="sm" :aria-label="`Tải phiên bản ${v.version}`" @click="download(v.file_id, v.original_name)"><AppIcon name="download" :size="14" /></BaseButton></div>
                <div class="faint">{{ fmtDateTime(v.created_at) }} · {{ v.size == null ? '—' : fmtSize(v.size) }}</div>
                <div class="mono dt-break">{{ v.sha256 }}</div>
              </div>
            </section>
            <section class="dt-card">
              <h3>Lịch sử</h3>
              <div class="dt-hist">
                <div v-for="h in d.history" :key="h.id" class="dt-ver">
                  <div><b>{{ h.user_name || 'Hệ thống' }}</b> <span class="faint">{{ fmtDateTime(h.created_at) }}</span></div>
                  <div class="faint">{{ h.text || h.action }}</div>
                </div>
              </div>
            </section>
          </div>
        </div>
      </template>
    </StateView>

    <EsignSignModal :open="!!signMode" :doc="d" :approving="signMode === 'approve'" :font-warning="meta?.font && !meta.font.ok ? meta.font.warning : ''" @close="signMode = ''" @done="afterAction" />
    <EsignNumberModal :open="numberOpen" :doc="d" :has-docs="!!meta?.hasDocs" @close="numberOpen = false" @done="afterAction" />
    <ConfirmModal
      :open="!!reasonKind"
      :title="reasonKind === 'void' ? 'Thu hồi, vô hiệu hồ sơ ký' : 'Từ chối ký'"
      :message="reasonKind === 'void' ? 'Các chữ ký đã có sẽ không còn giá trị.' : ''"
      :ok-text="reasonKind === 'void' ? 'Thu hồi' : 'Từ chối'"
      reason-mode="required"
      reason-label="Lý do"
      danger
      :loading="acting === 'reason'"
      @close="reasonKind = ''"
      @confirm="submitReason"
    />
    <BaseModal :open="handoverOpen" title="Bàn giao lượt ký" width="480px" @close="handoverOpen = false">
      <p v-if="!delegates.length" class="faint">Bạn chưa có người được ủy quyền đang hiệu lực. <RouterLink to="/delegation">Tạo ủy quyền</RouterLink> trước rồi bàn giao.</p>
      <template v-else>
        <p class="faint">Người nhận sẽ ký thay vào đúng vị trí của bạn. Sau khi bàn giao, bạn chỉ còn theo dõi hồ sơ.</p>
        <NSelect v-model:value="handoverTo" :options="delegates.map((x) => ({ value: x.id, label: x.full_name }))" placeholder="Chọn người được ủy quyền" aria-label="Người nhận bàn giao" />
        <NInput v-model:value="handoverNote" type="textarea" :rows="2" :maxlength="500" placeholder="Ghi chú (không bắt buộc)" style="margin-top: 8px" />
      </template>
      <template #footer>
        <BaseButton variant="ghost" @click="handoverOpen = false">Hủy</BaseButton>
        <BaseButton :disabled="!handoverTo" :loading="acting === 'handover'" @click="doHandover">Bàn giao</BaseButton>
      </template>
    </BaseModal>
    <BaseModal :open="watchersOpen" title="Người theo dõi" width="480px" @close="watchersOpen = false">
      <UserSelect v-model="watcherIds" multiple />
      <template #footer>
        <BaseButton variant="ghost" @click="watchersOpen = false">Hủy</BaseButton>
        <BaseButton :loading="acting === 'watchers'" @click="saveWatchers">Lưu</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { NInput, NSelect } from 'naive-ui';
import { esignApi } from '@/api/esign';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { copyToClipboard, fmtDate, fmtDateTime, fmtSize } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import StateView from '@/components/shared/StateView.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import PdfViewer from './PdfViewer.vue';
import EsignSignModal from './EsignSignModal.vue';
import EsignNumberModal from './EsignNumberModal.vue';
import { docStatus, roleMeta, signerStatus, versionLabel, SIGNER_COLORS } from './constants';

const props = defineProps({
  id: { type: Number, required: true },
  meta: { type: Object, default: null }
});
const emit = defineEmits(['back', 'open', 'replace', 'record', 'verify', 'changed']);
const router = useRouter();
const dir = useDirectoryStore();
const toast = useToastStore();

const d = ref(null);
const state = ref('loading');
const errorMsg = ref('');
const versionFile = ref(null);
const signMode = ref('');
const numberOpen = ref(false);
const reasonKind = ref('');
const watchersOpen = ref(false);
const watcherIds = ref([]);
const acting = ref('');
const handoverOpen = ref(false);
const handoverTo = ref(null);
const handoverNote = ref('');
const delegates = ref([]);
async function openHandover() {
  acting.value = 'options';
  try {
    delegates.value = await esignApi.handoverOptions(props.id);
    handoverTo.value = null;
    handoverNote.value = '';
    handoverOpen.value = true;
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    acting.value = '';
  }
}
async function doHandover() {
  acting.value = 'handover';
  try {
    await esignApi.handover(props.id, { user_id: handoverTo.value, note: handoverNote.value.trim() });
    handoverOpen.value = false;
    toast.push('Đã bàn giao lượt ký', 'ok');
    await afterAction();
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    acting.value = '';
  }
}

const perm = computed(() => d.value?.perm || {});
const currentHref = computed(() => (typeof window !== 'undefined' ? window.location.href : ''));
const versionOpts = computed(() => (d.value?.versions || []).map((v) => ({ value: v.file_id, label: `v${v.version} – ${versionLabel(v)}` })));
const boxes = computed(() => {
  const doc = d.value;
  const latest = doc?.versions?.[doc.versions.length - 1];
  if (!doc || doc.status !== 'pending' || versionFile.value !== latest?.file_id) return [];
  return doc.signers.flatMap((s, i) => {
    if (s.role === 'approve' || !['waiting', 'pending'].includes(s.status)) return [];
    const mine = s.id === doc.me?.id;
    return (s.placements || []).map((p, k) => {
      const what = s.role === 'number' ? (k === 0 ? 'Ô Số' : 'Ô Ngày ban hành') : roleMeta(s.role).label;
      return { ...p, key: `${s.id}:${k}`, color: mine ? '#6d28d9' : SIGNER_COLORS[i % SIGNER_COLORS.length], solid: mine, label: `${mine ? 'Vị trí của bạn' : s.full_name} (${what})` };
    });
  });
});
const sourceText = computed(() => {
  const s = d.value?.source;
  if (!s) return '';
  return `${s.label} #${s.id}${s.title ? ` – ${s.title}` : ''}`;
});
// Chỉ liên kết khi máy chủ cho xem và giao diện có trang tương ứng.
const sourceLink = computed(() => {
  const s = d.value?.source;
  if (!s?.can_view || !s.link) return '';
  const hit = router.resolve(s.link);
  return hit.matched.some((r) => r.path.includes('pathMatch')) ? '' : s.link;
});

async function load(silent = false) {
  if (!silent) state.value = 'loading';
  try {
    const res = await esignApi.detail(props.id);
    d.value = res;
    versionFile.value = res.versions?.[res.versions.length - 1]?.file_id ?? res.current_file_id;
    state.value = 'ready';
  } catch (e) {
    if (e.status === 403 || e.status === 404 || !silent) {
      d.value = null;
      errorMsg.value = e.message;
      state.value = e.status === 403 ? 'forbidden' : e.status === 404 ? 'not-found' : 'error';
    } else {
      toast.push(e.message, 'danger');
    }
  }
}
async function afterAction() {
  signMode.value = '';
  numberOpen.value = false;
  emit('changed');
  await load(true);
}
async function run(key, fn, message) {
  acting.value = key;
  try {
    const r = await fn();
    if (message) toast.push(typeof message === 'function' ? message(r) : message, 'ok');
    await afterAction();
    return true;
  } catch (e) {
    toast.push(e.message, 'danger');
    return false;
  } finally {
    acting.value = '';
  }
}
function finalize() {
  run('finalize', async () => {
    const r = await esignApi.finalize(props.id);
    if (r?.status !== 'completed') throw new Error('Chưa tạo được bản cuối, vui lòng thử lại hoặc báo quản trị.');
    return r;
  }, 'Đã tạo bản cuối');
}
const remind = () => run('remind', () => esignApi.remind(props.id), (r) => `Đã nhắc ${r?.count ?? 0} người`);
async function submitReason(reason) {
  const kind = reasonKind.value;
  const ok = await run('reason', () => (kind === 'void' ? esignApi.void(props.id, reason) : esignApi.reject(props.id, reason)), kind === 'void' ? 'Đã thu hồi hồ sơ' : 'Đã từ chối ký');
  if (ok) reasonKind.value = '';
}
function openWatchers() {
  watcherIds.value = [...(d.value.watchers || [])];
  watchersOpen.value = true;
}
async function saveWatchers() {
  if (await run('watchers', () => esignApi.watchers(props.id, watcherIds.value), 'Đã cập nhật người theo dõi')) watchersOpen.value = false;
}
async function download(fileId, name) {
  try { await esignApi.downloadFile(fileId, name); } catch (e) { toast.push(e.message, 'danger'); }
}
async function recordPdf() {
  try { await esignApi.recordPdf(props.id, d.value.code); } catch (e) { toast.push(e.message, 'danger'); }
}
async function copy(text, what) {
  const ok = await copyToClipboard(text);
  toast.push(ok ? `Đã sao chép ${what}` : 'Không sao chép được', ok ? 'ok' : 'danger');
}

function onLive(e) {
  if (Number(e.detail?.data?.id) !== props.id || signMode.value || numberOpen.value || reasonKind.value || watchersOpen.value) return;
  load(true);
}
onMounted(() => {
  dir.load();
  load();
  window.addEventListener('qtdh:esign', onLive);
});
onBeforeUnmount(() => window.removeEventListener('qtdh:esign', onLive));
</script>

<style scoped>
.dt-tools { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-bottom: 10px; }
.dt-note { border: 1px solid var(--border); border-left-width: 4px; border-radius: var(--r-sm); background: var(--surface); padding: 9px 12px; margin-bottom: 8px; font-size: 13px; }
.dt-note.warn { border-left-color: var(--warn); }
.dt-note.accent { border-left-color: var(--accent); }
.dt-note.danger { border-left-color: var(--danger); }
.dt-note.ok { border-left-color: var(--ok); }
.dt-link { background: none; border: 0; padding: 0; color: var(--accent); cursor: pointer; text-decoration: underline; }
.dt-break { overflow-wrap: anywhere; }
.dt-grid { display: grid; grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr); gap: 14px; margin-top: 12px; }
.dt-col { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.dt-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 14px; min-width: 0; }
.dt-card h3 { margin: 0 0 10px; font-size: 14px; }
.dt-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.dt-head h3 { margin: 0; }
.dt-card > .dt-head { margin-bottom: 10px; }
dl { display: grid; grid-template-columns: 100px minmax(0, 1fr); gap: 7px 10px; margin: 0; font-size: 13px; }
dt { color: var(--ink-faint); }
dd { margin: 0; overflow-wrap: anywhere; }
.dt-pre { white-space: pre-wrap; }
.dt-signer { display: flex; justify-content: space-between; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--border); font-size: 13px; }
.dt-chips { display: flex; flex-direction: column; gap: 4px; align-items: flex-end; }
.dt-ver { padding: 7px 0; border-bottom: 1px solid var(--border); font-size: 13px; }
.dt-hist { max-height: 380px; overflow: auto; }
@media (max-width: 1000px) { .dt-grid { grid-template-columns: 1fr; } }
</style>

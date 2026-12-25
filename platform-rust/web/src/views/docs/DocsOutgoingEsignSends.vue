<template>
  <div class="does-stack">
    <!-- Khối Ký điện tử nội bộ -->
    <section v-if="canEsign" class="does-card">
      <div class="does-head">
        <h4>Ký điện tử nội bộ</h4>
      </div>
      <div v-if="esignDocs.length" class="does-list">
        <div v-for="ed in esignDocs" :key="ed.id" class="does-item">
          <div>
            <RouterLink :to="`/esign/${ed.id}`" class="does-link">{{ ed.code || `#${ed.id}` }} · {{ ed.title }}</RouterLink>
            <div class="faint">{{ ed.done_count }}/{{ ed.signer_count }} người đã ký</div>
          </div>
          <StatusChip :tone="ESIGN_STATUS[ed.status]?.tone || 'todo'">{{ ESIGN_STATUS[ed.status]?.label || ed.status }}</StatusChip>
        </div>
      </div>
      <div v-else class="faint" style="margin-bottom: 8px">Chưa có hồ sơ trình ký điện tử nào cho văn bản này.</div>

      <template v-if="canStartEsign">
        <div v-if="pdfDrafts.length" class="does-pdfs">
          <div class="faint" style="margin-bottom: 4px">Tệp PDF dự thảo có thể trình ký:</div>
          <div v-for="f in pdfDrafts" :key="f.id" class="does-pdf-row">
            <span class="does-pdf-name">{{ f.original_name }}</span>
            <BaseButton v-if="!isFileLocked(f.id)" variant="secondary" size="sm" @click="openEsignModal(f)">
              <AppIcon name="pen" :size="13" /><span>Trình ký điện tử</span>
            </BaseButton>
            <StatusChip v-else tone="review">Đang trình ký</StatusChip>
          </div>
        </div>
        <div v-else class="faint">Tải tệp PDF ở mục "Tệp dự thảo &amp; kèm theo" để trình ký điện tử.</div>
      </template>
    </section>

    <!-- Khối Gửi qua thư điện tử (không áp dụng cho văn bản mật) -->
    <section v-if="showSends" class="does-card">
      <div class="does-head">
        <h4>Gửi qua thư điện tử</h4>
        <BaseButton v-if="sendsInfo.can_send" variant="secondary" size="sm" @click="openSendModal">
          <AppIcon name="send" :size="13" /><span>Gửi văn bản</span>
        </BaseButton>
      </div>

      <div v-if="!sendsInfo.mail_configured && sendsInfo.can_send" class="does-warn">
        Máy chủ thư (SMTP) chưa được cấu hình — quản trị hệ thống cần cấu hình trước khi gửi ra ngoài.
      </div>

      <div v-if="sendsInfo.items?.length" class="does-list">
        <div v-for="s in sendsInfo.items" :key="s.id" class="does-item">
          <div style="min-width: 0; flex: 1">
            <div class="does-ell"><b>{{ s.name || s.email }}</b></div>
            <div class="faint does-ell">
              {{ s.email }} · {{ fmtDateTime(s.sent_at) }} · hạn {{ fmtDateTime(s.expires_at) }}
              <template v-if="s.download_count"> · {{ s.download_count }} lượt tải</template>
            </div>
          </div>
          <div class="does-row-end">
            <StatusChip :tone="sendTone(s.state)">{{ sendLabel(s.state) }}</StatusChip>
            <BaseButton
              v-if="sendsInfo.can_send && !s.revoked_at && s.state !== 'expired' && s.state !== 'revoked'"
              variant="ghost"
              size="sm"
              title="Thu hồi liên kết tải"
              @click="revokeId = s.id"
            >
              <AppIcon name="x" :size="14" />
            </BaseButton>
          </div>
        </div>
      </div>
      <div v-else class="faint">Chưa gửi cho nơi nhận bên ngoài.</div>
    </section>

    <!-- Modal Trình ký điện tử -->
    <BaseModal :open="!!esignFile" :title="`Trình ký điện tử: ${esignFile?.original_name || ''}`" width="540px" @close="esignFile = null">
      <div class="field-group">
        <label>Tiêu đề hồ sơ trình ký *</label>
        <NInput v-model:value="esignForm.title" :maxlength="300" />
      </div>
      <div class="field-group">
        <label>Thứ tự ký</label>
        <NSelect
          v-model:value="esignForm.sign_order"
          :options="[{ value: 'sequential', label: 'Tuần tự theo danh sách' }, { value: 'parallel', label: 'Song song' }]"
        />
      </div>
      <div class="field-group" style="margin-bottom: 0">
        <label>Người ký / xác nhận * (theo thứ tự)</label>
        <div v-for="(s, idx) in esignForm.signers" :key="idx" class="does-signer-row">
          <UserSelect v-model="s.user_id" style="flex: 1" />
          <NSelect
            v-model:value="s.role"
            :options="signerRoles"
            style="width: 145px"
          />
          <BaseButton variant="ghost" size="sm" :disabled="esignForm.signers.length <= 1" @click="esignForm.signers.splice(idx, 1)">
            <AppIcon name="x" :size="14" />
          </BaseButton>
        </div>
        <BaseButton variant="ghost" size="sm" style="align-self: flex-start; margin-top: 6px" @click="esignForm.signers.push({ user_id: null, role: 'sign' })">
          <AppIcon name="plus" :size="13" /><span>Thêm người ký</span>
        </BaseButton>
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="esignFile = null">Hủy</BaseButton>
        <BaseButton variant="primary" :loading="busy" :disabled="!canSubmitEsign" @click="submitEsign">Trình ký</BaseButton>
      </template>
    </BaseModal>

    <!-- Modal Gửi văn bản qua thư điện tử -->
    <BaseModal :open="sendOpen" :title="`Gửi văn bản ${doc?.symbol || ''} qua thư điện tử`" width="560px" @close="sendOpen = false">
      <p class="faint" style="margin-top: 0">
        Hệ thống gửi <b>liên kết tải bản đã ký có thời hạn</b> tới nơi nhận bên ngoài. Mỗi nơi nhận một mã riêng và có ghi nhật ký lượt tải.
      </p>
      <div v-if="!sendsInfo.mail_configured" class="does-warn" style="margin-bottom: 12px">
        Máy chủ thư (SMTP) chưa được cấu hình — thao tác gửi có thể không thực hiện được.
      </div>
      <div class="field-group">
        <label>Nơi nhận trong danh bạ</label>
        <NSelect
          v-if="contactOpts.length"
          v-model:value="sendForm.contact_ids"
          :options="contactOpts"
          multiple
          filterable
          clearable
          placeholder="Chọn nơi nhận có email..."
        />
        <span v-else class="faint">Danh bạ chưa có nơi nhận có email (thêm tại Thiết lập → Danh bạ).</span>
      </div>
      <div class="field-group">
        <label>Địa chỉ email khác (cách nhau bởi dấu phẩy)</label>
        <NInput v-model:value="sendForm.emails" type="textarea" :rows="2" placeholder="vd: coquan@tphcm.gov.vn, ..." />
      </div>
      <div class="field-group">
        <label>Liên kết có hiệu lực (ngày)</label>
        <NInputNumber v-model:value="sendForm.days" :min="1" :max="60" style="width: 160px" />
      </div>
      <div class="field-group" style="margin-bottom: 0">
        <label>Lời nhắn</label>
        <NInput v-model:value="sendForm.message" type="textarea" :rows="2" placeholder="VD: Ban QLDA gửi văn bản để Quý cơ quan biết, phối hợp." />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="sendOpen = false">Hủy</BaseButton>
        <BaseButton variant="primary" :disabled="!hasSendTarget" @click="confirmSendOpen = true">Tiếp tục xác nhận</BaseButton>
      </template>
    </BaseModal>

    <ConfirmModal
      :open="confirmSendOpen"
      title="Xác nhận gửi văn bản ra bên ngoài"
      :message="`Bạn sắp gửi liên kết tải văn bản ${doc?.symbol || ''} tới ${sendTargetCount} nơi nhận qua thư điện tử. Tiếp tục?`"
      ok-text="Xác nhận gửi"
      :loading="busy"
      @close="confirmSendOpen = false"
      @confirm="doSend"
    />

    <ConfirmModal
      :open="!!revokeId"
      title="Thu hồi liên kết tải"
      message="Nơi nhận sẽ không thể tải văn bản qua liên kết đã gửi nữa."
      ok-text="Thu hồi"
      danger
      :loading="busy"
      @close="revokeId = null"
      @confirm="doRevoke"
    />
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { NInput, NInputNumber, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { docsApi } from '@/api/docs';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import { fmtDateTime } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';

const props = defineProps({
  doc: { type: Object, required: true }
});
const emit = defineEmits(['changed']);

const auth = useAuthStore();
const toast = useToastStore();

const canEsign = computed(() => auth.hasPerm('esign.use') || !!auth.user?.is_admin);
const canStartEsign = computed(() => canEsign.value && ['draft', 'returned', 'reviewing', 'signing'].includes(props.doc?.status));

const esignDocs = ref([]);
const lockedFileIds = ref(new Set());
const draftFiles = ref([]);
const esignFile = ref(null);
const esignForm = reactive({ title: '', sign_order: 'sequential', signers: [{ user_id: null, role: 'sign' }] });

const sendsInfo = ref({ can_send: false, mail_configured: false, link_days: 7, items: [] });
const contacts = ref([]);
const sendOpen = ref(false);
const confirmSendOpen = ref(false);
const revokeId = ref(null);
const sendForm = reactive({ contact_ids: [], emails: '', days: 7, message: '' });
const busy = ref(false);

const signerRoles = [
  { value: 'initial', label: 'Ký nháy' },
  { value: 'approve', label: 'Phê duyệt' },
  { value: 'sign', label: 'Ký chính thức' }
];

const pdfDrafts = computed(() =>
  draftFiles.value.filter((f) => f.mime === 'application/pdf' || /\.pdf$/i.test(f.original_name || ''))
);

const showSends = computed(() =>
  props.doc?.secrecy === 'normal' && (sendsInfo.value.can_send || (sendsInfo.value.items || []).length > 0)
);

const contactOpts = computed(() =>
  contacts.value.filter((c) => c.email).map((c) => ({ value: c.id, label: `${c.name} (${c.email})` }))
);

const extraEmails = computed(() =>
  String(sendForm.emails || '').split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean)
);
const sendTargetCount = computed(() => (sendForm.contact_ids?.length || 0) + extraEmails.value.length);
const hasSendTarget = computed(() => sendTargetCount.value > 0);
const canSubmitEsign = computed(() =>
  Boolean(esignForm.title.trim()) && esignForm.signers.some((s) => s.user_id)
);

const ESIGN_STATUS = {
  pending: { label: 'Chờ ký', tone: 'review' },
  completed: { label: 'Hoàn thành', tone: 'done' },
  rejected: { label: 'Đã từ chối', tone: 'danger' },
  voided: { label: 'Đã vô hiệu', tone: 'cancelled' }
};
const isFileLocked = (fileId) => lockedFileIds.value.has(Number(fileId));

// Danh sách by-source không trả tệp nguồn: đọc `source_file_id` từ chi tiết của hồ sơ đang chờ ký.
async function loadEsign(id) {
  try {
    const r = await api.get('/api/esign/by-source', { query: { source_type: 'doc_outgoing', source_id: id } });
    const list = Array.isArray(r) ? r : [];
    const pending = await Promise.all(list.filter((d) => d.status === 'pending').map((d) => api.get(`/api/esign/${d.id}`).catch(() => null)));
    lockedFileIds.value = new Set(pending.map((d) => Number(d?.source_file_id)).filter(Boolean));
    esignDocs.value = list;
  } catch {
    esignDocs.value = [];
    lockedFileIds.value = new Set();
  }
}

const SEND_MAP = {
  queued: { label: 'Đã xếp hàng gửi', tone: 'info' },
  sent: { label: 'Đã gửi', tone: 'info' },
  downloaded: { label: 'Đã tải', tone: 'done' },
  expired: { label: 'Hết hạn', tone: 'cancelled' },
  revoked: { label: 'Đã thu hồi', tone: 'danger' },
  failed: { label: 'Gửi lỗi', tone: 'danger' }
};
const sendLabel = (st) => SEND_MAP[st]?.label || st || '—';
const sendTone = (st) => SEND_MAP[st]?.tone || 'todo';

async function loadExtras() {
  const id = props.doc?.id;
  if (!id) return;
  const tasks = [];
  if (canEsign.value) {
    tasks.push(
      loadEsign(id),
      api.get('/api/files', { query: { entity: 'doc_outgoing', entity_id: id } })
        .then((r) => { draftFiles.value = Array.isArray(r) ? r : (r?.files || []); })
        .catch(() => { draftFiles.value = []; })
    );
  }
  if (props.doc?.secrecy === 'normal') {
    tasks.push(
      docsApi.outSends(id)
        .then((r) => { if (r) sendsInfo.value = r; })
        .catch(() => { sendsInfo.value = { can_send: false, mail_configured: false, link_days: 7, items: [] }; })
    );
  }
  await Promise.allSettled(tasks);
}

function openEsignModal(file) {
  esignFile.value = file;
  esignForm.title = props.doc?.summary || file.original_name;
  esignForm.sign_order = 'sequential';
  esignForm.signers = [{ user_id: props.doc?.signer_id || null, role: 'sign' }];
}

async function submitEsign() {
  if (!esignFile.value) return;
  const signers = esignForm.signers.filter((s) => s.user_id).map((s) => ({ user_id: s.user_id, role: s.role }));
  if (!signers.length) return;
  busy.value = true;
  try {
    const r = await api.post('/api/esign', {
      title: esignForm.title.trim(),
      file_id: esignFile.value.id,
      sign_order: esignForm.sign_order,
      source_type: 'doc_outgoing',
      source_id: props.doc.id,
      signers
    });
    esignFile.value = null;
    toast.push(`Đã tạo hồ sơ trình ký ${r?.code || `#${r?.id || ''}`}.`, 'success');
    await loadExtras();
    emit('changed');
  } catch (e) {
    toast.push(e?.message || 'Không trình ký được.', 'error');
  } finally {
    busy.value = false;
  }
}

async function openSendModal() {
  sendForm.contact_ids = [];
  sendForm.emails = '';
  sendForm.days = sendsInfo.value.link_days || 7;
  sendForm.message = '';
  sendOpen.value = true;
  try {
    const list = await docsApi.contacts('');
    contacts.value = Array.isArray(list) ? list : [];
  } catch {
    contacts.value = [];
  }
}

async function doSend() {
  busy.value = true;
  try {
    const r = await docsApi.outSend(props.doc.id, {
      contact_ids: sendForm.contact_ids,
      emails: sendForm.emails || '',
      days: sendForm.days || null,
      message: sendForm.message || null
    });
    confirmSendOpen.value = false;
    sendOpen.value = false;
    toast.push(`Đã xếp hàng gửi tới ${r?.count ?? sendTargetCount.value} nơi nhận.`, 'success');
    await loadExtras();
  } catch (e) {
    toast.push(e?.message || 'Không gửi được văn bản.', 'error');
  } finally {
    busy.value = false;
  }
}

async function doRevoke() {
  if (!revokeId.value) return;
  busy.value = true;
  try {
    await docsApi.revokeSend(revokeId.value);
    revokeId.value = null;
    toast.push('Đã thu hồi liên kết tải.', 'success');
    await loadExtras();
  } catch (e) {
    toast.push(e?.message || 'Không thu hồi được liên kết.', 'error');
  } finally {
    busy.value = false;
  }
}

watch(() => [props.doc?.id, props.doc?.status, props.doc?.draft_count, props.doc?.signed_count], loadExtras, { immediate: true });
</script>

<style scoped>
.does-stack { display: flex; flex-direction: column; gap: 14px; }
.does-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 14px 16px; }
.does-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; }
.does-head h4 { margin: 0; font-size: 13.5px; }
.does-list { display: flex; flex-direction: column; gap: 8px; }
.does-item { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding-bottom: 7px; border-bottom: 1px solid var(--border); font-size: 13px; }
.does-item:last-child { border-bottom: 0; padding-bottom: 0; }
.does-link { color: var(--accent-strong); font-weight: 600; }
.does-ell { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.does-row-end { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
.does-pdfs { margin-top: 10px; padding-top: 8px; border-top: 1px solid var(--border); display: flex; flex-direction: column; gap: 6px; }
.does-pdf-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 12.5px; }
.does-pdf-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.does-warn { padding: 8px 10px; border-radius: var(--r-sm); background: var(--danger-soft); border: 1px solid var(--danger-border); color: var(--danger); font-size: 12.5px; margin-bottom: 8px; }
.does-signer-row { display: flex; gap: 8px; align-items: center; margin-bottom: 6px; }
</style>

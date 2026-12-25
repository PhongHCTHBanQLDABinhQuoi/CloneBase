<template>
  <!-- Duyệt (có ý kiến + trường dành cho người duyệt) -->
  <BaseModal :open="mode === 'approve' || mode === 'sign-approve'" :title="mode === 'sign-approve' ? 'Ký và chấp thuận đề xuất' : 'Phê duyệt đề xuất'" width="620px" @close="$emit('close')">
    <div v-if="approverFields.length" style="margin-bottom: 14px">
      <div class="am-sub">Thông tin dành cho người duyệt ở bước này:</div>
      <DynamicFormFields :fields="approverFields" v-model="approverData" :include-approver-fields="true" :only-keys="approverKeys" />
    </div>
    <div v-if="mode === 'sign-approve'" class="field-group">
      <label for="sa-pw">Mật khẩu xác thực ký điện tử <span class="am-req">*</span></label>
      <NInput id="sa-pw" v-model:value="password" type="password" show-password-on="click" placeholder="Nhập mật khẩu tài khoản của bạn..." />
    </div>
    <div class="field-group" style="margin-bottom: 0">
      <label for="ap-note">Ý kiến phê duyệt</label>
      <NInput id="ap-note" v-model:value="note" type="textarea" :rows="3" placeholder="Nhập ý kiến (không bắt buộc)..." />
    </div>
    <div v-if="err" class="am-err">{{ err }}</div>
    <template #footer>
      <BaseButton variant="ghost" :disabled="saving" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton variant="primary" :loading="saving" @click="submitApprove">
        <AppIcon name="check" :size="14" />
        <span>{{ mode === 'sign-approve' ? 'Ký và chấp thuận' : 'Phê duyệt' }}</span>
      </BaseButton>
    </template>
  </BaseModal>

  <!-- Trả lại / Từ chối / Hủy / Vô hiệu -->
  <ConfirmModal
    :open="['return', 'reject', 'cancel', 'invalidate', 'delete'].includes(mode)"
    :title="simpleTitle"
    :message="simpleMsg"
    :ok-text="simpleOk"
    :danger="mode !== 'return'"
    :reason-mode="mode === 'delete' ? 'none' : mode === 'cancel' ? 'optional' : 'required'"
    :reason-label="mode === 'return' ? 'Yêu cầu bổ sung' : 'Lý do'"
    :loading="saving"
    @close="$emit('close')"
    @confirm="submitSimple"
  />

  <!-- Chuyển tiếp / Giao hẳn bước -->
  <BaseModal :open="mode === 'forward' || mode === 'transfer'" :title="mode === 'forward' ? 'Chuyển tiếp duyệt thay' : 'Giao hẳn bước cho người khác'" width="480px" @close="$emit('close')">
    <div class="field-group">
      <label>Chọn người nhận <span class="am-req">*</span></label>
      <UserSelect v-model="targetUser" :exclude-ids="[req?.requester_id, auth.user?.id].filter(Boolean)" />
    </div>
    <div class="field-group" style="margin-bottom: 0">
      <label>Ghi chú</label>
      <NInput v-model:value="note" type="textarea" :rows="2" placeholder="Nhập lý do / ghi chú..." />
    </div>
    <div v-if="err" class="am-err">{{ err }}</div>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton variant="primary" :loading="saving" @click="submitTransfer">Xác nhận</BaseButton>
    </template>
  </BaseModal>

  <!-- Bổ sung người duyệt -->
  <BaseModal :open="mode === 'add-approvers'" title="Bổ sung người duyệt cùng bước" width="480px" @close="$emit('close')">
    <div class="field-group">
      <label>Người duyệt bổ sung <span class="am-req">*</span></label>
      <UserSelect v-model="targetUsers" multiple :exclude-ids="[req?.requester_id].filter(Boolean)" />
    </div>
    <div class="field-group" style="margin-bottom: 0">
      <label>Ghi chú</label>
      <NInput v-model:value="note" type="textarea" :rows="2" />
    </div>
    <div v-if="err" class="am-err">{{ err }}</div>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton variant="primary" :loading="saving" @click="submitAddApprovers">Bổ sung</BaseButton>
    </template>
  </BaseModal>

  <!-- Sửa người theo dõi -->
  <BaseModal :open="mode === 'followers'" title="Cập nhật người theo dõi" width="480px" @close="$emit('close')">
    <UserSelect v-model="targetUsers" multiple placeholder="Chọn danh sách người theo dõi..." />
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton variant="primary" :loading="saving" @click="submitFollowers">Lưu</BaseButton>
    </template>
  </BaseModal>

  <!-- Gắn nhãn -->
  <BaseModal :open="mode === 'labels'" title="Gắn nhãn đề xuất" width="460px" @close="$emit('close')">
    <NCheckboxGroup v-model:value="selectedLabels">
      <div class="am-labels">
        <NCheckbox v-for="lb in availLabels" :key="lb.id" :value="lb.id">
          <span class="am-lbl-chip" :style="labelColorStyle(lb.color)">{{ lb.name }}</span>
        </NCheckbox>
      </div>
    </NCheckboxGroup>
    <div v-if="!availLabels.length" class="faint">Chưa có nhãn nào cho nhóm loại đề xuất này.</div>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton variant="primary" :loading="saving" @click="submitLabels">Lưu nhãn</BaseButton>
    </template>
  </BaseModal>

  <!-- Chuyển sang loại khác -->
  <BaseModal :open="mode === 'convert'" title="Chuyển sang loại đề xuất khác" width="580px" @close="$emit('close')">
    <div class="field-group">
      <label>Chọn loại đề xuất đích</label>
      <NSelect
        v-model:value="convertTypeId"
        :options="allTypes.filter((t) => t.id !== req?.type_id).map((t) => ({ value: t.id, label: t.name }))"
        filterable
        placeholder="Chọn loại..."
        @update:value="loadConvertPreview"
      />
    </div>
    <div v-if="convertPreview" class="am-conv">
      <div class="faint" style="margin-bottom: 8px">
        Chế độ: <b>{{ convertPreview.mode === 'inplace' ? 'Chuyển tại chỗ' : 'Tạo nháp mới có liên kết' }}</b>
      </div>
      <div class="field-group">
        <label>Tiêu đề mới</label>
        <NInput v-model:value="convertTitle" />
      </div>
      <div v-for="tf in convertPreview.target?.fields || []" :key="tf.key" class="am-map-row">
        <span class="am-map-k">{{ tf.label }}</span>
        <NSelect
          v-model:value="convertMapping[tf.key]"
          clearable
          size="small"
          :options="(convertPreview.source_fields || []).map((sf) => ({ value: sf.key, label: sf.label }))"
          placeholder="Không ghép"
        />
      </div>
    </div>
    <div v-if="err" class="am-err">{{ err }}</div>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton variant="primary" :loading="saving" :disabled="!convertTypeId" @click="submitConvert">Thực hiện chuyển</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NCheckboxGroup, NInput, NSelect } from 'naive-ui';
import { requestsApi } from '@/api/requests';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import { labelColorStyle } from '@/utils/status';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DynamicFormFields from './DynamicFormFields.vue';

const props = defineProps({
  mode: { type: String, default: '' },
  req: { type: Object, default: null },
  esignDocId: { type: [Number, String], default: null }
});

const emit = defineEmits(['close', 'done', 'deleted', 'navigate']);
const auth = useAuthStore();
const toast = useToastStore();

const note = ref('');
const password = ref('');
const err = ref('');
const saving = ref(false);
const approverData = ref({});
const targetUser = ref(null);
const targetUsers = ref([]);
const availLabels = ref([]);
const selectedLabels = ref([]);
const allTypes = ref([]);
const convertTypeId = ref(null);
const convertPreview = ref(null);
const convertTitle = ref('');
const convertMapping = reactive({});

const approverKeys = computed(() => props.req?.approver_fields || []);
const approverFields = computed(() => (props.req?.fields || []).filter((f) => approverKeys.value.includes(f.key)));

const simpleTitle = computed(() => ({
  return: 'Trả lại để bổ sung',
  reject: 'Từ chối đề xuất',
  cancel: 'Hủy đề xuất',
  invalidate: 'Vô hiệu hóa đề xuất',
  delete: 'Xóa đề xuất nháp'
}[props.mode] || 'Xác nhận'));

const simpleMsg = computed(() => ({
  return: 'Người đề xuất sẽ nhận được yêu cầu bổ sung và có thể sửa, gửi lại từ bước đầu.',
  reject: 'Đề xuất sẽ kết thúc ở trạng thái Từ chối.',
  cancel: 'Bạn có chắc muốn hủy đề xuất này?',
  invalidate: 'Đề xuất đã duyệt sẽ bị đánh dấu vô hiệu. Vui lòng ghi rõ lý do.',
  delete: 'Bạn có chắc muốn xóa vĩnh viễn đề xuất nháp này?'
}[props.mode] || ''));

const simpleOk = computed(() => ({
  return: 'Trả lại',
  reject: 'Từ chối',
  cancel: 'Hủy đề xuất',
  invalidate: 'Vô hiệu hóa',
  delete: 'Xóa'
}[props.mode] || 'Xác nhận'));

watch(() => props.mode, async (m) => {
  note.value = '';
  password.value = '';
  err.value = '';
  targetUser.value = null;
  targetUsers.value = [];
  approverData.value = { ...(props.req?.data || {}) };
  convertTypeId.value = null;
  convertPreview.value = null;

  if (m === 'followers') {
    targetUsers.value = (props.req?.followers || []).map((u) => (typeof u === 'object' ? Number(u.id) : Number(u)));
  } else if (m === 'labels') {
    selectedLabels.value = (props.req?.labels || []).map((l) => (typeof l === 'object' ? Number(l.id) : Number(l)));
    try {
      const res = await requestsApi.labels(props.req?.group_name || '');
      availLabels.value = Array.isArray(res) ? res : [];
    } catch { availLabels.value = []; }
  } else if (m === 'convert') {
    convertTitle.value = props.req?.title || '';
    try {
      const res = await requestsApi.types({ usable: 1 });
      allTypes.value = Array.isArray(res) ? res : [];
    } catch { allTypes.value = []; }
  }
});

async function submitApprove() {
  err.value = '';
  if (props.mode === 'sign-approve' && !password.value) {
    err.value = 'Vui lòng nhập mật khẩu để xác thực ký điện tử.';
    return;
  }
  const extra = {};
  for (const k of approverKeys.value) extra[k] = approverData.value[k];
  saving.value = true;
  try {
    const r = props.mode === 'sign-approve'
      ? await requestsApi.signApprove(props.req.id, { esign_doc_id: props.esignDocId, password: password.value, note: note.value.trim(), data: extra })
      : await requestsApi.approve(props.req.id, { note: note.value.trim(), data: extra });
    toast.push(
      r?.final ? 'Đã phê duyệt hoàn tất đề xuất.' : r?.stepDone ? 'Đã duyệt xong bước, chuyển sang bước tiếp theo.' : 'Đã ghi nhận đồng ý.',
      'success'
    );
    emit('done');
  } catch (e) {
    err.value = e.message || 'Không duyệt được đề xuất.';
  } finally {
    saving.value = false;
  }
}

async function submitSimple(reason) {
  saving.value = true;
  try {
    if (props.mode === 'return') await requestsApi.giveBack(props.req.id, { note: reason });
    else if (props.mode === 'reject') await requestsApi.reject(props.req.id, { note: reason });
    else if (props.mode === 'cancel') await requestsApi.cancel(props.req.id, { reason });
    else if (props.mode === 'invalidate') await requestsApi.invalidate(props.req.id, { reason });
    else if (props.mode === 'delete') {
      await requestsApi.remove(props.req.id);
      toast.push('Đã xóa đề xuất nháp.', 'success');
      emit('deleted');
      return;
    }
    toast.push('Đã thực hiện thao tác.', 'success');
    emit('done');
  } catch (e) {
    toast.push(e.message || 'Thao tác không thành công.', 'error');
  } finally {
    saving.value = false;
  }
}

async function submitTransfer() {
  if (!targetUser.value) { err.value = 'Vui lòng chọn người nhận.'; return; }
  saving.value = true;
  err.value = '';
  try {
    if (props.mode === 'forward') await requestsApi.forward(props.req.id, { user_id: targetUser.value, note: note.value.trim() });
    else await requestsApi.transferStep(props.req.id, { user_id: targetUser.value, note: note.value.trim() });
    toast.push('Đã chuyển người duyệt.', 'success');
    emit('done');
  } catch (e) {
    err.value = e.message || 'Không thực hiện được.';
  } finally {
    saving.value = false;
  }
}

async function submitAddApprovers() {
  if (!targetUsers.value.length) { err.value = 'Vui lòng chọn ít nhất một người.'; return; }
  saving.value = true;
  err.value = '';
  try {
    await requestsApi.addApprovers(props.req.id, { user_ids: targetUsers.value, note: note.value.trim() });
    toast.push('Đã bổ sung người duyệt.', 'success');
    emit('done');
  } catch (e) {
    err.value = e.message || 'Không bổ sung được người duyệt.';
  } finally {
    saving.value = false;
  }
}

async function submitFollowers() {
  saving.value = true;
  try {
    await requestsApi.setFollowers(props.req.id, targetUsers.value);
    toast.push('Đã cập nhật người theo dõi.', 'success');
    emit('done');
  } catch (e) {
    toast.push(e.message || 'Không cập nhật được.', 'error');
  } finally {
    saving.value = false;
  }
}

async function submitLabels() {
  saving.value = true;
  try {
    await requestsApi.setLabels(props.req.id, selectedLabels.value);
    toast.push('Đã cập nhật nhãn.', 'success');
    emit('done');
  } catch (e) {
    toast.push(e.message || 'Không cập nhật được nhãn.', 'error');
  } finally {
    saving.value = false;
  }
}

async function loadConvertPreview(tid) {
  convertPreview.value = null;
  for (const k of Object.keys(convertMapping)) delete convertMapping[k];
  if (!tid) return;
  try {
    const res = await requestsApi.convertPreview(props.req.id, tid);
    convertPreview.value = res;
    Object.assign(convertMapping, res?.mapping || {});
  } catch (e) {
    err.value = e.message || 'Không xem trước được việc chuyển loại.';
  }
}

async function submitConvert() {
  saving.value = true;
  err.value = '';
  try {
    const res = await requestsApi.convert(props.req.id, {
      type_id: convertTypeId.value,
      title: convertTitle.value,
      mapping: { ...convertMapping }
    });
    toast.push('Đã chuyển loại đề xuất.', 'success');
    if (res?.id && res.id !== props.req.id) emit('navigate', res.id);
    else emit('done');
  } catch (e) {
    err.value = e.message || 'Không chuyển loại được.';
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.am-sub { font-size: 13px; font-weight: 600; margin-bottom: 8px; color: var(--ink-soft); }
.am-req { color: var(--danger); }
.am-err { color: var(--danger); font-size: 12.5px; margin-top: 8px; }
.am-labels { display: flex; flex-direction: column; gap: 8px; }
.am-lbl-chip { padding: 2px 8px; border-radius: var(--r-pill); border: 1px solid; font-size: 12.5px; font-weight: 600; }
.am-map-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; align-items: center; margin-bottom: 8px; }
.am-map-k { font-size: 12.5px; font-weight: 600; }
</style>

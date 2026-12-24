<template>
  <!-- Nhãn -->
  <BaseModal :open="kind === 'tags'" title="Gắn nhãn phiếu" width="460px" @close="$emit('close')">
    <NDynamicTags v-model:value="tags" :max="10" />
    <template #footer><BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton><BaseButton :loading="saving" @click="saveTags">Lưu nhãn</BaseButton></template>
  </BaseModal>

  <!-- Theo dõi -->
  <BaseModal :open="kind === 'followers'" title="Người theo dõi phiếu" width="480px" @close="$emit('close')">
    <UserSelect v-model="followers" multiple />
    <template #footer><BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton><BaseButton :loading="saving" @click="saveFollowers">Lưu</BaseButton></template>
  </BaseModal>

  <!-- Liên kết đề xuất -->
  <BaseModal :open="kind === 'link'" title="Liên kết đề xuất" width="500px" @close="$emit('close')">
    <div class="field-group"><label>Đề xuất *</label><NSelect v-model:value="link.request_id" filterable remote :options="reqOptions" placeholder="Gõ để tìm đề xuất" @search="searchReq" /></div>
    <div class="field-group"><label>Ghi chú</label><NInput v-model:value="link.note" :maxlength="500" /></div>
    <template #footer><BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton><BaseButton :loading="saving" @click="saveLink">Liên kết</BaseButton></template>
  </BaseModal>

  <!-- Giao việc -->
  <BaseModal :open="kind === 'task'" title="Giao việc từ phiếu" width="500px" @close="$emit('close')">
    <div class="field-group"><label>Tên công việc *</label><NInput v-model:value="task.title" :maxlength="500" /></div>
    <div class="field-group"><label>Người chủ trì *</label><UserSelect v-model="task.assignee_id" /></div>
    <div class="field-group"><label>Hạn hoàn thành</label><NDatePicker v-model:formatted-value="task.due_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
    <div class="field-group"><label>Mô tả</label><NInput v-model:value="task.description" type="textarea" /></div>
    <template #footer><BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton><BaseButton :loading="saving" @click="saveTask">Giao việc</BaseButton></template>
  </BaseModal>

  <!-- Trình ký -->
  <BaseModal :open="kind === 'esign'" title="Trình ký điện tử" width="620px" @close="$emit('close')">
    <div class="field-group">
      <label>Tệp PDF đã khóa *</label>
      <NSelect v-model:value="es.file_id" :options="pdfOptions" placeholder="Chọn tệp" />
      <div v-if="!pdfOptions.length" class="faint">Hãy đính kèm tệp PDF và khóa tệp trước khi trình ký.</div>
    </div>
    <div class="field-group"><label>Tiêu đề hồ sơ ký</label><NInput v-model:value="es.title" :maxlength="300" placeholder="Để trống: mã và tiêu đề phiếu" /></div>
    <div class="field-group">
      <label>Người ký / xác nhận (theo thứ tự) *</label>
      <div v-for="(s, i) in es.signers" :key="i" class="wx-row">
        <UserSelect v-model="s.user_id" style="flex: 1" />
        <NSelect v-model:value="s.role" :options="ROLES" style="width: 140px" />
        <BaseButton variant="ghost" size="sm" aria-label="Bỏ người ký" @click="es.signers.splice(i, 1)"><AppIcon name="x" :size="13" /></BaseButton>
      </div>
      <BaseButton variant="secondary" size="sm" @click="es.signers.push({ user_id: null, role: 'sign' })">Thêm người</BaseButton>
    </div>
    <div class="field-group"><NCheckbox v-model:checked="es.parallel">Ký song song (không theo thứ tự)</NCheckbox></div>
    <template #footer><BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton><BaseButton :loading="saving" @click="saveEsign">Trình ký</BaseButton></template>
  </BaseModal>

  <!-- Ký (và chuyển bước) -->
  <BaseModal :open="kind === 'sign'" :title="`Ký hồ sơ ${doc?.code || ''}`" width="500px" @close="$emit('close')">
    <p class="faint">Xem tệp trước khi ký tại <RouterLink to="/esign">phân hệ Ký điện tử</RouterLink>. Chữ ký dùng mẫu mặc định của bạn.</p>
    <div class="field-group"><label>Mật khẩu đăng nhập *</label><NInput v-model:value="sign.password" type="password" :input-props="{ autocomplete: 'current-password' }" /></div>
    <div class="field-group"><label>Ghi chú</label><NInput v-model:value="sign.note" :maxlength="1000" /></div>
    <template v-if="job?.perm?.handle && job?.next_step">
      <div class="field-group"><NCheckbox v-model:checked="sign.forward">Ký xong chuyển sang bước “{{ job.next_step.name }}”</NCheckbox></div>
      <div v-if="sign.forward" class="field-group"><label>Người xử lý bước kế</label><UserSelect v-model="sign.assignee_id" /></div>
    </template>
    <template #footer><BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton><BaseButton :loading="saving" @click="saveSign">Ký</BaseButton></template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { NCheckbox, NDatePicker, NDynamicTags, NInput, NSelect } from 'naive-ui';
import { workflowApi } from '@/api/workflow';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import UserSelect from '@/components/shared/UserSelect.vue';

const ROLES = [{ value: 'sign', label: 'Ký' }, { value: 'initial', label: 'Ký nháy' }, { value: 'approve', label: 'Xác nhận' }];

const props = defineProps({
  kind: { type: String, default: '' },
  job: { type: Object, default: null },
  files: { type: Array, default: () => [] },
  doc: { type: Object, default: null }
});
const emit = defineEmits(['close', 'done']);
const toast = useToastStore();
const saving = ref(false);
const tags = ref([]);
const followers = ref([]);
const reqs = ref([]);
const link = reactive({ request_id: null, note: '' });
const task = reactive({ title: '', assignee_id: null, due_date: null, description: '' });
const es = reactive({ file_id: null, title: '', signers: [], parallel: false });
const sign = reactive({ password: '', note: '', forward: false, assignee_id: null });

const reqOptions = computed(() => reqs.value.map((r) => ({ label: `${r.counter_label || r.code || `#${r.id}`} · ${r.title}`, value: r.id })));
const pdfOptions = computed(() => {
  const locked = new Set((props.job?.locked_files || []).map((l) => l.file_id));
  return props.files.filter((f) => locked.has(f.id) && /\.pdf$/i.test(f.original_name)).map((f) => ({ value: f.id, label: f.original_name }));
});

watch(() => props.kind, (k) => {
  const j = props.job;
  if (k === 'tags') tags.value = [...(j?.tags || [])];
  if (k === 'followers') followers.value = [...(j?.followers || [])];
  if (k === 'link') { Object.assign(link, { request_id: null, note: '' }); searchReq(''); }
  if (k === 'task') Object.assign(task, { title: j?.title || '', assignee_id: null, due_date: null, description: '' });
  if (k === 'esign') Object.assign(es, { file_id: null, title: '', signers: [{ user_id: null, role: 'sign' }], parallel: false });
  if (k === 'sign') Object.assign(sign, { password: '', note: '', forward: false, assignee_id: j?.next_step?.default_assignee_id || null });
});

async function searchReq(q) {
  try { const r = await workflowApi.requests(q); reqs.value = Array.isArray(r) ? r : []; } catch { reqs.value = []; }
}

async function run(fn, message) {
  saving.value = true;
  try {
    await fn();
    toast.push(message, 'ok');
    emit('done');
  } catch (e) {
    toast.push(e.message, 'danger', 6000);
    // Ký thành công nhưng chuyển bước lỗi: tải lại để thấy trạng thái thật.
    if (props.kind === 'sign') emit('done');
  } finally {
    saving.value = false;
  }
}

const saveTags = () => run(() => workflowApi.setTags(props.job.id, tags.value), 'Đã lưu nhãn');
const saveFollowers = () => run(() => workflowApi.followers(props.job.id, followers.value), 'Đã cập nhật người theo dõi');
function saveLink() {
  if (!link.request_id) return toast.push('Chọn đề xuất', 'warn');
  return run(() => workflowApi.linkRequest(props.job.id, { request_id: link.request_id, note: link.note || undefined }), 'Đã liên kết');
}
function saveTask() {
  if (!task.title.trim() || !task.assignee_id) return toast.push('Nhập tên việc và người chủ trì', 'warn');
  return run(() => workflowApi.createTask(props.job.id, { title: task.title.trim(), assignee_id: task.assignee_id, due_date: task.due_date || undefined, description: task.description || undefined }), 'Đã giao việc');
}
function saveEsign() {
  const signers = es.signers.filter((s) => s.user_id);
  if (!es.file_id || !signers.length) return toast.push('Chọn tệp và người ký', 'warn');
  return run(() => workflowApi.esign(props.job.id, { file_id: es.file_id, title: es.title.trim() || undefined, signers, sign_order: es.parallel ? 'parallel' : 'sequential' }), 'Đã trình ký');
}
function saveSign() {
  if (!sign.password) return toast.push('Nhập mật khẩu để xác thực', 'warn');
  const body = { esign_doc_id: props.doc.id, password: sign.password, note: sign.note || undefined, forward: sign.forward, assignee_id: sign.forward ? sign.assignee_id || undefined : undefined };
  sign.password = '';
  return run(() => workflowApi.signForward(props.job.id, body), 'Đã ký hồ sơ');
}
</script>

<style scoped>
.wx-row { display: flex; gap: 6px; margin-bottom: 6px; align-items: center; }
</style>

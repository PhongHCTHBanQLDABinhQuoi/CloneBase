<template>
  <BaseModal open :title="unsaved ? 'Chạy thử luật đang soạn' : `Chạy thử: ${rule.name}`" width="820px" @close="$emit('close')">
    <p class="faint">Sửa dữ liệu sự kiện mẫu (JSON) rồi bấm "Đánh giá" để xem điều kiện có khớp và nội dung sau khi thay biến. "Đánh giá" không thực hiện hành động.</p>
    <NInput v-model:value="json" type="textarea" :autosize="{ minRows: 6, maxRows: 14 }" :loading="sampling" :input-props="{ spellcheck: false, 'aria-label': 'Dữ liệu sự kiện mẫu' }" class="au-json" />
    <p v-if="errorMsg" class="au-err" role="alert">{{ errorMsg }}</p>

    <template v-if="result">
      <div class="au-line">
        <StatusChip :tone="result.matched ? 'done' : 'review'">{{ result.matched ? 'Điều kiện KHỚP: luật sẽ chạy' : 'Điều kiện KHÔNG khớp: luật không chạy' }}</StatusChip>
        <span class="faint">Chạy dưới danh nghĩa {{ result.run_as }}</span>
      </div>
      <p class="au-small">Đối tượng đọc lại: {{ OBJ[result.object?.status] || result.object?.status }}<template v-if="result.object?.label"> ({{ result.object.label }})</template></p>

      <div v-if="result.conditions?.length" class="table-wrap">
        <table class="au-table">
          <thead><tr><th>Điều kiện</th><th>Giá trị thực tế</th><th>Kết quả</th></tr></thead>
          <tbody>
            <tr v-for="c in result.conditions" :key="`${c.group}-${c.item}`">
              <td>Nhóm {{ c.group + 1 }}: {{ c.source === 'object' ? 'đối tượng.' : '' }}{{ c.field }} {{ meta.ops[c.op] }} {{ c.value }}</td>
              <td>{{ c.actual }}</td>
              <td><StatusChip :tone="c.ok ? 'done' : 'todo'">{{ c.ok ? 'Đúng' : 'Sai' }}</StatusChip></td>
            </tr>
          </tbody>
        </table>
      </div>

      <h4>Xem trước hành động</h4>
      <div v-for="(p, i) in result.preview" :key="i" class="au-box">
        <b>{{ p.label }}</b>
        <div v-if="p.title">Tiêu đề: {{ p.title }}</div>
        <div v-if="p.assignee">Người chủ trì: {{ p.assignee }}</div>
        <div v-if="p.recipients">Người nhận: {{ p.recipients.join(', ') || '(không xác định)' }}</div>
        <div v-if="p.body" class="au-pre">Nội dung: {{ p.body }}</div>
        <div v-if="p.values">Giá trị: {{ p.values.join(' | ') }}</div>
        <div v-if="p.url">Địa chỉ: {{ p.url }}</div>
        <div v-if="p.data">Dữ liệu: {{ JSON.stringify(p.data) }}</div>
      </div>

      <div v-if="result.run" class="au-line">
        <StatusChip :tone="runStatus(result.run.status).tone">{{ runStatus(result.run.status).label }}</StatusChip>
        <BaseButton variant="secondary" size="sm" @click="$emit('open-run', result.run.runId)">Xem lần chạy #{{ result.run.runId }}</BaseButton>
        <span v-if="result.run.reason" class="au-err">{{ result.run.reason }}</span>
      </div>
    </template>

    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
      <BaseButton v-if="!unsaved" variant="warn" :disabled="busy" @click="askExec">Chạy thật với dữ liệu này</BaseButton>
      <BaseButton :loading="busy" :disabled="sampling" @click="evaluate(false)">Đánh giá</BaseButton>
    </template>
  </BaseModal>

  <ConfirmModal
    :open="confirm"
    title="Chạy thật luật"
    message="Các hành động (giao việc, gửi thông báo, webhook…) sẽ được thực hiện và ghi nhật ký. Lưu ý: chạy thật KHÔNG xét điều kiện của luật."
    ok-text="Chạy thật"
    :loading="busy"
    @close="confirm = false"
    @confirm="evaluate(true)"
  />
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { NInput } from 'naive-ui';
import { automationApi } from '@/api/automation';
import { useToastStore } from '@/stores/toast';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { runStatus } from './meta';

const props = defineProps({
  meta: { type: Object, required: true },
  rule: { type: Object, required: true },
  unsaved: { type: Object, default: null }
});
const emit = defineEmits(['close', 'ran', 'open-run']);
const toast = useToastStore();

const OBJ = { ok: 'đọc được', none: 'sự kiện không có đối tượng đọc lại', missing: 'không tìm thấy', denied: 'người chạy luật không có quyền xem (luật sẽ bị bỏ qua)' };
const json = ref('');
const sampling = ref(true);
const busy = ref(false);
const confirm = ref(false);
const result = ref(null);
const errorMsg = ref('');

function payload() {
  try {
    return JSON.parse(json.value || '{}');
  } catch {
    errorMsg.value = 'Dữ liệu JSON không hợp lệ';
    return null;
  }
}
function askExec() {
  errorMsg.value = '';
  if (payload()) confirm.value = true;
}
async function evaluate(execute) {
  errorMsg.value = '';
  const p = payload();
  if (!p) return;
  busy.value = true;
  try {
    result.value = props.unsaved ? await automationApi.testUnsaved(props.unsaved, p) : await automationApi.testRule(props.rule.id, p, execute);
    if (execute) {
      toast.push('Đã chạy luật, xem kết quả bên dưới', 'ok');
      emit('ran');
    }
  } catch (e) {
    errorMsg.value = e.message;
  } finally {
    busy.value = false;
    confirm.value = false;
  }
}

onMounted(async () => {
  const event = props.unsaved?.event || props.rule.event;
  try {
    json.value = JSON.stringify(await automationApi.sample(event), null, 2);
  } catch (e) {
    json.value = '{}';
    errorMsg.value = e.message;
  } finally {
    sampling.value = false;
  }
});
</script>

<style scoped>
.au-json { font-family: var(--mono); font-size: 12px; }
.au-err { color: var(--danger); font-size: 13px; }
.au-line { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 12px; }
.au-small { font-size: 13px; }
h4 { margin: 14px 0 8px; font-size: 14px; }
.au-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.au-table th, .au-table td { border-bottom: 1px solid var(--border); padding: 6px 8px; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
.au-box { border: 1px solid var(--border); border-radius: var(--r); padding: 10px 12px; margin-bottom: 8px; font-size: 13px; overflow-wrap: anywhere; }
.au-pre { white-space: pre-wrap; }
</style>

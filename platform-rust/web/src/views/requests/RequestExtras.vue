<template>
  <section v-if="visible" class="rx no-print" aria-label="Phối hợp duyệt">
    <p v-if="req.perm?.need_sign" class="rx-need" role="alert">
      Bước này yêu cầu ký điện tử. Hãy trình ký tệp đã khóa ở khối “Ký điện tử” rồi dùng “Ký và chấp thuận”.
    </p>

    <div v-if="req.perm?.remind || req.perm?.consult" class="rx-acts">
      <BaseButton v-if="req.perm?.remind" variant="secondary" size="sm" :loading="busy === 'remind'" @click="remind">Nhắc duyệt</BaseButton>
      <BaseButton v-if="req.perm?.consult" variant="secondary" size="sm" @click="open('consult')">Xin ý kiến</BaseButton>
      <BaseButton v-if="req.perm?.consult" variant="secondary" size="sm" @click="open('insert')">Chèn người duyệt</BaseButton>
    </div>

    <ul v-if="(req.consults || []).length" class="rx-list">
      <li v-for="c in req.consults" :key="c.id">
        <div><b>{{ c.asker_name }}</b> hỏi <b>{{ c.user_name }}</b>: <span class="rx-pre">{{ c.question }}</span></div>
        <div v-if="c.answered_at" class="rx-answer">
          <span class="rx-pre">{{ c.answer }}</span>
          <span class="faint tabular"> · {{ fmtDateTime(c.answered_at) }}</span>
        </div>
        <template v-else-if="c.user_id === me">
          <NInput v-model:value="answers[c.id]" type="textarea" :rows="2" :maxlength="4000" placeholder="Ý kiến của bạn (không phải phê duyệt)" />
          <BaseButton size="sm" :loading="busy === `answer-${c.id}`" @click="answer(c)">Gửi ý kiến</BaseButton>
        </template>
        <div v-else class="faint">Chưa trả lời</div>
      </li>
    </ul>

    <p v-if="(req.followers_seen || []).length" class="faint">
      Người theo dõi đã xem: {{ req.followers_seen.map((f) => dir.user(f.user_id)?.full_name || `#${f.user_id}`).join(', ') }}
    </p>

    <BaseModal :open="!!mode" :title="mode === 'consult' ? 'Xin ý kiến (không quyết định)' : 'Chèn người duyệt'" width="520px" @close="mode = ''">
      <div class="field-group">
        <label>{{ mode === 'consult' ? 'Người được hỏi' : 'Người duyệt thêm' }}</label>
        <UserSelect v-if="mode === 'consult'" v-model="form.user_ids" multiple />
        <UserSelect v-else v-model="form.user_id" />
      </div>
      <div v-if="mode === 'insert'" class="field-group">
        <label>Vị trí</label>
        <NSelect v-model:value="form.position" :options="positions" />
      </div>
      <div class="field-group">
        <label>{{ mode === 'consult' ? 'Nội dung cần hỏi' : 'Ghi chú' }}</label>
        <NInput v-model:value="form.text" type="textarea" :rows="3" :maxlength="2000" />
      </div>
      <div v-if="error" class="error-banner" role="alert">{{ error }}</div>
      <template #footer>
        <BaseButton variant="ghost" @click="mode = ''">Hủy</BaseButton>
        <BaseButton :loading="busy === 'modal'" @click="submit">Xác nhận</BaseButton>
      </template>
    </BaseModal>
  </section>
</template>

<script setup>
import { computed, reactive, ref } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import { requestsApi } from '@/api/requests';
import { useAuthStore } from '@/stores/auth';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { fmtDateTime } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';

const props = defineProps({ req: { type: Object, required: true } });
const emit = defineEmits(['reload']);
const toast = useToastStore();
const dir = useDirectoryStore();
const auth = useAuthStore();
const me = computed(() => auth.user?.id);

const busy = ref('');
const mode = ref('');
const error = ref('');
const answers = reactive({});
const form = reactive({ user_ids: [], user_id: null, position: 'after', text: '' });
const positions = [
  { value: 'before', label: 'Trước tôi — người này duyệt xong mới đến tôi' },
  { value: 'after', label: 'Sau tôi — duyệt tiếp sau bước hiện tại' }
];
const visible = computed(() => {
  const r = props.req;
  return r.perm?.need_sign || r.perm?.remind || r.perm?.consult || r.consults?.length || r.followers_seen?.length;
});

function open(kind) {
  Object.assign(form, { user_ids: [], user_id: null, position: 'after', text: '' });
  error.value = '';
  mode.value = kind;
}

async function run(key, fn, done) {
  busy.value = key;
  error.value = '';
  try {
    await fn();
    toast.push(done, 'ok');
    mode.value = '';
    emit('reload');
  } catch (e) {
    if (mode.value) error.value = e.message;
    else toast.push(e.message || 'Không thực hiện được.', 'danger');
  } finally {
    busy.value = '';
  }
}

const remind = () => run('remind', () => requestsApi.remind(props.req.id), 'Đã nhắc người duyệt.');

function answer(c) {
  const text = (answers[c.id] || '').trim();
  if (!text) return toast.push('Vui lòng nhập ý kiến.', 'danger');
  run(`answer-${c.id}`, () => requestsApi.answerConsult(props.req.id, c.id, { answer: text }), 'Đã gửi ý kiến.');
}

function submit() {
  if (mode.value === 'consult') {
    if (!form.user_ids.length || !form.text.trim()) error.value = 'Chọn người được hỏi và nhập nội dung.';
    else run('modal', () => requestsApi.consult(props.req.id, { user_ids: form.user_ids, question: form.text.trim() }), 'Đã gửi câu hỏi.');
  } else if (!form.user_id) error.value = 'Chọn người duyệt cần chèn.';
  else run('modal', () => requestsApi.insertStep(props.req.id, { user_id: form.user_id, position: form.position, note: form.text.trim() }), 'Đã chèn bước duyệt.');
}
</script>

<style scoped>
.rx { display: flex; flex-direction: column; gap: 10px; margin-bottom: 14px; }
.rx-acts { display: flex; gap: 8px; flex-wrap: wrap; }
.rx-need { margin: 0; padding: 10px 14px; border-radius: var(--r-sm); background: var(--warn-soft); border-left: 3px solid var(--warn); font-size: 13px; }
.rx-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.rx-list li { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface); font-size: 13px; }
.rx-answer { padding-left: 10px; border-left: 2px solid var(--accent); }
.rx-pre { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>

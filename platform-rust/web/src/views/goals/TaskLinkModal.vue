<template>
  <BaseModal :open="open" :title="`Công việc cho: ${kr?.title || ''}`" width="680px" @close="close">
    <SubNav v-if="canCreate" v-model="mode" :tabs="[{ key: 'link', label: 'Liên kết việc có sẵn' }, { key: 'new', label: 'Giao việc mới' }]" />

    <template v-if="mode === 'link'">
      <div class="tl-filter">
        <NInput v-model:value="q" clearable placeholder="Tìm công việc theo tên…" @update:value="debounced" />
        <NSelect v-model:value="status" :options="[{ value: 'open', label: 'Đang mở' }, { value: 'any', label: 'Tất cả trạng thái' }]" @update:value="load" />
      </div>
      <StateView :state="state" :message="error" title="" icon="tasks" @retry="load">
        <div class="tl-list">
          <div v-for="t in rows" :key="t.id" class="tl-row">
            <div class="tl-main">
              <div class="tl-title">{{ t.title }}</div>
              <div class="faint">{{ [t.code, t.assignee_name, t.project_name, t.due_date ? `hạn ${fmtDate(t.due_date)}` : ''].filter(Boolean).join(', ') }}</div>
            </div>
            <StatusChip :tone="statusMeta(TASK_STATUS, t.status).tone">{{ statusMeta(TASK_STATUS, t.status).label }}</StatusChip>
            <BaseButton size="sm" variant="secondary" :disabled="linked.has(t.id)" :loading="linking === t.id" @click="link(t.id)">
              {{ linked.has(t.id) ? 'Đã liên kết' : 'Liên kết' }}
            </BaseButton>
          </div>
        </div>
      </StateView>
    </template>

    <div v-else class="tl-form">
      <label>Tên công việc *<NInput v-model:value="form.title" :maxlength="500" /></label>
      <label>Người chủ trì *<UserSelect v-model="form.assignee_id" /></label>
      <label>Hạn hoàn thành
        <NDatePicker v-model:formatted-value="form.due_date" type="datetime" value-format="yyyy-MM-dd HH:mm:ss" format="dd/MM/yyyy HH:mm" clearable />
      </label>
      <label>Mô tả<NInput v-model:value="form.description" type="textarea" :autosize="{ minRows: 2, maxRows: 5 }" /></label>
      <p v-if="formError" class="tl-err" role="alert">{{ formError }}</p>
      <div><BaseButton :loading="creating" @click="createAndLink">Giao việc và liên kết</BaseButton></div>
    </div>

    <template #footer>
      <BaseButton variant="secondary" @click="close">Xong</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { NDatePicker, NInput, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { goalsApi } from '@/api/goals';
import { useToastStore } from '@/stores/toast';
import { fmtDate } from '@/utils/format';
import { statusMeta, TASK_STATUS } from '@/utils/status';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import UserSelect from '@/components/shared/UserSelect.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  goalId: { type: Number, required: true },
  kr: { type: Object, default: null },
  canCreate: { type: Boolean, default: false }
});
const emit = defineEmits(['close', 'changed']);

const toast = useToastStore();
const mode = ref('link');
const q = ref('');
const status = ref('open');
const rows = ref([]);
const loading = ref(false);
const error = ref('');
const linking = ref(null);
const linked = ref(new Set());
const creating = ref(false);
const formError = ref('');
const form = reactive({ title: '', assignee_id: null, due_date: null, description: '' });
let dirty = false;
let timer = null;
let seq = 0;

const state = computed(() => (loading.value ? 'loading' : error.value ? 'error' : rows.value.length ? 'ready' : 'empty'));

async function load() {
  const mine = ++seq;
  loading.value = true;
  error.value = '';
  try {
    const res = await api.get('/api/tasks', {
      query: { q: q.value.trim(), status: status.value === 'open' ? 'open' : '', include_sub: '1', limit: 60, sort: 'created' }
    });
    if (mine === seq) rows.value = Array.isArray(res) ? res : res?.items || res?.rows || [];
  } catch (e) {
    if (mine === seq) error.value = e.message;
  } finally {
    if (mine === seq) loading.value = false;
  }
}
function debounced() {
  clearTimeout(timer);
  timer = setTimeout(load, 300);
}
onBeforeUnmount(() => clearTimeout(timer));

watch(() => props.open, (v) => {
  if (!v) return;
  dirty = false;
  mode.value = 'link';
  q.value = '';
  formError.value = '';
  linked.value = new Set((props.kr?.tasks || []).map((t) => t.id));
  Object.assign(form, { title: '', assignee_id: props.kr?.owner_id ?? null, due_date: null, description: '' });
  load();
}, { immediate: true });

async function link(taskId) {
  linking.value = taskId;
  try {
    await goalsApi.linkTask(props.kr.id, taskId);
    linked.value = new Set([...linked.value, taskId]);
    dirty = true;
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    linking.value = null;
  }
}

async function createAndLink() {
  if (creating.value) return;
  formError.value = '';
  if (!form.title.trim() || !form.assignee_id) return void (formError.value = 'Vui lòng nhập tên công việc và người chủ trì.');
  creating.value = true;
  try {
    const res = await api.post('/api/tasks', {
      title: form.title.trim(),
      assignee_id: form.assignee_id,
      due_date: form.due_date || undefined,
      description: form.description.trim() || undefined,
      source_type: 'goal',
      source_id: props.goalId
    });
    Object.assign(form, { title: '', due_date: null, description: '' });
    try {
      await goalsApi.linkTask(props.kr.id, res.id);
      dirty = true;
      toast.push('Đã giao việc và liên kết với kết quả then chốt', 'ok');
      close();
    } catch (e) {
      formError.value = `Đã tạo công việc ${res.code || `#${res.id}`} nhưng chưa liên kết được: ${e.message}`;
    }
  } catch (e) {
    formError.value = e.message;
  } finally {
    creating.value = false;
  }
}

function close() {
  if (dirty) emit('changed');
  dirty = false;
  emit('close');
}
</script>

<style scoped>
.tl-filter { display: grid; grid-template-columns: minmax(0, 1fr) 190px; gap: 8px; margin: 10px 0; }
.tl-list { max-height: 46vh; overflow: auto; }
.tl-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 9px 0; border-bottom: 1px solid var(--border); }
.tl-main { flex: 1 1 260px; min-width: 0; }
.tl-title { font-weight: 600; }
.tl-form { display: flex; flex-direction: column; gap: 10px; margin-top: 10px; }
.tl-form label { display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; font-weight: 600; color: var(--ink-soft); }
.tl-err { color: var(--danger); font-size: 13px; }
@media (max-width: 560px) { .tl-filter { grid-template-columns: 1fr; } }
</style>

<template>
  <div>
    <div v-if="!table.public_forms_enabled" class="note">Quản trị hệ thống đang tắt biểu mẫu công khai: đường dẫn chưa nhận phản hồi.</div>
    <div v-else-if="!meta.secure" class="note">Máy chủ đang chạy không có HTTPS; không nên nhận dữ liệu người dân qua Internet.</div>
    <div class="bar">
      <span class="faint">{{ table.perm.forms ? '' : 'Bạn chưa được cấp quyền tạo hoặc sửa biểu mẫu công khai.' }}</span>
      <BaseButton v-if="table.perm.forms" size="sm" @click="edit(null)"><AppIcon name="plus" :size="14" /><span>Tạo biểu mẫu</span></BaseButton>
    </div>
    <StateView :state="loading ? 'loading' : error ? 'error' : forms.length ? 'ready' : 'empty'" icon="file" title="Chưa có biểu mẫu" :message="error" @retry="load">
      <div v-for="f in forms" :key="f.id" class="item">
        <div class="info">
          <b>{{ f.name }} <StatusChip :tone="f.enabled ? 'done' : 'review'">{{ f.enabled ? 'Đang mở' : 'Đã đóng' }}</StatusChip></b>
          <span class="faint">{{ f.fields.length }} trường · {{ f.submissions }} phản hồi<template v-if="f.last_submit_at"> · gần nhất {{ fmtDateTime(f.last_submit_at) }}</template></span>
          <a :href="f.url" target="_blank" rel="noopener">{{ fullUrl(f) }}</a>
        </div>
        <div class="acts">
          <BaseButton variant="secondary" size="sm" @click="copy(f)">Chép đường dẫn</BaseButton>
          <template v-if="table.perm.forms">
            <BaseButton variant="secondary" size="sm" :loading="toggling === f.id" @click="toggle(f)">{{ f.enabled ? 'Đóng' : 'Mở lại' }}</BaseButton>
            <BaseButton variant="secondary" size="sm" @click="edit(f)">Sửa</BaseButton>
            <BaseButton variant="ghost" size="sm" @click="ask('token', f)">Đổi đường dẫn</BaseButton>
          </template>
          <BaseButton v-if="table.perm.manage" variant="ghost" size="sm" aria-label="Xóa biểu mẫu" @click="ask('delete', f)"><AppIcon name="trash" :size="14" /></BaseButton>
        </div>
      </div>
    </StateView>

    <FormModal :open="modalOpen" :table="table" :item="editing" :public-types="meta.public_types || []" @close="modalOpen = false" @saved="onSaved" />
    <ConfirmModal
      :open="!!pending"
      :title="pending?.action === 'token' ? 'Đổi đường dẫn' : 'Xóa biểu mẫu'"
      :message="pending?.action === 'token' ? 'Đường dẫn cũ sẽ hết hiệu lực. Tiếp tục?' : `Xóa biểu mẫu “${pending?.form.name}”?`"
      :danger="pending?.action === 'delete'"
      :loading="acting"
      @close="pending = null"
      @confirm="run"
    />
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { tablesApi } from '@/api/tables';
import { useToastStore } from '@/stores/toast';
import { copyToClipboard, fmtDateTime } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import FormModal from './FormModal.vue';

const props = defineProps({ table: { type: Object, required: true }, meta: { type: Object, required: true } });
const emit = defineEmits(['changed']);
const toast = useToastStore();

const forms = ref([]);
const loading = ref(true);
const error = ref('');
const acting = ref(false);
const modalOpen = ref(false);
const editing = ref(null);
const pending = ref(null);

const fullUrl = (f) => `${window.location.origin}${f.url}`;

async function load() {
  loading.value = true;
  error.value = '';
  try {
    forms.value = await tablesApi.forms(props.table.id);
  } catch (e) {
    error.value = e.message;
  }
  loading.value = false;
}
function edit(f) {
  editing.value = f;
  modalOpen.value = true;
}
async function onSaved() {
  modalOpen.value = false;
  await load();
  emit('changed');
}
async function copy(f) {
  if (await copyToClipboard(fullUrl(f))) toast.push('Đã chép đường dẫn', 'ok');
  else toast.push('Không chép được, hãy chép thủ công', 'danger');
}
const toggling = ref(null);
async function toggle(f) {
  toggling.value = f.id;
  try {
    await tablesApi.updateForm(props.table.id, f.id, { enabled: !f.enabled });
    await load();
    emit('changed');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    toggling.value = null;
  }
}
const ask = (action, form) => { pending.value = { action, form }; };
async function run() {
  const { action, form } = pending.value;
  acting.value = true;
  try {
    if (action === 'token') await tablesApi.renewFormToken(props.table.id, form.id);
    else await tablesApi.deleteForm(props.table.id, form.id);
    pending.value = null;
    await load();
    emit('changed');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    acting.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.note { padding: 8px 12px; border: 1px solid var(--border); border-radius: 8px; margin-bottom: 10px; background: var(--accent-soft); font-size: 13px; }
.bar { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.item { display: flex; flex-wrap: wrap; gap: 10px; justify-content: space-between; align-items: center; padding: 12px 0; border-bottom: 1px solid var(--border); }
.info { display: flex; flex-direction: column; gap: 3px; min-width: 0; overflow-wrap: anywhere; font-size: 13.5px; }
.acts { display: flex; flex-wrap: wrap; gap: 6px; }
</style>

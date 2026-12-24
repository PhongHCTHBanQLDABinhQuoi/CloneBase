<template>
  <div class="mt-stack">
    <h4 class="mt-h">Ghi chú riêng (chỉ mình tôi xem)</h4>
    <NInput v-model:value="mine" type="textarea" :autosize="{ minRows: 3, maxRows: 10 }" maxlength="50000" />
    <div class="mt-row">
      <BaseButton size="sm" :loading="busy" :disabled="mine === (m.my_note?.body || '')" @click="saveMine">Lưu ghi chú riêng</BaseButton>
      <span v-if="m.my_note?.updated_at" class="faint">Lưu lúc {{ fmtDateTime(m.my_note.updated_at) }}</span>
    </div>

    <h4 class="mt-h">Ghi chú chung</h4>
    <p v-if="!m.shared_notes?.length" class="faint">Chưa có ghi chú chung.</p>
    <div v-for="n in m.shared_notes || []" :key="n.id" class="mt-card">
      <div class="mt-between">
        <span><strong>{{ n.user_name }}</strong> <span class="faint">{{ fmtDateTime(n.updated_at || n.created_at) }}</span></span>
        <div v-if="n.can_edit && editId !== n.id" class="mt-row">
          <button type="button" class="mt-link" @click="editId = n.id; editBody = n.body">Sửa</button>
          <button type="button" class="mt-link" @click="remove(n)">Xóa</button>
        </div>
      </div>
      <div v-if="editId === n.id" class="mt-stack">
        <NInput v-model:value="editBody" type="textarea" :rows="3" maxlength="20000" />
        <div class="mt-row">
          <BaseButton size="sm" :loading="busy" :disabled="!editBody.trim()" @click="saveNote">Lưu</BaseButton>
          <BaseButton variant="ghost" size="sm" @click="editId = null">Bỏ</BaseButton>
        </div>
      </div>
      <div v-else class="mt-pre">{{ n.body }}</div>
    </div>
    <template v-if="m.perm.notes_shared">
      <NInput v-model:value="draft" type="textarea" :rows="3" maxlength="20000" placeholder="Thêm ghi chú chung..." />
      <div class="mt-row"><BaseButton size="sm" :loading="busy" :disabled="!draft.trim()" @click="add">Thêm</BaseButton></div>
    </template>
    <ConfirmModal v-bind="confirm.bind.value" @close="confirm.close" @confirm="confirm.confirm" />
  </div>
</template>

<script setup>
import { ref, watch } from 'vue';
import { NInput } from 'naive-ui';
import { meetingsApi } from '@/api/meetings';
import { fmtDateTime } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { useAct, useConfirm } from '../util';

const props = defineProps({ m: { type: Object, required: true } });
const emit = defineEmits(['reload']);
const { busy, run } = useAct();
const confirm = useConfirm();

const mine = ref('');
const draft = ref('');
const editId = ref(null);
const editBody = ref('');
watch(() => props.m.my_note?.body, (v) => { mine.value = v || ''; }, { immediate: true });

async function act(fn, msg) {
  const ok = await run(fn, msg);
  if (ok) emit('reload');
  return ok;
}
function saveMine() { act(() => meetingsApi.saveMyNote(props.m.id, mine.value), 'Đã lưu ghi chú'); }
async function add() {
  if (await act(() => meetingsApi.addNote(props.m.id, draft.value.trim()), 'Đã thêm ghi chú')) draft.value = '';
}
async function saveNote() {
  if (await act(() => meetingsApi.updateNote(editId.value, editBody.value.trim()), 'Đã lưu')) editId.value = null;
}
function remove(n) {
  confirm.ask({ title: 'Xóa ghi chú', okText: 'Xóa', danger: true }, () => act(() => meetingsApi.deleteNote(n.id), 'Đã xóa'));
}
</script>

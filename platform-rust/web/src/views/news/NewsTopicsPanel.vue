<template>
  <section class="ntp">
    <button type="button" class="ntp-toggle" :aria-expanded="open" @click="open = !open">Chủ đề hỏi – đáp ({{ topics.length }})</button>
    <div v-if="open">
      <p v-if="!topics.length" class="faint">Chưa có chủ đề nào.</p>
      <ul>
        <li v-for="t in topics" :key="t.id">
          <div class="ntp-main">
            <button type="button" class="ntp-name" :aria-pressed="selected === t.id" @click="emit('select', selected === t.id ? null : t.id)">{{ t.name }}</button>
            <div v-if="t.description" class="faint">{{ t.description }}</div>
            <div class="faint">{{ t.question_count || 0 }} câu hỏi<template v-if="t.expert_ids?.length"> · Chuyên gia: {{ t.expert_ids.map((i) => dir.userName(i)).join(', ') }}</template></div>
          </div>
          <BaseButton variant="ghost" size="sm" @click="follow(t)">{{ t.following ? 'Bỏ theo dõi' : 'Theo dõi' }}</BaseButton>
          <template v-if="canManage">
            <BaseButton variant="ghost" size="sm" @click="edit(t)">Sửa</BaseButton>
            <BaseButton variant="ghost" size="sm" @click="deleting = t">Xóa</BaseButton>
          </template>
        </li>
      </ul>
      <BaseButton v-if="canManage" variant="secondary" size="sm" style="margin-top: 8px" @click="edit(null)">Thêm chủ đề</BaseButton>
    </div>

    <BaseModal :open="!!form" :title="form?.id ? 'Sửa chủ đề' : 'Thêm chủ đề'" width="480px" @close="form = null">
      <template v-if="form">
        <div class="field-group"><label>Tên chủ đề *</label><NInput v-model:value="form.name" :maxlength="150" /></div>
        <div class="field-group"><label>Mô tả</label><NInput v-model:value="form.description" type="textarea" :rows="2" :maxlength="1000" /></div>
        <div class="field-group"><label>Chuyên gia trả lời</label><UserSelect v-model="form.expert_ids" multiple /></div>
        <div class="field-group"><label>Thứ tự</label><NInputNumber v-model:value="form.sort_order" :min="0" :max="9999" style="width: 100%" /></div>
      </template>
      <template #footer>
        <BaseButton variant="ghost" @click="form = null">Hủy</BaseButton>
        <BaseButton variant="primary" :loading="saving" @click="save">Lưu</BaseButton>
      </template>
    </BaseModal>
    <ConfirmModal :open="!!deleting" title="Xóa chủ đề" :message="`Xóa chủ đề “${deleting?.name || ''}”? Câu hỏi đã đăng vẫn giữ.`" ok-text="Xóa" danger @close="deleting = null" @confirm="remove" />
  </section>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { NInput, NInputNumber } from 'naive-ui';
import { newsApi } from '@/api/news';
import { useToastStore } from '@/stores/toast';
import { useDirectoryStore } from '@/stores/directory';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';

defineProps({
  topics: { type: Array, default: () => [] },
  selected: { type: Number, default: null },
  canManage: { type: Boolean, default: false }
});
const emit = defineEmits(['select', 'changed']);
const toast = useToastStore();
const dir = useDirectoryStore();
const open = ref(false);
const form = ref(null);
const saving = ref(false);
const deleting = ref(null);

function edit(t) {
  form.value = t
    ? { id: t.id, name: t.name, description: t.description || '', expert_ids: [...(t.expert_ids || [])], sort_order: t.sort_order ?? 0 }
    : { id: null, name: '', description: '', expert_ids: [], sort_order: 0 };
}
async function follow(t) {
  try { await newsApi.followTopic(t.id, !t.following); emit('changed'); }
  catch (e) { toast.push(e.message, 'error'); }
}
async function save() {
  const { id, ...body } = form.value;
  if (!body.name.trim()) { toast.push('Vui lòng nhập tên chủ đề.', 'warning'); return; }
  saving.value = true;
  try {
    if (id) await newsApi.updateTopic(id, body);
    else await newsApi.createTopic(body);
    form.value = null;
    emit('changed');
  } catch (e) { toast.push(e.message, 'error'); }
  finally { saving.value = false; }
}
async function remove() {
  try { await newsApi.deleteTopic(deleting.value.id); emit('select', null); emit('changed'); }
  catch (e) { toast.push(e.message, 'error'); }
  finally { deleting.value = null; }
}
onMounted(() => dir.load());
</script>

<style scoped>
.ntp { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 10px 14px; margin-bottom: 12px; }
.ntp-toggle, .ntp-name { border: none; background: transparent; padding: 0; font-weight: 600; color: var(--accent-strong); cursor: pointer; }
.ntp-toggle { font-size: 13px; }
.ntp-name[aria-pressed='true'] { text-decoration: underline; }
.ntp ul { list-style: none; margin: 8px 0 0; padding: 0; }
.ntp li { display: flex; flex-wrap: wrap; gap: 6px; align-items: flex-start; padding: 8px 0; border-bottom: 1px solid var(--border); }
.ntp-main { flex: 1 1 180px; min-width: 0; overflow-wrap: anywhere; }
</style>

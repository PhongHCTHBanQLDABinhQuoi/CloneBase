<template>
  <BaseModal :open="true" title="Chuyên mục tri thức" width="560px" @close="emit('close')">
    <p v-if="!categories.length" class="faint">Chưa có chuyên mục nào.</p>
    <ul class="nkc">
      <li v-for="c in categories" :key="c.id">
        <div class="nkc-main">
          <b>{{ c.name }}</b> <span class="faint">· {{ c.article_count ?? c.count ?? 0 }} bài</span>
          <div v-if="c.description" class="faint">{{ c.description }}</div>
        </div>
        <BaseButton variant="ghost" size="sm" @click="edit(c)">Sửa</BaseButton>
        <BaseButton variant="ghost" size="sm" @click="deleting = c">Xóa</BaseButton>
      </li>
    </ul>
    <form class="nkc-form" @submit.prevent="save">
      <h4>{{ form.id ? 'Sửa chuyên mục' : 'Thêm chuyên mục' }}</h4>
      <div class="field-group"><label>Tên *</label><NInput v-model:value="form.name" :maxlength="150" /></div>
      <div class="field-group"><label>Mô tả</label><NInput v-model:value="form.description" :maxlength="1000" /></div>
      <div class="field-group"><label>Thứ tự</label><NInputNumber v-model:value="form.sort_order" :min="0" :max="9999" style="width: 100%" /></div>
      <div class="nkc-actions">
        <BaseButton type="submit" size="sm" variant="primary" :loading="saving">{{ form.id ? 'Lưu' : 'Thêm' }}</BaseButton>
        <BaseButton v-if="form.id" variant="ghost" size="sm" @click="reset">Hủy sửa</BaseButton>
      </div>
    </form>
    <ConfirmModal :open="!!deleting" title="Xóa chuyên mục" :message="`Xóa chuyên mục “${deleting?.name || ''}”?`" ok-text="Xóa" danger @close="deleting = null" @confirm="remove" />
  </BaseModal>
</template>

<script setup>
import { reactive, ref } from 'vue';
import { NInput, NInputNumber } from 'naive-ui';
import { newsApi } from '@/api/news';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';

defineProps({ categories: { type: Array, default: () => [] } });
const emit = defineEmits(['close', 'changed']);
const toast = useToastStore();
const empty = () => ({ id: null, name: '', description: '', sort_order: 0 });
const form = reactive(empty());
const saving = ref(false);
const deleting = ref(null);
const reset = () => Object.assign(form, empty());
const edit = (c) => Object.assign(form, { id: c.id, name: c.name, description: c.description || '', sort_order: c.sort_order ?? 0 });

async function save() {
  if (!form.name.trim()) { toast.push('Vui lòng nhập tên chuyên mục.', 'warning'); return; }
  const { id, ...body } = form;
  saving.value = true;
  try {
    if (id) await newsApi.kbUpdateCategory(id, body);
    else await newsApi.kbCreateCategory(body);
    reset();
    emit('changed');
  } catch (e) { toast.push(e.message, 'error'); }
  finally { saving.value = false; }
}
async function remove() {
  try { await newsApi.kbDeleteCategory(deleting.value.id); emit('changed'); }
  catch (e) { toast.push(e.message, 'error'); }
  finally { deleting.value = null; }
}
</script>

<style scoped>
.nkc { list-style: none; margin: 0; padding: 0; }
.nkc li { display: flex; gap: 8px; align-items: flex-start; padding: 8px 0; border-bottom: 1px solid var(--border); }
.nkc-main { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.nkc-form { margin-top: 14px; }
.nkc-form h4 { margin: 0 0 8px; }
.nkc-actions { display: flex; gap: 8px; }
</style>

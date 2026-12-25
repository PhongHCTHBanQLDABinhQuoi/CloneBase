<template>
  <section v-if="items.length || canManage" class="ql" aria-labelledby="ql-title">
    <header class="ql-head">
      <h3 id="ql-title">Lối tắt của cơ quan</h3>
      <BaseButton v-if="canManage" variant="secondary" size="sm" @click="openManage">Quản lý</BaseButton>
    </header>
    <p v-if="!items.length" class="ql-empty">Chưa có lối tắt nào.</p>
    <div v-else class="ql-list">
      <RouterLink v-for="l in items" :key="l.id" :to="l.url" class="ql-item">
        <AppIcon :name="l.icon" :size="15" /><span>{{ l.label }}</span>
      </RouterLink>
    </div>

    <BaseModal :open="open" title="Lối tắt của cơ quan" width="620px" @close="open = false">
      <form class="ql-form" @submit.prevent="submit">
        <label>Tên<input v-model.trim="form.label" maxlength="60" required /></label>
        <label>Đường dẫn nội bộ<input v-model.trim="form.url" maxlength="300" placeholder="/requests?new=1" required /></label>
        <label class="ql-sort">Thứ tự<input v-model.number="form.sort_order" type="number" min="0" max="9999" /></label>
        <BaseButton type="submit" variant="primary" size="sm" :loading="saving">{{ editing ? 'Lưu' : 'Thêm' }}</BaseButton>
        <BaseButton v-if="editing" variant="secondary" size="sm" @click="reset">Hủy sửa</BaseButton>
      </form>
      <p v-if="error" class="ql-err" role="alert">{{ error }}</p>
      <ul class="ql-rows">
        <li v-for="l in items" :key="l.id">
          <span><b>{{ l.label }}</b><small>{{ l.url }}</small></span>
          <BaseButton variant="secondary" size="sm" @click="edit(l)">Sửa</BaseButton>
          <BaseButton variant="secondary" size="sm" @click="remove(l)">Xóa</BaseButton>
        </li>
      </ul>
    </BaseModal>
  </section>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { portalApi } from '@/api/portal';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';

const items = ref([]);
const canManage = ref(false);
const open = ref(false);
const saving = ref(false);
const editing = ref(null);
const error = ref('');
const form = reactive({ label: '', url: '', sort_order: 0 });

async function load() {
  try {
    const res = await portalApi.links();
    items.value = res?.items || [];
    canManage.value = !!res?.can_manage;
  } catch {
    items.value = [];
  }
}
function reset() {
  editing.value = null;
  error.value = '';
  Object.assign(form, { label: '', url: '', sort_order: 0 });
}
function openManage() {
  reset();
  open.value = true;
}
function edit(l) {
  editing.value = l;
  Object.assign(form, { label: l.label, url: l.url, sort_order: l.sort_order });
}
async function submit() {
  saving.value = true;
  error.value = '';
  try {
    const body = { ...form, icon: editing.value?.icon || 'link', sort_order: Number(form.sort_order) || 0 };
    if (editing.value) await portalApi.updateLink(editing.value.id, body);
    else await portalApi.createLink(body);
    reset();
    await load();
  } catch (e) {
    error.value = e.message || 'Không lưu được lối tắt.';
  } finally {
    saving.value = false;
  }
}
async function remove(l) {
  error.value = '';
  try {
    await portalApi.deleteLink(l.id);
    await load();
  } catch (e) {
    error.value = e.message || 'Không xóa được lối tắt.';
  }
}

onMounted(load);
</script>

<style scoped>
.ql { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 12px 16px; margin-bottom: 16px; }
.ql-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.ql-head h3 { font-size: 14px; }
.ql-empty { margin: 0; font-size: 13px; color: var(--ink-faint); }
.ql-list { display: flex; flex-wrap: wrap; gap: 8px; }
.ql-item { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 6px 12px; border: 1px solid var(--border); border-radius: var(--r-pill); font-size: 13px; font-weight: 600; }
.ql-item:hover { border-color: var(--accent); color: var(--accent-strong); }
.ql-form { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end; margin-bottom: 8px; }
.ql-form label { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--ink-soft); flex: 1 1 180px; }
.ql-form label.ql-sort { flex: 0 0 80px; }
.ql-form input { height: 34px; padding: 0 9px; border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface); }
.ql-err { color: var(--danger); font-size: 12.5px; margin: 0 0 8px; }
.ql-rows { list-style: none; margin: 0; padding: 0; }
.ql-rows li { display: flex; align-items: center; gap: 8px; padding: 7px 0; border-top: 1px solid var(--border); }
.ql-rows span { flex: 1; min-width: 0; display: flex; flex-direction: column; font-size: 13px; }
.ql-rows small { color: var(--ink-faint); overflow: hidden; text-overflow: ellipsis; }
</style>

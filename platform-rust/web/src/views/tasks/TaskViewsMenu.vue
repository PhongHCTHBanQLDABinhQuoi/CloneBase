<template>
  <NDropdown :options="options" trigger="click" @select="onSelect" @update:show="(v) => v && load()">
    <BaseButton variant="secondary" size="sm">
      <AppIcon name="filter" :size="14" /><span>{{ current ? current.name : 'Chế độ xem' }}</span>
    </BaseButton>
  </NDropdown>

  <BaseModal :open="naming" title="Lưu chế độ xem" width="420px" @close="naming = false">
    <div class="field-group">
      <label>Tên chế độ xem *</label>
      <NInput v-model:value="newName" :maxlength="120" placeholder="VD: Việc quá hạn của phòng" @keyup.enter="saveNew" />
    </div>
    <template #footer>
      <BaseButton variant="ghost" @click="naming = false">Đóng</BaseButton>
      <BaseButton :loading="busy" @click="saveNew">Lưu</BaseButton>
    </template>
  </BaseModal>

  <BaseModal :open="managing" title="Quản lý chế độ xem" width="620px" @close="managing = false">
    <div v-if="!views.length" class="faint">Chưa có chế độ xem đã lưu.</div>
    <div v-for="v in views" :key="v.id" class="tv-row">
      <NInput v-model:value="names[v.id]" :maxlength="120" size="small" style="flex: 1; min-width: 160px" />
      <BaseButton size="sm" variant="secondary" :disabled="busy || !names[v.id]?.trim() || names[v.id].trim() === v.name" @click="rename(v)">Đổi tên</BaseButton>
      <BaseButton size="sm" variant="ghost" :disabled="busy" @click="duplicate(v)">Nhân bản</BaseButton>
      <BaseButton size="sm" variant="ghost" :disabled="busy" @click="removing = v">Xóa</BaseButton>
    </div>
    <template #footer><BaseButton variant="ghost" @click="managing = false">Đóng</BaseButton></template>
  </BaseModal>

  <ConfirmModal :open="!!removing" title="Xóa chế độ xem" :message="removing ? `Xóa chế độ xem “${removing.name}”?` : ''" danger ok-text="Xóa" :loading="busy" @close="removing = null" @confirm="remove" />
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NDropdown, NInput } from 'naive-ui';
import { tasksApi } from '@/api/tasks';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';

const props = defineProps({
  /** Id chế độ xem đang áp dụng (trên URL). */
  activeId: { type: String, default: '' },
  /** Trả cấu hình hiện tại `{ query }` để lưu. */
  snapshot: { type: Function, required: true }
});
const emit = defineEmits(['apply', 'select', 'reset']);
const toast = useToastStore();

const views = ref([]);
const busy = ref(false);
const naming = ref(false);
const managing = ref(false);
const removing = ref(null);
const newName = ref('');
const names = reactive({});

const current = computed(() => views.value.find((v) => String(v.id) === props.activeId) || null);
const options = computed(() => [
  ...(views.value.length
    ? views.value.map((v) => ({ key: `v${v.id}`, label: current.value?.id === v.id ? `✓ ${v.name}` : v.name }))
    : [{ key: 'none', label: 'Chưa có chế độ xem đã lưu', disabled: true }]),
  { type: 'divider', key: 'd' },
  { key: 'save', label: 'Lưu bộ lọc, cột hiện tại thành chế độ xem mới' },
  ...(current.value ? [{ key: 'update', label: `Cập nhật “${current.value.name}” theo bộ lọc hiện tại` }] : []),
  ...(views.value.length ? [{ key: 'manage', label: 'Quản lý (đổi tên, nhân bản, xóa)' }] : []),
  ...(props.activeId ? [{ key: 'reset', label: 'Bỏ chế độ xem (về mặc định)' }] : [])
]);

async function load() {
  try {
    const r = await tasksApi.views({ scope: 'list' });
    views.value = Array.isArray(r) ? r : [];
    for (const v of views.value) names[v.id] = v.name;
  } catch (e) {
    toast.push(e.message, 'error');
  }
}

async function run(fn, done) {
  if (busy.value) return;
  busy.value = true;
  try {
    await fn();
    await load();
    if (done) toast.push(done, 'success');
  } catch (e) {
    toast.push(e.message, 'error');
  } finally {
    busy.value = false;
  }
}

function onSelect(key) {
  if (key === 'save') { newName.value = ''; naming.value = true; }
  else if (key === 'update') run(() => tasksApi.updateView(current.value.id, { config: props.snapshot() }), 'Đã cập nhật chế độ xem');
  else if (key === 'manage') managing.value = true;
  else if (key === 'reset') emit('reset');
  else if (key.startsWith('v')) {
    const v = views.value.find((x) => `v${x.id}` === key);
    if (v) emit('apply', v);
  }
}

function saveNew() {
  const name = newName.value.trim();
  if (!name) return toast.push('Nhập tên chế độ xem', 'warning');
  run(async () => {
    const r = await tasksApi.createView({ name, scope: 'list', config: props.snapshot() });
    naming.value = false;
    emit('select', String(r.id));
  }, 'Đã lưu chế độ xem');
}
const rename = (v) => run(() => tasksApi.updateView(v.id, { name: names[v.id].trim() }), 'Đã đổi tên');
const duplicate = (v) => run(() => tasksApi.duplicateView(v.id), 'Đã nhân bản');
function remove() {
  const v = removing.value;
  run(async () => {
    await tasksApi.deleteView(v.id);
    removing.value = null;
    if (String(v.id) === props.activeId) emit('select', '');
  }, 'Đã xóa chế độ xem');
}

onMounted(() => { if (props.activeId) load(); });
</script>

<style scoped>
.tv-row { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; padding: 6px 0; border-bottom: 1px solid var(--border); }
</style>

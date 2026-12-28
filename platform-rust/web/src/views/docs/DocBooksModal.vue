<template>
  <BaseModal :open="true" title="Sổ văn bản nội bộ" width="720px" @close="emit('close')">
    <StateView :state="state" icon="folder" title="Chưa có sổ nào" :message="error" @retry="load">
      <ul class="bk">
        <li v-for="b in books" :key="b.id">
          <div class="bk-main">
            <b>{{ b.name }}</b> <span class="mono faint">{{ b.code }}</span>
            <StatusChip v-if="!b.active" tone="todo">Ngừng dùng</StatusChip>
            <div class="faint">
              Đã cấp {{ b.issued_total ?? 0 }} số · {{ b.doc_count }} văn bản
              <template v-if="samples[b.id]"> · Ký hiệu kế tiếp: <span class="mono">{{ samples[b.id] }}</span></template>
            </div>
            <div class="faint">{{ typeNames(b.type_codes) }}</div>
          </div>
          <BaseButton variant="ghost" size="sm" @click="edit(b)">Sửa</BaseButton>
          <BaseButton v-if="!b.doc_count" variant="ghost" size="sm" @click="deleting = b">Xóa</BaseButton>
        </li>
      </ul>
    </StateView>

    <form class="bk-form" @submit.prevent="save">
      <h4>{{ form.id ? 'Sửa sổ' : 'Thêm sổ' }}</h4>
      <div class="field-row">
        <div class="field-group"><label>Tên sổ *</label><NInput v-model:value="form.name" :maxlength="200" /></div>
        <div class="field-group"><label>Mã sổ *</label><NInput v-model:value="form.code" :maxlength="20" /></div>
      </div>
      <div class="field-group"><label>Loại văn bản trong sổ (để trống: mọi loại chưa có sổ riêng)</label><NSelect v-model:value="form.type_codes" multiple filterable :options="typeOpts" /></div>
      <div class="field-row">
        <div class="field-group"><label>Viết tắt trong ký hiệu</label><NInput v-model:value="form.abbr" :maxlength="20" /></div>
        <div class="field-group"><label>Hậu tố ký hiệu</label><NInput v-model:value="form.suffix" :maxlength="20" /></div>
      </div>
      <div class="bk-checks">
        <NCheckbox v-model:checked="form.dept_in_symbol">Ghi mã đơn vị soạn vào ký hiệu</NCheckbox>
        <NCheckbox v-model:checked="form.active">Đang sử dụng</NCheckbox>
      </div>
      <div class="bk-actions">
        <BaseButton type="submit" size="sm" variant="primary" :loading="saving">{{ form.id ? 'Lưu sổ' : 'Thêm sổ' }}</BaseButton>
        <BaseButton v-if="form.id" variant="ghost" size="sm" @click="reset">Hủy sửa</BaseButton>
      </div>
    </form>
    <ConfirmModal :open="!!deleting" title="Xóa sổ văn bản" :message="`Xóa sổ “${deleting?.name || ''}”?`" ok-text="Xóa" danger @close="deleting = null" @confirm="remove" />
  </BaseModal>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import { useAuthStore } from '@/stores/auth';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';

const props = defineProps({ meta: { type: Object, default: null } });
const emit = defineEmits(['close', 'changed']);
const toast = useToastStore();
const auth = useAuthStore();

const books = ref([]);
const samples = ref({});
const state = ref('loading');
const error = ref('');
const saving = ref(false);
const deleting = ref(null);
const empty = () => ({ id: null, name: '', code: '', type_codes: [], abbr: '', suffix: '', dept_in_symbol: true, active: true });
const form = reactive(empty());
const typeOpts = computed(() => (props.meta?.types || []).filter((t) => t.scope !== 'in').map((t) => ({ value: t.code, label: t.name })));
const typeNames = (codes) => (codes?.length ? codes.map((c) => typeOpts.value.find((o) => o.value === c)?.label || c).join(', ') : 'Mọi loại chưa có sổ riêng');

const reset = () => Object.assign(form, empty());
const edit = (b) => Object.assign(form, { id: b.id, name: b.name, code: b.code, type_codes: [...(b.type_codes || [])], abbr: b.abbr || '', suffix: b.suffix || '', dept_in_symbol: !!b.dept_in_symbol, active: !!b.active });

async function load() {
  state.value = 'loading';
  try {
    const list = await docsApi.intBooks();
    books.value = Array.isArray(list) ? list : [];
    state.value = books.value.length ? 'ready' : 'empty';
    const deptId = auth.user?.department_id || 0;
    const pairs = await Promise.all(books.value.map((b) => docsApi
      .intPreviewSymbol({ book_id: b.id, dept_id: deptId, type_code: b.type_codes?.[0] || 'TB' })
      .then((r) => [b.id, r.symbol])
      .catch(() => [b.id, ''])));
    samples.value = Object.fromEntries(pairs);
  } catch (e) { error.value = e.message; state.value = 'error'; }
}
async function save() {
  if (!form.name.trim() || !form.code.trim()) { toast.push('Vui lòng nhập tên sổ và mã sổ.', 'warning'); return; }
  saving.value = true;
  const { id, ...body } = form;
  try {
    if (id) await docsApi.intUpdateBook(id, body);
    else await docsApi.intCreateBook(body);
    toast.push('Đã lưu sổ.', 'success');
    reset();
    await load();
    emit('changed');
  } catch (e) { toast.push(e.message, 'error'); }
  finally { saving.value = false; }
}
async function remove() {
  try {
    await docsApi.intDeleteBook(deleting.value.id);
    deleting.value = null;
    await load();
    emit('changed');
  } catch (e) { toast.push(e.message, 'error'); deleting.value = null; }
}
onMounted(load);
</script>

<style scoped>
.bk { list-style: none; margin: 0; padding: 0; }
.bk li { display: flex; gap: 8px; align-items: flex-start; padding: 8px 0; border-bottom: 1px solid var(--border); }
.bk-main { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.bk-form { margin-top: 14px; }
.bk-form h4 { margin: 0 0 8px; }
.bk-checks, .bk-actions { display: flex; gap: 14px; flex-wrap: wrap; margin-bottom: 10px; }
</style>

<template>
  <div>
    <div class="ob-back">
      <BaseButton variant="ghost" size="sm" @click="emit('back')"><AppIcon name="arrowLeft" :size="14" /><span>Danh sách mẫu</span></BaseButton>
    </div>
    <StateView :state="loading ? 'loading' : error ? failState : 'ready'" :message="error" @retry="load">
      <template v-if="t">
        <section class="ob-card ob-head">
          <div class="ob-grow">
            <h2>{{ t.name }}</h2>
            <div class="faint">{{ meta.kinds?.[t.kind] || t.kind }} · {{ items.length }} đầu mục</div>
            <StatusChip :tone="t.active ? 'done' : 'todo'">{{ t.active ? 'Đang áp dụng' : 'Tạm ngừng' }}</StatusChip>
            <p v-if="t.description" class="ob-pre">{{ t.description }}</p>
          </div>
          <div v-if="manage" class="ob-actions">
            <BaseButton variant="secondary" size="sm" @click="formOpen = true">Sửa mẫu</BaseButton>
            <BaseButton size="sm" @click="openItem(null)"><AppIcon name="plus" :size="14" /><span>Thêm đầu mục</span></BaseButton>
          </div>
        </section>

        <StateView :state="items.length ? 'ready' : 'empty'" icon="list" title="Mẫu chưa có đầu mục">
          <ol class="ob-items">
            <li v-for="(it, i) in items" :key="it.id" class="ob-card">
              <b>{{ i + 1 }}. {{ it.title }}</b>
              <div v-if="it.description" class="faint ob-pre">{{ it.description }}</div>
              <div class="ob-meta">
                <span>{{ ownerText(it) }}</span>
                <span>Hạn: {{ dueText(it.due_days) }}</span>
                <span v-if="it.require_approval">Có duyệt kết quả</span>
                <span v-if="it.item_kind === 'read_ack'">{{ it.doc_count || 0 }} tệp<template v-if="it.doc_url">, có đường dẫn</template></span>
                <span v-if="it.item_kind === 'form'">{{ it.form_fields?.length || 0 }} trường khai báo</span>
              </div>
              <div v-if="manage" class="ob-actions">
                <BaseButton variant="ghost" size="sm" :disabled="i === 0 || busy" aria-label="Chuyển lên" @click="move(i, -1)"><AppIcon name="arrowUp" :size="14" /></BaseButton>
                <BaseButton variant="ghost" size="sm" :disabled="i === items.length - 1 || busy" aria-label="Chuyển xuống" @click="move(i, 1)"><AppIcon name="arrowDown" :size="14" /></BaseButton>
                <BaseButton v-if="it.item_kind === 'read_ack'" variant="ghost" size="sm" @click="docsItem = it"><AppIcon name="paperclip" :size="14" /><span>Tài liệu</span></BaseButton>
                <BaseButton variant="ghost" size="sm" @click="openItem(it)"><AppIcon name="edit" :size="14" /><span>Sửa</span></BaseButton>
                <BaseButton variant="ghost" size="sm" @click="toDelete = it"><AppIcon name="trash" :size="14" /><span>Xóa</span></BaseButton>
              </div>
            </li>
          </ol>
        </StateView>

        <TemplateFormModal :open="formOpen" :meta="meta" :template="t" @close="formOpen = false" @saved="() => { formOpen = false; load(true); }" />
        <TemplateItemModal :open="itemOpen" :meta="meta" :template-id="t.id" :item="editItem" @close="itemOpen = false" @saved="() => { itemOpen = false; load(true); }" />
        <BaseModal :open="!!docsItem" title="Tài liệu cần đọc" @close="closeDocs">
          <template v-if="docsItem">
            <p class="faint">{{ docsItem.title }}</p>
            <p class="faint" style="font-size: 12.5px; margin-top: -4px">Người mới mở tài liệu từ quy trình hội nhập của mình rồi bấm “Tôi đã đọc và xác nhận”.</p>
            <AttachmentsPanel entity="ob_template_item" :entity-id="docsItem.id" :can-upload="manage" title="Tài liệu" />
          </template>
        </BaseModal>
        <ConfirmModal
          :open="!!toDelete"
          title="Xóa đầu mục mẫu"
          :message="toDelete ? `Xóa đầu mục “${toDelete.title}” khỏi mẫu?` : ''"
          ok-text="Xóa"
          danger
          :loading="busy"
          @close="toDelete = null"
          @confirm="remove"
        />
      </template>
    </StateView>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { onboardingApi } from '@/api/onboarding';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import StateView from '@/components/shared/StateView.vue';
import TemplateFormModal from './TemplateFormModal.vue';
import TemplateItemModal from './TemplateItemModal.vue';
import { dueText, errorState, SELF_LABEL } from './onboardingShared';

const props = defineProps({ meta: { type: Object, required: true }, templateId: { type: String, required: true } });
const emit = defineEmits(['back']);
const toast = useToastStore();

const t = ref(null);
const loading = ref(true);
const error = ref('');
const failState = ref('error');
const formOpen = ref(false);
const itemOpen = ref(false);
const editItem = ref(null);
const docsItem = ref(null);
const toDelete = ref(null);
const busy = ref(false);
let seq = 0;

const manage = computed(() => !!props.meta.perms?.manage);
const items = computed(() => t.value?.items || []);

function ownerText(it) {
  if (SELF_LABEL[it.item_kind]) return SELF_LABEL[it.item_kind];
  if (it.owner_type === 'role') return `Vai trò: ${it.owner_role_name || it.owner_role || '—'}`;
  if (it.owner_type === 'user') return it.owner_user_name || 'Người cụ thể';
  return props.meta.owner_types?.[it.owner_type] || it.owner_type;
}
async function load(silent = false) {
  const my = ++seq;
  if (!silent) { loading.value = true; t.value = null; }
  error.value = '';
  try {
    const r = await onboardingApi.template(props.templateId);
    if (my === seq) t.value = r;
  } catch (e) {
    if (my === seq) { error.value = e.message; failState.value = errorState(e); }
  } finally {
    if (my === seq) loading.value = false;
  }
}
function openItem(it) { editItem.value = it; itemOpen.value = true; }
function closeDocs() { docsItem.value = null; load(true); }
async function move(i, dir) {
  const ids = items.value.map((x) => x.id);
  [ids[i], ids[i + dir]] = [ids[i + dir], ids[i]];
  busy.value = true;
  try { await onboardingApi.reorder(t.value.id, ids); await load(true); }
  catch (e) { toast.push(e.message, 'danger'); }
  finally { busy.value = false; }
}
async function remove() {
  busy.value = true;
  try {
    await onboardingApi.deleteTemplateItem(toDelete.value.id);
    toast.push('Đã xóa đầu mục', 'ok');
    toDelete.value = null;
    await load(true);
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}
watch(() => props.templateId, () => load(), { immediate: true });
</script>

<style scoped>
.ob-back { margin-bottom: 10px; }
.ob-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 14px 16px; }
.ob-head { display: flex; gap: 10px; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; margin-bottom: 12px; }
.ob-head h2 { font-size: 18px; }
.ob-grow { flex: 1 1 240px; min-width: 0; overflow-wrap: anywhere; }
.ob-pre { white-space: pre-wrap; overflow-wrap: anywhere; }
.ob-items { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.ob-meta { display: flex; gap: 6px 16px; flex-wrap: wrap; margin-top: 8px; font-size: 13px; color: var(--ink-soft); }
.ob-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
</style>

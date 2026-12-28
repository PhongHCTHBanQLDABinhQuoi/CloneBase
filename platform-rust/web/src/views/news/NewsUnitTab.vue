<template>
  <div class="nu-wrap">
    <div class="nu-tabs">
      <button v-for="p in tabs" :key="p.key" type="button" :class="['nu-tab', { active: activeKey === p.key }]" @click="selectPage(p.key)">
        {{ p.title }}
      </button>
    </div>

    <StateView :state="viewState" icon="file" title="Chưa có trang thông tin đơn vị nào" :message="errorMsg" @retry="load">
      <section v-if="current" class="nu-card">
        <div class="nu-head">
          <div>
            <h2>{{ current.title }}</h2>
            <div v-if="current.updated_at" class="faint">Cập nhật: {{ fmtDateTime(current.updated_at) }}</div>
          </div>
          <BaseButton v-if="current.can_edit" variant="secondary" @click="openEdit">
            <AppIcon name="edit" :size="14" /><span>Sửa trang</span>
          </BaseButton>
        </div>
        <div class="nu-body" v-html="sanitizeHtml(current.body || '')" />
      </section>
    </StateView>

    <BaseModal :open="editOpen" title="Sửa trang thông tin đơn vị" width="760px" @close="editOpen = false">
      <div class="field-group"><label>Tiêu đề</label><NInput v-model:value="editForm.title" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Nội dung (định dạng)</label><RichTextEditor v-model="editForm.body" /></div>
      <template #footer>
        <BaseButton variant="ghost" @click="editOpen = false">Hủy</BaseButton>
        <BaseButton variant="primary" :loading="saving" @click="saveEdit">Lưu trang</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NInput } from 'naive-ui';
import { newsApi } from '@/api/news';
import { useToastStore } from '@/stores/toast';
import { useAuthStore } from '@/stores/auth';
import { fmtDateTime, sanitizeHtml } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import RichTextEditor from '@/components/shared/RichTextEditor.vue';

const props = defineProps({
  pages: { type: Array, default: () => [] },
  initialKey: { type: String, default: '' }
});
const emit = defineEmits(['updated']);
const toast = useToastStore();
const auth = useAuthStore();
const WELCOME = { key: 'welcome', title: 'Chào đón thành viên mới' };
const tabs = computed(() => (!auth.hasPerm('news.pages') || props.pages.some((p) => p.key === WELCOME.key) ? props.pages : [...props.pages, WELCOME]));

const activeKey = ref('');
const current = ref(null);
const loading = ref(false);
const errorMsg = ref('');
const editOpen = ref(false);
const saving = ref(false);
const editForm = reactive({ title: '', body: '' });

const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !current.value ? 'empty' : 'ready'));

async function load(key = activeKey.value) {
  if (!key) return;
  loading.value = true; errorMsg.value = '';
  try { current.value = await newsApi.pageDetail(key); }
  catch (e) {
    // Trang chào mừng chỉ có dòng sau lần lưu đầu tiên; trước đó người soạn thấy trang trống.
    if (key === WELCOME.key && e.status === 404) current.value = { ...WELCOME, body: '', can_edit: auth.hasPerm('news.pages') };
    else errorMsg.value = e.message || 'Không tải được trang.';
  }
  finally { loading.value = false; }
}
function selectPage(k) { activeKey.value = k; load(k); }
function openEdit() { editForm.title = current.value?.title || ''; editForm.body = current.value?.body || ''; editOpen.value = true; }
async function saveEdit() {
  saving.value = true;
  try {
    await newsApi.savePage(activeKey.value, { ...editForm });
    editOpen.value = false; toast.push('Đã lưu trang đơn vị.', 'success');
    await load(); emit('updated');
  } catch (e) { toast.push(e.message, 'error'); }
  finally { saving.value = false; }
}

watch(() => [props.pages, props.initialKey], () => {
  const target = props.initialKey || activeKey.value || props.pages[0]?.key || '';
  if (target && target !== activeKey.value) { activeKey.value = target; load(target); }
}, { immediate: true });
</script>

<style scoped>
.nu-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; }
.nu-tab { padding: 6px 13px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 13px; font-weight: 600; }
.nu-tab.active { background: var(--accent); border-color: var(--accent); color: #fff; }
.nu-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 20px 22px; }
.nu-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 14px; padding-bottom: 12px; border-bottom: 1px solid var(--border); }
.nu-head h2 { margin: 0 0 4px; font-size: 19px; }
.nu-body { font-size: 14px; line-height: 1.65; color: var(--ink); }
.nu-body :deep(p) { margin: 0 0 10px; }
</style>

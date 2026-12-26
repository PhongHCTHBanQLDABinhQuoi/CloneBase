<template>
  <div class="mt-stack">
    <div class="mt-row">
      <NSelect v-model:value="doc" :options="docOpts" class="mt-sel" aria-label="Loại văn bản" @update:value="load" />
      <RouterLink :to="{ path: `/meetings/${m.id}/print`, query: { doc } }" class="dp-print"><AppIcon name="printer" :size="14" /><span>Mở trang in</span></RouterLink>
      <NSelect v-if="tplOpts.length" v-model:value="templateId" :options="tplOpts" class="mt-sel" placeholder="Mẫu Word" />
      <BaseButton v-if="tplOpts.length" variant="secondary" size="sm" :loading="busy" :disabled="!templateId" @click="docx">Xuất Word</BaseButton>
    </div>
    <StateView :state="state" :message="error" @retry="load">
      <div v-if="data" class="table-wrap">
        <div class="ps-sheet dp-sheet"><MeetingPrintBody :d="data" /></div>
      </div>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NSelect } from 'naive-ui';
import { meetingsApi } from '@/api/meetings';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import { useAct } from '../util';
import { RouterLink } from 'vue-router';
import MeetingPrintBody from '../MeetingPrintBody.vue';

const props = defineProps({ m: { type: Object, required: true } });
const { busy, run } = useAct();

const docOpts = computed(() => {
  const list = [{ value: 'invite', label: 'Giấy mời' }, { value: 'minutes', label: 'Biên bản cuộc họp' }];
  if (props.m.conclusion_visible) list.push({ value: 'notice', label: 'Thông báo kết luận' });
  return list;
});
const doc = ref('invite');
const data = ref(null);
const loading = ref(false);
const error = ref('');
const errorStatus = ref(0);
const templates = ref([]);
const templateId = ref(null);
let seq = 0;

const state = computed(() => (loading.value ? 'loading' : errorStatus.value === 403 ? 'forbidden' : error.value ? 'error' : 'ready'));
const tplOpts = computed(() => templates.value
  .filter((t) => t.active && t.doc_type === doc.value && (!t.meeting_kind || t.meeting_kind === props.m.kind))
  .map((t) => ({ value: t.id, label: t.name })));

async function load() {
  const my = ++seq;
  templateId.value = null;
  loading.value = true;
  error.value = '';
  errorStatus.value = 0;
  data.value = null;
  try {
    const r = await meetingsApi.printData(props.m.id, doc.value);
    if (my === seq) data.value = r;
  } catch (e) {
    if (my === seq) { error.value = e.message; errorStatus.value = e.status; }
  } finally {
    if (my === seq) loading.value = false;
  }
}

function docx() { run(() => meetingsApi.docx(props.m.id, templateId.value)); }

onMounted(async () => {
  load();
  try {
    templates.value = (await meetingsApi.templates())?.rows || [];
  } catch {
    templates.value = [];
  }
});
</script>

<style scoped>
.dp-sheet { min-width: 560px; width: auto; min-height: 0; padding: 24px; box-shadow: none; border: 1px solid var(--border); }
.dp-print { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; font-size: 13px; }
</style>

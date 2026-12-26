<template>
  <PrintSheet open :title="data ? `${data.doc_label}: ${data.meeting.title}` : 'Bản in cuộc họp'" :loading="loading" :error="error" :show-header="false" @close="back">
    <template #toolbar>
      <button v-for="o in docOpts" :key="o.value" type="button" :class="['ps-btn', { 'ps-btn-primary': o.value === doc }]" :aria-pressed="o.value === doc" @click="pick(o.value)">{{ o.label }}</button>
    </template>
    <MeetingPrintBody v-if="data" :d="data" />
  </PrintSheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { meetingsApi } from '@/api/meetings';
import { PrintSheet } from '@/components/print';
import MeetingPrintBody from './meetings/MeetingPrintBody.vue';

const route = useRoute();
const router = useRouter();
const DOCS = [{ value: 'invite', label: 'Giấy mời' }, { value: 'minutes', label: 'Biên bản' }, { value: 'notice', label: 'Thông báo kết luận' }];
const id = computed(() => Number(route.params.id));
const doc = computed(() => (DOCS.some((o) => o.value === route.query.doc) ? route.query.doc : 'invite'));
const data = ref(null);
const loading = ref(true);
const error = ref('');
const showNotice = ref(true);
const docOpts = computed(() => DOCS.filter((o) => o.value !== 'notice' || showNotice.value));
let seq = 0;

async function load() {
  if (!id.value) return;
  const my = ++seq;
  loading.value = true;
  error.value = '';
  data.value = null;
  try {
    const r = await meetingsApi.printData(id.value, doc.value);
    if (my === seq) {
      data.value = r;
      showNotice.value = r.conclusion_visible !== false;
    }
  } catch (e) {
    if (my === seq) error.value = e.message;
  } finally {
    if (my === seq) loading.value = false;
  }
}
const pick = (v) => router.replace({ path: route.path, query: { doc: v } });
const back = () => router.push(`/meetings/${id.value}`);
watch([id, doc], () => { if (route.path.endsWith('/print')) load(); }, { immediate: true });
</script>

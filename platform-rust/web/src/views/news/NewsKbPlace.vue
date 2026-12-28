<template>
  <section v-if="node" class="nkp" aria-label="Vị trí trong cây tri thức và xác nhận đã đọc">
    <div v-if="node.require_ack" class="nkp-ack">
      <StatusChip :tone="node.acked ? 'done' : 'review'">{{ node.acked ? 'Bạn đã xác nhận đọc bản hiện hành' : 'Bài yêu cầu xác nhận đã đọc' }}</StatusChip>
      <BaseButton v-if="!node.acked && node.status === 'published'" size="sm" variant="primary" @click="ack">Tôi đã đọc</BaseButton>
    </div>
    <template v-if="canEdit">
      <div class="nkp-row">
        <label :for="`nkp-parent-${node.id}`">Nằm trong bài</label>
        <NSelect :id="`nkp-parent-${node.id}`" :value="node.parent_id" :options="parentOptions" clearable filterable placeholder="Ở gốc cây" style="min-width: 200px; flex: 1" @update:value="(v) => place({ parent_id: v || null })" />
      </div>
      <NCheckbox :checked="node.require_ack" @update:checked="(v) => place({ parent_id: node.parent_id, require_ack: v })">Yêu cầu mọi người xác nhận đã đọc (sửa bản mới phải xác nhận lại)</NCheckbox>
      <details v-if="node.require_ack" @toggle="(e) => e.target.open && loadAcks()">
        <summary>Ai đã xác nhận<template v-if="acks.length"> ({{ acks.filter((x) => x.acked_at).length }}/{{ acks.length }})</template></summary>
        <ul class="nkp-list">
          <li v-for="p in acks" :key="p.id">{{ p.full_name }} — <span :class="{ faint: !p.acked_at }">{{ p.acked_at ? fmtDateTime(p.acked_at) : 'chưa đọc' }}</span></li>
        </ul>
      </details>
    </template>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NCheckbox, NSelect } from 'naive-ui';
import { newsApi } from '@/api/news';
import { useToastStore } from '@/stores/toast';
import { fmtDateTime } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';

const props = defineProps({ articleId: { type: Number, required: true }, version: { type: Number, default: 0 }, canEdit: { type: Boolean, default: false } });
const toast = useToastStore();
const items = ref([]);
const acks = ref([]);
const node = computed(() => items.value.find((x) => x.id === props.articleId));
const parentOptions = computed(() => items.value.filter((x) => x.id !== props.articleId).map((x) => ({ value: x.id, label: x.title })));

async function load() {
  try { items.value = (await newsApi.kbTree()).items || []; }
  catch { items.value = []; }
}
async function loadAcks() {
  try { acks.value = (await newsApi.kbAcks(props.articleId)).items || []; }
  catch (e) { toast.push(e.message, 'error'); }
}
async function place(body) {
  try { await newsApi.kbPlace(props.articleId, body); await load(); }
  catch (e) { toast.push(e.message, 'error'); }
}
async function ack() {
  try { await newsApi.kbAck(props.articleId); await load(); toast.push('Đã ghi nhận bạn đã đọc.', 'success'); }
  catch (e) { toast.push(e.message, 'error'); }
}
watch(() => [props.articleId, props.version], () => { acks.value = []; load(); }, { immediate: true });
</script>

<style scoped>
.nkp { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--r-lg); }
.nkp-ack, .nkp-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.nkp-list { max-height: 220px; overflow: auto; margin: 6px 0 0; padding-left: 18px; font-size: 13px; }
</style>

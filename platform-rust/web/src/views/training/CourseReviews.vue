<template>
  <section v-if="data && (data.count || data.can_review)" class="tr-item tr-col">
    <h3 class="tr-h">Đánh giá khóa học<template v-if="data.count"> · {{ String(data.average).replace('.', ',') }}/5 ({{ data.count }} lượt)</template></h3>
    <template v-if="data.can_review">
      <div class="cr-stars" role="radiogroup" aria-label="Chấm điểm khóa học">
        <button v-for="n in 5" :key="n" type="button" role="radio" :aria-checked="rating === n" :aria-label="`${n} trên 5`" :class="['cr-star', { on: n <= rating }]" @click="rating = n">★</button>
      </div>
      <NInput v-model:value="comment" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }" maxlength="2000" placeholder="Nhận xét (không bắt buộc)" />
      <div class="tr-toolbar"><span class="tr-grow" /><BaseButton size="sm" :loading="busy" :disabled="!rating" @click="send">Gửi đánh giá</BaseButton></div>
    </template>
    <article v-for="(r, i) in data.rows" :key="i" class="cr-row">
      <b>{{ r.full_name }}</b> <span aria-hidden="true">{{ '★'.repeat(r.rating) }}</span><span class="faint"> {{ r.rating }}/5 · {{ fmtDate(r.updated_at) }}</span>
      <div v-if="r.comment" class="tr-pre">{{ r.comment }}</div>
    </article>
  </section>
</template>

<script setup>
import { ref, watch } from 'vue';
import { NInput } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import { trainingApi } from '@/api/training';
import { useToastStore } from '@/stores/toast';
import { fmtDate } from '@/utils/format';

const props = defineProps({ courseId: { type: Number, required: true }, status: { type: String, default: '' } });
const toast = useToastStore();
const data = ref(null);
const rating = ref(0);
const comment = ref('');
const busy = ref(false);

async function load() {
  data.value = await trainingApi.reviews(props.courseId).catch(() => null);
  const mine = data.value?.rows?.find((r) => r.mine);
  rating.value = mine?.rating || 0;
  comment.value = mine?.comment || '';
}
async function send() {
  busy.value = true;
  try {
    await trainingApi.postReview(props.courseId, { rating: rating.value, comment: comment.value });
    toast.push('Đã gửi đánh giá', 'ok');
    await load();
  } catch (e) { toast.push(e.message, 'danger'); }
  finally { busy.value = false; }
}
watch(() => [props.courseId, props.status], load, { immediate: true });
</script>

<style scoped>
.cr-stars { display: flex; gap: 4px; margin-bottom: 8px; }
.cr-star { background: none; border: 0; font-size: 24px; line-height: 1; cursor: pointer; color: var(--ink-faint); }
.cr-star.on { color: var(--warn); }
.cr-row { padding: 6px 0; border-top: 1px solid var(--border); }
</style>

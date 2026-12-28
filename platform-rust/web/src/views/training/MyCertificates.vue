<template>
  <section v-if="rows.length" class="card">
    <h3 class="mc-h">Chứng nhận đào tạo ({{ rows.length }})</h3>
    <ul class="mc">
      <li v-for="c in rows" :key="c.id">
        <RouterLink :to="`/training?learn=${c.course_id}`"><b>{{ c.course_title || c.title }}</b></RouterLink>
        <span class="faint"> · số {{ c.certificate_no }} · {{ fmtDate(c.completed_at) }}</span>
        <BaseButton size="sm" variant="ghost" @click="pdf(c)">Tải PDF</BaseButton>
      </li>
    </ul>
  </section>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import { trainingApi } from '@/api/training';
import { useToastStore } from '@/stores/toast';
import { fmtDate } from '@/utils/format';

const toast = useToastStore();
const rows = ref([]);
async function pdf(c) {
  try { await trainingApi.certificatePdf(c.id, `chung-nhan-${c.certificate_no}.pdf`); } catch (e) { toast.push(e.message, 'danger'); }
}
// Không dùng được Đào tạo thì ẩn cả khối.
onMounted(async () => {
  const r = await trainingApi.my().catch(() => null);
  const list = Array.isArray(r) ? r : (r?.items || r?.enrollments || []);
  rows.value = list.filter((e) => e.certificate_no);
});
</script>

<style scoped>
.mc-h { font-size: 14px; margin: 0 0 8px; }
.mc { list-style: none; padding: 0; margin: 0; }
.mc li { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 6px 0; border-top: 1px solid var(--border); }
</style>

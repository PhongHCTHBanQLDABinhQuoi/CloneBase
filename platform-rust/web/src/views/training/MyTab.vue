<template>
  <FilterBar v-model="search" placeholder="Tìm trong khóa của tôi và danh mục mở..." />
  <StateView :state="state" :message="message" @retry="load">
    <h3 class="tr-h">Khóa của tôi</h3>
    <EmptyState v-if="!mine.length" icon="book" title="Chưa có khóa nào" description="Các khóa được ghi danh sẽ hiện tại đây." />
    <div class="tr-grid">
      <button v-for="e in mine" :key="e.id" type="button" class="tr-card" @click="nav.openLearn(e.course_id)">
        <div class="tr-line">
          <StatusChip :tone="enrChip(e, meta).tone">{{ enrChip(e, meta).label }}</StatusChip>
          <span class="mono">{{ e.code }}</span>
        </div>
        <strong>{{ e.title }}</strong>
        <span class="faint">{{ meta.course_kinds[e.kind] }}{{ e.hours ? ` · ${num(e.hours)} giờ` : '' }} · Hạn {{ fmtDate(e.due_date) }}</span>
        <span class="tr-bar"><span :style="{ width: `${e.progress_pct || 0}%` }" /></span>
        <span class="faint tabular">Tiến độ {{ pct(e.progress_pct || 0) }}{{ e.certificate_no ? ` · CN ${e.certificate_no}` : '' }}</span>
      </button>
    </div>

    <template v-if="catalog.length">
      <h3 class="tr-h">Khóa mở tự ghi danh</h3>
      <div class="tr-grid">
        <div v-for="c in catalog" :key="c.id" class="tr-card">
          <span class="mono">{{ c.code }}</span>
          <strong>{{ c.title }}</strong>
          <span class="faint">{{ meta.course_kinds[c.kind] }}{{ c.hours ? ` · ${num(c.hours)} giờ` : '' }}{{ c.category ? ` · ${c.category}` : '' }}</span>
          <span class="tr-clamp">{{ c.description }}</span>
          <div class="tr-acts">
            <BaseButton variant="secondary" size="sm" @click="nav.openLearn(c.id)">Xem</BaseButton>
            <BaseButton variant="ok" size="sm" :loading="busy === `e${c.id}`" @click="enroll(c)">Đăng ký</BaseButton>
          </div>
        </div>
      </div>
    </template>
  </StateView>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import { fmtDate, normText } from '@/utils/format';
import { trainingApi } from '@/api/training';
import { enrChip, num, pct, useAction, useLoader, useNav } from './trainingShared';

defineProps({ meta: { type: Object, required: true } });
const emit = defineEmits(['changed']);
const nav = useNav();
const { busy, run } = useAction();
const search = ref('');
const { data, state, message, load } = useLoader(() => trainingApi.my());
const match = (x) => !search.value.trim() || normText(`${x.title} ${x.code || ''} ${x.category || ''}`).includes(normText(search.value.trim()));
const mine = computed(() => (data.value?.items || []).filter(match));
const catalog = computed(() => (data.value?.catalog || []).filter(match));

async function enroll(c) {
  if (await run(`e${c.id}`, () => trainingApi.selfEnroll(c.id), 'Đã đăng ký khóa học')) {
    load(true);
    emit('changed');
  }
}
onMounted(() => load());
</script>

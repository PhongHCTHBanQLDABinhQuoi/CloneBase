<template>
  <FilterBar v-model="search" placeholder="Tìm trong khóa của tôi và danh mục mở..." />
  <StateView :state="state" :message="message" @retry="load">
    <SubNav v-model="scope" :tabs="scopeTabs" aria-label="Phạm vi khóa học của tôi" />

    <template v-if="scope !== 'catalog'">
      <EmptyState
        v-if="!currentMine.length"
        icon="book"
        :title="scope === 'completed' ? 'Chưa có khóa đã hoàn thành' : 'Không có khóa cần hoàn thành'"
        :description="scope === 'completed' ? 'Các khóa học đã hoàn tất sẽ hiển thị tại đây.' : 'Các khóa đang học hoặc mới được ghi danh sẽ hiện tại đây.'"
      />
      <div v-else class="tr-grid">
        <button v-for="e in currentMine" :key="e.id" type="button" class="tr-card" @click="nav.openLearn(e.course_id)">
          <div class="tr-line">
            <StatusChip :tone="enrChip(e, meta).tone">{{ badgeLabel(e) }}</StatusChip>
            <span class="mono">{{ e.code }}</span>
          </div>
          <strong>{{ e.title }}</strong>
          <span class="faint">{{ meta.course_kinds[e.kind] }}{{ e.hours ? ` · ${num(e.hours)} giờ` : '' }}{{ e.due_date ? ` · Hạn ${fmtDate(e.due_date)}` : '' }}</span>
          <span class="tr-bar"><span :style="{ width: `${e.progress_pct || 0}%` }" /></span>
          <span class="faint tabular">
            <template v-if="e.status === 'completed'">
              Hoàn thành {{ fmtDate(e.completed_at) || '—' }}
              <template v-if="e.certificate_no"> · CN {{ e.certificate_no }}</template>
              <template v-if="e.best_percent !== null && e.best_percent !== undefined"> · Điểm {{ pct(e.best_percent) }}</template>
            </template>
            <template v-else>Tiến độ {{ pct(e.progress_pct || 0) }}</template>
          </span>
        </button>
      </div>
    </template>

    <template v-else>
      <EmptyState v-if="!catalog.length" icon="book" title="Chưa có khóa mở tự ghi danh" description="Hiện không có khóa nào mở đăng ký tự do." />
      <div v-else class="tr-grid">
        <div v-for="c in catalog" :key="c.id" class="tr-card">
          <span class="mono">{{ c.code }}</span>
          <strong>{{ c.title }}</strong>
          <span class="faint">{{ meta.course_kinds[c.kind] }}{{ c.hours ? ` · ${num(c.hours)} giờ` : '' }}{{ c.category ? ` · ${c.category}` : '' }}</span>
          <span class="tr-clamp">{{ c.description }}</span>
          <div class="tr-acts">
            <BaseButton variant="secondary" size="sm" @click="nav.openLearn(c.id)">Xem</BaseButton>
            <BaseButton variant="ok" size="sm" :loading="busy === `e${c.id}`" @click="enroll(c)">Ghi danh</BaseButton>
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
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import { fmtDate, normText } from '@/utils/format';
import { trainingApi } from '@/api/training';
import { enrChip, num, pct, useAction, useLoader, useNav } from './trainingShared';

const props = defineProps({ meta: { type: Object, required: true } });
const emit = defineEmits(['changed']);
const nav = useNav();
const { busy, run } = useAction();
const search = ref('');
const scope = ref('active');
const { data, state, message, load } = useLoader(() => trainingApi.my());
const match = (x) => !search.value.trim() || normText(`${x.title} ${x.code || ''} ${x.category || ''}`).includes(normText(search.value.trim()));
const mineAll = computed(() => (data.value?.items || []).filter(match));
const activeList = computed(() => mineAll.value.filter((x) => x.status !== 'completed'));
const completedList = computed(() => mineAll.value.filter((x) => x.status === 'completed'));
const catalog = computed(() => (data.value?.catalog || []).filter(match));
const currentMine = computed(() => (scope.value === 'completed' ? completedList.value : activeList.value));
const scopeTabs = computed(() => [
  { key: 'active', label: 'Cần hoàn thành', count: activeList.value.length },
  { key: 'completed', label: 'Đã hoàn thành', count: completedList.value.length },
  { key: 'catalog', label: 'Tự ghi danh', count: catalog.value.length }
]);

function badgeLabel(e) {
  if (e.overdue && e.due_date) return `Quá hạn ${fmtDate(e.due_date)}`;
  if (e.status === 'active' && e.due_date) return `Hạn ${fmtDate(e.due_date)}`;
  return enrChip(e, props.meta).label;
}

async function enroll(c) {
  if (await run(`e${c.id}`, () => trainingApi.selfEnroll(c.id), 'Đã đăng ký khóa học')) {
    emit('changed');
    nav.openLearn(c.id);
  }
}
onMounted(() => load());
</script>

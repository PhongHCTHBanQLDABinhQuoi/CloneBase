<template>
  <div>
    <div class="kpi-bar"><BaseButton variant="ghost" size="sm" @click="go({ tab: 'home' })">← Của tôi</BaseButton></div>
    <StateView :state="view.state" :message="view.message" @retry="load">
      <template v-if="data">
        <h3>Đánh giá đồng nghiệp — {{ data.period.name }}</h3>
        <p v-if="!data.enabled" class="info-banner">Kỳ này không lấy ý kiến đồng nghiệp.</p>
        <p v-else-if="!data.open" class="info-banner">Kỳ đã khóa, chỉ xem lại.</p>
        <p v-if="data.targets.length" class="faint">Đã chấm {{ data.targets.filter((t) => t.review?.submitted_at).length }}/{{ data.targets.length }} đồng nghiệp</p>
        <p v-if="!data.targets.length" class="faint">Không có đồng nghiệp nào cần bạn đánh giá trong kỳ này.</p>
        <BaseCard v-for="t in data.targets" :key="t.user_id" class="kpi-block">
          <div class="kpi-bar">
            <span><b>{{ t.full_name }}</b> <span class="faint">{{ t.title }} · {{ t.department_name }} · Mẫu {{ t.peerMau }}</span></span>
            <span class="kpi-spacer" />
            <StatusChip :tone="t.review?.submitted_at ? 'done' : 'todo'">{{ t.review?.submitted_at ? `Đã gửi (${num(t.review.total)}/${num(t.maxTotal)})` : 'Chưa đánh giá' }}</StatusChip>
            <BaseButton variant="secondary" size="sm" @click="toggle(t)">{{ openId === t.user_id ? 'Đóng' : 'Xem / chấm' }}</BaseButton>
          </div>
          <template v-if="openId === t.user_id">
            <p v-if="t.warning" class="kpi-warn">{{ t.warning }}</p>
            <template v-for="(c, i) in t.criteria" :key="c.key">
            <h4 v-if="i === 0 || t.criteria[i - 1].group !== c.group">Nhóm {{ c.group }}</h4>
            <div class="kpi-item kpi-bar">
              <span class="kpi-grow">{{ c.no }}. {{ c.label }} <span class="faint">(tối đa {{ num(c.max) }})</span></span>
              <input v-model.number="scores[c.key]" type="number" min="0" :max="c.max" step="0.5" class="kpi-score" :disabled="!editable" :aria-label="`Điểm tiêu chí ${c.no}`" />
            </div>
            </template>
            <div class="kpi-form">
              <label class="kpi-wide">Góp ý<textarea v-model="comment" rows="3" maxlength="4000" :disabled="!editable" /></label>
            </div>
            <BaseButton v-if="editable" :loading="busy" @click="save(t)">Gửi đánh giá</BaseButton>
          </template>
        </BaseCard>
      </template>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import { kpiApi } from '@/api/kpi';
import { num, useKpiNav, useLoad, useRun } from './kpiShared';

const props = defineProps({ id: { type: Number, required: true } });
const go = useKpiNav();
const { busy, run } = useRun();
const { data, view, load } = useLoad(() => kpiApi.peer(props.id));
const editable = computed(() => data.value?.enabled && data.value?.open);
const openId = ref(null);
const scores = reactive({});
const comment = ref('');

function toggle(t) {
  if (openId.value === t.user_id) { openId.value = null; return; }
  openId.value = t.user_id;
  for (const k of Object.keys(scores)) delete scores[k];
  Object.assign(scores, t.review?.scores || {});
  comment.value = t.review?.comment || '';
}
async function save(t) {
  const body = {};
  for (const c of t.criteria) body[c.key] = typeof scores[c.key] === 'number' ? scores[c.key] : null;
  if (await run(() => kpiApi.savePeer(props.id, t.user_id, { scores: body, comment: comment.value }), 'Đã gửi đánh giá.')) {
    openId.value = null;
    load({ silent: true });
  }
}
onMounted(load);
</script>

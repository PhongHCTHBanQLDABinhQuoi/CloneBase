<template>
  <BaseButton variant="ghost" size="sm" @click="nav.go({ tab: 'plans' })"><AppIcon name="arrowLeft" :size="14" /><span>Danh sách kế hoạch</span></BaseButton>
  <StateView :state="state" :message="message" @retry="load">
    <template v-if="p">
      <div class="tr-head">
        <div class="tr-grow">
          <h2>{{ p.title }}</h2>
          <div class="tr-line">
            <StatusChip :tone="PLAN_TONE[p.status]">{{ meta.plan_status[p.status] }}</StatusChip>
            <span class="faint">Năm {{ p.year }} · Lập bởi {{ p.created_by_name || '—' }}</span>
          </div>
        </div>
        <div class="tr-acts">
          <BaseButton variant="ghost" size="sm" :loading="busy === 'xlsx'" @click="exportAs('xlsx')">Excel</BaseButton>
          <BaseButton variant="ghost" size="sm" :loading="busy === 'csv'" @click="exportAs('csv')">CSV</BaseButton>
          <template v-if="p.can_edit">
            <BaseButton variant="secondary" size="sm" @click="formOpen = true">Sửa</BaseButton>
            <BaseButton size="sm" :disabled="!p.items.length" @click="submit">Trình duyệt</BaseButton>
            <BaseButton variant="danger" size="sm" @click="remove">Xóa</BaseButton>
          </template>
          <template v-if="p.can_decide">
            <BaseButton variant="ok" size="sm" @click="decide(true)">Duyệt</BaseButton>
            <BaseButton variant="danger" size="sm" @click="decide(false)">Không duyệt</BaseButton>
          </template>
        </div>
      </div>
      <p v-if="p.note" class="tr-pre">{{ p.note }}</p>
      <div v-if="p.submitted_at" class="faint">Trình bởi {{ p.submitted_by_name || '—' }} lúc {{ fmtDateTime(p.submitted_at) }}</div>
      <div v-if="p.decided_at" class="faint">{{ meta.plan_status[p.status] }} bởi {{ p.decided_by_name || '—' }} lúc {{ fmtDateTime(p.decided_at) }}{{ p.decision_note ? `: ${p.decision_note}` : '' }}</div>
      <div class="faint" style="margin-top: 4px">Tổng kinh phí dự kiến (các dòng chưa hủy): <strong class="tabular">{{ fmtMoney(totalBudget) }}</strong></div>

      <div class="tr-toolbar">
        <strong>Khóa, lớp ({{ p.items.length }})</strong>
        <span class="tr-grow" />
        <BaseButton v-if="p.can_edit" size="sm" @click="openItem(null)">Thêm dòng</BaseButton>
      </div>
      <EmptyState v-if="!p.items.length" icon="calendar" title="Kế hoạch chưa có khóa, lớp" />
      <div class="tr-list">
        <div v-for="(x, i) in p.items" :key="x.id" class="tr-item">
          <div class="tr-grow">
            <div class="tr-line"><strong>{{ i + 1 }}. {{ x.name }}</strong><StatusChip :tone="ITEM_TONE[x.status]">{{ meta.item_status[x.status] }}</StatusChip></div>
            <div class="faint">
              {{ [meta.item_kinds[x.kind], x.target, x.participants != null ? `${x.participants} người` : '', x.time_text || (x.start_date ? `${fmtDate(x.start_date)} – ${fmtDate(x.end_date)}` : ''), x.organizer].filter(Boolean).join(' · ') }}
            </div>
            <div class="faint">Dự kiến {{ fmtMoney(x.budget) }} · Thực hiện {{ fmtMoney(x.actual_cost) }}{{ x.funding_source ? ` · ${x.funding_source}` : '' }}</div>
            <div v-if="x.note" class="faint">{{ x.note }}</div>
            <button v-if="x.course_title && meta.perms.manage" type="button" class="tr-link" @click="nav.openCourse(x.course_id)">Khóa học: {{ x.course_title }}</button>
            <span v-else-if="x.course_title" class="faint">Khóa học: {{ x.course_title }}</span>
          </div>
          <div class="tr-acts">
            <BaseButton v-if="p.can_update_items" variant="secondary" size="sm" @click="openItem(x)">{{ p.can_edit ? 'Sửa' : 'Cập nhật' }}</BaseButton>
            <BaseButton v-if="p.can_update_items && !x.course_title && x.kind !== 'external'" variant="ghost" size="sm" @click="toCourse(x)">Tạo khóa nội bộ</BaseButton>
            <BaseButton v-if="p.can_edit" variant="ghost" size="sm" @click="removeItem(x)">Xóa</BaseButton>
          </div>
        </div>
      </div>

      <AttachmentsPanel entity="tr_plan" :entity-id="p.id" :can-upload="!!p.can_update_items" />
      <CommentsPanel entity="tr_plan" :entity-id="p.id" />
      <PlanFormModal :open="formOpen" :plan="p" @close="formOpen = false" @saved="formOpen = false; load(true)" />
      <PlanItemModal :open="itemOpen" :plan-id="p.id" :item="item" :full="!!p.can_edit" :meta="meta" @close="itemOpen = false" @saved="itemOpen = false; load(true)" />
    </template>
  </StateView>
  <ConfirmModal v-bind="bind" @close="box.open = false" @confirm="confirm" />
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import PlanFormModal from './PlanFormModal.vue';
import PlanItemModal from './PlanItemModal.vue';
import { fmtDate, fmtDateTime, fmtMoney } from '@/utils/format';
import { trainingApi } from '@/api/training';
import { ITEM_TONE, PLAN_TONE, useAction, useConfirm, useLoader, useNav } from './trainingShared';

const props = defineProps({ id: { type: Number, required: true }, meta: { type: Object, required: true } });
const emit = defineEmits(['changed']);
const nav = useNav();
const { busy, run } = useAction();
const { box, bind, ask, confirm } = useConfirm();
const formOpen = ref(false);
const itemOpen = ref(false);
const item = ref(null);
const { data: p, state, message, load } = useLoader(() => trainingApi.plan(props.id));
const totalBudget = computed(() => (p.value?.items || []).filter((x) => x.status !== 'cancelled').reduce((s, x) => s + (Number(x.budget) || 0), 0));

async function act(key, fn, okMsg) {
  const ok = await run(key, fn, okMsg);
  if (ok) {
    load(true);
    emit('changed');
  }
  return ok;
}
const exportAs = (fmt) => run(fmt, () => trainingApi.exportPlan(props.id, fmt));
const openItem = (x) => { item.value = x; itemOpen.value = true; };
const submit = () => ask({ title: 'Trình duyệt kế hoạch', message: 'Sau khi trình, nội dung kế hoạch không sửa được.', okText: 'Trình duyệt', run: () => act('submit', () => trainingApi.submitPlan(props.id), 'Đã trình duyệt') });
const decide = (approve) => ask({
  title: approve ? 'Duyệt kế hoạch' : 'Không duyệt kế hoạch', message: p.value.title, okText: approve ? 'Duyệt' : 'Không duyệt', danger: !approve,
  reasonMode: approve ? 'optional' : 'required', reasonLabel: approve ? 'Ý kiến' : 'Lý do',
  run: (reason) => act('decide', () => (approve ? trainingApi.approvePlan(props.id, reason) : trainingApi.rejectPlan(props.id, reason)), approve ? 'Đã duyệt' : 'Đã không duyệt')
});
const remove = () => ask({
  title: 'Xóa kế hoạch', message: p.value.title, okText: 'Xóa', danger: true,
  run: async () => {
    const ok = await run('del', () => trainingApi.deletePlan(props.id), 'Đã xóa kế hoạch');
    if (ok) nav.go({ tab: 'plans' }, true);
    return ok;
  }
});
const removeItem = (x) => ask({ title: 'Bỏ khóa khỏi kế hoạch', message: x.name, okText: 'Xóa', danger: true, run: () => act('item', () => trainingApi.deleteItem(props.id, x.id), 'Đã xóa dòng') });
const toCourse = (x) => ask({ title: 'Tạo khóa học nội bộ', message: `Tạo khóa học (đang soạn) từ dòng “${x.name}”?`, run: () => act('course', () => trainingApi.itemToCourse(props.id, x.id), 'Đã tạo khóa học') });

onMounted(() => load());
</script>

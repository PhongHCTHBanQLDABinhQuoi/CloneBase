<template>
  <div class="tr-page">
    <PageHeader title="Đào tạo &amp; Bồi dưỡng" subtitle="Khóa học, quy chế cần xác nhận, kế hoạch đào tạo năm và kết quả học tập" />

    <StateView :state="state" :message="message" @retry="load">
      <template v-if="meta">
        <AttemptView v-if="attemptId" :key="`a${attemptId}`" :id="attemptId" @changed="loadCounts" />
        <LearnView v-else-if="learnId" :key="`l${learnId}`" :id="learnId" :meta="meta" @changed="loadCounts" />
        <CourseDetail v-else-if="tab === 'courses' && itemId" :key="`c${itemId}`" :id="itemId" :meta="meta" />
        <PlanDetail v-else-if="tab === 'plans' && itemId" :key="`p${itemId}`" :id="itemId" :meta="meta" @changed="loadCounts" />
        <template v-else>
          <div class="tr-stats">
            <StatTile label="Khóa đang học" :value="counts.todo ?? '—'" icon="book" />
            <StatTile v-if="meta.perms.grader" label="Bài chờ chấm" :value="counts.grading ?? '—'" icon="clock" tone="warn" />
            <StatTile v-if="meta.perms.leader" label="Kế hoạch chờ duyệt" :value="counts.plans ?? '—'" icon="calendar" tone="info" />
          </div>
          <SubNav :model-value="tab" :tabs="tabs" aria-label="Phân mục đào tạo" @update:model-value="(k) => nav.go({ tab: k })" />
          <CoursesTab v-if="tab === 'courses'" :meta="meta" />
          <PlansTab v-else-if="tab === 'plans'" :meta="meta" />
          <GradingTab v-else-if="tab === 'grading'" />
          <ReportsTab v-else-if="tab === 'reports'" :meta="meta" />
          <SettingsTab v-else-if="tab === 'settings'" @changed="reloadMeta" />
          <MyTab v-else :meta="meta" @changed="loadCounts" />
        </template>
      </template>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import StatTile from '@/components/ui/StatTile.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import AttemptView from './training/AttemptView.vue';
import CourseDetail from './training/CourseDetail.vue';
import CoursesTab from './training/CoursesTab.vue';
import GradingTab from './training/GradingTab.vue';
import LearnView from './training/LearnView.vue';
import MyTab from './training/MyTab.vue';
import PlanDetail from './training/PlanDetail.vue';
import PlansTab from './training/PlansTab.vue';
import ReportsTab from './training/ReportsTab.vue';
import SettingsTab from './training/SettingsTab.vue';
import { trainingApi } from '@/api/training';
import { useLoader, useNav } from './training/trainingShared';

const nav = useNav();
const counts = ref({});
const { data: meta, state, message, load } = useLoader(() => trainingApi.meta());

const tabs = computed(() => {
  const p = meta.value?.perms || {};
  return [
    { key: 'my', label: 'Khóa của tôi', count: counts.value.todo },
    { key: 'courses', label: 'Danh mục khóa học' },
    (p.manage || p.leader || p.manager) && { key: 'plans', label: 'Kế hoạch năm', count: counts.value.plans },
    p.grader && { key: 'grading', label: 'Chấm bài', count: counts.value.grading },
    { key: 'reports', label: 'Báo cáo' },
    p.manage && { key: 'settings', label: 'Cấu hình' }
  ].filter(Boolean);
});

const posInt = (v) => (/^\d+$/.test(v) && Number(v) > 0 ? Number(v) : null);
const tab = computed(() => (tabs.value.some((t) => t.key === nav.q('tab')) ? nav.q('tab') : 'my'));
const itemId = computed(() => posInt(nav.q('id')));
const learnId = computed(() => posInt(nav.q('learn')));
const attemptId = computed(() => posInt(nav.q('attempt')));

async function loadCounts() {
  try {
    counts.value = (await trainingApi.counts()) || {};
  } catch {
    counts.value = {};
  }
}
const reloadMeta = () => load(true);

watch(() => [tab.value, itemId.value, learnId.value, attemptId.value].join(), loadCounts);
onMounted(() => {
  load();
  loadCounts();
});
</script>

<style>
.tr-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin: 10px 0 14px; }
.tr-toolbar, .tr-line, .tr-acts, .tr-checks { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.tr-toolbar { margin: 12px 0; }
.tr-checks { gap: 16px; margin-bottom: 8px; }
.tr-head { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 12px; margin: 10px 0; }
.tr-head h2 { margin: 0 0 6px; font-size: 19px; overflow-wrap: anywhere; }
.tr-h { font-size: 14px; margin: 18px 0 10px; }
.tr-grow { flex: 1; min-width: 0; }
.tr-sel { width: 190px; }
.tr-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; }
.tr-list { display: flex; flex-direction: column; gap: 8px; margin-bottom: 14px; }
.tr-item { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 12px; border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface); overflow-wrap: anywhere; }
.tr-col { flex-direction: column; align-items: stretch; }
.tr-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }
.tr-card { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; text-align: left; padding: 14px; border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface); color: var(--ink); overflow-wrap: anywhere; }
button.tr-card { cursor: pointer; }
.tr-bar { display: block; width: 100%; height: 6px; border-radius: 3px; background: var(--surface-3); overflow: hidden; }
.tr-bar > span { display: block; height: 100%; background: var(--accent); }
.tr-clamp { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; font-size: 13px; }
.tr-kv { display: grid; grid-template-columns: 160px 1fr; gap: 8px 12px; font-size: 13.5px; }
.tr-kv dt { color: var(--ink-faint); }
.tr-kv dd { margin: 0; overflow-wrap: anywhere; }
.tr-pre { white-space: pre-wrap; overflow-wrap: anywhere; margin: 4px 0; }
.tr-break { overflow-wrap: anywhere; display: block; }
.tr-strong { font-weight: 600; color: var(--ink); }
.tr-danger { color: var(--danger); font-size: 12.5px; }
.tr-link { border: none; background: none; padding: 0; color: var(--accent); font-weight: 600; text-align: left; cursor: pointer; }
.tr-opts { margin: 0; padding-left: 20px; }
.tr-ok { color: var(--ok); font-weight: 600; }
.tr-choice { display: flex; gap: 8px; align-items: flex-start; cursor: pointer; }
.tr-timer { font-size: 20px; font-weight: 700; font-variant-numeric: tabular-nums; }
.tr-timer.tr-danger { font-size: 20px; }
.tr-var { display: inline-block; margin-right: 12px; }
.tr-cert { text-align: center; padding: 16px; border: 3px double var(--border); }
.tr-cert-foot { display: flex; justify-content: space-between; gap: 12px; margin-top: 20px; }
@media (max-width: 640px) { .tr-sel { width: 100%; } .tr-kv { grid-template-columns: 1fr; } }
</style>

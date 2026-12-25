<template>
  <section class="wp">
    <div class="wp-head">
      <h3>Tiến độ dự án, giải ngân vốn</h3>
      <RouterLink v-if="data?.ipm?.link" to="/ipm" class="wp-link">Mở Dự án đầu tư</RouterLink>
    </div>
    <div v-if="loading" class="faint">Đang tải…</div>
    <div v-else-if="error" class="wp-err" role="alert">{{ error }} <button type="button" class="wp-link" @click="load">Thử lại</button></div>
    <div v-else-if="!ipm && !gpmb" class="faint">Bạn chưa có quyền xem số liệu dự án, hoặc phân hệ chưa được mở.</div>
    <template v-else>
      <p v-if="ipm?.error" class="wp-err">{{ ipm.error }}</p>
      <template v-else-if="ipm">
        <div class="wp-tiles">
          <StatTile label="Dự án đang thực hiện" :value="ipm.totals.count" />
          <StatTile label="Tiến độ bình quân" :value="`${ipm.totals.avg_progress}%`" />
          <StatTile label="Dự án trễ mốc" :value="ipm.totals.late_milestones" :tone="ipm.totals.late_milestones ? 'danger' : 'ok'" />
          <StatTile
            v-if="ipm.money"
            :label="`Giải ngân ${ipm.year}`"
            :value="ipm.totals.rate == null ? '—' : `${ipm.totals.rate}%`"
            :hint="`${fmtMoney(ipm.totals.disbursed)} / ${fmtMoney(ipm.totals.plan)}`"
            :tone="ipm.totals.late_disbursement ? 'warn' : 'info'"
          />
        </div>
        <div v-if="ipm.items.length" class="wp-scroll">
          <table class="wp-table">
            <thead>
              <tr>
                <th>Dự án</th><th>Tiến độ</th><th>Mốc trễ</th>
                <template v-if="ipm.money"><th>Kế hoạch vốn</th><th>Đã giải ngân</th><th>Tỷ lệ</th></template>
              </tr>
            </thead>
            <tbody>
              <tr v-for="p in ipm.items" :key="p.id">
                <td><RouterLink :to="p.link">{{ p.code }} · {{ p.name }}</RouterLink></td>
                <td>
                  <span class="wp-bar"><span :style="{ width: `${Math.min(100, Math.max(0, p.progress || 0))}%` }" /></span>
                  <span class="tabular">{{ p.progress || 0 }}%</span>
                </td>
                <td class="tabular">{{ p.late_milestones }}</td>
                <template v-if="ipm.money">
                  <td class="tabular">{{ fmtMoney(p.plan) }}</td>
                  <td class="tabular">{{ fmtMoney(p.disbursed) }}</td>
                  <td class="tabular">{{ p.rate == null ? '—' : `${p.rate}%` }}<StatusChip v-if="p.late" tone="warn">Chậm</StatusChip></td>
                </template>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-else class="faint">Chưa có dự án đang thực hiện.</div>
      </template>

      <template v-if="gpmb">
        <h4 class="wp-sub">Bồi thường, giải phóng mặt bằng</h4>
        <p v-if="gpmb.error" class="wp-err">{{ gpmb.error }}</p>
        <div v-else-if="!gpmb.items.length" class="faint">Chưa có hồ sơ.</div>
        <template v-else>
          <p class="wp-total">Đã bàn giao <b>{{ gpmb.totals.handed_over }}/{{ gpmb.totals.cases }}</b> hồ sơ ({{ gpmb.totals.rate ?? 0 }}%).</p>
          <div v-for="g in gpmb.items" :key="g.project_id" class="wp-row">
            <span class="wp-name" :title="g.name">{{ g.name }}</span>
            <span class="wp-bar"><span :style="{ width: `${g.rate || 0}%` }" /></span>
            <span class="tabular">{{ g.handed_over }}/{{ g.cases }}<template v-if="g.issues"> · {{ g.issues }} vướng mắc</template></span>
          </div>
        </template>
      </template>
    </template>
  </section>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { dashboardApi } from '@/api/dashboard';
import { fmtMoney } from '@/utils/format';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';

const props = defineProps({ deptId: { type: Number, default: null }, year: { type: Number, default: null } });
const data = ref(null);
const loading = ref(true);
const error = ref('');
const ipm = computed(() => data.value?.ipm);
const gpmb = computed(() => data.value?.gpmb);

let seq = 0;
async function load() {
  const mine = ++seq;
  loading.value = true;
  error.value = '';
  try {
    const res = await dashboardApi.projects({ department_id: props.deptId || undefined, year: props.year || undefined });
    if (mine === seq) data.value = res;
  } catch (e) {
    if (mine === seq) error.value = e.message || 'Không tải được số liệu dự án.';
  } finally {
    if (mine === seq) loading.value = false;
  }
}
onMounted(load);
watch(() => [props.deptId, props.year], load);
</script>

<style scoped>
.wp { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); box-shadow: var(--sh-1); padding: 16px; min-width: 0; }
.wp-head { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; margin-bottom: 12px; }
.wp-head h3 { font-size: 14.5px; }
.wp-link { font-size: 12.5px; font-weight: 600; color: var(--accent-strong); background: none; border: none; }
.wp-err { color: var(--danger); font-size: 13px; }
.wp-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 12px; }
.wp-scroll { overflow-x: auto; }
.wp-table { width: 100%; border-collapse: collapse; font-size: 12.5px; min-width: 520px; }
.wp-table th, .wp-table td { text-align: left; padding: 7px 8px; border-bottom: 1px solid var(--border); white-space: nowrap; }
.wp-table td:first-child { white-space: normal; min-width: 200px; }
.wp-bar { display: inline-block; width: 80px; height: 7px; margin-right: 6px; background: var(--surface-3); border-radius: var(--r-pill); overflow: hidden; vertical-align: middle; }
.wp-bar span { display: block; height: 100%; background: var(--accent); }
.wp-table :deep(.chip), .wp-table td > span:last-child:not(.wp-bar) { margin-left: 6px; }
.wp-sub { font-size: 13px; margin: 16px 0 6px; }
.wp-total { font-size: 13px; margin: 0 0 6px; }
.wp-row { display: grid; grid-template-columns: minmax(0, 1fr) 90px auto; gap: 8px; align-items: center; font-size: 12.5px; padding: 4px 0; }
.wp-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>

<template>
  <div>
    <div class="kpi-bar">
      <select v-model="f.scope" aria-label="Phạm vi" @change="load()">
        <option value="user">Cá nhân</option>
        <option v-if="meta.perms.viewAll || meta.perms.managedDeptIds?.length" value="dept">Phòng</option>
        <option v-if="meta.perms.viewAll" value="org">Toàn Ban</option>
      </select>
      <UserSelect v-if="f.scope === 'user' && (meta.perms.viewAll || meta.perms.managedDeptIds?.length)" v-model="f.user_id" class="kpi-select" placeholder="Bản thân" @update:model-value="load()" />
      <DeptSelect v-if="f.scope === 'dept'" v-model="f.dept_id" class="kpi-select" @update:model-value="load()" />
      <select v-model="f.kind" aria-label="Loại kỳ" @change="load()"><option value="month">Theo tháng</option><option value="quarter">Theo quý</option></select>
      <input v-model.number="f.from_year" type="number" min="2020" max="2100" class="kpi-score" aria-label="Từ năm" @change="load()" />
      <input v-model.number="f.to_year" type="number" min="2020" max="2100" class="kpi-score" aria-label="Đến năm" @change="load()" />
      <span class="kpi-spacer" />
      <BaseButton variant="secondary" size="sm" :loading="busy" :disabled="view.state !== 'ready'" @click="run(() => kpiApi.exportCompare({ ...f }))">Xuất Excel</BaseButton>
    </div>
    <StateView :state="view.state" :message="view.message" title="" @retry="load">
      <template v-if="data">
        <h3>{{ data.subject.label }}</h3>
        <p class="faint">{{ data.trend.label }}</p>
        <div class="table-wrap">
          <table class="kpi-table">
            <thead><tr><th>Kỳ</th><th v-for="s in data.series" :key="s.key" class="r">{{ s.label }}</th><th class="r">Thay đổi</th></tr></thead>
            <tbody>
              <tr v-for="(p, i) in data.periods" :key="p.key">
                <td>{{ p.long }}</td>
                <td v-for="s in data.series" :key="s.key" class="r">
                  <span v-if="s.points[i].suppressed" class="faint">Ẩn (nhóm dưới 5 người)</span>
                  <template v-else>
                    {{ num(s.points[i].value) }}
                    <span v-if="s.points[i].rank" class="faint"> · {{ rankLabel(s.points[i].rank) }}</span>
                    <span v-else-if="s.points[i].n != null && s.key !== 'user'" class="faint"> ({{ s.points[i].n }} người)</span>
                  </template>
                </td>
                <td class="r">{{ num(data.series[0]?.points[i].delta) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <BaseCard v-if="data.members?.length" class="kpi-block">
          <h3>Theo người</h3>
          <div class="table-wrap">
            <table class="kpi-table">
              <thead><tr><th>Họ và tên</th><th v-for="p in data.periods" :key="p.key" class="r">{{ p.label }}</th><th class="r">Bình quân</th><th>Xu hướng</th></tr></thead>
              <tbody>
                <tr v-for="m in data.members" :key="m.user_id">
                  <td>{{ m.full_name }}</td><td v-for="(v, i) in m.values" :key="i" class="r">{{ num(v) }}</td>
                  <td class="r">{{ num(m.average) }}</td><td>{{ TRENDS[m.trend] || '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </BaseCard>
      </template>
    </StateView>
  </div>
</template>

<script setup>
import { onMounted, reactive } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { kpiApi } from '@/api/kpi';
import { num, rankLabel, thisYear, useLoad, useRun } from './kpiShared';

defineProps({ meta: { type: Object, required: true } });
const TRENDS = { up: 'Tăng', down: 'Giảm', flat: 'Ổn định' };
const { busy, run } = useRun();
const f = reactive({ scope: 'user', kind: 'month', from_year: thisYear(), to_year: thisYear(), user_id: null, dept_id: null });
const { data, view, load } = useLoad(() => kpiApi.compare({ ...f }), { isEmpty: (r) => !r?.periods?.length });
onMounted(load);
</script>

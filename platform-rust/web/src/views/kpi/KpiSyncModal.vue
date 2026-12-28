<template>
  <BaseModal :open="true" title="Đồng bộ vi phạm từ Họp, Công việc, Chấm công" width="860px" @close="$emit('close')">
    <div class="kpi-bar">
      <input v-model="month" type="month" aria-label="Tháng" @change="load" />
      <DeptSelect v-model="dept" class="kpi-select" @update:model-value="load" />
    </div>
    <p class="faint">Nguồn: <span v-for="(ok, k) in data?.available || {}" :key="k" style="margin-right: 10px">{{ SOURCES[k] || k }}: {{ ok ? 'sẵn sàng' : 'chưa có dữ liệu' }}</span></p>
    <StateView :state="view.state" :message="view.message" title="" @retry="load">
      <div class="table-wrap">
        <table class="kpi-table">
          <thead><tr><th><input type="checkbox" :checked="allOn" aria-label="Chọn tất cả" @change="toggleAll" /></th><th>Nguồn</th><th>Ngày</th><th>Người</th><th>Đề xuất</th><th class="r">Trừ/lần</th></tr></thead>
          <tbody>
            <tr v-for="x in items" :key="x.source_ref">
              <td><input v-model="picked" type="checkbox" :value="x.source_ref" :aria-label="`Chọn ${x.full_name}`" /></td>
              <td>{{ SOURCES[x.source] || x.source }}<div v-if="x.existing_id"><StatusChip tone="review">Cập nhật</StatusChip></div></td>
              <td>{{ fmtDate(x.date) }}</td>
              <td>{{ x.full_name }}<div class="faint">{{ x.department_name }}</div></td>
              <td>{{ x.label }}<div class="faint">{{ x.description }}</div><div v-if="x.note" class="kpi-warn">{{ x.note }}</div></td>
              <td class="r">{{ num(x.points) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </StateView>
    <p v-for="s in skipped" :key="s.source_ref" class="kpi-warn">{{ s.source_ref }}: {{ s.reason }}</p>
    <template #footer>
      <BaseButton variant="secondary" @click="$emit('close')">Đóng</BaseButton>
      <BaseButton :loading="busy" :disabled="!picked.length" @click="send">Ghi sổ {{ picked.length }} dòng</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import StateView from '@/components/shared/StateView.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import { kpiApi } from '@/api/kpi';
import { fmtDate } from '@/utils/format';
import { num, useLoad, useRun } from './kpiShared';

const props = defineProps({ initialMonth: { type: String, required: true } });
const emit = defineEmits(['close', 'saved']);
const SOURCES = { meeting: 'Lịch họp', meetings: 'Lịch họp', task: 'Công việc', tasks: 'Công việc', attendance: 'Chấm công' };
const { busy, run, toast } = useRun();
const month = ref(props.initialMonth);
const dept = ref(null);
const picked = ref([]);
const skipped = ref([]);
const { data, view, load: fetchList } = useLoad(() => kpiApi.syncList({ month: month.value, department_id: dept.value }), { isEmpty: (r) => !r?.items?.length });
const items = computed(() => data.value?.items || []);
const allOn = computed(() => items.value.length > 0 && picked.value.length === items.value.length);
function load() { picked.value = []; return fetchList(); }
function toggleAll(e) { picked.value = e.target.checked ? items.value.map((x) => x.source_ref) : []; }
async function send() {
  let result;
  const chosen = items.value.filter((x) => picked.value.includes(x.source_ref));
  if (!(await run(async () => { result = await kpiApi.syncConfirm(chosen); }))) return;
  skipped.value = result.skipped || [];
  const n = (result.created?.length || 0) + (result.updated?.length || 0);
  toast.push(`Đã ghi ${n} dòng, bỏ qua ${skipped.value.length}.`, skipped.value.length ? 'warn' : 'ok');
  emit('saved');
  load();
}
onMounted(load);
</script>

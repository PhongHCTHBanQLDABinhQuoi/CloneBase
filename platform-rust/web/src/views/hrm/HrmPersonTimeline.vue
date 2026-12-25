<template>
  <StateView :state="state" :message="error" @retry="load">
    <HrmCrud
      title="Quyết định nhân sự"
      clickable
      :rows="data?.decisions || []"
      :cols="[
        { key: 'kind_label', label: 'Loại' },
        { key: 'decision_no', label: 'Số QĐ' },
        { key: 'effective_date', label: 'Hiệu lực', type: 'date' },
        { key: 'status_label', label: 'Trạng thái' }
      ]"
      @row-click="(r) => $emit('open-decision', r.id)"
    />
    <p v-if="data?.decisions?.length" class="faint">Bấm một dòng để mở ở thẻ Quyết định (áp dụng, sửa, hủy, tạo văn bản, tệp).</p>
    <HrmCrud
      style="margin-top: 18px"
      title="Tạm nghỉ"
      item-label="kỳ tạm nghỉ"
      :rows="data?.leaves || []"
      :cols="[
        { key: 'kind_label', label: 'Hình thức' },
        { key: 'start_date', label: 'Từ ngày', type: 'date' },
        { key: 'expected_end', label: 'Dự kiến trở lại', type: 'date' },
        { key: 'status_label', label: 'Trạng thái' }
      ]"
      :fields="leaveFields"
      :can-add="canManage"
      :create="(b) => hrmApi.createLeave(uid, b)"
      @changed="load(); $emit('changed')"
    />
    <p v-if="canManage" class="faint">Đến ngày bắt đầu, tình trạng hồ sơ tự chuyển sang “Đang tạm nghỉ”. Sửa, hủy, ghi nhận trở lại tại thẻ Tạm nghỉ.</p>
  </StateView>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import StateView from '@/components/shared/StateView.vue';
import { hrmApi } from '@/api/hrm';
import HrmCrud from './HrmCrud.vue';
import { leaveFieldDefs, useLoader } from './hrmShared';

const props = defineProps({ uid: { type: Number, required: true }, canManage: { type: Boolean, default: false } });
defineEmits(['changed', 'open-decision']);

const leaveKinds = ref({});
const leaveFields = computed(() => leaveFieldDefs(leaveKinds.value));

const { data, state, error, load } = useLoader(async () => {
  const [decisions, leaves] = await Promise.all([hrmApi.personDecisions(props.uid), hrmApi.personLeaves(props.uid)]);
  return { decisions, leaves };
});
onMounted(async () => {
  load();
  try { leaveKinds.value = (await hrmApi.decisionMeta()).leave_kinds || {}; } catch { leaveKinds.value = {}; }
});
</script>

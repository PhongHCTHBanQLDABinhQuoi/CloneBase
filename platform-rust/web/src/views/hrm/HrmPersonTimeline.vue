<template>
  <StateView :state="state" :message="error" @retry="load">
    <HrmCrud
      title="Quyết định nhân sự"
      :rows="data?.decisions || []"
      :cols="[
        { key: 'kind_label', label: 'Loại' },
        { key: 'decision_no', label: 'Số QĐ' },
        { key: 'effective_date', label: 'Hiệu lực', type: 'date' },
        { key: 'status_label', label: 'Trạng thái' }
      ]"
    />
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
      :fields="LEAVE_FIELDS"
      :can-add="canManage"
      :create="(b) => hrmApi.createLeave(uid, b)"
      @changed="load(); $emit('changed')"
    />
  </StateView>
</template>

<script setup>
import { onMounted } from 'vue';
import StateView from '@/components/shared/StateView.vue';
import { hrmApi } from '@/api/hrm';
import HrmCrud from './HrmCrud.vue';
import { useLoader } from './hrmShared';

const props = defineProps({ uid: { type: Number, required: true }, canManage: { type: Boolean, default: false } });
defineEmits(['changed']);

const LEAVE_FIELDS = [
  { key: 'kind', label: 'Hình thức', type: 'select', required: true, options: [
    { value: 'thai_san', label: 'Nghỉ thai sản' }, { value: 'om_dai', label: 'Nghỉ ốm dài ngày' }, { value: 'khong_luong', label: 'Nghỉ không lương' },
    { value: 'tam_hoan', label: 'Tạm hoãn hợp đồng' }, { value: 'khac', label: 'Tạm nghỉ khác' }] },
  { key: 'start_date', label: 'Ngày bắt đầu', type: 'date', required: true },
  { key: 'expected_end', label: 'Ngày dự kiến trở lại', type: 'date', required: true },
  { key: 'note', label: 'Ghi chú', type: 'textarea' }
];

const { data, state, error, load } = useLoader(async () => {
  const [decisions, leaves] = await Promise.all([hrmApi.personDecisions(props.uid), hrmApi.personLeaves(props.uid)]);
  return { decisions, leaves };
});
onMounted(load);
</script>

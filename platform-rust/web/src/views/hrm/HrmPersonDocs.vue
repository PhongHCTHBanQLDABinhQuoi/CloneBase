<template>
  <StateView :state="state" :message="error" @retry="load">
    <p class="info-banner">Giấy tờ là dữ liệu nhạy cảm: chỉ chính chủ và cán bộ được cấp quyền quản lý hồ sơ xem được.</p>
    <p v-if="data?.pending?.length" class="info-banner">
      Đang chờ duyệt:
      <template v-for="(p, i) in data.pending" :key="p.id"><template v-if="i">; </template><a href="#" @click.prevent="$emit('open-change', p.id)">{{ p.summary }}</a></template>
    </p>
    <HrmCrud
      title="Giấy tờ"
      item-label="giấy tờ"
      :rows="data?.rows || []"
      :cols="cols"
      :fields="editFields"
      :create-fields="[...fields, { key: 'file_ids', label: 'Bản chụp / tệp', type: 'files' }]"
      :add-label="data?.can?.request ? 'Bổ sung' : 'Thêm'"
      :edit-label="data?.can?.request ? 'Đề nghị sửa' : 'Sửa'"
      :scroll-x="860"
      :can-add="canWrite"
      :can-edit="canWrite"
      :can-delete="!!data?.can?.manage"
      has-row-actions
      :ok-message="(r) => (r?.request_id ? 'Đã gửi đề xuất chờ duyệt.' : 'Đã lưu.')"
      :create="(b) => hrmApi.addDocument(uid, b)"
      :update="(row, b) => hrmApi.updateDocument(row.id, b)"
      :destroy="(row) => hrmApi.deleteDocument(row.id)"
      @changed="load(); $emit('changed')"
    >
      <template #row-actions="{ row }">
        <BaseButton size="sm" variant="ghost" @click="$emit('files', { entity: 'hrm_document', id: row.id, upload: !!data?.can?.manage })">
          Tệp ({{ row.file_count ?? 0 }})
        </BaseButton>
      </template>
    </HrmCrud>
  </StateView>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';
import { hrmApi } from '@/api/hrm';
import HrmCrud from './HrmCrud.vue';
import { DOC_STATUS, dayText, useLoader } from './hrmShared';

const props = defineProps({ uid: { type: Number, required: true } });
defineEmits(['changed', 'files', 'open-change']);

const loader = useLoader(() => hrmApi.personDocuments(props.uid));
const { data, state, error, load } = loader;
const types = ref([]);
const canWrite = computed(() => !!(data.value?.can?.manage || data.value?.can?.request));

const cols = [
  { key: 'type_name', label: 'Loại', sub: (r) => (data.value?.can?.manage && (Number(r.hidden_from_self) || Number(r.type_hidden)) ? 'Ẩn với nhân viên' : '') },
  { key: 'doc_no', label: 'Số hiệu' },
  { key: 'issue_date', label: 'Ngày cấp', type: 'date' },
  { key: 'issue_place', label: 'Nơi cấp' },
  { key: 'expiry_date', label: 'Hết hạn', type: 'date' },
  { key: 'status', label: 'Tình trạng', chip: (r) => DOC_STATUS[r.status], sub: (r) => dayText(r.days_left) }
];
const typeOf = (id) => types.value.find((t) => t.value === id);
const fields = computed(() => [
  { key: 'type_id', label: 'Loại giấy tờ', type: 'select', required: true, options: types.value },
  { key: 'doc_no', label: 'Số hiệu', type: 'text' },
  { key: 'issue_date', label: 'Ngày cấp', type: 'date' },
  { key: 'issue_place', label: 'Nơi cấp', type: 'text' },
  { key: 'expiry_date', label: 'Ngày hết hạn', type: 'date', show: (m) => !!typeOf(m.type_id)?.hasExpiry },
  { key: 'note', label: 'Ghi chú', type: 'textarea' },
  ...(data.value?.can?.manage ? [{ key: 'hidden_from_self', label: 'Ẩn với chính nhân viên', type: 'bool' }] : []),
  ...(data.value?.can?.request ? [{ key: 'request_note', label: 'Ghi chú cho người duyệt', type: 'textarea' }] : [])
]);

// Chỉ cán bộ quản lý hồ sơ được đổi loại của giấy tờ đã có.
const editFields = computed(() => fields.value.map((fd) => (fd.key === 'type_id' && !data.value?.can?.manage ? { ...fd, disabled: true } : fd)));

onMounted(async () => {
  load();
  try { types.value = (await hrmApi.docTypes.list(0)).map((t) => ({ value: t.id, label: t.name, hasExpiry: !!Number(t.has_expiry) })); } catch { types.value = []; }
});
</script>

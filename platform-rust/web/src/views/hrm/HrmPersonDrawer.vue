<template>
  <DetailDrawer :open="!!uid" :width="860" @close="$emit('close')">
    <template #header>
      <div>
        <h3 style="font-size: 17px; margin: 0">{{ user?.full_name || 'Hồ sơ nhân sự' }}</h3>
        <div v-if="user" class="faint">{{ [user.employee_code, user.department_name, user.title || user.position_name].filter(Boolean).join(' · ') }}</div>
      </div>
    </template>

    <StateView :state="state" :message="error" @retry="reload">
      <template v-if="detail">
        <div class="pd-bar">
          <StatusChip :tone="WORK_TONE[workStatus]">{{ WORK_STATUS[workStatus] || workStatus }}</StatusChip>
          <StatusChip v-if="detail.active_leave" tone="review">Tạm nghỉ từ {{ fmtDate(detail.active_leave.start_date) }}</StatusChip>
          <StatusChip v-if="detail.counts?.changes_pending" tone="info">{{ detail.counts.changes_pending }} đề xuất chờ duyệt</StatusChip>
          <span class="pd-grow" />
          <BaseButton v-if="perm.manage" size="sm" variant="secondary" @click="genOpen = true"><AppIcon name="fileDown" :size="14" /><span>Tạo văn bản</span></BaseButton>
          <BaseButton v-if="perm.manage || perm.edit_self" size="sm" @click="editOpen = true"><AppIcon name="edit" :size="14" /><span>Cập nhật</span></BaseButton>
        </div>

        <SubNav :model-value="sub" :tabs="subTabs" aria-label="Thẻ hồ sơ" @update:model-value="(v) => (sub = v)" />

        <template v-if="sub === 'info'">
          <section v-for="g in PROFILE_GROUPS" :key="g.key" class="pd-sec">
            <h4>{{ g.label }}</h4>
            <p v-if="g.sensitive && !perm.sensitive" class="faint">{{ NO_ACCESS }}</p>
            <dl v-else class="pd-kv">
              <div v-for="fd in g.fields" :key="fd.key">
                <dt>{{ fd.label }}</dt>
                <dd>{{ valueOf(fd) }}</dd>
              </div>
            </dl>
          </section>
          <section v-if="detail.custom?.length" class="pd-sec">
            <h4>Trường tùy chỉnh</h4>
            <dl class="pd-kv">
              <div v-for="c in detail.custom" :key="c.id"><dt>{{ c.label }}</dt><dd>{{ show(c.value, c.field_type) }}</dd></div>
            </dl>
          </section>
          <section v-if="detail.next_raise" class="pd-sec">
            <h4>Nâng bậc lương</h4>
            <p>{{ fmtDate(detail.next_raise.date, 'Chưa xác định') }} <span class="faint">· {{ detail.next_raise.basis }}</span></p>
          </section>
        </template>

        <HrmCrud
          v-else-if="SUB_DEFS[sub]"
          :key="sub"
          :title="SUB_DEFS[sub].label"
          :item-label="SUB_DEFS[sub].label.toLowerCase()"
          :rows="detail[sub] || []"
          :cols="SUB_DEFS[sub].cols.map(([key, label, type]) => ({ key, label, type }))"
          :fields="subFields"
          :create-fields="sub === 'contracts' ? [...subFields, FILES] : null"
          :can-add="perm.manage"
          :can-edit="perm.manage"
          :can-delete="perm.manage"
          :has-row-actions="sub === 'contracts' && perm.files"
          :create="(b) => hrmApi.subCreate(uid, sub, fixBool(b))"
          :update="(row, b) => hrmApi.subUpdate(sub, row.id, fixBool(b))"
          :destroy="(row) => hrmApi.subDelete(sub, row.id)"
          @changed="refresh"
        >
          <template #row-actions="{ row }">
            <BaseButton v-if="sub === 'contracts' && perm.files" size="sm" variant="ghost" @click="filesOf = { entity: 'hrm_contract', id: row.id, upload: perm.manage }">
              Tệp ({{ row.file_count ?? 0 }})
            </BaseButton>
          </template>
        </HrmCrud>

        <HrmPersonFamily v-else-if="sub === 'family'" :uid="uid" @changed="refresh" />
        <HrmPersonDocs v-else-if="sub === 'documents'" :uid="uid" @changed="refresh" @files="(x) => (filesOf = x)" />
        <HrmPersonTimeline v-else-if="sub === 'decisions'" :uid="uid" :can-manage="perm.manage" @changed="refresh" />
        <AttachmentsPanel v-else-if="sub === 'files'" entity="hrm_profile" :entity-id="uid" :can-upload="perm.hr_sensitive || perm.edit_self" title="Tệp hồ sơ cá nhân" />
      </template>
    </StateView>

    <HrmProfileEdit :open="editOpen" :detail="detail" @close="editOpen = false" @saved="refresh" />
    <HrmGenerateModal :open="genOpen" :user-ids="uid ? [uid] : []" @close="genOpen = false" />
    <BaseModal :open="!!filesOf" title="Tệp đính kèm" @close="filesOf = null; refresh()">
      <AttachmentsPanel v-if="filesOf" :entity="filesOf.entity" :entity-id="filesOf.id" :can-upload="filesOf.upload" />
    </BaseModal>
  </DetailDrawer>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import { fmtDate } from '@/utils/format';
import { hrmApi } from '@/api/hrm';
import HrmCrud from './HrmCrud.vue';
import HrmGenerateModal from './HrmGenerateModal.vue';
import HrmPersonDocs from './HrmPersonDocs.vue';
import HrmPersonFamily from './HrmPersonFamily.vue';
import HrmPersonTimeline from './HrmPersonTimeline.vue';
import HrmProfileEdit from './HrmProfileEdit.vue';
import { NO_ACCESS, PROFILE_GROUPS, SUB_DEFS, WORK_STATUS, WORK_TONE, show } from './hrmShared';

const props = defineProps({
  uid: { type: Number, default: null },
  initialTab: { type: String, default: 'info' }
});
const emit = defineEmits(['close', 'changed']);

const detail = ref(null);
const state = ref('loading');
const error = ref('');
const sub = ref('info');
const editOpen = ref(false);
const genOpen = ref(false);
const filesOf = ref(null);
const contractTypes = ref([]);
const FILES = { key: 'file_ids', label: 'Tệp hợp đồng', type: 'files' };

const user = computed(() => detail.value?.user);
const perm = computed(() => detail.value?.perm || {});
const workStatus = computed(() => detail.value?.profile?.work_status || 'working');
const subTabs = computed(() => [
  { key: 'info', label: 'Thông tin' },
  ...Object.entries(SUB_DEFS).map(([key, d]) => ({ key, label: d.label })),
  ...(perm.value.family ? [{ key: 'family', label: 'Gia đình', count: detail.value?.counts?.dependents }] : []),
  ...(perm.value.documents ? [{ key: 'documents', label: 'Giấy tờ', count: detail.value?.counts?.documents }] : []),
  { key: 'decisions', label: 'Quyết định & tạm nghỉ', count: detail.value?.counts?.decisions },
  ...(perm.value.files ? [{ key: 'files', label: 'Tệp' }] : [])
]);
const subFields = computed(() => (SUB_DEFS[sub.value]?.fields || []).map((fd) =>
  fd.lookup === 'contractTypes' ? { ...fd, options: contractTypes.value } : fd));

function valueOf(fd) {
  const d = detail.value;
  if (fd.key === 'job_position_id') return d.job_position ? `${d.job_position.code} – ${d.job_position.name}` : show(d.profile?.job_position_id);
  if (fd.key === 'leave_reason_id') return show(d.leave_reason);
  const v = fd.source === 'user' ? d.user?.[fd.key] : d.profile?.[fd.key];
  return show(v, fd.type, fd.options);
}
const fixBool = (b) => ('apply_to_profile' in b ? { ...b, apply_to_profile: !!b.apply_to_profile } : b);

async function fetchDetail() {
  const id = props.uid;
  if (!id) return;
  try {
    const res = await hrmApi.person(id);
    if (id !== props.uid) return;
    detail.value = res;
    state.value = 'ready';
  } catch (e) {
    error.value = e.message;
    state.value = e.status === 403 ? 'forbidden' : e.status === 404 ? 'not-found' : 'error';
  }
}
function reload() {
  detail.value = null;
  state.value = 'loading';
  fetchDetail();
}
async function refresh() {
  await fetchDetail();
  emit('changed');
}

watch(() => props.uid, (v) => {
  if (!v) return;
  sub.value = props.initialTab;
  reload();
}, { immediate: true });

onMounted(async () => {
  try {
    contractTypes.value = (await hrmApi.contractTypes.list(0)).map((x) => ({ value: x.id, label: x.name }));
  } catch { /* danh mục không bắt buộc: vẫn nhập được tên loại hợp đồng */ }
});
</script>

<style scoped>
.pd-bar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }
.pd-grow { flex: 1; }
.pd-sec { margin-bottom: 18px; }
.pd-sec h4 { font-size: 13.5px; margin-bottom: 8px; padding-bottom: 6px; border-bottom: 1px solid var(--border); }
.pd-kv { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 16px; margin: 0; }
.pd-kv dt { font-size: 12px; color: var(--ink-faint); }
.pd-kv dd { margin: 0; overflow-wrap: anywhere; }
@media (max-width: 640px) { .pd-kv { grid-template-columns: 1fr; } }
</style>

<template>
  <DetailDrawer :open="!!uid" :width="900" @close="$emit('close')">
    <template #header>
      <div>
        <h3 style="font-size: 17px; margin: 0">{{ user?.full_name || 'Hồ sơ nhân sự' }}</h3>
        <div v-if="user" class="faint">{{ [user.employee_code, user.department_name, user.title || user.position_name].filter(Boolean).join(' · ') }}</div>
      </div>
    </template>

    <StateView :state="state" :message="error" @retry="reload">
      <template v-if="detail">
        <div class="pd-bar">
          <StatusChip v-if="user.status && user.status !== 'active'" tone="cancelled">Tài khoản đã khóa</StatusChip>
          <StatusChip v-if="detail.counts?.changes_pending" tone="info">{{ detail.counts.changes_pending }} đề xuất chờ duyệt</StatusChip>
          <span class="pd-grow" />
          <BaseButton v-if="perm.manage" size="sm" variant="secondary" @click="genOpen = true"><AppIcon name="fileDown" :size="14" /><span>Tạo văn bản</span></BaseButton>
          <BaseButton v-if="canHandover" size="sm" variant="secondary" @click="handoverOpen = true"><AppIcon name="send" :size="14" /><span>Bàn giao</span></BaseButton>
          <BaseButton size="sm" variant="secondary" @click="printOpen = true"><AppIcon name="printer" :size="14" /><span>In</span></BaseButton>
          <BaseButton v-if="perm.manage || perm.edit_self" size="sm" @click="editOpen = true"><AppIcon name="edit" :size="14" /><span>Cập nhật</span></BaseButton>
        </div>

        <HrmPersonSummary :detail="detail" @position="(id) => setQuery({ tab: 'positions', pos: id, uid: '', ptab: '' })" />

        <SubNav :model-value="sub" :tabs="subTabs" aria-label="Thẻ hồ sơ" @update:model-value="(v) => (sub = v)" />

        <template v-if="sub === 'info'">
          <section v-for="g in PROFILE_GROUPS" :key="g.key" class="pd-sec">
            <h4>{{ g.label }} <StatusChip v-if="g.sensitive" tone="danger">Nhạy cảm</StatusChip></h4>
            <p v-if="g.sensitive" class="faint">Chỉ chính chủ và cán bộ được cấp quyền quản lý hồ sơ xem được.</p>
            <p v-if="g.sensitive && !perm.sensitive" class="faint"><b>{{ NO_ACCESS }}</b></p>
            <dl v-else class="pd-kv">
              <div v-for="[label, value] in profileRows(detail, g)" :key="label">
                <dt>{{ label }}</dt>
                <dd>{{ value }}</dd>
              </div>
            </dl>
          </section>
          <section v-for="[name, list] in customGroups(detail.custom)" :key="name" class="pd-sec">
            <h4>{{ name }}</h4>
            <dl class="pd-kv">
              <div v-for="c in list" :key="c.id">
                <dt>{{ c.label }} <StatusChip v-if="c.sensitive" tone="danger">Nhạy cảm</StatusChip></dt>
                <dd>{{ show(c.value, c.field_type) }}</dd>
              </div>
            </dl>
          </section>
        </template>

        <HrmEmailChange v-if="sub === 'info' && canSeePrivate" :uid="uid" @changed="refresh" />

        <p v-if="sub === 'salary'" class="info-banner">
          Hiện hưởng: <b>{{ detail.profile?.rank_title || '—' }}</b><template v-if="detail.profile?.salary_step"> bậc {{ detail.profile.salary_step }}</template><template v-if="detail.profile?.salary_coef">, hệ số {{ detail.profile.salary_coef }}</template><template v-if="detail.profile?.step_date"> từ {{ fmtDate(detail.profile.step_date) }}</template>.
          Nâng bậc dự kiến: <b :class="raiseClass(detail.next_raise?.date)">{{ fmtDate(detail.next_raise?.date) }}</b> ({{ detail.next_raise?.basis }}).
          <br />Nâng bậc định kỳ: chuyên viên / ngạch trình độ đại học trở lên 3 năm, nhân viên / ngạch thấp hơn 2 năm; người lao động HĐ theo NĐ 111 đủ 36 tháng (QĐ 03/QĐ-BQLDA-HCTH Điều 4).
          Chu kỳ cấu hình tại Danh mục &amp; cấu hình. Quyết định nâng lương, thâm niên vượt khung tự ghi mốc tại đây khi có hiệu lực.
        </p>

        <template v-if="sub === 'leave'">
          <!-- Số liệu quỹ phép do phân hệ Nghỉ phép tính (`leave` trong phản hồi hồ sơ), không tính lại ở đây. -->
          <section v-if="leave" class="lv-box">
            <h4 class="sec-h">Quỹ phép năm {{ leave.year }}</h4>
            <dl class="lv-list">
              <template v-for="l in leaveLines" :key="l.k">
                <dt>{{ l.k }}</dt>
                <dd class="tabular" :class="{ strong: l.strong }">{{ l.v }}</dd>
              </template>
            </dl>
            <p class="faint">Đơn vị: ngày. “Chờ duyệt” đã trừ khỏi số khả dụng nhưng chưa trừ khỏi “Còn lại”.</p>
          </section>
          <p v-else class="faint">Chưa có số liệu quỹ phép cho người này.</p>
          <p>
            <RouterLink :to="{ path: '/timeoff', query: { tab: 'balances', q: personName } }">Mở Quỹ phép của người này</RouterLink>
            ·
            <RouterLink :to="{ path: '/timeoff', query: { scope: 'all', q: personName } }">Mở Đơn nghỉ phép của người này</RouterLink>
          </p>
        </template>
        <HrmPersonViolations v-else-if="sub === 'violations'" :uid="uid" />
        <HrmPersonChanges v-else-if="sub === 'changes'" :uid="uid" @open="(id) => setQuery({ tab: 'changes', change: id, uid: '', ptab: '' })" />
        <HrmCrud
          v-else-if="SUB_DEFS[sub]"
          :key="sub"
          :title="SUB_DEFS[sub].label"
          :item-label="SUB_DEFS[sub].label.toLowerCase()"
          :rows="detail[sub] || []"
          :cols="SUB_DEFS[sub].cols"
          :scroll-x="sub === 'contracts' || sub === 'salary' ? 820 : 560"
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
            <BaseButton v-if="sub === 'contracts' && perm.manage" size="sm" variant="ghost" @click="sendContract(row)">Gửi thư</BaseButton>
          </template>
        </HrmCrud>

        <HrmPersonFamily v-else-if="sub === 'family'" :uid="uid" @changed="refresh" @open-change="(id) => setQuery({ tab: 'changes', change: id, uid: '', ptab: '' })" />
        <HrmPersonDocs v-else-if="sub === 'documents'" :uid="uid" @changed="refresh" @files="(x) => (filesOf = x)" @open-change="(id) => setQuery({ tab: 'changes', change: id, uid: '', ptab: '' })" />
        <HrmPersonTimeline v-else-if="sub === 'decisions'" :uid="uid" :can-manage="perm.manage" @changed="refresh" @open-decision="(id) => setQuery({ tab: 'decisions', dec: id, uid: '', ptab: '' })" />
        <template v-else-if="sub === 'files'">
          <p class="faint">Bản chụp, văn bản sinh từ mẫu trong hồ sơ. Chỉ chính chủ và cán bộ được cấp quyền quản lý hồ sơ xem được.</p>
          <AttachmentsPanel entity="hrm_profile" :entity-id="uid" :can-upload="perm.hr_sensitive || perm.edit_self" title="Tệp khác trong hồ sơ" />
        </template>
      </template>
    </StateView>

    <HrmHandoverModal :open="handoverOpen" :uid="uid" :name="personName" @close="handoverOpen = false" @done="refresh" />
    <HrmPersonPrint :open="printOpen" :detail="detail" @close="printOpen = false" />
    <HrmProfileEdit :open="editOpen" :detail="detail" @close="editOpen = false" @saved="refresh" />
    <HrmGenerateModal :open="genOpen" :user-ids="uid ? [uid] : []" @close="genOpen = false" />
    <HrmSendModal :target="mailTarget" @close="mailTarget = null" />
    <BaseModal :open="!!filesOf" title="Tệp đính kèm" @close="filesOf = null; refresh()">
      <AttachmentsPanel v-if="filesOf" :entity="filesOf.entity" :entity-id="filesOf.id" :can-upload="filesOf.upload" @loaded="(list) => (signFile = list.find((f) => /\.pdf$/i.test(f.original_name)) || null)" />
      <p v-if="signFile && perm.manage && filesOf?.entity === 'hrm_contract'">
        <RouterLink :to="{ path: '/esign', query: { new: 1, file_id: signFile.id, title: `Hợp đồng lao động – ${personName}`, source_type: 'hrm_contract', source_id: filesOf.id } }">Trình ký tệp PDF này</RouterLink>
      </p>
    </BaseModal>
  </DetailDrawer>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import HrmSendModal from './HrmSendModal.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import { fmtDate } from '@/utils/format';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { hrmApi } from '@/api/hrm';
import HrmCrud from './HrmCrud.vue';
import HrmGenerateModal from './HrmGenerateModal.vue';
import HrmHandoverModal from './HrmHandoverModal.vue';
import HrmEmailChange from './HrmEmailChange.vue';
import HrmPersonViolations from './HrmPersonViolations.vue';
import { useToastStore } from '@/stores/toast';
import { useAuthStore } from '@/stores/auth';
import HrmPersonChanges from './HrmPersonChanges.vue';
import HrmPersonDocs from './HrmPersonDocs.vue';
import HrmPersonFamily from './HrmPersonFamily.vue';
import HrmPersonPrint from './HrmPersonPrint.vue';
import HrmPersonSummary from './HrmPersonSummary.vue';
import HrmPersonTimeline from './HrmPersonTimeline.vue';
import HrmProfileEdit from './HrmProfileEdit.vue';
import { NO_ACCESS, PROFILE_GROUPS, SUB_DEFS, customGroups, profileRows, raiseClass, show } from './hrmShared';

const props = defineProps({
  uid: { type: Number, default: null },
  initialTab: { type: String, default: 'info' }
});
const emit = defineEmits(['close', 'changed']);

// Quỹ phép: hiện đúng các mục của bản cũ. Số ngày có thể là 0,5 nên giữ nguyên số máy chủ trả,
// chỉ đổi dấu thập phân sang dấu phẩy cho đúng cách viết tiếng Việt.
const leave = computed(() => detail.value && detail.value.leave);
const personName = computed(() => (detail.value && detail.value.user && detail.value.user.full_name) || '');
const dayNum = (v) => (v === null || v === undefined ? '—' : String(v).replace('.', ','));
const leaveLines = computed(() => {
  const l = leave.value;
  if (!l) return [];
  const huong = [l.base ? `cơ bản ${dayNum(l.base)}` : '', l.seniority ? `thâm niên ${dayNum(l.seniority)}` : '']
    .filter(Boolean)
    .join(' + ');
  return [
    { k: 'Phép được hưởng', v: huong ? `${dayNum(l.annual)} (${huong})` : dayNum(l.annual) },
    { k: 'Năm trước chuyển sang', v: dayNum(l.carried_over) },
    { k: 'Điều chỉnh', v: dayNum(l.adjustment) },
    { k: 'Tổng quỹ', v: dayNum(l.total), strong: true },
    { k: 'Đã nghỉ', v: dayNum(l.used) },
    { k: 'Chờ duyệt', v: dayNum(l.pending) },
    { k: 'Còn lại', v: dayNum(l.remaining), strong: true }
  ];
});

const detail = ref(null);
const state = ref('loading');
const error = ref('');
const sub = ref('info');
const editOpen = ref(false);
const genOpen = ref(false);
const printOpen = ref(false);
// `handover=1`: mở thẳng hộp bàn giao từ quy trình nghỉ việc, sau khi ngăn hồ sơ đã hiện (hộp nằm trên ngăn).
const handoverOpen = ref(false);
let handoverAsked = new URLSearchParams(window.location.search).get('handover') === '1';
const auth = useAuthStore();
// Máy chủ kiểm lại; ẩn nút với chính mình vì không tự thu hồi quyền được.
const canHandover = computed(() => auth.hasPerm('admin.handover.manage') && props.uid !== Number(auth.user?.id));
const { setQuery } = useUrlQuery();
const filesOf = ref(null);
const signFile = ref(null);
watch(filesOf, () => { signFile.value = null; });
const toast = useToastStore();
// Khối riêng tư (đổi email, vi phạm): chính chủ hoặc người có quyền xem dữ liệu nhạy cảm; máy chủ kiểm lại.
const canSeePrivate = computed(() => perm.value.hr_sensitive || props.uid === Number(auth.user?.id));
const mailTarget = ref(null);
function sendContract(row) {
  mailTarget.value = { what: 'hợp đồng', send: (attach) => hrmApi.sendContract(row.id, attach) };
}
const contractTypes = ref([]);
const FILES = { key: 'file_ids', label: 'Tệp hợp đồng', type: 'files' };

const user = computed(() => detail.value?.user);
const perm = computed(() => detail.value?.perm || {});
const subTabs = computed(() => [
  { key: 'info', label: 'Thông tin' },
  ...Object.entries(SUB_DEFS).map(([key, d]) => ({ key, label: d.label })),
  { key: 'leave', label: 'Nghỉ phép' },
  ...(perm.value.family ? [{ key: 'family', label: 'Gia đình', count: detail.value?.counts?.dependents }] : []),
  ...(perm.value.documents ? [{ key: 'documents', label: 'Giấy tờ', count: detail.value?.counts?.documents }] : []),
  { key: 'decisions', label: 'Quyết định & tạm nghỉ', count: detail.value?.counts?.decisions },
  ...(perm.value.changes ? [{ key: 'changes', label: 'Đề xuất cập nhật', count: detail.value?.counts?.changes_pending }] : []),
  ...(canSeePrivate.value ? [{ key: 'violations', label: 'Vi phạm' }] : []),
  ...(perm.value.files ? [{ key: 'files', label: 'Tệp' }] : [])
]);
const subFields = computed(() => (SUB_DEFS[sub.value]?.fields || []).map((fd) =>
  fd.lookup === 'contractTypes' ? { ...fd, options: contractTypes.value } : fd));

const fixBool = (b) => ('apply_to_profile' in b ? { ...b, apply_to_profile: !!b.apply_to_profile } : b);

async function fetchDetail() {
  const id = props.uid;
  if (!id) return;
  try {
    const res = await hrmApi.person(id);
    if (id !== props.uid) return;
    detail.value = res;
    state.value = 'ready';
    if (handoverAsked) {
      handoverAsked = false;
      setTimeout(() => { handoverOpen.value = true; }, 300);
    }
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
  printOpen.value = false;
  if (!v) return;
  sub.value = props.initialTab || 'info';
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
.lv-box { margin-bottom: 14px; }
.lv-list { display: grid; grid-template-columns: max-content auto; gap: 6px 18px; margin: 0 0 8px; font-size: 13.5px; }
.lv-list dt { color: var(--ink-soft); }
.lv-list dd { margin: 0; text-align: right; }
.lv-list dd.strong { font-weight: 700; }
@media (max-width: 640px) { .pd-kv { grid-template-columns: 1fr; } }
</style>

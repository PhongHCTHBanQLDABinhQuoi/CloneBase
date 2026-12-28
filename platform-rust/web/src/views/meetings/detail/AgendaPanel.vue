<template>
  <div class="mt-stack">
    <div class="mt-between">
      <div class="mt-row">
        <h4 class="mt-h">Chương trình ({{ m.agenda_minutes || 0 }}<template v-if="meetingMinutes">/{{ meetingMinutes }}</template> phút)</h4>
        <StatusChip v-if="agendaOver" tone="danger">Vượt thời lượng cuộc họp</StatusChip>
      </div>
      <BaseButton v-if="m.perm.agenda" variant="secondary" size="sm" @click="openAgenda(null)">Thêm mục</BaseButton>
    </div>
    <p v-if="!m.agenda?.length && !m.perm.agenda" class="faint">Chưa có chương trình chi tiết.</p>
    <div v-for="(a, i) in m.agenda || []" :key="a.id" class="mt-card mt-between">
      <div>
        <div class="mt-title-cell">{{ i + 1 }}. {{ a.title }}</div>
        <div class="faint">
          {{ a.presenter_name || a.presenter_text || 'Chưa phân người trình bày' }}<template v-if="a.duration_min"> · {{ a.duration_min }} phút</template>
        </div>
        <div v-if="a.note" class="faint mt-pre">{{ a.note }}</div>
      </div>
      <div v-if="m.perm.agenda" class="mt-row">
        <button type="button" class="mt-link" :disabled="i === 0" aria-label="Chuyển lên" @click="move(i, -1)"><AppIcon name="arrowUp" :size="14" /></button>
        <button type="button" class="mt-link" :disabled="i === m.agenda.length - 1" aria-label="Chuyển xuống" @click="move(i, 1)"><AppIcon name="arrowDown" :size="14" /></button>
        <button type="button" class="mt-link" @click="openAgenda(a)">Sửa</button>
        <button type="button" class="mt-link" @click="removeAgenda(a)">Xóa</button>
      </div>
    </div>

    <div class="mt-between">
      <h4 class="mt-h">Chuẩn bị trước họp</h4>
      <BaseButton v-if="m.perm.prep && m.status === 'scheduled'" variant="secondary" size="sm" @click="openPrep(null)">Giao chuẩn bị</BaseButton>
    </div>
    <p v-if="!m.prep?.length" class="faint">Chưa có yêu cầu chuẩn bị.</p>
    <div v-for="p in m.prep || []" :key="p.id" class="mt-card mt-between">
      <div>
        <div class="mt-title-cell mt-pre">{{ p.content }}</div>
        <div class="faint">
          {{ p.user_name }}<template v-if="p.due_at"> · hạn {{ fmtDateTime(p.due_at) }}</template><template v-if="p.agenda_title"> · mục: {{ p.agenda_title }}</template>
        </div>
        <div v-if="p.done_note" class="faint">Ghi chú: {{ p.done_note }}</div>
      </div>
      <div class="mt-row">
        <StatusChip :tone="p.status === 'done' ? 'done' : p.overdue ? 'danger' : 'review'">{{ p.status === 'done' ? 'Đã xong' : p.overdue ? 'Quá hạn' : 'Đang chuẩn bị' }}</StatusChip>
        <BaseButton v-if="p.can_done" variant="ok" size="sm" @click="done(p)">Đã chuẩn bị</BaseButton>
        <button v-if="p.can_undo" type="button" class="mt-link" @click="undo(p)">Hoàn tác</button>
        <template v-if="m.perm.prep">
          <button type="button" class="mt-link" @click="openPrep(p)">Sửa</button>
          <button type="button" class="mt-link" @click="removePrep(p)">Xóa</button>
        </template>
      </div>
    </div>

    <BaseModal :open="ag.open" :title="ag.id ? 'Sửa mục chương trình' : 'Thêm mục chương trình'" @close="ag.open = false">
      <div class="field-group"><label>Nội dung *</label><NInput v-model:value="ag.title" type="textarea" :rows="2" maxlength="1000" /></div>
      <div class="field-row">
        <div class="field-group"><label>Người trình bày</label><UserSelect v-model="ag.presenter_id" /></div>
        <div class="field-group"><label>Hoặc đơn vị / người ngoài</label><NInput v-model:value="ag.presenter_text" maxlength="300" /></div>
      </div>
      <div class="field-group"><label>Thời lượng (phút)</label><NInputNumber v-model:value="ag.duration_min" :min="0" :max="1440" /></div>
      <div class="field-group"><label>Ghi chú</label><NInput v-model:value="ag.note" type="textarea" :rows="2" maxlength="2000" /></div>
      <template #footer>
        <BaseButton variant="ghost" @click="ag.open = false">Đóng</BaseButton>
        <BaseButton :loading="busy" :disabled="!ag.title.trim()" @click="saveAgenda">Lưu</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="pr.open" :title="pr.id ? 'Sửa yêu cầu chuẩn bị' : 'Giao chuẩn bị'" @close="pr.open = false">
      <div class="field-group"><label>Người chuẩn bị *</label><UserSelect v-model="pr.user_id" /></div>
      <div class="field-group"><label>Nội dung cần chuẩn bị *</label><NInput v-model:value="pr.content" type="textarea" :rows="3" maxlength="3000" /></div>
      <div class="field-row">
        <div class="field-group"><label>Hạn hoàn thành</label><input v-model="pr.due_at" type="datetime-local" class="mt-input" /></div>
        <div class="field-group"><label>Thuộc mục chương trình</label><NSelect v-model:value="pr.agenda_item_id" clearable :options="agendaOpts" /></div>
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="pr.open = false">Đóng</BaseButton>
        <BaseButton :loading="busy" :disabled="!pr.user_id || !pr.content.trim()" @click="savePrep">Lưu</BaseButton>
      </template>
    </BaseModal>
    <BaseModal :open="dn.open" title="Xác nhận đã chuẩn bị" @close="dn.open = false">
      <p class="mt-pre">{{ dn.content }}</p>
      <div class="field-group"><label>Ghi chú</label><NInput v-model:value="dn.note" type="textarea" :rows="3" maxlength="2000" /></div>
      <div class="field-group">
        <label for="mt-prep-files">Tài liệu kèm theo (đưa vào Tài liệu họp)</label>
        <input id="mt-prep-files" :key="dn.id" type="file" multiple @change="(e) => (dn.files = Array.from(e.target.files || []))" />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="dn.open = false">Đóng</BaseButton>
        <BaseButton :loading="busy" @click="saveDone">Xác nhận</BaseButton>
      </template>
    </BaseModal>
    <ConfirmModal v-bind="confirm.bind.value" @close="confirm.close" @confirm="confirm.confirm" />
  </div>
</template>

<script setup>
import { computed, reactive } from 'vue';
import { NInput, NInputNumber, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { meetingsApi } from '@/api/meetings';
import { fmtDateTime } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { useAct, useConfirm } from '../util';

const props = defineProps({ m: { type: Object, required: true } });
const emit = defineEmits(['reload']);
const { busy, run } = useAct();
const confirm = useConfirm();

const ag = reactive({ open: false, id: null, title: '', presenter_id: null, presenter_text: '', duration_min: null, note: '' });
const dn = reactive({ open: false, id: null, content: '', note: '', files: [] });
const pr = reactive({ open: false, id: null, user_id: null, content: '', due_at: '', agenda_item_id: null });
const agendaOpts = computed(() => (props.m.agenda || []).map((a) => ({ value: a.id, label: a.title })));
const meetingMinutes = computed(() => {
  if (!props.m.start_at || !props.m.end_at) return 0;
  const s = new Date(String(props.m.start_at).replace(' ', 'T')).getTime();
  const e = new Date(String(props.m.end_at).replace(' ', 'T')).getTime();
  return Number.isFinite(s) && Number.isFinite(e) && e > s ? Math.round((e - s) / 60000) : 0;
});
const agendaOver = computed(() => meetingMinutes.value > 0 && Number(props.m.agenda_minutes || 0) > meetingMinutes.value);

async function act(fn, msg) {
  const ok = await run(fn, msg);
  if (ok) emit('reload');
  return ok;
}

function openAgenda(a) {
  Object.assign(ag, {
    open: true, id: a?.id || null, title: a?.title || '', presenter_id: a?.presenter_id || null,
    presenter_text: a?.presenter_text || '', duration_min: a?.duration_min ?? null, note: a?.note || ''
  });
}
async function saveAgenda() {
  const body = {
    title: ag.title.trim(), presenter_id: ag.presenter_id, presenter_text: ag.presenter_text,
    duration_min: ag.duration_min, note: ag.note
  };
  if (await act(() => (ag.id ? meetingsApi.updateAgenda(ag.id, body) : meetingsApi.addAgenda(props.m.id, body)), 'Đã lưu')) ag.open = false;
}
function move(i, step) {
  const ids = props.m.agenda.map((a) => a.id);
  [ids[i], ids[i + step]] = [ids[i + step], ids[i]];
  act(() => meetingsApi.reorderAgenda(props.m.id, ids));
}
function removeAgenda(a) {
  confirm.ask({ title: 'Xóa mục chương trình', message: a.title, okText: 'Xóa', danger: true }, () => act(() => meetingsApi.deleteAgenda(a.id), 'Đã xóa'));
}

function openPrep(p) {
  Object.assign(pr, {
    open: true, id: p?.id || null, user_id: p?.user_id || null, content: p?.content || '',
    due_at: p?.due_at ? p.due_at.slice(0, 16).replace(' ', 'T') : '', agenda_item_id: p?.agenda_item_id || null
  });
}
async function savePrep() {
  const body = { user_id: pr.user_id, content: pr.content.trim(), due_at: pr.due_at, agenda_item_id: pr.agenda_item_id };
  if (await act(() => (pr.id ? meetingsApi.updatePrep(pr.id, body) : meetingsApi.addPrep(props.m.id, body)), 'Đã lưu')) pr.open = false;
}
function done(p) {
  Object.assign(dn, { open: true, id: p.id, content: p.content, note: '', files: [] });
}
async function saveDone() {
  const ok = await act(async () => {
    const up = dn.files.length ? await api.upload(dn.files) : [];
    return meetingsApi.prepDone(dn.id, { note: dn.note.trim(), file_ids: (up || []).map((x) => x.id) });
  }, 'Đã xác nhận');
  if (ok) dn.open = false;
}
function undo(p) { act(() => meetingsApi.prepUndo(p.id), 'Đã hoàn tác'); }
function removePrep(p) {
  confirm.ask({ title: 'Xóa yêu cầu chuẩn bị', message: p.content, okText: 'Xóa', danger: true }, () => act(() => meetingsApi.deletePrep(p.id), 'Đã xóa'));
}
</script>

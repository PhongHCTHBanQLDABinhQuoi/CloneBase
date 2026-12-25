<template>
  <HrmFormModal
    :open="open"
    :title="isManage ? 'Cập nhật hồ sơ' : 'Cập nhật thông tin của tôi'"
    :fields="fields"
    :initial="initial"
    :saving="busy"
    width="780px"
    @close="$emit('close')"
    @submit="submit"
  />
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { hrmApi } from '@/api/hrm';
import HrmFormModal from './HrmFormModal.vue';
import { PROFILE_GROUPS, diffBody, useAction } from './hrmShared';

const props = defineProps({
  open: { type: Boolean, default: false },
  detail: { type: Object, default: null }
});
const emit = defineEmits(['close', 'saved']);
const { busy, run } = useAction();
const lookups = ref({ positions: [], leaveReasons: [] });

const isManage = computed(() => !!props.detail?.perm?.manage);
const BOOL_OPTS = [{ value: 1, label: 'Có' }, { value: 0, label: 'Không' }];

const fields = computed(() => {
  const d = props.detail;
  if (!d) return [];
  const policy = d.policy || {};
  const allowed = (k) => isManage.value || (policy[k] && policy[k] !== 'none');
  const hint = (k) => (isManage.value ? '' : policy[k] === 'direct' ? 'sửa thẳng' : ''); // trường phải duyệt ghi ở nhãn
  const mark = (k, label) => (!isManage.value && policy[k] === 'approval' ? `${label} (cần duyệt)` : label);
  const out = [];
  for (const g of PROFILE_GROUPS) {
    // Trường nhạy cảm: HR cần đúng quyền (hr_sensitive); chính chủ đề nghị theo chính sách.
    if (g.sensitive && isManage.value && !d.perm.hr_sensitive) continue;
    for (const fd of g.fields) {
      if (!allowed(fd.key)) continue;
      out.push({ ...fd, label: mark(fd.key, fd.label), group: g.label, hint: hint(fd.key), options: fd.lookup ? lookups.value[fd.lookup] : fd.options });
    }
  }
  for (const c of d.custom || []) {
    const key = `cf_${c.id}`;
    if (!allowed(key) || (c.sensitive && isManage.value && !d.perm.hr_sensitive)) continue;
    const opts = (c.options || []).map((o) => ({ value: o, label: o }));
    out.push({
      key, custom: c.id, label: mark(key, c.label), hint: hint(key), group: c.group_name || 'Trường tùy chỉnh',
      required: isManage.value && !!Number(c.required),
      type: c.field_type === 'bool' ? 'select' : c.field_type,
      options: c.field_type === 'bool' ? BOOL_OPTS : opts
    });
  }
  if (!isManage.value) out.push({ key: 'request_note', label: 'Ghi chú gửi Phòng HCTH', type: 'textarea', group: 'Gửi duyệt' });
  return out;
});

const initial = computed(() => {
  const d = props.detail;
  if (!d) return {};
  const out = {};
  for (const fd of fields.value) {
    if (fd.key === 'request_note') continue;
    let v = fd.custom ? (d.custom || []).find((c) => c.id === fd.custom)?.value : fd.source === 'user' ? d.user?.[fd.key] : d.profile?.[fd.key];
    if (v === '' || v === undefined) v = null;
    if (v !== null && fd.type === 'number') v = Number(v);
    if (v !== null && fd.type === 'date') v = String(v).slice(0, 10);
    if (v === null && fd.type === 'multiselect') v = [];
    out[fd.key] = v;
  }
  return out;
});

watch(() => props.open, async (v) => {
  if (!v) return;
  const [p, l] = await Promise.allSettled([hrmApi.positions(), hrmApi.leaveReasons.list(0)]);
  lookups.value = {
    positions: p.status === 'fulfilled' ? (p.value?.rows || []).map((x) => ({ value: x.id, label: `${x.code} – ${x.name}` })) : [],
    leaveReasons: l.status === 'fulfilled' ? (l.value || []).map((x) => ({ value: x.id, label: x.name })) : []
  };
});

async function submit(model) {
  const { request_note: note, ...values } = model;
  const changed = diffBody(initial.value, values);
  const body = {};
  const custom = {};
  for (const [k, v] of Object.entries(changed)) {
    if (k.startsWith('cf_')) custom[k.slice(3)] = v;
    else body[k] = v;
  }
  if (Object.keys(custom).length) body.custom = custom;
  if (!Object.keys(body).length) return emit('close');
  if (isManage.value) {
    // Máy chủ chỉ kiểm "bắt buộc" trên trường được gửi ⇒ gửi đủ các trường tùy chỉnh đang hiện.
    const all = Object.fromEntries(fields.value.filter((fd) => fd.custom).map((fd) => [String(fd.custom), values[fd.key] ?? null]));
    if (Object.keys(all).length) body.custom = all;
    body.check_required = true;
  }
  if (note) body.request_note = note;
  const ok = await run(
    () => hrmApi.updatePerson(props.detail.user.id, body),
    (r) => [r?.changed?.length && `Đã cập nhật: ${r.changed.join(', ')}`, r?.pending?.length && `Đã gửi duyệt: ${r.pending.join(', ')}`].filter(Boolean).join('. ') || 'Đã cập nhật hồ sơ.' 
  );
  if (ok) {
    emit('saved');
    emit('close');
  }
}
</script>

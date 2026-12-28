<template>
  <StateView :state="error ? 'error' : cfg ? 'ready' : 'loading'" :message="error" @retry="load">
    <div v-if="cfg">
      <section class="rc-sec" aria-label="Ngưỡng và thời hạn">
        <div class="rc-sec-head"><span class="rc-sec-kicker">Ngưỡng, thời hạn</span></div>
        <div class="field-row">
          <div v-for="f in NUMS" :key="f.key" class="field-group"><label>{{ f.label }}</label><NInputNumber v-model:value="cfg[f.key]" :min="f.min" :max="f.max" /></div>
        </div>
        <NCheckbox v-model:checked="cfg.priority_for_hdld">Cộng điểm ưu tiên cả với ký hợp đồng lao động</NCheckbox>
        <div class="field-group" style="margin-top: 10px"><label>Điện thoại liên hệ</label><NInput v-model:value="cfg.contact_phone" maxlength="40" /></div>
        <div class="field-group"><label>Ghi chú căn cứ</label><NInput v-model:value="cfg.notes" type="textarea" :rows="3" maxlength="2000" /></div>
        <BaseButton size="sm" :loading="busy === 'cfg'" @click="save('cfg', { cfg })">Lưu ngưỡng, thời hạn</BaseButton>
      </section>

      <section v-if="approval" class="rc-sec" aria-label="Phê duyệt kết quả">
        <div class="rc-sec-head"><span class="rc-sec-kicker">Phê duyệt kết quả</span></div>
        <NCheckbox :checked="approval.enabled" :disabled="!approval.can_change || busy === 'approval'" @update:checked="saveApproval">Giám đốc phê duyệt kết quả trúng tuyển trước khi thông báo</NCheckbox>
      </section>

      <section class="rc-sec" aria-label="Đối tượng ưu tiên">
        <div class="rc-sec-head">
          <span class="rc-sec-kicker">Đối tượng ưu tiên</span>
          <BaseButton variant="secondary" size="sm" @click="priorities.push({ code: '', label: '', points: 0 })">Thêm dòng</BaseButton>
        </div>
        <div class="rc-list">
          <div v-for="(p, i) in priorities" :key="i" class="rc-item">
            <NInput v-model:value="p.code" placeholder="Mã" maxlength="20" style="width: 90px" />
            <NInput v-model:value="p.label" placeholder="Đối tượng" type="textarea" :autosize="{ minRows: 1, maxRows: 4 }" maxlength="1000" class="rc-item-main" />
            <NInputNumber v-model:value="p.points" :min="0" :max="20" :show-button="false" style="width: 80px" />
            <BaseButton variant="ghost" size="sm" @click="priorities.splice(i, 1)">Bỏ</BaseButton>
          </div>
        </div>
        <BaseButton size="sm" style="margin-top: 10px" :loading="busy === 'prio'" @click="save('prio', { priorities })">Lưu đối tượng ưu tiên</BaseButton>
      </section>

      <section class="rc-sec" aria-label="Mẫu thư">
        <div class="rc-sec-head">
          <span class="rc-sec-kicker">Mẫu thư gửi ứng viên</span>
          <StatusChip :tone="rc.meta?.mail_configured ? 'done' : 'warn'">
            {{ rc.meta?.mail_configured ? 'Máy chủ thư đã cấu hình' : 'Máy chủ thư chưa cấu hình' }}
          </StatusChip>
        </div>
        <div class="rc-hint">Biến dùng được: <span v-for="(label, k) in vars" :key="k" class="mono" :title="label" v-text="`{{${k}}} `" /></div>
        <div v-for="t in TEMPLATES" :key="t.key" style="margin-top: 12px">
          <template v-if="templates[t.key]">
            <div class="field-group"><label>{{ t.label }} – tiêu đề</label><NInput v-model:value="templates[t.key].subject" maxlength="250" /></div>
            <div class="field-group"><label>{{ t.label }} – nội dung</label><NInput v-model:value="templates[t.key].body" type="textarea" :autosize="{ minRows: 4, maxRows: 12 }" maxlength="5000" /></div>
          </template>
        </div>
        <BaseButton size="sm" :loading="busy === 'tpl'" @click="save('tpl', { templates })">Lưu mẫu thư</BaseButton>
      </section>

      <section class="rc-sec" aria-label="Lý do loại hồ sơ">
        <div class="rc-sec-head">
          <span class="rc-sec-kicker">Lý do loại hồ sơ</span>
          <BaseButton variant="secondary" size="sm" @click="reasons.push({ id: null, name: '', active: 1, sort_order: reasons.length })">Thêm lý do</BaseButton>
        </div>
        <div class="rc-list">
          <div v-for="(r, i) in reasons" :key="r.id || `new-${i}`" class="rc-item">
            <NInput v-model:value="r.name" maxlength="300" class="rc-item-main" placeholder="Lý do" />
            <NCheckbox :checked="!!r.active" @update:checked="(v) => (r.active = v ? 1 : 0)">Đang dùng</NCheckbox>
            <BaseButton size="sm" variant="secondary" @click="saveReason(r)">Lưu</BaseButton>
            <BaseButton size="sm" variant="ghost" @click="removeReason(r, i)">Xóa</BaseButton>
          </div>
        </div>
      </section>

      <section v-if="retention" class="rc-sec" aria-label="Thời hạn lưu dữ liệu ứng viên">
        <div class="rc-sec-head"><span class="rc-sec-kicker">Thời hạn lưu dữ liệu ứng viên</span></div>
        <p class="rc-hint" style="font-size: 13px">
          Lưu {{ retention.months }} tháng sau khi đợt kết thúc. Đang có <b>{{ retention.due }}</b> hồ sơ không trúng tuyển quá hạn; đã ẩn danh {{ retention.anonymized }} hồ sơ.
        </p>
        <BaseButton size="sm" variant="danger" :disabled="!retention.due" :loading="busy === 'ret'" @click="runRetention">Ẩn danh hồ sơ quá hạn</BaseButton>
      </section>
    </div>
  </StateView>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { NCheckbox, NInput, NInputNumber } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import { errText } from './recruitShared';
import { useRecruit } from './useRecruit';

const rc = useRecruit();
const NUMS = [
  { key: 'pass_score', label: 'Điểm tối thiểu vòng cuối', min: 0, max: 100 },
  { key: 'round1_pass_percent', label: 'Tỷ lệ đạt vòng 1 (%)', min: 0, max: 100 },
  { key: 'apply_min_days', label: 'Thời hạn nhận hồ sơ tối thiểu (ngày)', min: 0, max: 365 },
  { key: 'complete_days', label: 'Thời hạn hoàn thiện hồ sơ (ngày)', min: 1, max: 365 },
  { key: 'retention_months', label: 'Thời hạn lưu dữ liệu ứng viên (tháng)', min: 1, max: 120 }
];
const TEMPLATES = [
  { key: 'invite', label: 'Thư mời' },
  { key: 'result_pass', label: 'Thư báo trúng tuyển' },
  { key: 'result_fail', label: 'Thư báo không trúng tuyển' }
];

const cfg = ref(null);
const priorities = ref([]);
const templates = ref({});
const vars = ref({});
const reasons = ref([]);
const retention = ref(null);
const error = ref('');
const busy = ref('');

async function loadReasons() {
  reasons.value = await rc.get('/api/recruit/reasons');
}
async function loadRetention() {
  // Máy chủ chỉ trả cho người có đúng quyền recruit.manage (perms.manage).
  retention.value = rc.perms.manage ? await rc.get('/api/recruit/retention') : null;
}
async function load() {
  error.value = '';
  try {
    const d = await rc.get('/api/recruit/settings');
    priorities.value = d.priorities || [];
    templates.value = d.templates || {};
    vars.value = d.vars || {};
    cfg.value = d.cfg || {};
    approval.value = await rc.get('/api/recruit/approval');
    await Promise.all([loadReasons(), loadRetention()]);
  } catch (e) {
    error.value = errText(e, 'Không tải được cấu hình');
  }
}
const approval = ref(null);
async function saveApproval(enabled) {
  busy.value = 'approval';
  const r = await rc.mutate({ method: 'put', url: '/api/recruit/approval', body: { enabled }, ok: 'Đã lưu quy trình phê duyệt' });
  busy.value = '';
  rc.toastError(r);
  if (r.ok) approval.value = { ...approval.value, enabled };
}
async function save(key, body) {
  busy.value = key;
  const r = await rc.mutate({ method: 'put', url: '/api/recruit/settings', body, ok: 'Đã lưu cấu hình' });
  busy.value = '';
  rc.toastError(r);
  if (r.ok) await rc.reloadAll();
}
async function saveReason(x) {
  if (!x.name.trim()) { rc.toast.push('Nhập nội dung lý do', 'danger'); return; }
  const body = { name: x.name.trim(), active: !!x.active, sort_order: x.sort_order || 0 };
  const r = await rc.mutate(x.id ? { method: 'put', url: `/api/recruit/reasons/${x.id}`, body, ok: 'Đã lưu lý do' } : { url: '/api/recruit/reasons', body, ok: 'Đã thêm lý do' });
  rc.toastError(r);
  if (r.ok) { await loadReasons(); await rc.reloadAll(); }
}
async function removeReason(x, i) {
  if (!x.id) { reasons.value.splice(i, 1); return; }
  if (!(await rc.confirm({ title: 'Xóa lý do loại?', message: x.name, label: 'Xóa', variant: 'danger' }))) return;
  const r = await rc.mutate({ method: 'del', url: `/api/recruit/reasons/${x.id}`, ok: 'Đã xóa lý do' });
  rc.toastError(r);
  if (r.ok) { await loadReasons(); await rc.reloadAll(); }
}
async function runRetention() {
  if (!(await rc.confirm({ title: 'Ẩn danh hồ sơ quá hạn?', message: `${retention.value.due} hồ sơ sẽ bị xóa thông tin cá nhân, không khôi phục được.`, label: 'Ẩn danh', variant: 'danger' }))) return;
  busy.value = 'ret';
  const r = await rc.mutate({ url: '/api/recruit/retention/run', ok: (d) => `Đã ẩn danh ${d?.anonymized ?? 0} hồ sơ` });
  busy.value = '';
  rc.toastError(r);
  if (r.ok) await loadRetention();
}

onMounted(load);
</script>

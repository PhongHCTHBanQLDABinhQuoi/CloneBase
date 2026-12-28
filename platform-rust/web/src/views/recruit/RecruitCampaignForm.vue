<template>
  <BaseModal :open="st.open" :title="editing ? 'Sửa đợt tuyển dụng' : 'Lập đợt tuyển dụng'" width="640px" @close="close">
    <form id="rc-campaign-form" @submit.prevent="submit">
      <div v-if="error" class="rc-form-error" role="alert">{{ error }}</div>
      <div class="field-group">
        <label for="rc-cp-title">Tên đợt tuyển dụng *</label>
        <NInput v-model:value="form.title" maxlength="300" placeholder="VD: Xét tuyển viên chức đợt 1 năm 2027" :input-props="{ id: 'rc-cp-title', required: true }" />
      </div>
      <div v-if="planOptions.length" class="field-group">
        <label>Theo kế hoạch đã duyệt</label>
        <NSelect v-model:value="form.plan_id" :options="planOptions" clearable placeholder="Không gắn kế hoạch" @update:value="loadItems" />
      </div>
      <div v-if="!editing && itemOptions.length" class="field-group">
        <label>Đưa sẵn vị trí từ kế hoạch</label>
        <NSelect v-model:value="itemIds" :options="itemOptions" multiple placeholder="Chọn vị trí" />
      </div>
      <div class="field-row">
        <div class="field-group">
          <label for="rc-cp-method">Hình thức *</label>
          <NSelect v-model:value="form.method" :options="methodOptions" :input-props="{ id: 'rc-cp-method' }" />
          <span v-if="!editing" class="rc-hint">Hệ thống tạo sẵn các vòng theo hình thức.</span>
          <span v-else class="rc-hint">Đợt đã có ứng viên thì không đổi được hình thức.</span>
        </div>
        <div class="field-group">
          <label for="rc-cp-year">Năm *</label>
          <NInputNumber v-model:value="form.year" :min="2000" :max="2100" :precision="0" :show-button="false" :input-props="{ id: 'rc-cp-year' }" style="width: 100%" />
        </div>
      </div>
      <div class="field-row">
        <div class="field-group">
          <label for="rc-cp-code">Số hiệu</label>
          <NInput v-model:value="form.code" maxlength="40" placeholder="Để trống: hệ thống tự đặt" :input-props="{ id: 'rc-cp-code' }" />
        </div>
        <div class="field-group">
          <label for="rc-cp-notice">Ngày thông báo tuyển dụng</label>
          <NInput v-model:value="form.notice_date" placeholder="" :input-props="{ id: 'rc-cp-notice', type: 'date' }" />
        </div>
      </div>
      <div class="field-row">
        <div class="field-group">
          <label for="rc-cp-from">Nhận phiếu đăng ký từ ngày</label>
          <NInput v-model:value="form.apply_from" placeholder="" :input-props="{ id: 'rc-cp-from', type: 'date' }" />
        </div>
        <div class="field-group">
          <label for="rc-cp-to">Đến ngày</label>
          <NInput v-model:value="form.apply_to" placeholder="" :input-props="{ id: 'rc-cp-to', type: 'date' }" />
          <span v-if="minDays" class="rc-hint">Tối thiểu {{ minDays }} ngày theo cấu hình.</span>
        </div>
      </div>
      <div class="field-row">
        <div class="field-group">
          <label for="rc-cp-place">Nơi nhận hồ sơ</label>
          <NInput v-model:value="form.apply_place" maxlength="500" placeholder="" :input-props="{ id: 'rc-cp-place' }" />
        </div>
        <div class="field-group">
          <label for="rc-cp-contact">Liên hệ</label>
          <NInput v-model:value="form.contact" maxlength="500" placeholder="" :input-props="{ id: 'rc-cp-contact' }" />
        </div>
      </div>
      <div class="field-group">
        <label for="rc-cp-cond">Điều kiện, tiêu chuẩn dự tuyển</label>
        <NInput v-model:value="form.conditions" type="textarea" :autosize="{ minRows: 3, maxRows: 6 }" maxlength="10000" placeholder="" :input-props="{ id: 'rc-cp-cond' }" />
      </div>
      <div class="field-group">
        <label for="rc-cp-desc">Mô tả, ghi chú</label>
        <NInput v-model:value="form.description" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" maxlength="10000" placeholder="" :input-props="{ id: 'rc-cp-desc' }" />
      </div>
      <NCheckbox v-if="st.campaign" v-model:checked="anonymous" style="margin-bottom: 12px">
        Chấm ẩn danh: hội đồng chỉ thấy mã thí sinh cho đến khi các vòng chấm phiếu được chốt
      </NCheckbox>
      <div class="field-group" style="margin-bottom: 0">
        <label for="rc-cp-legal">Căn cứ pháp lý</label>
        <NInput v-model:value="form.legal_basis" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" maxlength="3000" placeholder="Khi lập đợt, để trống thì dùng căn cứ mặc định của hệ thống" :input-props="{ id: 'rc-cp-legal' }" />
      </div>
    </form>
    <template #footer>
      <BaseButton variant="ghost" @click="close">Hủy</BaseButton>
      <BaseButton type="submit" form="rc-campaign-form" :loading="saving">{{ editing ? 'Lưu thay đổi' : 'Lập đợt' }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { optionsOf } from './recruitShared';
import { useRecruit } from './useRecruit';

const rc = useRecruit();
const st = rc.ui.campaignForm;

const anonymous = ref(false);
const FIELDS = ['title', 'code', 'method', 'notice_date', 'apply_from', 'apply_to', 'apply_place', 'contact', 'conditions', 'description', 'legal_basis'];
const form = reactive({ title: '', code: '', year: null, plan_id: null, method: 'xet_tuyen', notice_date: '', apply_from: '', apply_to: '', apply_place: '', contact: '', conditions: '', description: '', legal_basis: '' });
const error = ref('');
const saving = ref(false);
const plans = ref([]);
const itemIds = ref([]);
const itemOptions = ref([]);
const planOptions = computed(() => plans.value.filter((p) => p.status === 'approved').map((p) => ({ value: p.id, label: `${p.title} (${p.year})` })));

async function loadItems(id) {
  itemIds.value = [];
  itemOptions.value = [];
  if (!id || st.campaign) return;
  try {
    const d = await rc.get(`/api/recruit/plans/${id}`);
    const list = (d.items || []).map((i) => ({ value: i.id, label: `${i.position_name} × ${i.quantity}`, method: i.method }));
    itemOptions.value = list;
    // Tự động tích sẵn toàn bộ vị trí lấy từ kế hoạch đã duyệt.
    itemIds.value = list.map((x) => x.value);
    if (d.year) form.year = Number(d.year);
    if (!form.title && d.items?.[0]?.method) form.method = d.items[0].method;
  } catch {
    itemOptions.value = [];
  }
}

const editing = computed(() => st.campaign);
const methodOptions = computed(() => optionsOf(rc.labels.methods));
const minDays = computed(() => Number(rc.meta?.cfg?.apply_min_days) || 0);

watch(() => st.open, (open) => {
  if (!open) return;
  error.value = '';
  const c = st.campaign;
  if (c) body.anonymous_scoring = anonymous.value;
  form.plan_id = c?.plan_id || null;
  itemIds.value = [];
  itemOptions.value = [];
  rc.get('/api/recruit/plans').then((l) => { plans.value = l; }).catch(() => { plans.value = []; });
  for (const k of FIELDS) form[k] = c ? (c[k] ?? '') : '';
  anonymous.value = !!c?.anonymous_scoring;
  if (c) {
    form.year = Number(c.year) || null;
  } else {
    form.method = 'xet_tuyen';
    form.year = Number(String(rc.meta?.today || '').slice(0, 4)) || new Date().getFullYear();
    const phone = rc.meta?.cfg?.contact_phone;
    form.contact = phone ? `Phòng Hành chính – Tổng hợp, điện thoại ${phone}` : '';
    if (st.presetPlanId) {
      form.plan_id = st.presetPlanId;
      loadItems(st.presetPlanId);
      st.presetPlanId = null;
    }
  }
});

function close() {
  st.open = false;
}

async function submit() {
  error.value = '';
  const title = (form.title || '').trim();
  if (!title) { error.value = 'Vui lòng nhập tên đợt tuyển dụng.'; return; }
  if (!Number.isInteger(form.year) || form.year < 2000 || form.year > 2100) { error.value = 'Năm phải trong khoảng 2000–2100.'; return; }
  if (form.apply_from && form.apply_to && form.apply_to < form.apply_from) { error.value = 'Ngày kết thúc nhận hồ sơ phải sau ngày bắt đầu.'; return; }

  const body = { year: form.year };
  for (const k of FIELDS) body[k] = typeof form[k] === 'string' ? form[k].trim() : form[k];
  body.title = title;
  body.plan_id = form.plan_id || 0;
  if (!st.campaign && form.plan_id) body.plan_item_ids = itemIds.value;
  const c = st.campaign;
  // Khi sửa: không gửi lại hình thức nếu không đổi (đợt đã có ứng viên sẽ bị từ chối đổi hình thức).
  if (c && body.method === c.method) delete body.method;

  saving.value = true;
  const r = await rc.mutate(c
    ? { method: 'put', url: `/api/recruit/campaigns/${c.id}`, body, ok: 'Đã lưu đợt tuyển dụng', fail: 'Chưa lưu được đợt tuyển dụng' }
    : { method: 'post', url: '/api/recruit/campaigns', body, ok: 'Đã lập đợt tuyển dụng. Thêm vị trí, hội đồng rồi mở nhận hồ sơ.', fail: 'Chưa lập được đợt tuyển dụng' });
  saving.value = false;
  if (r.error) { error.value = r.message; return; }
  close();
  if (!r.ok) return;
  await rc.refresh();
  if (!c && r.data?.id) rc.openCampaign(r.data.id);
}
</script>

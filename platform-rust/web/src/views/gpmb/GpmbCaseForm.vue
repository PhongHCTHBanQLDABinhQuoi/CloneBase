<template>
  <BaseModal :open="open" :title="record ? `Sửa hồ sơ ${record.code || ''}` : 'Thêm hồ sơ bồi thường, GPMB'" width="900px" @close="$emit('close')">
    <form id="gpmb-case-form" novalidate @submit.prevent="onSubmit(false)">
      <div v-if="serverError" class="error-banner cf-banner" role="alert">
        <span>{{ serverError }}</span>
      </div>

      <div class="cf-sec">Dự án, hồ sơ</div>
      <div class="field-group">
        <label for="gc-project">Dự án *</label>
        <NSelect
          v-model:value="form.project_id"
          :options="projectOptions"
          filterable
          placeholder="Chọn dự án"
          :input-props="{ id: 'gc-project' }"
        />
        <div v-if="errors.project_id" class="cf-err" role="alert">{{ errors.project_id }}</div>
      </div>
      <div class="field-row">
        <div class="field-group">
          <label for="gc-code">Mã hồ sơ</label>
          <NInput v-model:value="form.code" maxlength="40" placeholder="Để trống: tự sinh theo mã dự án" :input-props="{ id: 'gc-code' }" />
        </div>
        <div class="field-group">
          <label for="gc-kind">Loại đối tượng *</label>
          <NSelect v-model:value="form.kind" :options="kindOptions" :input-props="{ id: 'gc-kind' }" />
        </div>
      </div>

      <div class="cf-sec">Chủ sử dụng đất (có thể nhiều người)</div>
      <div v-if="piiLocked" class="cf-guard" role="note">
        <AppIcon name="shield" :size="15" />
        <span>Thông tin chủ sử dụng, địa chỉ và các ô ghi chú được ẩn theo quyền của bạn nên không sửa ở đây; các trường này được giữ nguyên khi lưu.</span>
      </div>
      <template v-else>
        <div v-for="(o, i) in form.owners" :key="o._k" class="cf-owner">
          <div class="cf-owner-head">
            <span class="cf-owner-no">Người thứ {{ i + 1 }}</span>
            <BaseButton v-if="form.owners.length > 1" variant="ghost" size="sm" @click="removeOwner(i)">
              <AppIcon name="x" :size="14" />
              <span>Bỏ người này</span>
            </BaseButton>
          </div>
          <div class="cf-owner-grid">
            <div class="field-group cf-span2">
              <label :for="`gc-on-${o._k}`">Họ tên, tên tổ chức *</label>
              <NInput v-model:value="o.full_name" maxlength="200" placeholder="" :input-props="{ id: `gc-on-${o._k}`, autocomplete: 'off' }" />
            </div>
            <div class="field-group">
              <label :for="`gc-or-${o._k}`">Vai trò</label>
              <NSelect v-model:value="o.role" :options="roleOptions" :input-props="{ id: `gc-or-${o._k}` }" />
            </div>
            <div class="field-group">
              <label :for="`gc-oi-${o._k}`">Số CCCD, giấy tờ</label>
              <NInput v-model:value="o.id_number" maxlength="20" placeholder="" :input-props="{ id: `gc-oi-${o._k}`, autocomplete: 'off' }" />
            </div>
            <div class="field-group">
              <label :for="`gc-op-${o._k}`">Điện thoại</label>
              <NInput v-model:value="o.phone" maxlength="20" placeholder="" :input-props="{ id: `gc-op-${o._k}`, autocomplete: 'off', inputmode: 'tel' }" />
            </div>
            <div class="field-group cf-span3">
              <label :for="`gc-oa-${o._k}`">Địa chỉ liên hệ</label>
              <NInput v-model:value="o.address" maxlength="300" placeholder="" :input-props="{ id: `gc-oa-${o._k}`, autocomplete: 'off' }" />
            </div>
          </div>
          <div v-if="errors[`owner_${i}`]" class="cf-err" role="alert">{{ errors[`owner_${i}`] }}</div>
        </div>
        <div class="cf-owner-foot">
          <BaseButton variant="secondary" size="sm" :disabled="form.owners.length >= 30" @click="addOwner">
            <AppIcon name="plus" :size="14" />
            <span>Thêm người sử dụng đất</span>
          </BaseButton>
          <span class="cf-hint">Số CCCD, điện thoại là thông tin cá nhân: chỉ cán bộ bồi thường phụ trách hồ sơ xem được, không đưa vào thông báo, nhật ký.</span>
        </div>
        <div v-if="errors.owners" class="cf-err" role="alert">{{ errors.owners }}</div>
      </template>

      <div class="cf-sec">Địa chỉ giải tỏa</div>
      <div class="cf-grid4">
        <div v-if="!piiLocked" class="field-group">
          <label for="gc-house">Số nhà</label>
          <NInput v-model:value="form.house_no" maxlength="50" placeholder="" :input-props="{ id: 'gc-house' }" />
        </div>
        <div v-if="!piiLocked" class="field-group">
          <label for="gc-street">Tên đường</label>
          <NInput v-model:value="form.street" maxlength="200" placeholder="" :input-props="{ id: 'gc-street' }" />
        </div>
        <div class="field-group">
          <label for="gc-quarter">Khu phố</label>
          <NSelect v-model:value="form.quarter" :options="opt('quarters')" clearable placeholder="Chọn" :input-props="{ id: 'gc-quarter' }" />
        </div>
        <div class="field-group">
          <label for="gc-ward">Phường</label>
          <NSelect v-model:value="form.ward" :options="opt('wards')" clearable placeholder="Chọn" :input-props="{ id: 'gc-ward' }" />
        </div>
      </div>

      <div class="cf-sec">Thửa đất, thu hồi</div>
      <div class="cf-grid4">
        <div class="field-group">
          <label for="gc-sheet">Số tờ</label>
          <NInput v-model:value="form.map_sheet" maxlength="20" placeholder="" :input-props="{ id: 'gc-sheet' }" />
        </div>
        <div class="field-group">
          <label for="gc-parcel">Số thửa</label>
          <NInput v-model:value="form.parcel_no" maxlength="20" placeholder="" :input-props="{ id: 'gc-parcel' }" />
        </div>
        <div class="field-group">
          <label for="gc-land">Loại đất</label>
          <NSelect v-model:value="form.land_type" :options="opt('land_types')" clearable placeholder="Chọn" :input-props="{ id: 'gc-land' }" />
        </div>
        <div class="field-group">
          <label for="gc-legal">Tình trạng pháp lý</label>
          <NSelect v-model:value="form.legal_status" :options="opt('legal_statuses')" clearable placeholder="Chọn" :input-props="{ id: 'gc-legal' }" />
        </div>
        <div class="field-group">
          <label for="gc-parea">Diện tích thửa (m²)</label>
          <NInputNumber v-model:value="form.parcel_area" :min="0" :show-button="false" clearable placeholder="" :input-props="{ id: 'gc-parea', inputmode: 'decimal' }" />
        </div>
        <div class="field-group">
          <label for="gc-rarea">Diện tích thu hồi (m²)</label>
          <NInputNumber v-model:value="form.recover_area" :min="0" :show-button="false" clearable placeholder="" :input-props="{ id: 'gc-rarea', inputmode: 'decimal' }" />
          <div v-if="areaError" class="cf-err" role="alert">{{ areaError }}</div>
        </div>
        <div class="field-group cf-span2">
          <label for="gc-rkind">Hình thức thu hồi</label>
          <NSelect v-model:value="form.recover_kind" :options="recoverOptions" clearable placeholder="Chọn" :input-props="{ id: 'gc-rkind' }" />
        </div>
      </div>
      <div class="field-group">
        <label for="gc-assets">Tài sản trên đất</label>
        <NSelect v-model:value="form.assets" :options="opt('asset_types')" multiple clearable placeholder="Chọn một hoặc nhiều loại" :input-props="{ id: 'gc-assets' }" />
      </div>
      <div v-if="!piiLocked" class="field-group">
        <label for="gc-anote">Mô tả tài sản</label>
        <NInput v-model:value="form.assets_note" type="textarea" maxlength="2000" :autosize="{ minRows: 2, maxRows: 4 }" placeholder="" :input-props="{ id: 'gc-anote' }" />
      </div>

      <div class="cf-sec">Phân công</div>
      <div class="field-row">
        <div class="field-group">
          <label for="gc-team">Tổ phụ trách</label>
          <NSelect
            v-model:value="form.team_dept_id"
            :options="teamOptions"
            clearable
            :disabled="!teamOptions.length"
            :placeholder="teamOptions.length ? 'Chưa phân Tổ' : 'Chưa cấu hình Tổ phụ trách'"
            :input-props="{ id: 'gc-team' }"
          />
        </div>
        <div class="field-group">
          <label for="gc-officer">Cán bộ phụ trách</label>
          <NSelect
            v-model:value="form.officer_id"
            :options="officerOptions"
            clearable
            filterable
            :disabled="!officerOptions.length"
            :placeholder="officerOptions.length ? 'Chưa phân công' : 'Không tải được danh bạ cán bộ'"
            :input-props="{ id: 'gc-officer' }"
          />
        </div>
      </div>
      <div v-if="!piiLocked" class="field-group" style="margin-bottom: 0">
        <label for="gc-note">Ghi chú</label>
        <NInput v-model:value="form.note" type="textarea" maxlength="3000" :autosize="{ minRows: 2, maxRows: 4 }" placeholder="" :input-props="{ id: 'gc-note' }" />
      </div>

      <div v-if="dupMessage" class="cf-dup" role="alert">
        <div>
          <strong>Trùng tờ, thửa:</strong> {{ dupMessage }}.
          Vẫn lưu hồ sơ này (ví dụ thửa đất có nhiều chủ, tách hồ sơ)?
        </div>
        <div class="cf-dup-act">
          <BaseButton variant="secondary" size="sm" @click="dupMessage = ''">Quay lại sửa</BaseButton>
          <BaseButton variant="warn" size="sm" :loading="saving" @click="onSubmit(true)">Vẫn lưu</BaseButton>
        </div>
      </div>
    </form>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton type="submit" form="gpmb-case-form" :loading="saving">{{ record ? 'Lưu' : 'Thêm hồ sơ' }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
// Biểu mẫu thêm / sửa hồ sơ bồi thường (gồm danh sách chủ sử dụng). POST /api/gpmb/cases · PUT /api/gpmb/cases/{id}.
import { computed, reactive, ref, watch } from 'vue';
import { NInput, NInputNumber, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { codeOptions, errText, isBlank, mapOptions } from './gpmbShared';

const props = defineProps({
  open: { type: Boolean, default: false },
  meta: { type: Object, default: null },
  // Chi tiết hồ sơ (GET /api/gpmb/cases/{id}) khi sửa; null khi thêm mới.
  record: { type: Object, default: null },
  // Danh bạ cán bộ [{ id, full_name, department_name }] để chọn cán bộ phụ trách.
  users: { type: Array, default: () => [] },
  presetProjectId: { type: Number, default: null }
});
const emit = defineEmits(['close', 'saved']);

const auth = useAuthStore();
const toast = useToastStore();

const form = reactive({});
const errors = reactive({});
const serverError = ref('');
const dupMessage = ref('');
const saving = ref(false);
let ownerKey = 0;

// Người sửa không được xem thông tin cá nhân (máy chủ đã lược bỏ) → không gửi lại các trường đó.
const piiLocked = computed(() => !!(props.record && (props.record.owners_pii_hidden || (props.record.perms && props.record.perms.pii === false))));

const projectOptions = computed(() => ((props.meta && props.meta.projects) || []).map((p) => ({ label: p.label, value: p.id })));
const kindOptions = computed(() => mapOptions(props.meta && props.meta.kinds));
const recoverOptions = computed(() => mapOptions(props.meta && props.meta.recover_kinds));
const roleOptions = computed(() => codeOptions(props.meta && props.meta.catalogs && props.meta.catalogs.owner_roles));
const teamOptions = computed(() => {
  const list = ((props.meta && props.meta.teams) || []).map((t) => ({ label: t.name, value: t.id }));
  const r = props.record;
  if (r && r.team_dept_id && !list.some((x) => x.value === r.team_dept_id)) list.push({ label: r.team_name || `Tổ #${r.team_dept_id}`, value: r.team_dept_id });
  return list;
});
const officerOptions = computed(() => {
  const list = (props.users || []).map((u) => ({ label: u.department_name ? `${u.full_name} — ${u.department_name}` : u.full_name, value: u.id }));
  const r = props.record;
  if (r && r.officer_id && !list.some((x) => x.value === r.officer_id)) list.push({ label: r.officer_name || `Cán bộ #${r.officer_id}`, value: r.officer_id });
  const me = auth.user;
  if (me && me.id && !list.some((x) => x.value === me.id)) list.push({ label: me.full_name || 'Tôi', value: me.id });
  return list;
});
function opt(key) {
  return codeOptions(props.meta && props.meta.catalogs && props.meta.catalogs[key]);
}

const areaError = computed(() => {
  const pa = Number(form.parcel_area);
  const ra = Number(form.recover_area);
  return pa && ra && ra > pa + 0.0001 ? 'Diện tích thu hồi không được lớn hơn diện tích thửa' : '';
});

function newOwner(o = {}, role = 'owner') {
  return {
    _k: ++ownerKey,
    full_name: o.full_name || '',
    role: o.role || role,
    id_number: o.id_number || '',
    phone: o.phone || '',
    address: o.address || ''
  };
}
function addOwner() {
  form.owners.push(newOwner({}, form.owners.length ? 'co_owner' : 'owner'));
}
function removeOwner(i) {
  form.owners.splice(i, 1);
}

function reset() {
  for (const k of Object.keys(errors)) delete errors[k];
  serverError.value = '';
  dupMessage.value = '';
  const r = props.record;
  const myTeams = (props.meta && props.meta.perms && props.meta.perms.teams) || [];
  const s = (k) => (r && !isBlank(r[k]) ? String(r[k]) : '');
  const n = (k) => (r && !isBlank(r[k]) ? Number(r[k]) : null);
  const c = (k) => (r && !isBlank(r[k]) ? r[k] : null);
  Object.assign(form, {
    project_id: r ? r.project_id : (props.presetProjectId || (projectOptions.value.length === 1 ? projectOptions.value[0].value : null)),
    code: s('code'),
    kind: r ? r.kind : 'household',
    owners: r && !piiLocked.value && Array.isArray(r.owners) && r.owners.length ? r.owners.map((o) => newOwner(o)) : [newOwner()],
    house_no: s('house_no'),
    street: s('street'),
    quarter: c('quarter'),
    ward: c('ward'),
    map_sheet: s('map_sheet'),
    parcel_no: s('parcel_no'),
    land_type: c('land_type'),
    legal_status: c('legal_status'),
    parcel_area: n('parcel_area'),
    recover_area: n('recover_area'),
    recover_kind: c('recover_kind'),
    assets: r && Array.isArray(r.assets) ? [...r.assets] : [],
    assets_note: s('assets_note'),
    team_dept_id: r ? c('team_dept_id') : (myTeams.length === 1 ? myTeams[0] : null),
    officer_id: r ? c('officer_id') : ((auth.user && auth.user.id) || null),
    note: s('note')
  });
}

watch(() => props.open, (v) => { if (v) reset(); }, { immediate: true });

const ID_RE = /^[A-Za-z0-9]{6,20}$/;
const PHONE_RE = /^[0-9+ .()-]{6,20}$/;

function cleanOwners() {
  return form.owners
    .map((o) => ({
      full_name: (o.full_name || '').trim(),
      role: o.role || 'owner',
      id_number: (o.id_number || '').trim(),
      phone: (o.phone || '').trim(),
      address: (o.address || '').trim()
    }));
}

function validate() {
  for (const k of Object.keys(errors)) delete errors[k];
  let ok = true;
  if (!form.project_id) {
    errors.project_id = 'Dự án là bắt buộc';
    ok = false;
  }
  if (!piiLocked.value) {
    const list = cleanOwners();
    list.forEach((o, i) => {
      const filled = o.full_name || o.id_number || o.phone || o.address;
      if (!filled) return;
      if (!o.full_name) errors[`owner_${i}`] = 'Họ tên, tên tổ chức là bắt buộc';
      else if (o.id_number && !ID_RE.test(o.id_number)) errors[`owner_${i}`] = 'Số CCCD, giấy tờ không đúng định dạng (6–20 chữ, số, không dấu cách)';
      else if (o.phone && !PHONE_RE.test(o.phone)) errors[`owner_${i}`] = 'Số điện thoại không đúng định dạng';
      if (errors[`owner_${i}`]) ok = false;
    });
    if (!list.some((o) => o.full_name)) {
      errors.owners = 'Cần nhập ít nhất một chủ sử dụng';
      ok = false;
    }
  }
  if (areaError.value) ok = false;
  return ok;
}

function buildBody(allowDup) {
  const body = {
    project_id: form.project_id,
    kind: form.kind,
    quarter: form.quarter || '',
    ward: form.ward || '',
    map_sheet: form.map_sheet.trim(),
    parcel_no: form.parcel_no.trim(),
    land_type: form.land_type || '',
    legal_status: form.legal_status || '',
    parcel_area: isBlank(form.parcel_area) ? null : form.parcel_area,
    recover_area: isBlank(form.recover_area) ? null : form.recover_area,
    recover_kind: form.recover_kind || null,
    assets: form.assets || [],
    team_dept_id: form.team_dept_id || null,
    officer_id: form.officer_id || null,
    allow_duplicate_parcel: !!allowDup
  };
  const code = form.code.trim();
  if (code) body.code = code;
  // Khi sửa: máy chủ kiểm trùng tờ/thửa mỗi khi nhận dự án, số tờ, số thửa → chỉ gửi nếu thật sự đổi,
  // để hồ sơ đã được chấp nhận trùng thửa không bị hỏi lại ở mỗi lần lưu.
  const r = props.record;
  if (r) {
    if (body.project_id === r.project_id) delete body.project_id;
    if (body.map_sheet === String(r.map_sheet ?? '') && body.parcel_no === String(r.parcel_no ?? '')) {
      delete body.map_sheet;
      delete body.parcel_no;
    }
  }
  if (!piiLocked.value) {
    // Ô ghi chú tự do cũng bị máy chủ che (null) khi thiếu quyền → chỉ gửi khi không bị khóa, kẻo ghi đè thành rỗng.
    body.assets_note = form.assets_note.trim();
    body.note = form.note.trim();
    body.house_no = form.house_no.trim();
    body.street = form.street.trim();
    body.owners = cleanOwners().filter((o) => o.full_name);
  }
  return body;
}

async function onSubmit(allowDup) {
  if (saving.value) return;
  serverError.value = '';
  if (!validate()) {
    dupMessage.value = '';
    return;
  }
  if (auth.previewMode) {
    toast.push('Đang ở chế độ xem mẫu — không gửi lên máy chủ.');
    emit('close');
    return;
  }
  saving.value = true;
  try {
    const body = buildBody(allowDup);
    let res;
    if (props.record) {
      await api.put(`/api/gpmb/cases/${props.record.id}`, body);
      res = { id: props.record.id, code: props.record.code, created: false };
      toast.push('Đã lưu hồ sơ', 'ok');
    } else {
      const r = await api.post('/api/gpmb/cases', body);
      res = { id: r && r.id, code: r && r.code, created: true };
      toast.push(`Đã thêm hồ sơ ${(r && r.code) || ''}`.trim(), 'ok');
    }
    dupMessage.value = '';
    emit('saved', res);
  } catch (e) {
    const details = e && e.data && e.data.details;
    if (e && e.status === 409 && details && details.code === 'DUP_PARCEL' && !allowDup) {
      dupMessage.value = e.message;
    } else {
      dupMessage.value = '';
      serverError.value = errText(e, 'Không lưu được hồ sơ');
    }
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.cf-banner {
  margin-bottom: 14px;
  font-size: 13.5px;
}
.cf-sec {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--ink-faint);
  margin: 6px 0 10px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
}
.cf-sec:first-of-type {
  border-top: 0;
  padding-top: 0;
  margin-top: 0;
}
.cf-grid4 {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0 12px;
}
.cf-span2 {
  grid-column: span 2;
}
.cf-span3 {
  grid-column: span 3;
}
.cf-owner {
  padding: 12px 14px 2px;
  border: 1px solid var(--border);
  border-radius: var(--r-sm);
  background: var(--surface-2);
  margin-bottom: 10px;
}
.cf-owner-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
  min-height: 28px;
}
.cf-owner-no {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--ink-soft);
}
.cf-owner-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0 12px;
}
.cf-owner-foot {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}
.cf-hint {
  font-size: 12px;
  color: var(--ink-faint);
  flex: 1 1 260px;
}
.cf-err {
  font-size: 12.5px;
  color: var(--danger);
  margin-bottom: 10px;
}
.field-group .cf-err {
  margin-bottom: 0;
}
.cf-guard {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  border-radius: var(--r-sm);
  border: 1px solid var(--info-border);
  background: var(--info-soft);
  color: var(--info);
  font-size: 13px;
  margin-bottom: 14px;
}
.cf-dup {
  margin-top: 14px;
  padding: 12px 14px;
  border-radius: var(--r-sm);
  border: 1px solid var(--warn-border);
  border-left: 4px solid var(--warn);
  background: var(--warn-soft);
  color: var(--ink);
  font-size: 13.5px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.cf-dup-act {
  display: flex;
  gap: 8px;
}
@media (max-width: 768px) {
  .cf-grid4,
  .cf-owner-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .cf-span3 {
    grid-column: span 2;
  }
}
@media (max-width: 560px) {
  .cf-grid4,
  .cf-owner-grid {
    grid-template-columns: 1fr;
  }
  .cf-span2,
  .cf-span3 {
    grid-column: auto;
  }
}
</style>

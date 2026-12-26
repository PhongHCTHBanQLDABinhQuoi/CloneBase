<template>
  <BaseModal :open="st.open" :title="st.candidate ? 'Sửa hồ sơ ứng viên' : 'Thêm hồ sơ ứng viên'" width="660px" @close="close">
    <form id="rc-candidate-form" @submit.prevent="submit(false)">
      <div v-if="error" class="rc-form-error" role="alert">
        <div>{{ error }}</div>
        <div v-if="duplicate" style="margin-top: 8px">
          <BaseButton variant="warn" size="sm" :loading="saving" @click="submit(true)">Vẫn tiếp nhận hồ sơ này</BaseButton>
        </div>
      </div>
      <div class="field-row">
        <div class="field-group">
          <label for="rc-cd-name">Họ và tên *</label>
          <NInput v-model:value="form.full_name" maxlength="120" placeholder="" :input-props="{ id: 'rc-cd-name', required: true, autocomplete: 'off' }" />
        </div>
        <div class="field-group">
          <label for="rc-cd-pos">Vị trí dự tuyển *</label>
          <NSelect v-model:value="form.cpos_id" :options="positionOptions" placeholder="Chọn vị trí của đợt" :input-props="{ id: 'rc-cd-pos' }" />
        </div>
      </div>
      <div class="field-row">
        <div class="field-group">
          <label for="rc-cd-birth">Ngày sinh</label>
          <NInput v-model:value="form.birth_date" placeholder="" :input-props="{ id: 'rc-cd-birth', type: 'date', max: today }" />
        </div>
        <div class="field-group">
          <label for="rc-cd-gender">Giới tính</label>
          <NSelect v-model:value="form.gender" :options="genderOptions" clearable placeholder="Chưa chọn" :input-props="{ id: 'rc-cd-gender' }" />
        </div>
      </div>
      <div class="field-row">
        <div class="field-group">
          <label for="rc-cd-phone">Điện thoại</label>
          <NInput v-model:value="form.phone" maxlength="30" placeholder="" :input-props="{ id: 'rc-cd-phone', type: 'tel', autocomplete: 'off' }" />
        </div>
        <div class="field-group">
          <label for="rc-cd-email">Email</label>
          <NInput v-model:value="form.email" maxlength="120" placeholder="" :input-props="{ id: 'rc-cd-email', type: 'email', autocomplete: 'off' }" />
        </div>
      </div>
      <div class="field-group">
        <label for="rc-cd-addr">Địa chỉ liên hệ</label>
        <NInput v-model:value="form.address" maxlength="300" placeholder="" :input-props="{ id: 'rc-cd-addr', autocomplete: 'off' }" />
      </div>
      <div class="field-row">
        <div class="field-group">
          <label for="rc-cd-edu">Trình độ</label>
          <NInput v-model:value="form.education_level" maxlength="200" placeholder="VD: Đại học, Thạc sĩ" :input-props="{ id: 'rc-cd-edu' }" />
        </div>
        <div class="field-group">
          <label for="rc-cd-major">Chuyên ngành</label>
          <NInput v-model:value="form.major" maxlength="200" placeholder="" :input-props="{ id: 'rc-cd-major' }" />
        </div>
      </div>
      <div class="field-group">
        <label for="rc-cd-school">Cơ sở đào tạo</label>
        <NInput v-model:value="form.school" maxlength="300" placeholder="" :input-props="{ id: 'rc-cd-school' }" />
      </div>
      <div class="field-group">
        <label for="rc-cd-prio">Đối tượng ưu tiên</label>
        <NSelect v-model:value="form.priority_code" :options="priorityOptions" clearable placeholder="Không thuộc đối tượng ưu tiên" :input-props="{ id: 'rc-cd-prio' }" />
      </div>
      <div class="field-group">
        <label for="rc-cd-note">Ghi chú</label>
        <NInput v-model:value="form.note" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" maxlength="3000" placeholder="" :input-props="{ id: 'rc-cd-note' }" />
      </div>
      <div v-if="!st.candidate" class="field-group">
        <label>Tệp hồ sơ dự tuyển (tùy chọn)</label>
        <div class="rc-chips">
          <button type="button" class="rc-file-pick" :disabled="uploading" @click="fileInput?.click()">
            {{ uploading ? 'Đang tải...' : 'Chọn tệp đính kèm' }}
          </button>
          <input ref="fileInput" type="file" multiple hidden @change="onPickFiles" />
          <span v-for="(f, i) in pickedFiles" :key="f.id" class="rc-file-chip">
            {{ f.original_name || f.name }}
            <button type="button" class="rc-file-rm" aria-label="Bỏ tệp" @click="pickedFiles.splice(i, 1)">×</button>
          </span>
        </div>
      </div>
      <NCheckbox v-model:checked="form.consent">
        Ứng viên đã đồng ý cho cơ quan xử lý dữ liệu cá nhân phục vụ tuyển dụng (Nghị định 13/2023/NĐ-CP)
      </NCheckbox>
    </form>
    <template #footer>
      <BaseButton variant="ghost" @click="close">Hủy</BaseButton>
      <BaseButton type="submit" form="rc-candidate-form" :loading="saving">{{ st.candidate ? 'Lưu thay đổi' : 'Tiếp nhận hồ sơ' }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { fmtNum } from './recruitShared';
import { useRecruit } from './useRecruit';

const rc = useRecruit();
const st = rc.ui.candidateForm;

const TEXT = ['full_name', 'birth_date', 'phone', 'email', 'address', 'education_level', 'major', 'school', 'note'];
const form = reactive({ full_name: '', cpos_id: null, birth_date: '', gender: null, phone: '', email: '', address: '', education_level: '', major: '', school: '', priority_code: null, note: '', consent: false });
const error = ref('');
const duplicate = ref(false);
const saving = ref(false);
const uploading = ref(false);
const pickedFiles = ref([]);
const fileInput = ref(null);

const genderOptions = [{ label: 'Nam', value: 'Nam' }, { label: 'Nữ', value: 'Nữ' }];
const today = computed(() => rc.meta?.today || new Date().toISOString().slice(0, 10));
const positionOptions = computed(() => (rc.cands?.positions || rc.ctx?.positions || []).map((p) => ({ value: p.id, label: `${p.position_name} (chỉ tiêu ${p.quota})` })));
const priorityOptions = computed(() => (rc.meta?.priorities || []).map((p) => ({ value: p.code, label: `${p.code} (+${fmtNum(p.points)} điểm) – ${p.label}` })));

watch(() => st.open, (open) => {
  if (!open) return;
  error.value = '';
  duplicate.value = false;
  pickedFiles.value = [];
  const x = st.candidate;
  for (const k of TEXT) form[k] = x ? (x[k] ?? '') : '';
  form.cpos_id = x?.cpos_id ?? (positionOptions.value.length === 1 ? positionOptions.value[0].value : null);
  form.gender = x?.gender || null;
  form.priority_code = x?.priority_code || null;
  form.consent = !!x?.consent;
});

function close() {
  st.open = false;
}

function values() {
  const v = { cpos_id: form.cpos_id, gender: form.gender || '', priority_code: form.priority_code || '', consent: !!form.consent };
  for (const k of TEXT) v[k] = (form[k] || '').trim();
  return v;
}

async function onPickFiles(e) {
  const list = e.target.files;
  if (!list || !list.length) return;
  uploading.value = true;
  try {
    const res = await api.upload(list);
    const arr = Array.isArray(res) ? res : (res?.files || [res]);
    for (const f of arr) {
      if (f?.id) pickedFiles.value.push(f);
    }
  } catch (err) {
    error.value = err?.message || 'Không tải lên được tệp hồ sơ.';
  } finally {
    uploading.value = false;
    e.target.value = '';
  }
}

async function submit(force) {
  error.value = '';
  duplicate.value = false;
  const v = values();
  if (!v.full_name) { error.value = 'Vui lòng nhập họ và tên.'; return; }
  if (!v.cpos_id) { error.value = 'Vui lòng chọn vị trí dự tuyển.'; return; }
  if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) { error.value = 'Email không hợp lệ.'; return; }
  if (v.birth_date && v.birth_date > today.value) { error.value = 'Ngày sinh không hợp lệ.'; return; }
  if (uploading.value) { error.value = 'Đang tải tệp, vui lòng chờ tải xong rồi lưu.'; return; }

  const x = st.candidate;
  let req;
  if (x) {
    // Chỉ gửi trường có thay đổi (máy chủ ghi nhật ký theo trường, và từ chối đổi đối tượng ưu tiên khi đợt đã có kết quả).
    const body = {};
    for (const [k, val] of Object.entries(v)) {
      const old = k === 'consent' ? !!x.consent : (x[k] ?? '');
      if (val !== old) body[k] = val;
    }
    if (!Object.keys(body).length) { close(); return; }
    req = { method: 'put', url: `/api/recruit/candidates/${x.id}`, body, ok: 'Đã cập nhật hồ sơ ứng viên', fail: 'Chưa lưu được hồ sơ' };
  } else {
    const cid = rc.selectedId;
    if (!cid) return;
    const body = { ...v };
    if (pickedFiles.value.length) body.file_ids = pickedFiles.value.map((f) => f.id);
    if (force) body.force = true;
    req = {
      method: 'post', url: `/api/recruit/campaigns/${cid}/candidates`, body, fail: 'Chưa tiếp nhận được hồ sơ',
      ok: (data) => (data?.duplicates?.length ? `Đã tiếp nhận hồ sơ. Lưu ý: có ${data.duplicates.length} hồ sơ có thể trùng.` : 'Đã tiếp nhận hồ sơ ứng viên')
    };
  }
  saving.value = true;
  const r = await rc.mutate(req);
  saving.value = false;
  if (r.error) {
    error.value = r.message;
    duplicate.value = !x && r.error.status === 409;
    return;
  }
  close();
  if (r.ok) await rc.refresh();
}
</script>

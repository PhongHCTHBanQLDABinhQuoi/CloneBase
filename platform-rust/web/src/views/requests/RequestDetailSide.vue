<template>
  <aside class="rds-col">
    <!-- Thông tin chung -->
    <section class="rds-card">
      <h4>Thông tin đề xuất</h4>
      <dl class="rds-kv">
        <dt>Mã phiếu</dt><dd class="mono">{{ req.code || 'Chưa cấp' }}</dd>
        <template v-if="req.counter_label"><dt>Số bộ đếm</dt><dd class="mono">{{ req.counter_label }}</dd></template>
        <dt>Loại</dt><dd>{{ req.type_name }}</dd>
        <dt>Người đề xuất</dt><dd>{{ req.requester_name || dir.userName(req.requester_id) }}</dd>
        <dt>Phòng ban</dt><dd>{{ req.department_name || '—' }}</dd>
        <dt>Ngày lập</dt><dd>{{ fmtDateTime(req.created_at) }}</dd>
        <dt>Ngày gửi</dt><dd>{{ fmtDateTime(req.submitted_at) }}</dd>
        <template v-if="req.decided_at"><dt>Kết thúc</dt><dd>{{ fmtDateTime(req.decided_at) }}</dd></template>
        <dt>Mức độ</dt><dd>{{ req.urgent ? 'Khẩn' : 'Thường' }}</dd>
      </dl>

      <div v-if="(req.labels || []).length" class="rds-sub">
        <div class="rds-k">Nhãn</div>
        <div class="rds-chips">
          <span v-for="l in req.labels" :key="l.id || l" class="rds-lbl" :style="labelColorStyle(l.color)">
            {{ l.name || l }}
          </span>
        </div>
      </div>

      <div class="rds-sub">
        <div class="rds-k-row">
          <span class="rds-k">Người theo dõi ({{ (req.followers || []).length }})</span>
          <button v-if="req.perm?.followers" type="button" class="rds-link" @click="$emit('edit-followers')">Sửa</button>
        </div>
        <div class="rds-chips">
          <span v-for="f in req.followers || []" :key="f.id || f" class="rds-chip">
            {{ f.full_name || dir.userName(f.id || f) }}
          </span>
          <span v-if="!(req.followers || []).length" class="faint">Chưa có</span>
        </div>
      </div>
    </section>

    <!-- Tệp đính kèm -->
    <AttachmentsPanel
      entity="request"
      :entity-id="req.id"
      :can-upload="Boolean(req.perm?.attach)"
      :locked-ids="lockedFileIds"
      @change="$emit('reload')"
    >
      <template #file-actions="{ file, locked }">
        <button
          v-if="req.perm?.lock_files"
          type="button"
          class="rds-act-btn"
          :title="locked ? 'Mở khóa tệp' : 'Khóa tệp'"
          @click="toggleLock(file, !locked)"
        >
          <AppIcon :name="locked ? 'unlock' : 'lock'" :size="13" />
        </button>
        <button
          v-if="req.perm?.esign && locked && isPdf(file)"
          type="button"
          class="rds-act-btn"
          title="Trình ký điện tử"
          @click="openEsign(file)"
        >
          <AppIcon name="pen" :size="13" />
        </button>
      </template>
    </AttachmentsPanel>

    <!-- Liên kết -->
    <section class="rds-card">
      <div class="rds-k-row">
        <h4>Liên kết ({{ (req.links || []).length }})</h4>
        <button v-if="req.perm?.link" type="button" class="rds-link" @click="linkModal = true">+ Thêm</button>
      </div>
      <div v-if="!(req.links || []).length" class="faint">Chưa có liên kết nào.</div>
      <ul v-else class="rds-list">
        <li v-for="lk in req.links" :key="lk.id" class="rds-list-item">
          <div style="min-width: 0; flex: 1">
            <span v-if="lk.target?.hidden" class="faint">Mục bảo mật (không có quyền xem)</span>
            <RouterLink v-else :to="normalizeLink(lk.target?.link)" class="rds-a">
              {{ lk.target?.code ? `${lk.target.code} · ` : '' }}{{ lk.target?.title || `#${lk.target_id}` }}
            </RouterLink>
            <div v-if="lk.note" class="faint">{{ lk.note }}</div>
          </div>
          <button v-if="req.perm?.link" type="button" class="rds-x" aria-label="Gỡ liên kết" @click="removeLink(lk.id)">
            <AppIcon name="x" :size="13" />
          </button>
        </li>
      </ul>
    </section>

    <!-- Ký điện tử -->
    <section v-if="req.perm?.esign || (req.esign_docs || []).length" class="rds-card">
      <h4>Ký điện tử ({{ (req.esign_docs || []).length }})</h4>
      <div v-if="!(req.esign_docs || []).length" class="faint">Khóa tệp PDF ở mục Tệp đính kèm rồi bấm trình ký.</div>
      <ul v-else class="rds-list">
        <li v-for="ed in req.esign_docs" :key="ed.id" class="rds-list-item">
          <div style="min-width: 0; flex: 1">
            <div class="bold">{{ ed.code || ed.title }}</div>
            <div class="faint">{{ ed.status_label || ed.status }}</div>
          </div>
          <BaseButton v-if="ed.my_turn && req.perm?.approve" variant="primary" size="sm" @click="$emit('sign-approve', ed.id)">
            Ký & duyệt
          </BaseButton>
        </li>
      </ul>
    </section>

    <!-- Công việc thực hiện -->
    <section v-if="req.perm?.task || (req.tasks || []).length" class="rds-card">
      <div class="rds-k-row">
        <h4>Công việc thực hiện ({{ (req.tasks || []).length }})</h4>
        <button v-if="req.perm?.task" type="button" class="rds-link" @click="taskModal = true">+ Tạo việc</button>
      </div>
      <div v-if="!(req.tasks || []).length" class="faint">Chưa giao công việc nào từ đề xuất này.</div>
      <ul v-else class="rds-list">
        <li v-for="t in req.tasks" :key="t.id" class="rds-list-item">
          <div style="min-width: 0; flex: 1">
            <span v-if="t.hidden" class="faint">Công việc không có quyền xem</span>
            <RouterLink v-else :to="`/tasks/${t.id}`" class="rds-a">{{ t.title }}</RouterLink>
            <div class="faint">{{ t.assignee_name || '' }} · {{ fmtDate(t.due_date) }}</div>
          </div>
          <StatusChip v-if="!t.hidden" :tone="statusMeta(TASK_STATUS, t.status).tone">
            {{ statusMeta(TASK_STATUS, t.status).label }}
          </StatusChip>
        </li>
      </ul>
    </section>

    <!-- Lịch sử -->
    <section class="rds-card">
      <h4>Lịch sử xử lý</h4>
      <ApprovalTimeline :items="req.history || []" />
    </section>

    <!-- Modal thêm liên kết -->
    <BaseModal :open="linkModal" title="Thêm liên kết" width="480px" @close="linkModal = false">
      <div class="field-group">
        <label>Loại mục liên kết</label>
        <NSelect v-model:value="linkForm.type" :options="linkTypeOpts" @update:value="searchLinks('')" />
      </div>
      <div class="field-group">
        <label>Tìm mục</label>
        <NSelect
          v-model:value="linkForm.target_id"
          :options="linkResults"
          filterable
          remote
          placeholder="Nhập mã hoặc tiêu đề..."
          @search="searchLinks"
          @focus="() => searchLinks('')"
        />
      </div>
      <div class="field-group" style="margin-bottom: 0">
        <label>Ghi chú</label>
        <NInput v-model:value="linkForm.note" />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="linkModal = false">Hủy</BaseButton>
        <BaseButton variant="primary" :disabled="!linkForm.target_id" @click="submitLink">Thêm</BaseButton>
      </template>
    </BaseModal>

    <!-- Modal tạo công việc -->
    <BaseModal :open="taskModal" title="Tạo công việc từ đề xuất" width="480px" @close="taskModal = false">
      <div class="field-group">
        <label>Tên công việc *</label>
        <NInput v-model:value="taskForm.title" />
      </div>
      <div class="field-group">
        <label>Người chủ trì *</label>
        <UserSelect v-model="taskForm.assignee_id" />
      </div>
      <div class="field-group">
        <label>Hạn hoàn thành</label>
        <NDatePicker v-model:formatted-value="taskForm.due_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" />
      </div>
      <div class="field-group" style="margin-bottom: 0">
        <label>Nội dung</label>
        <NInput v-model:value="taskForm.description" type="textarea" :rows="3" />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="taskModal = false">Hủy</BaseButton>
        <BaseButton variant="primary" :disabled="!taskForm.title || !taskForm.assignee_id" @click="submitTask">Tạo công việc</BaseButton>
      </template>
    </BaseModal>

    <!-- Modal trình ký điện tử -->
    <BaseModal :open="!!esignFile" title="Trình ký điện tử" width="480px" @close="esignFile = null">
      <div class="field-group">
        <label>Tiêu đề hồ sơ ký</label>
        <NInput v-model:value="esignForm.title" />
      </div>
      <div class="field-group">
        <label>Người ký *</label>
        <UserSelect v-model="esignForm.signer_ids" multiple />
      </div>
      <div class="field-row">
        <div class="field-group">
          <label>Thứ tự ký</label>
          <NSelect v-model:value="esignForm.sign_order" :options="[{ value: 'sequential', label: 'Tuần tự' }, { value: 'parallel', label: 'Song song' }]" />
        </div>
        <div class="field-group">
          <label>Hạn ký</label>
          <NDatePicker v-model:formatted-value="esignForm.due_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" />
        </div>
      </div>
      <div class="field-group" style="margin-bottom: 0">
        <label>Người theo dõi</label>
        <UserSelect v-model="esignForm.followers" multiple />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="esignFile = null">Hủy</BaseButton>
        <BaseButton variant="primary" :disabled="!esignForm.signer_ids.length" @click="submitEsign">Trình ký</BaseButton>
      </template>
    </BaseModal>
  </aside>
</template>

<script setup>
import { computed, reactive, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { NDatePicker, NInput, NSelect } from 'naive-ui';
import { requestsApi } from '@/api/requests';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { fmtDate, fmtDateTime } from '@/utils/format';
import { labelColorStyle, statusMeta, TASK_STATUS } from '@/utils/status';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import ApprovalTimeline from '@/components/shared/ApprovalTimeline.vue';
import UserSelect from '@/components/shared/UserSelect.vue';

const props = defineProps({
  req: { type: Object, required: true }
});

const emit = defineEmits(['reload', 'edit-followers', 'sign-approve']);
const dir = useDirectoryStore();
const toast = useToastStore();

// Máy chủ trả mảng bản ghi { file_id, locked_by, locked_at } (http_req.rs:297), không phải mảng id.
const lockedFileIds = computed(() => (props.req?.locked_files || []).map((x) => (x && typeof x === 'object' ? x.file_id : x)));
const isPdf = (f) => /pdf$/i.test(f?.original_name || '') || f?.mime === 'application/pdf';

const linkModal = ref(false);
const linkResults = ref([]);
const linkForm = reactive({ type: 'request', target_id: null, note: '' });
const linkTypeOpts = [
  { value: 'request', label: 'Đề xuất' },
  { value: 'task', label: 'Công việc' },
  { value: 'workflow', label: 'Phiếu quy trình' }
];

const taskModal = ref(false);
const taskForm = reactive({ title: '', assignee_id: null, due_date: null, description: '' });

const esignFile = ref(null);
const esignForm = reactive({ title: '', signer_ids: [], sign_order: 'sequential', due_date: null, followers: [] });

function normalizeLink(link) {
  const clean = String(link || '').replace(/^#/, '');
  return clean.startsWith('/') ? clean : `/${clean}`;
}

async function toggleLock(file, locked) {
  try {
    await requestsApi.lockFile(props.req.id, file.id, locked);
    toast.push(locked ? 'Đã khóa tệp.' : 'Đã mở khóa tệp.', 'success');
    emit('reload');
  } catch (e) {
    toast.push(e.message || 'Không đổi được khóa tệp.', 'error');
  }
}

async function searchLinks(q) {
  try {
    const res = await requestsApi.linkSearch(linkForm.type, q || '');
    linkResults.value = (Array.isArray(res) ? res : []).map((x) => ({
      value: x.id,
      label: `${x.code ? `${x.code} · ` : ''}${x.title || `#${x.id}`}`
    }));
  } catch { linkResults.value = []; }
}

async function submitLink() {
  try {
    await requestsApi.addLink(props.req.id, { target_type: linkForm.type, target_id: linkForm.target_id, note: linkForm.note });
    linkModal.value = false;
    linkForm.target_id = null;
    linkForm.note = '';
    toast.push('Đã thêm liên kết.', 'success');
    emit('reload');
  } catch (e) {
    toast.push(e.message || 'Không thêm được liên kết.', 'error');
  }
}

async function removeLink(lid) {
  try {
    await requestsApi.removeLink(props.req.id, lid);
    toast.push('Đã gỡ liên kết.', 'success');
    emit('reload');
  } catch (e) {
    toast.push(e.message || 'Không gỡ được liên kết.', 'error');
  }
}

async function submitTask() {
  try {
    await requestsApi.createTask(props.req.id, { ...taskForm });
    taskModal.value = false;
    taskForm.title = '';
    taskForm.assignee_id = null;
    taskForm.due_date = null;
    taskForm.description = '';
    toast.push('Đã tạo công việc.', 'success');
    emit('reload');
  } catch (e) {
    toast.push(e.message || 'Không tạo được công việc.', 'error');
  }
}

function openEsign(file) {
  esignFile.value = file;
  esignForm.title = props.req.title || file.original_name;
  esignForm.signer_ids = [];
  esignForm.sign_order = 'sequential';
  esignForm.due_date = null;
  esignForm.followers = [];
}

async function submitEsign() {
  try {
    // Máy chủ đọc danh sách người ký ở khóa `signers` (crates/platform-web/src/esign.rs), không phải `signer_ids`.
    await requestsApi.createEsign(props.req.id, {
      file_id: esignFile.value.id,
      title: esignForm.title,
      signers: esignForm.signer_ids,
      sign_order: esignForm.sign_order,
      ...(esignForm.due_date ? { due_date: esignForm.due_date } : {}),
      ...(esignForm.followers?.length ? { followers: esignForm.followers } : {})
    });
    esignFile.value = null;
    toast.push('Đã tạo hồ sơ trình ký điện tử.', 'success');
    emit('reload');
  } catch (e) {
    toast.push(e.message || 'Không tạo được hồ sơ ký.', 'error');
  }
}
</script>

<style scoped>
.rds-col { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.rds-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r-lg);
  padding: 14px 16px;
}
.rds-card h4 { margin: 0 0 10px; font-size: 13.5px; font-weight: 700; }
.rds-kv {
  display: grid;
  grid-template-columns: 105px 1fr;
  gap: 6px 10px;
  font-size: 12.5px;
  margin: 0;
}
.rds-kv dt { color: var(--ink-faint); }
.rds-kv dd { margin: 0; color: var(--ink); word-break: break-word; }
.rds-sub { margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--border); }
.rds-k { font-size: 12px; font-weight: 600; color: var(--ink-faint); margin-bottom: 5px; }
.rds-k-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.rds-k-row h4 { margin: 0; }
.rds-link { border: none; background: transparent; color: var(--accent-strong); font-size: 12px; font-weight: 600; padding: 0; }
.rds-chips { display: flex; flex-wrap: wrap; gap: 5px; }
.rds-chip,
.rds-lbl {
  font-size: 11.5px;
  padding: 2px 8px;
  border-radius: var(--r-pill);
  border: 1px solid var(--border);
  background: var(--surface-2);
}
.rds-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.rds-list-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 9px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border);
  background: var(--surface-2);
  font-size: 12.5px;
}
.rds-a { color: var(--accent-strong); font-weight: 600; }
.rds-a:hover { text-decoration: underline; }
.rds-x,
.rds-act-btn {
  border: none;
  background: transparent;
  color: var(--ink-soft);
  padding: 4px;
  border-radius: var(--r-xs);
}
.rds-x:hover { color: var(--danger); }
.rds-act-btn:hover { background: var(--surface); color: var(--accent-strong); }
</style>

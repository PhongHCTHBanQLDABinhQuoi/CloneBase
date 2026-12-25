<template>
  <BaseModal :open="open" :title="isEdit ? 'Sửa bài viết' : 'Đăng bài mới'" width="760px" @close="$emit('close')">
    <div class="np-scroll">
      <div class="field-row">
        <div class="field-group">
          <label>Loại bài <span class="np-req">*</span></label>
          <NSelect v-model:value="form.type" :options="typeOpts" :disabled="isEdit" />
        </div>
        <div class="field-group">
          <label>Nơi đăng</label>
          <NSelect v-model:value="form.channel_id" :options="channelOpts" clearable placeholder="Bảng tin chung" />
        </div>
      </div>

      <div class="field-row">
        <div class="field-group">
          <label>Chuyên mục</label>
          <NSelect v-model:value="form.category_id" :options="categoryOpts" clearable placeholder="Chọn chuyên mục..." />
        </div>
        <div v-if="form.type === 'question'" class="field-group">
          <label>Chủ đề hỏi – đáp</label>
          <NSelect v-model:value="form.qa_topic_id" :options="topicOpts" clearable placeholder="Chọn chủ đề..." />
        </div>
      </div>

      <div v-if="reviewNotice" class="info-banner" style="margin-bottom: 12px">
        <AppIcon name="info" :size="15" />
        <span>Chuyên mục / kênh này bật kiểm duyệt — bài viết sẽ ở trạng thái <b>Chờ duyệt</b> trước khi hiển thị.</span>
      </div>

      <div class="field-group">
        <label for="np-title">Tiêu đề <span class="np-req">*</span></label>
        <NInput id="np-title" v-model:value="form.title" placeholder="Nhập tiêu đề..." />
      </div>

      <div class="field-group">
        <label>Nội dung <span class="np-req">*</span></label>
        <RichTextEditor v-model="form.body" placeholder="Nhập nội dung bài viết..." />
      </div>

      <div v-if="form.type === 'question' && !isEdit" class="field-group">
        <label>Điểm thưởng treo (số dư hiện có: {{ pointsBalance }})</label>
        <NInputNumber v-model:value="form.bounty" :min="0" :max="maxBounty" style="width: 220px" />
      </div>

      <!-- Poll builder -->
      <section v-if="form.type === 'poll'" class="np-box">
        <h4>Tùy chọn bình chọn</h4>
        <div class="field-group">
          <label>Các lựa chọn (mỗi dòng 1 lựa chọn, 2–30 mục)</label>
          <NInput v-model:value="pollOptionsText" type="textarea" :rows="4" :disabled="pollLocked" placeholder="Phương án A&#10;Phương án B" />
        </div>
        <div class="np-checks">
          <NCheckbox v-model:checked="poll.multi" :disabled="pollLocked">Chọn nhiều</NCheckbox>
          <NCheckbox v-model:checked="poll.anonymous" :disabled="pollLocked && editPost?.poll?.anonymous">Ẩn danh</NCheckbox>
          <NCheckbox v-model:checked="poll.allow_change">Cho đổi lựa chọn</NCheckbox>
        </div>
        <div v-if="poll.multi" class="field-group" style="margin-top: 10px">
          <label>Số lựa chọn tối đa mỗi người (để trống = không giới hạn)</label>
          <NInputNumber v-model:value="poll.max_choices" :min="2" :disabled="pollLocked" clearable style="width: 220px" />
        </div>
        <div class="field-row" style="margin-top: 10px">
          <div class="field-group"><label>Hiện kết quả</label><NSelect v-model:value="poll.results" :options="pollResultsOpts" /></div>
          <div class="field-group"><label>Hạn bình chọn</label><NDatePicker v-model:formatted-value="poll.deadline" type="datetime" value-format="yyyy-MM-dd HH:mm" format="dd/MM/yyyy HH:mm" clearable style="width: 100%" /></div>
        </div>
      </section>

      <!-- Event builder -->
      <section v-if="form.type === 'event'" class="np-box">
        <h4>Thông tin sự kiện</h4>
        <div class="field-row">
          <div class="field-group"><label>Bắt đầu *</label><NDatePicker v-model:formatted-value="ev.start_at" type="datetime" value-format="yyyy-MM-dd HH:mm" format="dd/MM/yyyy HH:mm" style="width: 100%" /></div>
          <div class="field-group"><label>Kết thúc</label><NDatePicker v-model:formatted-value="ev.end_at" type="datetime" value-format="yyyy-MM-dd HH:mm" format="dd/MM/yyyy HH:mm" clearable style="width: 100%" /></div>
        </div>
        <div class="field-row">
          <div class="field-group"><label>Địa điểm</label><NInput v-model:value="ev.location" /></div>
          <div class="field-group"><label>Đơn vị tổ chức</label><NInput v-model:value="ev.organizer" /></div>
        </div>
        <div class="field-row">
          <div class="field-group"><label>Người tổ chức</label><UserSelect v-model="ev.organizer_user_id" /></div>
          <div class="field-group"><label>Hạn đăng ký</label><NDatePicker v-model:formatted-value="ev.rsvp_deadline" type="datetime" value-format="yyyy-MM-dd HH:mm" format="dd/MM/yyyy HH:mm" clearable :disabled="!ev.rsvp_enabled" style="width: 100%" /></div>
        </div>
        <div class="field-row">
          <div class="field-group"><label>Số người tối đa</label><NInputNumber v-model:value="ev.capacity" :min="0" clearable style="width: 100%" /></div>
          <div class="field-group"><label>Nhắc trước (phút)</label><NSelect v-model:value="ev.remind_minutes" :options="remindOpts" /></div>
        </div>
        <NCheckbox v-model:checked="ev.rsvp_enabled">Bật đăng ký tham dự (RSVP)</NCheckbox>
      </section>

      <!-- Audience (hidden when posting inside a channel) -->
      <section v-if="!form.channel_id" class="np-box">
        <h4>Đối tượng nhận</h4>
        <NRadioGroup v-model:value="form.audience" style="margin-bottom: 10px">
          <NRadio value="all">Toàn cơ quan</NRadio>
          <NRadio value="depts">Chọn phòng / cá nhân / vai trò</NRadio>
        </NRadioGroup>
        <div v-if="form.audience === 'depts'" class="field-row">
          <div class="field-group"><label>Phòng ban</label><DeptSelect v-model="form.dept_ids" multiple /></div>
          <div class="field-group"><label>Cá nhân</label><UserSelect v-model="form.user_ids" multiple /></div>
        </div>
        <div v-if="form.audience === 'depts' && roleOpts.length" class="field-group" style="margin-bottom: 0">
          <label>Vai trò</label>
          <NSelect v-model:value="form.role_codes" :options="roleOpts" multiple clearable />
        </div>
      </section>

      <div class="np-checks" style="margin-top: 12px">
        <NCheckbox v-if="canOfficial" v-model:checked="form.pinned">Ghim lên đầu</NCheckbox>
        <NCheckbox v-if="canOfficial && ['post', 'announcement'].includes(form.type)" v-model:checked="form.important">Quan trọng (yêu cầu xác nhận đã đọc)</NCheckbox>
        <NCheckbox v-if="form.type !== 'question'" v-model:checked="form.allow_comments">Cho phép bình luận</NCheckbox>
      </div>

      <div class="field-row" style="margin-top: 12px">
        <div class="field-group">
          <label>Trạng thái đăng</label>
          <NSelect v-model:value="form.status" :options="statusOpts" />
        </div>
        <div v-if="form.status === 'scheduled'" class="field-group">
          <label>Hẹn giờ đăng</label>
          <NDatePicker v-model:formatted-value="form.publish_at" type="datetime" value-format="yyyy-MM-dd HH:mm" format="dd/MM/yyyy HH:mm" style="width: 100%" />
        </div>
      </div>

      <div class="field-group">
        <label>Tệp / ảnh đính kèm (ảnh đầu tiên làm ảnh bìa)</label>
        <div class="np-files">
          <span v-for="f in keptFiles" :key="`old-${f.id}`" class="np-chip">
            <AppIcon name="paperclip" :size="12" />{{ f.original_name }}
            <button type="button" class="np-x" :aria-label="`Gỡ tệp ${f.original_name}`" @click="removedIds.push(f.id)"><AppIcon name="x" :size="11" /></button>
          </span>
          <span v-for="f in uploadedFiles" :key="f.id" class="np-chip">
            <AppIcon name="paperclip" :size="12" />{{ f.original_name }}
            <button type="button" class="np-x" @click="uploadedFiles = uploadedFiles.filter((x) => x.id !== f.id)"><AppIcon name="x" :size="11" /></button>
          </span>
          <label class="np-up"><AppIcon name="upload" :size="13" /><span>Tải tệp</span><input type="file" multiple hidden @change="onPickFiles" /></label>
        </div>
      </div>

      <p v-if="removedIds.length" class="faint">Sẽ gỡ {{ removedIds.length }} tệp khi lưu. <button type="button" class="np-undo" @click="removedIds = []">Hoàn tác</button></p>

      <div v-if="err" class="np-err">{{ err }}</div>
    </div>

    <template #footer>
      <BaseButton variant="ghost" :disabled="saving" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton variant="primary" :loading="saving" @click="submit">{{ isEdit ? 'Lưu thay đổi' : 'Đăng bài' }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NDatePicker, NInput, NInputNumber, NRadio, NRadioGroup, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { newsApi } from '@/api/news';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import RichTextEditor from '@/components/shared/RichTextEditor.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  editPost: { type: Object, default: null },
  defaultType: { type: String, default: 'post' },
  defaultChannelId: { type: [Number, String], default: null },
  channels: { type: Array, default: () => [] },
  categories: { type: Array, default: () => [] },
  topics: { type: Array, default: () => [] },
  roles: { type: Array, default: () => [] },
  pointsBalance: { type: Number, default: 0 },
  maxBounty: { type: Number, default: 100 }
});

const emit = defineEmits(['close', 'saved']);
const auth = useAuthStore();
const toast = useToastStore();

const isEdit = computed(() => !!props.editPost?.id);
const canOfficial = computed(() => auth.hasPerm('news.post') || auth.hasPerm('news.manage') || auth.user?.is_admin);
const pollLocked = computed(() => isEdit.value && (props.editPost?.poll?.voter_count || 0) > 0);

const typeOpts = computed(() => {
  const opts = [];
  if (canOfficial.value) {
    opts.push({ value: 'post', label: 'Bài viết / Tin tức' });
    opts.push({ value: 'announcement', label: 'Thông báo' });
    opts.push({ value: 'event', label: 'Sự kiện' });
  }
  opts.push({ value: 'poll', label: 'Bình chọn' });
  opts.push({ value: 'question', label: 'Hỏi – đáp' });
  opts.push({ value: 'idea', label: 'Sáng kiến – Góp ý' });
  return opts;
});
const channelOpts = computed(() => (props.channels || []).filter((c) => c.is_member !== false).map((c) => ({ value: Number(c.id), label: c.name })));
const categoryOpts = computed(() => (props.categories || []).map((c) => ({ value: Number(c.id), label: c.name })));
const topicOpts = computed(() => (props.topics || []).map((t) => ({ value: Number(t.id), label: t.name })));
const roleOpts = computed(() => (props.roles || []).map((r) => ({ value: r.code || r.value, label: r.name || r.label })));
const pollResultsOpts = [
  { value: 'always', label: 'Luôn hiển thị' },
  { value: 'voted', label: 'Sau khi bình chọn' },
  { value: 'closed', label: 'Khi kết thúc' }
];
const remindOpts = [
  { value: 0, label: 'Không nhắc' },
  { value: 15, label: '15 phút' },
  { value: 30, label: '30 phút' },
  { value: 60, label: '1 giờ' },
  { value: 120, label: '2 giờ' },
  { value: 1440, label: '1 ngày' },
  { value: 2880, label: '2 ngày' }
];
// "Ẩn bài" chỉ có khi sửa: tạo mới máy chủ chỉ nhận nháp hoặc đăng.
const statusOpts = computed(() => [
  { value: 'published', label: 'Đăng ngay' },
  { value: 'draft', label: 'Lưu nháp' },
  { value: 'scheduled', label: 'Hẹn giờ đăng' },
  ...(isEdit.value ? [{ value: 'hidden', label: 'Ẩn bài' }] : [])
]);

const form = reactive({
  type: 'post', channel_id: null, category_id: null, qa_topic_id: null, title: '', body: '',
  bounty: 0, audience: 'all', dept_ids: [], user_ids: [], role_codes: [],
  pinned: false, important: false, allow_comments: true, status: 'published', publish_at: null
});
const pollOptionsText = ref('');
const poll = reactive({ max_choices: null, multi: false, anonymous: false, allow_change: true, results: 'always', deadline: null });
const ev = reactive({ start_at: null, end_at: null, location: '', organizer: '', capacity: null, remind_minutes: 60, rsvp_enabled: true, organizer_user_id: null, rsvp_deadline: null });
const uploadedFiles = ref([]);
const removedIds = ref([]);
const keptFiles = computed(() => (props.editPost?.files || []).filter((f) => !removedIds.value.includes(f.id)));
const err = ref('');
const saving = ref(false);

const reviewNotice = computed(() => {
  const ch = (props.channels || []).find((c) => Number(c.id) === Number(form.channel_id));
  const cat = (props.categories || []).find((c) => Number(c.id) === Number(form.category_id));
  return Boolean(ch?.review_required || cat?.review_required);
});

// Giờ địa phương theo định dạng ô chọn ngày giờ; chuỗi máy chủ có thêm giây nên phải cắt.
const toInput = (v) => (v ? String(v).slice(0, 16) : null);
function nowInput() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace('T', ' ');
}
const isFuture = (v) => Boolean(v) && toInput(v) > nowInput();

function init() {
  err.value = '';
  uploadedFiles.value = [];
  removedIds.value = [];
  const p = props.editPost;
  if (p) {
    // Máy chủ không có trạng thái "scheduled": đó là bài đăng/chờ duyệt có giờ đăng ở tương lai.
    const scheduled = p.scheduled || (p.status === 'review' && isFuture(p.publish_at));
    Object.assign(form, {
      type: p.type || 'post', channel_id: p.channel_id || null, category_id: p.category_id || null,
      qa_topic_id: p.qa_topic_id || null, title: p.title || '', body: p.body || '', bounty: p.bounty || 0,
      audience: p.audience || 'all', dept_ids: p.dept_ids || [], user_ids: p.user_ids || [], role_codes: p.role_codes || [],
      pinned: Boolean(p.pinned), important: Boolean(p.important), allow_comments: p.allow_comments !== 0,
      status: scheduled ? 'scheduled' : p.status === 'review' ? 'published' : (p.status || 'published'), publish_at: toInput(p.publish_at)
    });
    pollOptionsText.value = (p.poll?.options || []).map((o) => o.label).join('\n');
    if (p.poll) Object.assign(poll, { multi: Boolean(p.poll.multi), max_choices: p.poll.max_choices || null, anonymous: Boolean(p.poll.anonymous), allow_change: Boolean(p.poll.allow_change), results: p.poll.results || 'always', deadline: toInput(p.poll.deadline) });
    if (p.event) Object.assign(ev, { start_at: toInput(p.event.start_at), end_at: toInput(p.event.end_at), location: p.event.location || '', organizer: p.event.organizer || '', capacity: p.event.capacity || null, remind_minutes: p.event.remind_minutes ?? 60, rsvp_enabled: Boolean(p.event.rsvp_enabled), organizer_user_id: p.event.organizer_user_id || null, rsvp_deadline: toInput(p.event.rsvp_deadline) });
  } else {
    const allowedDefault = typeOpts.value.some((o) => o.value === props.defaultType) ? props.defaultType : typeOpts.value[0]?.value || 'question';
    Object.assign(form, {
      type: allowedDefault, channel_id: props.defaultChannelId ? Number(props.defaultChannelId) : null,
      category_id: null, qa_topic_id: null, title: '', body: '', bounty: 0,
      audience: 'all', dept_ids: [], user_ids: [], role_codes: [],
      pinned: false, important: false, allow_comments: true, status: 'published', publish_at: null
    });
    pollOptionsText.value = '';
    Object.assign(poll, { max_choices: null, multi: false, anonymous: false, allow_change: true, results: 'always', deadline: null });
    Object.assign(ev, { start_at: null, end_at: null, location: '', organizer: '', capacity: null, remind_minutes: 60, rsvp_enabled: true, organizer_user_id: null, rsvp_deadline: null });
  }
}

async function onPickFiles(e) {
  if (!e.target.files?.length) return;
  try { const r = await api.upload(e.target.files); uploadedFiles.value = uploadedFiles.value.concat(r || []); }
  catch (er) { toast.push(er.message, 'error'); }
  e.target.value = '';
}

async function submit() {
  err.value = '';
  if (!form.title.trim()) { err.value = 'Vui lòng nhập tiêu đề.'; return; }
  const payload = { ...form, title: form.title.trim(), file_ids: uploadedFiles.value.map((f) => f.id) };
  if (form.status === 'scheduled') {
    if (!isFuture(form.publish_at)) { err.value = 'Vui lòng chọn giờ đăng ở tương lai.'; return; }
    payload.status = 'published';
  } else {
    // Để trống = giữ giờ đăng cũ; riêng bài đang hẹn giờ mà chọn "Đăng ngay" thì phải gửi giờ hiện tại.
    payload.publish_at = form.status === 'published' && isFuture(props.editPost?.publish_at) ? nowInput() : null;
  }
  if (form.type === 'poll') {
    const opts = pollOptionsText.value.split('\n').map((s) => s.trim()).filter(Boolean);
    if (!pollLocked.value && opts.length < 2) { err.value = 'Bình chọn cần ít nhất 2 lựa chọn.'; return; }
    payload.poll = { ...poll, max_choices: poll.multi ? poll.max_choices : null, options: pollLocked.value ? undefined : opts };
  }
  if (form.type === 'event') {
    if (!ev.start_at) { err.value = 'Vui lòng chọn thời gian bắt đầu sự kiện.'; return; }
    payload.event = { ...ev };
  }
  saving.value = true;
  try {
    const r = isEdit.value ? await newsApi.update(props.editPost.id, payload) : await newsApi.create(payload);
    // Gỡ tệp cũ sau khi bài đã lưu; máy chủ tự kiểm quyền từng tệp.
    for (const id of removedIds.value) {
      try { await api.del(`/api/files/${id}`); } catch (e) { toast.push(e.message, 'error'); }
    }
    if (r?.review) toast.push('Đã gửi duyệt bài viết.', 'info');
    else if (r?.status === 'draft') toast.push('Đã lưu nháp.', 'success');
    else if (form.status === 'scheduled') toast.push('Đã hẹn giờ đăng bài.', 'success');
    else toast.push(isEdit.value ? 'Đã cập nhật bài viết.' : 'Đã đăng bài viết.', 'success');
    emit('saved', r?.id || props.editPost?.id);
  } catch (e) { err.value = e.message || 'Không lưu được bài viết.'; }
  finally { saving.value = false; }
}

watch(() => props.open, (o) => { if (o) init(); });
</script>

<style scoped>
.np-scroll { max-height: 68vh; overflow-y: auto; padding-right: 4px; }
.np-req { color: var(--danger); }
.np-box { padding: 12px 14px; border-radius: var(--r); background: var(--surface-2); border: 1px solid var(--border); margin-top: 10px; }
.np-box h4 { margin: 0 0 10px; font-size: 13px; }
.np-checks { display: flex; flex-wrap: wrap; gap: 12px 18px; }
.np-files { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.np-chip { display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: var(--r-xs); background: var(--surface-2); border: 1px solid var(--border); font-size: 12px; }
.np-undo { border: none; background: none; padding: 0; color: var(--accent-strong); cursor: pointer; }
.np-x { border: none; background: transparent; padding: 0; color: var(--ink-faint); }
.np-up { display: inline-flex; align-items: center; gap: 5px; padding: 5px 10px; border: 1px dashed var(--border-strong); border-radius: var(--r-sm); font-size: 12.5px; cursor: pointer; }
.np-err { margin-top: 10px; color: var(--danger); font-size: 13px; }
</style>

// Trạng thái dùng chung của trang Tuyển dụng: meta/quyền, danh sách đợt, "đợt đang chọn" (chi tiết + ứng viên + lịch),
// trạng thái các ngăn/biểu mẫu và hộp xác nhận. Tạo một lần ở RecruitView rồi provide cho các thành phần con.
import { computed, inject, reactive, ref } from 'vue';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import { CAMPAIGN_STATUS, COUNCIL_ROLES, METHODS, RESULTS, SCORING, errText, sampleGet } from './recruitShared';

export const RECRUIT_KEY = Symbol('recruit');

export function useRecruit() {
  return inject(RECRUIT_KEY);
}

const DENIED_CANDIDATES = 'Hồ sơ ứng viên là dữ liệu cá nhân: chỉ người có quyền quản lý tuyển dụng và thành viên hội đồng của đợt được xem.';

export function createRecruit() {
  const auth = useAuthStore();
  const toast = useToastStore();

  const meta = ref(null);
  const counts = ref({ sheets: 0, requests: 0, plans: 0 });
  const allCampaigns = ref([]);
  const baseLoading = ref(false);
  const baseError = ref('');
  const baseForbidden = ref(false);
  /** Tăng sau mỗi thao tác ghi thành công: các danh sách phụ (bảng lọc, báo cáo, phiếu chấm…) tự tải lại. */
  const version = ref(0);

  const selectedId = ref(null);
  const ctx = ref(null);
  const cands = ref(null);
  const schedules = ref([]);
  const ctxLoading = ref(false);
  const ctxError = ref('');
  const candsDenied = ref('');

  const ui = reactive({
    campaignDrawer: false,
    candidateId: null,
    campaignForm: { open: false, campaign: null },
    positionForm: { open: false, position: null },
    councilForm: false,
    candidateForm: { open: false, candidate: null },
    scheduleForm: false,
    sheet: { open: false, candidateId: null, roundId: null }
  });
  const confirmState = reactive({ open: false, title: '', message: '', label: 'Xác nhận', variant: 'accent', reason: null, reasonText: '', resolve: null });

  const perms = computed(() => meta.value?.perms || {});
  const labels = computed(() => ({
    status: meta.value?.campaign_status || CAMPAIGN_STATUS,
    methods: meta.value?.methods || METHODS,
    roles: meta.value?.council_roles || COUNCIL_ROLES,
    scoring: meta.value?.scoring || SCORING,
    results: meta.value?.results || RESULTS
  }));

  async function get(url) {
    if (auth.previewMode) {
      const v = sampleGet(url);
      if (v === null) throw Object.assign(new Error('Chế độ xem mẫu không có dữ liệu cho mục này'), { status: 404 });
      return v;
    }
    return api.get(url);
  }

  /**
   * Thao tác ghi. Trả `{ ok, data }`, `{ error, message }` hoặc `{ preview: true }` (chế độ xem mẫu, không gọi máy chủ).
   * `ok` là chuỗi hoặc hàm (data) => chuỗi cho toast thành công.
   */
  async function mutate({ method = 'post', url, body, ok, fail }) {
    if (auth.previewMode) {
      toast.push('Chế độ xem mẫu: thao tác không gửi lên máy chủ.');
      return { preview: true };
    }
    try {
      const data = method === 'del' ? await api.del(url) : await api[method](url, body ?? {});
      const msg = typeof ok === 'function' ? ok(data) : ok;
      if (msg) toast.push(msg, 'ok', 3600);
      return { ok: true, data };
    } catch (e) {
      return { error: e, message: errText(e, fail) };
    }
  }
  function toastError(result) {
    if (result?.error) toast.push(result.message, 'danger', 4500);
  }

  async function loadCampaigns() {
    const list = await get('/api/recruit/campaigns');
    allCampaigns.value = Array.isArray(list) ? list : [];
  }
  async function loadCounts() {
    try {
      const c = await get('/api/recruit/counts');
      if (c) counts.value = c;
    } catch {
      // Số đếm chỉ để hiển thị phụ; lỗi ở đây không chặn trang.
    }
  }
  async function loadBase() {
    baseLoading.value = true;
    baseError.value = '';
    baseForbidden.value = false;
    try {
      const [m] = await Promise.all([get('/api/recruit/meta'), loadCampaigns()]);
      meta.value = m;
      await loadCounts();
    } catch (e) {
      baseForbidden.value = e?.status === 403;
      baseError.value = errText(e, 'Không tải được dữ liệu tuyển dụng');
    } finally {
      baseLoading.value = false;
    }
  }

  async function loadCtx({ silent = false } = {}) {
    const id = selectedId.value;
    if (!id) return;
    if (!silent) ctxLoading.value = true;
    ctxError.value = '';
    try {
      const c = await get(`/api/recruit/campaigns/${id}`);
      if (selectedId.value !== id) return;
      let list = null;
      let sched = [];
      if (c?.access?.candidates) {
        const [a, b] = await Promise.all([get(`/api/recruit/campaigns/${id}/candidates`), get(`/api/recruit/campaigns/${id}/schedules`)]);
        list = a;
        sched = Array.isArray(b) ? b : [];
      }
      if (selectedId.value !== id) return;
      ctx.value = c;
      cands.value = list;
      schedules.value = sched;
      candsDenied.value = c?.access?.candidates ? '' : DENIED_CANDIDATES;
    } catch (e) {
      if (selectedId.value !== id) return;
      ctxError.value = errText(e, 'Không tải được đợt tuyển dụng');
    } finally {
      if (selectedId.value === id) ctxLoading.value = false;
    }
  }
  async function selectCampaign(id) {
    const next = id ? Number(id) : null;
    if (selectedId.value !== next) {
      selectedId.value = next;
      ctx.value = null;
      cands.value = null;
      schedules.value = [];
      candsDenied.value = '';
      ctxError.value = '';
    }
    if (next) await loadCtx();
  }
  /** Chọn sẵn một đợt cho tab Ứng viên / Lịch: ưu tiên đợt đang triển khai có hồ sơ. */
  function ensureSelected() {
    if (selectedId.value || !allCampaigns.value.length) return;
    const list = allCampaigns.value;
    const pick = list.find((c) => ['open', 'in_progress', 'finalized'].includes(c.status) && c.candidate_count > 0)
      || list.find((c) => c.candidate_count > 0) || list[0];
    selectCampaign(pick.id);
  }
  async function openCampaign(id) {
    ui.campaignDrawer = true;
    await selectCampaign(id);
  }
  function openCandidate(id) {
    ui.candidateId = Number(id);
  }
  function openSheet(candidateId, roundId) {
    ui.sheet.candidateId = Number(candidateId);
    ui.sheet.roundId = Number(roundId);
    ui.sheet.open = true;
  }

  /** Sau thao tác ghi: tải lại danh sách đợt, số đếm, đợt đang chọn; báo các danh sách phụ tải lại. */
  async function refresh() {
    version.value += 1;
    await Promise.allSettled([loadCampaigns(), loadCounts(), loadCtx({ silent: true })]);
  }
  async function reloadAll() {
    await loadBase();
    version.value += 1;
    if (selectedId.value) await loadCtx();
  }

  /** Hộp xác nhận dùng chung. Trả `{ reason }` khi đồng ý, `null` khi hủy. */
  function confirm({ title, message = '', label = 'Xác nhận', variant = 'accent', reason = null }) {
    if (confirmState.resolve) confirmState.resolve(null);
    return new Promise((resolve) => {
      Object.assign(confirmState, { open: true, title, message, label, variant, reason, reasonText: '', resolve });
    });
  }
  function answerConfirm(yes) {
    const resolve = confirmState.resolve;
    const reason = (confirmState.reasonText || '').trim();
    if (yes && confirmState.reason?.required && !reason) {
      toast.push(`Vui lòng nhập ${String(confirmState.reason.label || 'lý do').toLowerCase()}`, 'danger');
      return;
    }
    confirmState.open = false;
    confirmState.resolve = null;
    if (resolve) resolve(yes ? { reason } : null);
  }

  // reactive(): các ref được tự mở (rc.meta, rc.ctx…) cả trong script lẫn template của thành phần con.
  return reactive({
    auth, toast, meta, counts, allCampaigns, baseLoading, baseError, baseForbidden, version,
    selectedId, ctx, cands, schedules, ctxLoading, ctxError, candsDenied,
    ui, confirmState, perms, labels,
    get, mutate, toastError, loadBase, loadCtx, selectCampaign, ensureSelected, openCampaign, openCandidate, openSheet,
    refresh, reloadAll, confirm, answerConfirm
  });
}

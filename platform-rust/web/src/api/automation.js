import { api } from '@/api/client';

const base = '/api/automation';

export const automationApi = {
  meta: () => api.get(`${base}/meta`),
  scheduleMeta: () => api.get(`${base}/schedule-meta`),
  // Dòng 481 — gộp cả ba danh sách mẫu: bản gốc, mẫu theo lịch, và bộ kịch bản LIÊN ỨNG DỤNG.
  // Bản Node chưa có `templates-apps`, nên lỗi của riêng lời gọi đó không được làm hỏng cả danh sách.
  templates: async () => {
    const [a, b, c] = await Promise.all([
      api.get(`${base}/templates`),
      api.get(`${base}/templates-more`).catch(() => []),
      api.get(`${base}/templates-apps`).catch(() => [])
    ]);
    const ds = [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : []), ...(Array.isArray(c) ? c : [])];
    // Khóa trùng thì giao diện hiện hai thẻ giống hệt nhau — giữ thẻ gặp trước.
    const thay = new Set();
    return ds.filter((t) => t && t.key && !thay.has(t.key) && thay.add(t.key));
  },
  sample: (event) => api.get(`${base}/sample`, { query: { event } }),
  testUnsaved: (rule, payload) => api.post(`${base}/test`, { rule, payload }),

  rules: () => api.get(`${base}/rules`),
  rule: (id) => api.get(`${base}/rules/${id}`),
  createRule: (body) => api.post(`${base}/rules`, body),
  updateRule: (id, body) => api.put(`${base}/rules/${id}`, body),
  deleteRule: (id) => api.del(`${base}/rules/${id}`),
  toggleRule: (id, enabled) => api.post(`${base}/rules/${id}/toggle`, { enabled }),
  duplicateRule: (id) => api.post(`${base}/rules/${id}/duplicate`, {}),
  secret: (id, actionId) => api.get(`${base}/rules/${id}/secret`, { query: { action: actionId } }),
  testRule: (id, payload, execute = false) => api.post(`${base}/rules/${id}/test`, { payload, execute }),

  runs: (query) => api.get(`${base}/runs`, { query }),
  run: (id) => api.get(`${base}/runs/${id}`),
  createHook: (id) => api.post(`${base}/rules/${id}/hook`, {}),
  retryRun: (id, step) => api.post(`${base}/runs/${id}/retry`, step === undefined ? {} : { step }),

  /** Cột của bảng dữ liệu đích (hành động tạo bản ghi). */
  table: (id) => api.get(`/api/tables/${id}`)
};

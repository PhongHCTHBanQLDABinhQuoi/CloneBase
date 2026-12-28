import { api } from '@/api/client';

// API phân hệ Bồi thường – GPMB (crates/platform-web/src/gpmb*). Không ghi log, không lưu đệm dữ liệu người dân.
// Đường `/api/files*` thuộc lõi (hiện do cổng chuyển sang Node).
export const gpmbApi = {
  meta: () => api.get('/api/gpmb/meta'),

  list: (query) => api.get('/api/gpmb/cases', { query }),
  detail: (id) => api.get(`/api/gpmb/cases/${id}`),
  create: (body) => api.post('/api/gpmb/cases', body),
  update: (id, body) => api.put(`/api/gpmb/cases/${id}`, body),
  remove: (id) => api.del(`/api/gpmb/cases/${id}`),

  saveStep: (id, key, body) => api.put(`/api/gpmb/cases/${id}/steps/${encodeURIComponent(key)}`, body),
  savePlan: (id, body) => api.put(`/api/gpmb/cases/${id}/plan`, body),
  addPayment: (id, body) => api.post(`/api/gpmb/cases/${id}/payments`, body),
  deletePayment: (pid) => api.del(`/api/gpmb/payments/${pid}`),

  wfJobs: (query) => api.get('/api/gpmb/wf-jobs', { query }),
  linkWorkflow: (id, jobId) => api.put(`/api/gpmb/cases/${id}/workflow`, { job_id: jobId }),

  files: (id) => api.get('/api/files', { query: { entity: 'gpmb_case', entity_id: id } }),
  // Tải lên KHÔNG kèm thực thể (tệp tạm chỉ người tải xem được) rồi gắn qua tuyến của phân hệ — backend kiểm quyền hồ sơ.
  uploadTemp: (fileList) => api.upload(fileList),
  attachFiles: (id, fileIds) => api.post(`/api/gpmb/cases/${id}/files`, { file_ids: fileIds }),
  deleteFile: (id, fid) => api.del(`/api/gpmb/cases/${id}/files/${fid}`),

  importTemplate: () => api.download('/api/gpmb/import/template', 'mau-nhap-ho-so-gpmb.xlsx'),
  importPreview: (body) => api.post('/api/gpmb/import/preview', body),
  importCommit: (body) => api.post('/api/gpmb/import/commit', body),

  report: (query) => api.get('/api/gpmb/report', { query }),
  exportReport: (query) => api.download(api.withQuery('/api/gpmb/report', { ...query, format: 'xlsx' }), 'bao-cao-tien-do-gpmb.xlsx'),

  alerts: (query) => api.get('/api/gpmb/alerts', { query }),
  history: (id) => api.get(`/api/gpmb/cases/${id}/history`),
  exportCases: (query) => api.download(api.withQuery('/api/gpmb/cases/export', query), 'danh-sach-ho-so-gpmb.xlsx'),
  bulk: (body) => api.post('/api/gpmb/cases/bulk', body),
  fillDocument: (id, templateB64, fallback) => api.postDownload(`/api/gpmb/cases/${id}/document`, { template_b64: templateB64 }, fallback),

  settings: () => api.get('/api/gpmb/settings'),
  saveCatalog: (key, items) => api.put(`/api/gpmb/settings/catalogs/${key}`, { items }),
  resetCatalog: (key) => api.del(`/api/gpmb/settings/catalogs/${key}`),
  saveOptions: (body) => api.put('/api/gpmb/settings/options', body)
};

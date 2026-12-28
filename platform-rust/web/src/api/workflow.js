import { api } from '@/api/client';

const J = '/api/workflow/jobs';
const T = '/api/workflow/templates';

export const workflowApi = {
  meta: () => api.get('/api/workflow/meta'),
  // Mẫu quy trình
  templates: (query) => api.get(T, { query }),
  template: (id) => api.get(`${T}/${id}`),
  createTemplate: (body) => api.post(T, body),
  updateTemplate: (id, body) => api.put(`${T}/${id}`, body),
  removeTemplate: (id) => api.del(`${T}/${id}`),
  setTemplateStatus: (id, isActive) => api.post(`${T}/${id}/status`, { is_active: isActive }),
  seedBase: () => api.post(`${T}/seed-base`, {}),
  archiveBulk: (id, body) => api.post(`${T}/${id}/archive`, body),
  autoArchive: (id) => api.post(`${T}/${id}/auto-archive`, {}),
  stats: (id, query) => api.get(`${T}/${id}/stats`, { query }),
  exportStats: (id, query, format) => api.download(api.withQuery(`${T}/${id}/stats`, { ...query, format }), `thong-ke-quy-trinh.${format}`),
  report: (id, query) => api.get(`${T}/${id}/report`, { query }),
  exportReport: (id, query) => api.download(api.withQuery(`${T}/${id}/report`, { ...query, format: 'xlsx' }), 'bao-cao-quy-trinh.xlsx'),
  exportVisits: (id, query) => api.download(api.withQuery(`${T}/${id}/visits-export`, query), 'lich-su-buoc.xlsx'),
  // Mẫu in
  printTemplates: (tid) => api.get(`${T}/${tid}/print-templates`),
  addPrintTemplate: (tid, body) => api.post(`${T}/${tid}/print-templates`, body),
  updatePrintTemplate: (pid, body) => api.put(`/api/workflow/print-templates/${pid}`, body),
  removePrintTemplate: (pid) => api.del(`/api/workflow/print-templates/${pid}`),
  printSample: (tid) => api.download(`${T}/${tid}/print-templates/sample`, 'mau-in.docx'),
  printJob: (id, pid, comments) => api.download(api.withQuery(`${J}/${id}/print/${pid}`, { comments: comments ? '1' : '0' }), 'phieu.docx'),
  // Phiếu
  jobs: (query) => api.get(J, { query }),
  exportJobs: (query, format) => api.download(api.withQuery(J, { ...query, format }), `phieu-quy-trinh.${format}`),
  counts: (query) => api.get('/api/workflow/counts', { query }),
  tags: () => api.get('/api/workflow/tags'),
  lookup: (code) => api.get(`${J}/lookup`, { query: { code } }),
  bulk: (body) => api.post(`${J}/bulk`, body),
  handlerStats: (query) => api.get('/api/workflow/stats/handlers', { query }),
  exportHandlerStats: (query, format) => api.download(api.withQuery('/api/workflow/stats/handlers', { ...query, format }), `nguoi-xu-ly.${format}`),
  job: (id) => api.get(`${J}/${id}`),
  qr: (id) => api.get(`${J}/${id}/qr`),
  createJob: (body) => api.post(J, body),
  updateJob: (id, body) => api.put(`${J}/${id}`, body),
  // forward | back | reassign | complete | cancel | fail | reopen | transfer | archive
  act: (id, action, body = {}) => api.post(`${J}/${id}/${action}`, body),
  followers: (id, userIds) => api.put(`${J}/${id}/followers`, { user_ids: userIds }),
  setTags: (id, tags) => api.put(`${J}/${id}/tags`, { tags }),
  addChecklist: (id, content) => api.post(`${J}/${id}/checklist`, { content }),
  setChecklist: (id, cid, done) => api.put(`${J}/${id}/checklist/${cid}`, { done }),
  linkRequest: (id, body) => api.post(`${J}/${id}/link-request`, body),
  unlinkRequest: (id, linkId) => api.del(`${J}/${id}/link-request/${linkId}`),
  createTask: (id, body) => api.post(`${J}/${id}/tasks`, body),
  esign: (id, body) => api.post(`${J}/${id}/esign`, body),
  signForward: (id, body) => api.post(`${J}/${id}/sign-forward`, body),
  lockFile: (id, fid, locked) => api.post(`${J}/${id}/files/${fid}/lock`, { locked }),
  // Nhập tệp, trường bảng
  importPreview: (body) => api.post('/api/workflow/import/preview', body),
  importRun: (body) => api.post('/api/workflow/import', body),
  tableParse: (body) => api.post('/api/workflow/table-parse', body),
  tableOptions: (tableId, q) => api.get('/api/workflow/table-options', { query: { table_id: tableId, q } }),
  // Đề xuất để liên kết
  requests: (q) => api.get('/api/requests', { query: { q, limit: 50 } })
};

import { api } from '@/api/client';

export const esignApi = {
  meta: () => api.get('/api/esign/meta'),
  drafts: () => api.get('/api/esign/drafts'),
  saveDraft: (id, payload) => (id ? api.put(`/api/esign/drafts/${id}`, { payload }) : api.post('/api/esign/drafts', { payload })),
  deleteDraft: (id) => api.del(`/api/esign/drafts/${id}`),
  handoverOptions: (id) => api.get(`/api/esign/${id}/handover`),
  handover: (id, body) => api.post(`/api/esign/${id}/handover`, body),
  driveSearch: (q) => api.get('/api/drive/search', { query: { q } }),
  fromDrive: (id) => api.post(`/api/drive/files/${id}/send-to-esign`, {}),
  counts: () => api.get('/api/esign/counts'),
  list: (query) => api.get('/api/esign', { query }),
  bySource: (sourceType, sourceId) => api.get('/api/esign/by-source', { query: { source_type: sourceType, source_id: sourceId } }),
  sourceFiles: (query) => api.get('/api/esign/source-files', { query }),
  detail: (id) => api.get(`/api/esign/${id}`),
  create: (body) => api.post('/api/esign', body),

  sign: (id, body) => api.post(`/api/esign/${id}/sign`, body),
  number: (id, body) => api.post(`/api/esign/${id}/number`, body),
  approve: (id, body) => api.post(`/api/esign/${id}/approve`, body),
  reject: (id, reason) => api.post(`/api/esign/${id}/reject`, { reason }),
  void: (id, reason) => api.post(`/api/esign/${id}/void`, { reason }),
  finalize: (id) => api.post(`/api/esign/${id}/finalize`, {}),
  remind: (id) => api.post(`/api/esign/${id}/remind`, {}),
  watchers: (id, watchers) => api.put(`/api/esign/${id}/watchers`, { watchers }),
  batchSign: (body) => api.post('/api/esign/batch-sign', body),

  record: (id) => api.get(`/api/esign/${id}/record`),
  recordPdf: (id, code) => api.download(`/api/esign/${id}/record.pdf`, `bien-ban-ky-${code || id}.pdf`),
  downloadFile: (fileId, name) => api.download(`/api/files/${fileId}`, name || `tai-lieu-${fileId}.pdf`),
  fileUrl: (fileId) => `/api/files/${fileId}?inline=1`,

  signatures: () => api.get('/api/esign/signatures'),
  createSignature: (body) => api.post('/api/esign/signatures', body),
  updateSignature: (id, body) => api.put(`/api/esign/signatures/${id}`, body),
  deleteSignature: (id) => api.del(`/api/esign/signatures/${id}`),

  appearance: () => api.get('/api/esign/appearance'),
  saveAppearance: (body) => api.put('/api/esign/appearance/me', body),
  resetAppearance: () => api.del('/api/esign/appearance/me'),

  // Tệp gửi dạng byte thô (không multipart); máy chủ chỉ tính mã băm, không lưu.
  verifyFile: (file, code) => api.post('/api/esign/verify', undefined, { form: file, query: code ? { code } : undefined, headers: { 'Content-Type': 'application/pdf' } }),
  verifyCode: (code) => api.get(`/api/esign/verify/${encodeURIComponent(code)}`),

  report: (query) => api.get('/api/esign/report', { query }),
  exportReport: (query, format) => api.download(api.withQuery('/api/esign/report', { ...query, format }), `bao-cao-ky-dien-tu.${format}`),
  runSla: () => api.post('/api/esign/sla/run', {}),
  saveSettings: (body) => api.put('/api/esign/settings', body)
};

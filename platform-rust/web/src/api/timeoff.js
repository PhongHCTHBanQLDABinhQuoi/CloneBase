import { api } from '@/api/client';

export const timeoffApi = {
  types: (all = 0) => api.get('/api/timeoff/types', { query: all ? { all: 1 } : {} }),
  createType: (body) => api.post('/api/timeoff/types', body),
  updateType: (id, body) => api.put(`/api/timeoff/types/${id}`, body),
  deleteType: (id) => api.del(`/api/timeoff/types/${id}`),

  settings: () => api.get('/api/timeoff/settings'),
  saveSettings: (body) => api.put('/api/timeoff/settings', body),

  preview: (query, opts) => api.get('/api/timeoff/preview', { ...opts, query }),
  counts: () => api.get('/api/timeoff/requests/counts'),
  list: (query, opts) => api.get('/api/timeoff/requests', { ...opts, query }),
  exportList: (query) => api.download(api.withQuery('/api/timeoff/requests', { ...query, format: 'xlsx' }), 'nghi-phep.xlsx'),
  detail: (id) => api.get(`/api/timeoff/requests/${id}`),
  create: (body) => api.post('/api/timeoff/requests', body),
  bulkCreate: (body) => api.post('/api/timeoff/requests/bulk', body),
  update: (id, body) => api.put(`/api/timeoff/requests/${id}`, body),
  approve: (id, note) => api.post(`/api/timeoff/requests/${id}/approve`, { note }),
  bulkApprove: (ids, note) => api.post('/api/timeoff/requests/bulk-approve', { ids, note }),
  reject: (id, reason) => api.post(`/api/timeoff/requests/${id}/reject`, { reason }),
  cancel: (id, reason) => api.post(`/api/timeoff/requests/${id}/cancel`, { reason }),
  docx: (id, templateId) => api.download(api.withQuery(`/api/timeoff/requests/${id}/docx`, { template_id: templateId }), `don-nghi-phep-${id}.docx`),

  today: () => api.get('/api/timeoff/today'),
  calendar: (query) => api.get('/api/timeoff/calendar', { query }),
  overview: (query) => api.get('/api/timeoff/overview', { query }),

  balance: (query) => api.get('/api/timeoff/balances', { query }),
  balanceAll: (query) => api.get('/api/timeoff/balances/all', { query }),
  exportBalances: (query) => api.download(api.withQuery('/api/timeoff/balances/all', { ...query, format: 'xlsx' }), 'quy-phep.xlsx'),
  updateBalance: (uid, body) => api.put(`/api/timeoff/balances/${uid}`, body),
  accrue: () => api.post('/api/timeoff/balances/accrue', {}),
  carryOver: (body) => api.post('/api/timeoff/balances/carry-over', body),
  importBalances: (body) => api.post('/api/timeoff/balances/import', body),

  comp: (userId) => api.get('/api/timeoff/comp', { query: { user_id: userId } }),
  addComp: (body) => api.post('/api/timeoff/comp', body),
  revokeComp: (gid, reason) => api.post(`/api/timeoff/comp/${gid}/revoke`, { reason }),

  ledger: (query) => api.get('/api/timeoff/ledger', { query }),
  ledgerReport: (query) => api.get('/api/timeoff/ledger/report', { query }),
  exportLedgerReport: (query) => api.download(api.withQuery('/api/timeoff/ledger/report', { ...query, format: 'xlsx' }), 'so-bien-dong-phep.xlsx'),

  report: (query) => api.get('/api/timeoff/report', { query }),
  exportReport: (query) => api.download(api.withQuery('/api/timeoff/report', { ...query, format: 'xlsx' }), 'bao-cao-nghi-phep.xlsx'),

  templates: (all = 1) => api.get('/api/timeoff/templates', { query: all ? { all: 1 } : {} }),
  templateVariables: () => api.get('/api/timeoff/templates/variables'),
  downloadSample: () => api.download('/api/timeoff/templates/sample', 'mau-don-nghi-phep.docx'),
  createTemplate: (body) => api.post('/api/timeoff/templates', body),
  updateTemplate: (tid, body) => api.put(`/api/timeoff/templates/${tid}`, body),
  deleteTemplate: (tid) => api.del(`/api/timeoff/templates/${tid}`)
};

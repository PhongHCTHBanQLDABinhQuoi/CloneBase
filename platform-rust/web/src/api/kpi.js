import { api } from '@/api/client';

const B = '/api/kpi';
const dl = (path, query, name) => api.download(api.withQuery(B + path, query), name);

export const kpiApi = {
  meta: () => api.get(`${B}/meta`),
  home: () => api.get(`${B}/home`),

  periods: () => api.get(`${B}/periods`),
  period: (id) => api.get(`${B}/periods/${id}`),
  createPeriod: (body) => api.post(`${B}/periods`, body),
  updatePeriod: (id, body) => api.put(`${B}/periods/${id}`, body),
  deletePeriod: (id) => api.del(`${B}/periods/${id}`),
  periodAction: (id, action) => api.post(`${B}/periods/${id}/${action}`, {}),
  exportPeriod: (id) => dl(`/periods/${id}/export`, { format: 'xlsx' }, 'ket-qua-danh-gia.xlsx'),
  bulkApprove: (ids) => api.post(`${B}/bulk-approve`, { ids }),

  evaluation: (id) => api.get(`${B}/evaluations/${id}`),
  evidence: (id) => api.get(`${B}/evaluations/${id}/evidence`),
  saveScores: (id, body) => api.put(`${B}/evaluations/${id}/scores`, body),
  evalAction: (id, action, body = {}) => api.post(`${B}/evaluations/${id}/${action}`, body),
  deleteEvaluation: (id, reason) => api.del(`${B}/evaluations/${id}`, { reason }),
  appealEvaluation: (id, content) => api.post(`${B}/evaluations/${id}/appeals`, { content }),
  respondAppeal: (aid, body) => api.post(`${B}/appeals/${aid}/respond`, body),

  peer: (pid) => api.get(`${B}/peer/${pid}`),
  savePeer: (pid, rid, body) => api.put(`${B}/peer/${pid}/${rid}`, body),

  violations: (query) => api.get(`${B}/violations`, { query }),
  violation: (id) => api.get(`${B}/violations/${id}`),
  formOf: (query) => api.get(`${B}/violations/form-of`, { query }),
  createViolation: (body) => api.post(`${B}/violations`, body),
  updateViolation: (id, body) => api.put(`${B}/violations/${id}`, body),
  deleteViolation: (id, reason) => api.del(`${B}/violations/${id}`, { reason }),
  syncList: (query) => api.get(`${B}/violations/sync`, { query }),
  syncConfirm: (items) => api.post(`${B}/violations/confirm`, { items }),
  exportPl2: (month) => dl('/violations/export-pl2', { month, format: 'xlsx' }, 'phu-luc-II.xlsx'),

  quarter: (query) => api.get(`${B}/quarter`, { query }),
  quarterAction: (action, body) => api.post(`${B}/quarter/${action}`, body),
  appealQuarter: (rid, content) => api.post(`${B}/quarter/results/${rid}/appeals`, { content }),
  exportQuarter: (query) => dl('/quarter/export', { ...query, format: 'xlsx' }, 'phu-luc-I.xlsx'),
  runReminders: (date) => api.post(`${B}/reminders/run`, { date }),

  extMeta: () => api.get(`${B}/ext/meta`),
  saveConfig: (body) => api.put(`${B}/ext/config`, body),
  quyChe: () => api.get(`${B}/quy-che`),
  napQuyChe: (body) => api.put(`${B}/quy-che`, body),
  goQuyChe: () => api.del(`${B}/quy-che`),
  compare: (query) => api.get(`${B}/compare`, { query }),
  exportCompare: (query) => dl('/compare', { ...query, format: 'xlsx' }, 'so-sanh-ket-qua.xlsx'),

  annual: (query) => api.get(`${B}/annual`, { query }),
  annualDetail: (id) => api.get(`${B}/annual/${id}`),
  annualGenerate: (year) => api.post(`${B}/annual/generate`, { year }),
  annualRecompute: (year) => api.post(`${B}/annual/recompute`, { year }),
  annualBulkApprove: (year, ids) => api.post(`${B}/annual/bulk-approve`, { year, ids }),
  exportAnnual: (query) => dl('/annual/export', { ...query, format: 'xlsx' }, 'xep-loai-nam.xlsx'),
  annualSelf: (id, body) => api.put(`${B}/annual/${id}/self`, body),
  annualReview: (id, body) => api.put(`${B}/annual/${id}/review`, body),
  annualAction: (id, action, body = {}) => api.post(`${B}/annual/${id}/${action}`, body),

  matrix: (query) => api.get(`${B}/matrix`, { query }),
  savePotential: (year, items) => api.put(`${B}/matrix/potential`, { year, items }),
  matrixHistory: (userId) => api.get(`${B}/matrix/history`, { query: { user_id: userId } }),

  catalog: (query) => api.get(`${B}/products/catalog`, { query }),
  createCatalog: (body) => api.post(`${B}/products/catalog`, body),
  updateCatalog: (id, body) => api.put(`${B}/products/catalog/${id}`, body),
  deleteCatalog: (id) => api.del(`${B}/products/catalog/${id}`),
  importCatalog: (fileId, dryRun) => api.post(`${B}/products/catalog/import`, { file_id: fileId, dry_run: dryRun }),
  catalogTemplate: () => api.download(`${B}/products/catalog/template`, 'mau-danh-muc.xlsx'),
  exportCatalog: (query) => dl('/products/catalog', { ...query, format: 'xlsx' }, 'danh-muc-san-pham.xlsx'),

  sheets: (query) => api.get(`${B}/products/sheets`, { query }),
  sheet: (id) => api.get(`${B}/products/sheets/${id}`),
  createSheet: (body) => api.post(`${B}/products/sheets`, body),
  updateSheet: (id, body) => api.put(`${B}/products/sheets/${id}`, body),
  deleteSheet: (id) => api.del(`${B}/products/sheets/${id}`),
  sheetAction: (id, action, body = {}) => api.post(`${B}/products/sheets/${id}/${action}`, body),
  createItem: (id, body) => api.post(`${B}/products/sheets/${id}/items`, body),
  updateItem: (id, iid, body) => api.put(`${B}/products/sheets/${id}/items/${iid}`, body),
  deleteItem: (id, iid) => api.del(`${B}/products/sheets/${id}/items/${iid}`),
  exportSheets: (query) => dl('/products/sheets', { ...query, format: 'xlsx' }, 'tong-hop-san-pham.xlsx'),
  exportSheet: (id) => dl(`/products/sheets/${id}`, { format: 'xlsx' }, 'bang-san-pham.xlsx')
};

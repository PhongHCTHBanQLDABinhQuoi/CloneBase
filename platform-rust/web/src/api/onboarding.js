import { api } from '@/api/client';

const B = '/api/onboarding';

export const onboardingApi = {
  meta: () => api.get(`${B}/meta`),
  importTemplate: () => api.download(`${B}/import`, 'mau-nhap-hoi-nhap.xlsx'),
  importRun: (body) => api.post(`${B}/import`, body),
  counts: () => api.get(`${B}/counts`),
  settings: () => api.get(`${B}/settings`),
  saveSettings: (body) => api.put(`${B}/settings`, body),
  runProbation: () => api.post(`${B}/probation/run`, {}),

  templates: (query) => api.get(`${B}/templates`, { query }),
  template: (id) => api.get(`${B}/templates/${id}`),
  createTemplate: (body) => api.post(`${B}/templates`, body),
  updateTemplate: (id, body) => api.put(`${B}/templates/${id}`, body),
  deleteTemplate: (id) => api.del(`${B}/templates/${id}`),
  copyTemplate: (id) => api.post(`${B}/templates/${id}/copy`, {}),
  addTemplateItem: (tid, body) => api.post(`${B}/templates/${tid}/items`, body),
  updateTemplateItem: (iid, body) => api.put(`${B}/template-items/${iid}`, body),
  deleteTemplateItem: (iid) => api.del(`${B}/template-items/${iid}`),
  reorder: (tid, ids) => api.post(`${B}/templates/${tid}/reorder`, { ids }),
  preview: (tid, query) => api.get(`${B}/templates/${tid}/preview`, { query }),

  processes: (query) => api.get(`${B}/processes`, { query }),
  exportCsv: (query) => api.download(api.withQuery(`${B}/processes`, { ...query, format: 'csv' }), 'hoi-nhap-nghi-viec.csv'),
  process: (id) => api.get(`${B}/processes/${id}`),
  startProcess: (body) => api.post(`${B}/processes`, body),
  updateProcess: (id, body) => api.put(`${B}/processes/${id}`, body),
  cancelProcess: (id, reason) => api.post(`${B}/processes/${id}/cancel`, { reason }),
  addItem: (pid, body) => api.post(`${B}/processes/${pid}/items`, body),

  updateItem: (iid, body) => api.put(`${B}/items/${iid}`, body),
  done: (iid, note) => api.post(`${B}/items/${iid}/done`, note ? { note } : {}),
  skip: (iid, reason) => api.post(`${B}/items/${iid}/skip`, { reason }),
  reopen: (iid) => api.post(`${B}/items/${iid}/reopen`, {}),
  start: (iid) => api.post(`${B}/items/${iid}/start`, {}),
  ack: (iid) => api.post(`${B}/items/${iid}/ack`, {}),
  form: (iid) => api.get(`${B}/items/${iid}/form`),
  submitForm: (iid, values) => api.post(`${B}/items/${iid}/form`, { values })
};

import { api } from '@/api/client';

const B = '/api/booking';

export const bookingApi = {
  meta: () => api.get(`${B}/meta`),
  counts: () => api.get(`${B}/counts`),
  saveSettings: (body) => api.put(`${B}/settings`, body),

  resources: (query) => api.get(`${B}/resources`, { query }),
  createResource: (body) => api.post(`${B}/resources`, body),
  updateResource: (rid, body) => api.put(`${B}/resources/${rid}`, body),
  deleteResource: (rid) => api.del(`${B}/resources/${rid}`),
  resourceLog: (rid) => api.get(`${B}/resources/${rid}/log`),
  saveRules: (kind, rid, body) => api.put(`${B}/resources/${kind}/${rid}/rules`, body),

  calendar: (query) => api.get(`${B}/calendar`, { query }),
  conflicts: (query) => api.get(`${B}/conflicts`, { query }),
  extras: (id) => api.get(`${B}/bookings/${id}/extras`),
  createTask: (id, body) => api.post(`${B}/bookings/${id}/tasks`, body),
  exportList: (query) => api.download(api.withQuery(`${B}/bookings`, { ...query, format: 'xlsx' }), 'danh-sach-dat-cho.xlsx'),
  groups: () => api.get(`${B}/groups`),
  createGroup: (body) => api.post(`${B}/groups`, body),
  updateGroup: (id, body) => api.put(`${B}/groups/${id}`, body),
  deleteGroup: (id) => api.del(`${B}/groups/${id}`),
  fields: (query) => api.get(`${B}/fields`, { query }),
  createField: (body) => api.post(`${B}/fields`, body),
  updateField: (id, body) => api.put(`${B}/fields/${id}`, body),
  deleteField: (id) => api.del(`${B}/fields/${id}`),
  sla: () => api.get(`${B}/sla`),
  saveSla: (hours) => api.put(`${B}/sla`, { hours }),
  watching: (kind, rid) => api.get(`${B}/resources/${kind}/${rid}/watch`),
  watch: (kind, rid, on) => (on ? api.put(`${B}/resources/${kind}/${rid}/watch`, {}) : api.del(`${B}/resources/${kind}/${rid}/watch`)),
  report: (query) => api.get(`${B}/report`, { query }),
  exportReport: (query) => api.download(api.withQuery(`${B}/report`, query), `bao-cao-tai-nguyen.${query.format}`),

  list: (query) => api.get(`${B}/bookings`, { query }),
  detail: (id) => api.get(`${B}/bookings/${id}`),
  create: (body) => api.post(`${B}/bookings`, body),
  update: (id, body) => api.put(`${B}/bookings/${id}`, body),
  batchPreview: (body) => api.post(`${B}/bookings/batch/preview`, body),
  batchCreate: (body) => api.post(`${B}/bookings/batch`, body),

  approve: (id, note) => api.post(`${B}/bookings/${id}/approve`, { note }),
  reject: (id, note) => api.post(`${B}/bookings/${id}/reject`, { note }),
  cancel: (id, reason) => api.post(`${B}/bookings/${id}/cancel`, { reason }),
  pickup: (id, body) => api.post(`${B}/bookings/${id}/pickup`, body),
  giveBack: (id, body) => api.post(`${B}/bookings/${id}/return`, body),
  editLog: (id, body) => api.put(`${B}/bookings/${id}/log`, body),
  changeResource: (id, body) => api.post(`${B}/bookings/${id}/change-resource`, body),
  group: (id) => api.get(`${B}/bookings/${id}/group`),
  groupApprove: (id, note) => api.post(`${B}/bookings/${id}/group/approve`, { note }),
  groupCancel: (id, body) => api.post(`${B}/bookings/${id}/group/cancel`, body)
};

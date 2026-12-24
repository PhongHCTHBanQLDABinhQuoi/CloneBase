import { api } from '@/api/client';

const M = '/api/meetings';

export const meetingsApi = {
  meta: () => api.get(`${M}/meta`),
  counts: () => api.get(`${M}/counts`),
  list: (query) => api.get(M, { query }),
  exportList: (query) => api.download(api.withQuery(M, { ...query, format: 'csv' }), 'danh-sach-cuoc-hop.csv'),
  week: (query) => api.get(`${M}/week`, { query }),
  exportWeek: (query) => api.download(api.withQuery(`${M}/week`, { ...query, format: 'csv' }), 'lich-cong-tac-tuan.csv'),
  check: (body) => api.post(`${M}/check`, body),

  detail: (id) => api.get(`${M}/${id}`),
  create: (body) => api.post(M, body),
  update: (id, body) => api.put(`${M}/${id}`, body),
  remove: (id) => api.del(`${M}/${id}`),
  cancel: (id, body) => api.post(`${M}/${id}/cancel`, body),
  respond: (id, body) => api.post(`${M}/${id}/respond`, body),
  attendance: (id, items) => api.put(`${M}/${id}/attendance`, { items }),
  minutes: (id, body) => api.put(`${M}/${id}/minutes`, body),

  addConclusion: (id, body) => api.post(`${M}/${id}/conclusions`, body),
  updateConclusion: (cid, body) => api.put(`${M}/conclusions/${cid}`, body),
  deleteConclusion: (cid) => api.del(`${M}/conclusions/${cid}`),
  assignConclusion: (cid, body) => api.post(`${M}/conclusions/${cid}/assign`, body),
  conclSettings: (id, body) => api.put(`${M}/${id}/conclusion/settings`, body),
  conclSubmit: (id) => api.post(`${M}/${id}/conclusion/submit`, {}),
  conclApprove: (id, note) => api.post(`${M}/${id}/conclusion/approve`, { note }),
  conclReturn: (id, note) => api.post(`${M}/${id}/conclusion/return`, { note }),
  conclReopen: (id) => api.post(`${M}/${id}/conclusion/reopen`, {}),
  conclSend: (id, body) => api.post(`${M}/${id}/conclusion/send`, body),

  addAgenda: (id, body) => api.post(`${M}/${id}/agenda`, body),
  updateAgenda: (aid, body) => api.put(`${M}/agenda/${aid}`, body),
  deleteAgenda: (aid) => api.del(`${M}/agenda/${aid}`),
  reorderAgenda: (id, ids) => api.post(`${M}/${id}/agenda/reorder`, { ids }),
  addPrep: (id, body) => api.post(`${M}/${id}/prep`, body),
  updatePrep: (pid, body) => api.put(`${M}/prep/${pid}`, body),
  deletePrep: (pid) => api.del(`${M}/prep/${pid}`),
  prepDone: (pid, note) => api.post(`${M}/prep/${pid}/done`, { note }),
  prepUndo: (pid) => api.post(`${M}/prep/${pid}/undo`, {}),

  addPoll: (id, body) => api.post(`${M}/${id}/polls`, body),
  vote: (pid, choices) => api.post(`${M}/polls/${pid}/vote`, { choices }),
  closePoll: (pid) => api.post(`${M}/polls/${pid}/close`, {}),
  reopenPoll: (pid) => api.post(`${M}/polls/${pid}/reopen`, {}),
  deletePoll: (pid) => api.del(`${M}/polls/${pid}`),
  exportPoll: (pid) => api.download(`${M}/polls/${pid}/export`, `ket-qua-bieu-quyet-${pid}.xlsx`),

  addGuests: (id, items) => api.post(`${M}/${id}/guests`, { items }),
  deleteGuest: (gid) => api.del(`${M}/guests/${gid}`),
  sendGuests: (id, body) => api.post(`${M}/${id}/guests/send`, body),

  saveMyNote: (id, body) => api.put(`${M}/${id}/my-note`, { body }),
  addNote: (id, body) => api.post(`${M}/${id}/notes`, { body }),
  updateNote: (nid, body) => api.put(`${M}/notes/${nid}`, { body }),
  deleteNote: (nid) => api.del(`${M}/notes/${nid}`),

  printData: (id, doc) => api.get(`${M}/${id}/print-data`, { query: { doc } }),
  docx: (id, templateId) => api.download(api.withQuery(`${M}/${id}/docx`, { template_id: templateId }), `van-ban-cuoc-hop-${id}.docx`),

  rooms: (query) => api.get(`${M}/rooms`, { query }),
  roomSchedule: (query) => api.get(`${M}/rooms/schedule`, { query }),
  createRoom: (body) => api.post(`${M}/rooms`, body),
  updateRoom: (rid, body) => api.put(`${M}/rooms/${rid}`, body),
  deleteRoom: (rid) => api.del(`${M}/rooms/${rid}`),

  seriesList: (query) => api.get(`${M}/series`, { query }),
  seriesDetail: (sid) => api.get(`${M}/series/${sid}`),
  seriesPreview: (body) => api.post(`${M}/series/preview`, body),
  createSeries: (body) => api.post(`${M}/series`, body),
  updateSeries: (sid, body) => api.put(`${M}/series/${sid}`, body),
  pauseSeries: (sid, reason) => api.post(`${M}/series/${sid}/pause`, { reason }),
  resumeSeries: (sid) => api.post(`${M}/series/${sid}/resume`, {}),
  endSeries: (sid, body) => api.post(`${M}/series/${sid}/end`, body),
  fixedSeries: (notify) => api.post(`${M}/series/fixed`, { notify }),
  generateSeries: () => api.post(`${M}/series/generate`, {}),

  stats: (query) => api.get(`${M}/stats`, { query }),
  exportStats: (query) => api.download(api.withQuery(`${M}/stats`, { ...query, format: 'xlsx' }), 'thong-ke-hop.xlsx'),
  templates: () => api.get(`${M}/templates`),
  createTemplate: (body) => api.post(`${M}/templates`, body),
  deleteTemplate: (tid) => api.del(`${M}/templates/${tid}`)
};

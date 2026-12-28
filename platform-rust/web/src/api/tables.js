import { api } from '@/api/client';

const T = (id) => `/api/tables/${id}`;

export const tablesApi = {
  meta: () => api.get('/api/tables/meta'),
  settings: () => api.get('/api/tables/settings'),
  saveSettings: (body) => api.put('/api/tables/settings', body),

  list: () => api.get('/api/tables'),
  get: (id) => api.get(T(id)),
  create: (body) => api.post('/api/tables', body),
  update: (id, body) => api.put(T(id), body),
  remove: (id, force) => api.del(api.withQuery(T(id), { force: force ? 1 : '' })),

  members: (id) => api.get(`${T(id)}/members`),
  saveMembers: (id, body) => api.put(`${T(id)}/members`, body),

  createColumn: (id, body) => api.post(`${T(id)}/columns`, body),
  updateColumn: (id, cid, body) => api.put(`${T(id)}/columns/${cid}`, body),
  deleteColumn: (id, cid) => api.del(`${T(id)}/columns/${cid}`),
  reorderColumns: (id, ids) => api.post(`${T(id)}/columns/reorder`, { ids }),
  checkFormula: (id, body) => api.post(`${T(id)}/formula/check`, body),
  options: (id, q, limit = 50) => api.get(`${T(id)}/options`, { query: { q, limit } }),

  records: (id, query) => api.get(`${T(id)}/records`, { query }),
  summary: (id, query) => api.get(`${T(id)}/summary`, { query }),
  record: (id, rid) => api.get(`${T(id)}/records/${rid}`),
  createRecord: (id, data) => api.post(`${T(id)}/records`, { data }),
  updateRecord: (id, rid, data) => api.put(`${T(id)}/records/${rid}`, { data }),
  deleteRecord: (id, rid) => api.del(`${T(id)}/records/${rid}`),
  bulkDelete: (id, ids) => api.post(`${T(id)}/records/bulk-delete`, { ids }),
  restoreRecord: (id, rid) => api.post(`${T(id)}/records/${rid}/restore`, {}),
  purgeRecord: (id, rid) => api.del(`${T(id)}/records/${rid}/purge`),
  emptyTrash: (id) => api.post(`${T(id)}/trash/empty`, {}),

  parseImport: (id, fileB64) => api.post(`${T(id)}/import/parse`, { file_b64: fileB64 }),
  importRows: (id, body) => api.post(`${T(id)}/import`, body),
  export: (id, query) => api.download(api.withQuery(`${T(id)}/export`, query), `bang-du-lieu.${query.format === 'xlsx' ? 'xlsx' : 'csv'}`),

  views: (id) => api.get(`${T(id)}/views`),
  createView: (id, body) => api.post(`${T(id)}/views`, body),
  updateView: (id, vid, body) => api.put(`${T(id)}/views/${vid}`, body),
  deleteView: (id, vid) => api.del(`${T(id)}/views/${vid}`),

  forms: (id) => api.get(`${T(id)}/forms`),
  createForm: (id, body) => api.post(`${T(id)}/forms`, body),
  updateForm: (id, fid, body) => api.put(`${T(id)}/forms/${fid}`, body),
  renewFormToken: (id, fid) => api.post(`${T(id)}/forms/${fid}/token`, {}),
  deleteForm: (id, fid) => api.del(`${T(id)}/forms/${fid}`)
};

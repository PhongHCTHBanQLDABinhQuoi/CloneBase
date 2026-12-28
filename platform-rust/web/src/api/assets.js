import { api } from '@/api/client';

const B = '/api/assets';
const csv = (url, query, name) => api.download(api.withQuery(url, { ...query, format: 'csv' }), name);

export const assetsApi = {
  meta: (all) => api.get(`${B}/meta`, { query: all ? { all: 1 } : {} }),

  list: (query) => api.get(B, { query }),
  exportList: (query) => csv(B, query, 'so-tai-san.csv'),
  mine: () => api.get(`${B}/mine`),
  lookup: (code) => api.get(`${B}/lookup`, { query: { code } }),
  labels: (query) => api.get(`${B}/labels`, { query }),
  detail: (id) => api.get(`${B}/${id}`),
  create: (body) => api.post(B, body),
  update: (id, body) => api.put(`${B}/${id}`, body),
  setStatus: (id, body) => api.post(`${B}/${id}/status`, body),
  remove: (id) => api.del(`${B}/${id}`),
  exportDepreciation: (id) => csv(`${B}/${id}/depreciation`, {}, `hao-mon-${id}.csv`),
  qrSvgUrl: (id) => `${B}/${id}/qr`,
  downloadQrPng: (id) => api.download(`${B}/${id}/qr?format=png&size=600`, `QR-${id}.png`),

  downloadQrSvg: (id, code) => api.download(`${B}/${id}/qr`, `QR-${code || id}.svg`),

  importTemplate: (xlsx) => api.download(`${B}/import/template${xlsx ? '?format=xlsx' : ''}`, xlsx ? 'mau-nhap-tai-san.xlsx' : 'mau-nhap-tai-san.csv'),
  importCsv: (body) => api.post(`${B}/import`, body),

  settings: () => api.get(`${B}/settings`),
  saveSettings: (body) => api.put(`${B}/settings`, body),

  // Danh mục: kind = categories | locations | sources
  catalog: (kind) => api.get(`${B}/${kind}`, { query: { all: 1 } }),
  catalogCreate: (kind, body) => api.post(`${B}/${kind}`, body),
  catalogUpdate: (kind, id, body) => api.put(`${B}/${kind}/${id}`, body),
  catalogRemove: (kind, id) => api.del(`${B}/${kind}/${id}`),

  moves: (query) => api.get(`${B}/moves`, { query }),
  movesMeta: (query) => api.getMeta(`${B}/moves`, { query }),
  exportMoves: (query) => csv(`${B}/moves`, query, 'bien-dong-tai-san.csv'),
  move: (id) => api.get(`${B}/moves/${id}`),
  createMove: (body) => api.post(`${B}/moves`, body),
  updateMove: (id, body) => api.put(`${B}/moves/${id}`, body),
  moveAction: (id, action, body = {}) => api.post(`${B}/moves/${id}/${action}`, body),

  audits: () => api.get(`${B}/audits`),
  audit: (id) => api.get(`${B}/audits/${id}`),
  exportAudit: (id) => csv(`${B}/audits/${id}`, {}, `kiem-ke-${id}.csv`),
  createAudit: (body) => api.post(`${B}/audits`, body),
  updateAudit: (id, body) => api.put(`${B}/audits/${id}`, body),
  removeAudit: (id) => api.del(`${B}/audits/${id}`),
  scan: (id, body) => api.post(`${B}/audits/${id}/scan`, body),
  addSurplus: (id, body) => api.post(`${B}/audits/${id}/surplus`, body),
  updateItem: (id, iid, body) => api.put(`${B}/audits/${id}/items/${iid}`, body),
  removeItem: (id, iid) => api.del(`${B}/audits/${id}/items/${iid}`),
  closeAudit: (id, body) => api.post(`${B}/audits/${id}/close`, body),
  reopenAudit: (id) => api.post(`${B}/audits/${id}/reopen`, {}),

  report: (name, query) => api.get(`${B}/reports/${name}`, { query }),
  exportReport: (name, query) => csv(`${B}/reports/${name}`, query, `${name}.csv`),
  exportReportXlsx: (name, query) => csv(`${B}/reports/${name}`, { ...query, as: 'xlsx' }, `${name}.xlsx`),
  exportDepreciationXlsx: (query) => csv(`${B}/depreciation`, { ...query, as: 'xlsx' }, `bang-hao-mon-${query.year}.xlsx`),
  depreciation: (query) => api.get(`${B}/depreciation`, { query }),
  exportDepreciationYear: (query) => csv(`${B}/depreciation`, query, `bang-hao-mon-${query.year}.csv`),
  depreciationRuns: () => api.get(`${B}/depreciation/runs`),
  closeDepreciation: (body) => api.post(`${B}/depreciation/close`, body),
  reopenDepreciation: (year) => api.del(`${B}/depreciation/runs/${year}`),

  customFields: () => api.get(`${B}/custom-fields`),
  createCustomField: (body) => api.post(`${B}/custom-fields`, body),
  updateCustomField: (fid, body) => api.put(`${B}/custom-fields/${fid}`, body),
  deleteCustomField: (fid) => api.del(`${B}/custom-fields/${fid}`),
  customValues: (id) => api.get(`${B}/${id}/custom`),
  saveCustomValues: (id, values) => api.put(`${B}/${id}/custom`, { values })
};

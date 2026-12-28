// API phân hệ Dự án đầu tư — khớp route của `crates/platform-web/src/ipm.rs`.
import { api } from '@/api/client';

const B = '/api/ipm';

export const ipmApi = {
  meta: () => api.get(`${B}/meta`),
  runReminders: () => api.post(`${B}/reminders/run`, {}),

  projects: (query) => api.get(`${B}/projects`, { query }),
  project: (id) => api.get(`${B}/projects/${id}`),
  createProject: (body) => api.post(`${B}/projects`, body),
  updateProject: (id, body) => api.put(`${B}/projects/${id}`, body),
  deleteProject: (id) => api.del(`${B}/projects/${id}`),

  createDecision: (pid, body) => api.post(`${B}/projects/${pid}/decisions`, body),
  updateDecision: (id, body) => api.put(`${B}/decisions/${id}`, body),
  deleteDecision: (id) => api.del(`${B}/decisions/${id}`),

  legal: (pid) => api.get(`${B}/projects/${pid}/legal`),
  createLegal: (pid, body) => api.post(`${B}/projects/${pid}/legal`, body),
  legalTemplate: (pid, body = {}) => api.post(`${B}/projects/${pid}/legal/template`, body),
  updateLegal: (id, body) => api.put(`${B}/legal/${id}`, body),
  deleteLegal: (id) => api.del(`${B}/legal/${id}`),

  progress: (pid) => api.get(`${B}/projects/${pid}/progress`),
  addProgress: (pid, body) => api.post(`${B}/projects/${pid}/progress`, body),
  createMilestone: (pid, body) => api.post(`${B}/projects/${pid}/milestones`, body),
  updateMilestone: (id, body) => api.put(`${B}/milestones/${id}`, body),
  deleteMilestone: (id) => api.del(`${B}/milestones/${id}`),

  packages: (query) => api.get(`${B}/packages`, { query }),
  package: (id) => api.get(`${B}/packages/${id}`),
  createPackage: (body) => api.post(`${B}/packages`, body),
  updatePackage: (id, body) => api.put(`${B}/packages/${id}`, body),
  packageResult: (id, body) => api.put(`${B}/packages/${id}/result`, body),
  deletePackage: (id) => api.del(`${B}/packages/${id}`),

  contractors: (query) => api.get(`${B}/contractors`, { query }),
  contractor: (id) => api.get(`${B}/contractors/${id}`),
  createContractor: (body) => api.post(`${B}/contractors`, body),
  updateContractor: (id, body) => api.put(`${B}/contractors/${id}`, body),
  deleteContractor: (id) => api.del(`${B}/contractors/${id}`),
  createReview: (kid, body) => api.post(`${B}/contractors/${kid}/reviews`, body),
  deleteReview: (id) => api.del(`${B}/reviews/${id}`),

  contracts: (query) => api.get(`${B}/contracts`, { query }),
  contract: (id) => api.get(`${B}/contracts/${id}`),
  createContract: (body) => api.post(`${B}/contracts`, body),
  updateContract: (id, body) => api.put(`${B}/contracts/${id}`, body),
  deleteContract: (id) => api.del(`${B}/contracts/${id}`),

  createAmendment: (cid, body) => api.post(`${B}/contracts/${cid}/amendments`, body),
  updateAmendment: (id, body) => api.put(`${B}/amendments/${id}`, body),
  deleteAmendment: (id) => api.del(`${B}/amendments/${id}`),

  guarantees: (query) => api.get(`${B}/guarantees`, { query }),
  createGuarantee: (cid, body) => api.post(`${B}/contracts/${cid}/guarantees`, body),
  updateGuarantee: (id, body) => api.put(`${B}/guarantees/${id}`, body),
  deleteGuarantee: (id) => api.del(`${B}/guarantees/${id}`),

  plans: (query) => api.get(`${B}/capital/plans`, { query }),
  createPlan: (body) => api.post(`${B}/capital/plans`, body),
  updatePlan: (id, body) => api.put(`${B}/capital/plans/${id}`, body),
  deletePlan: (id) => api.del(`${B}/capital/plans/${id}`),
  capitalSummary: (query) => api.get(`${B}/capital/summary`, { query }),
  disbursements: (query) => api.get(`${B}/disbursements`, { query }),
  createDisbursement: (body) => api.post(`${B}/disbursements`, body),
  updateDisbursement: (id, body) => api.put(`${B}/disbursements/${id}`, body),
  deleteDisbursement: (id) => api.del(`${B}/disbursements/${id}`),

  // type: catalog | disbursement | monitoring
  report: (type, query) => api.get(`${B}/reports/${type}`, { query }),
  exportReport: (type, query) => api.download(api.withQuery(`${B}/reports/${type}`, { ...query, format: 'xlsx' }), `bao-cao-${type}.xlsx`),
  reportNotes: (body) => api.put(`${B}/reports/notes`, body),

  history: (kind, id) => api.get(`${B}/${kind}/${id}/history`),
  updateReview: (id, body) => api.put(`${B}/reviews/${id}`, body),
  paymentApproval: () => api.get(`${B}/settings/payment-approval`),
  savePaymentApproval: (body) => api.put(`${B}/settings/payment-approval`, body),
  paymentRequests: () => api.get(`${B}/payment-requests`),
  importTemplate: (kind) => api.download(`${B}/import/${kind}`, `mau-nhap-${kind}.xlsx`),
  importRows: (kind, body) => api.post(`${B}/import/${kind}`, body),
  exportMonitoringDocx: (query) => api.download(api.withQuery(`${B}/reports/monitoring/docx`, query), 'giam-sat-danh-gia-dau-tu.docx'),

  settings: () => api.get(`${B}/settings`),
  saveCatalog: (key, items) => api.put(`${B}/settings/catalogs/${key}`, { items }),
  resetCatalog: (key) => api.del(`${B}/settings/catalogs/${key}`),
  saveOptions: (body) => api.put(`${B}/settings/options`, body),
  saveMonitorColumns: (body) => api.put(`${B}/settings/monitor-columns`, body)
};

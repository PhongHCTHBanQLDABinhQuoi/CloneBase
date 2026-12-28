import { api } from '@/api/client';

const B = '/api/hrm';

/** Xuất tệp: 'csv' do Rust sinh; 'xlsx' được Rust chuyển tiếp sang Node (cần Node đang chạy). */
const dl = (path, query, base, format = 'csv') => api.download(api.withQuery(`${B}/${path}`, { ...query, format }), `${base}.${format}`);

/** CRUD của một danh mục /api/hrm/<name>. */
function catalog(name) {
  return {
    list: (all = 1) => api.get(`${B}/${name}`, { query: all ? { all: 1 } : {} }),
    create: (body) => api.post(`${B}/${name}`, body),
    update: (id, body) => api.put(`${B}/${name}/${id}`, body),
    remove: (id) => api.del(`${B}/${name}/${id}`)
  };
}

export const hrmApi = {
  meta: () => api.get(`${B}/meta`),
  people: (query) => api.get(`${B}/people`, { query }),
  peopleMeta: (query) => api.getMeta(`${B}/people`, { query }),
  person: (uid) => api.get(`${B}/people/${uid}`),
  updatePerson: (uid, body) => api.put(`${B}/people/${uid}`, body),
  exportPeople: (query, format) => dl('export', query, 'danh-sach-trich-ngang', format),

  // Thẻ con: contracts | work | salary | rewards | trainings
  subList: (uid, key) => api.get(`${B}/people/${uid}/${key}`),
  subCreate: (uid, key, body) => api.post(`${B}/people/${uid}/${key}`, body),
  subUpdate: (key, rid, body) => api.put(`${B}/${key}/${rid}`, body),
  subDelete: (key, rid) => api.del(`${B}/${key}/${rid}`),

  dependentMeta: () => api.get(`${B}/dependents/meta`),
  dependents: (uid) => api.get(`${B}/people/${uid}/dependents`),
  addDependent: (uid, body) => api.post(`${B}/people/${uid}/dependents`, body),
  updateDependent: (rid, body) => api.put(`${B}/dependents/${rid}`, body),
  deleteDependent: (rid) => api.del(`${B}/dependents/${rid}`),
  exportDependents: (query) => api.download(api.withQuery(`${B}/dependents/export`, query), 'nguoi-phu-thuoc.csv'),

  docTypes: catalog('doc-types'),
  personDocuments: (uid) => api.get(`${B}/people/${uid}/documents`),
  addDocument: (uid, body) => api.post(`${B}/people/${uid}/documents`, body),
  documents: (query) => api.get(`${B}/documents`, { query }),
  exportDocuments: (query, format) => dl('documents', query, 'giay-to-nhan-su', format),
  document: (rid) => api.get(`${B}/documents/${rid}`),
  updateDocument: (rid, body) => api.put(`${B}/documents/${rid}`, body),
  deleteDocument: (rid) => api.del(`${B}/documents/${rid}`),
  bulkDocuments: (body) => api.post(`${B}/documents/bulk`, body),
  runDocReminders: () => api.post(`${B}/documents/reminders/run`, {}),

  decisionMeta: () => api.get(`${B}/decisions/meta`),
  decisions: (query) => api.get(`${B}/decisions`, { query }),
  exportDecisions: (query, format) => dl('decisions', query, 'quyet-dinh-nhan-su', format),
  decision: (rid) => api.get(`${B}/decisions/${rid}`),
  createDecision: (body) => api.post(`${B}/decisions`, body),
  updateDecision: (rid, body) => api.put(`${B}/decisions/${rid}`, body),
  deleteDecision: (rid) => api.del(`${B}/decisions/${rid}`),
  applyDecision: (rid) => api.post(`${B}/decisions/${rid}/apply`, {}),
  cancelDecision: (rid, reason) => api.post(`${B}/decisions/${rid}/cancel`, { reason }),
  runDecisions: () => api.post(`${B}/decisions/run`, {}),
  approvalSettings: () => api.get(`${B}/decision-approval`),
  saveApprovalSettings: (body) => api.put(`${B}/decision-approval`, body),
  approvals: () => api.get(`${B}/approvals`),
  submitDecision: (rid, approverId) => api.post(`${B}/decisions/${rid}/submit`, { approver_id: approverId }),
  approveDecision: (rid, note) => api.post(`${B}/decisions/${rid}/approve`, { note: note || null }),
  rejectDecision: (rid, note) => api.post(`${B}/decisions/${rid}/reject`, { note }),
  sendDecision: (rid, attach) => api.post(`${B}/decisions/${rid}/send`, { attach }),
  sendContract: (rid, attach) => api.post(`${B}/contracts/${rid}/send`, { attach }),
  nextEmployeeCode: () => api.get(`${B}/employee-code/next`),
  violationRules: () => api.get(`${B}/violation-rules`),
  addViolationRule: (body) => api.post(`${B}/violation-rules`, body),
  deleteViolationRule: (rid) => api.del(`${B}/violation-rules/${rid}`),
  violations: (uid) => api.get(`${B}/people/${uid}/violations`),
  addViolation: (uid, body) => api.post(`${B}/people/${uid}/violations`, body),
  deleteViolation: (rid) => api.del(`${B}/violations/${rid}`),
  emailPending: (uid) => api.get(`${B}/people/${uid}/email-change`),
  emailRequest: (uid, email) => api.post(`${B}/people/${uid}/email-change`, { email }),
  emailConfirm: (uid, code) => api.post(`${B}/people/${uid}/email-change/confirm`, { code }),
  personDecisions: (uid) => api.get(`${B}/people/${uid}/decisions`),

  leaves: (query) => api.get(`${B}/leaves`, { query }),
  exportLeaves: (query, format) => dl('leaves', query, 'tam-nghi', format),
  personLeaves: (uid) => api.get(`${B}/people/${uid}/leaves`),
  createLeave: (uid, body) => api.post(`${B}/people/${uid}/leaves`, body),
  updateLeave: (rid, body) => api.put(`${B}/leaves/${rid}`, body),
  returnLeave: (rid, body) => api.post(`${B}/leaves/${rid}/return`, body),
  cancelLeave: (rid) => api.post(`${B}/leaves/${rid}/cancel`, {}),

  changes: (query) => api.get(`${B}/changes`, { query }),
  exportChanges: (query, format) => dl('changes', query, 'de-xuat-cap-nhat', format),
  change: (rid) => api.get(`${B}/changes/${rid}`),
  approveChange: (rid, note) => api.post(`${B}/changes/${rid}/approve`, { note }),
  rejectChange: (rid, note) => api.post(`${B}/changes/${rid}/reject`, { note }),
  cancelChange: (rid) => api.post(`${B}/changes/${rid}/cancel`, {}),
  bulkChanges: (body) => api.post(`${B}/changes/bulk`, body),
  editPolicy: () => api.get(`${B}/edit-policy`),
  saveEditPolicy: (body) => api.put(`${B}/edit-policy`, body),

  positions: (all = 0) => api.get(`${B}/positions`, { query: all ? { all: 1 } : {} }),
  position: (rid) => api.get(`${B}/positions/${rid}`),
  createPosition: (body) => api.post(`${B}/positions`, body),
  updatePosition: (rid, body) => api.put(`${B}/positions/${rid}`, body),
  deletePosition: (rid) => api.del(`${B}/positions/${rid}`),
  saveQuotas: (rid, quotas) => api.put(`${B}/positions/${rid}/quotas`, { quotas }),
  assignPosition: (rid, userIds) => api.post(`${B}/positions/${rid}/assign`, { user_ids: userIds }),
  positionReport: () => api.get(`${B}/positions/report`),
  exportPositionReport: () => dl('positions/report', {}, 'dinh-bien-theo-phong', 'xlsx'),
  exportPositions: () => api.download(`${B}/positions/export`, 'vi-tri-viec-lam.csv'),

  reports: (query) => api.get(`${B}/reports`, { query }),
  movement: (query) => api.get(`${B}/reports/movement`, { query }),
  exportMovement: (query) => dl('reports/movement', query, 'bien-dong-nhan-su', 'xlsx'),

  contractTypes: catalog('contract-types'),
  leaveReasons: catalog('leave-reasons'),
  leaveReasonCategories: () => api.get(`${B}/leave-reason-categories`),
  customFields: catalog('custom-fields'),

  templates: (all = 1) => api.get(`${B}/templates`, { query: all ? { all: 1 } : {} }),
  template: (rid) => api.get(`${B}/templates/${rid}`),
  templateVariables: () => api.get(`${B}/templates/variables`),
  createTemplate: (body) => api.post(`${B}/templates`, body),
  updateTemplate: (rid, body) => api.put(`${B}/templates/${rid}`, body),
  deleteTemplate: (rid) => api.del(`${B}/templates/${rid}`),
  generate: (rid, body) => api.post(`${B}/templates/${rid}/generate`, body),

  importTemplate: () => api.download(`${B}/import/template`, 'mau-nhap-ho-so.xlsx'),
  importRun: (body) => api.post(`${B}/import`, body),

  handoverPreview: (uid, to) => api.get(`${B}/handover/${uid}`, { query: to ? { to } : {} }),
  handover: (uid, body) => api.post(`${B}/handover/${uid}`, body),

  settings: () => api.get(`${B}/settings`),
  saveSettings: (body) => api.put(`${B}/settings`, body),
  runReminders: () => api.post(`${B}/reminders/run`, {})
};

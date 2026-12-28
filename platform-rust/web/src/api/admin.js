import { api } from '@/api/client';

const A = '/api/admin';
const enc = encodeURIComponent;

// Chỉ gọi API; quyền do máy chủ quyết định.
export const adminApi = {
  users: (query) => api.get(`${A}/users`, { query }),
  exportUsers: (query) => api.download(`${A}/users`, 'danh-sach-tai-khoan.csv', { query: { ...query, format: 'csv' } }),
  createUser: (b) => api.post(`${A}/users`, b),
  updateUser: (id, b) => api.put(`${A}/users/${id}`, b),
  deleteUser: (id) => api.del(`${A}/users/${id}`),
  resetPassword: (id, password) => api.post(`${A}/users/${id}/reset-password`, password ? { password } : {}),
  setStatus: (id, status, force) => api.post(`${A}/users/${id}/status`, { status, force }),
  reset2fa: (id) => api.post(`${A}/users/${id}/reset-2fa`, {}),
  bulkUsers: (b) => api.post(`${A}/users/bulk`, b),
  importUsers: (b) => api.post(`${A}/users/import`, b),

  mergeDept: (id, into_id) => api.post(`${A}/departments/${id}/merge`, { into_id }),
  splitDept: (id, body) => api.post(`${A}/departments/${id}/split`, body),
  createOrg: (kind, b) => api.post(`${A}/${kind}`, b),
  updateOrg: (kind, id, b) => api.put(`${A}/${kind}/${id}`, b),
  deleteOrg: (kind, id) => api.del(`${A}/${kind}/${id}`),
  // Máy chủ không có GET /api/admin/departments|positions — đọc từ danh bạ dùng chung.
  departments: () => api.get('/api/directory/departments'),
  positions: () => api.get('/api/directory/positions'),

  // Nhóm người dùng (ngoài phòng ban) — do Node phục vụ qua cổng.
  groups: () => api.get('/api/groups'),
  group: (id) => api.get(`/api/groups/${id}`),
  createGroup: (b) => api.post('/api/groups', b),
  updateGroup: (id, b) => api.put(`/api/groups/${id}`, b),
  deleteGroup: (id) => api.del(`/api/groups/${id}`),
  addGroupMembers: (id, b) => api.post(`/api/groups/${id}/members`, b),
  removeGroupMember: (id, userId) => api.del(`/api/groups/${id}/members/${userId}`),

  roles: () => api.get(`${A}/roles`),
  permissions: () => api.get(`${A}/permissions`),
  createRole: (b) => api.post(`${A}/roles`, b),
  updateRole: (id, b) => api.put(`${A}/roles/${id}`, b),
  roleImpact: (id, perms) => api.post(`${A}/roles/${id}/impact`, { perms }),
  invites: () => api.get(`${A}/invites`),
  createInvite: (b) => api.post(`${A}/invites`, b),
  revokeInvite: (id) => api.del(`${A}/invites/${id}`),
  ipAllowlist: () => api.get(`${A}/ip-allowlist`),
  saveIpAllowlist: (entries) => api.put(`${A}/ip-allowlist`, { entries }),
  deleteRole: (id) => api.del(`${A}/roles/${id}`),
  modules: () => api.get(`${A}/modules`),

  settings: () => api.get(`${A}/settings`),
  saveSettings: (b) => api.put(`${A}/settings`, b),
  passwordPolicy: () => api.get('/api/auth/password-policy'),
  savePasswordPolicy: (b) => api.put(`${A}/security-policy`, b),
  uploadLogo: (file) => {
    const form = new FormData();
    form.append('file', file);
    return api.post(`${A}/logo`, undefined, { form });
  },
  deleteLogo: () => api.del(`${A}/logo`),
  mail: () => api.get(`${A}/mail`),
  saveMail: (b) => api.put(`${A}/mail`, b),
  testMail: (to) => api.post(`${A}/mail/test`, to ? { to } : {}),
  retryMail: () => api.post(`${A}/mail/retry`, {}),

  holidays: (year) => api.get(`${A}/holidays`, { query: { year } }),
  createHoliday: (b) => api.post(`${A}/holidays`, b),
  updateHoliday: (id, b) => api.put(`${A}/holidays/${id}`, b),
  deleteHoliday: (id) => api.del(`${A}/holidays/${id}`),
  bulkHolidays: (b) => api.post(`${A}/holidays/bulk`, b),
  copyHolidays: (b) => api.post(`${A}/holidays/copy`, b),

  loginHistory: (query) => api.get(`${A}/login-history`, { query }),
  exportLoginHistory: (query) => api.download(`${A}/login-history`, 'lich-su-dang-nhap.csv', { query: { ...query, format: 'csv' } }),
  audit: (query) => api.get(`${A}/audit`, { query }),
  securityLog: (query) => api.get(`${A}/security-log`, { query }),
  auditOne: (id) => api.get(`${A}/audit/${enc(id)}`),
  exportAudit: (query) => api.download(`${A}/audit`, 'nhat-ky-hoat-dong.csv', { query: { ...query, format: 'csv' } }),
  sessions: () => api.get(`${A}/sessions`),
  revokeSession: (prefix) => api.del(`${A}/sessions/${enc(prefix)}`),

  serviceAccounts: () => api.get(`${A}/service-accounts`),
  createServiceAccount: (b) => api.post(`${A}/service-accounts`, b),
  tokens: () => api.get(`${A}/api-tokens`),
  createToken: (b) => api.post(`${A}/api-tokens`, b),
  revokeToken: (id) => api.del(`${A}/api-tokens/${id}`),
  tokenLogs: (id, query) => api.get(`${A}/api-tokens/${id}/logs`, { query }),
  apiDocs: () => api.get(`${A}/api-docs`),

  webhooks: () => api.get(`${A}/webhooks`),
  createWebhook: (b) => api.post(`${A}/webhooks`, b),
  updateWebhook: (id, b) => api.put(`${A}/webhooks/${id}`, b),
  deleteWebhook: (id) => api.del(`${A}/webhooks/${id}`),
  rotateSecret: (id) => api.post(`${A}/webhooks/${id}/secret`, {}),
  testWebhook: (id) => api.post(`${A}/webhooks/${id}/test`, {}),
  processWebhooks: () => api.post(`${A}/webhooks/process`, {}),
  deliveries: (id, query) => api.get(`${A}/webhooks/${id}/deliveries`, { query }),
  resendDelivery: (id) => api.post(`${A}/webhooks/deliveries/${id}/resend`, {}),

  backups: () => api.get(`${A}/backups`),
  createBackup: (note) => api.post(`${A}/backups`, { note }),
  deleteBackup: (name) => api.del(`${A}/backups/${enc(name)}`),
  downloadBackup: (name) => api.download(`${A}/backups/${enc(name)}/download`, `${name}.db`),
  restoreBackup: (name, confirm) => api.post(`${A}/backups/${enc(name)}/restore`, { confirm }),

  handoverHooks: () => api.get(`${A}/handover/hooks`),
  handoverPreview: (b) => api.post(`${A}/handover/preview`, b),
  handover: (b) => api.post(`${A}/handover`, b),
  handoverLogs: (query) => api.get(`${A}/handover/logs`, { query }),

  usage: (query) => api.get(`${A}/usage`, { query }),
  exportUsage: (query) => api.download(`${A}/usage/export`, 'bao-cao-su-dung.xlsx', { query })
};

// Đổi qua lại giữa ô "Thời hạn bảo quản" của biểu mẫu và hai trường của máy chủ.
export const emptyArchive = () => ({
  title: '', code: '', year: new Date().getFullYear(), dept_id: null, owner_id: null, retention: 0,
  start_date: null, end_date: null, sheets: null, storage: '', shelf: '', box: '', note: ''
});
export function archiveForm(a) {
  const out = emptyArchive();
  for (const k of Object.keys(out)) if (k !== 'retention') out[k] = a[k] ?? out[k];
  out.retention = a.retention_permanent ? 0 : a.retention_years || null;
  return out;
}
export function archiveBody({ retention, ...rest }) {
  return { ...rest, retention_permanent: retention === 0, retention_years: retention || null };
}

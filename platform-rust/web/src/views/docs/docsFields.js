// Hàm dùng chung của Văn thư cho trường tùy chỉnh, nhãn, độ mật và chọn cột.
export const opts = (map) => Object.entries(map || {}).map(([value, label]) => ({ value, label }));
export const fieldsFor = (meta, kind, typeCode) =>
  (meta?.customFields?.[kind] || []).filter((f) => !f.type_code || !typeCode || f.type_code === typeCode);
export const tagOptions = (meta) => (meta?.tags || []).map((t) => ({ value: t.id, label: t.name }));
export const markOptions = (meta) => opts(meta?.secretMarks);
export const markLabels = (meta, marks) => (marks || []).map((k) => meta?.secretMarks?.[k] || k);

// Giá trị gửi lên tìm nâng cao: bỏ ô trống; cặp (trường, giá trị) thành `cf_<mã>`.
export function advQuery(adv) {
  const out = {};
  for (const [k, v] of Object.entries(adv)) {
    if (k !== 'cf_code' && k !== 'cf_value' && v !== null && v !== undefined && v !== '') out[k] = v;
  }
  if (adv.cf_code && String(adv.cf_value ?? '').trim()) out[`cf_${adv.cf_code}`] = String(adv.cf_value).trim();
  return out;
}

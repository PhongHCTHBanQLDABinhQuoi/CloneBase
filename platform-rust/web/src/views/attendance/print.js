import { fmtDate } from '@/utils/format';

/** Dựng bản in bảng công từ /timesheet/print. Chỉ dùng textContent nên dữ liệu không bị hiểu là HTML. */
export function printTimesheet(win, p) {
  const d = win.document;
  const el = (tag, text, parent) => {
    const n = d.createElement(tag);
    if (text !== undefined && text !== null) n.textContent = text;
    parent?.appendChild(n);
    return n;
  };
  d.title = `Bảng công ${p.month}`;
  el('style', '@page{size:A4 landscape;margin:10mm}body{font:11px "Times New Roman",serif}table{border-collapse:collapse;width:100%}th,td{border:1px solid #000;padding:2px 3px;text-align:center}td.n{text-align:left;white-space:nowrap}h2{text-align:center;font-size:15px}.s{display:flex;justify-content:space-around;margin-top:16px;text-align:center}', d.head);
  const top = el('div', null, d.body);
  top.style.cssText = 'display:flex;justify-content:space-between;text-align:center';
  const left = el('div', null, top);
  el('div', p.parent, left);
  el('b', p.org, left);
  const right = el('div', null, top);
  el('b', 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', right);
  el('b', 'Độc lập - Tự do - Hạnh phúc', el('div', null, right));
  el('h2', `BẢNG CHẤM CÔNG THÁNG ${p.month.slice(5)}/${p.month.slice(0, 4)}${p.department ? ` — ${p.department}` : ''}`, d.body);
  const table = el('table', null, d.body);
  const head = el('tr', null, table);
  ['STT', 'Họ và tên', ...p.days.map((x) => x.date.slice(8)), 'Công thực tế', 'Công tác', 'Nghỉ có lương', 'Nghỉ không lương', 'Vắng'].forEach((h) => el('th', h, head));
  p.rows.forEach((r, i) => {
    const tr = el('tr', null, table);
    el('td', i + 1, tr);
    el('td', r.user.full_name, tr).className = 'n';
    r.codes.forEach((c) => el('td', c, tr));
    const s = r.summary;
    const unpaid = s.units_leave_unpaid || 0;
    [s.units_actual, s.units_business, (s.units_leave || 0) - unpaid, unpaid, s.absent_days].forEach((v) => el('td', Math.round((v || 0) * 100) / 100, tr));
  });
  el('p', (p.legend || []).map((l) => `${l.code}: ${l.label}`).join('; '), d.body);
  const signs = el('div', null, d.body);
  signs.className = 's';
  for (const s of p.signers) {
    const box = el('div', null, signs);
    el('b', s.label, box);
    if (s.at) el('div', `(đã duyệt trên hệ thống ${fmtDate(String(s.at).slice(0, 10))})`, box);
    el('div', s.name || '', box).style.marginTop = '48px';
  }
  win.focus();
  win.print();
}

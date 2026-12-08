'use strict';
/**
 * Xuất "Tài liệu soạn thảo" (HTML đã làm sạch) ra tệp Word .docx tối giản, tự dựng gói bằng server/lib/zip createZip:
 *   [Content_Types].xml, _rels/.rels, word/document.xml
 * Hỗ trợ: đoạn văn, tiêu đề 1–4, đậm, nghiêng, gạch chân, gạch ngang, chỉ số trên/dưới, xuống dòng, danh sách chấm/số
 * (nhiều cấp, đánh số bằng chữ), bảng đơn giản (gộp cột), trích dẫn, đường kẻ ngang, liên kết (hiện chữ gạch chân kèm địa chỉ).
 * Trang A4, lề theo Nghị định 30/2020/NĐ-CP (trên 2 cm, dưới 2 cm, trái 3 cm, phải 1,5 cm), phông Times New Roman 13.
 */
const { createZip } = require('../../lib/zip');
const { tokenize, decodeEntities } = require('./html-sanitize');

// eslint-disable-next-line no-control-regex
const xmlEsc = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const FONT = 'Times New Roman';
const BASE_SZ = 26; // nửa điểm (13pt)
const HEAD = { h1: { sz: 32, b: true }, h2: { sz: 28, b: true }, h3: { sz: 26, b: true }, h4: { sz: 26, b: true, i: true } };

function runXml(text, f) {
  const font = f.mono ? 'Courier New' : FONT;
  const rpr = [`<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}" w:eastAsia="${font}"/>`];
  if (f.b) rpr.push('<w:b/><w:bCs/>');
  if (f.i) rpr.push('<w:i/><w:iCs/>');
  if (f.strike) rpr.push('<w:strike/>');
  if (f.color) rpr.push(`<w:color w:val="${f.color}"/>`);
  rpr.push(`<w:sz w:val="${f.sz || BASE_SZ}"/><w:szCs w:val="${f.sz || BASE_SZ}"/>`);
  if (f.u) rpr.push('<w:u w:val="single"/>');
  if (f.vert) rpr.push(`<w:vertAlign w:val="${f.vert}"/>`);
  return `<w:r><w:rPr>${rpr.join('')}</w:rPr><w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r>`;
}
const brRun = '<w:r><w:br/></w:r>';

/** Chuyển HTML đã làm sạch thành phần thân word/document.xml. */
function htmlToBody(html) {
  const toks = tokenize(html);
  const body = [];          // khối cấp ngoài cùng (đoạn văn / bảng)
  const fmt = [];           // ngăn xếp định dạng chữ
  const lists = [];         // ngăn xếp danh sách { type, n }
  const tables = [];        // ngăn xếp bảng { rows: [], row: null, cell: null }
  let para = null;          // đoạn đang dựng { runs: [], pPr: '' }
  let paraKind = null;      // h1..h4 | li | blockquote | pre | null

  const curFmt = () => {
    const f = {};
    for (const x of fmt) Object.assign(f, x);
    if (paraKind && HEAD[paraKind]) Object.assign(f, { sz: HEAD[paraKind].sz, b: f.b || HEAD[paraKind].b, i: f.i || HEAD[paraKind].i });
    if (paraKind === 'pre') f.mono = true;
    return f;
  };
  const sink = () => {
    const t = tables[tables.length - 1];
    if (t && t.cell) return t.cell.blocks;
    return body;
  };
  function startPara(kind = null, prefix = '') {
    endPara();
    para = { runs: [], pPr: '' };
    paraKind = kind;
    const ppr = [];
    if (kind && HEAD[kind]) ppr.push('<w:keepNext/><w:spacing w:before="200" w:after="100"/>');
    else ppr.push('<w:spacing w:before="0" w:after="120" w:line="288" w:lineRule="auto"/>');
    if (kind === 'li') {
      const lv = Math.max(0, lists.length - 1);
      ppr.push(`<w:ind w:left="${567 + lv * 425}" w:hanging="340"/>`);
    }
    if (kind === 'blockquote') ppr.push('<w:ind w:left="567"/><w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="9AA5B1"/></w:pBdr>');
    if (kind && HEAD[kind]) ppr.push('<w:outlineLvl w:val="' + (Number(kind[1]) - 1) + '"/>');
    para.pPr = ppr.join('');
    if (prefix) para.runs.push(runXml(prefix, curFmt()));
  }
  function endPara() {
    if (!para) return;
    sink().push(`<w:p><w:pPr>${para.pPr}</w:pPr>${para.runs.join('')}</w:p>`);
    para = null;
    paraKind = null;
  }
  const ensurePara = () => { if (!para) startPara(lists.length ? 'li' : null); };

  for (const tk of toks) {
    if (tk.type === 'text') {
      let text = decodeEntities(tk.text);
      if (paraKind !== 'pre') text = text.replace(/[\r\n\t ]+/g, ' ');
      if (!para && !text.trim()) continue;
      ensurePara();
      if (paraKind === 'pre') {
        const lines = text.split('\n');
        lines.forEach((ln, i) => { if (i) para.runs.push(brRun); if (ln) para.runs.push(runXml(ln, curFmt())); });
      } else if (text) para.runs.push(runXml(text, curFmt()));
      continue;
    }
    const open = tk.type === 'open';
    switch (tk.tag) {
      case 'b': case 'strong': if (open) fmt.push({ b: true }); else fmt.pop(); break;
      case 'i': case 'em': if (open) fmt.push({ i: true }); else fmt.pop(); break;
      case 'u': if (open) fmt.push({ u: true }); else fmt.pop(); break;
      case 's': case 'strike': if (open) fmt.push({ strike: true }); else fmt.pop(); break;
      case 'sub': if (open) fmt.push({ vert: 'subscript' }); else fmt.pop(); break;
      case 'sup': if (open) fmt.push({ vert: 'superscript' }); else fmt.pop(); break;
      case 'code': if (open) fmt.push({ mono: true }); else fmt.pop(); break;
      case 'span': if (open) fmt.push({}); else fmt.pop(); break;
      case 'a':
        if (open) { fmt.push({ u: true, color: '1F4E79', href: tk.attrs.href || '' }); } else {
          const f = fmt.pop();
          if (f && f.href && /^https?:/i.test(f.href)) { ensurePara(); para.runs.push(runXml(` (${f.href})`, { sz: 22, color: '5B6B7B' })); }
        }
        break;
      case 'br': ensurePara(); para.runs.push(brRun); break;
      case 'p': case 'div': if (open) startPara(lists.length ? 'li' : null); else endPara(); break;
      case 'h1': case 'h2': case 'h3': case 'h4': if (open) startPara(tk.tag); else endPara(); break;
      case 'blockquote': if (open) startPara('blockquote'); else endPara(); break;
      case 'pre': if (open) startPara('pre'); else endPara(); break;
      case 'hr':
        endPara();
        sink().push('<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="9AA5B1"/></w:pBdr></w:pPr></w:p>');
        break;
      case 'ul': case 'ol':
        endPara();
        if (open) lists.push({ type: tk.tag, n: 0 }); else lists.pop();
        break;
      case 'li':
        if (open) {
          const l = lists[lists.length - 1];
          let prefix = '• ';
          if (l) { l.n += 1; prefix = l.type === 'ol' ? `${l.n}. ` : (lists.length > 1 ? '– ' : '• '); }
          startPara('li', prefix);
        } else endPara();
        break;
      case 'table':
        endPara();
        if (open) tables.push({ rows: [], row: null, cell: null });
        else {
          const t = tables.pop();
          if (!t) break;
          const cols = Math.max(1, ...t.rows.map((r) => r.reduce((s, c) => s + c.span, 0)));
          const w = Math.floor(9355 / cols);
          const grid = `<w:tblGrid>${Array.from({ length: cols }, () => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
          const border = (k) => `<w:${k} w:val="single" w:sz="4" w:space="0" w:color="808080"/>`;
          const tblPr = `<w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>`;
          const rows = t.rows.map((r) => `<w:tr>${r.map((c) => `<w:tc><w:tcPr><w:tcW w:w="${w * c.span}" w:type="dxa"/>${c.span > 1 ? `<w:gridSpan w:val="${c.span}"/>` : ''}</w:tcPr>${c.blocks.length ? c.blocks.join('') : '<w:p/>'}</w:tc>`).join('')}</w:tr>`).join('');
          sink().push(`<w:tbl>${tblPr}${grid}${rows}</w:tbl>`);
          sink().push('<w:p><w:pPr><w:spacing w:after="0"/></w:pPr></w:p>');
        }
        break;
      case 'thead': case 'tbody': break;
      case 'tr': {
        const t = tables[tables.length - 1];
        if (!t) break;
        endPara();
        if (open) { t.row = []; t.rows.push(t.row); } else { t.row = null; }
        break;
      }
      case 'td': case 'th': {
        const t = tables[tables.length - 1];
        if (!t) break;
        if (open) {
          endPara();
          if (!t.row) { t.row = []; t.rows.push(t.row); }
          t.cell = { blocks: [], span: Math.max(1, Math.min(50, parseInt(tk.attrs.colspan, 10) || 1)) };
          t.row.push(t.cell);
          if (tk.tag === 'th') fmt.push({ b: true, _th: true });
        } else {
          endPara();
          if (tk.tag === 'th' && fmt.length && fmt[fmt.length - 1]._th) fmt.pop();
          t.cell = null;
        }
        break;
      }
      default: break;
    }
  }
  endPara();
  return body.join('');
}

function buildDocx(html, { title = '' } = {}) {
  const titleXml = title ? `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="240"/></w:pPr>${runXml(title, { b: true, sz: 28 })}</w:p>` : '';
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<w:body>${titleXml}${htmlToBody(html) || '<w:p/>'}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="850" w:bottom="1134" w:left="1701" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body>
</w:document>`;
  const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  return createZip([
    { name: '[Content_Types].xml', data: ct },
    { name: '_rels/.rels', data: rels },
    { name: 'word/document.xml', data: doc },
  ]);
}

module.exports = { buildDocx, htmlToBody };

'use strict';
/**
 * Danh sách máy chủ webhook được phép gọi (settings 'automation.webhook_hosts').
 *  - Chưa đặt / để trống ⇒ không giới hạn.
 *  - Đã đặt ⇒ máy chủ trong URL phải có trong danh sách (khớp đúng, không có ký tự đại diện). Tên miền còn được
 *    phân giải: địa chỉ không công khai chỉ được gọi khi chính địa chỉ đó cũng có trong danh sách.
 * Bản Rust tương ứng: platform-rust/crates/platform-web/src/automation/webhook_host.rs — sửa một bên thì sửa cả bên kia.
 */
const dns = require('dns');
const net = require('net');
const http = require('http');
const https = require('https');

const KEY = 'automation.webhook_hosts';

const bare = (h) => String(h).replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase();

/** Đưa máy chủ về cùng một dạng với máy chủ mà trình gọi HTTP thực sự dùng. */
function canon(raw) {
  let s = String(raw).trim();
  if (net.isIPv6(s)) s = `[${s}]`;
  let u;
  try { u = new URL(`http://${s}/`); } catch { return null; }
  // Mục chỉ là máy chủ: kèm cổng, đường dẫn, tài khoản đều không tính.
  if (u.port || u.pathname !== '/' || u.search || u.hash || u.username) return null;
  return bare(u.hostname);
}

/** null = không giới hạn. Giá trị đã đặt mà không đọc ra được máy chủ nào thì chặn tất cả. */
function parseList(raw) {
  if (raw === null || raw === undefined || !String(raw).trim()) return null;
  let v = String(raw).trim();
  try { v = JSON.parse(v); } catch { /* chuỗi trần */ }
  let items;
  if (v === null) return null;
  if (typeof v === 'string') items = v.split(/[,;\s]+/).filter(Boolean);
  else if (Array.isArray(v)) items = v.map((x) => (typeof x === 'string' ? x.trim() : ''));
  else return [];
  if (!items.length) return null;
  return items.map(canon).filter(Boolean);
}

const nonPublic = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) nonPublic.addSubnet(a, n, 'ipv4');

/** 8 nhóm 16 bit của một địa chỉ IPv6. */
function groups(ip) {
  const s = new URL(`http://[${ip}]/`).hostname.slice(1, -1); // dạng chuẩn, toàn số thập lục phân
  const [head, tail] = s.split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const all = tail === undefined ? h : [...h, ...Array(8 - h.length - t.length).fill('0'), ...t];
  return all.map((x) => parseInt(x, 16));
}
const dotted = (a, b) => `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
function isPublic(ip) {
  if (net.isIPv4(ip)) return !nonPublic.check(ip, 'ipv4');
  const a = String(ip).split('%')[0];
  if (!net.isIPv6(a)) return false;
  const g = groups(a);
  const embedded = () => isPublic(dotted(g[6], g[7]));
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return embedded(); // IPv4 ánh xạ
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return embedded(); // NAT64
  if (g[0] === 0x2002) return isPublic(dotted(g[1], g[2])); // 6to4
  return (g[0] & 0xe000) === 0x2000;
}
const sameIp = (a, b) => {
  if (net.isIPv4(a) || net.isIPv4(b)) return a === b;
  return net.isIPv6(b) && groups(a.split('%')[0]).join() === groups(b).join();
};
const checkAddrs = (addrs, list) => addrs.length > 0
  && addrs.every((a) => isPublic(a.address) || list.some((x) => net.isIP(x) && sameIp(a.address, x)));

/** null = không giới hạn; [{ address, family }] = được phép, chỉ kết nối vào các địa chỉ đó; ném Error = bị chặn. */
async function check(db, url) {
  const row = db.get('SELECT value FROM settings WHERE key = ?', KEY);
  const list = parseList(row ? row.value : null);
  if (!list) return null;
  const host = bare(new URL(String(url)).hostname);
  if (!list.includes(host)) throw new Error(`Máy chủ “${host}” không có trong danh sách được phép gọi webhook`);
  // Địa chỉ IP ghi thẳng trong danh sách: người cấu hình đã cho phép đích danh.
  if (net.isIP(host)) return [{ address: host, family: net.isIP(host) }];
  let timer;
  let addrs;
  try {
    addrs = await Promise.race([
      dns.promises.lookup(host, { all: true }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), 10000); }),
    ]);
  } catch {
    throw new Error(`Không phân giải được tên miền “${host}”`);
  } finally { clearTimeout(timer); }
  if (!checkAddrs(addrs, list)) throw new Error(`Tên miền “${host}” trỏ tới địa chỉ nội bộ chưa được phép gọi webhook`);
  return addrs;
}

/** POST tới đúng địa chỉ đã kiểm (không phân giải lại); không theo chuyển hướng; quá 10 giây thì bỏ. */
function postPinned(url, addrs, headers, body) {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const data = Buffer.from(body, 'utf8');
    const signal = AbortSignal.timeout(10000);
    const fail = (e) => reject(signal.aborted ? Object.assign(new Error('timeout'), { name: 'TimeoutError' }) : e);
    const req = lib.request(url, {
      method: 'POST', agent: false, signal, headers: { ...headers, 'Content-Length': data.length },
      lookup: (h, opts, cb) => (opts && opts.all ? cb(null, addrs) : cb(null, addrs[0].address, addrs[0].family)),
    }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { if (text.length < 300) text += c; });
      res.on('end', () => resolve({ status: res.statusCode, text: text.slice(0, 300) }));
      res.on('error', fail);
    });
    req.on('error', fail);
    req.end(data);
  });
}

module.exports = { check, postPinned, parseList, isPublic, checkAddrs };

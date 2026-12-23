//! Parser TTF tối thiểu (không crate ngoài): table directory, head, hhea, hmtx, maxp, cmap (f4/f12).
//! Đủ để nhúng font Unicode đầy đủ vào PDF (Type0/CIDFontType2, Identity-H) + đo bề rộng chữ.

fn be16(b: &[u8], o: usize) -> u16 { ((b[o] as u16) << 8) | b[o + 1] as u16 }
fn be16i(b: &[u8], o: usize) -> i16 { be16(b, o) as i16 }
fn be32(b: &[u8], o: usize) -> u32 {
    ((b[o] as u32) << 24) | ((b[o + 1] as u32) << 16) | ((b[o + 2] as u32) << 8) | b[o + 3] as u32
}

pub struct Font {
    pub data: Vec<u8>,
    pub units_per_em: u16,
    pub num_glyphs: u16,
    pub num_hmetrics: u16,
    hmtx: usize, // offset bảng hmtx
    cmap4: Vec<(u16, u16, u16, i16)>, // (start, end, idDelta, idRangeOffset/2 resolved) -- lưu dạng đã giải
    cmap12: Vec<(u32, u32, u32)>,     // (start, end, startGid)
    // Dùng raw cho idRangeOffset format 4:
    cmap4_raw: Option<Cmap4Raw>,
    pub bbox: [i16; 4], // xMin yMin xMax yMax (đơn vị font)
    pub ascent: i16,
    pub descent: i16,
    pub cap_height: i16,
    pub italic_angle: f64,
}

struct Cmap4Raw {
    seg_count: usize,
    end: Vec<u16>,
    start: Vec<u16>,
    id_delta: Vec<i16>,
    id_range_offset: Vec<u16>,
    glyph_base: usize, // offset byte của mảng glyphIdArray (ngay sau idRangeOffset)
}

impl Font {
    pub fn parse(data: Vec<u8>) -> Result<Font, String> {
        if data.len() < 12 { return Err("TTF quá ngắn".into()); }
        let tag = be32(&data, 0);
        // 0x00010000 = TrueType, 0x4F54544F = 'OTTO' (CFF) — ta chỉ nhận TrueType glyf.
        if tag != 0x00010000 && tag != 0x74727565 /* 'true' */ {
            if tag == 0x4F54544F { return Err("Font OpenType/CFF (OTTO) chưa hỗ trợ — cần glyf TrueType".into()); }
            if tag == 0x74746366 { return Err("TrueType Collection (ttcf) chưa hỗ trợ".into()); }
            return Err(format!("sfnt version lạ: {:#x}", tag));
        }
        let num_tables = be16(&data, 4) as usize;
        let mut tables: std::collections::HashMap<[u8; 4], (usize, usize)> = std::collections::HashMap::new();
        for i in 0..num_tables {
            let o = 12 + i * 16;
            if o + 16 > data.len() { return Err("bảng directory lỗi".into()); }
            let mut t = [0u8; 4];
            t.copy_from_slice(&data[o..o + 4]);
            let off = be32(&data, o + 8) as usize;
            let len = be32(&data, o + 12) as usize;
            tables.insert(t, (off, len));
        }
        let get = |t: &[u8; 4]| -> Result<(usize, usize), String> {
            tables.get(t).copied().ok_or_else(|| format!("thiếu bảng {}", String::from_utf8_lossy(t)))
        };

        let (head_o, _) = get(b"head")?;
        let units_per_em = be16(&data, head_o + 18);
        let bbox = [be16i(&data, head_o + 36), be16i(&data, head_o + 38), be16i(&data, head_o + 40), be16i(&data, head_o + 42)];

        let (hhea_o, _) = get(b"hhea")?;
        let ascent = be16i(&data, hhea_o + 4);
        let descent = be16i(&data, hhea_o + 6);
        let num_hmetrics = be16(&data, hhea_o + 34);

        let (maxp_o, _) = get(b"maxp")?;
        let num_glyphs = be16(&data, maxp_o + 4);

        let (hmtx, _) = get(b"hmtx")?;

        // OS/2 cho cap_height + flags; post cho italicAngle (tùy chọn).
        let cap_height = tables.get(b"OS/2").map(|&(o, l)| if l >= 90 { be16i(&data, o + 88) } else { ascent }).unwrap_or(ascent);
        let italic_angle = tables.get(b"post").map(|&(o, _)| {
            // Fixed 16.16 tại offset 4
            let v = be32(&data, o + 4) as i32;
            v as f64 / 65536.0
        }).unwrap_or(0.0);

        let (cmap_o, _) = get(b"cmap")?;
        let (cmap4_raw, cmap12) = parse_cmap(&data, cmap_o)?;

        Ok(Font {
            data, units_per_em, num_glyphs, num_hmetrics, hmtx,
            cmap4: Vec::new(), cmap12, cmap4_raw,
            bbox, ascent, descent, cap_height, italic_angle,
        })
    }

    /// Bề rộng advance của glyph (đơn vị font).
    pub fn advance(&self, gid: u16) -> u16 {
        let n = self.num_hmetrics;
        if n == 0 { return 0; }
        let idx = if gid < n { gid } else { n - 1 } as usize;
        let o = self.hmtx + idx * 4;
        if o + 2 <= self.data.len() { be16(&self.data, o) } else { 0 }
    }

    /// Bề rộng (đơn vị 1000/em, chuẩn PDF).
    pub fn width1000(&self, gid: u16) -> i32 {
        if self.units_per_em == 0 { return 0; }
        (self.advance(gid) as i32 * 1000 + self.units_per_em as i32 / 2) / self.units_per_em as i32
    }

    /// Map 1 ký tự Unicode → GID (0 = .notdef nếu không có).
    pub fn gid_of(&self, c: char) -> u16 {
        let cp = c as u32;
        // format 12 ưu tiên (phủ cả ngoài BMP)
        for &(s, e, sg) in &self.cmap12 {
            if cp >= s && cp <= e { return (sg + (cp - s)) as u16; }
        }
        if cp <= 0xFFFF {
            if let Some(r) = &self.cmap4_raw {
                let cc = cp as u16;
                for i in 0..r.seg_count {
                    if cc <= r.end[i] && cc >= r.start[i] {
                        let gid = if r.id_range_offset[i] == 0 {
                            (cc as i32 + r.id_delta[i] as i32) as u16
                        } else {
                            // glyphIdArray lookup
                            let off = r.glyph_base
                                + (i * 2)
                                + r.id_range_offset[i] as usize
                                + (cc - r.start[i]) as usize * 2;
                            if off + 2 > self.data.len() { return 0; }
                            let g = be16(&self.data, off);
                            if g == 0 { 0 } else { (g as i32 + r.id_delta[i] as i32) as u16 }
                        };
                        return gid;
                    }
                }
            }
        }
        let _ = &self.cmap4;
        0
    }
}

fn parse_cmap(data: &[u8], base: usize) -> Result<(Option<Cmap4Raw>, Vec<(u32, u32, u32)>), String> {
    let n = be16(data, base + 2) as usize;
    // Chọn subtable Unicode tốt nhất: ưu tiên (3,10) f12, rồi (3,1) f4, rồi (0,*).
    let mut best_f12: Option<usize> = None;
    let mut best_f4: Option<usize> = None;
    for i in 0..n {
        let r = base + 4 + i * 8;
        let plat = be16(data, r);
        let enc = be16(data, r + 2);
        let off = be32(data, r + 4) as usize;
        let sub = base + off;
        if sub + 2 > data.len() { continue; }
        let fmt = be16(data, sub);
        let unicode = (plat == 3 && (enc == 1 || enc == 10)) || plat == 0;
        if !unicode { continue; }
        if fmt == 12 { best_f12 = Some(sub); }
        else if fmt == 4 && best_f4.is_none() { best_f4 = Some(sub); }
    }
    let mut cmap12 = Vec::new();
    if let Some(sub) = best_f12 {
        // format 12: fmt u16, reserved u16, length u32, language u32, nGroups u32, groups[]
        let ngroups = be32(data, sub + 12) as usize;
        for g in 0..ngroups {
            let o = sub + 16 + g * 12;
            if o + 12 > data.len() { break; }
            cmap12.push((be32(data, o), be32(data, o + 4), be32(data, o + 8)));
        }
    }
    let f4 = best_f4.map(|sub| {
        let seg_x2 = be16(data, sub + 6) as usize;
        let seg_count = seg_x2 / 2;
        let end_o = sub + 14;
        let start_o = end_o + seg_x2 + 2; // +2 reservedPad
        let delta_o = start_o + seg_x2;
        let range_o = delta_o + seg_x2;
        let mut end = Vec::with_capacity(seg_count);
        let mut start = Vec::with_capacity(seg_count);
        let mut id_delta = Vec::with_capacity(seg_count);
        let mut id_range_offset = Vec::with_capacity(seg_count);
        for i in 0..seg_count {
            end.push(be16(data, end_o + i * 2));
            start.push(be16(data, start_o + i * 2));
            id_delta.push(be16i(data, delta_o + i * 2));
            id_range_offset.push(be16(data, range_o + i * 2));
        }
        Cmap4Raw { seg_count, end, start, id_delta, id_range_offset, glyph_base: range_o }
    });
    if f4.is_none() && cmap12.is_empty() {
        return Err("cmap không có subtable Unicode (f4/f12)".into());
    }
    Ok((f4, cmap12))
}

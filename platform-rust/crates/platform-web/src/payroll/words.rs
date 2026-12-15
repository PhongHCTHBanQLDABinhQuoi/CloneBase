//! Đọc số tiền thành chữ tiếng Việt (khớp `words.js`).

const DIGITS: [&str; 10] = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];
const SCALES: [&str; 4] = ["", "nghìn", "triệu", "tỷ"];

fn read_group(n: u64, full: bool) -> String {
    let (h, t, u) = ((n / 100) as usize, ((n % 100) / 10) as usize, (n % 10) as usize);
    let mut out: Vec<String> = vec![];
    if h > 0 || full {
        out.push(format!("{} trăm", DIGITS[h]));
    }
    if t == 0 {
        if u > 0 && (h > 0 || full) {
            out.push("linh".into());
        }
    } else if t == 1 {
        out.push("mười".into());
    } else {
        out.push(format!("{} mươi", DIGITS[t]));
    }
    if u > 0 {
        if u == 1 && t >= 2 {
            out.push("mốt".into());
        } else if u == 5 && t >= 1 {
            out.push("lăm".into());
        } else {
            out.push(DIGITS[u].into());
        }
    }
    out.join(" ")
}

fn scale_name(i: usize) -> String {
    if i == 0 {
        return String::new();
    }
    let mut v = vec![SCALES[((i - 1) % 3) + 1].to_string()];
    v.extend(std::iter::repeat("tỷ".to_string()).take((i - 1) / 3));
    v.join(" ")
}

pub fn doc_so(value: f64) -> String {
    let a = if value.is_finite() { value.abs().round() } else { 0.0 };
    if a == 0.0 {
        return "không".into();
    }
    if a > 999_999_999_999_999_999.0 {
        return format!("{a}");
    }
    let mut n = a as u64;
    let mut groups = vec![];
    while n > 0 {
        groups.push(n % 1000);
        n /= 1000;
    }
    let mut parts: Vec<String> = vec![];
    for i in (0..groups.len()).rev() {
        let g = groups[i];
        if g == 0 {
            continue;
        }
        let text = read_group(g, i != groups.len() - 1);
        let sc = scale_name(i);
        parts.push(if sc.is_empty() { text } else { format!("{text} {sc}") });
    }
    parts.join(" ").split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn so_tien_bang_chu(value: f64) -> String {
    let v = if value.is_finite() { value.round() } else { 0.0 };
    let s = format!("{}{} đồng", if v < 0.0 { "âm " } else { "" }, doc_so(v));
    let mut c = s.chars();
    match c.next() {
        Some(f) => f.to_uppercase().collect::<String>() + c.as_str(),
        None => s,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn words() {
        assert_eq!(doc_so(1_250_000.0), "một triệu hai trăm năm mươi nghìn");
        assert_eq!(so_tien_bang_chu(105_000.0), "Một trăm linh năm nghìn đồng");
        assert_eq!(doc_so(1_005_000.0), "một triệu không trăm linh năm nghìn");
        assert_eq!(doc_so(21.0), "hai mươi mốt");
    }
}

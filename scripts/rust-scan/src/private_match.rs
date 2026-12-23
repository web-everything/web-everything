//! Private policy contract: see scripts/lib/private-publish-policy.mjs.
//! This module never opens the operator file. It validates bounded framed stdin using the
//! same strict schema and ASCII-only literal matching; every failure exposes closed codes only.
use serde::Deserialize;
use std::collections::HashSet;
use std::io::{self, Read};

const FILE_BYTES: usize = 65_536;
const TEXT_BYTES: usize = 1_048_576;
type Failure = (&'static str, &'static str);
const INVALID: Failure = ("private-policy-unavailable", "invalid");
const LIMIT: Failure = ("private-policy-unavailable", "limit");
const FRAME: Failure = ("private-input-refused", "frame");
const INPUT_LIMIT: Failure = ("private-input-refused", "input-limit");
const INPUT_INVALID: Failure = ("private-input-refused", "input-invalid");

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Policy {
    version: f64,
    patterns: Vec<Pattern>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Pattern {
    category: String,
    value: String,
}
fn hostname(v: &str) -> bool {
    v.split('.').count() >= 2 && v.split('.').all(|label| {
        !label.is_empty() && label.len() <= 63 && !label.starts_with('-')
            && !label.ends_with('-') && label.bytes().all(|b| b.is_ascii_lowercase()
                || b.is_ascii_digit() || b == b'-')
    })
}
fn parse_policy(bytes: &[u8]) -> Result<Policy, Failure> {
    if bytes.len() > FILE_BYTES { return Err(LIMIT); }
    let p: Policy = serde_json::from_slice(bytes).map_err(|_| INVALID)?;
    // Derived structs also accept positional arrays; the contract is objects only.
    let shape: serde_json::Value = serde_json::from_slice(bytes).map_err(|_| INVALID)?;
    if !shape.is_object() { return Err(INVALID); }
    if p.version != 1.0 { return Err(INVALID); }
    if p.patterns.len() < 2 { return Err(INVALID); }
    if p.patterns.len() > 128 { return Err(LIMIT); }
    if !shape["patterns"].as_array().is_some_and(|rows| rows.iter().all(|r| r.is_object())) { return Err(INVALID); }
    let mut seen = HashSet::new();
    let (mut email, mut service, mut total) = (false, false, 0);
    for row in &p.patterns {
        let v = &row.value;
        if !(3..=254).contains(&v.len()) || !v.bytes().all(|b| (0x21..=0x7e).contains(&b)
            && !b.is_ascii_uppercase()) { return Err(INVALID); }
        match row.category.as_str() {
            "email" => {
                let parts: Vec<_> = v.split('@').collect();
                if parts.len() != 2 || parts.iter().any(|s| s.is_empty()) { return Err(INVALID); }
                email = true;
            }
            "service" => { if !hostname(v) { return Err(INVALID); } service = true; }
            _ => return Err(INVALID),
        }
        if !seen.insert((&row.category, &row.value)) { return Err(INVALID); }
        total += v.len();
    }
    if total > 16_384 { return Err(LIMIT); }
    if !email || !service { return Err(INVALID); }
    Ok(p)
}
fn reasons(text: &str, p: &Policy) -> Vec<&'static str> {
    let folded = text.to_ascii_lowercase();
    [("email", "private-email"), ("service", "private-service")].into_iter()
        .filter(|(category, _)| p.patterns.iter().any(|r| r.category == *category && folded.contains(&r.value)))
        .map(|(_, reason)| reason).collect()
}
fn scan<R: Read>(reader: &mut R) -> Result<Vec<&'static str>, Failure> {
    let mut header = Vec::new();
    loop {
        let mut byte = [0u8];
        if reader.read(&mut byte).map_err(|_| FRAME)? == 0 { return Err(FRAME); }
        if byte[0] == b'\n' { break; }
        if !byte[0].is_ascii_digit() || header.len() == 5 { return Err(FRAME); }
        header.push(byte[0]);
    }
    if header.is_empty() || header[0] == b'0' { return Err(FRAME); }
    let size = header.iter().fold(0usize, |n, b| n * 10 + (b - b'0') as usize);
    if size > FILE_BYTES { return Err(LIMIT); }
    let mut policy_bytes = vec![0u8; size];
    reader.read_exact(&mut policy_bytes).map_err(|_| INVALID)?;
    let policy = parse_policy(&policy_bytes)?;
    let mut text = Vec::new();
    reader.take((TEXT_BYTES + 1) as u64).read_to_end(&mut text).map_err(|_| INPUT_INVALID)?;
    if text.len() > TEXT_BYTES { return Err(INPUT_LIMIT); }
    let text = std::str::from_utf8(&text).map_err(|_| INPUT_INVALID)?;
    Ok(reasons(text, &policy))
}
pub fn run() -> i32 {
    match scan(&mut io::stdin().lock()) {
        Ok(hits) => { println!("{}", serde_json::to_string(&hits).expect("closed reason array")); if hits.is_empty() { 0 } else { 1 } }
        Err((code, reason)) => { eprintln!("{code} {reason}"); 2 }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};
    fn policy() -> Value {
        json!({"version":1,"patterns":[
            {"category":"email","value":format!("{}@{}", "synthetic-mailbox", "example.invalid")},
            {"category":"service","value":"kiln.example.invalid"}]})
    }
    fn raw() -> Vec<u8> { serde_json::to_vec(&policy()).unwrap() }
    fn frame(policy: &[u8], text: &[u8]) -> Vec<u8> {
        [format!("{}\n", policy.len()).as_bytes(), policy, text].concat()
    }
    #[test]
    fn private_policy_invalid_table() {
        let p = policy(); let s = p.to_string();
        let mut invalid = vec![b"{".to_vec(), [b"\xef\xbb\xbf".as_slice(), s.as_bytes()].concat(), vec![255],
            s.replace("\"version\":1", "\"version\":1,\"version\":1").into_bytes(),
            s.replace("\"category\":\"email\"", "\"category\":\"email\",\"category\":\"email\"").into_bytes()];
        for (key, value) in [("version", json!(2)), ("version", json!("1")), ("patterns", json!({})), ("extra", json!(1))] {
            let mut q = p.clone(); q[key] = value; invalid.push(q.to_string().into_bytes());
        }
        for patterns in [json!([p["patterns"][0].clone()]), json!([p["patterns"][1].clone()]), json!([null, p["patterns"][1].clone()]),
            json!([p["patterns"][0].clone(), p["patterns"][1].clone(), p["patterns"][0].clone()])] {
            let mut q = p.clone(); q["patterns"] = patterns; invalid.push(q.to_string().into_bytes());
        }
        for value in ["A.invalid".into(), "a .invalid".into(), "a\n.invalid".into(), "é.invalid".into(), "aa".into(), "a".repeat(255),
            format!("{}.invalid", "a".repeat(64)), "-a.invalid".into(), "a-.invalid".into(), "single".into()] {
            let mut q = p.clone(); q["patterns"][1]["value"] = json!(value); invalid.push(q.to_string().into_bytes());
        }
        for value in [format!("{}@{}@{}", "a", "b", "c"), format!("{}@{}", "", "b"), format!("{}@{}", "a", "")] {
            let mut q = p.clone(); q["patterns"][0]["value"] = json!(value); invalid.push(q.to_string().into_bytes());
        }
        for (key, value) in [("extra", json!(0)), ("category", json!("other"))] {
            let mut q = p.clone(); q["patterns"][0][key] = value; invalid.push(q.to_string().into_bytes());
        }
        invalid.push(s.replace("kiln.example.invalid", "\\ud800.invalid").into_bytes());
        invalid.push(s.replace("kiln.example.invalid", "\\u00e9.invalid").into_bytes());
        let (e, v) = (&p["patterns"][0], &p["patterns"][1]);
        let (ea, va) = (json!(["email", e["value"].clone()]), json!(["service", v["value"].clone()]));
        for q in [json!([1, [ea.clone(), va.clone()]]), json!([1, p["patterns"].clone()]),
            json!({"version":1,"patterns":[ea, v.clone()]}), json!({"version":1,"patterns":[e.clone(), va]})] {
            invalid.push(q.to_string().into_bytes());
        }
        let many: Vec<Value> = (0..129).map(|i| if i == 0 { e.clone() } else { json!({"category":"service","value":format!("s{i}.invalid")}) }).collect();
        invalid.push(json!([1, many]).to_string().into_bytes());
        for bytes in invalid { assert!(matches!(parse_policy(&bytes), Err(INVALID))); }
        for version in ["1.0", "1e0"] { assert!(parse_policy(s.replace("\"version\":1", &format!("\"version\":{version}")).as_bytes()).is_ok()); }
        for value in [format!("{}.invalid", "a".repeat(63)), format!("{}.{}.{}.{}", "a".repeat(63), "b".repeat(63), "c".repeat(63), "d".repeat(62))] {
            let mut q = p.clone(); q["patterns"][1]["value"] = json!(value); assert!(parse_policy(q.to_string().as_bytes()).is_ok());
        }
        assert!(matches!(parse_policy(br#"{"version":1,"patterns":[]}"#), Err(INVALID)));
    }
    struct Counting { bytes: usize, header: std::io::Cursor<Vec<u8>> }
    impl Read for Counting {
        fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
            let n = self.header.read(out)?;
            if n != 0 { self.bytes += n; return Ok(n); }
            out.fill(b'x'); self.bytes += out.len(); Ok(out.len())
        }
    }
    #[test]
    fn private_policy_limits() {
        let mut p = raw(); p.resize(FILE_BYTES, b' ');
        let prefix = [b"65536\n".as_slice(), p.as_slice()].concat();
        let mut source = Counting { bytes: 0, header: std::io::Cursor::new(prefix) };
        assert_eq!(scan(&mut source), Err(INPUT_LIMIT));
        assert_eq!(source.bytes, 6 + FILE_BYTES + TEXT_BYTES + 1);
        let mut large = Counting { bytes: 0, header: std::io::Cursor::new(b"65537\n".to_vec()) };
        assert_eq!(scan(&mut large), Err(LIMIT)); assert_eq!(large.bytes, 6);
        assert_eq!(scan(&mut frame(&raw(), &vec![b'x'; TEXT_BYTES + 1]).as_slice()), Err(INPUT_LIMIT));
        let rows: Vec<Value> = (0..129).map(|i| if i == 0 { json!(["email", policy()["patterns"][0]["value"].clone()]) } else { json!(["service", format!("s{i}.invalid")]) }).collect();
        assert!(matches!(parse_policy(json!({"version":1,"patterns":rows}).to_string().as_bytes()), Err(LIMIT)));
        for (count, total) in [(128, 0), (129, 0), (128, 16384), (128, 16385)] {
            let mut q = policy(); let rows = q["patterns"].as_array_mut().unwrap(); rows.truncate(1);
            for i in 1..count { rows.push(json!({"category":"service", "value":format!("s{i}.invalid")})); }
            if total != 0 {
                let used: usize = rows.iter().map(|r| r["value"].as_str().unwrap().len()).sum(); let mut remaining = total - used;
                for r in rows.iter_mut().skip(1) {
                    let v = r["value"].as_str().unwrap(); let extra = remaining.min(240 - v.len()); remaining -= extra;
                    r["value"] = json!(format!("{}{}{}", format!("{}.", "a".repeat(50)).repeat(extra / 51), "b".repeat(extra % 51), v));
                }
                assert_eq!(remaining, 0);
            }
            let result = parse_policy(q.to_string().as_bytes());
            if count > 128 || total > 16384 { assert!(matches!(result, Err(LIMIT))); } else { assert!(result.is_ok()); }
        }
    }
    #[test]
    fn private_literal_boundaries() {
        let p = parse_policy(&raw()).unwrap(); let email = format!("{}@{}", "synthetic-mailbox", "example.invalid");
        for text in [email.to_ascii_uppercase(), format!("x{email}y")] { assert_eq!(reasons(&text, &p), vec!["private-email"]); }
        assert_eq!(reasons("https://kiln.example.invalid/x", &p), vec!["private-service"]);
        for text in ["clean", "Kiln.example.invalid", "kİln.example.invalid", "ｋｉｌｎ.example.invalid"] { assert!(reasons(text, &p).is_empty()); }
    }
    #[test]
    fn private_reasons_order() {
        let p = parse_policy(&raw()).unwrap();
        let text = format!("kiln.example.invalid {}@{}", "synthetic-mailbox", "example.invalid");
        assert_eq!(reasons(&text, &p), vec!["private-email", "private-service"]);
    }
}

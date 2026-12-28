use flate2::read::{DeflateDecoder, GzDecoder, ZlibDecoder};
use quick_xml::{events::Event, Reader};
use std::io::Read;

type Comment = (f64, u8, u32, String);
type Reply = Result<Vec<Comment>, &'static str>;
const LIMIT: usize = 8 * 1024 * 1024;

fn parse(xml: &str) -> Reply {
    let mut reader = Reader::from_str(xml);
    let mut rows = Vec::new();
    let mut document = false;
    loop {
        match reader.read_event().map_err(|_| "format")? {
            Event::Eof => break,
            Event::DocType(_) => return Err("format"),
            Event::Start(tag) if tag.name().as_ref() == b"i" => document = true,
            Event::Start(tag) if document && tag.name().as_ref() == b"d" => {
                let text = reader.read_text(tag.name()).map_err(|_| "format")?;
                let Some(attr) = tag.try_get_attribute("p").map_err(|_| "format")? else {
                    continue;
                };
                let Ok(params) = std::str::from_utf8(&attr.value) else {
                    continue;
                };
                let mut parts = params.split(',');
                let Some(at) = parts.next().and_then(|s| s.parse::<f64>().ok()) else {
                    continue;
                };
                let Some(mode) = parts.next().and_then(|s| s.parse::<u8>().ok()) else {
                    continue;
                };
                if !(0.0..=86400.).contains(&at) || !(1..=5).contains(&mode) {
                    continue;
                }
                let color = parts
                    .nth(1)
                    .and_then(|s| s.parse::<u32>().ok())
                    .unwrap_or(0xffffff)
                    & 0xffffff;
                let raw = text.decode().map_err(|_| "format")?;
                let Ok(value) = quick_xml::escape::unescape(&raw) else {
                    continue;
                };
                let line: String = value
                    .trim()
                    .chars()
                    .filter(|c| !c.is_control())
                    .take(100)
                    .collect();
                if !line.is_empty() {
                    rows.push((at, mode, color, line));
                }
                if rows.len() >= 20000 {
                    break;
                }
            }
            _ => (),
        }
    }
    if !document {
        return Err("format");
    }
    rows.sort_by(|a, b| a.0.total_cmp(&b.0));
    Ok(rows)
}

fn decode(input: &[u8]) -> Reply {
    let source: Box<dyn Read + '_> = if input.starts_with(&[0x1f, 0x8b]) {
        Box::new(GzDecoder::new(input))
    } else if input.starts_with(b"x") {
        Box::new(ZlibDecoder::new(input))
    } else if input.starts_with(b"<") || input.starts_with(&[0xef, 0xbb, 0xbf]) {
        Box::new(input)
    } else {
        Box::new(DeflateDecoder::new(input))
    };
    let mut xml = String::new();
    source
        .take((LIMIT + 1) as u64)
        .read_to_string(&mut xml)
        .map_err(|_| "format")?;
    if xml.len() > LIMIT {
        return Err("size");
    }
    parse(&xml)
}

async fn fetch(cid: u64) -> Reply {
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(concat!("Bilicc/", env!("CARGO_PKG_VERSION")))
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|_| "client")?;
    let mut response = client
        .get(format!("https://comment.bilibili.com/{cid}.xml"))
        .send()
        .await
        .map_err(|_| "network")?;
    if !response.status().is_success() {
        return Err("http");
    }
    let mut input = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "network")? {
        if input.len() + chunk.len() > LIMIT {
            return Err("size");
        }
        input.extend_from_slice(&chunk)
    }
    decode(&input)
}

#[tauri::command]
pub async fn danmaku(window: tauri::WebviewWindow, cid: String) -> Reply {
    if window.label() != "main" {
        return Err("window");
    }
    let id = cid
        .parse::<u64>()
        .ok()
        .filter(|id| *id > 0)
        .ok_or("input")?;
    fetch(id).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn comments_are_sorted_plain_text_without_sender_data() {
        let data = r#"<i><d p="9,5,25,255,123,0,private">late</d><d p="2.2,1,25,123">&lt;text&gt;</d><d p="1,7,25,255">special</d><d p="NaN,1,1,1">bad</d></i>"#;
        let rows = decode(data.as_bytes()).unwrap();
        assert_eq!(
            rows,
            vec![(2.2, 1, 123, "<text>".into()), (9., 5, 255, "late".into())]
        );
        assert!(parse("<html/>").is_err());
        assert!(parse("<!DOCTYPE i><i></i>").is_err());
    }
    #[test]
    #[ignore = "checks public comment delivery without requesting media"]
    fn live_comments() {
        let rows = tauri::async_runtime::block_on(fetch(125463156)).unwrap();
        assert!(!rows.is_empty());
    }
}

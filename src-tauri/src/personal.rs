use crate::auth::{data, videos, Login};
use serde_json::{json, Value};
use tauri::State;

type Reply = Result<Value, &'static str>;

fn page(cursor: &str) -> Result<u32, &'static str> {
    if cursor.is_empty() {
        return Ok(1);
    }
    cursor
        .parse::<u32>()
        .ok()
        .filter(|i| (1..=500).contains(i))
        .ok_or("input")
}

fn count(s: &Value) -> u64 {
    if let Some(n) = s.as_u64() {
        return n;
    }
    let raw = s.as_str().unwrap_or("");
    let (num, scale) = if let Some(x) = raw.strip_suffix('万') {
        (x, 10000.)
    } else if let Some(x) = raw.strip_suffix('亿') {
        (x, 100000000.)
    } else {
        (raw, 1.)
    };
    (num.parse::<f64>().unwrap_or(0.) * scale) as u64
}

fn normalize(kind: &str, body: &Value, cursor: &str) -> Reply {
    let mut cards = Vec::new();
    let mut folders = Vec::new();
    let mut next = String::new();
    match kind {
        "recommend" => {
            let items = body["item"].as_array().ok_or("format")?;
            for item in items {
                if item["goto"] == "av" && item["ad_info"].is_null() {
                    cards.push(item.clone())
                }
            }
            if !items.is_empty() {
                next = (page(cursor)? + 1).to_string()
            }
        }
        "following" => {
            for item in body["items"].as_array().ok_or("format")? {
                let modules = &item["modules"];
                let a = &modules["module_dynamic"]["major"]["archive"];
                if a["bvid"].is_null() {
                    continue;
                }
                let seconds = a["duration_text"]
                    .as_str()
                    .unwrap_or("")
                    .split(':')
                    .try_fold(0u64, |t, n| t.checked_mul(60)?.checked_add(n.parse().ok()?))
                    .unwrap_or(0);
                cards.push(json!({
                    "bvid":a["bvid"],"title":a["title"],"pic":a["cover"],"duration":seconds,
                    "owner":modules["module_author"],"desc":a["desc"],"stat":{"view":count(&a["stat"]["play"])}
                }))
            }
            if body["has_more"] == true {
                next = body["offset"].as_str().unwrap_or("").to_owned()
            }
        }
        "folders" => {
            if let Some(list) = body["list"].as_array() {
                for f in list {
                    if let (Some(id), Some(title)) = (f["id"].as_u64(), f["title"].as_str()) {
                        folders.push(json!({"id":id.to_string(),"title":title,"count":count(&f["media_count"])}))
                    }
                }
            }
        }
        "favorites" => {
            if let Some(list) = body["medias"].as_array() {
                for v in list {
                    if v["type"] != 2 || v["title"] == "已失效视频" {
                        continue;
                    }
                    cards.push(json!({
                        "bvid":v["bvid"],"title":v["title"],"pic":v["cover"],"duration":v["duration"],
                        "owner":v["upper"],"desc":v["intro"],"stat":{"view":count(&v["cnt_info"]["play"])}
                    }))
                }
            }
            if body["has_more"] == true {
                next = (page(cursor)? + 1).to_string()
            }
        }
        _ => return Err("input"),
    }
    if next == cursor || (kind != "following" && next == "501") {
        next.clear()
    }
    let items = videos(&json!({"list":cards}))?;
    Ok(json!({"items":items,"folders":folders,"next":next}))
}

#[tauri::command]
pub async fn personal(
    kind: String,
    cursor: String,
    folder: String,
    state: State<'_, Login>,
) -> Reply {
    if cursor.len() > 256 || folder.len() > 20 {
        return Err("input");
    }
    let (client, profile) = state.viewer()?;
    let mid = profile.strip_prefix("user-").ok_or("login")?;
    let request = match kind.as_str() {
        "recommend" => client
            .get("https://api.bilibili.com/x/web-interface/index/top/feed/rcmd")
            .query(&[("ps", 12), ("fresh_idx", page(&cursor)?)]),
        "following" => client
            .get("https://api.bilibili.com/x/polymer/web-dynamic/v1/feed/all")
            .query(&[("type", "video"), ("offset", cursor.as_str())]),
        "folders" => client
            .get("https://api.bilibili.com/x/v3/fav/folder/created/list-all")
            .query(&[("up_mid", mid), ("type", "2")]),
        "favorites" => {
            if !folder.parse::<u64>().is_ok_and(|n| n > 0) {
                return Err("input");
            }
            client
                .get("https://api.bilibili.com/x/v3/fav/resource/list")
                .query(&[
                    ("media_id", folder.as_str()),
                    ("pn", &page(&cursor)?.to_string()),
                    ("ps", "20"),
                    ("order", "mtime"),
                ])
        }
        _ => return Err("input"),
    };
    let body = data(request).await?;
    if state.viewer()?.1 != profile {
        return Err("expired");
    }
    normalize(&kind, &body, &cursor)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn skips_non_video_recommendations() {
        let out=normalize("recommend",&json!({"item":[{"goto":"ad","bvid":"BV1","title":"ad"},{"goto":"av","bvid":"BV2","title":"test"}]}),"").unwrap();
        assert_eq!(out["items"].as_array().unwrap().len(), 1);
        assert_eq!(out["next"], "2");
    }
    #[test]
    fn dynamic_cursor_and_archive() {
        let archive =
            json!({"bvid":"BV1","title":"test","duration_text":"01:02:03","stat":{"play":"1.2万"}});
        let body = json!({"items":[{"modules":{"module_dynamic":{"major":{"archive":archive}},"module_author":{"name":"tester"}}}],"offset":"1234","has_more":true});
        let out = normalize("following", &body, "").unwrap();
        assert_eq!(out["items"][0]["seconds"], 3723);
        assert_eq!(out["items"][0]["views"], 12000);
        assert_eq!(out["items"][0]["author"], "tester");
        assert_eq!(out["next"], "1234");
        assert_eq!(normalize("following", &body, "1234").unwrap()["next"], "");
    }
    #[test]
    fn favorite_folders_and_video_only() {
        let out = normalize(
            "folders",
            &json!({"list":[{"id":123,"title":"test","media_count":2}]}),
            "",
        )
        .unwrap();
        assert_eq!(out["folders"][0]["id"], "123");
        let body = json!({"medias":[{"type":2,"bvid":"BV1","title":"test","upper":{"name":"author"}},{"type":12,"title":"article","bvid":"BV2"}],"has_more":true});
        let out = normalize("favorites", &body, "2").unwrap();
        assert_eq!(out["next"], "3");
        assert_eq!(out["items"].as_array().unwrap().len(), 1);
        assert_eq!(out["items"][0]["author"], "author");
    }
}

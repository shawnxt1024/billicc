use crate::auth::{data, Login};
use serde_json::{json, Value};
use tauri::State;

type Reply = Result<Value, &'static str>;

pub(crate) fn valid_id(id: &str) -> bool {
    id.len() == 12 && id.starts_with("BV") && id.bytes().all(|b| b.is_ascii_alphanumeric())
}

fn parse_parts(info: &Value, profile: &str) -> Reply {
    if info["rights"]["pay"] == 1
        || info["is_upower_exclusive"] == true
        || info["redirect_url"].as_str().is_some_and(|s| !s.is_empty())
    {
        return Err("restricted");
    }
    let pages:Vec<_>=info["pages"].as_array().ok_or("format")?.iter().filter_map(|p|{
        let cid=p["cid"].as_u64().filter(|n|*n>0)?;
        Some(json!({"cid":cid.to_string(),"name":p["part"].as_str().unwrap_or(""),"duration":p["duration"].as_u64().unwrap_or(0)}))
    }).collect();
    if pages.is_empty() {
        return Err("format");
    }
    Ok(json!({"profile":profile,"pages":pages}))
}

#[tauri::command]
pub async fn parts(bvid: String, state: State<'_, Login>) -> Reply {
    if !valid_id(&bvid) {
        return Err("input");
    }
    let (client, profile) = state.viewer()?;
    let info = data(
        client
            .get("https://api.bilibili.com/x/web-interface/view")
            .query(&[("bvid", &bvid)]),
    )
    .await?;
    let mut detail = parse_parts(&info, &profile)?;
    let mut card = info.clone();
    card["bvid"] = json!(bvid);
    detail["video"] = crate::auth::videos(&json!({"list":[card]}))?
        .into_iter()
        .next()
        .unwrap_or(Value::Null);
    Ok(detail)
}

pub(crate) fn parse_stream(info: &Value) -> Reply {
    if info["is_preview"] == 1
        || info["is_preview"] == true
        || info["is_drm"] == true
        || info["is_drm"] == 1
    {
        return Err("restricted");
    }
    let segments = info["durl"].as_array().ok_or("unsupported")?;
    if segments.len() != 1
        || !info["format"]
            .as_str()
            .is_some_and(|s| s.starts_with("mp4"))
    {
        return Err("unsupported");
    }
    // Primary and backup URLs must belong to the same authorized segment.
    let url = std::iter::once(&segments[0]["url"])
        .chain(segments[0]["backup_url"].as_array().into_iter().flatten())
        .filter_map(|v| reqwest::Url::parse(v.as_str()?).ok())
        .find(|url| {
            url.scheme() == "https"
                && url.username().is_empty()
                && url.password().is_none()
                && url.port().is_none()
                && url.host_str().is_some_and(|host| {
                    host.ends_with(".bilivideo.com") || host.ends_with(".bilivideo.cn")
                })
        })
        .ok_or("unsupported")?;
    let quality = info["quality"].as_u64().ok_or("format")?;
    let mut choices = vec![quality];
    if let Some(values) = info["accept_quality"].as_array() {
        for n in values.iter().filter_map(Value::as_u64) {
            if matches!(n, 16 | 32 | 64 | 80) && !choices.contains(&n) {
                choices.push(n)
            }
        }
    }
    choices.sort_unstable();
    Ok(json!({"url":url.as_str(),"quality":quality,"choices":choices}))
}

async fn resolve(client: reqwest::Client, bvid: &str, cid: &str, quality: u32) -> Reply {
    if !valid_id(bvid)
        || !cid.parse::<u64>().is_ok_and(|n| n > 0)
        || !matches!(quality, 16 | 32 | 64 | 80)
    {
        return Err("input");
    }
    let info = data(
        client
            .get("https://api.bilibili.com/x/player/playurl")
            .query(&[
                ("bvid", bvid),
                ("cid", cid),
                ("qn", &quality.to_string()),
                ("fnval", "1"),
                ("platform", "html5"),
            ]),
    )
    .await?;
    parse_stream(&info)
}

fn offers_1080(info: &Value) -> bool {
    if [&info["is_preview"], &info["is_drm"]]
        .into_iter()
        .any(|v| v == true || v == 1)
    {
        return false;
    }
    let dash = &info["dash"];
    dash["video"]
        .as_array()
        .is_some_and(|tracks| tracks.iter().any(|t| t["id"] == 80))
        && dash["audio"]
            .as_array()
            .is_some_and(|tracks| !tracks.is_empty())
}

#[tauri::command]
pub async fn stream(bvid: String, cid: String, quality: u32, state: State<'_, Login>) -> Reply {
    let (client, profile) = state.viewer()?;
    let mut source = resolve(client.clone(), &bvid, &cid, quality).await?;
    // Only offer a web-player upgrade when the current viewer has an actual 1080P track.
    if source["quality"].as_u64().unwrap_or(0) < 80 && profile != "guest" {
        let manifest = data(
            client
                .get("https://api.bilibili.com/x/player/playurl")
                .query(&[
                    ("bvid", bvid.as_str()),
                    ("cid", cid.as_str()),
                    ("qn", "80"),
                    ("fnval", "16"),
                ])
                .timeout(std::time::Duration::from_secs(3)),
        )
        .await;
        if manifest.as_ref().is_ok_and(offers_1080) {
            source["web1080"] = json!(true);
            if let Some(choices) = source["choices"].as_array_mut() {
                if !choices.contains(&json!(80)) {
                    choices.push(json!(80))
                }
            }
        }
    }
    if state.viewer()?.1 != profile {
        return Err("expired");
    }
    Ok(source)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_untrusted_or_restricted_streams() {
        let mut info = json!({"quality":64,"format":"mp4720","durl":[{"url":"https://cdn.bilivideo.com.example.org/a"}]});
        assert_eq!(parse_stream(&info), Err("unsupported"));
        info["durl"][0]["url"] = json!("https://cdn.bilivideo.com/a");
        info["accept_quality"] = json!([64, 16, 16, 120]);
        assert_eq!(parse_stream(&info).unwrap()["choices"], json!([16, 64]));
        info["is_preview"] = json!(1);
        assert_eq!(parse_stream(&info), Err("restricted"));
    }
    #[test]
    fn requires_playable_tracks_for_1080() {
        let mut info =
            json!({"accept_quality":[80],"dash":{"video":[{"id":64}],"audio":[{"id":30280}]}});
        assert!(!offers_1080(&info));
        info["dash"]["video"][0]["id"] = json!(80);
        assert!(offers_1080(&info));
        info["is_drm"] = json!(true);
        assert!(!offers_1080(&info));
        info["is_drm"] = json!(false);
        info["is_preview"] = json!(1);
        assert!(!offers_1080(&info));
    }

    #[test]
    fn separates_parts_and_blocks_paid_content() {
        let mut info = json!({"pages":[{"cid":100},{"cid":200}]});
        assert_eq!(
            parse_parts(&info, "guest").unwrap()["pages"][1]["cid"],
            "200"
        );
        info["rights"] = json!({"pay":1});
        assert_eq!(parse_parts(&info, "guest"), Err("restricted"));
    }
    #[test]
    #[ignore = "contacts Bilibili, metadata and HEAD only"]
    fn live_playback() {
        tauri::async_runtime::block_on(async {
            let (client, profile) = Login::default().viewer().unwrap();
            let list = crate::auth::popular(1).await.unwrap();
            for item in list.iter().take(3) {
                let id = item["id"].as_str().unwrap();
                let info = data(
                    client
                        .get("https://api.bilibili.com/x/web-interface/view")
                        .query(&[("bvid", id)]),
                )
                .await
                .unwrap();
                let Ok(detail) = parse_parts(&info, &profile) else {
                    continue;
                };
                let cid = detail["pages"][0]["cid"].as_str().unwrap();
                let Ok(media) = resolve(client.clone(), id, cid, 64).await else {
                    continue;
                };
                let response = client
                    .head(media["url"].as_str().unwrap())
                    .send()
                    .await
                    .map_err(|e| e.without_url())
                    .unwrap();
                assert!(
                    response.status().is_success(),
                    "media status {}",
                    response.status()
                );
                assert_eq!(response.headers()["accept-ranges"], "bytes");
                return;
            }
            panic!("no progressive MP4 in first three items")
        });
    }
}

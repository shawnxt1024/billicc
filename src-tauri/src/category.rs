use crate::auth::{data, videos, Login};
use serde_json::{json, Value};
use tauri::State;

// Top-level tid values published in the channel configuration at /c/game/.
// Never accept arbitrary API URLs or numeric IDs from the webview.
const REGIONS: &[(&str, u32)] = &[
    ("douga", 1005),
    ("game", 1008),
    ("kichiku", 1007),
    ("music", 1003),
    ("dance", 1004),
    ("cinephile", 1001),
    ("ent", 1002),
    ("knowledge", 1010),
    ("tech", 1012),
    ("information", 1009),
    ("food", 1020),
    ("shortplay", 1021),
    ("car", 1013),
    ("fashion", 1014),
    ("sports", 1018),
    ("animal", 1024),
    ("vlog", 1029),
    ("painting", 1006),
    ("ai", 1011),
    ("home", 1015),
    ("outdoors", 1016),
    ("gym", 1017),
    ("handmake", 1019),
    ("travel", 1022),
    ("rural", 1023),
    ("parenting", 1025),
    ("health", 1026),
    ("emotion", 1027),
    ("life_joy", 1030),
    ("life_experience", 1031),
];

fn region(key: &str, page: u32) -> Result<u32, &'static str> {
    if !(1..=100).contains(&page) {
        return Err("input");
    }
    REGIONS
        .iter()
        .find(|(k, _)| *k == key)
        .map(|(_, tid)| *tid)
        .ok_or("unsupported")
}

fn cards(body: &Value) -> Result<Vec<Value>, &'static str> {
    let entries = body["archives"].as_array().ok_or("format")?;
    let list: Vec<_> = entries
        .iter()
        .filter(|v| v["goto"] == "av")
        .map(|v| {
            json!({
                "bvid":v["bvid"],"title":v["title"],"pic":v["cover"],"owner":v["author"],
                "duration":v["duration"],"stat":v["stat"],"desc":v["desc"]
            })
        })
        .collect();
    videos(&json!({"list":list}))
}

async fn fetch(client: &reqwest::Client, key: &str, page: u32) -> Result<Vec<Value>, &'static str> {
    let tid = region(key, page)?;
    let response = match data(
        client
            .get("https://api.bilibili.com/x/web-interface/region/feed/rcmd")
            .query(&[("device", "web")])
            .query(&[
                ("plat", 30),
                ("display_id", page),
                ("request_cnt", 15),
                ("from_region", tid),
            ]),
    )
    .await
    {
        Err("no_more") => return Ok(vec![]),
        other => other?,
    };
    cards(&response)
}

#[tauri::command]
pub async fn category(
    key: String,
    page: u32,
    state: State<'_, Login>,
) -> Result<Vec<Value>, &'static str> {
    let (client, profile) = state.viewer()?;
    let list = fetch(&client, &key, page).await?;
    if state.viewer()?.1 != profile {
        return Err("expired");
    }
    Ok(list)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_supported_channels() {
        assert_eq!(REGIONS.len(), 30);
        for (key, tid) in REGIONS {
            assert_eq!(region(key, 1), Ok(*tid))
        }
        for key in ["anime", "article", "more", "1008", ""] {
            assert!(region(key, 1).is_err())
        }
        assert!(region("game", 0).is_err());
        assert!(region("game", 101).is_err());
    }
    #[test]
    fn maps_only_video_cards() {
        let list=cards(&json!({"archives":[{"goto":"ad","title":"ad","bvid":"BV1"},
            {"goto":"av","title":"game","bvid":"BV2","author":{"name":"author"},"cover":"//i0.hdslb.com/bfs/archive/a.jpg","duration":31,"stat":{"view":20}}]})).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0]["author"], "author");
        assert_eq!(list[0]["seconds"], 31);
        assert_eq!(list[0]["views"], 20);
        assert!(list[0]["cover"].as_str().unwrap().starts_with("https://"));
    }
    #[test]
    #[ignore = "contacts the public channel feed"]
    fn live_categories() {
        tauri::async_runtime::block_on(async {
            let client = Login::default().viewer().unwrap().0;
            let mut failed = Vec::new();
            for &(key, _) in REGIONS {
                let mut ids = std::collections::HashSet::new();
                for page in 1..=if matches!(key, "game" | "knowledge" | "food") {
                    2
                } else {
                    1
                } {
                    let result = fetch(&client, key, page).await;
                    match result {
                        Ok(list) => {
                            let before = ids.len();
                            for item in &list {
                                ids.insert(item["id"].to_string());
                            }
                            println!(
                                "{key} {page}: {} cards, {} new",
                                list.len(),
                                ids.len() - before
                            );
                            if ids.len() == before
                                && (matches!(key, "game" | "food" | "knowledge")
                                    || !list.is_empty())
                            {
                                failed.push(key)
                            }
                        }
                        Err("limited") => panic!("platform rate limit"),
                        Err(e) => {
                            println!("{key} {e}");
                            failed.push(key)
                        }
                    }
                    std::thread::sleep(std::time::Duration::from_millis(400));
                }
            }
            assert!(failed.is_empty(), "{failed:?}");
        });
    }
}

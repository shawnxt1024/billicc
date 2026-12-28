use crate::{
    auth::{response_body, Login},
    playback::parse_stream,
};
use serde_json::{json, Value};
use tauri::State;

type Reply = Result<Value, &'static str>;
const KINDS: [(&str, u32); 6] = [
    ("anime", 1),
    ("movie", 2),
    ("guochuang", 4),
    ("tv", 5),
    ("variety", 7),
    ("documentary", 3),
];

async fn result(request: reqwest::RequestBuilder) -> Reply {
    let mut body = response_body(request).await?;
    if body["result"].is_object() {
        Ok(body["result"].take())
    } else if body["data"].is_object() {
        Ok(body["data"].take())
    } else {
        Err("format")
    }
}

fn poster(info: &Value) -> Option<Value> {
    let sid = info["season_id"].as_u64().filter(|n| *n > 0)?;
    let title = info["title"].as_str()?.trim();
    if title.is_empty() {
        return None;
    }
    let pic = info["cover"]
        .as_str()
        .unwrap_or("")
        .replacen("http://", "https://", 1);
    let cover = (0..=2)
        .any(|i| pic.starts_with(&format!("https://i{i}.hdslb.com/bfs/")))
        .then_some(pic);
    let status = info["index_show"]
        .as_str()
        .or_else(|| info["new_ep"]["desc"].as_str())
        .unwrap_or("");
    Some(json!({
        "id":format!("ss{sid}"),"title":title,"cover":cover,"author":status,
        "badge":info["badge"].as_str().unwrap_or(""),"description":info["evaluate"].as_str().unwrap_or(""),
        "views":info["stat"]["views"].as_u64().unwrap_or(0),"seconds":0
    }))
}

async fn catalog(
    client: &reqwest::Client,
    key: &str,
    page: u32,
) -> Result<Vec<Value>, &'static str> {
    let (_, kind) = KINDS.iter().find(|(name, _)| *name == key).ok_or("input")?;
    if !(1..=100).contains(&page) {
        return Err("input");
    }
    let info = result(
        client
            .get("https://api.bilibili.com/pgc/season/index/result")
            .query(&[
                ("season_type", *kind),
                ("type", 1),
                ("order", 3),
                ("sort", 0),
                ("page", page),
                ("pagesize", 10),
            ]),
    )
    .await?;
    Ok(info["list"]
        .as_array()
        .ok_or("format")?
        .iter()
        .filter_map(poster)
        .collect())
}

#[tauri::command]
pub async fn seasons(
    key: String,
    page: u32,
    state: State<'_, Login>,
) -> Result<Vec<Value>, &'static str> {
    let (client, profile) = state.viewer()?;
    let rows = catalog(&client, &key, page).await?;
    if state.viewer()?.1 != profile {
        return Err("expired");
    }
    Ok(rows)
}

fn follow_items(body: &Value) -> Reply {
    let total = body["total"].as_u64().ok_or("format")?;
    let rows = match body["list"].as_array() {
        Some(items) => items.as_slice(),
        None if total == 0 => &[],
        None => return Err("format"),
    };
    let items: Vec<_> = rows
        .iter()
        .filter_map(|row| {
            let mut item = poster(row)?;
            let progress = row["progress"].as_str().unwrap_or("").trim();
            if !progress.is_empty() {
                item["author"] = json!(progress);
            } else if item["author"] == "" {
                item["author"] = json!(row["update_desc"].as_str().unwrap_or(""));
            }
            Some(item)
        })
        .collect();
    if total > 0 && items.is_empty() {
        return Err("format");
    }
    Ok(json!({"items":items,"total":total}))
}

#[tauri::command]
pub async fn season_follows(
    window: tauri::WebviewWindow,
    kind: String,
    page: u32,
    state: State<'_, Login>,
) -> Reply {
    if window.label() != "main" || !(1..=10000).contains(&page) {
        return Err("input");
    }
    let ty = match kind.as_str() {
        "anime" => 1,
        "drama" => 2,
        _ => return Err("input"),
    };
    let (client, profile) = state.viewer()?;
    let mid = positive(profile.strip_prefix("user-").ok_or("login")?)?;
    let body = crate::auth::data(
        client
            .get("https://api.bilibili.com/x/space/bangumi/follow/list")
            .query(&[("vmid", mid), ("type", ty), ("pn", page as u64), ("ps", 5)]),
    )
    .await?;
    if state.viewer()?.1 != profile {
        return Err("expired");
    }
    follow_items(&body)
}

fn positive(id: &str) -> Result<u64, &'static str> {
    id.parse::<u64>().ok().filter(|n| *n > 0).ok_or("input")
}
fn parse_detail(info: &Value, profile: &str) -> Reply {
    let video = poster(info).ok_or("format")?;
    let mut pages = Vec::new();
    if let Some(entries) = info["episodes"].as_array() {
        for ep in entries {
            let Some(id) = ep["id"].as_u64().filter(|n| *n > 0) else {
                continue;
            };
            if ep["is_view_hide"] == true || ep["is_view_hide"] == 1 {
                continue;
            }
            let title = ep["title"].as_str().unwrap_or("");
            let subtitle = ep["long_title"].as_str().unwrap_or("");
            let name = format!("{title}  {subtitle}");
            let restricted = ep["rights"]["area_limit"] == 1
                || ep["rights"]["can_watch"] == 0
                || info["rights"]["can_watch"] == 0;
            let cid = ep["cid"].as_u64().unwrap_or(0);
            pages.push(json!({
                "cid":format!("ep{id}"),"mediaCid":cid.to_string(),"name":name.trim(),
                "duration":ep["duration"].as_u64().unwrap_or(0)/1000,
                "badge":ep["badge"].as_str().unwrap_or(""),
                "blocked":if restricted{"当前账号或地区不可播放"}else if cid==0{"暂未上线"}else{""}
            }));
        }
    }
    Ok(json!({"profile":profile,"video":video,"pages":pages}))
}

async fn detail(client: &reqwest::Client, sid: &str, profile: &str) -> Reply {
    let (key, id) = if let Some(ep) = sid.strip_prefix("ep") {
        ("ep_id", positive(ep)?)
    } else {
        (
            "season_id",
            positive(sid.strip_prefix("ss").ok_or("input")?)?,
        )
    };
    let info = result(
        client
            .get("https://api.bilibili.com/pgc/view/web/season")
            .query(&[(key, id)]),
    )
    .await?;
    if key == "season_id" && info["season_id"] != id {
        return Err("format");
    }
    let parsed = parse_detail(&info, profile)?;
    if key == "ep_id"
        && !parsed["pages"]
            .as_array()
            .is_some_and(|pages| pages.iter().any(|p| p["cid"] == sid))
    {
        return Err("unavailable");
    }
    Ok(parsed)
}

#[tauri::command]
pub async fn season(sid: String, state: State<'_, Login>) -> Reply {
    let (client, profile) = state.viewer()?;
    let mut info = detail(&client, &sid, &profile).await?;
    // The native catalog may report guest entitlements for an authenticated WebView.
    info["webPlayback"] = json!(state.uses_web_login());
    if state.viewer()?.1 != profile {
        return Err("expired");
    }
    Ok(info)
}

fn authorized(info: &Value) -> Reply {
    if info["is_preview"] == 1 || info["is_preview"] == true {
        return Err("preview");
    }
    if info["is_drm"] == true || info["is_drm"] == 1 {
        return Err("drm");
    }
    if info["error_code"].as_i64().unwrap_or(0) != 0 || info["code"].as_i64().unwrap_or(0) != 0 {
        return Err("restricted");
    }
    parse_stream(info)
}
async fn resolve(client: &reqwest::Client, ep: &Value, quality: u32) -> Reply {
    if !matches!(quality, 16 | 32 | 64 | 80) {
        return Err("input");
    }
    if ep["blocked"] != "" {
        return Err("restricted");
    }
    let episode = positive(
        ep["cid"]
            .as_str()
            .and_then(|v| v.strip_prefix("ep"))
            .ok_or("input")?,
    )?;
    let cid = positive(ep["mediaCid"].as_str().ok_or("input")?)?;
    let info = result(
        client
            .get("https://api.bilibili.com/pgc/player/web/playurl")
            .query(&[
                ("ep_id", episode),
                ("cid", cid),
                ("qn", quality as u64),
                ("fnval", 1),
            ])
            .query(&[("platform", "html5")]),
    )
    .await?;
    authorized(&info)
}

#[tauri::command]
pub async fn episode_stream(
    sid: String,
    episode: String,
    quality: u32,
    state: State<'_, Login>,
) -> Reply {
    let (client, profile) = state.viewer()?;
    let info = detail(&client, &sid, &profile).await?;
    let ep = info["pages"]
        .as_array()
        .ok_or("format")?
        .iter()
        .find(|e| e["cid"] == episode)
        .ok_or("input")?;
    let source = resolve(&client, ep, quality).await?;
    if state.viewer()?.1 != profile {
        return Err("expired");
    }
    Ok(source)
}

#[tauri::command]
pub fn episode_qr(episode: String) -> Result<Vec<Vec<bool>>, &'static str> {
    let id = positive(episode.strip_prefix("ep").ok_or("input")?)?;
    crate::auth::render_qr(&format!("https://www.bilibili.com/bangumi/play/ep{id}"))
}

fn official_url(episode: &str) -> Result<tauri::Url, &'static str> {
    let id = positive(episode.strip_prefix("ep").ok_or("input")?)?;
    tauri::Url::parse(&format!("https://www.bilibili.com/bangumi/play/ep{id}")).map_err(|_| "input")
}

#[tauri::command]
pub async fn official_episode(
    window: tauri::WebviewWindow,
    state: State<'_, Login>,
    episode: String,
    tv: Option<Value>,
) -> Reply {
    let url = official_url(&episode)?;
    open_official(window, state, url, episode, tv).await
}

#[tauri::command]
pub async fn official_video(
    window: tauri::WebviewWindow,
    state: State<'_, Login>,
    bvid: String,
    page: u32,
    tv: Value,
) -> Reply {
    if !crate::playback::valid_id(&bvid) || !(1..=10000).contains(&page) || !tv.is_object() {
        return Err("input");
    }
    let url = tauri::Url::parse(&format!("https://www.bilibili.com/video/{bvid}/?p={page}"))
        .map_err(|_| "input")?;
    open_official(window, state, url, bvid, Some(tv)).await
}

async fn open_official(
    window: tauri::WebviewWindow,
    state: State<'_, Login>,
    url: tauri::Url,
    episode: String,
    tv: Option<Value>,
) -> Reply {
    use tauri::{webview::NewWindowResponse, Manager, WebviewUrl, WebviewWindowBuilder};
    if window.label() != "main" {
        return Err("window");
    }
    let app = window.app_handle();
    if let Some(existing) = app.get_webview_window("official") {
        existing.destroy().map_err(|_| "window")?;
    }
    let handle = app.clone();
    let token = state.official_session()?;
    let (tx, mut rx) = tauri::async_runtime::channel(1);
    let fullscreen = tv.is_some();
    let script = if let Some(mut cfg) = tv {
        if !cfg.is_object() {
            return Err("input");
        }
        cfg["episode"] = json!(episode);
        format!("(()=>{{ {} ;mountTV({}, {}, (time,duration,next,dm)=>location.assign('https://bilicc.invalid/return?time='+time+'&duration='+duration+'&next='+next+'&dm='+dm)) }})()",include_str!(concat!(env!("OUT_DIR"),"/tv.js")),cfg,json!(include_str!("../../src/hud.css")))
    } else {
        String::new()
    };
    let builder = WebviewWindowBuilder::new(
        app,
        "official",
        WebviewUrl::External("about:blank".parse().unwrap()),
    );
    let builder = if matches!(token, Some((_, true))) {
        builder.data_directory(crate::auth::browser_dir(app)?)
    } else {
        builder.incognito(true)
    };
    let player = builder
        .visible(false)
        .title("B 站官方播放页 · Esc 返回 Bilicc")
        .maximized(!fullscreen)
        .fullscreen(fullscreen)
        .initialization_script(&script)
        .on_new_window(|_,_|NewWindowResponse::Deny)
        .on_navigation(move |url|{
            if url.as_str()=="about:blank"{return true}
            if url.host_str()==Some("bilicc.invalid")&&url.path()=="/return"{
                let mut status=json!({});
                for (key,value) in url.query_pairs(){
                    if matches!(key.as_ref(),"time"|"duration"|"next"|"dm"){
                        if let Ok(n)=value.parse::<i32>(){status[key.as_ref()]=json!(n);}
                    }
                }
                let _=tx.try_send(status);
                let app=handle.clone();
                tauri::async_runtime::spawn(async move{
                    if let Some(w)=app.get_webview_window("official"){let _=w.destroy();}
                    if let Some(w)=app.get_webview_window("main"){let _=w.set_focus();}
                });
                return false
            }
            url.scheme()=="https" && matches!(url.host_str(),Some("www.bilibili.com"|"passport.bilibili.com"|"account.bilibili.com"))
        })
        .initialization_script(r#"
          if (window.top === window) window.addEventListener('keydown',e=>{
            if (e.repeat || document.fullscreenElement || document.querySelector('[data-bilicc-tv]')) return;
            if (e.key==='Escape'||e.key==='BrowserBack'||(e.key==='Backspace'&&!e.target.closest?.('input,textarea,[contenteditable]'))){
              e.preventDefault();
              location.assign('https://bilicc.invalid/return');
            }
          },true);
        "#)
        .build().map_err(|_|"window")?;
    let (closed, mut done) = tauri::async_runtime::channel(1);
    player.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Destroyed) {
            let _ = closed.try_send(());
        }
    });
    let start = || -> Result<(), &'static str> {
        if let Some((value, true)) = token.as_ref() {
            if crate::auth::browser_session(&player)?.as_ref() != Some(value) {
                return Err("expired");
            }
        }
        if let Some((value, false)) = token.as_ref() {
            for host in ["www.bilibili.com", "api.bilibili.com"] {
                let cookie = tauri::webview::Cookie::build(("SESSDATA", value.clone()))
                    .domain(host)
                    .path("/")
                    .secure(true)
                    .http_only(true)
                    .build();
                player.set_cookie(cookie).map_err(|_| "cookie")?;
            }
        }
        if state.official_session()? != token {
            return Err("expired");
        }
        player.navigate(url).map_err(|_| "window")?;
        player.show().map_err(|_| "window")?;
        player.set_focus().map_err(|_| "window")
    };
    let result = start();
    if result.is_err() {
        let _ = player.destroy();
    }
    result?;
    if fullscreen {
        done.recv().await;
        return Ok(rx.try_recv().unwrap_or(Value::Null));
    }
    Ok(Value::Null)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn follows_use_season_ids_and_preserve_watch_progress() {
        let rows=follow_items(&json!({"total":1,"list":[{"season_id":92,"title":"test","cover":"http://i0.hdslb.com/bfs/test","progress":"看到第3集"}]})).unwrap();
        assert_eq!(rows["items"][0]["id"], "ss92");
        assert_eq!(rows["items"][0]["author"], "看到第3集");
        assert_eq!(rows["items"][0]["cover"], "https://i0.hdslb.com/bfs/test");
        assert_eq!(
            follow_items(&json!({"total":0,"list":null})).unwrap()["items"],
            json!([])
        );
        assert!(follow_items(&json!({"total":1,"list":[{}]})).is_err());
    }
    #[test]
    fn official_page_only_accepts_episode_ids() {
        assert_eq!(
            official_url("ep81").unwrap().as_str(),
            "https://www.bilibili.com/bangumi/play/ep81"
        );
        assert!(official_url("ep1?url=other").is_err());
        assert!(official_url("ss1").is_err());
    }
    #[test]
    fn distinguishes_series_and_episode_identifiers() {
        let info = json!({"season_id":42,"title":"demo","episodes":[
            {"id":7,"cid":123,"title":"1","duration":720500,"rights":{"area_limit":1}},
            {"id":8,"cid":456,"is_view_hide":true}
        ]});
        let d = parse_detail(&info, "guest").unwrap();
        assert_eq!(d["video"]["id"], "ss42");
        assert_eq!(d["pages"].as_array().unwrap().len(), 1);
        assert_eq!(d["pages"][0]["cid"], "ep7");
        assert_eq!(d["pages"][0]["duration"], 720);
        assert_ne!(d["pages"][0]["blocked"], "");
    }
    #[test]
    fn rejects_previews_and_drm_before_selecting_media() {
        let mut data = json!({"format":"mp4","quality":16,"durl":[{"url":"https://untrusted.example/a","backup_url":["https://cdn.bilivideo.com/test"]}]});
        assert_eq!(
            authorized(&data).unwrap()["url"],
            "https://cdn.bilivideo.com/test"
        );
        data["is_preview"] = json!(1);
        assert_eq!(authorized(&data), Err("preview"));
        data["is_preview"] = json!(0);
        data["is_drm"] = json!(true);
        assert_eq!(authorized(&data), Err("drm"));
    }
    #[test]
    #[ignore = "contacts the six catalogs, episode metadata only"]
    fn live_series() {
        tauri::async_runtime::block_on(async {
            let (client, profile) = Login::default().viewer().unwrap();
            for (key, _) in KINDS {
                let list = catalog(&client, key, 1).await.unwrap();
                assert!(!list.is_empty());
                let d = detail(&client, list[0]["id"].as_str().unwrap(), &profile)
                    .await
                    .unwrap();
                println!(
                    "{key}: {} posters, {} episodes",
                    list.len(),
                    d["pages"].as_array().unwrap().len()
                );
            }
        });
    }

    #[test]
    #[ignore = "requests a guest stream and checks media HEAD only"]
    fn live_episode_headers() {
        tauri::async_runtime::block_on(async {
            let (client, profile) = Login::default().viewer().unwrap();
            let d = detail(&client, "ss38597", &profile).await.unwrap();
            let stream = resolve(&client, &d["pages"][0], 64).await.unwrap();
            let r = client
                .head(stream["url"].as_str().unwrap())
                .send()
                .await
                .map_err(|e| e.without_url())
                .unwrap();
            assert!(r.status().is_success(), "media HEAD {}", r.status());
            assert_eq!(r.headers()["accept-ranges"], "bytes");
        });
    }
}

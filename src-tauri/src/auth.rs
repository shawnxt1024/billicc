// The official login page owns the QR flow. Native API clients only receive the verified session.
use qrcode::{Color, QrCode};
use reqwest::{
    cookie::{CookieStore, Jar},
    Client,
};
use std::sync::Arc;
pub(crate) const NAV: &str = "https://api.bilibili.com/x/web-interface/nav";
use serde_json::Value;
use std::{
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::State;

type Reply<T> = Result<T, &'static str>;

struct Attempt {
    id: String,
    client: Client,
    jar: Arc<Jar>,
    browser: bool,
    created: Instant,
    verified: bool,
    mid: u64,
}

#[derive(Default)]
pub struct Login(Mutex<Option<Attempt>>);

pub(crate) async fn data(request: reqwest::RequestBuilder) -> Reply<Value> {
    let mut body = response_body(request).await?;
    Ok(body["data"].take())
}

pub(crate) async fn response_body(request: reqwest::RequestBuilder) -> Reply<Value> {
    let response = request.send().await.map_err(|_err| {
        #[cfg(test)]
        eprintln!("{:?}", _err.without_url());
        "network"
    })?;
    if matches!(response.status().as_u16(), 412 | 429) {
        return Err("limited");
    }
    if !response.status().is_success() {
        return Err("http");
    }
    let body: Value = response.json().await.map_err(|_| "format")?;
    if body["code"] == 62013 {
        return Err("no_more");
    }
    if body["code"] == -101 {
        return Err("expired");
    }
    if body["code"] != 0 {
        return Err("platform");
    }
    Ok(body)
}

fn client() -> Reply<Client> {
    with_jar(Arc::default())
}

fn with_jar(jar: Arc<Jar>) -> Reply<Client> {
    Client::builder()
        .user_agent(concat!("Bilicc/", env!("CARGO_PKG_VERSION")))
        .https_only(true)
        .cookie_provider(jar)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|_| "client")
}

use tauri::{webview::NewWindowResponse, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const LOGIN_PAGE: &str =
    "https://passport.bilibili.com/login?gourl=https%3A%2F%2Fwww.bilibili.com%2F";

pub(crate) fn browser_dir(app: &tauri::AppHandle) -> Reply<std::path::PathBuf> {
    #[cfg(debug_assertions)]
    if let Some(dir) = std::env::var_os("BILICC_DEBUG_DATA_DIR") {
        return Ok(std::path::PathBuf::from(dir).join("official-webview"));
    }
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|_| "storage")?
        .join("official-webview"))
}

fn official_origin(url: &tauri::Url) -> bool {
    url.scheme() == "https"
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && matches!(
            url.host_str(),
            Some("passport.bilibili.com" | "www.bilibili.com" | "account.bilibili.com")
        )
}

fn login_label(id: &str) -> Reply<String> {
    if id.len() != 36 || !id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-') {
        return Err("input");
    }
    Ok(format!("signin-{id}"))
}

// Only Bilicc's own official WebView2 profile participates in login.
pub(crate) fn browser_session(view: &WebviewWindow) -> Reply<Option<String>> {
    let cookies = view
        .cookies_for_url(NAV.parse().unwrap())
        .map_err(|_| "cookie")?;
    Ok(cookies
        .iter()
        .find(|c| c.name() == "SESSDATA" && !c.value().is_empty())
        .map(|c| c.value().to_owned()))
}

fn clear_profile(view: &WebviewWindow) -> Reply<()> {
    for c in view.cookies().map_err(|_| "storage")? {
        view.delete_cookie(c).map_err(|_| "storage")?;
    }
    view.clear_all_browsing_data().map_err(|_| "storage")?;
    if browser_session(view)?.is_some() {
        return Err("storage");
    }
    Ok(())
}

#[tauri::command]
pub async fn start(window: WebviewWindow, id: String, state: State<'_, Login>) -> Reply<()> {
    if window.label() != "main" {
        return Err("window");
    }
    let app = window.app_handle();
    let label = login_label(&id)?;
    let jar = Arc::new(Jar::default());
    let client = with_jar(jar.clone())?;
    {
        let mut guard = state.0.lock().unwrap();
        if guard.as_ref().is_some_and(|a| a.verified) {
            return Err("busy");
        }
        *guard = Some(Attempt {
            id: id.clone(),
            client,
            jar,
            browser: true,
            created: Instant::now(),
            verified: false,
            mid: 0,
        });
    }
    let handle = app.clone();
    let target = label.clone();
    let view=WebviewWindowBuilder::new(app,&label,WebviewUrl::External("about:blank".parse().unwrap()))
        .data_directory(browser_dir(app)?)
        .title("Bilicc · B 站网页登录 · 确认后保存登录 · Esc 返回")
        .visible(false).maximized(true)
        .on_new_window(|_,_|NewWindowResponse::Deny)
        .on_navigation(move |url|{
            if url.as_str()=="https://bilicc.invalid/cancel" {
                let app=handle.clone();
                let target=target.clone();
                tauri::async_runtime::spawn(async move{
                    if let Some(w)=app.get_webview_window(&target){let _=w.destroy();}
                });
                return false;
            }
            url.as_str()=="about:blank"||official_origin(url)
        })
        .initialization_script(r#"if(window.top===window)window.addEventListener('keydown',e=>{
            if(e.key==='Escape'||e.key==='BrowserBack'){e.preventDefault();location.assign('https://bilicc.invalid/cancel')}
        },true)"#)
        .build().map_err(|_|"window")?;
    let show = || -> Reply<()> {
        if !state.current(&id)? {
            return Err("cancelled");
        }
        // A cancelled or expired account must not silently sign in on the next attempt.
        if browser_session(&view)?.is_some() {
            clear_profile(&view)?
        }
        view.navigate(LOGIN_PAGE.parse().unwrap())
            .map_err(|_| "window")?;
        view.show().map_err(|_| "window")?;
        view.set_focus().map_err(|_| "window")
    };
    let result = show();
    if result.is_err() {
        let _ = view.destroy();
    }
    result
}

pub(crate) fn render_qr(url: &str) -> Reply<Vec<Vec<bool>>> {
    let qr = QrCode::new(url.as_bytes()).map_err(|_| "qr")?;
    Ok((0..qr.width())
        .map(|y| (0..qr.width()).map(|x| qr[(x, y)] == Color::Dark).collect())
        .collect())
}

#[tauri::command]
pub async fn poll(
    window: WebviewWindow,
    id: String,
    state: State<'_, Login>,
) -> Reply<(i64, Option<String>)> {
    if window.label() != "main" {
        return Err("window");
    }
    let Some(view) = window.app_handle().get_webview_window(&login_label(&id)?) else {
        return Ok((1, None));
    };
    if !state.current(&id)? {
        let _ = view.destroy();
        return Ok((86038, None));
    }
    let Some(token) = browser_session(&view)? else {
        return Ok((86101, None));
    };
    let client = {
        let guard = state.0.lock().unwrap();
        let attempt = guard
            .as_ref()
            .filter(|a| a.id == id && !a.verified)
            .ok_or("cancelled")?;
        attempt.jar.add_cookie_str(
            &format!("SESSDATA={token}; Secure; Path=/; HttpOnly"),
            &NAV.parse().unwrap(),
        );
        attempt.client.clone()
    };
    let user = data(client.get(NAV)).await?;
    if window
        .app_handle()
        .get_webview_window(view.label())
        .is_none()
    {
        return Ok((1, None));
    }
    if browser_session(&view)?.as_deref() != Some(&token) {
        return Ok((86101, None));
    }
    let result = state.finish(&id, &user);
    let _ = view.destroy();
    let _ = window.set_focus();
    result
}

impl Login {
    fn current(&self, id: &str) -> Reply<bool> {
        let guard = self.0.lock().unwrap();
        let a = guard
            .as_ref()
            .filter(|a| a.id == id && !a.verified)
            .ok_or("cancelled")?;
        Ok(a.created.elapsed().as_secs() < 600)
    }

    fn finish(&self, id: &str, user: &Value) -> Reply<(i64, Option<String>)> {
        let name = identity(user)?;
        let mut guard = self.0.lock().unwrap();
        let a = guard
            .as_mut()
            .filter(|a| a.id == id && !a.verified)
            .ok_or("cancelled")?;
        if a.created.elapsed().as_secs() >= 600 {
            return Ok((86038, None));
        }
        a.mid = user["mid"].as_u64().ok_or("identity")?;
        a.verified = true;

        Ok((0, Some(name)))
    }
}

pub(crate) fn identity(user: &Value) -> Reply<String> {
    if user["isLogin"] != true || user["mid"].as_u64().unwrap_or(0) == 0 {
        return Err("identity");
    }
    user["uname"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .ok_or("identity")
}

#[tauri::command]
pub async fn cancel(window: WebviewWindow, id: String, state: State<'_, Login>) -> Reply<()> {
    if window.label() != "main" {
        return Err("window");
    }
    {
        let mut guard = state.0.lock().unwrap();
        if guard.as_ref().is_some_and(|a| a.id == id) {
            *guard = None;
        }
    }
    if let Ok(label) = login_label(&id) {
        if let Some(view) = window.app_handle().get_webview_window(&label) {
            let _ = view.destroy();
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn login_only_allows_official_https_origins() {
        assert!(official_origin(&LOGIN_PAGE.parse().unwrap()));
        for url in [
            "http://passport.bilibili.com/",
            "https://passport.bilibili.com.evil.test/",
            "https://www.bilibili.com:444/",
            "https://bad@www.bilibili.com/",
        ] {
            assert!(!official_origin(&url.parse().unwrap()));
        }
        assert!(login_label("../main").is_err());
    }
    #[test]
    fn requires_confirmed_identity() {
        assert_eq!(
            identity(&json!({"isLogin":true,"uname":"tester","mid":1})).unwrap(),
            "tester"
        );
        for user in [
            json!({"isLogin":false,"uname":"tester","mid":1}),
            json!({"isLogin":true}),
            json!({"isLogin":true,"mid":1,"uname":" "}),
        ] {
            assert_eq!(identity(&user), Err("identity"));
        }
    }

    #[test]
    fn late_identity_cannot_restore_session() {
        let login = Login::default();
        let user = json!({"isLogin":true,"mid":1,"uname":"tester"});
        assert_eq!(login.finish("old", &user), Err("cancelled"));
        *login.0.lock().unwrap() = Some(Attempt {
            id: "new".into(),
            client: client().unwrap(),
            jar: Arc::default(),
            browser: true,
            created: Instant::now(),
            verified: false,
            mid: 0,
        });
        assert_eq!(login.finish("old", &user), Err("cancelled"));
        assert_eq!(login.finish("new", &user), Ok((0, Some("tester".into()))));
        assert_eq!(login.finish("new", &user), Err("cancelled"));
    }

    #[test]
    fn prior_sessions_remain_usable() {
        assert_eq!(saved_session("old"), (false, "old"));
        assert_eq!(saved_session("webv1:new"), (true, "new"));
    }
}

fn saved_session(value: &str) -> (bool, &str) {
    value
        .strip_prefix("webv1:")
        .map(|token| (true, token))
        .unwrap_or((false, value))
}

#[tauri::command]
pub fn remember(app: tauri::AppHandle, state: State<'_, Login>) -> Reply<()> {
    let guard = state.0.lock().unwrap();
    let a = guard.as_ref().filter(|a| a.verified).ok_or("cancelled")?;
    let token = session_token(a)?;
    crate::vault::save(
        &app,
        if a.browser {
            format!("webv1:{token}")
        } else {
            token
        },
    )
}

fn session_token(a: &Attempt) -> Reply<String> {
    let cookies = a.jar.cookies(&NAV.parse().unwrap()).ok_or("cookie")?;
    let token = cookies
        .to_str()
        .map_err(|_| "cookie")?
        .split(';')
        .find_map(|s| s.trim().strip_prefix("SESSDATA="))
        .filter(|s| !s.is_empty())
        .ok_or("cookie")?;
    Ok(token.to_owned())
}

impl Login {
    pub(crate) fn uses_web_login(&self) -> bool {
        self.0
            .lock()
            .unwrap()
            .as_ref()
            .is_some_and(|a| a.verified && a.browser)
    }

    pub(crate) fn official_session(&self) -> Reply<Option<(String, bool)>> {
        let guard = self.0.lock().unwrap();
        guard
            .as_ref()
            .filter(|a| a.verified)
            .map(|a| session_token(a).map(|token| (token, a.browser)))
            .transpose()
    }
}

#[tauri::command]
pub async fn logout(app: tauri::AppHandle, state: State<'_, Login>) -> Reply<()> {
    let mut guard = state.0.lock().unwrap();
    *guard = None;
    drop(guard);
    use tauri::Manager;
    let cleared = crate::vault::clear(&app);
    if let Some(player) = app.get_webview_window("official") {
        player.destroy().map_err(|_| "window")?;
    }
    let dir = browser_dir(&app)?;
    if dir.exists() {
        let view = WebviewWindowBuilder::new(
            &app,
            "session-cleanup",
            WebviewUrl::External("about:blank".parse().unwrap()),
        )
        .data_directory(dir)
        .visible(false)
        .build()
        .map_err(|_| "window")?;
        let result = clear_profile(&view);
        let _ = view.destroy();
        result?;
    }
    cleared
}

#[tauri::command]
pub async fn restore(app: tauri::AppHandle, state: State<'_, Login>) -> Reply<Option<String>> {
    let Some(saved) = crate::vault::load(&app)? else {
        return Ok(None);
    };
    let (browser, token) = saved_session(&saved);
    let jar = Arc::new(Jar::default());
    jar.add_cookie_str(
        &format!("SESSDATA={token}; Secure; Path=/; HttpOnly"),
        &NAV.parse().unwrap(),
    );
    let client = with_jar(jar.clone())?;
    let user = data(client.get(NAV)).await;
    let mut guard = state.0.lock().unwrap();
    if guard.is_some() || crate::vault::load(&app)?.as_ref() != Some(&saved) {
        return Err("cancelled");
    }
    let user = match user {
        Err("expired") => {
            crate::vault::clear(&app)?;
            return Err("expired");
        }
        other => other?,
    };
    let name = identity(&user)?;
    *guard = Some(Attempt {
        id: "restored".into(),
        client,
        jar,
        browser,
        created: Instant::now(),
        verified: true,
        mid: user["mid"].as_u64().unwrap(),
    });
    Ok(Some(name))
}

pub(crate) fn video_cover(value: &Value) -> Option<String> {
    let mut pic = value
        .as_str()
        .unwrap_or("")
        .replacen("http://", "https://", 1);
    if pic.starts_with("//") {
        pic.insert_str(0, "https:")
    }
    (0..=2)
        .any(|i| pic.starts_with(&format!("https://i{i}.hdslb.com/bfs/")))
        .then(|| format!("{pic}@480w_270h_1c.webp"))
}

pub(crate) fn videos(data: &Value) -> Reply<Vec<Value>> {
    let list = data["list"].as_array().ok_or("format")?;
    Ok(list
        .iter()
        .filter_map(|v| {
            let id = v["bvid"].as_str()?;
            let title = v["title"].as_str()?.trim();
            if !id.starts_with("BV") || title.is_empty() {
                return None;
            }
            let cover = video_cover(&v["pic"]);
            Some(serde_json::json!({
                "id":id,"title":title,"cover":cover,
                "author":v["owner"]["name"].as_str().unwrap_or("-"),
                "seconds":v["duration"].as_u64().unwrap_or(0),
                "views":v["stat"]["view"].as_u64().unwrap_or(0),
                "description":v["desc"].as_str().unwrap_or("")
            }))
        })
        .collect())
}
#[tauri::command]
pub async fn popular(page: u32) -> Reply<Vec<Value>> {
    if !(1..=100).contains(&page) {
        return Err("page");
    }
    let result = data(
        client()?
            .get("https://api.bilibili.com/x/web-interface/popular")
            .query(&[("pn", page), ("ps", 8)]),
    )
    .await?;
    videos(&result)
}

#[test]
fn filters_untrusted_covers() {
    let list=videos(&serde_json::json!({"list":[{},{"bvid":"BV123","title":"Test","pic":"https://i0.hdslb.com.example.com/bfs/a"}]})).unwrap();
    assert_eq!(list.len(), 1);
    assert!(list[0]["cover"].is_null());
}
#[test]
#[ignore = "contacts Bilibili"]
fn live_popular() {
    tauri::async_runtime::block_on(async {
        let list = popular(1).await.unwrap();
        assert!(!list.is_empty());
        let cover = list[0]["cover"].as_str().unwrap();
        let response = client().unwrap().get(cover).send().await.unwrap();
        assert!(response.status().is_success());
        assert!(response.headers()["content-type"]
            .to_str()
            .unwrap()
            .starts_with("image/"));
    });
}

impl Login {
    pub(crate) fn viewer(&self) -> Reply<(Client, String)> {
        let guard = self.0.lock().unwrap();
        match guard.as_ref().filter(|a| a.verified) {
            Some(a) => Ok((a.client.clone(), format!("user-{}", a.mid))),
            None => Ok((client()?, "guest".to_owned())),
        }
    }
}

#[tauri::command]
pub fn profile(state: State<'_, Login>) -> Reply<String> {
    Ok(state.viewer()?.1)
}

fn results(body: &Value) -> Reply<Value> {
    let mut items = Vec::new();
    for v in body["result"].as_array().ok_or("format")? {
        let Some(id) = v["bvid"].as_str().filter(|id| id.starts_with("BV")) else {
            continue;
        };
        let Some(raw) = v["title"].as_str() else {
            continue;
        };
        let title = raw
            .replace("<em class=\"keyword\">", "")
            .replace("<em class='keyword'>", "")
            .replace("</em>", "")
            .replace("&quot;", "\"")
            .replace("&amp;", "&");
        let mut pic = v["pic"]
            .as_str()
            .unwrap_or("")
            .replacen("http://", "https://", 1);
        if pic.starts_with("//") {
            pic.insert_str(0, "https:")
        }
        let cover = (0..=2)
            .any(|i| pic.starts_with(&format!("https://i{i}.hdslb.com/bfs/")))
            .then(|| format!("{pic}@480w_270h_1c.webp"));
        let seconds = v["duration"]
            .as_str()
            .unwrap_or("")
            .split(':')
            .try_fold(0u64, |total, s| {
                total.checked_mul(60)?.checked_add(s.parse().ok()?)
            })
            .unwrap_or(0);
        items.push(serde_json::json!({"id":id,"title":title,"cover":cover,"author":v["author"].as_str().unwrap_or("-"),"seconds":seconds,"views":v["play"].as_u64().unwrap_or(0),"description":v["description"].as_str().unwrap_or("")}));
    }
    Ok(serde_json::json!({"items":items,"pages":body["numPages"].as_u64().unwrap_or(1).min(50)}))
}

fn suggestion_terms(body: &Value, hot: bool) -> Reply<Vec<String>> {
    let (rows, key) = if hot {
        (&body["data"]["trending"]["list"], "keyword")
    } else {
        (&body["result"]["tag"], "value")
    };
    let mut words = Vec::new();
    if rows.is_null() {
        return Ok(words);
    }
    for row in rows.as_array().ok_or("format")? {
        if let Some(word) = row[key].as_str().map(str::trim) {
            if !word.is_empty()
                && word.chars().count() <= 64
                && !word.chars().any(char::is_control)
                && !words.iter().any(|w| w == word)
            {
                words.push(word.to_owned());
                if words.len() == 12 {
                    break;
                }
            }
        }
    }
    Ok(words)
}

#[tauri::command]
pub async fn search_suggestions(term: String) -> Reply<Vec<String>> {
    let term = term.trim();
    if term.chars().count() > 64 || term.chars().any(char::is_control) {
        return Err("input");
    }
    // Public suggestions never need the viewer's session.
    let client = client()?;
    let request = if term.is_empty() {
        client
            .get("https://api.bilibili.com/x/web-interface/search/square")
            .query(&[("limit", "12")])
    } else {
        client
            .get("https://s.search.bilibili.com/main/suggest")
            .query(&[
                ("func", "suggest"),
                ("suggest_type", "accurate"),
                ("sub_type", "tag"),
                ("main_ver", "v1"),
                ("term", term),
            ])
    };
    let body = response_body(request.timeout(Duration::from_secs(3))).await?;
    suggestion_terms(&body, term.is_empty())
}

#[test]
fn suggestions_keep_plain_terms_and_drop_duplicates() {
    let body = serde_json::json!({"result":{"tag":[{"value":" 鬼灭之刃 "},{"value":"鬼灭之刃"},{"name":"ignore"},{"value":""}]},"data":{"trending":{"list":[{"keyword":"音乐"}]}}});
    assert_eq!(suggestion_terms(&body, false).unwrap(), ["鬼灭之刃"]);
    assert_eq!(suggestion_terms(&body, true).unwrap(), ["音乐"]);
}

#[test]
#[ignore = "contacts Bilibili"]
fn public_suggestions_and_trending() {
    for term in ["", "gmzr"] {
        assert!(
            !tauri::async_runtime::block_on(search_suggestions(term.into()))
                .unwrap()
                .is_empty()
        );
    }
}

#[tauri::command]
pub async fn search(keyword: String, page: u32, state: State<'_, Login>) -> Reply<Value> {
    let term = keyword.trim();
    if term.is_empty() || term.chars().count() > 64 || !(1..=50).contains(&page) {
        return Err("input");
    }
    search_page(state.viewer()?.0, term, page).await
}

async fn search_page(client: Client, term: &str, page: u32) -> Reply<Value> {
    let body = data(
        client
            .get("https://api.bilibili.com/x/web-interface/search/type")
            .query(&[
                ("search_type", "video"),
                ("keyword", term),
                ("page", &page.to_string()),
            ]),
    )
    .await?;
    results(&body)
}

#[test]
fn normalizes_search_cards() {
    let data = serde_json::json!({"numPages":3,"result":[{"title":"ad"},{"bvid":"BV1","title":"<em class=\"keyword\">test</em>","pic":"//i0.hdslb.com/bfs/a.jpg","duration":"1:02:03"}]});
    let value = results(&data).unwrap();
    assert_eq!(value["items"][0]["title"], "test");
    assert_eq!(value["items"][0]["seconds"], 3723);
    assert_eq!(
        value["items"][0]["cover"],
        "https://i0.hdslb.com/bfs/a.jpg@480w_270h_1c.webp"
    );
    assert_eq!(value["pages"], 3);
}

#[test]
#[ignore = "contacts Bilibili"]
fn live_search() {
    tauri::async_runtime::block_on(async {
        let result = search_page(client().unwrap(), "音乐", 1).await.unwrap();
        assert!(!result["items"].as_array().unwrap().is_empty());
    });
}

#[tauri::command]
pub fn search_qr(keyword: String) -> Reply<Vec<Vec<bool>>> {
    let term = keyword.trim();
    if term.is_empty() || term.chars().count() > 64 {
        return Err("input");
    }
    let mut url = reqwest::Url::parse("https://search.bilibili.com/video").unwrap();
    url.query_pairs_mut().append_pair("keyword", term);
    render_qr(url.as_str())
}

#[test]
fn search_code_requires_a_keyword() {
    assert!(search_qr(" ".into()).is_err());
    assert!(search_qr("音乐 & live".into()).unwrap().len() >= 21);
}

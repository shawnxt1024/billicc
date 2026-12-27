// Experimental Web flow. Each attempt has an isolated, memory-only cookie jar.
use qrcode::{Color, QrCode};
use reqwest::{
    cookie::{CookieStore, Jar},
    Client,
};
use std::sync::Arc;
const NAV: &str = "https://api.bilibili.com/x/web-interface/nav";
use serde_json::Value;
use std::{
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::State;

const BASE: &str = "https://passport.bilibili.com/x/passport-login/web/qrcode";
type Reply<T> = Result<T, &'static str>;

struct Attempt {
    id: String,
    client: Client,
    jar: Arc<Jar>,
    key: String,
    created: Instant,
    verified: bool,
    mid: u64,
}

#[derive(Default)]
pub struct Login(Mutex<Option<Attempt>>);

pub(crate) async fn data(request: reqwest::RequestBuilder) -> Reply<Value> {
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
    Ok(body["data"].clone())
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

#[tauri::command]
pub async fn start(id: String, state: State<'_, Login>) -> Reply<Vec<Vec<bool>>> {
    let jar = Arc::new(Jar::default());
    let client = with_jar(jar.clone())?;
    *state.0.lock().unwrap() = Some(Attempt {
        id: id.clone(),
        client: client.clone(),
        jar,
        key: String::new(),
        created: Instant::now(),
        verified: false,
        mid: 0,
    });
    let result = data(client.get(format!("{BASE}/generate"))).await?;
    let qr = make_qr(&result)?;
    let mut guard = state.0.lock().unwrap();
    let attempt = guard.as_mut().filter(|a| a.id == id).ok_or("cancelled")?;
    attempt.key = result["qrcode_key"].as_str().ok_or("format")?.to_owned();
    Ok(qr)
}

fn make_qr(result: &Value) -> Reply<Vec<Vec<bool>>> {
    let url = result["url"].as_str().ok_or("format")?;
    if !url.starts_with("https://passport.bilibili.com/")
        && !url.starts_with("https://account.bilibili.com/h5/account-h5/auth/scan-web?")
    {
        return Err("url");
    }
    if result["qrcode_key"]
        .as_str()
        .unwrap_or("")
        .trim()
        .is_empty()
    {
        return Err("format");
    }
    render_qr(url)
}

fn render_qr(url: &str) -> Reply<Vec<Vec<bool>>> {
    let qr = QrCode::new(url.as_bytes()).map_err(|_| "qr")?;
    Ok((0..qr.width())
        .map(|y| (0..qr.width()).map(|x| qr[(x, y)] == Color::Dark).collect())
        .collect())
}

#[tauri::command]
pub async fn poll(id: String, state: State<'_, Login>) -> Reply<(i64, Option<String>)> {
    let (client, key) = {
        let guard = state.0.lock().unwrap();
        let a = guard
            .as_ref()
            .filter(|a| a.id == id && !a.verified && !a.key.is_empty())
            .ok_or("cancelled")?;
        if a.created.elapsed().as_secs() >= 180 {
            return Ok((86038, None));
        }
        (a.client.clone(), a.key.clone())
    };
    let result = data(
        client
            .get(format!("{BASE}/poll"))
            .query(&[("qrcode_key", key)]),
    )
    .await?;
    let code = result["code"].as_i64().ok_or("format")?;
    if !state.current(&id)? {
        return Ok((86038, None));
    }
    if code != 0 {
        return Ok((code, None));
    }
    let user = data(client.get(NAV)).await?;
    state.finish(&id, &user)
}

impl Login {
    fn current(&self, id: &str) -> Reply<bool> {
        let guard = self.0.lock().unwrap();
        let a = guard
            .as_ref()
            .filter(|a| a.id == id && !a.verified)
            .ok_or("cancelled")?;
        Ok(a.created.elapsed().as_secs() < 180)
    }

    fn finish(&self, id: &str, user: &Value) -> Reply<(i64, Option<String>)> {
        let name = identity(user)?;
        let mut guard = self.0.lock().unwrap();
        let a = guard
            .as_mut()
            .filter(|a| a.id == id && !a.verified)
            .ok_or("cancelled")?;
        if a.created.elapsed().as_secs() >= 180 {
            return Ok((86038, None));
        }
        a.mid = user["mid"].as_u64().ok_or("identity")?;
        a.verified = true;
        a.key.clear();
        Ok((0, Some(name)))
    }
}

fn identity(user: &Value) -> Reply<String> {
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
pub fn cancel(id: String, state: State<'_, Login>) {
    let mut guard = state.0.lock().unwrap();
    if guard.as_ref().is_some_and(|a| a.id == id) {
        *guard = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn rejects_untrusted_urls_and_missing_key() {
        for url in [
            "https://account.bilibili.com.evil.test/",
            "https://account.bilibili.com/other",
            "http://passport.bilibili.com/",
        ] {
            assert_eq!(make_qr(&json!({"url":url,"qrcode_key":"test"})), Err("url"));
        }
        assert_eq!(
            make_qr(&json!({"url":"https://passport.bilibili.com/"})),
            Err("format")
        );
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
            key: "test".into(),
            created: Instant::now(),
            verified: false,
            mid: 0,
        });
        assert_eq!(login.finish("old", &user), Err("cancelled"));
        assert_eq!(login.finish("new", &user), Ok((0, Some("tester".into()))));
        assert_eq!(login.finish("new", &user), Err("cancelled"));
    }

    #[test]
    #[ignore = "contacts Bilibili"]
    fn live_qr() {
        tauri::async_runtime::block_on(async {
            let client = client().unwrap();
            let result = data(client.get(format!("{BASE}/generate"))).await.unwrap();
            make_qr(&result).unwrap();
            let result = data(
                client
                    .get(format!("{BASE}/poll"))
                    .query(&[("qrcode_key", result["qrcode_key"].as_str().unwrap())]),
            )
            .await
            .unwrap();
            assert_eq!(result["code"], 86101);
        });
    }

    #[test]
    fn accepts_current_account_qr() {
        let matrix = make_qr(&json!({"url":"https://account.bilibili.com/h5/account-h5/auth/scan-web?test=1","qrcode_key":"test"})).unwrap();
        assert!(matrix.len() >= 21 && matrix.iter().all(|row| row.len() == matrix.len()));
    }
}

#[tauri::command]
pub fn remember(app: tauri::AppHandle, state: State<'_, Login>) -> Reply<()> {
    let guard = state.0.lock().unwrap();
    let a = guard.as_ref().filter(|a| a.verified).ok_or("cancelled")?;
    let cookies = a.jar.cookies(&NAV.parse().unwrap()).ok_or("cookie")?;
    let token = cookies
        .to_str()
        .map_err(|_| "cookie")?
        .split(';')
        .find_map(|s| s.trim().strip_prefix("SESSDATA="))
        .filter(|s| !s.is_empty())
        .ok_or("cookie")?;
    crate::vault::save(&app, token.to_owned())
}

#[tauri::command]
pub fn logout(app: tauri::AppHandle, state: State<'_, Login>) -> Reply<()> {
    let mut guard = state.0.lock().unwrap();
    *guard = None;
    crate::vault::clear(&app)
}

#[tauri::command]
pub async fn restore(app: tauri::AppHandle, state: State<'_, Login>) -> Reply<Option<String>> {
    let Some(token) = crate::vault::load(&app)? else {
        return Ok(None);
    };
    let jar = Arc::new(Jar::default());
    jar.add_cookie_str(
        &format!("SESSDATA={token}; Secure; Path=/; HttpOnly"),
        &NAV.parse().unwrap(),
    );
    let client = with_jar(jar.clone())?;
    let user = data(client.get(NAV)).await;
    let mut guard = state.0.lock().unwrap();
    if guard.is_some() || crate::vault::load(&app)?.as_ref() != Some(&token) {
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
        key: String::new(),
        created: Instant::now(),
        verified: true,
        mid: user["mid"].as_u64().unwrap(),
    });
    Ok(Some(name))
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

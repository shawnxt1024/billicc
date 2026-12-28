use crate::auth::{data, identity, Login, NAV};
use serde_json::{json, Value};
use tauri::State;

fn profile_fields(user: &Value, stats: &Value, web: bool) -> Result<Value, &'static str> {
    let name = identity(user)?;
    let level = &user["level_info"];
    let vip = &user["vip"];
    let active = user["vipStatus"]
        .as_u64()
        .or_else(|| vip["status"].as_u64());
    let kind = user["vipType"].as_u64().or_else(|| vip["type"].as_u64());
    let member = match (active, kind) {
        (Some(1), Some(2)) => "年度大会员",
        (Some(1), _) => "大会员",
        (Some(0), _) => "未开通大会员",
        _ => "会员状态未知",
    };
    let avatar = user["face"]
        .as_str()
        .map(|s| s.replacen("http://", "https://", 1))
        .filter(|url| (0..=2).any(|i| url.starts_with(&format!("https://i{i}.hdslb.com/bfs/"))));
    let due = vip["due_date"]
        .as_u64()
        .or_else(|| user["vipDueDate"].as_u64())
        .filter(|n| active == Some(1) && *n > 0);
    Ok(json!({
        "name":name,"uid":user["mid"].as_u64().unwrap().to_string(),"avatar":avatar,
        "member":member,"due":due,"level":level["current_level"].as_u64(),
        "exp":level["current_exp"].as_u64(),"next":level["next_exp"].as_u64(),
        "coins":user["money"].as_f64(),"following":stats["following"].as_u64(),
        "followers":stats["follower"].as_u64(),"web":web
    }))
}

#[tauri::command]
pub async fn account_info(
    window: tauri::WebviewWindow,
    state: State<'_, Login>,
) -> Result<Value, &'static str> {
    if window.label() != "main" {
        return Err("window");
    }
    let (client, profile) = state.viewer()?;
    if profile == "guest" {
        return Err("expired");
    }
    let user = data(client.get(NAV)).await?;
    if user["mid"]
        .as_u64()
        .map(|id| format!("user-{id}"))
        .as_deref()
        != Some(profile.as_str())
    {
        return Err("expired");
    }
    let stats = data(
        client
            .get("https://api.bilibili.com/x/web-interface/nav/stat")
            .timeout(std::time::Duration::from_secs(3)),
    )
    .await
    .unwrap_or(Value::Null);
    if state.viewer()?.1 != profile {
        return Err("expired");
    }
    profile_fields(&user, &stats, state.uses_web_login())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exposes_only_display_fields_for_a_verified_user() {
        let mut input = json!({"isLogin":true,"mid":7,"uname":"test","face":"https://bad.example/avatar",
            "vipStatus":0,"vipType":2,"vip":{"due_date":10},"level_info":{"current_level":6,"next_exp":"--"},
            "email":"private","money":0});
        let card = profile_fields(&input, &Value::Null, true).unwrap();
        assert!(card.get("email").is_none());
        assert_eq!(card["member"], "未开通大会员");
        assert_eq!(card["coins"].as_f64(), Some(0.0));
        for key in ["avatar", "followers", "next", "due"] {
            assert!(card[key].is_null())
        }
        input["isLogin"] = json!(false);
        assert!(profile_fields(&input, &Value::Null, true).is_err());
    }
}

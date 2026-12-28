#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#[cfg(feature = "web-login")]
mod account;
#[cfg(feature = "web-login")]
mod auth;
#[cfg(feature = "web-login")]
mod category;
#[cfg(feature = "web-login")]
mod danmaku;
#[cfg(feature = "web-login")]
mod personal;
#[cfg(feature = "web-login")]
mod playback;
#[cfg(feature = "web-login")]
mod series;
#[cfg(feature = "web-login")]
mod vault;

#[tauri::command]
fn quit(window: tauri::Window) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

#[tauri::command]
fn web_enabled() -> bool {
    cfg!(feature = "web-login")
}

#[cfg(feature = "web-login")]
#[tauri::command]
fn login_on_launch() -> bool {
    std::env::args_os().skip(1).any(|arg| arg == "--login")
}

fn main() {
    let app = tauri::Builder::default();
    #[cfg(feature = "web-login")]
    let app = app
        .manage(auth::Login::default())
        .invoke_handler(tauri::generate_handler![
            quit,
            web_enabled,
            login_on_launch,
            auth::start,
            auth::poll,
            auth::cancel,
            auth::remember,
            auth::restore,
            auth::logout,
            auth::popular,
            category::category,
            danmaku::danmaku,
            series::seasons,
            series::season_follows,
            series::season,
            series::episode_qr,
            series::official_episode,
            series::official_video,
            series::episode_stream,
            personal::personal,
            auth::search,
            auth::search_suggestions,
            auth::search_qr,
            auth::profile,
            account::account_info,
            playback::parts,
            playback::stream
        ]);
    #[cfg(not(feature = "web-login"))]
    let app = app.invoke_handler(tauri::generate_handler![quit, web_enabled]);
    let context = tauri::generate_context!();
    #[cfg(all(windows, debug_assertions))]
    let (app, context) = if let Some(dir) = std::env::var_os("BILICC_DEBUG_DATA_DIR") {
        let mut context = context;
        let window = context.config_mut().app.windows.remove(0);
        let app = app.setup(move |app| {
            tauri::WebviewWindowBuilder::from_config(app, &window)?
                .data_directory(dir.into())
                .build()?;
            Ok(())
        });
        (app, context)
    } else {
        (app, context)
    };
    app.run(context).expect("Bilicc startup failed");
}

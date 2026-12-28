fn main() {
    if std::env::var_os("CARGO_FEATURE_WEB_LOGIN").is_some() {
        println!("cargo:rerun-if-changed=../src");
        println!("cargo:rerun-if-changed=../scripts/tv.cjs");
        println!("cargo:rerun-if-changed=../package-lock.json");
        let out = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
        let status = std::process::Command::new("node")
            .arg("../scripts/tv.cjs")
            .arg(out.join("tv.js"))
            .status()
            .expect("Node.js is required to build the series player");
        assert!(status.success(), "Failed to bundle the series player");
    }
    tauri_build::build()
}

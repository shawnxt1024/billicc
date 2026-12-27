use std::{
    fs,
    path::PathBuf,
    ptr::{null, null_mut},
};
use tauri::Manager;
use windows_sys::Win32::{Foundation::LocalFree, Security::Cryptography::*};

fn path(app: &tauri::AppHandle) -> Result<PathBuf, &'static str> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|_| "storage")?
        .join("session.dpapi"))
}

fn transform(mut bytes: Vec<u8>, protect: bool) -> Result<Vec<u8>, &'static str> {
    if bytes.is_empty() || bytes.len() > 65536 {
        return Err("storage");
    }
    let input = CRYPT_INTEGER_BLOB {
        cbData: bytes.len() as u32,
        pbData: bytes.as_mut_ptr(),
    };
    let mut out = CRYPT_INTEGER_BLOB::default();
    // Input stays alive for the call. DPAPI owns the returned buffer until LocalFree.
    unsafe {
        let ok = if protect {
            CryptProtectData(
                &input,
                null(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        } else {
            CryptUnprotectData(
                &input,
                null_mut(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        };
        if ok == 0 {
            #[cfg(test)]
            eprintln!("{}", std::io::Error::last_os_error());
            return Err("storage");
        }
        if out.pbData.is_null() {
            return Err("storage");
        }
        let result = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
        LocalFree(out.pbData.cast());
        Ok(result)
    }
}

pub fn save(app: &tauri::AppHandle, token: String) -> Result<(), &'static str> {
    let p = path(app)?;
    let encrypted = transform(token.into_bytes(), true)?;
    fs::create_dir_all(p.parent().unwrap()).map_err(|_| "storage")?;
    let tmp = p.with_extension("dpapi.tmp");
    fs::write(&tmp, encrypted).map_err(|_| "storage")?;
    fs::rename(tmp, p).map_err(|_| "storage")
}
pub fn load(app: &tauri::AppHandle) -> Result<Option<String>, &'static str> {
    match fs::read(path(app)?) {
        Ok(v) => String::from_utf8(transform(v, false)?)
            .map(Some)
            .map_err(|_| "storage"),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        _ => Err("storage"),
    }
}
pub fn clear(app: &tauri::AppHandle) -> Result<(), &'static str> {
    let p = path(app)?;
    for file in [p.with_extension("dpapi.tmp"), p] {
        match fs::remove_file(file) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err("storage"),
            _ => (),
        }
    }
    Ok(())
}
#[test]
fn dpapi_roundtrip() {
    let bytes = b"example-test-value".to_vec();
    let encrypted = transform(bytes.clone(), true).unwrap();
    assert_ne!(encrypted, bytes);
    assert_eq!(transform(encrypted, false).unwrap(), bytes);
}

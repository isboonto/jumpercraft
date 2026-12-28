// JumperCraft desktop app: a native Rust (Tauri) shell around the editor UI.
// The circuit solver lives in the `wb-core` crate; the UI loads it compiled to
// WebAssembly, and the desktop shell also links it natively (see `self_test`).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod avr;

use base64::Engine;
use serde::Serialize;

#[derive(Serialize)]
struct OpenedFile {
    name: String,
    path: String,
    contents: String,
}

/// Show a native "Open" dialog and return the chosen project file.
#[tauri::command]
async fn open_project(window: tauri::Window) -> Result<Option<OpenedFile>, String> {
    let picked = rfd::FileDialog::new()
        .set_title("Open JumperCraft project")
        .add_filter("JumperCraft project", &["wbproj", "json"])
        .add_filter("All files", &["*"])
        .set_parent(&window)
        .pick_file();
    let Some(path) = picked else { return Ok(None) };
    read_project(&path).map(Some)
}

fn read_project(path: &std::path::Path) -> Result<OpenedFile, String> {
    let contents = std::fs::read_to_string(path).map_err(|e| format!("Could not read {}: {e}", path.display()))?;
    Ok(OpenedFile {
        name: path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        path: path.display().to_string(),
        contents,
    })
}

/// The project file JumperCraft was started with, if any: double-clicking a .wbproj file in
/// Windows Explorer (registered by the installer) runs `jumpercraft.exe "C:\…\name.wbproj"`.
#[tauri::command]
fn startup_file() -> Option<OpenedFile> {
    let arg = std::env::args_os().nth(1)?;
    let path = std::path::PathBuf::from(arg);
    let ext = path.extension()?.to_string_lossy().to_ascii_lowercase();
    if ext != "wbproj" && ext != "json" {
        return None;
    }
    read_project(&path).ok()
}

/// Show a native "Save" dialog and write text or base64-encoded bytes.
/// Returns the saved path, or None if the user cancelled.
#[tauri::command]
async fn save_file(
    window: tauri::Window,
    default_name: String,
    filter_name: String,
    extensions: Vec<String>,
    text: Option<String>,
    base64: Option<String>,
) -> Result<Option<String>, String> {
    let exts: Vec<&str> = extensions.iter().map(String::as_str).collect();
    let picked = rfd::FileDialog::new()
        .set_title("Save")
        .set_file_name(&default_name)
        .add_filter(&filter_name, &exts)
        .set_parent(&window)
        .save_file();
    let Some(path) = picked else { return Ok(None) };
    let bytes = match (text, base64) {
        (Some(t), _) => t.into_bytes(),
        (None, Some(b)) => base64::engine::general_purpose::STANDARD.decode(b).map_err(|e| e.to_string())?,
        (None, None) => return Err("nothing to save".into()),
    };
    std::fs::write(&path, bytes).map_err(|e| format!("Could not write {}: {e}", path.display()))?;
    Ok(Some(path.display().to_string()))
}

#[derive(Serialize)]
struct UserExample {
    name: String,
    file: String,
    contents: String,
}

#[derive(Serialize)]
struct UserExamples {
    /// The per-user folder (created if missing) — the one "Open examples folder" shows.
    dir: String,
    items: Vec<UserExample>,
}

/// Folders scanned for example projects, in menu order:
///   1. %APPDATA%\JumperCraft\examples  (per user, always writable)
///   2. %APPDATA%\Wirebench\examples  (the folder from when JumperCraft was called Wirebench)
///   3. <folder of jumpercraft.exe>\examples  (handy for a portable copy or a classroom install)
fn example_dirs() -> Vec<std::path::PathBuf> {
    let mut dirs = Vec::new();
    if let Some(appdata) = std::env::var_os("APPDATA") {
        let appdata = std::path::PathBuf::from(appdata);
        dirs.push(appdata.join("JumperCraft").join("examples"));
        let old = appdata.join("Wirebench").join("examples");
        if old.is_dir() {
            dirs.push(old);
        }
    }
    if let Some(exe_dir) = std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.to_path_buf())) {
        let d = exe_dir.join("examples");
        if !dirs.contains(&d) {
            dirs.push(d);
        }
    }
    dirs
}

/// Read every *.json / *.wbproj project in the example folders. Files are re-read on
/// each call, so new examples appear without restarting (let alone rebuilding) the app.
#[tauri::command]
fn list_examples() -> UserExamples {
    let dirs = example_dirs();
    if let Some(first) = dirs.first() {
        let _ = std::fs::create_dir_all(first);
    }
    let mut items = Vec::new();
    for dir in &dirs {
        let Ok(rd) = std::fs::read_dir(dir) else { continue };
        let mut paths: Vec<_> = rd
            .filter_map(|e| e.ok().map(|e| e.path()))
            .filter(|p| {
                p.is_file()
                    && p.extension()
                        .map(|x| x.eq_ignore_ascii_case("json") || x.eq_ignore_ascii_case("wbproj"))
                        .unwrap_or(false)
            })
            .collect();
        paths.sort_by_key(|p| p.file_name().map(|n| n.to_string_lossy().to_lowercase()));
        for path in paths {
            let Ok(contents) = std::fs::read_to_string(&path) else { continue };
            items.push(UserExample {
                name: path.file_stem().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
                file: path.display().to_string(),
                contents,
            });
        }
    }
    UserExamples {
        dir: dirs.first().map(|d| d.display().to_string()).unwrap_or_default(),
        items,
    }
}

/// Show the per-user examples folder in File Explorer.
#[tauri::command]
fn open_examples_folder() -> Result<(), String> {
    let dir = example_dirs().into_iter().next().ok_or("APPDATA is not set")?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
    std::process::Command::new("explorer").arg(&dir).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

/// Open a web address in the user's default browser (About page links).
/// Only https:// addresses are accepted, and only plain URL characters, so nothing else
/// can be launched through this.
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    let ok = url.starts_with("https://")
        && url.len() < 2000
        && url.chars().all(|c| c.is_ascii_alphanumeric() || "-._~:/?#[]@!$&'()*+,;=%".contains(c));
    if !ok {
        return Err("only https:// links can be opened".into());
    }
    std::process::Command::new("rundll32")
        .args(["url.dll,FileProtocolHandler", &url])
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Solve a small reference circuit with the native solver, so the UI can
/// confirm that the native core and the WebAssembly core agree.
#[tauri::command]
fn self_test() -> f64 {
    use wb_core::Element;
    let mut els = vec![Element::source(1, 0, 5.0, 25.0), Element::resistor(1, 2, 220.0), Element::diode(2, 0, 1.8, 15.0)];
    wb_core::solve(3, &mut els);
    els[2].i
}

// ---------------------------------------------------------------- in-app updates
// The UI asks GitHub for the newest release (see web/js/update.js) and passes the setup .exe's
// address, size and SHA-256 here. The download runs on its own thread and reports progress to the
// window ("update-progress", then "update-done"); the installer is kept only if its SHA-256 matches.
// update_install then closes JumperCraft, runs that installer silently and starts the new version.

static UPDATE_FILE: std::sync::Mutex<Option<std::path::PathBuf>> = std::sync::Mutex::new(None);
static UPDATE_BUSY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[derive(Serialize, Clone)]
struct UpdateProgress {
    done: u64,
    total: u64,
}
#[derive(Serialize, Clone)]
struct UpdateDone {
    ok: bool,
    error: String,
}

fn download_installer(url: &str, sha256: &str, size: u64, dest: &std::path::Path, window: &tauri::Window) -> Result<(), String> {
    use sha2::Digest;
    use std::io::{Read, Write};
    use tauri::Emitter;
    let resp = ureq::get(url).set("User-Agent", "JumperCraft-updater").call().map_err(|e| format!("Download failed: {e}"))?;
    let total = resp.header("Content-Length").and_then(|v| v.parse().ok()).unwrap_or(size);
    let mut reader = resp.into_reader();
    let part = dest.with_extension("part");
    let mut file = std::fs::File::create(&part).map_err(|e| format!("Could not save the download: {e}"))?;
    let mut hasher = sha2::Sha256::new();
    let (mut done, mut last) = (0u64, 0u64);
    let mut buf = vec![0u8; 64 * 1024];
    loop {
        let n = reader.read(&mut buf).map_err(|e| format!("Download interrupted: {e}"))?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n]).map_err(|e| format!("Could not save the download: {e}"))?;
        hasher.update(&buf[..n]);
        done += n as u64;
        if done - last >= 128 * 1024 {
            last = done;
            let _ = window.emit("update-progress", UpdateProgress { done, total });
        }
        if done > 200 * 1024 * 1024 {
            return Err("The download is far larger than expected.".into());
        }
    }
    drop(file);
    let _ = window.emit("update-progress", UpdateProgress { done, total: done });
    let got: String = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();
    if !got.eq_ignore_ascii_case(sha256) {
        let _ = std::fs::remove_file(&part);
        return Err("The downloaded file is damaged (its SHA-256 checksum does not match). Please try again.".into());
    }
    std::fs::rename(&part, dest).map_err(|e| format!("Could not save the download: {e}"))?;
    Ok(())
}

/// This project's releases from the GitHub API, as JSON text (the page's CSP only allows the app
/// itself, so the request is made here).
#[tauri::command]
async fn update_releases() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let resp = ureq::get("https://api.github.com/repos/isboonto/jumpercraft/releases?per_page=30")
            .set("User-Agent", "JumperCraft-updater")
            .set("Accept", "application/vnd.github+json")
            .call();
        match resp {
            Ok(r) => r.into_string().map_err(|e| e.to_string()),
            Err(ureq::Error::Status(403, _)) | Err(ureq::Error::Status(429, _)) => Err("GitHub is busy right now (rate limit). Please try again later.".into()),
            Err(ureq::Error::Status(code, _)) => Err(format!("GitHub answered {code}.")),
            Err(e) => Err(format!("No connection to GitHub ({e}).")),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Start downloading a JumperCraft installer from this project's GitHub Releases.
#[tauri::command]
fn update_download(window: tauri::Window, url: String, name: String, sha256: String, size: u64) -> Result<(), String> {
    use std::sync::atomic::Ordering;
    let ok_url = url.starts_with("https://github.com/isboonto/jumpercraft/releases/download/")
        && url.ends_with("_x64-setup.exe")
        && url.chars().all(|c| c.is_ascii_alphanumeric() || "-._~:/%".contains(c));
    let ok_name = name.starts_with("JumperCraft_") && name.ends_with("_x64-setup.exe") && name.chars().all(|c| c.is_ascii_alphanumeric() || "-._".contains(c));
    if !ok_url || !ok_name || sha256.len() != 64 || !sha256.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("not a JumperCraft installer".into());
    }
    if UPDATE_BUSY.swap(true, Ordering::SeqCst) {
        return Err("A download is already running.".into());
    }
    let dir = std::env::temp_dir().join("JumperCraft-update");
    std::thread::spawn(move || {
        use tauri::Emitter;
        let dest = dir.join(&name);
        let result = std::fs::create_dir_all(&dir)
            .map_err(|e| format!("Could not create {}: {e}", dir.display()))
            .and_then(|_| download_installer(&url, &sha256, size, &dest, &window));
        if result.is_ok() {
            *UPDATE_FILE.lock().unwrap() = Some(dest);
        }
        UPDATE_BUSY.store(false, Ordering::SeqCst);
        let _ = window.emit("update-done", UpdateDone { ok: result.is_ok(), error: result.err().unwrap_or_default() });
    });
    Ok(())
}

/// Close JumperCraft, install the downloaded update silently and open the new version.
#[tauri::command]
fn update_install(app: tauri::AppHandle) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let setup = UPDATE_FILE.lock().unwrap().clone().ok_or("No update has been downloaded.")?;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    // a small batch file: wait for JumperCraft to close, install, start the new version
    // (/NS: leave the shortcuts as they are, so a deleted desktop shortcut does not come back)
    let script = setup.with_file_name("install-update.cmd");
    let text = format!(
        "@echo off
ping -n 3 127.0.0.1 >nul
\"{}\" /S /NS
start \"\" \"{}\"
",
        setup.display(),
        exe.display()
    );
    std::fs::write(&script, text).map_err(|e| e.to_string())?;
    std::process::Command::new("cmd")
        .arg("/C")
        .arg(&script)
        .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
        .spawn()
        .map_err(|e| format!("Could not start the installer: {e}"))?;
    app.exit(0);
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![open_project, startup_file, save_file, list_examples, open_examples_folder, open_url, self_test, update_releases, update_download, update_install, avr::avr_tool_status, avr::avr_tool_install, avr::avr_lib_install, avr::avr_compile])
        .run(tauri::generate_context!())
        .expect("error while running JumperCraft");
}

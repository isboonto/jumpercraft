// Real ATmega mode: compile sketches with arduino-cli, in a private copy that JumperCraft
// downloads on first use (it never touches an Arduino IDE installation or its libraries).
//
//   %LOCALAPPDATA%\JumperCraft\arduino-cli\arduino-cli.exe
//                                         \arduino-cli.yaml   data / downloads / user folders below
//                                         \data \downloads \user
//
// avr_tool_install downloads arduino-cli from its GitHub release (SHA-256 checked against the
// release's checksum file), then installs the arduino:avr core and the libraries in LIBS, reporting
// progress to the window ("avr-tool-progress", then "avr-tool-done"). avr_compile builds a sketch
// for the UNO R3, Nano or Mega and returns the Intel HEX file for the emulator (web/js/avr.js).

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;

const CLI_VERSION: &str = "1.6.0";
// The libraries the simulator's parts can be used with (name@version for arduino-cli). An older
// installation may lack some: avr_lib_install adds one when a sketch needs it.
const LIBS: [&str; 3] = ["Servo", "LiquidCrystal I2C@1.1.2", "Stepper"];
const NO_WINDOW: u32 = 0x0800_0000; // CREATE_NO_WINDOW

static BUSY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static COMPILE: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn tool_dir() -> Result<PathBuf, String> {
    let base = std::env::var_os("LOCALAPPDATA").ok_or("LOCALAPPDATA is not set")?;
    Ok(PathBuf::from(base).join("JumperCraft").join("arduino-cli"))
}
fn cli_exe(dir: &Path) -> PathBuf {
    dir.join("arduino-cli.exe")
}
fn installed(dir: &Path) -> bool {
    cli_exe(dir).is_file() && dir.join("data").join("packages").join("arduino").join("hardware").join("avr").is_dir()
}
fn cli(dir: &Path) -> Command {
    use std::os::windows::process::CommandExt;
    let mut c = Command::new(cli_exe(dir));
    c.arg("--config-file").arg(dir.join("arduino-cli.yaml"));
    c.creation_flags(NO_WINDOW);
    c
}

#[derive(Serialize)]
pub struct ToolStatus {
    installed: bool,
    dir: String,
    version: String,
}

#[tauri::command]
pub fn avr_tool_status() -> Result<ToolStatus, String> {
    let dir = tool_dir()?;
    Ok(ToolStatus { installed: installed(&dir), dir: dir.display().to_string(), version: CLI_VERSION.into() })
}

#[derive(Serialize, Clone)]
struct Progress {
    text: String,
    done: u64,
    total: u64,
}
#[derive(Serialize, Clone)]
struct Done {
    ok: bool,
    error: String,
}

fn emit(window: &tauri::Window, text: &str, done: u64, total: u64) {
    use tauri::Emitter;
    let _ = window.emit("avr-tool-progress", Progress { text: text.into(), done, total });
}

fn download(url: &str, dest: &Path, window: &tauri::Window, what: &str) -> Result<Vec<u8>, String> {
    use std::io::Read;
    let resp = ureq::get(url).set("User-Agent", "JumperCraft").call().map_err(|e| format!("Download failed ({what}): {e}"))?;
    let total: u64 = resp.header("Content-Length").and_then(|v| v.parse().ok()).unwrap_or(0);
    let mut reader = resp.into_reader();
    let mut data = Vec::new();
    let mut buf = vec![0u8; 64 * 1024];
    let mut last = 0u64;
    loop {
        let n = reader.read(&mut buf).map_err(|e| format!("Download interrupted ({what}): {e}"))?;
        if n == 0 {
            break;
        }
        data.extend_from_slice(&buf[..n]);
        let done = data.len() as u64;
        if done - last >= 256 * 1024 {
            last = done;
            emit(window, &format!("Downloading {what}…"), done, total);
        }
        if done > 100 * 1024 * 1024 {
            return Err(format!("The {what} download is far larger than expected."));
        }
    }
    if !dest.as_os_str().is_empty() {
        std::fs::write(dest, &data).map_err(|e| format!("Could not save {}: {e}", dest.display()))?;
    }
    Ok(data)
}

// Run arduino-cli and pass each output line on as progress text.
fn run_logged(dir: &Path, args: &[&str], window: &tauri::Window, label: &str) -> Result<(), String> {
    use std::io::{BufRead, BufReader};
    use std::process::Stdio;
    emit(window, label, 0, 0);
    let mut child = cli(dir).args(args).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| format!("Could not start arduino-cli: {e}"))?;
    let err = child.stderr.take();
    let err_thread = std::thread::spawn(move || {
        let mut s = String::new();
        if let Some(e) = err {
            for line in BufReader::new(e).lines().map_while(Result::ok) {
                s.push_str(&line);
                s.push('\n');
            }
        }
        s
    });
    if let Some(out) = child.stdout.take() {
        // progress bars use carriage returns: split on both
        let mut r = BufReader::new(out);
        let mut buf = Vec::new();
        let mut byte = [0u8; 1];
        use std::io::Read;
        while r.read(&mut byte).unwrap_or(0) == 1 {
            if byte[0] == b'\n' || byte[0] == b'\r' {
                let line = String::from_utf8_lossy(&buf).trim().to_string();
                if !line.is_empty() {
                    emit(window, &format!("{label} {line}"), 0, 0);
                }
                buf.clear();
            } else if buf.len() < 400 {
                buf.push(byte[0]);
            }
        }
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    let stderr = err_thread.join().unwrap_or_default();
    if !status.success() {
        return Err(format!("arduino-cli {} failed: {}", args.join(" "), stderr.trim()));
    }
    Ok(())
}

fn install(window: &tauri::Window) -> Result<(), String> {
    use sha2::Digest;
    use std::os::windows::process::CommandExt;
    let dir = tool_dir()?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
    // the configuration keeps every arduino-cli folder inside JumperCraft's own
    let fwd = |p: PathBuf| p.display().to_string().replace('\\', "/");
    let yaml = format!(
        "directories:\n  data: \"{}\"\n  downloads: \"{}\"\n  user: \"{}\"\nupdater:\n  enable_notification: false\nmetrics:\n  enabled: false\n",
        fwd(dir.join("data")),
        fwd(dir.join("downloads")),
        fwd(dir.join("user"))
    );
    std::fs::write(dir.join("arduino-cli.yaml"), yaml).map_err(|e| e.to_string())?;
    if !cli_exe(&dir).is_file() {
        let base = format!("https://github.com/arduino/arduino-cli/releases/download/v{CLI_VERSION}/");
        let zip_name = format!("arduino-cli_{CLI_VERSION}_Windows_64bit.zip");
        let sums = download(&format!("{base}{CLI_VERSION}-checksums.txt"), Path::new(""), window, "the checksum list")?;
        let sums = String::from_utf8_lossy(&sums);
        let want = sums
            .lines()
            .find_map(|l| {
                let mut it = l.split_whitespace();
                let (h, n) = (it.next()?, it.next()?);
                (n.trim_start_matches('*') == zip_name).then(|| h.to_ascii_lowercase())
            })
            .ok_or("The arduino-cli checksum list does not mention the Windows download.")?;
        let zip = dir.join(&zip_name);
        let data = download(&format!("{base}{zip_name}"), &zip, window, "arduino-cli")?;
        let got: String = sha2::Sha256::digest(&data).iter().map(|b| format!("{b:02x}")).collect();
        if got != want {
            let _ = std::fs::remove_file(&zip);
            return Err("The arduino-cli download is damaged (its SHA-256 checksum does not match). Please try again.".into());
        }
        emit(window, "Unpacking arduino-cli…", 0, 0);
        let tar = PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into())).join("System32").join("tar.exe");
        let st = Command::new(tar).arg("-xf").arg(&zip).arg("-C").arg(&dir).arg("arduino-cli.exe").creation_flags(NO_WINDOW).status().map_err(|e| format!("Could not unpack arduino-cli: {e}"))?;
        let _ = std::fs::remove_file(&zip);
        if !st.success() || !cli_exe(&dir).is_file() {
            return Err("Could not unpack arduino-cli.".into());
        }
    }
    run_logged(&dir, &["core", "update-index"], window, "Updating the board list…")?;
    run_logged(&dir, &["core", "install", "arduino:avr"], window, "Installing the Arduino AVR boards (compiler included)…")?;
    run_logged(&dir, &["lib", "update-index"], window, "Updating the library list…")?;
    for lib in LIBS {
        run_logged(&dir, &["lib", "install", lib], window, "Installing the Servo and LCD libraries…")?;
    }
    if !installed(&dir) {
        return Err("arduino-cli finished, but the AVR boards are not there.".into());
    }
    // the downloaded archives are unpacked now: free their space (about 70 MB)
    let _ = std::fs::remove_dir_all(dir.join("downloads"));
    Ok(())
}

#[tauri::command]
pub fn avr_tool_install(window: tauri::Window) -> Result<(), String> {
    use std::sync::atomic::Ordering;
    if BUSY.swap(true, Ordering::SeqCst) {
        return Err("The installation is already running.".into());
    }
    std::thread::spawn(move || {
        use tauri::Emitter;
        let r = install(&window);
        BUSY.store(false, Ordering::SeqCst);
        let _ = window.emit("avr-tool-done", Done { ok: r.is_ok(), error: r.err().unwrap_or_default() });
    });
    Ok(())
}

/// Add one of LIBS (by its name, without the version) to an existing installation.
#[tauri::command]
pub async fn avr_lib_install(window: tauri::Window, name: String) -> Result<(), String> {
    let lib = LIBS.into_iter().find(|l| l.split('@').next() == Some(name.as_str())).ok_or("This library cannot be installed from here.")?;
    tauri::async_runtime::spawn_blocking(move || {
        let _one = COMPILE.lock().unwrap_or_else(|e| e.into_inner());
        let dir = tool_dir()?;
        if !installed(&dir) {
            return Err("arduino-cli is not installed yet.".into());
        }
        run_logged(&dir, &["lib", "install", lib], &window, "Installing the library…")?;
        let _ = std::fs::remove_dir_all(dir.join("downloads"));
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize)]
pub struct Compiled {
    ok: bool,
    hex: String,
    log: String,
}

/// Compile a sketch with the private arduino-cli; `log` is the compiler's output (errors refer to
/// sketch.ino:LINE).
#[tauri::command]
pub async fn avr_compile(code: String, fqbn: String) -> Result<Compiled, String> {
    const BOARDS: [&str; 3] = ["arduino:avr:uno", "arduino:avr:nano:cpu=atmega328", "arduino:avr:mega:cpu=atmega2560"];
    if !BOARDS.contains(&fqbn.as_str()) {
        return Err("This board cannot be compiled for (only the UNO R3, Nano and Mega 2560).".into());
    }
    if code.len() > 1024 * 1024 {
        return Err("The sketch is too long to compile (more than 1 MB of text).".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        // one build at a time: they share the build folder
        let _one = COMPILE.lock().unwrap_or_else(|e| e.into_inner());
        let dir = tool_dir()?;
        if !installed(&dir) {
            return Err("arduino-cli is not installed yet.".into());
        }
        let work = std::env::temp_dir().join("JumperCraft-build");
        let sketch = work.join("sketch");
        let out = work.join("out");
        let _ = std::fs::remove_dir_all(&out);
        std::fs::create_dir_all(&sketch).map_err(|e| e.to_string())?;
        std::fs::write(sketch.join("sketch.ino"), code).map_err(|e| e.to_string())?;
        let res = cli(&dir)
            .args(["compile", "--fqbn", &fqbn, "--warnings", "default", "--output-dir"])
            .arg(&out)
            .arg(&sketch)
            .output()
            .map_err(|e| format!("Could not start arduino-cli: {e}"))?;
        let log = format!("{}{}", String::from_utf8_lossy(&res.stdout), String::from_utf8_lossy(&res.stderr));
        if !res.status.success() {
            return Ok(Compiled { ok: false, hex: String::new(), log });
        }
        let hex = std::fs::read_to_string(out.join("sketch.ino.hex")).map_err(|e| format!("The compiler made no HEX file: {e}"))?;
        Ok(Compiled { ok: true, hex, log })
    })
    .await
    .map_err(|e| e.to_string())?
}

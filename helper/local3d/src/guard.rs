//! Where the helper may write, and when it must stop.

use serde_json::json;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use crate::{R, say, sys};

pub const GAME: &str = "StarCitizen.exe";
pub const STOPPED: i32 = 10;

/// The output folder. Held while a file is written, so that stopping never leaves half a file.
pub struct Out {
    root: PathBuf,
    writing: Mutex<u64>,
}

impl Out {
    /// Refuses a folder inside the game's folder, or one that holds it.
    pub fn create(root: &Path, archive: &Path) -> R<Arc<Out>> {
        let game = archive.canonicalize()?.parent().ok_or("the archive has no folder")?.to_path_buf();
        // checked before anything is made, against the nearest folder that exists
        let mut near = std::path::absolute(root)?;
        while !near.exists() {
            near = near.parent().ok_or("no such output folder")?.to_path_buf();
        }
        if near.canonicalize()?.starts_with(&game) {
            return Err("the output folder is inside the game folder".into());
        }
        std::fs::create_dir_all(root)?;
        let root = root.canonicalize()?;
        if game.starts_with(&root) || root.starts_with(&game) {
            return Err("the output folder and the game folder overlap".into());
        }
        Ok(Arc::new(Out { root, writing: Mutex::new(0) }))
    }

    /// Writes one file, whole or not at all. `parts` are single names, never paths.
    pub fn write(&self, parts: &[&str], data: &[u8]) -> R<()> {
        if !parts.iter().all(|p| safe_name(p)) {
            return Err(format!("not a file name: {parts:?}").into());
        }
        let mut path = self.root.clone();
        path.extend(parts);
        let mut written = self.writing.lock().unwrap_or_else(|e| e.into_inner());
        std::fs::create_dir_all(path.parent().ok_or("no folder")?)?;
        let mut part = path.clone().into_os_string();
        part.push(".part");
        std::fs::write(&part, data)?;
        std::fs::rename(&part, &path)?;
        *written += data.len() as u64;
        Ok(())
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn written(&self) -> u64 {
        *self.writing.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// A single file or folder name that is safe on Windows and Linux.
pub fn safe_name(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or_default().to_ascii_uppercase();
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")));
    !name.is_empty()
        && name != "."
        && name != ".."
        && !reserved
        && !name.ends_with(['.', ' '])
        && !name.chars().any(|c| c.is_control() || "<>:\"/\\|?*".contains(c))
}

/// The game is running, or the archive is no longer the one that was opened.
fn reason(names: &[String], archive: &Path, seen: &(u64, Option<SystemTime>)) -> Option<&'static str> {
    if sys::any_running(names) {
        return Some("game running");
    }
    if stamp(archive).as_ref() != Some(seen) {
        return Some("archive changed");
    }
    None
}

fn stamp(archive: &Path) -> Option<(u64, Option<SystemTime>)> {
    let m = std::fs::metadata(archive).ok()?;
    Some((m.len(), m.modified().ok()))
}

/// Checks now, then twice a second on its own thread. Ends the process when it has to.
pub fn watch(also: &[String], archive: &Path, out: Arc<Out>, start: Instant) -> R<()> {
    let mut names = vec![GAME.to_string()];
    names.extend_from_slice(also);
    let seen = stamp(archive).ok_or("cannot read the archive")?;
    if let Some(why) = reason(&names, archive, &seen) {
        stop(why, start);
    }
    let archive = archive.to_path_buf();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(500));
        if let Some(why) = reason(&names, &archive, &seen) {
            // wait for the file being written, and let nothing new start
            let _hold = out.writing.lock().unwrap_or_else(|e| e.into_inner());
            stop(why, start);
        }
    });
    Ok(())
}

/// The game alone, for a run that reads nothing of the archive (a painter): looked for now, then twice a second.
pub fn watch_game(also: &[String], start: Instant) {
    let mut names = vec![GAME.to_string()];
    names.extend_from_slice(also);
    when_running(names, move || stop("game running", start));
}

/// Calls `then` once one of `names` runs: at once if it does already, else from a thread of its own.
fn when_running(names: Vec<String>, then: impl FnOnce() + Send + 'static) {
    if sys::any_running(&names) {
        return then();
    }
    std::thread::spawn(move || {
        while !sys::any_running(&names) {
            std::thread::sleep(Duration::from_millis(500));
        }
        then();
    });
}

fn stop(why: &str, start: Instant) -> ! {
    say(json!({ "event": "stop", "reason": why, "at_ms": start.elapsed().as_millis() as u64 }));
    std::process::exit(STOPPED);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_single_plain_names() {
        for good in ["a.glb", "tex", "0.rgba", "comrade.cgf"] {
            assert!(safe_name(good), "{good}");
        }
        for bad in ["", ".", "..", "a/b", "a\\b", "C:", "a:stream", "CON", "com1.txt", "end.", "end ", "a\tb"] {
            assert!(!safe_name(bad), "{bad}");
        }
    }

    #[test]
    fn a_program_that_starts_later_is_seen_within_a_second() {
        // a program of the system under a made-up name, as the game would be: it only waits
        let dir = std::env::temp_dir().join(format!("local3d-guard-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let name = format!("vl-guard-{}{}", std::process::id() % 1000, std::env::consts::EXE_SUFFIX);
        let program = dir.join(&name);
        let (from, args): (PathBuf, &[&str]) = if cfg!(windows) {
            (PathBuf::from(std::env::var("SystemRoot").unwrap()).join("System32").join("PING.EXE"), &["-n", "30", "127.0.0.1"])
        } else {
            (PathBuf::from("/bin/sleep"), &["30"])
        };
        std::fs::copy(from, &program).unwrap();
        let (seen, wait) = std::sync::mpsc::channel();
        when_running(vec![name], move || seen.send(()).unwrap());
        assert!(wait.try_recv().is_err(), "nothing runs yet");
        let t = Instant::now();
        let mut child = std::process::Command::new(&program).args(args).stdout(std::process::Stdio::null()).spawn().unwrap();
        let found = wait.recv_timeout(Duration::from_secs(5));
        let took = t.elapsed();
        child.kill().unwrap();
        child.wait().unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        assert!(found.is_ok() && took < Duration::from_secs(1), "{took:?}");
    }

    #[test]
    fn writes_only_inside_its_folder() {
        let base = std::env::temp_dir().join(format!("local3d-test-{}", std::process::id()));
        let game = base.join("game");
        std::fs::create_dir_all(&game).unwrap();
        let archive = game.join("Data.p4k");
        std::fs::write(&archive, b"x").unwrap();
        assert!(Out::create(&game, &archive).is_err());
        assert!(Out::create(&game.join("sub").join("deeper"), &archive).is_err());
        assert!(!game.join("sub").exists());
        assert!(Out::create(&base, &archive).is_err());
        let out = Out::create(&base.join("out"), &archive).unwrap();
        assert!(out.write(&["..", "x"], b"1").is_err());
        assert!(out.write(&["a", "..", "x"], b"1").is_err());
        out.write(&["a", "x"], b"123").unwrap();
        assert_eq!(out.written(), 3);
        assert_eq!(std::fs::read(base.join("out").join("a").join("x")).unwrap(), b"123");
        std::fs::remove_dir_all(&base).unwrap();
    }
}

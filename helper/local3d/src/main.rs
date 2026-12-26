//! voidlog-local3d: opens the game archive once, read only, and builds what a job list asks for. See README.md.

mod guard;
mod jobs;
mod sys;

use serde_json::{Value, json};
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Instant;

pub type R<T> = Result<T, Box<dyn std::error::Error + Send + Sync>>;

/// One line of progress.
pub fn say(line: Value) {
    let mut out = std::io::stdout().lock();
    let _ = writeln!(out, "{line}");
    let _ = out.flush();
}

struct Args {
    archive: PathBuf,
    out: PathBuf,
    list: PathBuf,
    threads: usize,
    max_memory_mb: u64,
    also_stop_for: Vec<String>,
}

fn args() -> R<Args> {
    let (mut archive, mut out, mut list, mut threads, mut max_memory_mb, mut also) = (None, None, None, 4, 6000, Vec::new());
    let mut it = std::env::args().skip(1);
    while let Some(flag) = it.next() {
        let value = it.next().ok_or_else(|| format!("{flag} needs a value"))?;
        match flag.as_str() {
            "--archive" => archive = Some(PathBuf::from(value)),
            "--out" => out = Some(PathBuf::from(value)),
            "--list" => list = Some(PathBuf::from(value)),
            "--threads" => threads = value.parse::<usize>()?.clamp(1, 32),
            "--max-memory-mb" => max_memory_mb = value.parse()?,
            "--also-stop-for" => also.push(value),
            _ => return Err(format!("unknown option {flag}").into()),
        }
    }
    Ok(Args {
        archive: archive.ok_or("--archive is missing")?,
        out: out.ok_or("--out is missing")?,
        list: list.ok_or("--list is missing")?,
        threads,
        max_memory_mb,
        also_stop_for: also,
    })
}

fn main() {
    std::process::exit(match run() {
        Ok(0) => 0,
        Ok(_) => 2,
        Err(e) => {
            say(json!({ "event": "error", "error": e.to_string() }));
            1
        }
    });
}

fn run() -> R<usize> {
    let start = Instant::now();
    let a = args()?;
    let limited = sys::be_modest(a.max_memory_mb * 1024 * 1024);
    rayon::ThreadPoolBuilder::new().num_threads(a.threads).build_global()?;
    let out = guard::Out::create(&a.out, &a.archive)?;
    let list = std::fs::read_to_string(&a.list)?;
    let jobs: Vec<Vec<&str>> = list.lines().filter(|l| !l.trim().is_empty()).map(|l| l.split('\t').collect()).collect();
    guard::watch(&a.also_stop_for, &a.archive, out.clone(), start)?;
    say(json!({ "event": "start", "jobs": jobs.len(), "threads": a.threads, "memory_limit_mb": limited.then_some(a.max_memory_mb) }));

    let t = Instant::now();
    let archive = starbreaker_p4k::MappedP4k::open(&a.archive)?;
    say(json!({ "event": "open", "ms": t.elapsed().as_millis() as u64, "entries": archive.len(), "peak_mb": sys::peak_memory().0 >> 20 }));

    let t = Instant::now();
    let data = if jobs.iter().any(|j| matches!(j[0], "worn" | "rigid" | "pose")) {
        Some(archive.read_file("Data\\Game2.dcb")?)
    } else {
        None
    };
    let db = data.as_deref().map(starbreaker_datacore::Database::from_bytes).transpose()?;
    if db.is_some() {
        say(json!({ "event": "database", "ms": t.elapsed().as_millis() as u64, "peak_mb": sys::peak_memory().0 >> 20 }));
    }

    let ctx = jobs::Ctx::new(&archive, db.as_ref(), &out);
    let next = AtomicUsize::new(0);
    let failed = Mutex::new(0usize);
    let t = Instant::now();
    std::thread::scope(|s| {
        for _ in 0..a.threads {
            s.spawn(|| {
                let mut worker = ctx.worker();
                loop {
                    let i = next.fetch_add(1, Ordering::SeqCst);
                    let Some(job) = jobs.get(i) else { break };
                    let t = Instant::now();
                    // a panic in one job must not take the others with it
                    let done = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| worker.run(job)))
                        .unwrap_or_else(|_| Err("panicked".into()));
                    let ms = t.elapsed().as_millis() as u64;
                    match done {
                        Ok(d) => say(json!({ "event": "job", "i": i, "kind": job[0], "ok": true, "ms": ms, "read_ms": d.read_ms,
                            "packed": d.packed, "raw": d.raw, "written": d.written })),
                        Err(e) => {
                            *failed.lock().unwrap() += 1;
                            say(json!({ "event": "job", "i": i, "kind": job[0], "name": job.get(1), "ok": false, "ms": ms, "error": e.to_string() }));
                        }
                    }
                }
            });
        }
    });
    ctx.finish()?;
    let failed = failed.into_inner()?;
    let (working_set, commit) = sys::peak_memory();
    say(json!({ "event": "done", "jobs": jobs.len(), "failed": failed, "jobs_ms": t.elapsed().as_millis() as u64,
        "total_ms": start.elapsed().as_millis() as u64, "written_bytes": out.written(),
        "peak_working_set_mb": working_set >> 20, "peak_commit_mb": commit >> 20 }));
    Ok(failed)
}

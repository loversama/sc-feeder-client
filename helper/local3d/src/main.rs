//! voidlog-local3d: opens the game archive once, read only, and builds what a job list asks for. See README.md.

mod bake;
mod guard;
mod jobs;
mod plan;
mod skin;
mod sys;
mod values;

use serde_json::{Value, json};
use std::io::{BufRead, Write};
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
    let (mut archive, mut out, mut list, mut threads, mut max_memory_mb, mut also) = (None, None, None, 4, 2500, Vec::new());
    let mut it = std::env::args().skip(1);
    while let Some(flag) = it.next() {
        let value = it.next().ok_or_else(|| format!("{flag} needs a value"))?;
        match flag.as_str() {
            "--archive" => archive = Some(PathBuf::from(value)),
            "--out" => out = Some(PathBuf::from(value)),
            "--list" => list = Some(PathBuf::from(value)),
            "--threads" => threads = thread_count(&value, |p| p.reading_threads)?,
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

/// A number of threads as given, or `auto`: what `of` takes from the plan for this PC as it is now.
fn thread_count(given: &str, of: fn(&plan::Plan) -> usize) -> R<usize> {
    Ok(if given == "auto" { of(&plan::now().3) } else { given.parse::<usize>()?.clamp(1, 32) })
}

fn lines(list: &str) -> impl Iterator<Item = &str> {
    list.lines().filter(|l| !l.trim().is_empty())
}

/// `light <in> <out> [threads]`: the light of a station from a file of triangles; the game archive isn't touched.
fn light(rest: &[String]) -> R<usize> {
    let start = Instant::now();
    let [input, output, more @ ..] = rest else { return Err("light <in> <out> [threads]".into()) };
    let threads = more.first().map_or(Ok(4), |t| t.parse::<usize>())?.clamp(1, 32);
    sys::be_modest(2500 << 20);
    rayon::ThreadPoolBuilder::new().num_threads(threads).build_global()?;
    let mut times = Vec::new();
    let out = bake::light::run(&std::fs::read(input)?, &mut times)?;
    std::fs::write(output, out)?;
    let times: serde_json::Map<_, _> = times.into_iter().map(|(k, v)| (k.to_string(), json!(v))).collect();
    say(json!({ "event": "done", "total_ms": start.elapsed().as_millis() as u64, "times_ms": times, "cpu_s": bake::cpu_seconds(), "peak_working_set_mb": sys::peak_memory().0 >> 20 }));
    Ok(0)
}

/// `paint <paint folder> <id> <placements.json> <cache> <out> [threads] [--also-stop-for name.exe]`: a station or city from meshes, materials
/// and pictures already taken out of the game, painted by our paint files.
fn paint(rest: &[String]) -> R<usize> {
    let [paint, id, placements, cache, out, more @ ..] = rest else { return Err("paint <paint folder> <id> <placements.json> <cache> <out> [threads]".into()) };
    let threads = more.first().map_or(Ok(4), |t| thread_count(t, |p| p.threads))?;
    let also = more.get(1..).unwrap_or_default().chunks(2).map(|pair| match pair {
        [flag, name] if flag == "--also-stop-for" => Ok(name.clone()),
        _ => Err(format!("unknown option {}", pair[0])),
    });
    // as the reading helper: not begun while the game runs, gone when it starts
    guard::watch_game(&also.collect::<Result<Vec<_>, _>>()?, Instant::now());
    sys::be_modest(3500 << 20);
    rayon::ThreadPoolBuilder::new().num_threads(threads).build_global()?;
    let mut report = bake::paint::run(&bake::paint::Args {
        paint: paint.as_ref(),
        id,
        placements: placements.as_ref(),
        cache: cache.as_ref(),
        out: out.as_ref(),
    })?;
    report["threads"] = json!(threads);
    report["peakMB"] = json!(sys::peak_memory().0 >> 20);
    report["cpu_s"] = json!(bake::cpu_seconds());
    std::fs::write(PathBuf::from(out).join("report.json"), serde_json::to_string_pretty(&report)?)?;
    say(report);
    Ok(0)
}

/// `gear <work> <pieces.json> [threads]`: bakes GLBs already exported into <work>/gear, /pose and /tex. The list:
/// `[{"cls", "how", "body", "textures": {game path: file in <work>/tex}}]`, the undersuit of a body first.
fn gear(rest: &[String]) -> R<usize> {
    let start = Instant::now();
    let [work, pieces, ..] = rest else { return Err("gear <work> <pieces.json>".into()) };
    sys::be_modest(2500 << 20);
    let work = PathBuf::from(work);
    let pieces: Vec<Value> = serde_json::from_slice(&std::fs::read(pieces)?)?;
    std::fs::create_dir_all(work.join("models"))?;
    let write = |parts: &[&str], data: &[u8]| -> R<()> { Ok(std::fs::write(parts.iter().fold(work.clone(), |p, x| p.join(x)), data)?) };
    let mut baker = bake::gear::Baker::open(&work, &write)?;
    let mut failed = 0;
    for p in &pieces {
        let word = |k: &str| p[k].as_str().unwrap_or("");
        let piece = bake::gear::Piece { class: word("cls"), how: word("how"), body: word("body") };
        let textures = p["textures"].as_object().into_iter().flatten().map(|(k, v)| (k.clone(), bake::gear::Picture::File(work.join("tex").join(v.as_str().unwrap_or(""))))).collect();
        let mut poses = Vec::new();
        for name in ["stockedneutral", "pistolneutral"] {
            if let Ok(data) = std::fs::read(work.join("pose").join(format!("{name}.{}.glb", piece.body))) {
                poses.push((name.to_string(), data));
            }
        }
        let data = std::fs::read(work.join("gear").join(format!("{}.{}.glb", piece.class, piece.body)));
        match data.map_err(Into::into).and_then(|data| baker.bake(&piece, &data, textures, &poses)) {
            Ok(made) => say(json!({ "event": "baked", "name": piece.class, "made": made })),
            Err(e) => {
                failed += 1;
                say(json!({ "event": "baked", "name": piece.class, "error": e.to_string() }));
            }
        }
    }
    say(json!({ "event": "done", "total_ms": start.elapsed().as_millis() as u64, "cpu_s": bake::cpu_seconds(), "peak_working_set_mb": sys::peak_memory().0 >> 20 }));
    Ok(failed)
}

fn run() -> R<usize> {
    let start = Instant::now();
    let argv: Vec<String> = std::env::args().skip(1).collect();
    if argv.first().is_some_and(|a| a == "plan") {
        let (cores, free_mb, on_battery, p) = plan::now();
        say(json!({ "event": "plan", "cores": cores, "freeMB": free_mb, "onBattery": on_battery, "threads": p.threads,
            "readingThreads": p.reading_threads, "painters": p.painters, "memoryMB": p.memory_mb }));
        return Ok(0);
    }
    if argv.first().is_some_and(|a| a == "light") {
        return light(&argv[1..]);
    }
    if argv.first().is_some_and(|a| a == "gear") {
        return gear(&argv[1..]);
    }
    if argv.first().is_some_and(|a| a == "paint") {
        return paint(&argv[1..]);
    }
    let a = args()?;
    let limited = sys::be_modest(a.max_memory_mb * 1024 * 1024);
    rayon::ThreadPoolBuilder::new().num_threads(a.threads).build_global()?;
    let out = guard::Out::create(&a.out, &a.archive)?;
    // `--list -`: jobs arrive on standard input, one per line, until it is closed
    let one_by_one = a.list.as_os_str() == "-";
    let list = if one_by_one { None } else { Some(std::fs::read_to_string(&a.list)?) };
    guard::watch(&a.also_stop_for, &a.archive, out.clone(), start)?;
    say(json!({ "event": "start", "jobs": list.as_deref().map(|l| lines(l).count()), "threads": a.threads, "memory_limit_mb": limited.then_some(a.max_memory_mb) }));

    let t = Instant::now();
    let archive = starbreaker_p4k::MappedP4k::open(&a.archive)?;
    say(json!({ "event": "open", "ms": t.elapsed().as_millis() as u64, "entries": archive.len(), "peak_mb": sys::peak_memory().0 >> 20 }));

    let t = Instant::now();
    let needed = list.as_deref().is_none_or(|l| lines(l).any(|j| matches!(j.split('\t').next(), Some("worn" | "rigid" | "pose" | "gear" | "station" | "values"))));
    let data = if needed {
        Some(archive.read_file("Data\\Game2.dcb")?)
    } else {
        None
    };
    let db = data.as_deref().map(starbreaker_datacore::Database::from_bytes).transpose()?;
    if db.is_some() {
        say(json!({ "event": "database", "ms": t.elapsed().as_millis() as u64, "peak_mb": sys::peak_memory().0 >> 20 }));
    }

    // the database is read for every run: it is not one of a piece's files
    archive.take_reads();
    let ctx = jobs::Ctx::new(&archive, db.as_ref(), &out, one_by_one);
    let (send, receive) = std::sync::mpsc::channel::<String>();
    let receive = Mutex::new(receive);
    let count = AtomicUsize::new(0);
    let failed = AtomicUsize::new(0);
    let t = Instant::now();
    std::thread::scope(|s| {
        for _ in 0..a.threads {
            s.spawn(|| {
                let mut worker = ctx.worker();
                loop {
                    // taking the line and its number together, so numbers follow the order sent
                    let next = {
                        let receive = receive.lock().unwrap_or_else(|e| e.into_inner());
                        receive.recv().map(|line| (count.fetch_add(1, Ordering::SeqCst), line))
                    };
                    let Ok((i, line)) = next else { break };
                    let job: Vec<&str> = line.split('\t').collect();
                    let t = Instant::now();
                    // a panic in one job must not take the others with it
                    let done = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| worker.run(&job)))
                        .unwrap_or_else(|_| Err("panicked".into()));
                    let ms = t.elapsed().as_millis() as u64;
                    let textures = worker.take_textures();
                    match done {
                        Ok(d) => say(json!({ "event": "job", "i": i, "kind": job[0], "ok": true, "ms": ms, "read_ms": d.read_ms,
                            "packed": d.packed, "raw": d.raw, "written": d.written, "data": d.data, "textures": one_by_one.then_some(textures) })),
                        Err(e) => {
                            failed.fetch_add(1, Ordering::SeqCst);
                            say(json!({ "event": "job", "i": i, "kind": job[0], "name": job.get(1), "ok": false, "ms": ms,
                                "error": e.to_string(), "textures": one_by_one.then_some(textures) }));
                        }
                    }
                }
            });
        }
        match &list {
            Some(list) => lines(list).for_each(|l| drop(send.send(l.to_string()))),
            None => {
                say(json!({ "event": "ready", "peak_mb": sys::peak_memory().0 >> 20 }));
                for line in std::io::stdin().lock().lines().map_while(Result::ok) {
                    if !line.trim().is_empty() {
                        let _ = send.send(line);
                    }
                }
            }
        }
        drop(send);
    });
    ctx.finish()?;
    let failed = failed.into_inner();
    let (working_set, commit) = sys::peak_memory();
    say(json!({ "event": "done", "jobs": count.into_inner(), "failed": failed, "jobs_ms": t.elapsed().as_millis() as u64,
        "total_ms": start.elapsed().as_millis() as u64, "written_bytes": out.written(),
        "peak_working_set_mb": working_set >> 20, "peak_commit_mb": commit >> 20 }));
    Ok(failed)
}

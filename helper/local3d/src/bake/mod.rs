//! The heavy steps of the builders, done here instead of in JavaScript. They give the same results as the scripts they
//! take over from.

pub mod bvh;
pub mod gear;
mod js;
pub mod light;
pub mod paint;
pub mod planet;

/// CPU seconds this process has used, all threads.
#[cfg(windows)]
pub fn cpu_seconds() -> f64 {
    use windows_sys::Win32::Foundation::FILETIME;
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, GetProcessTimes};
    let zero = FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
    let (mut born, mut died, mut kernel, mut user) = (zero, zero, zero, zero);
    if unsafe { GetProcessTimes(GetCurrentProcess(), &mut born, &mut died, &mut kernel, &mut user) } == 0 {
        return 0.0;
    }
    let ticks = |t: FILETIME| ((t.dwHighDateTime as u64) << 32 | t.dwLowDateTime as u64) as f64;
    (ticks(kernel) + ticks(user)) / 1e7
}

#[cfg(not(windows))]
pub fn cpu_seconds() -> f64 {
    let stat = std::fs::read_to_string("/proc/self/stat").unwrap_or_default();
    // after the name in brackets: state is the 1st field, user and system time are the 12th and 13th, in 1/100 s
    let fields = stat.rsplit(')').next().unwrap_or_default().split_whitespace();
    fields.skip(11).take(2).filter_map(|v| v.parse::<f64>().ok()).sum::<f64>() / 100.0
}

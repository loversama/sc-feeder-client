//! The few things asked of the operating system: running processes, lowest priority, memory limit and peak.

#[cfg(windows)]
mod imp {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::*;
    use windows_sys::Win32::System::JobObjects::*;
    use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    use windows_sys::Win32::System::ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
    use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, IDLE_PRIORITY_CLASS, SetPriorityClass};

    /// Is a process with one of these file names running? An error counts as "yes": better to stop.
    pub fn any_running(names: &[String]) -> bool {
        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snap == INVALID_HANDLE_VALUE {
                return true;
            }
            let mut entry: PROCESSENTRY32W = std::mem::zeroed();
            entry.dwSize = size_of::<PROCESSENTRY32W>() as u32;
            let mut found = false;
            let mut more = Process32FirstW(snap, &mut entry);
            if more == 0 {
                found = true;
            }
            while more != 0 && !found {
                let len = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
                let exe = String::from_utf16_lossy(&entry.szExeFile[..len]);
                found = names.iter().any(|n| n.eq_ignore_ascii_case(&exe));
                more = Process32NextW(snap, &mut entry);
            }
            CloseHandle(snap);
            found
        }
    }

    /// Lowest priority, and a hard limit on committed memory. False if the limit could not be set.
    pub fn be_modest(max_memory_bytes: u64) -> bool {
        unsafe {
            SetPriorityClass(GetCurrentProcess(), IDLE_PRIORITY_CLASS);
            let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if job.is_null() {
                return false;
            }
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_PROCESS_MEMORY;
            info.ProcessMemoryLimit = max_memory_bytes as usize;
            SetInformationJobObject(job, JobObjectExtendedLimitInformation, (&raw const info).cast(), size_of_val(&info) as u32) != 0
                && AssignProcessToJobObject(job, GetCurrentProcess()) != 0
        }
    }

    /// Physical memory free on this PC, in bytes; 0 if Windows does not say.
    pub fn free_memory() -> u64 {
        unsafe {
            let mut m: MEMORYSTATUSEX = std::mem::zeroed();
            m.dwLength = size_of::<MEMORYSTATUSEX>() as u32;
            if GlobalMemoryStatusEx(&mut m) == 0 { 0 } else { m.ullAvailPhys }
        }
    }

    /// Is this PC running on its battery? "No" if Windows does not say.
    pub fn on_battery() -> bool {
        unsafe {
            let mut p: SYSTEM_POWER_STATUS = std::mem::zeroed();
            GetSystemPowerStatus(&mut p) != 0 && p.ACLineStatus == 0
        }
    }

    /// What this process holds in memory now, in bytes.
    pub fn memory_now() -> u64 {
        unsafe {
            let mut c: PROCESS_MEMORY_COUNTERS = std::mem::zeroed();
            c.cb = size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
            K32GetProcessMemoryInfo(GetCurrentProcess(), &mut c, c.cb);
            c.WorkingSetSize as u64
        }
    }

    /// Peak working set and peak committed memory of this process, in bytes.
    pub fn peak_memory() -> (u64, u64) {
        unsafe {
            let mut c: PROCESS_MEMORY_COUNTERS = std::mem::zeroed();
            c.cb = size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
            K32GetProcessMemoryInfo(GetCurrentProcess(), &mut c, c.cb);
            (c.PeakWorkingSetSize as u64, c.PeakPagefileUsage as u64)
        }
    }
}

/// Linux: processes from /proc. Priority and memory limit are left to whoever starts the helper.
#[cfg(not(windows))]
mod imp {
    pub fn any_running(names: &[String]) -> bool {
        let Ok(dir) = std::fs::read_dir("/proc") else { return true };
        dir.flatten().any(|e| {
            // under Wine the first argument is the Windows path of the program
            let Ok(cmd) = std::fs::read(e.path().join("cmdline")) else { return false };
            let first = String::from_utf8_lossy(cmd.split(|&b| b == 0).next().unwrap_or_default()).into_owned();
            let file = first.rsplit(['/', '\\']).next().unwrap_or_default();
            names.iter().any(|n| n.eq_ignore_ascii_case(file))
        })
    }

    pub fn be_modest(_max_memory_bytes: u64) -> bool {
        false
    }

    /// A line of /proc/self/status, in bytes.
    fn held(key: &str) -> u64 {
        let status = std::fs::read_to_string("/proc/self/status").unwrap_or_default();
        status.lines().find_map(|l| l.strip_prefix(key)?.split_whitespace().next()?.parse::<u64>().ok()).unwrap_or(0) * 1024
    }

    pub fn free_memory() -> u64 {
        let info = std::fs::read_to_string("/proc/meminfo").unwrap_or_default();
        info.lines().find_map(|l| l.strip_prefix("MemAvailable:")?.split_whitespace().next()?.parse::<u64>().ok()).unwrap_or(0) * 1024
    }

    /// On battery: there is a mains supply, and none is connected.
    pub fn on_battery() -> bool {
        let Ok(dir) = std::fs::read_dir("/sys/class/power_supply") else { return false };
        let read = |p: std::path::PathBuf| std::fs::read_to_string(p).unwrap_or_default().trim().to_string();
        let mains: Vec<bool> = dir.flatten().filter(|e| read(e.path().join("type")) == "Mains").map(|e| read(e.path().join("online")) == "1").collect();
        !mains.is_empty() && !mains.contains(&true)
    }

    pub fn memory_now() -> u64 {
        held("VmRSS:")
    }

    pub fn peak_memory() -> (u64, u64) {
        (held("VmHWM:"), held("VmPeak:"))
    }
}

pub use imp::*;

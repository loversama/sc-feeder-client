//! How much building this PC takes on at once: by its cores and by its free memory, whichever allows less.
//! Asked of the operating system, worked out here, and nothing about the PC leaves the program.

/// Memory is never planned beyond this, however much is free.
const MOST_MB: u64 = 4096;
/// With less free than `SMALL_MB`: one painter, within this.
const SMALL_PC_MB: u64 = 2048;
const SMALL_MB: u64 = 8192;
/// What the helper that reads the game holds beside the painters (about 1.1 GB measured).
const READING_MB: u64 = 1200;
/// What one more painter needs: stations took up to 600 MB, the measured three together stayed within this each.
const PAINTER_MB: u64 = 900;
/// A painter gets no fewer threads than this when several run.
const PAINTER_THREADS: usize = 4;
/// More threads reading than this were not measured, and each holds memory of its own.
const MOST_READING: usize = 8;
const MOST_THREADS: usize = 32;

#[derive(Debug, PartialEq)]
pub struct Plan {
    /// Cores' worth of work altogether.
    pub threads: usize,
    /// Threads of the helper that reads the game.
    pub reading_threads: usize,
    /// Painters that may run at once.
    pub painters: usize,
    /// Memory all of it together is planned within.
    pub memory_mb: u64,
}

/// `free_mb` of 0 means it could not be asked: then as on a small PC.
pub fn plan(cores: usize, free_mb: u64, on_battery: bool) -> Plan {
    // three quarters of the cores while the game is closed (nothing is built while it runs), half of that on battery
    let share = if on_battery { cores * 3 / 8 } else { cores * 3 / 4 };
    let threads = share.clamp(1, MOST_THREADS);
    if free_mb < SMALL_MB {
        let threads = threads.min(PAINTER_THREADS);
        return Plan { threads, reading_threads: threads, painters: 1, memory_mb: SMALL_PC_MB };
    }
    // a quarter of what is free
    let memory_mb = (free_mb / 4).min(MOST_MB);
    let by_memory = (memory_mb.saturating_sub(READING_MB) / PAINTER_MB) as usize;
    let by_cores = threads / PAINTER_THREADS;
    Plan { threads, reading_threads: threads.min(MOST_READING), painters: by_memory.min(by_cores).max(1), memory_mb }
}

/// The plan for this PC as it is now.
pub fn now() -> (usize, u64, bool, Plan) {
    let cores = std::thread::available_parallelism().map_or(1, |n| n.get());
    let free_mb = crate::sys::free_memory() >> 20;
    let on_battery = crate::sys::on_battery();
    (cores, free_mb, on_battery, plan(cores, free_mb, on_battery))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn of(cores: usize, free_gb: u64, battery: bool) -> (usize, usize, usize, u64) {
        let p = plan(cores, free_gb * 1024, battery);
        (p.threads, p.reading_threads, p.painters, p.memory_mb)
    }

    #[test]
    fn a_big_pc_is_held_back_by_the_four_gigabytes() {
        assert_eq!(of(32, 64, false), (24, 8, 3, 4096));
        assert_eq!(of(64, 200, false), (32, 8, 3, 4096));
    }

    #[test]
    fn a_quarter_of_what_is_free_and_never_less_than_one_painter() {
        assert_eq!(of(16, 8, false), (12, 8, 1, 2048));
        assert_eq!(of(16, 12, false), (12, 8, 2, 3072));
    }

    #[test]
    fn under_eight_gigabytes_free_one_painter_within_two() {
        assert_eq!(of(32, 7, false), (4, 4, 1, 2048));
        assert_eq!(of(2, 3, false), (1, 1, 1, 2048));
        assert_eq!(of(16, 0, false), (4, 4, 1, 2048));
    }

    #[test]
    fn the_cores_allow_less_than_the_memory() {
        assert_eq!(of(8, 64, false), (6, 6, 1, 4096));
        assert_eq!(of(12, 64, false), (9, 8, 2, 4096));
    }

    #[test]
    fn fewer_on_battery() {
        assert_eq!(of(32, 64, true), (12, 8, 3, 4096));
        assert_eq!(of(8, 64, true), (3, 3, 1, 4096));
        assert_eq!(of(1, 64, true), (1, 1, 1, 4096));
    }
}

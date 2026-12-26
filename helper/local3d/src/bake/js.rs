//! The few sums of JavaScript the painter's scripts use, to the last bit, so that both give the same station.

/// `Math.round`: halves go up.
pub fn round(v: f64) -> i64 {
    (v + 0.5).floor() as i64
}

/// `Math.hypot`: two edges of one length must come out in the same order.
pub fn hypot(v: [f64; 3]) -> f64 {
    let most = v[0].abs().max(v[1].abs()).max(v[2].abs());
    if !(most > 0.0) {
        return most;
    }
    let (mut sum, mut lost) = (0.0f64, 0.0f64);
    for x in v {
        let n = x.abs() / most;
        let add = n * n - lost;
        let next = sum + add;
        lost = (next - sum) - add;
        sum = next;
    }
    sum.sqrt() * most
}

/// A number into a byte as the painter does it: rounded, held within 0..255, nothing for no number.
pub fn byte(v: f64) -> u8 {
    (v + 0.5).floor().clamp(0.0, 255.0) as u8
}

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

// `Math.sin`, `Math.cos` and `Math.exp`. V8 carries its own, from Sun's fdlibm, the same to the last bit on every
// system; the system's own (and the `libm` crate's) differ in the last place now and then, which shows up as another
// corner of a mesh here and there. Ported from fdlibm: Copyright (C) 1993 by Sun Microsystems, Inc. All rights
// reserved. "Permission to use, copy, modify, and distribute this software is freely granted, provided that this
// notice is preserved."

fn high(x: f64) -> u32 {
    (x.to_bits() >> 32) as u32
}

fn kernel_sin(x: f64, y: f64, tail: bool) -> f64 {
    const S: [f64; 6] = [-1.66666666666666324348e-01, 8.33333333332248946124e-03, -1.98412698298579493134e-04, 2.75573137070700676789e-06, -2.50507602534068634195e-08, 1.58969099521155010221e-10];
    let z = x * x;
    let v = z * x;
    let r = S[1] + z * (S[2] + z * (S[3] + z * (S[4] + z * S[5])));
    if tail { x - ((z * (0.5 * y - v * r) - y) - v * S[0]) } else { x + v * (S[0] + z * r) }
}

fn kernel_cos(x: f64, y: f64) -> f64 {
    const C: [f64; 6] = [4.16666666666666019037e-02, -1.38888888888741095749e-03, 2.48015872894767294178e-05, -2.75573143513906633035e-07, 2.08757232129817482790e-09, -1.13596475577881948265e-11];
    let ix = high(x) & 0x7fff_ffff;
    let z = x * x;
    let r = z * (C[0] + z * (C[1] + z * (C[2] + z * (C[3] + z * (C[4] + z * C[5])))));
    if ix < 0x3fd3_3333 {
        return 1.0 - (0.5 * z - (z * r - x * y));
    }
    let q = if ix > 0x3fe9_0000 { 0.28125 } else { f64::from_bits(u64::from(ix - 0x0020_0000) << 32) };
    (1.0 - q) - ((0.5 * z - q) - (z * r - x * y))
}

/// The angle as quarter turns and what is left, in two parts. For angles up to half a million turns; none here is larger.
fn quarters(x: f64) -> (i32, f64, f64) {
    const P1: f64 = 1.57079632673412561417e+00;
    const P1T: f64 = 6.07710050650619224932e-11;
    const P2: f64 = 6.07710050630396597660e-11;
    const P2T: f64 = 2.02226624879595063154e-21;
    const P3: f64 = 2.02226624871116645580e-21;
    const P3T: f64 = 8.47842766036889956997e-32;
    let ix = high(x) & 0x7fff_ffff;
    let t = x.abs();
    let (n, y0, y1) = if ix < 0x4002_d97c {
        let (mut z, mut tail) = (t - P1, P1T);
        if ix == 0x3ff9_21fb {
            z -= P2;
            tail = P2T;
        }
        let y0 = z - tail;
        (1, y0, (z - y0) - tail)
    } else {
        let n = (t * 6.36619772367581382433e-01 + 0.5) as i32;
        let f = f64::from(n);
        let mut r = t - f * P1;
        let mut w = f * P1T;
        let mut y0 = r - w;
        let lost = |y: f64| (ix >> 20) as i32 - ((high(y) >> 20) & 0x7ff) as i32;
        // near a whole quarter turn the first parts cancel: take more digits of pi
        if lost(y0) > 16 {
            let before = r;
            w = f * P2;
            r = before - w;
            w = f * P2T - ((before - r) - w);
            y0 = r - w;
            if lost(y0) > 49 {
                let before = r;
                w = f * P3;
                r = before - w;
                w = f * P3T - ((before - r) - w);
                y0 = r - w;
            }
        }
        (n, y0, (r - y0) - w)
    };
    if x < 0.0 { (-n, -y0, -y1) } else { (n, y0, y1) }
}

pub fn sin(x: f64) -> f64 {
    if high(x) & 0x7fff_ffff <= 0x3fe9_21fb {
        return kernel_sin(x, 0.0, false);
    }
    let (n, a, b) = quarters(x);
    match n & 3 {
        0 => kernel_sin(a, b, true),
        1 => kernel_cos(a, b),
        2 => -kernel_sin(a, b, true),
        _ => -kernel_cos(a, b),
    }
}

pub fn cos(x: f64) -> f64 {
    if high(x) & 0x7fff_ffff <= 0x3fe9_21fb {
        return kernel_cos(x, 0.0);
    }
    let (n, a, b) = quarters(x);
    match n & 3 {
        0 => kernel_cos(a, b),
        1 => -kernel_sin(a, b, true),
        2 => -kernel_cos(a, b),
        _ => kernel_sin(a, b, true),
    }
}

/// For the exponents used here (the result neither overflows nor vanishes).
pub fn exp(x: f64) -> f64 {
    const HI: f64 = 6.93147180369123816490e-01;
    const LO: f64 = 1.90821492927058770002e-10;
    const P: [f64; 5] = [1.66666666666666019037e-01, -2.77777777770154933936e-03, 6.61375632143793436117e-05, -1.65339022054652515390e-06, 4.13813679705723846039e-08];
    if !(-700.0..=700.0).contains(&x) {
        return x.exp();
    }
    let hx = high(x) & 0x7fff_ffff;
    let negative = x < 0.0;
    let (mut hi, mut lo, mut k) = (0.0, 0.0, 0i32);
    let mut r = x;
    if hx > 0x3fd6_2e42 {
        if hx < 0x3ff0_a2b2 {
            if x == 1.0 {
                return std::f64::consts::E;
            }
            (hi, lo, k) = if negative { (x + HI, -LO, -1) } else { (x - HI, LO, 1) };
        } else {
            k = (std::f64::consts::LOG2_E * x + if negative { -0.5 } else { 0.5 }) as i32;
            let t = f64::from(k);
            (hi, lo) = (x - t * HI, t * LO);
        }
        r = hi - lo;
    } else if hx < 0x3e30_0000 {
        return 1.0 + x;
    }
    let t = r * r;
    let c = r - t * (P[0] + t * (P[1] + t * (P[2] + t * (P[3] + t * P[4]))));
    if k == 0 {
        return 1.0 - ((r * c) / (c - 2.0) - r);
    }
    let y = 1.0 - ((lo - (r * c) / (2.0 - c)) - hi);
    y * f64::from_bits(((1023 + k) as u64) << 52)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn as_node_computes_them() {
        // Math.sin, Math.cos and Math.exp of Node 22, where the system's own are one bit off
        let cases: [(f64, u64, u64, u64); 4] = [
            (3976.499999999999, 0xbfe5f5a1ecc9f548, 0x3fe746b354e5186e, 0x416bf1abedb9e0c8),
            (-11100.099999999999, 0x3fe81b83f5e1046c, 0xbfe50b23722be754, 0x3fecf46d99d5598e),
            (-3352.9999999999995, 0x3fe978bc8d807fe2, 0xbfe35eb728a4e650, 0x3ec2f6053b982713),
            (-24040.2, 0xbfe5695fe1010dce, 0x3fe7c7f8b5e3ce08, 0x3fea330ad6164c64),
        ];
        for (x, s, c, e) in cases {
            assert_eq!((sin(x).to_bits(), cos(x).to_bits(), exp(x % 20.0).to_bits()), (s, c, e), "{x}");
        }
    }
}

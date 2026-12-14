//! The numbers a feed keeps about its own price. Integer only, no allocation, unit tested below.
//!
//! Prices are in units of 1e-15 USD, so a coin at $0.000000001 still has six digits.

/// One US dollar.
pub const USD: u128 = 1_000_000_000_000_000;
/// The largest price a feed accepts: ten billion dollars.
pub const MAX_PRICE: u128 = 10_000_000_000 * USD;
pub const PPM: u128 = 1_000_000;
const DAY_MS: u64 = 86_400_000;

/// A time-weighted average after `price` has held for `dt_ms`.
///
/// The share given to the price is `dt / (tau + dt)`. Callers pass the price that was in force
/// *during* the gap, not the one that just arrived, so a single odd print cannot move the average
/// until it has lasted.
pub fn average(avg: u128, price: u128, dt_ms: u64, tau_ms: u64) -> u128 {
    if avg == 0 {
        return price;
    }
    // After a day the old average has no say left anyway, and the cap keeps both products below
    // 1e34 for any price up to MAX_PRICE.
    let (dt, tau) = (dt_ms.min(DAY_MS) as u128, tau_ms.min(DAY_MS) as u128);
    if dt + tau == 0 {
        return avg;
    }
    (avg * tau + price * dt) / (tau + dt)
}

/// Distance between two prices in parts per million of `from`, capped at 100x.
pub fn gap_ppm(from: u128, to: u128) -> u64 {
    if from == 0 {
        return 0;
    }
    let d = from.abs_diff(to);
    (d.saturating_mul(PPM) / from).min(100 * PPM) as u64
}

/// Running variance of returns, per minute, in ppm squared.
///
/// Each move adds its square; old moves fade with `tau`. Quiet time lowers it.
pub fn variance(var: u128, move_ppm: u64, dt_ms: u64, tau_ms: u64) -> u128 {
    let (dt, tau) = (dt_ms as u128, tau_ms as u128);
    if dt + tau == 0 {
        return var;
    }
    let sq = (move_ppm as u128) * (move_ppm as u128);
    var.saturating_mul(tau).saturating_add(sq.saturating_mul(60_000)) / (tau + dt)
}

/// Typical move per minute in basis points.
pub fn jitter_bps(var: u128) -> u32 {
    (isqrt(var) / 100).min(u32::MAX as u128) as u32
}

pub fn isqrt(n: u128) -> u128 {
    if n < 2 {
        return n;
    }
    let mut x = 1u128 << (n.ilog2() / 2 + 1);
    loop {
        let y = (x + n / x) / 2;
        if y >= x {
            return x;
        }
        x = y;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const MIN: u64 = 60_000;

    #[test]
    fn average_starts_at_the_first_price_and_stays_between() {
        assert_eq!(average(0, 5 * USD, 1_000, MIN), 5 * USD);
        let a = average(10 * USD, 20 * USD, MIN, MIN);
        assert_eq!(a, 15 * USD);
        assert_eq!(average(10 * USD, 20 * USD, 0, MIN), 10 * USD);
    }

    #[test]
    fn average_reaches_a_price_that_lasts() {
        let mut a = USD;
        for _ in 0..1_200 {
            a = average(a, 2 * USD, 1_000, MIN);
        }
        assert!(gap_ppm(2 * USD, a) < 10, "{a}");
    }

    #[test]
    fn steady_price_has_no_jitter_and_jitter_fades() {
        assert_eq!(jitter_bps(variance(0, 0, 1_000, 5 * MIN)), 0);
        let shock = variance(0, 100_000, 1_000, 5 * MIN); // a 10% jump
        let later = (0..600).fold(shock, |v, _| variance(v, 0, 1_000, 5 * MIN));
        assert!(jitter_bps(shock) > 400 && jitter_bps(later) < jitter_bps(shock) / 2);
    }

    #[test]
    fn jitter_matches_a_known_walk() {
        // 0.1% every second is sqrt(60) * 10 bps = 77 bps a minute.
        let v = (0..5_000).fold(0, |v, _| variance(v, 1_000, 1_000, 5 * MIN));
        let j = jitter_bps(v);
        assert!((76..=78).contains(&j), "{j}");
    }

    #[test]
    fn extremes_do_not_overflow() {
        average(MAX_PRICE, MAX_PRICE, u64::MAX, u64::MAX / 2);
        gap_ppm(1, MAX_PRICE);
        variance(u128::MAX, u64::MAX, u64::MAX, u64::MAX);
        assert_eq!(isqrt(u128::MAX), (1u128 << 64) - 1);
        assert_eq!(isqrt(99), 9);
        assert_eq!(isqrt(100), 10);
    }
}

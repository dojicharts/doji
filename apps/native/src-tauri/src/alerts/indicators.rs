use super::days::{day_in_zone, is_weekend};
use super::lines::{Direction, side_change};
use super::plan::{AverageKind, IndicatorKind, PlannedAverage, PlannedIndicator};

pub const RSI_LENGTH: usize = 14;

fn to_rsi(average_gain: f64, average_loss: f64) -> f64 {
    if average_loss == 0.0 {
        100.0
    } else if average_gain == 0.0 {
        0.0
    } else {
        100.0 - 100.0 / (1.0 + average_gain / average_loss)
    }
}

pub fn rsi(closes: &[f64], length: usize) -> Vec<Option<f64>> {
    let mut out = vec![None; closes.len()];
    if length == 0 || closes.len() <= length {
        return out;
    }
    let size = length as f64;
    let (mut gain, mut loss) = (0.0, 0.0);
    for index in 1..=length {
        let change = closes[index] - closes[index - 1];
        gain += change.max(0.0) / size;
        loss += (-change).max(0.0) / size;
    }
    out[length] = Some(to_rsi(gain, loss));
    for index in length + 1..closes.len() {
        let change = closes[index] - closes[index - 1];
        gain = (gain * (size - 1.0) + change.max(0.0)) / size;
        loss = (loss * (size - 1.0) + (-change).max(0.0)) / size;
        out[index] = Some(to_rsi(gain, loss));
    }
    out
}

pub fn sma(values: &[Option<f64>], length: usize) -> Vec<Option<f64>> {
    let (mut sum, mut gaps) = (0.0, 0i64);
    values
        .iter()
        .enumerate()
        .map(|(index, value)| {
            let leaving = if index >= length {
                Some(values[index - length])
            } else {
                None
            };
            match value {
                None => gaps += 1,
                Some(value) => sum += value,
            }
            match leaving {
                Some(None) => gaps -= 1,
                Some(Some(leaving)) => sum -= leaving,
                None => {}
            }
            if index + 1 < length || gaps > 0 {
                None
            } else {
                Some(sum / length as f64)
            }
        })
        .collect()
}

pub fn ema(values: &[Option<f64>], length: usize) -> Vec<Option<f64>> {
    let weight = 2.0 / (length as f64 + 1.0);
    let mut seed: Vec<f64> = Vec::new();
    let mut current: Option<f64> = None;
    values
        .iter()
        .map(|value| {
            let value = (*value)?;
            if let Some(previous) = current {
                let next = value * weight + previous * (1.0 - weight);
                current = Some(next);
                return Some(next);
            }
            seed.push(value);
            if seed.len() < length {
                return None;
            }
            let start = seed.iter().sum::<f64>() / length as f64;
            current = Some(start);
            current
        })
        .collect()
}

#[derive(Debug, Clone, PartialEq)]
pub struct LiveCloses {
    pub closes: Vec<f64>,
    pub previous: f64,
}

pub fn with_live_price(closes: &[f64], last_day: &str, price: f64, today: &str) -> LiveCloses {
    if last_day == today {
        let kept = &closes[..closes.len().saturating_sub(1)];
        let mut live = kept.to_vec();
        live.push(price);
        let previous = if closes.len() >= 2 {
            closes[closes.len() - 2]
        } else {
            price
        };
        LiveCloses {
            closes: live,
            previous,
        }
    } else {
        let mut live = closes.to_vec();
        live.push(price);
        LiveCloses {
            closes: live,
            previous: closes.last().copied().unwrap_or(price),
        }
    }
}

pub fn session_day(last_day: &str, zone: Option<&str>, now_ms: i64, every_day: bool) -> String {
    let Some(zone) = zone.filter(|zone| !zone.is_empty()) else {
        return last_day.to_string();
    };
    let day = day_in_zone(zone, now_ms);
    if day.as_str() > last_day && (every_day || !is_weekend(&day)) {
        day
    } else {
        last_day.to_string()
    }
}

fn average_of(average: &PlannedAverage, closes: &[f64]) -> Option<f64> {
    let values: Vec<Option<f64>> = closes.iter().map(|close| Some(*close)).collect();
    let line = match average.kind {
        AverageKind::Ema => ema(&values, average.length),
        AverageKind::Sma => sma(&values, average.length),
    };
    line.last().copied().flatten()
}

fn average_for<'a>(
    alert: &PlannedIndicator,
    averages: &'a [PlannedAverage],
) -> Option<&'a PlannedAverage> {
    averages
        .iter()
        .find(|average| Some(&average.id) == alert.average_id.as_ref())
}

pub fn reading(
    alert: &PlannedIndicator,
    live: &LiveCloses,
    averages: &[PlannedAverage],
) -> Option<f64> {
    let price = *live.closes.last()?;
    match alert.kind {
        IndicatorKind::Rsi => {
            let strength = rsi(&live.closes, RSI_LENGTH).last().copied().flatten()?;
            Some(strength - alert.value)
        }
        IndicatorKind::Average => {
            let level = average_of(average_for(alert, averages)?, &live.closes)?;
            Some(price - level)
        }
        IndicatorKind::Move => (live.previous > 0.0)
            .then(|| ((price - live.previous) / live.previous * 100.0).abs() - alert.value),
    }
}

pub fn level_of(alert: &PlannedIndicator, live: &LiveCloses, averages: &[PlannedAverage]) -> f64 {
    if alert.kind != IndicatorKind::Average {
        return alert.value;
    }
    average_for(alert, averages)
        .and_then(|average| average_of(average, &live.closes))
        .unwrap_or(0.0)
}

#[derive(Debug, Clone, PartialEq)]
pub struct IndicatorHit {
    pub alert_id: String,
    pub level: f64,
    pub price: f64,
    pub direction: Direction,
}

pub fn judge_one(
    alert: &PlannedIndicator,
    before: Option<f64>,
    reading: f64,
    live: &LiveCloses,
    averages: &[PlannedAverage],
) -> Option<IndicatorHit> {
    if !alert.armed {
        return None;
    }
    let price = *live.closes.last()?;
    if alert.kind == IndicatorKind::Move {
        if !(before.is_none_or(|earlier| earlier < 0.0) && reading >= 0.0) {
            return None;
        }
        let direction = if price >= live.previous {
            Direction::Up
        } else {
            Direction::Down
        };
        return Some(IndicatorHit {
            alert_id: alert.id.clone(),
            level: alert.value,
            price,
            direction,
        });
    }
    let direction = side_change(before?, reading)?;
    Some(IndicatorHit {
        alert_id: alert.id.clone(),
        level: level_of(alert, live, averages),
        price,
        direction,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn some(values: &[f64]) -> Vec<Option<f64>> {
        values.iter().map(|value| Some(*value)).collect()
    }

    #[test]
    fn should_give_the_rsi_of_a_known_series() {
        let rising: Vec<f64> = (0..20).map(f64::from).collect();
        assert_eq!(rsi(&rising, 14)[14], Some(100.0));
        assert_eq!(rsi(&rising, 14)[13], None);
        let falling: Vec<f64> = (0..20).rev().map(f64::from).collect();
        assert_eq!(rsi(&falling, 14)[19], Some(0.0));
        assert_eq!(rsi(&[1.0, 2.0], 14), vec![None, None]);
    }

    #[test]
    fn should_smooth_the_rsi_after_the_first_window() {
        let mut closes: Vec<f64> = (0..15).map(|index| 100.0 + f64::from(index)).collect();
        closes.push(110.0);
        let value = rsi(&closes, 14)[15].unwrap();
        let expected_gain = (1.0 * 13.0) / 14.0;
        let expected_loss = 4.0 / 14.0;
        let expected = 100.0 - 100.0 / (1.0 + expected_gain / expected_loss);
        assert!((value - expected).abs() < 1e-9, "{value} {expected}");
    }

    #[test]
    fn should_average_with_sma() {
        let line = sma(&some(&[1.0, 2.0, 3.0, 4.0]), 2);
        assert_eq!(line, vec![None, Some(1.5), Some(2.5), Some(3.5)]);
        assert_eq!(
            sma(&[Some(1.0), None, Some(3.0)], 2),
            vec![None, None, None]
        );
    }

    #[test]
    fn should_average_with_ema() {
        let line = ema(&some(&[1.0, 2.0, 3.0, 4.0]), 2);
        assert_eq!(line[0], None);
        assert_eq!(line[1], Some(1.5));
        let weight = 2.0 / 3.0;
        assert_eq!(line[2], Some(3.0 * weight + 1.5 * (1.0 - weight)));
    }

    #[test]
    fn should_replace_or_add_the_live_price() {
        let same = with_live_price(&[1.0, 2.0, 3.0], "2026-12-03", 9.0, "2026-12-03");
        assert_eq!(same.closes, vec![1.0, 2.0, 9.0]);
        assert_eq!(same.previous, 2.0);
        let next = with_live_price(&[1.0, 2.0, 3.0], "2026-12-03", 9.0, "2026-12-04");
        assert_eq!(next.closes, vec![1.0, 2.0, 3.0, 9.0]);
        assert_eq!(next.previous, 3.0);
        let alone = with_live_price(&[5.0], "2026-12-03", 9.0, "2026-12-03");
        assert_eq!(alone.previous, 9.0);
    }

    #[test]
    fn should_tell_the_session_day_of_a_stock_and_of_crypto() {
        let saturday_noon_utc = 1_796_472_000_000;
        assert_eq!(
            session_day(
                "2026-12-04",
                Some("America/New_York"),
                saturday_noon_utc,
                false
            ),
            "2026-12-04"
        );
        assert_eq!(
            session_day("2026-12-04", Some("UTC"), saturday_noon_utc, true),
            "2026-12-05"
        );
        assert_eq!(
            session_day("2026-12-04", None, saturday_noon_utc, true),
            "2026-12-04"
        );
        let monday_noon_utc = 1_796_644_800_000;
        assert_eq!(
            session_day("2026-12-04", Some("UTC"), monday_noon_utc, false),
            "2026-12-07"
        );
    }

    fn alert(kind: IndicatorKind, value: f64) -> PlannedIndicator {
        PlannedIndicator {
            symbol: "AAPL".into(),
            id: "i".into(),
            place: String::new(),
            kind,
            value,
            average_id: Some("s".into()),
            armed: true,
            label: String::new(),
        }
    }

    fn averages() -> Vec<PlannedAverage> {
        vec![PlannedAverage {
            id: "s".into(),
            kind: AverageKind::Sma,
            length: 2,
        }]
    }

    #[test]
    fn should_read_the_distance_to_an_average_and_to_a_day_move() {
        let live = LiveCloses {
            closes: vec![10.0, 12.0],
            previous: 10.0,
        };
        assert_eq!(
            reading(&alert(IndicatorKind::Average, 0.0), &live, &averages()),
            Some(1.0)
        );
        assert_eq!(
            reading(&alert(IndicatorKind::Move, 5.0), &live, &averages()),
            Some(15.0)
        );
        assert_eq!(
            reading(&alert(IndicatorKind::Average, 0.0), &live, &[]),
            None
        );
        assert_eq!(
            level_of(&alert(IndicatorKind::Average, 0.0), &live, &averages()),
            11.0
        );
        assert_eq!(
            level_of(&alert(IndicatorKind::Rsi, 70.0), &live, &averages()),
            70.0
        );
    }

    #[test]
    fn should_fire_a_day_move_on_the_first_reading() {
        let live = LiveCloses {
            closes: vec![10.0, 9.0],
            previous: 10.0,
        };
        let move_alert = alert(IndicatorKind::Move, 5.0);
        let reading = reading(&move_alert, &live, &[]).unwrap();
        let hit = judge_one(&move_alert, None, reading, &live, &[]).unwrap();
        assert_eq!(hit.direction, Direction::Down);
        assert_eq!(hit.level, 5.0);
        assert!(judge_one(&move_alert, Some(reading), reading, &live, &[]).is_none());
    }

    #[test]
    fn should_wait_for_a_second_reading_to_fire_a_crossing() {
        let live = LiveCloses {
            closes: vec![10.0, 12.0],
            previous: 10.0,
        };
        let crossing = alert(IndicatorKind::Average, 0.0);
        assert!(judge_one(&crossing, None, 1.0, &live, &averages()).is_none());
        let hit = judge_one(&crossing, Some(-1.0), 1.0, &live, &averages()).unwrap();
        assert_eq!(hit.direction, Direction::Up);
        assert_eq!(hit.level, 11.0);
        let mut unarmed = crossing;
        unarmed.armed = false;
        assert!(judge_one(&unarmed, Some(-1.0), 1.0, &live, &averages()).is_none());
    }
}

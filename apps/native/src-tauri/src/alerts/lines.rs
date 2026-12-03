use super::days::{days_between, weekdays_between};
use super::plan::{LineKind, PlannedLine};

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Direction {
    Up,
    Down,
}

impl Direction {
    pub fn as_str(self) -> &'static str {
        match self {
            Direction::Up => "up",
            Direction::Down => "down",
        }
    }
}

pub fn trades_every_day(symbol: &str) -> bool {
    let symbol = symbol.trim();
    let Some((base, quote)) = symbol.split_once('-') else {
        return false;
    };
    let plain = |part: &str, lengths: std::ops::RangeInclusive<usize>| {
        lengths.contains(&part.len()) && part.bytes().all(|byte| byte.is_ascii_alphanumeric())
    };
    let letters = |part: &str| part.bytes().all(|byte| byte.is_ascii_alphabetic());
    plain(base, 2..=10) && (3..=4).contains(&quote.len()) && letters(quote)
}

fn trend_level(line: &PlannedLine, today: &str, every_day: bool) -> Option<f64> {
    let (p1, p2) = (line.p1.as_ref()?, line.p2.as_ref()?);
    let between = if every_day {
        days_between
    } else {
        weekdays_between
    };
    let (left, right) = if p1.date <= p2.date {
        (p1, p2)
    } else {
        (p2, p1)
    };
    let span = between(&left.date, &right.date);
    if today < left.date.as_str()
        || (today > right.date.as_str() && line.extend_right != Some(true))
    {
        return None;
    }
    if span == 0.0 {
        return Some(right.value);
    }
    Some(left.value + ((right.value - left.value) * between(&left.date, today)) / span)
}

pub fn levels(line: &PlannedLine, today: &str, every_day: bool) -> Vec<f64> {
    match line.kind {
        LineKind::Position => match (&line.p1, line.target, line.stop) {
            (Some(start), Some(target), Some(stop)) if today >= start.date.as_str() => {
                vec![target, stop]
            }
            _ => Vec::new(),
        },
        LineKind::Hline => match line.value {
            Some(value) if !line.from.as_deref().is_some_and(|from| today < from) => vec![value],
            _ => Vec::new(),
        },
        LineKind::Trend => trend_level(line, today, every_day).into_iter().collect(),
    }
}

pub fn is_live(line: &PlannedLine, today: &str) -> bool {
    let expired = line.until.as_deref().is_some_and(|until| today > until);
    let fired_today = line.repeat && line.fired_on.as_deref() == Some(today);
    !expired && !fired_today
}

pub fn side_change(before: f64, after: f64) -> Option<Direction> {
    if before < 0.0 && after >= 0.0 {
        Some(Direction::Up)
    } else if before > 0.0 && after <= 0.0 {
        Some(Direction::Down)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::super::plan::LinePoint;
    use super::*;

    fn line(kind: LineKind) -> PlannedLine {
        PlannedLine {
            symbol: "AAPL".into(),
            id: "l".into(),
            place: String::new(),
            kind,
            value: None,
            from: None,
            p1: None,
            p2: None,
            extend_right: None,
            target: None,
            stop: None,
            repeat: false,
            until: None,
            fired_on: None,
            text: None,
        }
    }

    fn point(date: &str, value: f64) -> Option<LinePoint> {
        Some(LinePoint {
            date: date.into(),
            value,
        })
    }

    #[test]
    fn should_tell_the_symbols_that_trade_every_day() {
        assert!(trades_every_day("BTC-USD"));
        assert!(trades_every_day(" eth-usdt "));
        assert!(!trades_every_day("AAPL"));
        assert!(!trades_every_day("BRK-B"));
        assert!(!trades_every_day("EURUSD=X"));
        assert!(!trades_every_day("BTC-US1"));
        assert!(!trades_every_day("A-USD"));
    }

    #[test]
    fn should_give_the_level_of_a_horizontal_line_from_its_date() {
        let mut hline = line(LineKind::Hline);
        hline.value = Some(10.0);
        assert_eq!(levels(&hline, "2026-01-05", false), vec![10.0]);
        hline.from = Some("2026-02-01".into());
        assert!(levels(&hline, "2026-01-05", false).is_empty());
        assert_eq!(levels(&hline, "2026-02-01", false), vec![10.0]);
    }

    #[test]
    fn should_follow_a_trend_line_on_weekdays_or_every_day() {
        let mut trend = line(LineKind::Trend);
        trend.p1 = point("2026-12-04", 100.0);
        trend.p2 = point("2026-12-08", 102.0);
        assert_eq!(levels(&trend, "2026-12-07", false), vec![101.0]);
        assert_eq!(
            levels(&trend, "2026-12-07", true),
            vec![100.0 + 2.0 * 3.0 / 4.0]
        );
        assert!(levels(&trend, "2026-12-03", false).is_empty());
        assert!(levels(&trend, "2026-12-09", false).is_empty());
        trend.extend_right = Some(true);
        assert_eq!(levels(&trend, "2026-12-09", false), vec![103.0]);
    }

    #[test]
    fn should_give_the_level_of_a_trend_line_whose_points_come_in_reverse() {
        let mut trend = line(LineKind::Trend);
        trend.p1 = point("2026-12-08", 102.0);
        trend.p2 = point("2026-12-04", 100.0);
        assert_eq!(levels(&trend, "2026-12-07", false), vec![101.0]);
    }

    #[test]
    fn should_give_the_target_and_the_stop_of_a_position_once_it_starts() {
        let mut position = line(LineKind::Position);
        position.p1 = point("2026-12-04", 100.0);
        position.target = Some(110.0);
        position.stop = Some(95.0);
        assert!(levels(&position, "2026-12-03", false).is_empty());
        assert_eq!(levels(&position, "2026-12-04", false), vec![110.0, 95.0]);
    }

    #[test]
    fn should_tell_when_a_line_is_live() {
        let mut once = line(LineKind::Hline);
        assert!(is_live(&once, "2026-12-03"));
        once.until = Some("2026-12-02".into());
        assert!(!is_live(&once, "2026-12-03"));
        once.until = Some("2026-12-03".into());
        assert!(is_live(&once, "2026-12-03"));
        once.until = None;
        once.repeat = true;
        once.fired_on = Some("2026-12-03".into());
        assert!(!is_live(&once, "2026-12-03"));
        assert!(is_live(&once, "2026-12-04"));
    }

    #[test]
    fn should_not_cross_when_the_price_only_touches_the_level() {
        assert_eq!(side_change(-1.0, 0.0), Some(Direction::Up));
        assert_eq!(side_change(1.0, 0.0), Some(Direction::Down));
        assert_eq!(side_change(0.0, 1.0), None);
        assert_eq!(side_change(0.0, -1.0), None);
        assert_eq!(side_change(1.0, 2.0), None);
    }
}

use std::collections::{HashMap, HashSet};

use super::indicators::{IndicatorHit, judge_one, reading, session_day, with_live_price};
use super::lines::{Direction, is_live, levels, side_change, trades_every_day};
use super::plan::{AlertPlan, Daily, FiredElsewhere, IndicatorKind};

#[derive(Debug, Clone, PartialEq)]
pub struct Hit {
    pub symbol: String,
    pub drawing_id: Option<String>,
    pub alert_id: Option<String>,
    pub level: f64,
    pub price: f64,
    pub direction: Direction,
    pub text: Option<String>,
    pub label: Option<String>,
}

#[derive(Debug, Clone)]
struct Seen {
    price: f64,
    day: String,
}

#[derive(Default)]
pub struct Watcher {
    plan: AlertPlan,
    closes: HashMap<String, Daily>,
    seen: HashMap<String, Seen>,
    places: HashMap<String, String>,
    readings: HashMap<String, f64>,
    heard: HashMap<String, (f64, String)>,
}

fn is_pending(pending: &[FiredElsewhere], id: &str, repeat: bool, today: &str) -> bool {
    pending
        .iter()
        .any(|fired| fired.drawing_id.as_deref() == Some(id) && (!repeat || fired.day == today))
}

impl Watcher {
    pub fn set_plan(&mut self, plan: AlertPlan) {
        let line_ids: HashSet<&str> = plan.lines.iter().map(|line| line.id.as_str()).collect();
        let indicator_ids: HashSet<&str> = plan
            .indicators
            .iter()
            .map(|alert| alert.id.as_str())
            .collect();
        self.seen.retain(|id, _| line_ids.contains(id.as_str()));
        self.places
            .retain(|id, _| line_ids.contains(id.as_str()) || indicator_ids.contains(id.as_str()));
        for line in &plan.lines {
            if self.places.get(&line.id) != Some(&line.place) {
                self.seen.remove(&line.id);
                self.places.insert(line.id.clone(), line.place.clone());
            }
        }
        for alert in &plan.indicators {
            if self.places.get(&alert.id) != Some(&alert.place) {
                let prefix = format!("{}:{}:", alert.symbol, alert.id);
                self.readings.retain(|key, _| !key.starts_with(&prefix));
                self.places.insert(alert.id.clone(), alert.place.clone());
            }
        }
        let watched: HashSet<String> = plan
            .lines
            .iter()
            .map(|line| line.symbol.clone())
            .chain(plan.indicators.iter().map(|alert| alert.symbol.clone()))
            .collect();
        self.readings.retain(|key, _| {
            !key.ends_with(':') || watched.contains(key.split(':').next().unwrap_or_default())
        });
        self.heard.retain(|symbol, _| watched.contains(symbol));
        self.plan = plan;
    }

    pub fn set_closes(&mut self, symbol: &str, daily: Option<Daily>) {
        match daily {
            Some(daily) => {
                self.closes.insert(symbol.to_string(), daily);
            }
            None => {
                self.closes.remove(symbol);
            }
        }
    }

    pub fn chat(&self) -> Option<&str> {
        self.plan.chat.as_deref()
    }

    pub fn symbols(&self) -> Vec<String> {
        let mut symbols: Vec<String> = self
            .plan
            .lines
            .iter()
            .map(|line| line.symbol.clone())
            .chain(
                self.plan
                    .indicators
                    .iter()
                    .map(|alert| alert.symbol.clone()),
            )
            .collect();
        symbols.sort();
        symbols.dedup();
        symbols
    }

    pub fn count(&self) -> usize {
        self.plan.lines.len()
            + self
                .plan
                .indicators
                .iter()
                .filter(|alert| alert.armed)
                .count()
    }

    pub fn judge(
        &mut self,
        prices: &[(String, f64)],
        now_ms: i64,
        today: &str,
        pending: &[FiredElsewhere],
    ) -> Vec<Hit> {
        let watched = self.symbols();
        let mut hits = Vec::new();
        for (symbol, price) in prices {
            if !watched.contains(symbol) {
                continue;
            }
            hits.extend(self.judge_lines(symbol, *price, today, pending));
            hits.extend(self.judge_indicators(symbol, *price, now_ms, today, pending));
        }
        hits
    }

    fn judge_lines(
        &mut self,
        symbol: &str,
        price: f64,
        today: &str,
        pending: &[FiredElsewhere],
    ) -> Vec<Hit> {
        let every_day = trades_every_day(symbol);
        let mut hits = Vec::new();
        for line in self.plan.lines.iter().filter(|line| line.symbol == symbol) {
            let previous = self.seen.get(&line.id);
            if let Some(previous) = previous
                && is_live(line, today)
                && !is_pending(pending, &line.id, line.repeat, today)
            {
                let before = levels(line, &previous.day, every_day);
                let crossings = levels(line, today, every_day)
                    .into_iter()
                    .enumerate()
                    .filter_map(|(index, level)| {
                        let earlier = before.get(index)?;
                        let direction = side_change(previous.price - earlier, price - level)?;
                        Some((level, direction))
                    });
                let mut reached: Option<(f64, Direction)> = None;
                for (level, direction) in crossings {
                    let nearer = reached
                        .is_none_or(|(held, _)| (price - level).abs() < (price - held).abs());
                    if nearer {
                        reached = Some((level, direction));
                    }
                }
                if let Some((level, direction)) = reached {
                    hits.push(Hit {
                        symbol: symbol.to_string(),
                        drawing_id: Some(line.id.clone()),
                        alert_id: None,
                        level,
                        price,
                        direction,
                        text: line.text.clone().filter(|text| !text.is_empty()),
                        label: None,
                    });
                }
            }
        }
        let ids: Vec<String> = self
            .plan
            .lines
            .iter()
            .filter(|line| line.symbol == symbol)
            .map(|line| line.id.clone())
            .collect();
        for id in ids {
            self.seen.insert(
                id,
                Seen {
                    price,
                    day: today.to_string(),
                },
            );
        }
        hits
    }

    fn keep_closes_current(&mut self, symbol: &str, session: &str) {
        let Some(daily) = self.closes.get_mut(symbol) else {
            return;
        };
        if let Some((last_price, last_session)) = self.heard.get(symbol).cloned()
            && last_session.as_str() < session
        {
            if daily.last_day == last_session {
                if let Some(close) = daily.closes.last_mut() {
                    *close = last_price;
                }
            } else if daily.last_day < last_session {
                daily.closes.push(last_price);
                daily.last_day = last_session;
            }
        }
    }

    fn judge_indicators(
        &mut self,
        symbol: &str,
        price: f64,
        now_ms: i64,
        today: &str,
        pending: &[FiredElsewhere],
    ) -> Vec<Hit> {
        let alerts: Vec<_> = self
            .plan
            .indicators
            .iter()
            .filter(|alert| alert.symbol == symbol)
            .cloned()
            .collect();
        if alerts.is_empty() {
            return Vec::new();
        }
        let Some(daily) = self.closes.get(symbol).cloned() else {
            return Vec::new();
        };
        if daily.closes.is_empty() {
            return Vec::new();
        }
        let every_day = daily.every_day.unwrap_or(false);
        let session = session_day(
            &daily.last_day,
            daily.timezone.as_deref(),
            now_ms,
            every_day,
        );
        self.keep_closes_current(symbol, &session);
        self.heard
            .insert(symbol.to_string(), (price, session.clone()));
        let daily = self.closes.get(symbol).cloned().unwrap_or(daily);
        let session = session_day(
            &daily.last_day,
            daily.timezone.as_deref(),
            now_ms,
            every_day,
        );
        let live = with_live_price(&daily.closes, &daily.last_day, price, &session);
        let averages = self.plan.averages.clone();
        let mut hits = Vec::new();
        for alert in &alerts {
            let day = if alert.kind == IndicatorKind::Move {
                today
            } else {
                ""
            };
            let key = format!("{symbol}:{}:{day}", alert.id);
            let Some(value) = reading(alert, &live, &averages) else {
                continue;
            };
            let before = self.readings.insert(key, value);
            if let Some(IndicatorHit {
                alert_id,
                level,
                price,
                direction,
            }) = judge_one(alert, before, value, &live, &averages)
            {
                let held = pending
                    .iter()
                    .any(|fired| fired.alert_id.as_deref() == Some(alert_id.as_str()));
                if !held {
                    hits.push(Hit {
                        symbol: symbol.to_string(),
                        drawing_id: None,
                        alert_id: Some(alert_id),
                        level,
                        price,
                        direction,
                        text: None,
                        label: Some(alert.label.clone()),
                    });
                }
            }
        }
        hits
    }
}

#[cfg(test)]
mod tests {
    use super::super::plan::{
        AlertEvent, AverageKind, IndicatorKind, LineKind, LinePoint, PlannedAverage,
        PlannedIndicator, PlannedLine,
    };
    use super::*;

    const DAY: &str = "2026-12-03";
    const NEXT: &str = "2026-12-04";

    fn hline(id: &str, value: f64) -> PlannedLine {
        PlannedLine {
            symbol: "AAPL".into(),
            id: id.into(),
            place: format!("hline {value}"),
            kind: LineKind::Hline,
            value: Some(value),
            from: None,
            p1: None,
            p2: None,
            extend_right: None,
            target: None,
            stop: None,
            repeat: false,
            until: None,
            fired_on: None,
            text: Some("hola".into()),
        }
    }

    fn plan_of(lines: Vec<PlannedLine>) -> AlertPlan {
        AlertPlan {
            chat: None,
            lines,
            ..AlertPlan::default()
        }
    }

    fn price(value: f64) -> Vec<(String, f64)> {
        vec![("AAPL".to_string(), value)]
    }

    fn fired(id: &str, day: &str) -> FiredElsewhere {
        FiredElsewhere {
            event: AlertEvent {
                id: format!("event-{id}"),
                symbol: "AAPL".into(),
                level: 10.0,
                price: 11.0,
                direction: "up".into(),
                at: "2026-12-03T10:00:00.000Z".into(),
                text: None,
                label: None,
                telegram: None,
            },
            drawing_id: Some(id.into()),
            alert_id: None,
            day: day.into(),
        }
    }

    #[test]
    fn should_use_the_first_price_only_as_the_starting_point() {
        let mut watcher = Watcher::default();
        watcher.set_plan(plan_of(vec![hline("a", 10.0)]));
        assert!(watcher.judge(&price(11.0), 0, DAY, &[]).is_empty());
        assert!(watcher.judge(&price(9.0), 0, DAY, &[]).len() == 1);
    }

    #[test]
    fn should_carry_the_text_and_the_nearest_level_of_a_hit() {
        let mut watcher = Watcher::default();
        watcher.set_plan(plan_of(vec![hline("a", 10.0)]));
        watcher.judge(&price(9.0), 0, DAY, &[]);
        let hits = watcher.judge(&price(10.5), 0, DAY, &[]);
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].drawing_id.as_deref(), Some("a"));
        assert_eq!(hits[0].level, 10.0);
        assert_eq!(hits[0].text.as_deref(), Some("hola"));
        assert_eq!(hits[0].direction, Direction::Up);
    }

    #[test]
    fn should_choose_the_nearest_level_of_a_position() {
        let mut position = hline("p", 0.0);
        position.kind = LineKind::Position;
        position.value = None;
        position.p1 = Some(LinePoint {
            date: DAY.into(),
            value: 100.0,
        });
        position.target = Some(110.0);
        position.stop = Some(105.0);
        let mut watcher = Watcher::default();
        watcher.set_plan(plan_of(vec![position]));
        watcher.judge(&price(100.0), 0, DAY, &[]);
        let hits = watcher.judge(&price(111.0), 0, DAY, &[]);
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].level, 110.0);
    }

    #[test]
    fn should_start_fresh_when_a_line_is_new_or_its_place_changes() {
        let mut watcher = Watcher::default();
        watcher.set_plan(plan_of(vec![hline("a", 10.0)]));
        watcher.judge(&price(9.0), 0, DAY, &[]);
        let mut moved = hline("a", 9.5);
        moved.place = "moved".into();
        watcher.set_plan(plan_of(vec![moved]));
        assert!(watcher.judge(&price(10.0), 0, DAY, &[]).is_empty());
        assert_eq!(watcher.judge(&price(9.0), 0, DAY, &[]).len(), 1);
        watcher.set_plan(plan_of(vec![hline("a", 9.5), hline("b", 20.0)]));
        assert!(watcher.judge(&price(21.0), 0, DAY, &[]).is_empty());
    }

    #[test]
    fn should_keep_the_last_price_when_the_same_plan_comes_again() {
        let mut watcher = Watcher::default();
        let plan = plan_of(vec![hline("a", 10.0)]);
        watcher.set_plan(plan.clone());
        watcher.judge(&price(9.0), 0, DAY, &[]);
        watcher.set_plan(plan);
        assert_eq!(watcher.judge(&price(11.0), 0, DAY, &[]).len(), 1);
    }

    #[test]
    fn should_not_judge_a_once_line_while_its_event_is_pending() {
        let mut watcher = Watcher::default();
        watcher.set_plan(plan_of(vec![hline("a", 10.0)]));
        watcher.judge(&price(9.0), 0, DAY, &[]);
        let pending = [fired("a", DAY)];
        assert!(watcher.judge(&price(11.0), 0, DAY, &pending).is_empty());
        assert!(watcher.judge(&price(9.0), 0, DAY, &pending).is_empty());
        assert_eq!(watcher.judge(&price(11.0), 0, DAY, &[]).len(), 1);
    }

    #[test]
    fn should_judge_an_every_cross_line_again_the_next_day() {
        let mut every = hline("a", 10.0);
        every.repeat = true;
        let mut watcher = Watcher::default();
        watcher.set_plan(plan_of(vec![every]));
        watcher.judge(&price(9.0), 0, DAY, &[]);
        let pending = [fired("a", DAY)];
        assert!(watcher.judge(&price(11.0), 0, DAY, &pending).is_empty());
        assert!(watcher.judge(&price(9.0), 0, NEXT, &pending).len() == 1);
    }

    #[test]
    fn should_not_judge_a_line_fired_today_or_past_its_until() {
        let mut fired_today = hline("a", 10.0);
        fired_today.repeat = true;
        fired_today.fired_on = Some(DAY.into());
        let mut expired = hline("b", 10.0);
        expired.until = Some("2026-12-02".into());
        let mut watcher = Watcher::default();
        watcher.set_plan(plan_of(vec![fired_today, expired]));
        watcher.judge(&price(9.0), 0, DAY, &[]);
        assert!(watcher.judge(&price(11.0), 0, DAY, &[]).is_empty());
    }

    #[test]
    fn should_forget_a_symbol_that_is_no_longer_watched() {
        let mut watcher = Watcher::default();
        watcher.set_plan(plan_of(vec![hline("a", 10.0)]));
        watcher.judge(&price(9.0), 0, DAY, &[]);
        watcher.set_plan(plan_of(Vec::new()));
        assert!(watcher.symbols().is_empty());
        assert!(watcher.judge(&price(11.0), 0, DAY, &[]).is_empty());
        watcher.set_plan(plan_of(vec![hline("a", 10.0)]));
        assert!(watcher.judge(&price(11.0), 0, DAY, &[]).is_empty());
    }

    #[test]
    fn should_not_judge_a_symbol_it_does_not_watch() {
        let mut watcher = Watcher::default();
        watcher.set_plan(plan_of(vec![hline("a", 10.0)]));
        let other = vec![("MSFT".to_string(), 1.0)];
        assert!(watcher.judge(&other, 0, DAY, &[]).is_empty());
    }

    #[test]
    fn should_count_the_armed_alerts_and_the_symbols() {
        let mut watcher = Watcher::default();
        watcher.set_plan(plan_of(vec![hline("a", 10.0), hline("b", 11.0)]));
        assert_eq!(watcher.count(), 2);
        assert_eq!(watcher.symbols(), vec!["AAPL".to_string()]);
    }

    fn indicator(id: &str, kind: IndicatorKind, value: f64) -> PlannedIndicator {
        PlannedIndicator {
            symbol: "AAPL".into(),
            id: id.into(),
            place: id.into(),
            kind,
            value,
            average_id: Some("s".into()),
            armed: true,
            label: "label".into(),
        }
    }

    fn indicator_plan(alerts: Vec<PlannedIndicator>) -> AlertPlan {
        AlertPlan {
            chat: Some("mark".into()),
            lines: Vec::new(),
            indicators: alerts,
            averages: vec![PlannedAverage {
                id: "s".into(),
                kind: AverageKind::Sma,
                length: 2,
            }],
        }
    }

    fn daily(closes: &[f64], last_day: &str) -> Daily {
        Daily {
            closes: closes.to_vec(),
            last_day: last_day.into(),
            timezone: Some("UTC".into()),
            every_day: Some(false),
        }
    }

    const NOON: i64 = 1_796_299_200_000;

    #[test]
    fn should_not_judge_an_indicator_alert_without_closes() {
        let mut watcher = Watcher::default();
        watcher.set_plan(indicator_plan(vec![indicator(
            "m",
            IndicatorKind::Move,
            1.0,
        )]));
        assert!(watcher.judge(&price(50.0), NOON, DAY, &[]).is_empty());
        watcher.set_closes("AAPL", Some(daily(&[], DAY)));
        assert!(watcher.judge(&price(50.0), NOON, DAY, &[]).is_empty());
    }

    #[test]
    fn should_fire_a_crossing_of_an_average_with_its_label() {
        let mut watcher = Watcher::default();
        watcher.set_plan(indicator_plan(vec![indicator(
            "c",
            IndicatorKind::Average,
            0.0,
        )]));
        watcher.set_closes("AAPL", Some(daily(&[10.0, 10.0, 10.0], DAY)));
        assert!(watcher.judge(&price(9.0), NOON, DAY, &[]).is_empty());
        let hits = watcher.judge(&price(12.0), NOON, DAY, &[]);
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].alert_id.as_deref(), Some("c"));
        assert_eq!(hits[0].label.as_deref(), Some("label"));
        assert_eq!(hits[0].direction, Direction::Up);
        assert_eq!(hits[0].level, 11.0);
    }

    #[test]
    fn should_keep_an_indicator_alert_silent_while_its_event_is_pending() {
        let mut watcher = Watcher::default();
        watcher.set_plan(indicator_plan(vec![indicator(
            "c",
            IndicatorKind::Average,
            0.0,
        )]));
        watcher.set_closes("AAPL", Some(daily(&[10.0, 10.0, 10.0], DAY)));
        watcher.judge(&price(9.0), NOON, DAY, &[]);
        let mut held = fired("x", DAY);
        held.drawing_id = None;
        held.alert_id = Some("c".into());
        assert!(watcher.judge(&price(12.0), NOON, DAY, &[held]).is_empty());
    }

    #[test]
    fn should_read_a_day_move_on_each_day_on_its_own() {
        let mut watcher = Watcher::default();
        watcher.set_plan(indicator_plan(vec![indicator(
            "m",
            IndicatorKind::Move,
            5.0,
        )]));
        watcher.set_closes("AAPL", Some(daily(&[100.0, 100.0], DAY)));
        assert_eq!(watcher.judge(&price(90.0), NOON, DAY, &[]).len(), 1);
        assert!(watcher.judge(&price(89.0), NOON, DAY, &[]).is_empty());
        assert_eq!(watcher.judge(&price(90.0), NOON, NEXT, &[]).len(), 1);
    }

    #[test]
    fn should_keep_the_closes_current_over_two_days_with_the_window_hidden() {
        let mut watcher = Watcher::default();
        watcher.set_plan(indicator_plan(vec![indicator(
            "m",
            IndicatorKind::Move,
            50.0,
        )]));
        watcher.set_closes("AAPL", Some(daily(&[100.0, 101.0], "2026-12-02")));
        let thursday = NOON;
        let friday = NOON + 86_400_000;
        let monday = NOON + 4 * 86_400_000;
        watcher.judge(&price(105.0), thursday, "2026-12-03", &[]);
        watcher.judge(&price(106.0), thursday + 1000, "2026-12-03", &[]);
        let daily_now = watcher.closes.get("AAPL").unwrap().clone();
        assert_eq!(daily_now.last_day, "2026-12-02");
        watcher.judge(&price(107.0), friday, "2026-12-04", &[]);
        let daily_now = watcher.closes.get("AAPL").unwrap().clone();
        assert_eq!(daily_now.last_day, "2026-12-03");
        assert_eq!(daily_now.closes, vec![100.0, 101.0, 106.0]);
        watcher.judge(&price(108.0), monday, "2026-12-07", &[]);
        let daily_now = watcher.closes.get("AAPL").unwrap().clone();
        assert_eq!(daily_now.last_day, "2026-12-04");
        assert_eq!(daily_now.closes, vec![100.0, 101.0, 106.0, 107.0]);
    }

    #[test]
    fn should_replace_the_last_close_when_the_new_day_comes_after_its_last_day() {
        let mut watcher = Watcher::default();
        watcher.set_plan(indicator_plan(vec![indicator(
            "m",
            IndicatorKind::Move,
            50.0,
        )]));
        watcher.set_closes("AAPL", Some(daily(&[100.0, 101.0], "2026-12-03")));
        watcher.judge(&price(105.0), NOON, "2026-12-03", &[]);
        watcher.judge(&price(107.0), NOON + 86_400_000, "2026-12-04", &[]);
        let daily_now = watcher.closes.get("AAPL").unwrap();
        assert_eq!(daily_now.last_day, "2026-12-03");
        assert_eq!(daily_now.closes, vec![100.0, 105.0]);
    }

    #[test]
    fn should_forget_the_readings_of_a_changed_alert() {
        let mut watcher = Watcher::default();
        watcher.set_plan(indicator_plan(vec![indicator(
            "c",
            IndicatorKind::Average,
            0.0,
        )]));
        watcher.set_closes("AAPL", Some(daily(&[10.0, 10.0, 10.0], DAY)));
        watcher.judge(&price(9.0), NOON, DAY, &[]);
        let mut changed = indicator("c", IndicatorKind::Average, 0.0);
        changed.place = "changed".into();
        watcher.set_plan(indicator_plan(vec![changed]));
        assert!(watcher.judge(&price(12.0), NOON, DAY, &[]).is_empty());
    }

    #[test]
    fn should_give_the_chat_of_the_plan() {
        let mut watcher = Watcher::default();
        watcher.set_plan(indicator_plan(Vec::new()));
        assert_eq!(watcher.chat(), Some("mark"));
    }
}

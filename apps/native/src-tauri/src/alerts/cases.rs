use serde::Deserialize;
use serde_json::Value;

use super::days::{days_between, weekdays_between};
use super::plan::{AlertEvent, AlertPlan, Daily, PlannedAverage, PlannedIndicator, PlannedLine};
use super::tell::{notice, telegram_text};
use super::watcher::{Hit, Watcher};

const CASES: &str = include_str!("../../../alertCases.json");
const TOLERANCE: f64 = 1e-9;

#[derive(Deserialize)]
struct Fire {
    id: String,
    level: f64,
    direction: String,
}

#[derive(Deserialize)]
struct LineStep {
    today: String,
    price: f64,
    fires: Vec<Fire>,
}

#[derive(Deserialize)]
struct LineCase {
    name: String,
    symbol: String,
    planned: Vec<PlannedLine>,
    steps: Vec<LineStep>,
}

#[derive(Deserialize)]
struct Planned {
    indicators: Vec<PlannedIndicator>,
    averages: Vec<PlannedAverage>,
}

#[derive(Deserialize)]
struct IndicatorStep {
    at: String,
    today: String,
    price: f64,
    fires: Vec<Fire>,
}

#[derive(Deserialize)]
struct IndicatorCase {
    name: String,
    symbol: String,
    daily: Daily,
    planned: Planned,
    steps: Vec<IndicatorStep>,
}

#[derive(Deserialize)]
struct TextCase {
    name: String,
    event: AlertEvent,
    telegram: String,
    title: String,
    body: String,
}

fn cases() -> Value {
    serde_json::from_str(CASES).unwrap()
}

fn section<T: for<'a> Deserialize<'a>>(name: &str) -> Vec<T> {
    serde_json::from_value(cases()[name].clone()).unwrap()
}

fn ident(hit: &Hit) -> String {
    hit.drawing_id
        .clone()
        .or_else(|| hit.alert_id.clone())
        .unwrap_or_default()
}

fn check(case: &str, step: usize, hits: &[Hit], fires: &[Fire]) {
    let mut got: Vec<&Hit> = hits.iter().collect();
    got.sort_by_key(|hit| ident(hit));
    let mut wanted: Vec<&Fire> = fires.iter().collect();
    wanted.sort_by(|a, b| a.id.cmp(&b.id));
    assert_eq!(
        got.len(),
        wanted.len(),
        "{case} step {step}: fired {:?}, wanted {:?}",
        got.iter().map(|hit| ident(hit)).collect::<Vec<_>>(),
        wanted
            .iter()
            .map(|fire| fire.id.clone())
            .collect::<Vec<_>>()
    );
    for (hit, fire) in got.iter().zip(wanted) {
        assert_eq!(ident(hit), fire.id, "{case} step {step}");
        assert_eq!(hit.direction.as_str(), fire.direction, "{case} step {step}");
        assert!(
            (hit.level - fire.level).abs() < TOLERANCE,
            "{case} step {step}: level {} wanted {}",
            hit.level,
            fire.level
        );
    }
}

#[test]
fn should_count_the_days_of_the_golden_dates() {
    let dates: Vec<(String, String, f64, f64)> = section("dates");
    assert!(!dates.is_empty());
    for (from, to, days, weekdays) in dates {
        assert_eq!(days_between(&from, &to), days, "{from} {to}");
        assert_eq!(weekdays_between(&from, &to), weekdays, "{from} {to}");
    }
}

#[test]
fn should_fire_the_lines_of_the_golden_cases() {
    let cases: Vec<LineCase> = section("lines");
    assert!(!cases.is_empty());
    for case in cases {
        let mut watcher = Watcher::default();
        watcher.set_plan(AlertPlan {
            chat: None,
            lines: case.planned.clone(),
            ..AlertPlan::default()
        });
        for (index, step) in case.steps.iter().enumerate() {
            let hits = watcher.judge(&[(case.symbol.clone(), step.price)], 0, &step.today, &[]);
            check(&case.name, index, &hits, &step.fires);
        }
    }
}

fn moment(at: &str) -> i64 {
    chrono::DateTime::parse_from_rfc3339(at)
        .unwrap()
        .timestamp_millis()
}

#[test]
fn should_fire_the_indicator_alerts_of_the_golden_cases() {
    let cases: Vec<IndicatorCase> = section("indicators");
    assert!(!cases.is_empty());
    for case in cases {
        let mut watcher = Watcher::default();
        watcher.set_plan(AlertPlan {
            chat: None,
            lines: Vec::new(),
            indicators: case.planned.indicators.clone(),
            averages: case.planned.averages.clone(),
        });
        watcher.set_closes(&case.symbol, Some(case.daily.clone()));
        for (index, step) in case.steps.iter().enumerate() {
            let hits = watcher.judge(
                &[(case.symbol.clone(), step.price)],
                moment(&step.at),
                &step.today,
                &[],
            );
            check(&case.name, index, &hits, &step.fires);
        }
    }
}

#[test]
fn should_write_the_texts_of_the_golden_cases() {
    let cases: Vec<TextCase> = section("texts");
    assert!(!cases.is_empty());
    for case in cases {
        assert_eq!(telegram_text(&case.event), case.telegram, "{}", case.name);
        let (title, body) = notice(&case.event);
        assert_eq!(title, case.title, "{}", case.name);
        assert_eq!(body, case.body, "{}", case.name);
    }
}

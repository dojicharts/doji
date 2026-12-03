mod days;
mod feed;
mod indicators;
mod lines;
mod pending;
mod plan;
mod tell;
mod ticks;
mod watcher;

#[cfg(test)]
mod cases;

use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard};

use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_http::reqwest;
use tauri_plugin_notification::NotificationExt;

use crate::data::DataFolder;
use feed::Feed;
use pending::Pending;
use plan::{AlertEvent, AlertPlan, Daily, FiredElsewhere};
use watcher::{Hit, Watcher};

const FIRED_EVENT: &str = "doji:alerts-fired";

#[derive(Clone)]
pub struct Config {
    pub offline: bool,
    pub telegram_api: String,
}

impl Config {
    pub fn from_vars(var: impl Fn(&str) -> Option<String>) -> Self {
        let filled = |name: &str| var(name).filter(|value| !value.is_empty());
        let test_hooks = var("DOJI_TEST_HOOKS").as_deref() == Some("1");
        let telegram_api = filled("DOJI_TELEGRAM_API")
            .filter(|_| test_hooks)
            .unwrap_or_else(|| tell::TELEGRAM_API.to_string());
        Self {
            offline: filled("DOJI_OFFLINE").is_some(),
            telegram_api,
        }
    }
}

struct Inner {
    app: AppHandle,
    config: Config,
    watcher: Mutex<Watcher>,
    pending: Mutex<Pending>,
    client: reqwest::Client,
}

pub struct Alerts {
    inner: Arc<Inner>,
    feed: Feed,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn local_day() -> String {
    days::today_local()
}

fn built_event(hit: &Hit, chat: Option<&str>, now: chrono::DateTime<chrono::Utc>) -> AlertEvent {
    AlertEvent {
        id: uuid::Uuid::new_v4().to_string(),
        symbol: hit.symbol.clone(),
        level: hit.level,
        price: hit.price,
        direction: hit.direction.as_str().to_string(),
        at: now.format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string(),
        text: hit.text.clone(),
        label: hit.label.clone(),
        telegram: chat.map(str::to_string),
    }
}

pub fn fired_of(
    hits: &[Hit],
    chat: Option<&str>,
    now: chrono::DateTime<chrono::Utc>,
    day: &str,
) -> Vec<FiredElsewhere> {
    hits.iter()
        .map(|hit| FiredElsewhere {
            event: built_event(hit, chat, now),
            drawing_id: hit.drawing_id.clone(),
            alert_id: hit.alert_id.clone(),
            day: day.to_string(),
        })
        .collect()
}

impl Inner {
    fn judge(self: &Arc<Self>, prices: &[(String, f64)]) {
        let now = chrono::Utc::now();
        let day = local_day();
        let fired = {
            let mut watcher = lock(&self.watcher);
            let mut pending = lock(&self.pending);
            let hits = watcher.judge(prices, now.timestamp_millis(), &day, pending.items());
            if hits.is_empty() {
                return;
            }
            let fired = fired_of(&hits, watcher.chat(), now, &day);
            pending.add(&fired);
            fired
        };
        for item in &fired {
            let event = &item.event;
            println!(
                "alert fired: {} {} through {} at {}",
                event.symbol, event.direction, event.level, event.price
            );
        }
        let _ = self.app.emit(FIRED_EVENT, &fired);
        for item in fired {
            self.tell(item.event);
        }
    }

    fn tell(self: &Arc<Self>, event: AlertEvent) {
        let (title, body) = tell::notice(&event);
        let inner = self.clone();
        std::thread::spawn(move || {
            match inner
                .app
                .notification()
                .builder()
                .title(title)
                .body(body)
                .show()
            {
                Ok(()) => println!("notification shown"),
                Err(error) => println!("notification failed: {error}"),
            }
        });
        let inner = self.clone();
        tauri::async_runtime::spawn(async move {
            match inner.telegram(&event).await {
                Ok(()) => println!("alert sent to telegram"),
                Err(why) => println!("alert not sent to telegram: {why}"),
            }
        });
    }

    async fn telegram(&self, event: &AlertEvent) -> Result<(), String> {
        if self.config.offline {
            return Err("offline".to_string());
        }
        let root = self
            .app
            .state::<DataFolder>()
            .root()
            .map_err(|_| "no data folder".to_string())?;
        let secret = crate::data::load_secret(&root, "telegram")
            .map_err(|_| "no bot connected".to_string())?;
        let bot = tell::bot_from(&secret)?;
        tell::send_telegram(
            &self.client,
            &self.config.telegram_api,
            &bot,
            &tell::telegram_text(event),
        )
        .await
    }
}

impl Alerts {
    pub fn new(app: AppHandle, config: Config) -> Self {
        let inner = Arc::new(Inner {
            app,
            config: config.clone(),
            watcher: Mutex::new(Watcher::default()),
            pending: Mutex::new(Pending::default()),
            client: reqwest::Client::new(),
        });
        let sink_inner = inner.clone();
        let sink: feed::Sink = Arc::new(move |prices| sink_inner.judge(&prices));
        let feed = Feed::start(sink, !config.offline);
        Self { inner, feed }
    }

    pub fn judge_prices(&self, prices: &[(String, f64)]) {
        self.inner.judge(prices);
    }

    pub fn folder_chosen(&self, root: &Path) {
        lock(&self.inner.pending).load(root);
    }

    fn apply_plan(&self, plan: AlertPlan) {
        let mut watcher = lock(&self.inner.watcher);
        let symbols = Self::set_plan(&mut watcher, plan);
        drop(watcher);
        self.feed.follow(&symbols);
    }

    fn set_plan(watcher: &mut Watcher, plan: AlertPlan) -> Vec<String> {
        watcher.set_plan(plan);
        println!(
            "alerts: watching {} alerts on {} symbols",
            watcher.count(),
            watcher.symbols().len()
        );
        watcher.symbols()
    }

    fn recorded(&self, ids: &[String], plan: AlertPlan) {
        let mut watcher = lock(&self.inner.watcher);
        let mut pending = lock(&self.inner.pending);
        pending.drop_ids(ids);
        let symbols = Self::set_plan(&mut watcher, plan);
        drop(pending);
        drop(watcher);
        self.feed.follow(&symbols);
    }
}

#[tauri::command]
pub fn alerts_plan(plan: AlertPlan, alerts: State<'_, Alerts>) {
    alerts.apply_plan(plan);
}

#[tauri::command]
pub fn alerts_closes(symbol: String, daily: Option<Daily>, alerts: State<'_, Alerts>) {
    lock(&alerts.inner.watcher).set_closes(&symbol, daily);
}

#[tauri::command]
pub fn alerts_pending(alerts: State<'_, Alerts>) -> Vec<FiredElsewhere> {
    lock(&alerts.inner.pending).items().to_vec()
}

#[tauri::command]
pub fn alerts_recorded(ids: Vec<String>, plan: AlertPlan, alerts: State<'_, Alerts>) {
    alerts.recorded(&ids, plan);
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use super::*;
    use lines::Direction;

    fn vars(pairs: &[(&'static str, &'static str)]) -> impl Fn(&str) -> Option<String> {
        let map: HashMap<&str, &str> = pairs.iter().copied().collect();
        move |name| map.get(name).map(|value| value.to_string())
    }

    #[test]
    fn should_only_honour_the_telegram_address_with_test_hooks() {
        let hooked = Config::from_vars(vars(&[
            ("DOJI_TEST_HOOKS", "1"),
            ("DOJI_TELEGRAM_API", "http://127.0.0.1:9"),
        ]));
        assert_eq!(hooked.telegram_api, "http://127.0.0.1:9");
        let plain = Config::from_vars(vars(&[("DOJI_TELEGRAM_API", "http://127.0.0.1:9")]));
        assert_eq!(plain.telegram_api, tell::TELEGRAM_API);
        assert!(!plain.offline);
        assert!(Config::from_vars(vars(&[("DOJI_OFFLINE", "1")])).offline);
    }

    #[test]
    fn should_build_the_event_of_a_hit_with_the_chat_mark() {
        let hit = Hit {
            symbol: "BTC-USD".into(),
            drawing_id: Some("d".into()),
            alert_id: None,
            level: 10.0,
            price: 11.0,
            direction: Direction::Up,
            text: Some("hola".into()),
            label: None,
        };
        let now = chrono::DateTime::parse_from_rfc3339("2026-12-03T10:11:12.345Z")
            .unwrap()
            .with_timezone(&chrono::Utc);
        let fired = fired_of(&[hit], Some("mark"), now, "2026-12-03");
        assert_eq!(fired[0].event.at, "2026-12-03T10:11:12.345Z");
        assert_eq!(fired[0].event.telegram.as_deref(), Some("mark"));
        assert_eq!(fired[0].event.direction, "up");
        assert_eq!(fired[0].event.id.len(), 36);
        assert_eq!(fired[0].drawing_id.as_deref(), Some("d"));
        assert_eq!(fired[0].day, "2026-12-03");
        let alone = fired_of(&[], None, now, "x");
        assert!(alone.is_empty());
    }
}

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use tauri::async_runtime::spawn;
use tauri_plugin_http::reqwest;
use tokio::sync::watch;
use tokio::time::{Instant, MissedTickBehavior, interval, sleep, timeout};
use tokio_tungstenite::tungstenite::Message;

use super::ticks::message_tick;

pub const STREAM_URL: &str = "wss://streamer.finance.yahoo.com/?version=2";
pub const SPARK_URL: &str = "https://query1.finance.yahoo.com/v7/finance/spark";
const MAX_STREAM_SYMBOLS: usize = 300;
const HEARTBEAT: Duration = Duration::from_secs(15);
const FIRST_RETRY_MS: u64 = 1_000;
const MAX_RETRY_MS: u64 = 60_000;
const POLL: Duration = Duration::from_secs(30);
const REPORT: Duration = Duration::from_secs(60);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(15);
const RETRY_DELAY: Duration = Duration::from_millis(1_500);
const COOLDOWN: Duration = Duration::from_secs(60);
const BATCH: usize = 20;

pub type Sink = Arc<dyn Fn(Vec<(String, f64)>) + Send + Sync>;

#[derive(Debug, Clone, PartialEq)]
pub struct SparkPrice {
    pub symbol: String,
    pub price: f64,
    pub time_ms: Option<i64>,
}

#[derive(Default)]
struct Stats {
    prices: AtomicUsize,
    open: AtomicBool,
}

#[derive(Default)]
struct Times(Mutex<HashMap<String, i64>>);

impl Times {
    fn accept(&self, symbol: &str, time_ms: Option<i64>) -> bool {
        let Some(time) = time_ms else {
            return true;
        };
        let mut seen = self
            .0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let last = seen.entry(symbol.to_string()).or_insert(i64::MIN);
        if time < *last {
            return false;
        }
        *last = time;
        true
    }

    fn forget_unwatched(&self, wanted: &[String]) {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .retain(|symbol, _| wanted.contains(symbol));
    }
}

pub struct Feed {
    symbols: watch::Sender<Vec<String>>,
    times: Arc<Times>,
}

fn number(value: &Value) -> Option<f64> {
    value.as_f64().filter(|number| number.is_finite())
}

fn period(value: &Value) -> Option<(f64, f64)> {
    Some((number(value.get("start")?)?, number(value.get("end")?)?))
}

fn outside_regular(now_secs: f64, periods: &Value) -> bool {
    match periods.get("regular").and_then(period) {
        Some((start, end)) => !(now_secs >= start && now_secs < end),
        None => false,
    }
}

pub fn parse_spark(json: &Value, now_ms: i64) -> Vec<SparkPrice> {
    let results = json
        .pointer("/spark/result")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    results
        .iter()
        .filter_map(|item| {
            let meta = item.pointer("/response/0/meta")?;
            let text = |value: Option<&Value>| {
                value
                    .and_then(Value::as_str)
                    .filter(|text| !text.is_empty())
                    .map(str::to_string)
            };
            let symbol = text(item.get("symbol")).or_else(|| text(meta.get("symbol")))?;
            let price = number(meta.get("regularMarketPrice")?)?;
            let previous = meta
                .get("chartPreviousClose")
                .and_then(number)
                .or_else(|| meta.get("previousClose").and_then(number))?;
            if previous == 0.0 {
                return None;
            }
            let extended = meta
                .get("fulldayPrice")
                .and_then(number)
                .filter(|_| meta.get("hasPrePostMarketData") == Some(&json!(true)))
                .filter(|_| {
                    meta.get("currentTradingPeriod")
                        .is_some_and(|periods| outside_regular(now_ms as f64 / 1000.0, periods))
                });
            let time_ms = meta
                .get("regularMarketTime")
                .and_then(number)
                .filter(|seconds| *seconds > 0.0)
                .map(|seconds| (seconds * 1000.0) as i64);
            Some(SparkPrice {
                symbol,
                price: extended.unwrap_or(price),
                time_ms: if extended.is_some() { None } else { time_ms },
            })
        })
        .collect()
}

fn normalize(symbols: &[String]) -> Vec<String> {
    let mut wanted: Vec<String> = symbols.iter().map(|symbol| symbol.to_uppercase()).collect();
    wanted.sort();
    wanted.dedup();
    wanted.truncate(MAX_STREAM_SYMBOLS);
    wanted
}

fn encode(symbol: &str) -> String {
    symbol
        .bytes()
        .map(|byte| {
            if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
                (byte as char).to_string()
            } else {
                format!("%{byte:02X}")
            }
        })
        .collect()
}

fn retry_after(failures: u32) -> Duration {
    Duration::from_millis((FIRST_RETRY_MS << failures.min(6)).min(MAX_RETRY_MS))
}

async fn heard_stream(
    symbols: &mut watch::Receiver<Vec<String>>,
    sink: &Sink,
    times: &Times,
    stats: &Stats,
    heard_any: &mut bool,
) -> Result<(), String> {
    let (mut socket, _) = timeout(
        CONNECT_TIMEOUT,
        tokio_tungstenite::connect_async(STREAM_URL),
    )
    .await
    .map_err(|_| "connection timed out".to_string())?
    .map_err(|error| error.to_string())?;
    stats.open.store(true, Ordering::SeqCst);
    let mut subscribed: Vec<String> = Vec::new();
    let mut beat = interval(HEARTBEAT);
    beat.set_missed_tick_behavior(MissedTickBehavior::Delay);
    loop {
        let wanted = symbols.borrow().clone();
        if wanted.is_empty() {
            return Ok(());
        }
        tokio::select! {
            _ = beat.tick() => {
                let message = json!({ "subscribe": wanted }).to_string();
                socket.send(Message::text(message)).await.map_err(|error| error.to_string())?;
                subscribed = wanted;
            }
            changed = symbols.changed() => {
                changed.map_err(|_| "closed".to_string())?;
                let now = symbols.borrow_and_update().clone();
                if now.is_empty() {
                    return Ok(());
                }
                let gone: Vec<&String> = subscribed.iter().filter(|symbol| !now.contains(symbol)).collect();
                if !gone.is_empty() {
                    let message = json!({ "unsubscribe": gone }).to_string();
                    socket.send(Message::text(message)).await.map_err(|error| error.to_string())?;
                }
                let message = json!({ "subscribe": now }).to_string();
                socket.send(Message::text(message)).await.map_err(|error| error.to_string())?;
                subscribed = now;
            }
            next = socket.next() => {
                let message = next.ok_or("closed by Yahoo")?.map_err(|error| error.to_string())?;
                match message {
                    Message::Text(text) => {
                        if let Some(tick) = message_tick(text.as_str())
                            && wanted.contains(&tick.symbol)
                        {
                            *heard_any = true;
                            if times.accept(&tick.symbol, Some(tick.time_ms)) {
                                stats.prices.fetch_add(1, Ordering::SeqCst);
                                sink(vec![(tick.symbol, tick.price)]);
                            }
                        }
                    }
                    Message::Close(_) => return Err("closed by Yahoo".to_string()),
                    _ => {}
                }
            }
        }
    }
}

async fn stream_task(
    mut symbols: watch::Receiver<Vec<String>>,
    sink: Sink,
    times: Arc<Times>,
    stats: Arc<Stats>,
) {
    let mut failures = 0u32;
    loop {
        while symbols.borrow().is_empty() {
            if symbols.changed().await.is_err() {
                return;
            }
        }
        let mut heard_any = false;
        let outcome = heard_stream(&mut symbols, &sink, &times, &stats, &mut heard_any).await;
        stats.open.store(false, Ordering::SeqCst);
        if heard_any {
            failures = 0;
        }
        if let Err(why) = outcome {
            println!("alerts: stream lost ({why})");
            sleep(retry_after(failures)).await;
            failures += 1;
        }
    }
}

async fn fetch_spark(client: &reqwest::Client, batch: &[String]) -> Result<Option<Value>, ()> {
    let list = batch
        .iter()
        .map(|symbol| encode(symbol))
        .collect::<Vec<_>>()
        .join(",");
    let url = format!("{SPARK_URL}?symbols={list}&range=1d&interval=1d");
    let attempt = || async {
        client
            .get(&url)
            .header("User-Agent", "Mozilla/5.0")
            .timeout(REQUEST_TIMEOUT)
            .send()
            .await
    };
    let mut answer = attempt().await.map_err(|_| ())?;
    if answer.status().as_u16() == 429 {
        sleep(RETRY_DELAY).await;
        answer = attempt().await.map_err(|_| ())?;
    }
    match answer.status().as_u16() {
        200 => Ok(answer
            .text()
            .await
            .ok()
            .and_then(|text| serde_json::from_str::<Value>(&text).ok())),
        429 => Err(()),
        _ => Ok(None),
    }
}

async fn poll_task(
    symbols: watch::Receiver<Vec<String>>,
    sink: Sink,
    times: Arc<Times>,
    stats: Arc<Stats>,
) {
    let client = reqwest::Client::new();
    let mut tick = interval(POLL);
    tick.set_missed_tick_behavior(MissedTickBehavior::Delay);
    let mut paused_until: Option<Instant> = None;
    loop {
        tick.tick().await;
        let wanted = symbols.borrow().clone();
        if wanted.is_empty() || paused_until.is_some_and(|until| Instant::now() < until) {
            continue;
        }
        for batch in wanted.chunks(BATCH) {
            match fetch_spark(&client, batch).await {
                Err(()) => {
                    paused_until = Some(Instant::now() + COOLDOWN);
                    break;
                }
                Ok(None) => {}
                Ok(Some(json)) => {
                    let now_ms = chrono::Utc::now().timestamp_millis();
                    let prices: Vec<(String, f64)> = parse_spark(&json, now_ms)
                        .into_iter()
                        .filter(|price| wanted.contains(&price.symbol))
                        .filter(|price| times.accept(&price.symbol, price.time_ms))
                        .map(|price| (price.symbol, price.price))
                        .collect();
                    if !prices.is_empty() {
                        stats.prices.fetch_add(prices.len(), Ordering::SeqCst);
                        sink(prices);
                    }
                }
            }
        }
    }
}

async fn report_task(symbols: watch::Receiver<Vec<String>>, stats: Arc<Stats>) {
    let mut tick = interval(REPORT);
    tick.set_missed_tick_behavior(MissedTickBehavior::Delay);
    tick.tick().await;
    loop {
        tick.tick().await;
        if symbols.borrow().is_empty() {
            continue;
        }
        let prices = stats.prices.swap(0, Ordering::SeqCst);
        let stream = if stats.open.load(Ordering::SeqCst) {
            "open"
        } else {
            "closed"
        };
        println!("alerts: {prices} prices in the last minute, stream {stream}");
    }
}

impl Feed {
    pub fn start(sink: Sink, enabled: bool) -> Self {
        let (symbols, receiver) = watch::channel(Vec::new());
        let times = Arc::new(Times::default());
        if enabled {
            let stats = Arc::new(Stats::default());
            spawn(stream_task(
                receiver.clone(),
                sink.clone(),
                times.clone(),
                stats.clone(),
            ));
            spawn(poll_task(
                receiver.clone(),
                sink,
                times.clone(),
                stats.clone(),
            ));
            spawn(report_task(receiver, stats));
        }
        Self { symbols, times }
    }

    pub fn follow(&self, symbols: &[String]) {
        let wanted = normalize(symbols);
        self.times.forget_unwatched(&wanted);
        self.symbols.send_if_modified(|current| {
            let changed = *current != wanted;
            if changed {
                *current = wanted;
            }
            changed
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spark(meta: Value) -> Value {
        json!({ "spark": { "result": [ { "symbol": "AAPL", "response": [ { "meta": meta } ] } ] } })
    }

    #[test]
    fn should_read_the_regular_price_of_a_symbol() {
        let json = spark(json!({
            "regularMarketPrice": 190.5, "chartPreviousClose": 189.0, "regularMarketTime": 1_764_000_000
        }));
        assert_eq!(
            parse_spark(&json, 1_764_000_100_000),
            vec![SparkPrice {
                symbol: "AAPL".into(),
                price: 190.5,
                time_ms: Some(1_764_000_000_000)
            }]
        );
    }

    #[test]
    fn should_read_the_extended_price_outside_the_regular_session() {
        let meta = json!({
            "regularMarketPrice": 190.5, "chartPreviousClose": 189.0, "fulldayPrice": 191.2,
            "hasPrePostMarketData": true,
            "currentTradingPeriod": { "regular": { "start": 1_000, "end": 2_000 } }
        });
        let after = parse_spark(&spark(meta.clone()), 3_000_000);
        assert_eq!(after[0].price, 191.2);
        assert_eq!(after[0].time_ms, None);
        let during = parse_spark(&spark(meta), 1_500_000);
        assert_eq!(during[0].price, 190.5);
    }

    #[test]
    fn should_leave_out_what_cannot_be_read() {
        assert!(parse_spark(&json!({}), 0).is_empty());
        assert!(parse_spark(&spark(json!({ "chartPreviousClose": 1.0 })), 0).is_empty());
        assert!(parse_spark(&spark(json!({ "regularMarketPrice": 1.0 })), 0).is_empty());
        assert!(
            parse_spark(
                &spark(json!({ "regularMarketPrice": 1.0, "chartPreviousClose": 0 })),
                0
            )
            .is_empty()
        );
        let named = json!({ "spark": { "result": [ { "response": [ { "meta": {
            "symbol": "MSFT", "regularMarketPrice": 2.0, "previousClose": 1.0 } } ] } ] } });
        assert_eq!(parse_spark(&named, 0)[0].symbol, "MSFT");
    }

    #[test]
    fn should_drop_a_price_older_than_the_last_heard() {
        let times = Times::default();
        assert!(times.accept("AAPL", Some(10)));
        assert!(times.accept("AAPL", Some(10)));
        assert!(!times.accept("AAPL", Some(9)));
        assert!(times.accept("AAPL", None));
        assert!(times.accept("MSFT", Some(1)));
    }

    #[test]
    fn should_normalize_the_symbols_to_follow() {
        let list = vec!["b".to_string(), "A".to_string(), "a".to_string()];
        assert_eq!(normalize(&list), vec!["A".to_string(), "B".to_string()]);
        let many: Vec<String> = (0..400).map(|index| format!("S{index:03}")).collect();
        assert_eq!(normalize(&many).len(), 300);
    }

    #[test]
    fn should_wait_longer_after_each_failure_up_to_a_minute() {
        assert_eq!(retry_after(0), Duration::from_secs(1));
        assert_eq!(retry_after(3), Duration::from_secs(8));
        assert_eq!(retry_after(20), Duration::from_secs(60));
    }

    #[test]
    fn should_encode_symbols_for_the_address() {
        assert_eq!(encode("^GSPC"), "%5EGSPC");
        assert_eq!(encode("EURUSD=X"), "EURUSD%3DX");
        assert_eq!(encode("BTC-USD"), "BTC-USD");
    }
}

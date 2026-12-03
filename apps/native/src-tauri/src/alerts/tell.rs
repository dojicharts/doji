use std::time::Duration;

use serde_json::json;
use tauri_plugin_http::reqwest;

use super::plan::AlertEvent;

pub const TELEGRAM_API: &str = "https://api.telegram.org";
const TELEGRAM_TIMEOUT: Duration = Duration::from_secs(8);
const FOREX_WIDE_ABOVE: f64 = 20.0;
const TINY: f64 = 0.0001;
const SMALL: f64 = 0.01;

fn currency_pair(symbol: &str) -> Option<(String, String)> {
    let trimmed = symbol.trim().to_ascii_uppercase();
    let body = trimmed.strip_suffix("=X")?;
    if !body.bytes().all(|byte| byte.is_ascii_uppercase()) {
        return None;
    }
    match body.len() {
        3 => Some(("USD".to_string(), body.to_string())),
        6 => Some((body[..3].to_string(), body[3..].to_string())),
        _ => None,
    }
}

pub fn display_symbol(symbol: &str) -> String {
    match currency_pair(symbol) {
        Some((first, second)) => format!("{first}{second}"),
        None => symbol.to_string(),
    }
}

pub fn price_digits(symbol: &str, value: f64) -> usize {
    let magnitude = value.abs();
    if currency_pair(symbol).is_some() {
        return if magnitude >= FOREX_WIDE_ABOVE { 3 } else { 4 };
    }
    if magnitude > 0.0 && magnitude < TINY {
        8
    } else if magnitude > 0.0 && magnitude < SMALL {
        6
    } else if magnitude > 0.0 && magnitude < 1.0 {
        4
    } else {
        2
    }
}

fn round_half_up(decimal: &str, digits: usize) -> String {
    let (whole, fraction) = decimal.split_once('.').unwrap_or((decimal, ""));
    let mut fraction = fraction.to_string();
    while fraction.len() <= digits {
        fraction.push('0');
    }
    let round_up = fraction.as_bytes()[digits] >= b'5';
    let mut kept: Vec<u8> = format!("{whole}{}", &fraction[..digits]).into_bytes();
    if round_up {
        let mut at = kept.len();
        loop {
            if at == 0 {
                kept.insert(0, b'1');
                break;
            }
            at -= 1;
            if kept[at] == b'9' {
                kept[at] = b'0';
            } else {
                kept[at] += 1;
                break;
            }
        }
    }
    let text = String::from_utf8(kept).unwrap_or_default();
    let split = text.len() - digits;
    if digits == 0 {
        text
    } else {
        format!("{}.{}", &text[..split], &text[split..])
    }
}

pub fn to_fixed(value: f64, digits: usize) -> String {
    let sign = if value < 0.0 { "-" } else { "" };
    format!(
        "{sign}{}",
        round_half_up(&format!("{:.1100}", value.abs()), digits)
    )
}

fn grouped(fixed: &str) -> String {
    let (whole, fraction) = fixed.split_once('.').unwrap_or((fixed, ""));
    let mut out = String::new();
    for (index, digit) in whole.chars().enumerate() {
        if index > 0 && (whole.len() - index) % 3 == 0 {
            out.push(',');
        }
        out.push(digit);
    }
    if fraction.is_empty() {
        out
    } else {
        format!("{out}.{fraction}")
    }
}

pub fn format_price(value: f64, symbol: &str) -> String {
    let sign = if value < 0.0 { "-" } else { "" };
    let rounded = round_half_up(&format!("{}", value.abs()), price_digits(symbol, value));
    format!("{sign}{}", grouped(&rounded))
}

fn price_of(symbol: &str, value: f64) -> String {
    to_fixed(value, price_digits(symbol, value))
}

pub fn telegram_text(alert: &AlertEvent) -> String {
    let shown = display_symbol(&alert.symbol);
    if let Some(label) = alert.label.as_deref().filter(|label| !label.is_empty()) {
        return format!(
            "🔔 {shown}: {label}, going {}, now at {}",
            alert.direction,
            price_of(&alert.symbol, alert.price)
        );
    }
    let mut parts = vec![format!(
        "🔔 {shown} crossed {} going {}, now at {}",
        price_of(&alert.symbol, alert.level),
        alert.direction,
        price_of(&alert.symbol, alert.price)
    )];
    if let Some(text) = alert.text.as_deref().filter(|text| !text.is_empty()) {
        parts.push(text.to_string());
    }
    parts.join(" · ")
}

pub fn notice(alert: &AlertEvent) -> (String, String) {
    let shown = display_symbol(&alert.symbol);
    let level = format_price(alert.level, &alert.symbol);
    let now = format_price(alert.price, &alert.symbol);
    if let Some(label) = alert.label.as_deref().filter(|label| !label.is_empty()) {
        return (
            format!("{shown}: {label}"),
            format!("Going {}, now at {now}", alert.direction),
        );
    }
    let direction = if alert.direction == "up" {
        "Up"
    } else {
        "Down"
    };
    let reading = format!("{direction} through {level}, now at {now}");
    let body = match alert.text.as_deref().filter(|text| !text.is_empty()) {
        Some(text) => format!("{reading} · {text}"),
        None => reading,
    };
    (format!("{shown} crossed {level}"), body)
}

pub struct Bot {
    pub token: String,
    pub chat_id: String,
}

pub fn bot_from(secret: &str) -> Result<Bot, String> {
    let config: serde_json::Value =
        serde_json::from_str(secret).map_err(|_| "telegram.json is unreadable".to_string())?;
    let token = config
        .get("token")
        .and_then(|token| token.as_str())
        .filter(|token| !token.is_empty())
        .ok_or("no bot connected")?;
    let chat_id = match config.get("chatId") {
        Some(serde_json::Value::Number(id)) => id.to_string(),
        _ => return Err("no chat linked".to_string()),
    };
    Ok(Bot {
        token: token.to_string(),
        chat_id,
    })
}

pub async fn send_telegram(
    client: &reqwest::Client,
    api: &str,
    bot: &Bot,
    text: &str,
) -> Result<(), String> {
    let chat_id: serde_json::Value = bot
        .chat_id
        .parse::<i64>()
        .map(|id| json!(id))
        .unwrap_or_else(|_| json!(bot.chat_id));
    let body = json!({ "chat_id": chat_id, "text": text, "disable_web_page_preview": true });
    let answer = client
        .post(format!("{api}/bot{}/sendMessage", bot.token))
        .header("Content-Type", "application/json")
        .body(body.to_string())
        .timeout(TELEGRAM_TIMEOUT)
        .send()
        .await
        .map_err(|_| "no connection to Telegram".to_string())?;
    let status = answer.status().as_u16();
    let parsed: serde_json::Value = answer
        .text()
        .await
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default();
    if status == 200 && parsed.get("ok") == Some(&json!(true)) {
        Ok(())
    } else {
        Err(format!("Telegram answered {status}"))
    }
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::net::TcpListener;

    use super::*;

    fn event(symbol: &str, level: f64, price: f64) -> AlertEvent {
        AlertEvent {
            id: "e".into(),
            symbol: symbol.into(),
            level,
            price,
            direction: "up".into(),
            at: "2026-12-03T10:00:00.000Z".into(),
            text: None,
            label: None,
            telegram: None,
        }
    }

    #[test]
    fn should_round_half_away_from_zero_on_the_exact_value() {
        assert_eq!(to_fixed(1.125, 2), "1.13");
        assert_eq!(to_fixed(1.005, 2), "1.00");
        assert_eq!(to_fixed(-1.125, 2), "-1.13");
        assert_eq!(to_fixed(9.999, 2), "10.00");
        assert_eq!(to_fixed(0.00001234, 8), "0.00001234");
        assert_eq!(to_fixed(10000010.0, 2), "10000010.00");
    }

    #[test]
    fn should_format_prices_with_grouping_as_the_page_does() {
        assert_eq!(format_price(1234.565, "AAPL"), "1,234.57");
        assert_eq!(format_price(1.005, "AAPL"), "1.01");
        assert_eq!(format_price(10000010.0, "BTC-USD"), "10,000,010.00");
        assert_eq!(format_price(999.999, "AAPL"), "1,000.00");
        assert_eq!(format_price(0.5, "AAPL"), "0.5000");
        assert_eq!(format_price(1.09739, "EURUSD=X"), "1.0974");
    }

    #[test]
    fn should_pick_the_digits_of_each_kind_of_price() {
        assert_eq!(price_digits("EURUSD=X", 1.1), 4);
        assert_eq!(price_digits("USDJPY=X", 150.0), 3);
        assert_eq!(price_digits("SHIB-USD", 0.00001), 8);
        assert_eq!(price_digits("X", 0.005), 6);
        assert_eq!(price_digits("X", 0.5), 4);
        assert_eq!(price_digits("X", 5.0), 2);
    }

    #[test]
    fn should_show_a_currency_pair_without_its_suffix() {
        assert_eq!(display_symbol("EURUSD=X"), "EURUSD");
        assert_eq!(display_symbol("jpy=x"), "USDJPY");
        assert_eq!(display_symbol("AAPL"), "AAPL");
    }

    #[test]
    fn should_write_the_telegram_message_of_a_line() {
        let mut alert = event("BTC-USD", 10_000_000.0, 10_000_010.0);
        alert.text = Some("prueba".into());
        assert_eq!(
            telegram_text(&alert),
            "🔔 BTC-USD crossed 10000000.00 going up, now at 10000010.00 · prueba"
        );
        let pair = event("EURUSD=X", 1.1, 1.1002);
        assert_eq!(
            telegram_text(&pair),
            "🔔 EURUSD crossed 1.1000 going up, now at 1.1002"
        );
    }

    #[test]
    fn should_write_the_telegram_message_of_an_indicator_alert() {
        let mut alert = event("AAPL", 70.0, 190.5);
        alert.label = Some("RSI 14 crosses 70".into());
        alert.direction = "down".into();
        assert_eq!(
            telegram_text(&alert),
            "🔔 AAPL: RSI 14 crosses 70, going down, now at 190.50"
        );
    }

    #[test]
    fn should_write_the_notification_of_a_line_and_of_an_indicator_alert() {
        let mut alert = event("BTC-USD", 10_000_000.0, 10_000_010.0);
        alert.text = Some("prueba".into());
        assert_eq!(
            notice(&alert),
            (
                "BTC-USD crossed 10,000,000.00".to_string(),
                "Up through 10,000,000.00, now at 10,000,010.00 · prueba".to_string()
            )
        );
        let mut labelled = event("AAPL", 70.0, 190.5);
        labelled.label = Some("RSI 14 crosses 70".into());
        labelled.direction = "down".into();
        assert_eq!(
            notice(&labelled),
            (
                "AAPL: RSI 14 crosses 70".to_string(),
                "Going down, now at 190.50".to_string()
            )
        );
    }

    #[test]
    fn should_not_send_without_a_bot_or_a_linked_chat() {
        assert!(bot_from("{\"token\":\"1:abc\",\"bot\":\"b\"}").is_err());
        assert!(bot_from("{\"bot\":\"b\",\"chatId\":4}").is_err());
        assert!(bot_from("nope").is_err());
        let bot = bot_from("{\"token\":\"1:abc\",\"bot\":\"b\",\"chatId\":-42}").unwrap();
        assert_eq!(bot.chat_id, "-42");
    }

    fn serve(answer: &'static str) -> (String, std::thread::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let api = format!("http://{}", listener.local_addr().unwrap());
        let handle = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut seen = Vec::new();
            let mut chunk = [0u8; 4096];
            loop {
                let read = stream.read(&mut chunk).unwrap();
                seen.extend_from_slice(&chunk[..read]);
                let text = String::from_utf8_lossy(&seen).to_string();
                if let Some((head, body)) = text.split_once("\r\n\r\n") {
                    let wanted = head
                        .lines()
                        .find_map(|line| {
                            line.to_lowercase()
                                .strip_prefix("content-length: ")
                                .map(str::to_string)
                        })
                        .and_then(|length| length.trim().parse::<usize>().ok())
                        .unwrap_or(0);
                    if body.len() >= wanted {
                        break;
                    }
                }
            }
            stream.write_all(answer.as_bytes()).unwrap();
            String::from_utf8_lossy(&seen).to_string()
        });
        (api, handle)
    }

    #[tokio::test]
    async fn should_send_the_message_to_the_chat_and_accept_ok_true() {
        let (api, request) = serve(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 11\r\nConnection: close\r\n\r\n{\"ok\":true}",
        );
        let bot = bot_from("{\"token\":\"123:abc\",\"chatId\":42}").unwrap();
        let client = reqwest::Client::new();
        send_telegram(&client, &api, &bot, "hola").await.unwrap();
        let request = request.join().unwrap();
        assert!(request.starts_with("POST /bot123:abc/sendMessage"));
        assert!(request.contains("\"chat_id\":42"));
        assert!(request.contains("\"text\":\"hola\""));
        assert!(request.contains("\"disable_web_page_preview\":true"));
    }

    #[tokio::test]
    async fn should_report_a_refusal_of_telegram() {
        let (api, request) = serve(
            "HTTP/1.1 400 Bad Request\r\nContent-Length: 12\r\nConnection: close\r\n\r\n{\"ok\":false}",
        );
        let bot = bot_from("{\"token\":\"123:abc\",\"chatId\":42}").unwrap();
        let client = reqwest::Client::new();
        let result = send_telegram(&client, &api, &bot, "hola").await;
        request.join().unwrap();
        assert_eq!(result, Err("Telegram answered 400".to_string()));
    }
}

use base64::Engine;
use base64::engine::general_purpose::STANDARD;

const MAX_BYTES: usize = 2048;
const MAX_MESSAGE_CHARS: usize = 8192;
const MAX_VARINT_BYTES: usize = 10;
const SIGNIFICANT_DIGITS: i32 = 7;
const FIELD_SYMBOL: u64 = 1;
const FIELD_PRICE: u64 = 2;
const FIELD_TIME: u64 = 3;
const FIELD_MARKET_HOURS: u64 = 7;

#[derive(Debug, Clone, PartialEq)]
pub struct Tick {
    pub symbol: String,
    pub price: f64,
    pub time_ms: i64,
}

enum Value {
    Number(u64),
    Float(f32),
    Bytes(Vec<u8>),
}

struct Reader<'a> {
    bytes: &'a [u8],
    at: usize,
}

impl Reader<'_> {
    fn varint(&mut self) -> Option<u64> {
        let mut value = 0u64;
        for index in 0..MAX_VARINT_BYTES {
            let byte = *self.bytes.get(self.at)?;
            self.at += 1;
            if index < 9 || byte & 0x7f <= 1 {
                value |= u64::from(byte & 0x7f) << (7 * index);
            }
            if byte & 0x80 == 0 {
                return Some(value);
            }
        }
        None
    }

    fn take(&mut self, length: usize) -> Option<&[u8]> {
        let end = self.at.checked_add(length)?;
        let slice = self.bytes.get(self.at..end)?;
        self.at = end;
        Some(slice)
    }

    fn fields(&mut self) -> Option<Vec<(u64, Value)>> {
        let mut fields = Vec::new();
        while self.at < self.bytes.len() {
            let key = self.varint()?;
            let value = match key & 7 {
                0 => Some(Value::Number(self.varint()?)),
                1 => {
                    self.take(8)?;
                    None
                }
                5 => {
                    let raw: [u8; 4] = self.take(4)?.try_into().ok()?;
                    Some(Value::Float(f32::from_le_bytes(raw)))
                }
                2 => {
                    let length = usize::try_from(self.varint()?).ok()?;
                    Some(Value::Bytes(self.take(length)?.to_vec()))
                }
                _ => return None,
            };
            if let Some(value) = value {
                fields.push((key >> 3, value));
            }
        }
        Some(fields)
    }
}

fn last(fields: &[(u64, Value)], field: u64) -> Option<&Value> {
    fields
        .iter()
        .rev()
        .find(|(number, _)| *number == field)
        .map(|(_, value)| value)
}

fn decimal(value: f32) -> Option<f64> {
    let value = f64::from(value);
    if !value.is_finite() {
        return None;
    }
    if value == 0.0 {
        return Some(0.0);
    }
    let sign = if value < 0.0 { "-" } else { "" };
    let exact = format!("{:.1100}", value.abs());
    let (whole, fraction) = exact.split_once('.')?;
    let digits: Vec<u8> = whole
        .bytes()
        .chain(fraction.bytes())
        .map(|digit| digit - b'0')
        .collect();
    let first = digits.iter().position(|digit| *digit != 0)?;
    let wanted = SIGNIFICANT_DIGITS as usize;
    let mut kept: Vec<u8> = digits[first..first + wanted].to_vec();
    let mut exponent = whole.len() as i32 - first as i32 - 1;
    if digits[first + wanted] >= 5 {
        let mut at = wanted;
        loop {
            if at == 0 {
                kept = vec![1; 1];
                kept.resize(wanted, 0);
                exponent += 1;
                break;
            }
            at -= 1;
            if kept[at] == 9 {
                kept[at] = 0;
            } else {
                kept[at] += 1;
                break;
            }
        }
    }
    let text: String = kept.iter().map(|digit| char::from(b'0' + digit)).collect();
    format!("{sign}{}.{}e{exponent}", &text[..1], &text[1..])
        .parse()
        .ok()
}

fn is_symbol(symbol: &str) -> bool {
    let mut chars = symbol.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    let rest: Vec<char> = chars.collect();
    (first.is_ascii_alphanumeric() || first == '^')
        && rest.len() <= 14
        && rest
            .iter()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '^' | '='))
}

pub fn decode_tick(message: &str) -> Option<Tick> {
    let bytes = STANDARD.decode(message.trim()).ok()?;
    if bytes.len() > MAX_BYTES {
        return None;
    }
    let fields = Reader {
        bytes: &bytes,
        at: 0,
    }
    .fields()?;
    let Some(Value::Bytes(raw)) = last(&fields, FIELD_SYMBOL) else {
        return None;
    };
    let symbol = String::from_utf8(raw.clone()).ok()?;
    if !is_symbol(&symbol) {
        return None;
    }
    let Some(Value::Float(price)) = last(&fields, FIELD_PRICE) else {
        return None;
    };
    let price = decimal(*price).filter(|price| *price > 0.0)?;
    let Some(Value::Number(time)) = last(&fields, FIELD_TIME) else {
        return None;
    };
    let time = ((*time >> 1) as i64) ^ -((*time & 1) as i64);
    if time <= 0 {
        return None;
    }
    let session = match last(&fields, FIELD_MARKET_HOURS) {
        Some(Value::Number(session)) => *session,
        _ => 0,
    };
    if session > 2 {
        return None;
    }
    Some(Tick {
        symbol: symbol.to_uppercase(),
        price,
        time_ms: time,
    })
}

pub fn message_tick(text: &str) -> Option<Tick> {
    if text.chars().count() > MAX_MESSAGE_CHARS {
        return None;
    }
    let json: serde_json::Value = serde_json::from_str(text).ok()?;
    decode_tick(json.get("message")?.as_str()?)
}

#[cfg(test)]
mod tests {
    use super::*;

    const AAPL: &str =
        "CgRBQVBMFYWbsEMYsKqF4cFoKgNOTVMwCDgBRYGdlz9IiIfKBWUAUoRAsAFQ2AEE9QIAUoRA/QKBnZc/";
    const EURUSD: &str =
        "CghFVVJVU0Q9WBVHd4w/GLCqheHBaCoDQ0NZMA44AUVJQSo/ZQCS7TvYAQj1AgCS7Tv9AklBKj8=";

    fn build(symbol: &str, price: f32, time_ms: i64, hours: u64) -> String {
        let mut bytes = vec![0x0a, symbol.len() as u8];
        bytes.extend(symbol.bytes());
        bytes.push(0x15);
        bytes.extend(price.to_le_bytes());
        bytes.push(0x18);
        let mut zigzag = ((time_ms << 1) ^ (time_ms >> 63)) as u64;
        loop {
            let byte = (zigzag & 0x7f) as u8;
            zigzag >>= 7;
            if zigzag == 0 {
                bytes.push(byte);
                break;
            }
            bytes.push(byte | 0x80);
        }
        bytes.push(0x38);
        bytes.push(hours as u8);
        STANDARD.encode(bytes)
    }

    #[test]
    fn should_decode_a_tick_with_symbol_price_and_time() {
        let tick = decode_tick(&build("btc-usd", 97123.45, 1_764_000_000_000, 1)).unwrap();
        assert_eq!(tick.symbol, "BTC-USD");
        assert_eq!(tick.price, 97123.45);
        assert_eq!(tick.time_ms, 1_764_000_000_000);
    }

    #[test]
    fn should_round_the_price_to_seven_significant_digits() {
        let tick = decode_tick(&build("AAPL", 189.123_46, 1_764_000_000_000, 0)).unwrap();
        assert_eq!(tick.price, 189.1235);
        assert_eq!(decimal(92345.125).unwrap(), 92345.13);
        assert_eq!(decimal(1234566.5).unwrap(), 1234567.0);
        assert_eq!(decimal(9999999.5).unwrap(), 10000000.0);
        assert_eq!(decimal(0.000_012_345_67).unwrap(), 0.00001234567);
    }

    #[test]
    fn should_read_a_tick_that_comes_inside_the_json_message() {
        let text = format!(
            "{{\"type\":\"pricing\",\"message\":\"{}\"}}",
            build("AAPL", 10.5, 1_764_000_000_000, 1)
        );
        assert_eq!(message_tick(&text).unwrap().price, 10.5);
        assert!(message_tick("{\"message\":3}").is_none());
        assert!(message_tick("not json").is_none());
        assert!(message_tick(&format!("{{\"message\":\"{}\"}}", "A".repeat(9000))).is_none());
    }

    #[test]
    fn should_ignore_messages_that_cannot_be_read() {
        assert!(decode_tick("").is_none());
        assert!(decode_tick("!!!").is_none());
        assert!(decode_tick(&STANDARD.encode([0x0a, 0x05, 0x41])).is_none());
        assert!(decode_tick(&STANDARD.encode([0x0f])).is_none());
        assert!(decode_tick(&STANDARD.encode(vec![0u8; 3000])).is_none());
        assert!(decode_tick(&build("AAPL", 0.0, 1_764_000_000_000, 1)).is_none());
        assert!(decode_tick(&build("AAPL", 1.0, 0, 1)).is_none());
        assert!(decode_tick(&build("AAPL", 1.0, 1_764_000_000_000, 3)).is_none());
        assert!(decode_tick(&build("bad symbol", 1.0, 1_764_000_000_000, 1)).is_none());
    }

    #[test]
    fn should_decode_real_ticks_of_a_stock_and_a_currency_pair() {
        let stock = decode_tick(AAPL).unwrap();
        assert_eq!(stock.symbol, "AAPL");
        assert_eq!(stock.price, 353.215);
        assert_eq!(stock.time_ms, 1_795_532_303_000);
        let pair = decode_tick(EURUSD).unwrap();
        assert_eq!(pair.symbol, "EURUSD=X");
        assert_eq!(pair.price, 1.09739);
    }
}

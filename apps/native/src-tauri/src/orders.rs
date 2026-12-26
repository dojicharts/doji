use tauri::{AppHandle, Emitter, Manager};

use crate::alerts::Alerts;
use crate::{closing, login, updates, window};

#[derive(Debug, PartialEq)]
pub enum Order {
    Close,
    Show,
    Quit,
    Prices(Vec<(String, f64)>),
    Login(bool),
    SignIn,
    Click(String),
    Update(String),
}

impl Order {
    pub fn parse(line: &str) -> Option<Order> {
        let mut words = line.split_whitespace();
        let first = words.next()?;
        if first == "click" {
            let name = words.collect::<Vec<_>>().join(" ");
            return (!name.is_empty()).then_some(Order::Click(name));
        }
        let order = match first {
            "close" => Order::Close,
            "show" => Order::Show,
            "quit" => Order::Quit,
            "google" => Order::SignIn,
            "update" => Order::Update(words.next()?.to_string()),
            "login" => match words.next()? {
                "on" => Order::Login(true),
                "off" => Order::Login(false),
                _ => return None,
            },
            "prices" => {
                let prices: Option<Vec<(String, f64)>> = words
                    .by_ref()
                    .map(|word| {
                        let (symbol, price) = word.rsplit_once('=')?;
                        let price: f64 = price.parse().ok()?;
                        (!symbol.is_empty() && price.is_finite())
                            .then(|| (symbol.to_string(), price))
                    })
                    .collect();
                let prices = prices?;
                if prices.is_empty() {
                    return None;
                }
                return Some(Order::Prices(prices));
            }
            _ => return None,
        };
        words.next().is_none().then_some(order)
    }
}

fn run(app: &AppHandle, order: Order) {
    match order {
        Order::Close => {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.close();
            }
        }
        Order::Show => window::show(app),
        Order::Quit => closing::begin(app),
        Order::Prices(prices) => app.state::<Alerts>().judge_prices(&prices),
        Order::SignIn => {
            let _ = app.emit_to("main", "doji:test-sign-in", ());
        }
        Order::Click(name) => {
            let _ = app.emit_to("main", "doji:test-click", name);
        }
        Order::Update(version) => updates::pretend(app, &version),
        Order::Login(on) => match login::set(app, on) {
            Ok(now) => println!("start at login: {}", if now { "on" } else { "off" }),
            Err(error) => println!("start at login failed: {}", error.message()),
        },
    }
}

pub fn read_orders(app: &AppHandle) {
    let handle = app.clone();
    std::thread::spawn(move || {
        for line in std::io::stdin().lines().map_while(Result::ok) {
            if let Some(order) = Order::parse(&line) {
                run(&handle, order);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn should_parse_the_simple_orders() {
        assert_eq!(Order::parse("close"), Some(Order::Close));
        assert_eq!(Order::parse("  show \n"), Some(Order::Show));
        assert_eq!(Order::parse("quit"), Some(Order::Quit));
    }

    #[test]
    fn should_parse_the_google_order() {
        assert_eq!(Order::parse("google"), Some(Order::SignIn));
        assert_eq!(Order::parse("google now"), None);
    }

    #[test]
    fn should_parse_the_order_that_pretends_a_new_version() {
        assert_eq!(
            Order::parse("update 99.0.0"),
            Some(Order::Update("99.0.0".to_string()))
        );
        assert_eq!(Order::parse("update"), None);
        assert_eq!(Order::parse("update a b"), None);
    }

    #[test]
    fn should_parse_a_click_on_a_button_by_its_name() {
        assert_eq!(
            Order::parse("click Export settings"),
            Some(Order::Click("Export settings".to_string()))
        );
        assert_eq!(
            Order::parse("  click   Save image "),
            Some(Order::Click("Save image".to_string()))
        );
        assert_eq!(Order::parse("click"), None);
        assert_eq!(Order::parse("click   "), None);
    }

    #[test]
    fn should_parse_login_on_and_off() {
        assert_eq!(Order::parse("login on"), Some(Order::Login(true)));
        assert_eq!(Order::parse("login off"), Some(Order::Login(false)));
        assert_eq!(Order::parse("login"), None);
        assert_eq!(Order::parse("login maybe"), None);
    }

    #[test]
    fn should_parse_prices_of_several_symbols() {
        assert_eq!(
            Order::parse("prices BTC-USD=9999990 AAPL=190.5"),
            Some(Order::Prices(vec![
                ("BTC-USD".to_string(), 9_999_990.0),
                ("AAPL".to_string(), 190.5)
            ]))
        );
    }

    #[test]
    fn should_parse_the_price_of_a_currency_pair() {
        assert_eq!(
            Order::parse("prices EURUSD=X=1.0802"),
            Some(Order::Prices(vec![("EURUSD=X".to_string(), 1.0802)]))
        );
    }

    #[test]
    fn should_reject_what_is_not_an_order() {
        assert_eq!(Order::parse(""), None);
        assert_eq!(Order::parse("closes"), None);
        assert_eq!(Order::parse("close now"), None);
        assert_eq!(Order::parse("prices"), None);
        assert_eq!(Order::parse("prices BTC-USD"), None);
        assert_eq!(Order::parse("prices BTC-USD=abc"), None);
        assert_eq!(Order::parse("prices =5"), None);
        assert_eq!(Order::parse("prices A=NaN"), None);
    }
}

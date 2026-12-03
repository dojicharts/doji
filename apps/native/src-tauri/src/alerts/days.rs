use chrono::{Datelike, NaiveDate, TimeZone, Utc};

const REFERENCE_MONDAY: i64 = 4;

fn epoch_days(date: &str) -> Option<i64> {
    NaiveDate::parse_from_str(date, "%Y-%m-%d").ok().map(|day| {
        i64::from(day.num_days_from_ce()) - i64::from(NaiveDate::default().num_days_from_ce())
    })
}

fn since_reference(date: &str) -> i64 {
    epoch_days(date).unwrap_or(0) - REFERENCE_MONDAY
}

pub fn days_between(from: &str, to: &str) -> f64 {
    (since_reference(to) - since_reference(from)) as f64
}

fn weekdays_up_to(date: &str) -> i64 {
    let days = since_reference(date);
    days.div_euclid(7) * 5 + (days.rem_euclid(7) + 1).min(5)
}

pub fn weekdays_between(from: &str, to: &str) -> f64 {
    (weekdays_up_to(to) - weekdays_up_to(from)) as f64
}

pub fn is_weekend(date: &str) -> bool {
    since_reference(date).rem_euclid(7) >= 5
}

pub fn today_local() -> String {
    chrono::Local::now().format("%Y-%m-%d").to_string()
}

pub fn day_in_zone(zone: &str, now_ms: i64) -> String {
    let zone: chrono_tz::Tz = zone.parse().unwrap_or(chrono_tz::UTC);
    let moment = Utc
        .timestamp_millis_opt(now_ms)
        .single()
        .unwrap_or_default();
    moment.with_timezone(&zone).format("%Y-%m-%d").to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn should_count_days_and_weekdays_between_two_dates() {
        assert_eq!(days_between("2026-12-01", "2026-12-08"), 7.0);
        assert_eq!(weekdays_between("2026-12-04", "2026-12-07"), 1.0);
        assert_eq!(weekdays_between("2026-12-01", "2026-12-08"), 5.0);
        assert_eq!(weekdays_between("2026-12-05", "2026-12-06"), 0.0);
    }

    #[test]
    fn should_count_dates_before_the_reference_monday() {
        assert_eq!(days_between("1969-12-31", "1970-01-02"), 2.0);
        assert_eq!(weekdays_between("1969-12-26", "1970-01-05"), 6.0);
    }

    #[test]
    fn should_tell_weekends() {
        assert!(is_weekend("2026-12-05"));
        assert!(is_weekend("2026-12-06"));
        assert!(!is_weekend("2026-12-07"));
        assert!(!is_weekend("2026-12-04"));
    }

    #[test]
    fn should_give_the_day_in_the_zone_of_the_exchange() {
        let late_evening_utc = 1_796_338_800_000;
        assert_eq!(day_in_zone("UTC", late_evening_utc), "2026-12-03");
        assert_eq!(day_in_zone("Asia/Tokyo", late_evening_utc), "2026-12-04");
        assert_eq!(
            day_in_zone("America/New_York", late_evening_utc),
            "2026-12-03"
        );
        assert_eq!(day_in_zone("Not/AZone", late_evening_utc), "2026-12-03");
    }

    #[test]
    fn should_follow_daylight_saving_in_the_zone() {
        assert_eq!(
            day_in_zone("America/New_York", 1_793_503_800_000),
            "2026-10-31"
        );
        assert_eq!(
            day_in_zone("America/New_York", 1_793_507_400_000),
            "2026-11-01"
        );
    }
}

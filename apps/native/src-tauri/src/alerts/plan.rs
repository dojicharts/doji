use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinePoint {
    pub date: String,
    pub value: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum LineKind {
    Trend,
    Hline,
    Position,
}

#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedLine {
    pub symbol: String,
    pub id: String,
    pub place: String,
    pub kind: LineKind,
    #[serde(default)]
    pub value: Option<f64>,
    #[serde(default)]
    pub from: Option<String>,
    #[serde(default)]
    pub p1: Option<LinePoint>,
    #[serde(default)]
    pub p2: Option<LinePoint>,
    #[serde(default)]
    pub extend_right: Option<bool>,
    #[serde(default)]
    pub target: Option<f64>,
    #[serde(default)]
    pub stop: Option<f64>,
    #[serde(default)]
    pub repeat: bool,
    #[serde(default)]
    pub until: Option<String>,
    #[serde(default)]
    pub fired_on: Option<String>,
    #[serde(default)]
    pub text: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum IndicatorKind {
    Rsi,
    Average,
    Move,
}

#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedIndicator {
    pub symbol: String,
    pub id: String,
    pub place: String,
    pub kind: IndicatorKind,
    pub value: f64,
    #[serde(default)]
    pub average_id: Option<String>,
    pub armed: bool,
    pub label: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AverageKind {
    Sma,
    Ema,
}

#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedAverage {
    pub id: String,
    pub kind: AverageKind,
    pub length: usize,
}

#[derive(Debug, Clone, Default, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AlertPlan {
    #[serde(default)]
    pub chat: Option<String>,
    #[serde(default)]
    pub lines: Vec<PlannedLine>,
    #[serde(default)]
    pub indicators: Vec<PlannedIndicator>,
    #[serde(default)]
    pub averages: Vec<PlannedAverage>,
}

#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AlertEvent {
    pub id: String,
    pub symbol: String,
    pub level: f64,
    pub price: f64,
    pub direction: String,
    pub at: String,
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub telegram: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FiredElsewhere {
    pub event: AlertEvent,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub drawing_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alert_id: Option<String>,
    pub day: String,
}

#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Daily {
    pub closes: Vec<f64>,
    pub last_day: String,
    #[serde(default)]
    pub timezone: Option<String>,
    #[serde(default)]
    pub every_day: Option<bool>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn should_read_a_plan_as_the_page_builds_it() {
        let plan: AlertPlan = serde_json::from_str(
            r#"{
                "chat": "42",
                "lines": [
                    {"symbol":"BTC-USD","id":"a","place":"{}","kind":"hline","value":10,"repeat":false,"text":null},
                    {"symbol":"AAPL","id":"b","place":"{}","kind":"trend","p1":{"date":"2026-01-02","value":1.5},
                     "p2":{"date":"2026-01-09","value":2},"extendRight":true,"repeat":true,"until":"2026-12-31",
                     "firedOn":"2026-03-01","text":"hola","extra":1}
                ],
                "indicators": [
                    {"symbol":"AAPL","id":"c","place":"[]","kind":"average","value":0,"averageId":"s","armed":true,"label":"Price crosses SMA 20"}
                ],
                "averages": [{"id":"s","kind":"sma","length":20}]
            }"#,
        )
        .unwrap();
        assert_eq!(plan.chat.as_deref(), Some("42"));
        assert_eq!(plan.lines[0].kind, LineKind::Hline);
        assert_eq!(plan.lines[0].value, Some(10.0));
        assert_eq!(plan.lines[1].extend_right, Some(true));
        assert_eq!(plan.lines[1].fired_on.as_deref(), Some("2026-03-01"));
        assert_eq!(plan.indicators[0].average_id.as_deref(), Some("s"));
        assert_eq!(plan.averages[0].length, 20);
    }

    #[test]
    fn should_read_an_empty_plan() {
        let plan: AlertPlan = serde_json::from_str("{}").unwrap();
        assert_eq!(plan, AlertPlan::default());
    }

    #[test]
    fn should_write_an_event_the_way_the_page_reads_it() {
        let fired = FiredElsewhere {
            event: AlertEvent {
                id: "e".into(),
                symbol: "AAPL".into(),
                level: 10.0,
                price: 10.5,
                direction: "up".into(),
                at: "2026-12-03T10:00:00.000Z".into(),
                text: None,
                label: None,
                telegram: None,
            },
            drawing_id: Some("d".into()),
            alert_id: None,
            day: "2026-12-03".into(),
        };
        assert_eq!(
            serde_json::to_value(&fired).unwrap(),
            serde_json::json!({
                "event": {"id":"e","symbol":"AAPL","level":10.0,"price":10.5,"direction":"up","at":"2026-12-03T10:00:00.000Z","text":null},
                "drawingId": "d",
                "day": "2026-12-03"
            })
        );
    }
}

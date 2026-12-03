use std::path::{Path, PathBuf};

use super::plan::FiredElsewhere;
use crate::data;

pub const FILE: &str = "alerts-pending.json";

#[derive(Default)]
pub struct Pending {
    items: Vec<FiredElsewhere>,
    root: Option<PathBuf>,
}

impl Pending {
    pub fn load(&mut self, root: &Path) {
        self.root = Some(root.to_path_buf());
        self.items = match data::read_file(root, FILE) {
            Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or_else(|error| {
                println!("alerts: {FILE} cannot be read, starting empty ({error})");
                Vec::new()
            }),
            Err(error) if error.is_missing() => Vec::new(),
            Err(error) => {
                println!(
                    "alerts: {FILE} cannot be read, starting empty ({})",
                    error.message()
                );
                Vec::new()
            }
        };
    }

    pub fn items(&self) -> &[FiredElsewhere] {
        &self.items
    }

    pub fn add(&mut self, fired: &[FiredElsewhere]) {
        self.items.extend(fired.iter().cloned());
        self.write();
    }

    pub fn drop_ids(&mut self, ids: &[String]) {
        let before = self.items.len();
        self.items.retain(|fired| !ids.contains(&fired.event.id));
        if self.items.len() != before {
            self.write();
        }
    }

    fn write(&self) {
        let Some(root) = &self.root else {
            return;
        };
        let bytes = serde_json::to_vec(&self.items).unwrap_or_default();
        if let Err(error) = data::write_file(root, FILE, &bytes, true, None) {
            println!("alerts: {FILE} cannot be written ({})", error.message());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::plan::AlertEvent;
    use super::*;

    fn fired(id: &str) -> FiredElsewhere {
        FiredElsewhere {
            event: AlertEvent {
                id: id.into(),
                symbol: "AAPL".into(),
                level: 1.0,
                price: 2.0,
                direction: "up".into(),
                at: "2026-12-03T10:00:00.000Z".into(),
                text: None,
                label: None,
                telegram: None,
            },
            drawing_id: Some("d".into()),
            alert_id: None,
            day: "2026-12-03".into(),
        }
    }

    #[test]
    fn should_keep_what_it_adds_across_a_restart() {
        let folder = tempfile::tempdir().unwrap();
        let mut pending = Pending::default();
        pending.load(folder.path());
        pending.add(&[fired("a"), fired("b")]);
        let mut again = Pending::default();
        again.load(folder.path());
        assert_eq!(again.items(), pending.items());
        assert_eq!(again.items().len(), 2);
    }

    #[test]
    fn should_drop_the_ids_the_page_recorded() {
        let folder = tempfile::tempdir().unwrap();
        let mut pending = Pending::default();
        pending.load(folder.path());
        pending.add(&[fired("a"), fired("b")]);
        pending.drop_ids(&["a".to_string(), "zzz".to_string()]);
        let mut again = Pending::default();
        again.load(folder.path());
        assert_eq!(again.items().len(), 1);
        assert_eq!(again.items()[0].event.id, "b");
    }

    #[test]
    fn should_start_empty_when_the_file_cannot_be_read() {
        let folder = tempfile::tempdir().unwrap();
        std::fs::write(folder.path().join(FILE), b"not json").unwrap();
        let mut pending = Pending::default();
        pending.load(folder.path());
        assert!(pending.items().is_empty());
    }

    #[test]
    fn should_start_empty_without_a_file() {
        let folder = tempfile::tempdir().unwrap();
        let mut pending = Pending::default();
        pending.load(folder.path());
        assert!(pending.items().is_empty());
    }
}

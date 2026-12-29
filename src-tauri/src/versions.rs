//! Earlier versions of each script, in `demos/<id>/versions/<when>.json`, where
//! `<when>` is the time it was kept, in milliseconds since 1970.
//!
//! The editor saves whenever someone stops typing for a moment, so keeping every
//! save would fill the list with the last minute or so. A version is kept when a
//! script starts to change and then every ten minutes, and before anything that
//! replaces or removes a lot of text.

use std::fs;
use std::path::{Path, PathBuf};

use serde_json::{json, Value};

use crate::storage::{atomic_write, parse_script, SCRIPT_FILE};

pub(crate) const FOLDER: &str = "versions";
const MAX_VERSIONS: usize = 10;
const EVERY_MS: u64 = 10 * 60 * 1000;

fn path(dir: &Path, when: u64) -> PathBuf {
    dir.join(FOLDER).join(format!("{when}.json"))
}

/// When each version was kept, oldest first.
fn kept(dir: &Path) -> Vec<u64> {
    let entries = fs::read_dir(dir.join(FOLDER)).into_iter().flatten().flatten();
    let mut times: Vec<u64> = entries
        .filter_map(|e| e.file_name().to_str()?.strip_suffix(".json")?.parse().ok())
        .collect();
    times.sort_unstable();
    times
}

/// Two saves of one script that say the same thing. The time of the save doesn't count.
fn same(a: &Value, b: &Value) -> bool {
    ["name", "sections", "notes"].iter().all(|k| a[k] == b[k])
}

/// Which one to give up: the one whose neighbours are closest together for its
/// age. That leaves recent versions close together and older ones further apart.
/// Never the first or the latest.
fn least_useful(times: &[u64], now: u64) -> Option<u64> {
    let crowding = |w: &[u64]| (w[2] - w[0]) as f64 / now.saturating_sub(w[1]).max(1) as f64;
    times.windows(3).min_by(|a, b| crowding(a).total_cmp(&crowding(b))).map(|w| w[1])
}

/// The latest version kept, ignoring any from the future: the computer's clock
/// may have been set back.
fn last(times: &[u64], now: u64) -> Option<u64> {
    times.iter().rev().find(|&&t| t <= now).copied()
}

/// Keeps `old`, which `new` is about to replace, if the last version is old enough.
/// Called with the scripts lock held. A version that can't be kept must not stop
/// an ordinary save, so nothing is reported.
pub(crate) fn keep_if_due(dir: &Path, old: &Value, old_bytes: &[u8], new: &Value, now: u64) {
    if !same(old, new) && last(&kept(dir), now).is_none_or(|t| now - t >= EVERY_MS) {
        let _ = keep(dir, old, old_bytes, now);
    }
}

/// Keeps the script as it is on disk, before a big change. Called with the
/// scripts lock held. Succeeds only if the copy is there.
pub(crate) fn keep_now(dir: &Path, now: u64) -> Result<(), String> {
    let bytes = fs::read(dir.join(SCRIPT_FILE)).map_err(|e| format!("Could not read the script: {e}"))?;
    let script = parse_script(&bytes).ok_or("The script file is damaged")?;
    keep(dir, &script, &bytes, now)
}

fn keep(dir: &Path, script: &Value, bytes: &[u8], now: u64) -> Result<(), String> {
    let mut times = kept(dir);
    if last(&times, now).and_then(|t| load(dir, t).ok()).is_some_and(|v| same(&v, script)) {
        return Ok(());
    }
    let mut when = now;
    while times.contains(&when) {
        when += 1;
    }
    fs::create_dir_all(dir.join(FOLDER)).map_err(|e| format!("Could not create the versions folder: {e}"))?;
    atomic_write(&path(dir, when), bytes)?;
    times.push(when);
    times.sort_unstable();
    while times.len() > MAX_VERSIONS {
        let Some(extra) = least_useful(&times, now) else { break };
        let _ = fs::remove_file(path(dir, extra));
        times.retain(|&t| t != extra);
    }
    Ok(())
}

/// One kept version, whole.
pub(crate) fn load(dir: &Path, when: u64) -> Result<Value, String> {
    let bytes = fs::read(path(dir, when)).map_err(|_| "This version can't be read")?;
    parse_script(&bytes).ok_or_else(|| "This version is damaged".into())
}

/// `[{ version, updatedAt, sections }]`, newest first, without any that are damaged.
pub(crate) fn list(dir: &Path) -> Vec<Value> {
    let describe = |when: u64| {
        let v = load(dir, when).ok()?;
        Some(json!({ "version": when, "updatedAt": v["updatedAt"], "sections": v["sections"].as_array()?.len() }))
    };
    kept(dir).into_iter().rev().filter_map(describe).collect()
}

/// The latest version that can be opened, for a script whose own files are damaged.
pub(crate) fn newest_good(dir: &Path) -> Option<(Value, Vec<u8>)> {
    kept(dir).into_iter().rev().find_map(|when| {
        let bytes = fs::read(path(dir, when)).ok()?;
        Some((parse_script(&bytes)?, bytes))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const MIN: u64 = 60_000;
    const DAY: u64 = 24 * 60 * MIN;
    const START: u64 = 1_800_000_000_000;

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("undercue-versions-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }
    fn script(text: &str) -> Value {
        json!({ "id": "aaaa", "name": "Toast", "updatedAt": format!("edited {text}"), "sections": [{ "script": text }] })
    }
    /// A save that replaces `old` with `new`.
    fn save(dir: &Path, old: &str, new: &str, now: u64) {
        let old = script(old);
        keep_if_due(dir, &old, &serde_json::to_vec(&old).unwrap(), &script(new), now);
    }
    /// Keeps `text` as the script on disk, before a big change.
    fn ask(dir: &Path, text: &str, now: u64) -> Result<(), String> {
        fs::write(dir.join(SCRIPT_FILE), serde_json::to_vec(&script(text)).unwrap()).unwrap();
        keep_now(dir, now)
    }
    /// The text of each kept version, newest first.
    fn texts(dir: &Path) -> Vec<String> {
        list(dir).iter().map(|v| {
            let s = load(dir, v["version"].as_u64().unwrap()).unwrap();
            s["sections"][0]["script"].as_str().unwrap().to_string()
        }).collect()
    }

    #[test]
    fn keeps_the_script_as_it_was_before_editing_then_every_ten_minutes() {
        let dir = folder("spacing");
        assert_eq!(list(&dir), Vec::<Value>::new());
        save(&dir, "a", "b", START);
        save(&dir, "b", "c", START + 1);
        save(&dir, "c", "d", START + 10 * MIN - 1);
        assert_eq!(texts(&dir), ["a"]);
        save(&dir, "d", "e", START + 10 * MIN);
        assert_eq!(texts(&dir), ["d", "a"]);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn keeps_one_at_once_when_asked() {
        let dir = folder("asked");
        save(&dir, "a", "b", START);
        ask(&dir, "b", START + 1).unwrap();
        ask(&dir, "c", START + 1).unwrap(); // the same moment
        assert_eq!(texts(&dir), ["c", "b", "a"]);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn says_so_when_it_cannot_keep_one_that_was_asked_for() {
        let dir = folder("cannot");
        assert!(keep_now(&dir, START).is_err(), "no script");
        fs::write(dir.join(SCRIPT_FILE), b"\0\0\0").unwrap();
        assert!(keep_now(&dir, START).is_err(), "a damaged script");
        fs::write(dir.join(FOLDER), b"in the way").unwrap();
        assert!(ask(&dir, "a", START).is_err(), "no folder");
        fs::remove_file(dir.join(FOLDER)).unwrap();
        fs::create_dir_all(dir.join(FOLDER).join(format!("{START}.tmp"))).unwrap();
        assert!(ask(&dir, "a", START).is_err(), "the copy can't be written");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_new_name_or_review_note_is_a_change() {
        let dir = folder("name");
        for (i, key) in ["name", "notes"].into_iter().enumerate() {
            let (old, mut new) = (script("a"), script("a"));
            new[key] = json!("different");
            let bytes = serde_json::to_vec(&json!({ "id": "aaaa", "sections": [i] })).unwrap();
            keep_if_due(&dir, &old, &bytes, &new, START + i as u64 * 10 * MIN);
            assert_eq!(list(&dir).len(), i + 1, "{key}");
        }
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_save_that_changes_nothing_keeps_nothing() {
        let dir = folder("unchanged");
        let (mut old, new) = (script("a"), script("a"));
        old["updatedAt"] = json!("earlier");
        keep_if_due(&dir, &old, &serde_json::to_vec(&old).unwrap(), &new, START);
        assert!(list(&dir).is_empty());
        // asking twice for the same text keeps it once
        ask(&dir, "a", START).unwrap();
        ask(&dir, "a", START + 1).unwrap();
        assert_eq!(texts(&dir), ["a"]);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_clock_set_back_neither_stops_nor_floods_it() {
        let dir = folder("clock");
        save(&dir, "a", "b", START + DAY);
        for i in 0..5 {
            save(&dir, &format!("t{i}"), "z", START + i);
        }
        assert_eq!(texts(&dir), ["a", "t0"]);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn keeps_ten_with_the_first_and_most_earlier_days_among_them() {
        let dir = folder("thin");
        // five days, two hours of steady editing each day
        for day in 0..5u64 {
            for i in 0..12u64 {
                save(&dir, &format!("{day}-{i}"), "z", START + day * DAY + i * 10 * MIN);
                assert!(list(&dir).len() <= MAX_VERSIONS);
            }
        }
        let kept = texts(&dir);
        assert_eq!(kept.len(), MAX_VERSIONS);
        assert_eq!((kept[0].as_str(), kept[9].as_str()), ("4-11", "0-0"));
        assert!(kept.contains(&"4-10".into()), "the latest ones are close together: {kept:?}");
        // a busy day must not push out the days before it
        let earlier = (0..4).filter(|day| kept.iter().any(|t| t.starts_with(&format!("{day}-")))).count();
        assert!(earlier >= 3, "{kept:?}");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn lists_what_the_editor_shows_and_skips_damaged_or_unknown_files() {
        let dir = folder("list");
        save(&dir, "a", "b", START);
        fs::write(dir.join("versions/5.json"), b"{ not json").unwrap();
        fs::write(dir.join("versions/notes.txt"), b"mine").unwrap();
        assert_eq!(list(&dir), [json!({ "version": START, "updatedAt": "edited a", "sections": 1 })]);
        assert!(load(&dir, 5).is_err());
        assert!(load(&dir, 6).is_err());
        assert!(dir.join("versions/notes.txt").exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn finds_the_newest_good_version() {
        let dir = folder("newest");
        assert!(newest_good(&dir).is_none());
        ask(&dir, "a", START).unwrap();
        ask(&dir, "b", START + 1).unwrap();
        fs::write(path(&dir, START + 1), b"\0\0\0").unwrap();
        assert_eq!(newest_good(&dir).unwrap().0, script("a"));
        fs::remove_dir_all(&dir).unwrap();
    }
}

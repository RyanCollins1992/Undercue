//! Tray icon: a safety fallback for when a hotkey has been taken by another
//! app and the main window is hidden behind the meeting. From the icon next to
//! the clock the presenter can always hide or show the teleprompter, get the
//! mouse back (turn off click-through), open Undercue, or quit. The icon exists
//! only while Undercue runs and goes away when it quits.

use tauri::menu::{IsMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Wry};

use crate::safety;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrayAction {
    ToggleTeleprompter,
    ClickThroughOff,
    OpenUndercue,
    Quit,
}

/// The menu, top to bottom: item id, label, and what it does.
pub const ITEMS: [(&str, &str, TrayAction); 4] = [
    ("toggle-teleprompter", "Hide or show the teleprompter", TrayAction::ToggleTeleprompter),
    ("click-through-off", "Turn off click-through", TrayAction::ClickThroughOff),
    ("open-undercue", "Open Undercue", TrayAction::OpenUndercue),
    ("quit", "Quit Undercue", TrayAction::Quit),
];

/// The action for a clicked menu item, if the id is one of ours.
pub fn action_for(id: &str) -> Option<TrayAction> {
    ITEMS.iter().find(|(item, _, _)| *item == id).map(|(_, _, action)| *action)
}

/// Adds the tray icon and its menu. Called once at start-up.
pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let items = ITEMS
        .iter()
        .map(|(id, label, _)| MenuItem::with_id(app, *id, *label, true, None::<&str>))
        .collect::<tauri::Result<Vec<_>>>()?;
    let separator = PredefinedMenuItem::separator(app)?;
    // Every item in order, with a separator above the last one (Quit).
    let mut entries: Vec<&dyn IsMenuItem<Wry>> = items.iter().map(|i| i as &dyn IsMenuItem<Wry>).collect();
    entries.insert(entries.len() - 1, &separator);
    let menu = Menu::with_items(app, &entries)?;

    let mut tray = TrayIconBuilder::with_id("undercue")
        .tooltip("Undercue")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| run(app, event.id().as_ref()));
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

fn run(app: &AppHandle, id: &str) {
    match action_for(id) {
        Some(TrayAction::ToggleTeleprompter) => safety::toggle_teleprompter(app),
        Some(TrayAction::ClickThroughOff) => safety::click_through_off(app),
        Some(TrayAction::OpenUndercue) => crate::focus_main(app),
        Some(TrayAction::Quit) => app.exit(0),
        None => {}
    }
}

#[cfg(test)]
mod tests {
    use super::{action_for, TrayAction, ITEMS};
    use std::collections::HashSet;

    #[test]
    fn each_menu_item_runs_its_own_action() {
        assert_eq!(action_for("toggle-teleprompter"), Some(TrayAction::ToggleTeleprompter));
        assert_eq!(action_for("click-through-off"), Some(TrayAction::ClickThroughOff));
        assert_eq!(action_for("open-undercue"), Some(TrayAction::OpenUndercue));
        assert_eq!(action_for("quit"), Some(TrayAction::Quit));
    }

    #[test]
    fn unknown_ids_do_nothing() {
        for id in ["", "Quit", "quit ", "toggle", "undercue"] {
            assert_eq!(action_for(id), None, "id {id:?}");
        }
    }

    #[test]
    fn ids_and_actions_are_unique_and_every_action_is_offered() {
        let ids: HashSet<_> = ITEMS.iter().map(|(id, _, _)| *id).collect();
        assert_eq!(ids.len(), ITEMS.len(), "duplicate menu id");
        let actions: Vec<_> = ITEMS.iter().map(|(_, _, a)| *a).collect();
        for wanted in [TrayAction::ToggleTeleprompter, TrayAction::ClickThroughOff, TrayAction::OpenUndercue, TrayAction::Quit] {
            assert_eq!(actions.iter().filter(|a| **a == wanted).count(), 1, "{wanted:?}");
        }
        assert!(ITEMS.iter().all(|(_, label, _)| !label.trim().is_empty()));
    }

    #[test]
    fn the_safety_actions_come_first_and_quit_last() {
        // The two items a presenter needs in a hurry are at the top; Quit is
        // last, below a separator, so it isn't clicked by mistake.
        assert_eq!(ITEMS[0].2, TrayAction::ToggleTeleprompter);
        assert_eq!(ITEMS[1].2, TrayAction::ClickThroughOff);
        assert_eq!(ITEMS[ITEMS.len() - 1].2, TrayAction::Quit);
    }
}

//! Small secrets on Android: encrypted with a key that the phone's Keystore made and never gives out.
//! The other half is android/src/main/java/KeysPlugin.kt. The other systems have a store of their own.
#![cfg(target_os = "android")]

use std::sync::OnceLock;

use serde::{Deserialize, Serialize};
use tauri::{
    plugin::{Builder, PluginHandle, TauriPlugin},
    Wry,
};

static KEYS: OnceLock<PluginHandle<Wry>> = OnceLock::new();

#[derive(Serialize)]
struct Question<'a> {
    name: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    value: Option<&'a str>,
}

#[derive(Deserialize)]
struct Answer {
    value: Option<String>,
}

pub fn init() -> TauriPlugin<Wry> {
    Builder::new("rune-android")
        .setup(|_, api| {
            let keys = api.register_android_plugin("dev.rune.android", "KeysPlugin")?;
            let _ = KEYS.set(keys);
            Ok(())
        })
        .build()
}

fn ask(command: &str, name: &str, value: Option<&str>) -> Result<Option<String>, String> {
    let keys = KEYS.get().ok_or("The Keystore is not ready")?;
    keys.run_mobile_plugin::<Answer>(command, Question { name, value })
        .map(|answer| answer.value)
        .map_err(|e| e.to_string())
}

/// Nothing when there is none, or when it can no longer be read: the person then signs in again.
pub fn get(name: &str) -> Result<Option<String>, String> {
    ask("get", name, None)
}

pub fn set(name: &str, value: &str) -> Result<(), String> {
    ask("set", name, Some(value)).map(|_| ())
}

pub fn delete(name: &str) -> Result<(), String> {
    ask("delete", name, None).map(|_| ())
}

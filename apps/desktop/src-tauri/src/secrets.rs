//! Where the sign-in and the key of the online AI are kept: Windows' Credential Manager, Apple's
//! Keychain, or a file only Android's Keystore can read. Never in plain text, never in the browser.

type Result<T> = std::result::Result<T, String>;

#[cfg(not(target_os = "android"))]
mod store {
    use super::Result;

    fn text(error: keyring::Error) -> String {
        error.to_string()
    }

    fn entry(name: &str) -> Result<keyring::Entry> {
        keyring::Entry::new(crate::ID, name).map_err(text)
    }

    pub fn get(name: &str) -> Result<Option<String>> {
        match entry(name)?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(text(e)),
        }
    }

    pub fn set(name: &str, value: &str) -> Result<()> {
        entry(name)?.set_password(value).map_err(text)
    }

    pub fn delete(name: &str) -> Result<()> {
        match entry(name)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(text(e)),
        }
    }
}

#[cfg(target_os = "android")]
use tauri_plugin_rune_android as store;

pub fn get(name: &str) -> Result<Option<String>> {
    store::get(name)
}

pub fn set(name: &str, value: &str) -> Result<()> {
    store::set(name, value)
}

pub fn delete(name: &str) -> Result<()> {
    store::delete(name)
}

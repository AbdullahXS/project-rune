//! Where films may be played from. A film of a review plays while it loads, straight from the server the
//! person chose. The content policy of the page has to allow that, and it is the same file for
//! everybody, so the address is put in when the page is served: only the part of that server that hands
//! out films, never "https:" as a whole. A film from anywhere else could tell a stranger that it was
//! opened.

use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};

use tauri::{
    http::{header::CONTENT_SECURITY_POLICY, HeaderValue, Response},
    State, Url, WebviewWindow,
};

/// As it stands in tauri.conf.json.
const RULE: &str = "media-src 'self' blob:";

pub struct Films {
    kept: PathBuf,
    /// One at most: another server takes the place of the one before.
    server: Mutex<Option<String>>,
    /// The workspace on this computer.
    own: Option<String>,
}

/// The address as the policy takes it, or nothing. Only scheme, host and port are taken from what was
/// handed over; the path is one of the two where a server of Rune answers.
fn place(server: &str) -> Option<String> {
    // Before anything reads it as an address: that would quietly leave out line breaks and spaces.
    let plain =
        |c: char| c.is_ascii_alphanumeric() || matches!(c, ':' | '/' | '.' | '-' | '[' | ']');
    if !server.chars().all(plain) {
        return None;
    }
    let url = Url::parse(server).ok()?;
    let here = matches!(url.host_str(), Some("localhost" | "127.0.0.1"));
    if !(url.scheme() == "https" || (url.scheme() == "http" && here)) {
        return None;
    }
    let path = match url.path().trim_end_matches('/') {
        "" => "/play/",
        "/api" => "/api/play/",
        _ => return None,
    };
    Some(format!("{}{path}", url.origin().ascii_serialization()))
}

impl Films {
    pub fn new(kept: PathBuf, port: Option<u16>) -> Self {
        let server = read(&kept);
        Self {
            kept,
            server: Mutex::new(server),
            own: port.and_then(|port| place(&format!("http://127.0.0.1:{port}"))),
        }
    }

    /// Counts from the next time the page is loaded. An address that is refused leaves none behind.
    fn set(&self, server: Option<&str>) -> Result<(), String> {
        let address = server.and_then(place);
        let refused = server.is_some() && address.is_none();
        let mut now = self.server.lock().map_err(|e| e.to_string())?;
        if *now != address {
            match &address {
                Some(address) => fs::write(&self.kept, address).map_err(|e| e.to_string())?,
                None => {
                    if self.kept.exists() {
                        fs::remove_file(&self.kept).map_err(|e| e.to_string())?;
                    }
                }
            }
            *now = address;
        }
        if refused {
            return Err("Films of this server are loaded whole.".into());
        }
        Ok(())
    }

    fn policy(&self, policy: &str) -> String {
        let server = self.server.lock().ok().and_then(|s| s.clone());
        let more: String = [&server, &self.own]
            .into_iter()
            .flatten()
            .map(|address| format!(" {address}"))
            .collect();
        policy.replacen(RULE, &format!("{RULE}{more}"), 1)
    }

    /// For every answer to the page. Only the page itself carries a policy.
    pub fn allow<B>(&self, response: &mut Response<B>) {
        let headers = response.headers_mut();
        let Some(old) = headers
            .get(CONTENT_SECURITY_POLICY)
            .and_then(|v| v.to_str().ok())
        else {
            return;
        };
        if let Ok(new) = HeaderValue::from_str(&self.policy(old)) {
            headers.insert(CONTENT_SECURITY_POLICY, new);
        }
    }
}

/// What was written is checked again: somebody may have changed the file.
fn read(kept: &Path) -> Option<String> {
    place(fs::read_to_string(kept).ok()?.strip_suffix("/play/")?)
}

/// The server the person signs in to; none when they signed out. Only the editor itself may say so, not
/// a second window and nothing that is shown inside the page (capabilities/main.json).
#[tauri::command(async)]
pub fn films_from(
    window: WebviewWindow,
    films: State<'_, Films>,
    server: Option<String>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Not from here.".into());
    }
    films.set(server.as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;

    const POLICY: &str = "default-src 'self'; media-src 'self' blob:; connect-src 'self' https:";

    fn with(more: &str) -> String {
        POLICY.replace(RULE, &format!("{RULE}{more}"))
    }

    #[test]
    fn only_the_films_of_the_chosen_server_are_let_in() {
        let dir = tempfile::tempdir().unwrap();
        let kept = dir.path().join("films-from");
        let films = Films::new(kept.clone(), Some(5123));
        let own = " http://127.0.0.1:5123/play/";
        assert_eq!(films.policy(POLICY), with(own));

        films.set(Some("https://studio.example/api")).unwrap();
        // Another server takes its place.
        films.set(Some("https://other.example:8443")).unwrap();
        let both = with(&format!(" https://other.example:8443/play/{own}"));
        assert_eq!(films.policy(POLICY), both);
        // At the next start too.
        assert_eq!(Films::new(kept.clone(), Some(5123)).policy(POLICY), both);

        let mut answer = Response::new(());
        films.allow(&mut answer);
        assert!(answer.headers().is_empty());
        answer
            .headers_mut()
            .insert(CONTENT_SECURITY_POLICY, HeaderValue::from_static(POLICY));
        films.allow(&mut answer);
        assert_eq!(answer.headers()[CONTENT_SECURITY_POLICY], both);

        // Signed out.
        films.set(None).unwrap();
        assert!(!kept.exists());
        assert_eq!(films.policy(POLICY), with(own));
    }

    #[test]
    fn nothing_else_gets_into_the_policy() {
        let dir = tempfile::tempdir().unwrap();
        let films = Films::new(dir.path().join("films-from"), None);
        for bad in [
            "",
            "https:",
            "https://",
            "studio.example",
            "http://studio.example",
            "http://127.0.0.1.studio.example",
            "http://localhost.studio.example",
            "ftp://studio.example",
            "https://me:secret@studio.example",
            "https://me@studio.example",
            "https://studio.example/?a=b",
            "https://studio.example/#a",
            "https://studio.example/elsewhere",
            "https://studio.example/api/../..//evil",
            "https://studio.example;script-src *",
            "https://studio.example/;script-src",
            "https://studio.example https://evil.example",
            "https://studio.example\thttps://evil.example",
            "https://studio.example\r\nX-Header: 1",
            "https://studio.exa\nmple",
            " https://studio.example",
            "https://studio.example,https://evil.example",
            "https://*",
            "https://*.example",
            "https://studio.example:*",
            "https://studio.example:99999",
            "https://studio.example/'unsafe-inline'",
            "https://studio.example%3b",
            "https:\\\\studio.example",
            "https://m\u{fc}ller.example",
            "javascript:alert(1)",
            "data:text/html,x",
            "blob:https://studio.example/1",
        ] {
            films.set(Some("https://studio.example")).unwrap();
            assert!(films.set(Some(bad)).is_err(), "{bad:?}");
            // Refused, and the one before is not left standing either.
            assert_eq!(films.policy(POLICY), POLICY, "{bad:?}");
        }
        let kept = dir.path().join("changed-by-hand");
        for text in [
            "https: 'unsafe-inline'",
            "https:/play/",
            "https://a.example; script-src */play/",
        ] {
            fs::write(&kept, text).unwrap();
            assert_eq!(Films::new(kept.clone(), None).policy(POLICY), POLICY);
        }
    }

    #[test]
    fn the_rule_is_the_one_in_the_policy_of_the_app() {
        let settings = include_str!("../tauri.conf.json");
        assert_eq!(settings.matches(&format!("{RULE};")).count(), 1);
    }
}

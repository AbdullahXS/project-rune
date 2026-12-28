//! Requests to the online AI a person switched on (docs/architecture/0025-online-ai.md). The key goes
//! into Windows' Credential Manager and never comes back out to the web layer: that layer writes the
//! question, this one adds the key and sends it to the one address the key was saved for.

use std::{collections::HashMap, net::IpAddr, sync::Mutex, time::Duration};

use reqwest::{redirect::Policy, Client, RequestBuilder};
use serde::{Deserialize, Serialize};
use tauri::{
    ipc::{Channel, InvokeResponseBody},
    State, Url,
};

type Result<T> = std::result::Result<T, String>;

/// Beside the others, but not one of those `secret_get` hands out.
const ENTRY: &str = if cfg!(test) {
    "online-ai-test"
} else {
    "online-ai"
};
const ANTHROPIC: &str = "https://api.anthropic.com/v1";
const ANTHROPIC_VERSION: &str = "2026-10-21";
/// Pictures are made small first, so a question is never larger than this.
const LONGEST_QUESTION: usize = 16 << 20;
const LONGEST_ANSWER: usize = 4 << 20;
const LONGEST_ERROR: usize = 16 << 10;
const LONGEST_KEY: usize = 1000;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Anthropic,
    /// Any server that speaks OpenAI's chat completions, also one on this computer.
    Compatible,
}

#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Call {
    Models,
    Message,
}

#[derive(Serialize, Deserialize)]
struct Saved {
    provider: Provider,
    base: String,
    key: Option<String>,
}

/// What the web layer may know about it.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Connection {
    provider: Provider,
    base: String,
    has_key: bool,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Reply {
    status: u16,
    /// What the server said instead of answering, without the key.
    error: Option<String>,
    /// How many pieces were sent, because they may arrive after this.
    pieces: u32,
}

fn text(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn on_this_computer(url: &Url) -> bool {
    match url.host_str() {
        Some("localhost") => true,
        Some(host) => host
            .trim_matches(['[', ']'])
            .parse::<IpAddr>()
            .is_ok_and(|ip| ip.is_loopback()),
        None => false,
    }
}

/// Encrypted, unless it never leaves this computer.
fn clean_base(provider: Provider, base: &str) -> Result<String> {
    if provider == Provider::Anthropic {
        return Ok(ANTHROPIC.into());
    }
    let url = Url::parse(base.trim()).map_err(|_| "This is not a web address.")?;
    let safe = url.scheme() == "https" || (url.scheme() == "http" && on_this_computer(&url));
    if !safe {
        return Err("The address must begin with https://, unless it is on this computer.".into());
    }
    let plain = url.username().is_empty()
        && url.password().is_none()
        && url.query().is_none()
        && url.fragment().is_none();
    if !plain {
        return Err("The address may not contain a name, a password, ? or #.".into());
    }
    Ok(url.as_str().trim_end_matches('/').into())
}

fn clean_key(key: Option<String>) -> Result<Option<String>> {
    let Some(key) = key.map(|k| k.trim().to_owned()).filter(|k| !k.is_empty()) else {
        return Ok(None);
    };
    if key.len() > LONGEST_KEY || !key.bytes().all(|b| b.is_ascii_graphic()) {
        return Err("This is not a key.".into());
    }
    Ok(Some(key))
}

fn request(client: &Client, saved: &Saved, call: Call, body: String) -> RequestBuilder {
    let base = &saved.base;
    let mut request = match (saved.provider, call) {
        (Provider::Anthropic, Call::Models) => client.get(format!("{base}/models?limit=100")),
        (Provider::Compatible, Call::Models) => client.get(format!("{base}/models")),
        (Provider::Anthropic, Call::Message) => client.post(format!("{base}/messages")).body(body),
        (Provider::Compatible, Call::Message) => {
            client.post(format!("{base}/chat/completions")).body(body)
        }
    };
    if saved.provider == Provider::Anthropic {
        request = request.header("anthropic-version", ANTHROPIC_VERSION);
    }
    if let Some(key) = &saved.key {
        request = request.bearer_auth(key);
    }
    request.header("content-type", "application/json")
}

/// Never follows a redirect, which could lead the question elsewhere, and never tries twice.
async fn ask(
    saved: Saved,
    call: Call,
    body: String,
    mut piece: impl FnMut(Vec<u8>) -> Result<()>,
) -> Result<Reply> {
    let mut builder = Client::builder()
        .redirect(Policy::none())
        .retry(reqwest::retry::never())
        .connect_timeout(Duration::from_secs(20))
        // A model on this computer may need minutes to load before its first word.
        .read_timeout(Duration::from_secs(300));
    if Url::parse(&saved.base).is_ok_and(|url| on_this_computer(&url)) {
        builder = builder.no_proxy();
    }
    let client = builder.build().map_err(text)?;
    // The error may name the address, never the headers.
    let unreachable = |_| "Could not reach the AI service.".to_string();
    let mut response = request(&client, &saved, call, body)
        .send()
        .await
        .map_err(unreachable)?;
    let status = response.status().as_u16();
    let good = response.status().is_success();
    let (mut size, mut pieces, mut said) = (0, 0, Vec::new());
    while let Some(bytes) = response
        .chunk()
        .await
        .map_err(|_| "The connection to the AI service was lost.")?
    {
        size += bytes.len();
        if !good {
            said.extend_from_slice(&bytes);
            if size > LONGEST_ERROR {
                break;
            }
        } else if size > LONGEST_ANSWER {
            return Err("The answer was too long.".into());
        } else {
            piece(bytes.to_vec())?;
            pieces += 1;
        }
    }
    let error = (!good).then(|| {
        let said = String::from_utf8_lossy(&said).into_owned();
        match &saved.key {
            Some(key) => said.replace(key.as_str(), "…"),
            None => said,
        }
    });
    Ok(Reply {
        status,
        error,
        pieces,
    })
}

fn entry() -> Result<keyring::Entry> {
    keyring::Entry::new(crate::ID, ENTRY).map_err(text)
}

fn saved() -> Result<Option<Saved>> {
    match entry()?.get_password() {
        Ok(value) => Ok(serde_json::from_str(&value).ok()),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(text(e)),
    }
}

/// Saves the address together with its key, so that a key can only ever go where it was meant to.
#[tauri::command(async)]
pub fn ai_connect(provider: Provider, base: String, key: Option<String>) -> Result<Connection> {
    let saved = Saved {
        provider,
        base: clean_base(provider, &base)?,
        key: clean_key(key)?,
    };
    let value = serde_json::to_string(&saved).map_err(text)?;
    entry()?.set_password(&value).map_err(text)?;
    Ok(Connection {
        provider,
        has_key: saved.key.is_some(),
        base: saved.base,
    })
}

#[tauri::command(async)]
pub fn ai_connection() -> Result<Option<Connection>> {
    Ok(saved()?.map(|s| Connection {
        provider: s.provider,
        has_key: s.key.is_some(),
        base: s.base,
    }))
}

#[tauri::command(async)]
pub fn ai_forget() -> Result<()> {
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(text(e)),
    }
}

/// How to stop each question under way; nothing for one that was stopped before it began.
#[derive(Default)]
pub struct Questions(Mutex<HashMap<u32, Option<Box<dyn Fn() + Send>>>>);

const STOPPED: &str = "Stopped.";

#[tauri::command]
pub async fn ai_send(
    questions: State<'_, Questions>,
    id: u32,
    call: Call,
    body: String,
    answer: Channel<InvokeResponseBody>,
) -> Result<Reply> {
    if body.len() > LONGEST_QUESTION {
        return Err("The question is too large.".into());
    }
    let saved = saved()?.ok_or("Online AI is not set up.")?;
    let work = {
        let mut open = questions.0.lock().map_err(text)?;
        if open.remove(&id).is_some() {
            return Err(STOPPED.into());
        }
        let work = tauri::async_runtime::spawn(ask(saved, call, body, move |bytes| {
            answer.send(InvokeResponseBody::Raw(bytes)).map_err(text)
        }));
        let handle = work.inner().abort_handle();
        open.insert(id, Some(Box::new(move || handle.abort())));
        work
    };
    // Stopping drops the request, which closes the connection at once.
    let reply = work.await.unwrap_or_else(|_| Err(STOPPED.into()));
    questions.0.lock().map_err(text)?.remove(&id);
    reply
}

#[tauri::command]
pub fn ai_stop(questions: State<'_, Questions>, id: u32) -> Result<()> {
    match questions.0.lock().map_err(text)?.entry(id) {
        std::collections::hash_map::Entry::Occupied(open) => {
            if let Some(stop) = open.get() {
                stop();
            }
        }
        std::collections::hash_map::Entry::Vacant(early) => {
            early.insert(None);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{Read, Write},
        net::TcpListener,
        thread::{self, JoinHandle},
    };

    /// Answers one request with the given bytes and returns what was asked.
    fn server(answer: &'static str) -> (String, JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}/v1", listener.local_addr().unwrap());
        let asked = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut seen = String::new();
            let mut buffer = [0; 4096];
            loop {
                let n = stream.read(&mut buffer).unwrap();
                seen.push_str(&String::from_utf8_lossy(&buffer[..n]));
                if n == 0 || seen.ends_with("\r\n\r\n") || seen.ends_with('}') {
                    break;
                }
            }
            stream.write_all(answer.as_bytes()).unwrap();
            seen
        });
        (base, asked)
    }

    fn with(base: String, provider: Provider) -> Saved {
        Saved {
            provider,
            base,
            key: Some("test-key-not-real".into()),
        }
    }

    fn run(saved: Saved, call: Call, body: &str) -> (Result<Reply>, Vec<u8>) {
        let mut got = Vec::new();
        let reply = tauri::async_runtime::block_on(ask(saved, call, body.into(), |bytes| {
            got.extend(bytes);
            Ok(())
        }));
        (reply, got)
    }

    #[test]
    fn addresses_are_encrypted_or_on_this_computer() {
        let clean = |base| clean_base(Provider::Compatible, base);
        assert_eq!(
            clean(" https://ai.example/v1/ ").unwrap(),
            "https://ai.example/v1"
        );
        for here in [
            "http://localhost:11434/v1",
            "http://127.0.0.1:1/v1",
            "http://[::1]:1/v1",
        ] {
            assert_eq!(clean(here).unwrap(), here);
        }
        for bad in [
            "http://ai.example/v1",
            "http://192.168.1.5/v1",
            "http://localhost.evil.example/v1",
            "http://127.0.0.1.evil.example/v1",
            "https://me:secret@ai.example/v1",
            "https://ai.example/v1?key=1",
            "https://ai.example/v1#a",
            "file:///C:/Windows/win.ini",
            "nonsense",
        ] {
            assert!(clean(bad).is_err(), "{bad}");
        }
        assert_eq!(
            clean_base(Provider::Anthropic, "https://evil.example").unwrap(),
            ANTHROPIC
        );
    }

    #[test]
    fn keys_cannot_carry_other_headers() {
        assert_eq!(clean_key(Some("  ".into())).unwrap(), None);
        assert_eq!(clean_key(Some(" abc ".into())).unwrap().unwrap(), "abc");
        for bad in ["a\r\nx: y", "a b", "é", &"k".repeat(LONGEST_KEY + 1)] {
            assert!(clean_key(Some(bad.into())).is_err());
        }
    }

    #[test]
    fn asks_with_the_key_and_passes_the_answer_on() {
        let (base, asked) =
            server("HTTP/1.1 200 OK\r\ncontent-length: 9\r\nconnection: close\r\n\r\ndata: {}\n");
        let (reply, got) = run(with(base, Provider::Anthropic), Call::Message, "{\"a\":1}");
        assert_eq!(reply.unwrap().status, 200);
        assert_eq!(got, b"data: {}\n");
        let asked = asked.join().unwrap().to_lowercase();
        assert!(asked.starts_with("post /v1/messages http/1.1"));
        assert!(asked.contains("authorization: bearer test-key-not-real"));
        assert!(asked.contains(&format!("anthropic-version: {ANTHROPIC_VERSION}")));
        assert!(asked.ends_with("{\"a\":1}"));
    }

    #[test]
    fn an_error_never_repeats_the_key() {
        let (base, asked) = server(
            "HTTP/1.1 401 No\r\ncontent-length: 25\r\nconnection: close\r\n\r\nWrong: test-key-not-real!",
        );
        let (reply, got) = run(with(base, Provider::Compatible), Call::Models, "");
        let reply = reply.unwrap();
        assert_eq!((reply.status, reply.pieces), (401, 0));
        assert_eq!(reply.error.unwrap(), "Wrong: …!");
        assert!(got.is_empty());
        assert!(asked.join().unwrap().starts_with("GET /v1/models HTTP/1.1"));
    }

    #[test]
    fn does_not_follow_the_server_elsewhere() {
        let (elsewhere, other) = server("HTTP/1.1 200 OK\r\ncontent-length: 0\r\n\r\n");
        let location = format!(
            "HTTP/1.1 307 Go\r\nlocation: {elsewhere}\r\ncontent-length: 0\r\nconnection: close\r\n\r\n"
        );
        let (base, _) = server(Box::leak(location.into_boxed_str()));
        let (reply, _) = run(with(base, Provider::Compatible), Call::Message, "{}");
        assert_eq!(reply.unwrap().status, 307);
        assert!(!other.is_finished());
    }

    #[test]
    fn keeps_the_key_from_the_web_layer_and_forgets_it() {
        let expected =
            r#"{"provider":"anthropic","base":"https://api.anthropic.com/v1","hasKey":true}"#;
        let given = ai_connect(Provider::Anthropic, String::new(), Some("not-real".into()));
        assert_eq!(serde_json::to_string(&given.unwrap()).unwrap(), expected);
        let kept = ai_connection().unwrap().unwrap();
        assert_eq!(serde_json::to_string(&kept).unwrap(), expected);
        assert!(crate::commands::secret_get(ENTRY.into()).is_err());
        assert!(crate::commands::secret_get("online-ai".into()).is_err());
        // A new address takes no key along.
        let base = "https://ai.example/v1".to_string();
        assert!(
            !ai_connect(Provider::Compatible, base, None)
                .unwrap()
                .has_key
        );
        assert_eq!(saved().unwrap().unwrap().key, None);
        ai_forget().unwrap();
        assert!(ai_connection().unwrap().is_none());
    }
}

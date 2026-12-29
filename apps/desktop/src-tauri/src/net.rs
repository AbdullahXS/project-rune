//! Requests to servers. Windows and Apple encrypt them themselves; on Android Rune brings that along.

#[cfg(not(target_os = "android"))]
pub fn client() -> reqwest::ClientBuilder {
    reqwest::Client::builder()
}

/// Android's own list of authorities is only within reach of Java, so this is Mozilla's.
#[cfg(target_os = "android")]
pub fn client() -> reqwest::ClientBuilder {
    use reqwest::Certificate;
    // Only the first call does anything.
    let _ = rustls::crypto::ring::default_provider().install_default();
    let roots = webpki_root_certs::TLS_SERVER_ROOT_CERTS
        .iter()
        .filter_map(|root| Certificate::from_der(root).ok());
    reqwest::Client::builder().tls_certs_only(roots)
}

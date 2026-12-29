fn main() {
    // No commands: only Rune's own Rust code may ask, never the page.
    tauri_plugin::Builder::new(&[])
        .android_path("android")
        .build();
}

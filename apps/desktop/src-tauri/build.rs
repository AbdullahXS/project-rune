fn main() {
    // Only commands listed here can be granted in capabilities/.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "store_get",
            "store_put",
            "store_delete",
            "store_keys",
            "file_open",
            "file_save",
            "take_opened_files",
            "secret_get",
            "secret_set",
            "secret_delete",
            "service_start",
        ]),
    ))
    .expect("failed to run tauri-build");
}

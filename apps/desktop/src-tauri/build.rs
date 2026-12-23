fn main() {
    // Only commands listed here can be granted in capabilities/.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "store_get",
            "store_put",
            "store_delete",
            "store_keys",
            "file_open",
            "media_begin",
            "media_commit",
            "media_size",
            "media_read",
            "save_begin",
            "save_commit",
            "upload_append",
            "upload_abort",
            "take_opened_files",
            "secret_get",
            "secret_set",
            "secret_delete",
            "service_start",
            "update_check",
            "update_install",
        ]),
    ))
    .expect("failed to run tauri-build");
}

fn main() {
    println!("cargo:rerun-if-changed=setup.manifest");
    let mut resource = tauri_winres::WindowsResource::new();
    resource
        .set_icon("../src-tauri/icons/icon.ico")
        .set_manifest_file("setup.manifest")
        .set("ProductName", "Rune")
        .set("FileDescription", "Rune Setup");
    resource.compile().expect("the icon and manifest");
}

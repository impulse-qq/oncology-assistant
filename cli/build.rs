use std::env;
use std::path::Path;

fn main() {
    // The packaged helper runs the same native PDF/OCR worker as the desktop.
    // Keep its code page in sync even in a non-English installation directory.
    let manifest =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../resources/packaging/windows-app.manifest");
    println!("cargo:rerun-if-changed={}", manifest.display());
    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows")
        && env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc")
    {
        println!("cargo:rustc-link-arg-bin=agentero-cli=/MANIFEST:EMBED");
        println!(
            "cargo:rustc-link-arg-bin=agentero-cli=/MANIFESTINPUT:{}",
            manifest.display()
        );
    }
}

// Run Tauri's recovery without building the window. The files in this test aren't held open,
// so use the same rename as computer::rename without its two seconds of retries.
extern crate self as computer;
pub use std::fs::rename;

#[path = "../apps/desktop/src/update/mend.rs"]
mod mend;

fn main() -> std::io::Result<()> {
    let folder = std::env::args_os().nth(1).expect("installation folder");
    mend::mend(std::path::Path::new(&folder))
}

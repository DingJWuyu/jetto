// Windows finds a native executable on PATH. Forward its arguments and standard streams to the test program.
use std::env;
use std::os::windows::process::CommandExt;
use std::process::{Command, exit};

fn main() {
    let file = env::current_exe().unwrap();
    let result = Command::new(env::var_os("JETTO_TEST_NODE").unwrap())
        .arg(file.with_file_name("agent.mjs"))
        .arg(file.file_stem().unwrap())
        .args(env::args_os().skip(1))
        .creation_flags(0x08000000) // CREATE_NO_WINDOW
        .status()
        .unwrap();
    exit(result.code().unwrap_or(1));
}

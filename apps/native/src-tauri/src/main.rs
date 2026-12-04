#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // The bridge of the AI apps starts neither the window nor the single instance of the app.
    if std::env::args()
        .skip(1)
        .any(|argument| argument == doji_lib::MCP_FLAG)
    {
        std::process::exit(doji_lib::bridge_main());
    }
    doji_lib::run()
}

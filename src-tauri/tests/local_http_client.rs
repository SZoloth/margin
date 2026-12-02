//! Runs as its own test binary because it sets proxy variables for the process.

use std::io::{Read, Write};
use std::net::TcpListener;
use std::time::Duration;

/// Answers one request with `status`, on an ephemeral loopback port.
fn serve_once(status: u16) -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    std::thread::spawn(move || {
        if let Ok((mut stream, _)) = listener.accept() {
            let mut buf = [0u8; 1024];
            let _ = stream.read(&mut buf);
            let reply = format!("HTTP/1.1 {status} X\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            let _ = stream.write_all(reply.as_bytes());
        }
    });
    port
}

fn status_of(client: &reqwest::Client, port: u16) -> u16 {
    tauri::async_runtime::block_on(async {
        client
            .get(format!("http://127.0.0.1:{port}/status"))
            .timeout(Duration::from_secs(5))
            .send()
            .await
            .expect("request failed")
            .status()
            .as_u16()
    })
}

#[test]
fn loopback_requests_ignore_the_proxy() {
    // A test-owned proxy answers 299; the real origin answers 200.
    let proxy = serve_once(299);
    for key in ["HTTP_PROXY", "http_proxy"] {
        std::env::set_var(key, format!("http://127.0.0.1:{proxy}"));
    }
    for key in ["NO_PROXY", "no_proxy", "ALL_PROXY", "all_proxy", "REQUEST_METHOD"] {
        std::env::remove_var(key);
    }

    // Baseline: a default client does go through the proxy, so the check below means something.
    let origin = serve_once(200);
    assert_eq!(status_of(&reqwest::Client::new(), origin), 299, "default client skipped the proxy");

    let origin = serve_once(200);
    let client = margin_lib::commands::keep_local::local_http_client();
    assert_eq!(status_of(&client, origin), 200, "Margin's client went through the proxy");
}

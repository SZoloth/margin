//! Runs as its own test binary because it sets HTTP_PROXY for the process.

use std::io::{Read, Write};
use std::net::TcpListener;

#[test]
fn loopback_requests_ignore_the_system_proxy() {
    // A proxy that refuses connections: any request routed to it fails.
    std::env::set_var("HTTP_PROXY", "http://127.0.0.1:9");
    std::env::set_var("http_proxy", "http://127.0.0.1:9");

    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let server = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let mut buf = [0u8; 1024];
        let _ = stream.read(&mut buf);
        stream
            .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
            .unwrap();
    });

    let client = margin_lib::commands::keep_local::local_http_client();
    let status = tauri::async_runtime::block_on(async {
        client
            .get(format!("http://127.0.0.1:{port}/status"))
            .send()
            .await
            .map(|r| r.status())
    });

    assert_eq!(status.expect("request went through the proxy").as_u16(), 200);
    server.join().unwrap();
}

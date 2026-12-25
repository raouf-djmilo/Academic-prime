// Constant-time HMAC-SHA256 verification with replay-window protection
use hmac::{Hmac, Mac};
use sha2::Sha256;
use std::time::{SystemTime, UNIX_EPOCH};

type HmacSha256 = Hmac<Sha256>;

pub fn compute_hmac_hex(secret: &str, timestamp: &str, body: &[u8]) -> Result<String, String> {
    let mut mac =
        HmacSha256::new_from_slice(secret.as_bytes()).map_err(|e| format!("HMAC init: {e}"))?;
    mac.update(timestamp.as_bytes());
    mac.update(b".");
    mac.update(body);
    Ok(hex::encode(mac.finalize().into_bytes()))
}

pub fn verify_signed_request(
    secret: &str,
    timestamp_header: &str,
    signature_header: &str,
    body: &[u8],
    max_skew_sec: i64,
) -> Result<(), &'static str> {
    let ts: i64 = timestamp_header
        .trim()
        .parse()
        .map_err(|_| "INVALID_TIMESTAMP")?;

    let now_sec = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "CLOCK_ERROR")?
        .as_secs() as i64;

    if (now_sec - ts).abs() > max_skew_sec {
        return Err("TIMESTAMP_EXPIRED");
    }

    let provided_sig = hex::decode(signature_header.trim().trim_start_matches("sha256="))
        .map_err(|_| "INVALID_SIGNATURE_FORMAT")?;

    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).map_err(|_| "HMAC_ERROR")?;
    mac.update(timestamp_header.trim().as_bytes());
    mac.update(b".");
    mac.update(body);

    mac.verify_slice(&provided_sig)
        .map_err(|_| "SIGNATURE_MISMATCH")
}

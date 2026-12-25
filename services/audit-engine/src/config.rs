use std::env;
use std::path::PathBuf;

#[derive(Debug, Clone)]
pub struct EngineConfig {
    pub port: u16,
    pub hmac_secret: String,
    pub max_timestamp_skew_sec: i64,
    pub data_dir: PathBuf,
    pub require_auth: bool,
}

impl EngineConfig {
    pub fn from_env() -> Self {
        let port = env::var("PORT")
            .ok()
            .and_then(|v| v.parse::<u16>().ok())
            .unwrap_or(8080);
        let hmac_secret = env::var("AUDIT_ENGINE_SECRET").unwrap_or_default();
        let require_auth = !hmac_secret.trim().is_empty();
        let max_timestamp_skew_sec = env::var("MAX_TIMESTAMP_SKEW_SEC")
            .ok()
            .and_then(|v| v.parse::<i64>().ok())
            .unwrap_or(60);
        let data_dir = env::var("DATA_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("data"));

        Self {
            port,
            hmac_secret,
            max_timestamp_skew_sec,
            data_dir,
            require_auth,
        }
    }
}

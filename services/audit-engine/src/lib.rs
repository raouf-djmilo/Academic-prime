pub mod auth;
pub mod config;
pub mod contract;
pub mod packs;
pub mod pipeline;

use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

use packs::en::EnglishLanguagePack;
use pipeline::runner::EngineState;
use pipeline::LanguagePack;

pub fn build_engine_state(
    data_dir: &Path,
    hmac_secret: String,
    max_timestamp_skew_sec: i64,
) -> Result<Arc<EngineState>, String> {
    let en_pack = Arc::new(EnglishLanguagePack::load(data_dir)?);
    let mut packs: HashMap<String, Arc<dyn LanguagePack>> = HashMap::new();
    packs.insert(en_pack.lang_code().to_string(), en_pack);

    let require_auth = !hmac_secret.trim().is_empty();
    Ok(Arc::new(EngineState {
        packs,
        default_lang: "en".to_string(),
        hmac_secret,
        require_auth,
        max_timestamp_skew_sec,
    }))
}

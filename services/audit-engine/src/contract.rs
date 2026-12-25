// Unified TurnAuditContract types (100% wire-compatible with src/games/cartridges/vox-duel/auditContract.ts)
// Extended with non-breaking stage telemetry and fix provenance `source`.
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TurnRole {
    Asker,
    Answerer,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TopicConceptGraph {
    #[serde(default)]
    pub core: Vec<String>,
    #[serde(default)]
    pub actions: Vec<String>,
    #[serde(default)]
    pub objects: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TopicCard {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub hint: String,
    #[serde(default)]
    pub example_starter: String,
    #[serde(default)]
    pub concept_graph: TopicConceptGraph,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskSpec {
    pub kind: String,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub target_tense: Option<String>,
    #[serde(default)]
    pub must_include: Vec<String>,
    #[serde(default)]
    pub taboo_words: Vec<String>,
    #[serde(default)]
    pub max_write_sec: Option<u32>,
    #[serde(default)]
    pub max_speak_sec: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AcousticMetricsInput {
    #[serde(default)]
    pub duration_sec: f64,
    #[serde(default)]
    pub active_speech_sec: f64,
    #[serde(default)]
    pub voiced_sec: f64,
    #[serde(default)]
    pub long_pause_count: u32,
    #[serde(default)]
    pub pause_ratio: f64,
    #[serde(default)]
    pub avg_rms_dbfs: f64,
    #[serde(default)]
    pub peak_rms: f64,
    #[serde(default)]
    pub estimated_syllables: u32,
    #[serde(default)]
    pub pitch_f0_samples: Vec<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnAuditRequest {
    #[serde(default = "default_contract_version")]
    pub contract_version: String,
    #[serde(default = "default_lang")]
    pub lang: String,
    pub role: TurnRole,
    #[serde(default)]
    pub topic: TopicCard,
    #[serde(default)]
    pub task_spec: Option<TaskSpec>,
    #[serde(default)]
    pub question_context: Option<String>,
    pub written_text: String,
    #[serde(default)]
    pub spoken_text: String,
    #[serde(default)]
    pub acoustics: AcousticMetricsInput,
    #[serde(default)]
    pub write_remaining_sec: f64,
    #[serde(default = "default_write_total")]
    pub write_total_sec: f64,
}

fn default_contract_version() -> String {
    "1.0".to_string()
}

fn default_lang() -> String {
    "en".to_string()
}

fn default_write_total() -> f64 {
    45.0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnAuditAst {
    pub role: TurnRole,
    pub question_type: Option<String>,
    pub intent_label: Option<String>,
    pub auxiliary: Option<String>,
    pub polarity: String,
    pub detected_tense: String,
    pub content_lemmas: Vec<String>,
    #[serde(default)]
    pub is_incomplete: bool,
    #[serde(default)]
    pub has_subject: bool,
    #[serde(default)]
    pub has_verb: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnAuditFix {
    pub category: String,
    pub source: String, // "symspell" | "phonetic_repair" | "harper" | "ast" | "collocation" | "coherence" | "alignment"
    pub wrong: String,
    pub fix: String,
    pub message: String,
    #[serde(default)]
    pub penalty: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct StageTimingsMs {
    pub spell: f64,
    pub ast: f64,
    pub grammar: f64,
    pub coherence: f64,
    pub topic: f64,
    pub task: f64,
    pub speech: f64,
    pub total_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineTelemetry {
    pub engine_version: String,
    pub stages_ms: StageTimingsMs,
    pub total_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WordAlignment {
    pub expected: String,
    pub spoken: Option<String>,
    pub status: String, // "exact" | "near" | "miss"
    pub similarity: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnAuditResponse {
    pub contract_version: String,
    pub engine: String,
    pub role: TurnRole,
    pub overall_score: u32,
    pub ast: TurnAuditAst,
    pub topic_score: u32,
    pub coherence_score: u32,
    pub coherence_probability: f64,
    pub task_passed: bool,
    pub task_note: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub qa_match_score: Option<u32>,
    pub write_score: u32,
    pub speak_score: u32,
    pub voice_match_pct: u32,
    pub pace_wpm: u32,
    pub pace_label: String,
    pub fixes: Vec<TurnAuditFix>,
    pub suggested_upgrade: Option<String>,
    pub alignments: Vec<WordAlignment>,
    pub extra_spoken_words: Vec<String>,
    pub telemetry: EngineTelemetry,
}

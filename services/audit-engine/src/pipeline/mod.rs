// Plugin Pipeline Trait Architecture (Phase A -> Phase B ONNX Ready)
// Each stage is isolated behind a Send + Sync trait inside LanguagePack so Phase B
// can swap CoherenceStage / SemanticStage to `ort` ONNX models in ONE line in main.rs.
pub mod runner;

use crate::contract::{
    AcousticMetricsInput, TaskSpec, TopicCard, TurnAuditAst, TurnAuditFix, TurnRole, WordAlignment,
};

#[derive(Debug, Clone)]
pub struct SpellOutput {
    pub corrected_text: String,
    pub corrected_tokens: Vec<String>,
    pub fixes: Vec<TurnAuditFix>,
    pub score: u32,
}

#[derive(Debug, Clone)]
pub struct GrammarOutput {
    pub fixes: Vec<TurnAuditFix>,
    pub upgraded_text: String,
    pub penalty: u32,
    pub has_pos_error: bool,
    pub has_collocation_error: bool,
    pub has_harper_error: bool,
}

#[derive(Debug, Clone)]
pub struct CoherenceOutput {
    pub probability: f64, // 0.0 ..= 1.0 (P_coherent; Phase B swaps to CoLA ONNX)
    pub score: u32,       // 0 ..= 100
    pub warning: Option<TurnAuditFix>,
}

#[derive(Debug, Clone)]
pub struct SemanticOutput {
    pub topic_score: u32,
    pub qa_match_score: Option<u32>,
    pub novelty_ratio: Option<f64>,
    pub warning: Option<TurnAuditFix>,
}

#[derive(Debug, Clone)]
pub struct TaskOutput {
    pub passed: bool,
    pub note: Option<String>,
}

#[derive(Debug, Clone)]
pub struct SpeechOutput {
    pub speak_score: u32,
    pub voice_match_pct: u32,
    pub pace_wpm: u32,
    pub pace_label: String,
    pub alignments: Vec<WordAlignment>,
    pub extra_spoken_words: Vec<String>,
}

pub trait SpellStage: Send + Sync {
    fn run(
        &self,
        written_text: &str,
        spoken_text: &str,
        topic: &TopicCard,
        question_context: Option<&str>,
    ) -> SpellOutput;
}

pub trait AstStage: Send + Sync {
    fn run(&self, role: &TurnRole, text: &str, question_context: Option<&str>) -> TurnAuditAst;
}

pub trait GrammarStage: Send + Sync {
    fn run(
        &self,
        role: &TurnRole,
        original_text: &str,
        corrected_text: &str,
        ast: &TurnAuditAst,
        question_context: Option<&str>,
    ) -> GrammarOutput;
}

pub trait CoherenceStage: Send + Sync {
    fn run(&self, role: &TurnRole, text: &str, ast: &TurnAuditAst) -> CoherenceOutput;
}

pub trait SemanticStage: Send + Sync {
    fn run(
        &self,
        role: &TurnRole,
        text: &str,
        topic: &TopicCard,
        question_context: Option<&str>,
    ) -> SemanticOutput;
}

pub trait TaskStage: Send + Sync {
    fn run(
        &self,
        task_spec: Option<&TaskSpec>,
        ast: &TurnAuditAst,
        written_text: &str,
        spoken_text: &str,
    ) -> TaskOutput;
}

pub trait SpeechStage: Send + Sync {
    fn run(
        &self,
        expected_text: &str,
        spoken_text: &str,
        acoustics: &AcousticMetricsInput,
    ) -> SpeechOutput;
}

pub trait LanguagePack: Send + Sync {
    fn lang_code(&self) -> &'static str;
    fn version(&self) -> &'static str;
    fn spell(&self) -> &dyn SpellStage;
    fn ast(&self) -> &dyn AstStage;
    fn grammar(&self) -> &dyn GrammarStage;
    fn coherence(&self) -> &dyn CoherenceStage;
    fn semantic(&self) -> &dyn SemanticStage;
    fn task(&self) -> &dyn TaskStage;
    fn speech(&self) -> &dyn SpeechStage;
}

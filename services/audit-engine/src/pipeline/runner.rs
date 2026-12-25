// Lock-Free Arc<EngineState> Pipeline Runner with Per-Stage Telemetry
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Instant;

use crate::contract::{
    EngineTelemetry, StageTimingsMs, TurnAuditFix, TurnAuditRequest, TurnAuditResponse, TurnRole,
};
use crate::pipeline::LanguagePack;

pub struct EngineState {
    pub packs: HashMap<String, Arc<dyn LanguagePack>>,
    pub default_lang: String,
    pub hmac_secret: String,
    pub require_auth: bool,
    pub max_timestamp_skew_sec: i64,
}

impl EngineState {
    pub fn resolve_pack(&self, lang: &str) -> Arc<dyn LanguagePack> {
        let key = lang.trim().to_lowercase();
        self.packs
            .get(&key)
            .or_else(|| self.packs.get(&self.default_lang))
            .expect("Default language pack must be registered")
            .clone()
    }
}

fn clamp_u32(v: f64, min: u32, max: u32) -> u32 {
    v.round().clamp(min as f64, max as f64) as u32
}

fn normalize_cmp(raw: &str) -> String {
    raw.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim()
        .to_lowercase()
}

pub fn run_audit(state: &EngineState, req: &TurnAuditRequest) -> TurnAuditResponse {
    let t_total = Instant::now();
    let pack = state.resolve_pack(&req.lang);
    let q_ctx = req.question_context.as_deref();

    // Stage 1: Spell Repair FIRST (SymSpell 80k + Voice-Guided Phonetic Repair)
    let t0 = Instant::now();
    let spell_out = pack
        .spell()
        .run(&req.written_text, &req.spoken_text, &req.topic, q_ctx);
    let spell_ms = t0.elapsed().as_secs_f64() * 1000.0;

    // Stage 2: QuestionAST / AnswerAST on spell-repaired sentence
    let t1 = Instant::now();
    let ast = pack.ast().run(&req.role, &spell_out.corrected_text, q_ctx);
    let ast_ms = t1.elapsed().as_secs_f64() * 1000.0;

    // Stage 3: harper-core + Learner Rules + Collocations/Articles
    let t2 = Instant::now();
    let grammar_out = pack.grammar().run(
        &req.role,
        &req.written_text,
        &spell_out.corrected_text,
        &ast,
        q_ctx,
    );
    let grammar_ms = t2.elapsed().as_secs_f64() * 1000.0;

    // Stage 4: Full-Sentence Coherence / Acceptability Guard (Phase B: CoLA ONNX)
    let t3 = Instant::now();
    let coherence_out = pack
        .coherence()
        .run(&req.role, &spell_out.corrected_text, &ast);
    let coherence_ms = t3.elapsed().as_secs_f64() * 1000.0;

    // Stage 5: Semantic Relevance (Topic + Q-Match + Anti-Echo Novelty; Phase B: all-MiniLM ONNX)
    let t4 = Instant::now();
    let sem_out = pack
        .semantic()
        .run(&req.role, &grammar_out.upgraded_text, &req.topic, q_ctx);
    let topic_ms = t4.elapsed().as_secs_f64() * 1000.0;

    // Stage 6: TaskSpec Constraint Gate (8 task kinds)
    let t5 = Instant::now();
    let task_out = pack.task().run(
        req.task_spec.as_ref(),
        &ast,
        &grammar_out.upgraded_text,
        &req.spoken_text,
    );
    let task_ms = t5.elapsed().as_secs_f64() * 1000.0;

    // Stage 7: Strict WER Speech Alignment + Calibrated Pace
    let t6 = Instant::now();
    let speech_out =
        pack.speech()
            .run(&spell_out.corrected_text, &req.spoken_text, &req.acoustics);
    let speech_ms = t6.elapsed().as_secs_f64() * 1000.0;

    // Merge fixes in clear priority order
    let mut fixes: Vec<TurnAuditFix> = Vec::new();
    fixes.extend(spell_out.fixes.clone());
    fixes.extend(grammar_out.fixes.clone());
    if let Some(cw) = coherence_out.warning.clone() {
        fixes.push(cw);
    }
    if let Some(sw) = sem_out.warning.clone() {
        fixes.push(sw);
    }

    // Unified Mathematical Scoring (Honesty Cap Laws)
    // S_write = min(0.40 * P_coherent*100 + 0.35 * Q_grammar_ast + 0.25 * Q_spell, 100 - sum(penalties))
    let q_grammar_ast = (100.0 - grammar_out.penalty as f64).clamp(10.0, 100.0);
    let q_spell = spell_out.score as f64;
    let p_coh = coherence_out.probability;
    let total_penalty = grammar_out.penalty + (spell_out.fixes.len() as u32) * 12;
    let penalty_capped = 100.0f64.max(0.0) - (total_penalty as f64).min(90.0);

    let mut write_raw = (0.40 * (p_coh * 100.0) + 0.35 * q_grammar_ast + 0.25 * q_spell)
        .min(penalty_capped);

    // Honesty Cap 1: Incomplete / truncated answer strictly <= 50%
    if req.role == TurnRole::Answerer && ast.is_incomplete {
        write_raw = write_raw.min(50.0);
    }
    // Honesty Cap 2: Unnatural/broken sentence structure (CoLA proxy < 0.45) <= 65%
    else if p_coh < 0.45 {
        write_raw = write_raw.min(65.0);
    }
    // Honesty Cap 3: Any fix strictly prevents 100% (<= 88%)
    else if !fixes.is_empty() {
        write_raw = write_raw.min(88.0);
    }
    let write_score = clamp_u32(write_raw, 10, 100);

    // Smooth Sigmoid topic factor prevents sudden cliffs
    let x = (sem_out.topic_score as f64 / 100.0).clamp(0.0, 1.0);
    let smooth_topic = 0.25 + 0.75 / (1.0 + (-9.0 * (x - 0.42)).exp());

    let time_bonus = if req.write_total_sec > 0.0 && req.write_remaining_sec > 0.0 {
        ((req.write_remaining_sec / req.write_total_sec) * 8.0).clamp(0.0, 8.0)
    } else {
        0.0
    };

    let overall_raw = match req.role {
        TurnRole::Asker => {
            let blend = 0.48 * write_score as f64
                + 0.40 * speech_out.speak_score as f64
                + 0.12 * sem_out.topic_score as f64;
            let mut val = blend * smooth_topic
                + if sem_out.topic_score >= 45 {
                    time_bonus
                } else {
                    0.0
                };
            if ast.question_type.as_deref() == Some("invalid") {
                val = val.min(22.0);
            } else if write_score <= 70 {
                val = val.min(write_score as f64 + 16.0);
            }
            val
        }
        TurnRole::Answerer => {
            let qa = sem_out.qa_match_score.unwrap_or(50) as f64;
            let blend = 0.34 * qa
                + 0.34 * write_score as f64
                + 0.24 * speech_out.speak_score as f64
                + 0.08 * sem_out.topic_score as f64;
            let mut val = blend * (0.62 + 0.38 * smooth_topic)
                + if qa >= 60.0 && !ast.is_incomplete {
                    time_bonus
                } else {
                    0.0
                };
            if ast.is_incomplete {
                val = val.min(50.0);
            } else if qa <= 35.0 {
                val = val.min(48.0);
            } else if write_score <= 70 {
                val = val.min(write_score as f64 + 16.0);
            }
            val
        }
    };
    let overall_score = clamp_u32(overall_raw, 0, 100);

    // Suppress suggestedUpgrade when identical, clean, or incomplete
    let candidate_upgrade = grammar_out.upgraded_text.trim();
    let suggested_upgrade = if !ast.is_incomplete
        && !candidate_upgrade.is_empty()
        && normalize_cmp(candidate_upgrade) != normalize_cmp(&req.written_text)
        && (!spell_out.fixes.is_empty() || !grammar_out.fixes.is_empty())
    {
        Some(candidate_upgrade.to_string())
    } else {
        None
    };

    let total_ms = t_total.elapsed().as_secs_f64() * 1000.0;
    let round3 = |v: f64| (v * 1000.0).round() / 1000.0;

    TurnAuditResponse {
        contract_version: "1.0".to_string(),
        engine: "rust-axum".to_string(),
        role: req.role.clone(),
        overall_score,
        ast,
        topic_score: sem_out.topic_score,
        coherence_score: coherence_out.score,
        coherence_probability: (coherence_out.probability * 1000.0).round() / 1000.0,
        task_passed: task_out.passed,
        task_note: task_out.note,
        qa_match_score: sem_out.qa_match_score,
        write_score,
        speak_score: speech_out.speak_score,
        voice_match_pct: speech_out.voice_match_pct,
        pace_wpm: speech_out.pace_wpm,
        pace_label: speech_out.pace_label,
        fixes,
        suggested_upgrade,
        alignments: speech_out.alignments,
        extra_spoken_words: speech_out.extra_spoken_words,
        telemetry: EngineTelemetry {
            engine_version: pack.version().to_string(),
            stages_ms: StageTimingsMs {
                spell: round3(spell_ms),
                ast: round3(ast_ms),
                grammar: round3(grammar_ms),
                coherence: round3(coherence_ms),
                topic: round3(topic_ms),
                task: round3(task_ms),
                speech: round3(speech_ms),
                total_ms: round3(total_ms),
            },
            total_ms: round3(total_ms),
        },
    }
}

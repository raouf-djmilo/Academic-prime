// Stage 4: Full-Sentence Coherence / Linguistic Acceptability Guard (Phase A Heuristic)
// Phase B drops in a local ONNX CoLA model (`ort`) behind the exact same CoherenceStage trait.
// Catches word-order chaos like "How do you much like bus?" or "The beach in the summer its amazing I liked".
use once_cell::sync::Lazy;
use regex::Regex;

use crate::contract::{TurnAuditAst, TurnAuditFix, TurnRole};
use crate::packs::en::ast::tokenize_words;
use crate::pipeline::{CoherenceOutput, CoherenceStage};

// High-signal ungrammatical word-order patterns invisible to single-word spellcheckers
static HOW_DO_YOU_MUCH_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(how|what|why|when|where)\s+(do|does|did)\s+(you|i|we|they|he|she)\s+(much|many|very|really\s+much)\s+([a-z]+)\b").unwrap()
});
static ITS_NO_APOSTROPHE_CLAUSE_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(it\s*s|its)\s+(amazing|good|great|nice|bad|hard|easy|fun|important|interesting|boring)\s+(i|you|we|they|he|she)\s+[a-z]+").unwrap()
});
static DOUBLE_SUBJ_PRON_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(the\s+[a-z]+\s+(?:in|on|at)\s+(?:the\s+)?[a-z]+)\s+its\s+").unwrap()
});
static AUX_SUBJ_DET_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(do|does|did)\s+(you|he|she|we|they)\s+(?:much|very)\s+like\b").unwrap()
});
static MISSING_ART_COUNT_NOUN_END_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\blike\s+(bus|train|car|park|beach|exam|book|movie|teacher|barber|library|hotel|shop)\s*[?.!]*$").unwrap()
});
static RUNON_SUBJECT_COLLISION_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(i|you|we|they|he|she)\s+(am|is|are|was|were)\s+(go|went|like|liked|want|wanted|sleep|slept|eat|ate)\b").unwrap()
});
static PREPOSITION_STACK_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(in|on|at|to|for|from|of)\s+(in|on|at|to|for|from|of)\b").unwrap()
});
static STRAY_DANGLING_PREPOSITION_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(very|much|many)\s+(go|went|eat|ate|sleep|slept|work|worked|study|studied|like|liked)\b").unwrap()
});

pub struct EnglishCoherenceStage;

impl CoherenceStage for EnglishCoherenceStage {
    fn run(&self, role: &TurnRole, text: &str, ast: &TurnAuditAst) -> CoherenceOutput {
        let lower = text.trim().to_lowercase();
        let words = tokenize_words(&lower);
        let mut p: f64 = 0.94;
        let mut reasons: Vec<&'static str> = Vec::new();

        if HOW_DO_YOU_MUCH_RE.is_match(&lower) || AUX_SUBJ_DET_RE.is_match(&lower) {
            p -= 0.56;
            reasons.push("misplaced quantifier (e.g. \"How much do you like...\" instead of \"How do you much like...\")");
        }
        if ITS_NO_APOSTROPHE_CLAUSE_RE.is_match(&lower) || DOUBLE_SUBJ_PRON_RE.is_match(&lower) {
            p -= 0.54;
            reasons.push("broken clause boundary and missing pronoun/punctuation");
        }
        if RUNON_SUBJECT_COLLISION_RE.is_match(&lower) {
            p -= 0.42;
            reasons.push("mixed \"be\" helper with a plain verb");
        }
        if STRAY_DANGLING_PREPOSITION_RE.is_match(&lower) {
            p -= 0.40;
            reasons.push("misplaced intensifier before verb");
        }
        if PREPOSITION_STACK_RE.is_match(&lower) {
            p -= 0.25;
            reasons.push("stacked prepositions");
        }
        if MISSING_ART_COUNT_NOUN_END_RE.is_match(&lower) {
            p -= 0.14;
            reasons.push("missing article/plural after \"like\"");
        }
        if *role == TurnRole::Answerer && ast.is_incomplete {
            p = p.min(0.32);
            reasons.push("incomplete sentence");
        }
        if *role == TurnRole::Asker && ast.question_type.as_deref() == Some("invalid") {
            p = p.min(0.35);
            reasons.push("not formed as a valid question");
        }

        // Repetitive low-diversity mash penalty
        if words.len() >= 5 {
            let unique = words.iter().collect::<std::collections::HashSet<_>>().len();
            if (unique as f64 / words.len() as f64) < 0.5 {
                p -= 0.35;
                reasons.push("highly repetitive word sequence");
            }
        }

        let probability = p.clamp(0.05, 0.99);
        let score = (probability * 100.0).round() as u32;

        let warning = if probability < 0.45 {
            let detail = if let Some(first) = reasons.first() {
                format!("Sentence structure feels unnatural — check word order ({first}).")
            } else {
                "Sentence structure feels unnatural — check word order.".to_string()
            };
            Some(TurnAuditFix {
                category: "grammar".to_string(),
                source: "coherence".to_string(),
                wrong: text.trim().to_string(),
                fix: String::new(),
                message: detail,
                penalty: 24,
            })
        } else {
            None
        };

        CoherenceOutput {
            probability,
            score,
            warning,
        }
    }
}

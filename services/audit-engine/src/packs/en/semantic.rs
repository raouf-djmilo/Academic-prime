// Stage 5: Semantic Relevance (Topic Anchor + Q-Match + Anti-Echo Novelty)
// Phase B swaps in local ONNX `all-MiniLM-L6-v2` embeddings behind this exact SemanticStage trait.
use once_cell::sync::Lazy;
use regex::Regex;
use std::collections::HashSet;

use crate::contract::{TopicCard, TurnAuditFix, TurnRole};
use crate::packs::en::ast::{detect_intent_label, tokenize_words};
use crate::packs::en::spell::sim_ratio;
use crate::pipeline::{SemanticOutput, SemanticStage};

static STOP_WORDS: Lazy<HashSet<&'static str>> = Lazy::new(|| {
    [
        "the", "a", "an", "and", "or", "but", "in", "on", "at", "to", "for", "of", "with", "by",
        "from", "is", "are", "was", "were", "am", "be", "been", "do", "does", "did", "you",
        "your", "i", "my", "me", "we", "our", "they", "their", "he", "she", "it", "this",
        "that", "what", "when", "where", "why", "how", "who", "which", "would", "could",
        "should", "can", "will", "have", "has", "had", "very", "just", "really", "so", "too",
    ]
    .into_iter()
    .collect()
});

static TIME_CTX: Lazy<HashSet<&'static str>> = Lazy::new(|| {
    [
        "morning", "night", "evening", "afternoon", "yesterday", "today", "tomorrow", "weekend",
        "week", "month", "year", "hour", "time", "usually", "often", "always", "never", "early",
        "late", "before", "after",
    ]
    .into_iter()
    .collect()
});

static TIME_ANS_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(at\s+\d+|o'clock|am|pm|\d{1,2}:\d{2}|morning|afternoon|evening|night|midnight|noon|today|tomorrow|yesterday|weekend|early|late|before|after|around|about)\b").unwrap()
});
static REASON_ANS_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(because|since|so\s+that|in\s+order\s+to|due\s+to|reason|helps?\s+me|makes?\s+me|keeps?\s+me|i\s+want|i\s+need|i\s+like|i\s+love|i\s+enjoy|i\s+prefer|to\s+[a-z]{3,})\b").unwrap()
});
static FREQ_ANS_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(always|usually|often|sometimes|rarely|never|daily|weekly|monthly|once|twice|every\s+\w+)\b").unwrap()
});
static PLACE_ANS_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(at\s+home|in\s+the|near|outside|inside|online|home|office|school|university|library|cafe|shop|market|park|gym|beach|forest|city|kitchen|bedroom|restaurant|airport)\b").unwrap()
});
static YES_NO_ANS_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(yes|no|yeah|nope|sure|definitely|of\s+course|not\s+really|actually|depends|i\s+do|i\s+don't|i\s+did|i\s+didn't|i\s+am|i\s+can)\b").unwrap()
});

fn stem_lite(word: &str) -> String {
    let w = word.to_lowercase();
    if w.len() <= 3 {
        return w;
    }
    match w.as_str() {
        "slept" | "asleep" | "sleepy" | "sleeping" => return "sleep".to_string(),
        "woke" | "awake" | "waking" => return "wake".to_string(),
        "bought" => return "buy".to_string(),
        "ate" => return "eat".to_string(),
        "drank" => return "drink".to_string(),
        _ => {}
    }
    if w.ends_with("ies") && w.len() > 4 {
        format!("{}y", &w[..w.len() - 3])
    } else if w.ends_with("ing") && w.len() > 5 {
        w[..w.len() - 3].to_string()
    } else if w.ends_with("ed") && w.len() > 4 {
        w[..w.len() - 2].to_string()
    } else if w.ends_with('s') && !w.ends_with("ss") && w.len() > 3 {
        w[..w.len() - 1].to_string()
    } else {
        w
    }
}

pub struct EnglishSemanticStage;

impl SemanticStage for EnglishSemanticStage {
    fn run(
        &self,
        role: &TurnRole,
        text: &str,
        topic: &TopicCard,
        question_context: Option<&str>,
    ) -> SemanticOutput {
        let tokens = tokenize_words(text);
        let content: Vec<String> = tokens
            .iter()
            .filter(|w| w.len() >= 2 && !STOP_WORDS.contains(w.as_str()))
            .cloned()
            .collect();
        let lemmas: Vec<String> = content.iter().map(|w| stem_lite(w)).collect();

        let mut core_set: HashSet<String> = HashSet::new();
        for w in topic
            .concept_graph
            .core
            .iter()
            .map(|s| s.as_str())
            .chain(topic.title.split_whitespace())
        {
            core_set.insert(stem_lite(w));
        }
        let mut ctx_set: HashSet<String> = HashSet::new();
        for w in topic
            .concept_graph
            .actions
            .iter()
            .chain(topic.concept_graph.objects.iter())
        {
            ctx_set.insert(stem_lite(w));
        }
        for w in TIME_CTX.iter() {
            ctx_set.insert((*w).to_string());
        }

        let mut core_hits = HashSet::new();
        let mut ctx_hits = HashSet::new();
        let mut weight_sum = 0.0f64;

        for (i, lem) in lemmas.iter().enumerate() {
            if core_set.contains(lem) {
                if core_hits.insert(lem.clone()) {
                    weight_sum += 1.0;
                }
            } else if ctx_set.contains(lem) {
                if ctx_hits.insert(lem.clone()) {
                    weight_sum += 0.65;
                }
            } else if content[i].len() >= 4 {
                if let Some(hit) = core_set
                    .iter()
                    .find(|a| a.len() >= 4 && sim_ratio(lem, a) >= 0.72)
                {
                    if core_hits.insert(hit.clone()) {
                        weight_sum += 0.85;
                    }
                }
            }
        }

        let anchor_cov = (weight_sum / 1.35).min(1.0);
        let has_ctx = if !ctx_hits.is_empty() { 1.0 } else { 0.0 };
        let depth_ratio = (content.len() as f64 / 5.0).min(1.0);
        let mut raw_topic = 0.55 * anchor_cov + 0.25 * has_ctx + 0.20 * depth_ratio;
        if core_hits.is_empty() && ctx_hits.is_empty() {
            raw_topic = (depth_ratio * 0.18).min(0.18);
        } else if core_hits.is_empty() && ctx_hits.len() == 1 {
            raw_topic = (raw_topic * 0.45).min(0.24);
        }
        let topic_score = (raw_topic.clamp(0.0, 1.0) * 100.0).round() as u32;

        if *role == TurnRole::Asker {
            return SemanticOutput {
                topic_score,
                qa_match_score: None,
                novelty_ratio: None,
                warning: if topic_score < 50 {
                    Some(TurnAuditFix {
                        category: "topic".to_string(),
                        source: "semantic".to_string(),
                        wrong: String::new(),
                        fix: String::new(),
                        message: "Tie your question closer to the topic card keywords.".to_string(),
                        penalty: 16,
                    })
                } else {
                    None
                },
            };
        }

        // Answerer Q-Match + Anti-Echo Novelty
        let q = question_context.unwrap_or("");
        let q_tokens = tokenize_words(q);
        let q_lemmas: HashSet<String> = q_tokens
            .iter()
            .filter(|w| w.len() >= 3 && !STOP_WORDS.contains(w.as_str()))
            .map(|w| stem_lite(w))
            .collect();
        let a_content: Vec<String> = tokens
            .iter()
            .filter(|w| w.len() >= 3 && !STOP_WORDS.contains(w.as_str()))
            .cloned()
            .collect();
        let fresh = a_content
            .iter()
            .filter(|w| !q_lemmas.contains(&stem_lite(w)))
            .count();
        let novelty = if a_content.is_empty() {
            0.0
        } else {
            fresh as f64 / a_content.len() as f64
        };

        let lower = text.to_lowercase();
        let intent = detect_intent_label(q);
        let mut warning = None;
        let qa_match_score = if tokens.len() < 3 {
            18
        } else if novelty < 0.35 {
            warning = Some(TurnAuditFix {
                category: "topic".to_string(),
                source: "semantic".to_string(),
                wrong: String::new(),
                fix: String::new(),
                message: "Echo penalty: add your own fresh details instead of repeating the question."
                    .to_string(),
                penalty: 20,
            });
            24
        } else {
            let matched = match intent {
                "Time (When)" => TIME_ANS_RE.is_match(&lower),
                "Reason (Why)" => REASON_ANS_RE.is_match(&lower),
                "Frequency" => FREQ_ANS_RE.is_match(&lower),
                "Place (Where)" => PLACE_ANS_RE.is_match(&lower),
                "Yes/No" => YES_NO_ANS_RE.is_match(&lower) && tokens.len() >= 6,
                _ => fresh >= 2,
            };
            if matched {
                let mut s = 78u32;
                if tokens.len() >= 6 {
                    s += 12;
                }
                if tokens.len() >= 9 {
                    s += 6;
                }
                s.min(100)
            } else {
                warning = Some(TurnAuditFix {
                    category: "topic".to_string(),
                    source: "semantic".to_string(),
                    wrong: String::new(),
                    fix: String::new(),
                    message: format!("Answer the {} question more directly.", intent.to_lowercase()),
                    penalty: 16,
                });
                38
            }
        };

        SemanticOutput {
            topic_score,
            qa_match_score: Some(qa_match_score),
            novelty_ratio: Some((novelty * 100.0).round() / 100.0),
            warning,
        }
    }
}

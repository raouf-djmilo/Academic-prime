// Stage 2: QuestionAST & AnswerAST Builder (with Incomplete/Truncated Answer Guard)
use once_cell::sync::Lazy;
use regex::Regex;
use std::collections::HashSet;

use crate::contract::{TurnAuditAst, TurnRole};
use crate::pipeline::AstStage;

static WH_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"^(what|when|where|who|whom|whose|which|why|how)\b").unwrap()
});
static AUX_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(do|does|did|is|are|was|were|am|have|has|had|will|would|can|could|should|may|might|must)\b").unwrap()
});
static YES_NO_LEAD_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"^(do|does|did|is|are|was|were|am|have|has|had|will|would|can|could|should)\b").unwrap()
});
static NEG_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(not|n't|never|don't|didn't|doesn't|won't|can't|couldn't|wouldn't|shouldn't|isn't|aren't)\b").unwrap()
});
static PAST_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(did|was|were|had|yesterday|last\s+\w+|ago|went|slept|ate|drank|woke|bought|made|took|saw|got|gave|wrote|spoke|ran)\b").unwrap()
});
static FUTURE_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(will|won't|going\s+to|tomorrow|next\s+\w+)\b").unwrap()
});
static SUBJ_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(i|you|we|they|he|she|it|there|my|our|their|his|her|this|that|people|everyone|someone|nobody|most|many|some)\b").unwrap()
});
static VERB_CONTRACTION_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(i'm|it's|that's|there's|we're|they're|you're|i've|i'll|i'd|don't|doesn't|didn't|can't|won't)\b").unwrap()
});
static PRESENT_CONT_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(am|is|are)\s+[a-z]{3,}ing\b").unwrap()
});

static VERB_HINTS: Lazy<HashSet<&'static str>> = Lazy::new(|| {
    [
        "am", "is", "are", "was", "were", "be", "been", "do", "does", "did", "have", "has", "had",
        "can", "could", "will", "would", "shall", "should", "may", "might", "must",
        "sleep", "slept", "wake", "woke", "go", "went", "come", "came", "eat", "ate",
        "drink", "drank", "work", "study", "read", "write", "wrote", "speak", "spoke",
        "talk", "listen", "play", "watch", "walk", "run", "ran", "drive", "ride",
        "buy", "bought", "cook", "make", "made", "take", "took", "get", "got",
        "want", "need", "like", "love", "hate", "prefer", "feel", "felt", "think",
        "thought", "know", "knew", "live", "stay", "visit", "travel", "use", "open",
        "close", "start", "finish", "stop", "spend", "spent", "save", "choose", "chose",
        "call", "meet", "met", "check", "clean", "wash", "brush", "try", "learn", "find",
        "found", "keep", "kept", "bring", "brought", "forget", "remember", "enjoy",
        "relax", "rest", "train", "exercise", "wear", "wore", "pay", "paid", "leave",
        "left", "arrive", "plan", "book", "order", "help", "helps", "share", "give",
        "gave", "tell", "told", "ask", "say", "said", "manage", "depends", "allows",
        "works", "studies", "goes", "comes", "drinks", "eats", "sleeps", "likes", "loves",
        "prefers", "needs", "wants", "uses", "makes", "takes", "gives", "keeps",
    ]
    .into_iter()
    .collect()
});

static NON_VERB_ING: Lazy<HashSet<&'static str>> = Lazy::new(|| {
    [
        "morning", "evening", "nothing", "something", "anything", "everything", "during",
        "thing", "building", "ceiling", "sibling", "wedding", "pudding", "warning",
    ]
    .into_iter()
    .collect()
});

pub fn tokenize_words(text: &str) -> Vec<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_ascii_alphanumeric() && c != '\'')
        .filter(|s| !s.is_empty())
        .map(|s| s.trim_matches('\'').to_string())
        .filter(|s| !s.is_empty())
        .collect()
}

pub fn detect_intent_label(q: &str) -> &'static str {
    let lower = q.trim().to_lowercase();
    if Regex::new(r"\b(what\s+time|when)\b").unwrap().is_match(&lower) {
        "Time (When)"
    } else if lower.starts_with("why") {
        "Reason (Why)"
    } else if Regex::new(r"\bhow\s+often\b").unwrap().is_match(&lower) {
        "Frequency"
    } else if lower.starts_with("where") {
        "Place (Where)"
    } else if lower.starts_with("who") {
        "Person (Who)"
    } else if Regex::new(r"\bor\b").unwrap().is_match(&lower)
        && Regex::new(r"\b(prefer|like|choose|better)\b").unwrap().is_match(&lower)
    {
        "Choice"
    } else if YES_NO_LEAD_RE.is_match(&lower) {
        "Yes/No"
    } else if lower.starts_with("how") {
        "Method (How)"
    } else {
        "Open Detail"
    }
}

pub struct EnglishAstStage;

impl AstStage for EnglishAstStage {
    fn run(&self, role: &TurnRole, text: &str, question_context: Option<&str>) -> TurnAuditAst {
        let lower = text.trim().to_lowercase();
        let words = tokenize_words(&lower);

        let auxiliary = AUX_RE
            .find(&lower)
            .map(|m| m.as_str().to_string());
        let polarity = if NEG_RE.is_match(&lower) {
            "negative".to_string()
        } else {
            "affirmative".to_string()
        };

        let detected_tense = if PAST_RE.is_match(&lower) {
            "past_simple".to_string()
        } else if FUTURE_RE.is_match(&lower) {
            "future".to_string()
        } else if PRESENT_CONT_RE.is_match(&lower) {
            "present_cont".to_string()
        } else if lower.contains("would") {
            "conditional".to_string()
        } else {
            "present_simple".to_string()
        };

        let has_subject = SUBJ_RE.is_match(&lower);
        let has_verb = VERB_CONTRACTION_RE.is_match(&lower)
            || words.iter().any(|w| {
                VERB_HINTS.contains(w.as_str())
                    || (w.len() >= 5 && w.ends_with("ed"))
                    || (w.len() >= 5 && w.ends_with("ing") && !NON_VERB_ING.contains(w.as_str()))
            });

        let last_word = words.last().map(|s| s.as_str()).unwrap_or("");
        let trailing_truncated =
            last_word.len() == 1 && !matches!(last_word, "i" | "a" | "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9");

        let is_incomplete = match role {
            TurnRole::Asker => words.len() < 5 || trailing_truncated,
            TurnRole::Answerer => {
                words.len() < 6
                    || trailing_truncated
                    || !has_verb
                    || (!has_subject && words.len() < 7)
            }
        };

        let question_type = match role {
            TurnRole::Asker => {
                if WH_RE.is_match(&lower) || words.iter().take(3).any(|w| WH_RE.is_match(w)) {
                    Some("wh_question".to_string())
                } else if YES_NO_LEAD_RE.is_match(&lower) {
                    Some("yes_no".to_string())
                } else {
                    Some("invalid".to_string())
                }
            }
            TurnRole::Answerer => None,
        };

        let intent_label = match role {
            TurnRole::Asker => Some(detect_intent_label(&lower).to_string()),
            TurnRole::Answerer => question_context.map(|q| detect_intent_label(q).to_string()),
        };

        let content_lemmas = words.into_iter().filter(|w| w.len() >= 4).collect();

        TurnAuditAst {
            role: role.clone(),
            question_type,
            intent_label,
            auxiliary,
            polarity,
            detected_tense,
            content_lemmas,
            is_incomplete,
            has_subject,
            has_verb,
        }
    }
}

// Stage 3: harper-core 3.2.0 Grammar Engine + Precision Learner Rules & Collocations
use harper_core::linting::{LintGroup, Linter};
use harper_core::spell::FstDictionary;
use harper_core::{Dialect, Document};
use once_cell::sync::Lazy;
use regex::Regex;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use crate::contract::{TurnAuditAst, TurnAuditFix, TurnRole};
use crate::packs::en::ast::tokenize_words;
use crate::pipeline::{GrammarOutput, GrammarStage};

static AUX_SUBJ_VERB_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(
        r"\b(do|does|did|can|could|will|would|should|may|might|must)\s+(you|i|we|they|he|she|it|people)\s+([a-z]+)\b",
    )
    .unwrap()
});
static SUBJ_NOUN_VERB_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(
        r"\b(i|you|we|they|he|she)\s+(?:(?:always|usually|often|sometimes|never|rarely|really|just|also)\s+)?([a-z]+)\b",
    )
    .unwrap()
});
static IS_IT_YOU_VERB_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(is|was)\s+it\s+(you|we|they|he|she|i)\s+([a-z]+)\b").unwrap()
});
static PAST_CUE_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(last\s+(night|week|month|year|weekend|summer|winter|morning|friday|monday|tuesday|wednesday|thursday|saturday|sunday)|yesterday|ago)\b").unwrap()
});
static WHAT_THE_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(what|which)\s+the\s+([a-z]+)\b").unwrap()
});
static WHAT_TYPE_MISSING_OF_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(what|which)\s+(type|kind|sort)\s+([a-z]+)\b").unwrap()
});
static A_VOWEL_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\ba\s+([aeiou][a-z]+)\b").unwrap()
});
static SUBJ_AUX_DOES_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\bdoes\s+(you|they|we|people)\b").unwrap()
});
static SUBJ_AUX_DO_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\bdo\s+(he|she|it)\b").unwrap()
});
static MISSING_SUBJ_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"^(do|does|did|can|could|will|would|should)\s+(like|want|need|go|sleep|work|study|eat|drink|prefer|visit|enjoy|use)\b").unwrap()
});

static ING_TO_BASE: Lazy<HashMap<&'static str, &'static str>> = Lazy::new(|| {
    [
        ("doing", "do"), ("going", "go"), ("being", "be"), ("having", "have"),
        ("making", "make"), ("taking", "take"), ("coming", "come"), ("living", "live"),
        ("giving", "give"), ("using", "use"), ("writing", "write"), ("driving", "drive"),
        ("waking", "wake"), ("moving", "move"), ("leaving", "leave"), ("saving", "save"),
        ("loving", "love"), ("hating", "hate"), ("choosing", "choose"), ("losing", "lose"),
        ("sleeping", "sleep"), ("working", "work"), ("eating", "eat"), ("drinking", "drink"),
        ("playing", "play"), ("studying", "study"), ("reading", "read"), ("speaking", "speak"),
        ("listening", "listen"), ("watching", "watch"), ("walking", "walk"), ("talking", "talk"),
        ("looking", "look"), ("calling", "call"), ("cooking", "cook"), ("cleaning", "clean"),
        ("buying", "buy"), ("trying", "try"), ("running", "run"), ("swimming", "swim"),
        ("sitting", "sit"), ("getting", "get"), ("putting", "put"), ("stopping", "stop"),
        ("planning", "plan"), ("shopping", "shop"), ("traveling", "travel"), ("travelling", "travel"),
        ("spending", "spend"), ("starting", "start"), ("finishing", "finish"), ("staying", "stay"),
        ("visiting", "visit"), ("learning", "learn"), ("feeling", "feel"), ("thinking", "think"),
        ("helping", "help"), ("meeting", "meet"), ("checking", "check"), ("wearing", "wear"),
        ("paying", "pay"), ("enjoying", "enjoy"), ("relaxing", "relax"), ("seeing", "see"),
    ]
    .into_iter()
    .collect()
});

static NOUN_TO_VERB: Lazy<HashMap<&'static str, &'static str>> = Lazy::new(|| {
    [
        ("manager", "manage"), ("management", "manage"), ("decision", "decide"),
        ("teacher", "teach"), ("writer", "write"), ("speaker", "speak"),
        ("reader", "read"), ("worker", "work"), ("player", "play"),
        ("learner", "learn"), ("driver", "drive"), ("buyer", "buy"),
        ("planner", "plan"), ("organizer", "organize"), ("helper", "help"),
        ("leader", "lead"), ("maker", "make"), ("creator", "create"),
        ("education", "educate"), ("preparation", "prepare"), ("choice", "choose"),
        ("advice", "advise"), ("success", "succeed"), ("speech", "speak"),
    ]
    .into_iter()
    .collect()
});

static IRREGULAR_PAST_TO_BASE: Lazy<HashMap<&'static str, &'static str>> = Lazy::new(|| {
    [
        ("slept", "sleep"), ("went", "go"), ("ate", "eat"), ("drank", "drink"),
        ("woke", "wake"), ("bought", "buy"), ("brought", "bring"), ("thought", "think"),
        ("took", "take"), ("made", "make"), ("came", "come"), ("saw", "see"),
        ("got", "get"), ("gave", "give"), ("knew", "know"), ("spoke", "speak"),
        ("wrote", "write"), ("ran", "run"), ("left", "leave"), ("spent", "spend"),
    ]
    .into_iter()
    .collect()
});

static SAFE_A_VOWEL: Lazy<HashSet<&'static str>> = Lazy::new(|| {
    ["university", "unique", "unit", "uniform", "union", "one", "european", "user", "useful"]
        .into_iter()
        .collect()
});

struct CollocRule {
    re: Regex,
    wrong: &'static str,
    fix: &'static str,
    message: &'static str,
    penalty: u32,
}

static COLLOCATIONS: Lazy<Vec<CollocRule>> = Lazy::new(|| {
    vec![
        CollocRule {
            re: Regex::new(r"\bin\s+future\b").unwrap(),
            wrong: "in future",
            fix: "in the future",
            message: "Add \"the\": say \"in the future\".",
            penalty: 10,
        },
        CollocRule {
            re: Regex::new(r"\bafter\s+morning\b").unwrap(),
            wrong: "after morning",
            fix: "in the morning",
            message: "Use \"in the morning\" instead of \"after morning\".",
            penalty: 10,
        },
        CollocRule {
            re: Regex::new(r"\bin\s+morning\b").unwrap(),
            wrong: "in morning",
            fix: "in the morning",
            message: "Add \"the\": say \"in the morning\".",
            penalty: 10,
        },
        CollocRule {
            re: Regex::new(r"\bin\s+night\b").unwrap(),
            wrong: "in night",
            fix: "at night",
            message: "Use \"at night\" instead of \"in night\".",
            penalty: 10,
        },
        CollocRule {
            re: Regex::new(r"\bgo\s+to\s+beach\b").unwrap(),
            wrong: "go to beach",
            fix: "go to the beach",
            message: "Add \"the\": say \"go to the beach\".",
            penalty: 10,
        },
        CollocRule {
            re: Regex::new(r"\bgo\s+to\s+park\b").unwrap(),
            wrong: "go to park",
            fix: "go to the park",
            message: "Add \"the\": say \"go to the park\".",
            penalty: 10,
        },
        CollocRule {
            re: Regex::new(r"\b(go|come|get|return|drive|walk)\s+to\s+home\b").unwrap(),
            wrong: "to home",
            fix: "home",
            message: "Drop \"to\" before \"home\".",
            penalty: 10,
        },
        CollocRule {
            re: Regex::new(r"\bdiscuss\s+about\b").unwrap(),
            wrong: "discuss about",
            fix: "discuss",
            message: "\"Discuss\" does not take \"about\".",
            penalty: 10,
        },
        CollocRule {
            re: Regex::new(r"\bdepend(s|ed|ing)?\s+of\b").unwrap(),
            wrong: "depend of",
            fix: "depend on",
            message: "Use \"depend on\" instead of \"depend of\".",
            penalty: 10,
        },
        CollocRule {
            re: Regex::new(r"\bmarried\s+with\b").unwrap(),
            wrong: "married with",
            fix: "married to",
            message: "Use \"married to\" instead of \"married with\".",
            penalty: 10,
        },
    ]
});

fn replace_word_ci(input: &str, wrong: &str, fix: &str) -> String {
    let pattern = format!(r"(?i)\b{}\b", regex::escape(wrong));
    if let Ok(re) = Regex::new(&pattern) {
        re.replace(input, fix).to_string()
    } else {
        input.to_string()
    }
}

fn capitalize_and_punctuate(text: &str, role: &TurnRole) -> String {
    let mut s = text.trim().replace(" ?", "?");
    if s.is_empty() {
        return s;
    }
    if let Some(first) = s.chars().next() {
        if first.is_ascii_lowercase() {
            s = first.to_uppercase().collect::<String>() + &s[first.len_utf8()..];
        }
    }
    let i_re = Regex::new(r"\bi\b").unwrap();
    s = i_re.replace_all(&s, "I").to_string();
    match role {
        TurnRole::Asker => {
            if !s.ends_with('?') {
                s = s.trim_end_matches('.').to_string() + "?";
            }
        }
        TurnRole::Answerer => {
            if s.ends_with('?') {
                s = s.trim_end_matches('?').to_string() + ".";
            } else if !s.ends_with('.') && !s.ends_with('!') {
                s.push('.');
            }
        }
    }
    s
}

pub struct EnglishGrammarStage {
    harper_dict: Arc<FstDictionary>,
}

impl EnglishGrammarStage {
    pub fn new() -> Self {
        Self {
            harper_dict: FstDictionary::curated(),
        }
    }

    fn run_harper(&self, text: &str, existing_fixes: &[TurnAuditFix]) -> Vec<TurnAuditFix> {
        let mut linter = LintGroup::new_curated(self.harper_dict.clone(), Dialect::American);
        let document = Document::new_plain_english_curated(text);
        let lints = linter.lint(&document);

        let existing_keys: HashSet<String> = existing_fixes
            .iter()
            .map(|f| f.wrong.to_lowercase())
            .collect();

        let mut out = Vec::new();
        for lint in lints {
            // Skip SpellCheck lints here because Stage 1 (SymSpell 80k + phonetic) owns spelling
            if format!("{:?}", lint.lint_kind).contains("Spelling") {
                continue;
            }
            let span_text = document
                .get_span_content_str(&lint.span)
                .trim()
                .to_string();
            if span_text.is_empty() || existing_keys.contains(&span_text.to_lowercase()) {
                continue;
            }
            let suggested = lint
                .suggestions
                .first()
                .map(|s| {
                    let mut chars: Vec<char> = document.get_source().to_vec();
                    s.apply(lint.span, &mut chars);
                    chars.into_iter().collect::<String>()
                })
                .unwrap_or_default();
            if suggested.to_lowercase() == text.to_lowercase() {
                continue;
            }
            out.push(TurnAuditFix {
                category: "grammar".to_string(),
                source: "harper".to_string(),
                wrong: span_text,
                fix: if suggested.len() <= 40 { suggested } else { String::new() },
                message: lint.message,
                penalty: 10,
            });
            if out.len() >= 3 {
                break;
            }
        }
        out
    }
}

impl Default for EnglishGrammarStage {
    fn default() -> Self {
        Self::new()
    }
}

impl GrammarStage for EnglishGrammarStage {
    fn run(
        &self,
        role: &TurnRole,
        original_text: &str,
        corrected_text: &str,
        ast: &TurnAuditAst,
        _question_context: Option<&str>,
    ) -> GrammarOutput {
        let lower = corrected_text.trim().to_lowercase();
        let trimmed_orig = original_text.trim();
        let words = tokenize_words(&lower);

        let mut fixes: Vec<TurnAuditFix> = Vec::new();
        let mut upgraded = corrected_text.trim().to_string();
        let mut penalty = 0u32;
        let mut has_pos_error = false;
        let mut has_collocation_error = false;

        // 1) Incomplete / Truncated Answer Guard (Answerer)
        if *role == TurnRole::Answerer && ast.is_incomplete {
            fixes.push(TurnAuditFix {
                category: "incomplete_answer".to_string(),
                source: "ast".to_string(),
                wrong: String::new(),
                fix: String::new(),
                message: "Incomplete answer — write at least 6 words with a subject and verb.".to_string(),
                penalty: 50,
            });
            penalty += 50;
        }

        // 2) Mechanics (capital letter, ending punctuation, lowercase "i")
        if !trimmed_orig.is_empty()
            && !trimmed_orig.chars().next().map(|c| c.is_uppercase()).unwrap_or(true)
        {
            fixes.push(TurnAuditFix {
                category: "mechanics".to_string(),
                source: "ast".to_string(),
                wrong: String::new(),
                fix: String::new(),
                message: "Start your sentence with a capital letter.".to_string(),
                penalty: 8,
            });
            penalty += 8;
        }
        if *role == TurnRole::Asker && !trimmed_orig.ends_with('?') {
            fixes.push(TurnAuditFix {
                category: "mechanics".to_string(),
                source: "ast".to_string(),
                wrong: String::new(),
                fix: "?".to_string(),
                message: "End your question with a question mark (?).".to_string(),
                penalty: 10,
            });
            penalty += 10;
        }
        if *role == TurnRole::Answerer && trimmed_orig.ends_with('?') {
            fixes.push(TurnAuditFix {
                category: "syntax".to_string(),
                source: "ast".to_string(),
                wrong: "?".to_string(),
                fix: ".".to_string(),
                message: "Write a statement answer instead of a question.".to_string(),
                penalty: 20,
            });
            penalty += 20;
        }

        // 3) Duplicate adjacent word
        for i in 1..words.len() {
            if words[i] == words[i - 1] {
                fixes.push(TurnAuditFix {
                    category: "grammar".to_string(),
                    source: "ast".to_string(),
                    wrong: words[i].clone(),
                    fix: String::new(),
                    message: format!("Remove repeated word \"{}\".", words[i]),
                    penalty: 14,
                });
                penalty += 14;
                break;
            }
        }

        // 4) Overlapping aux ("What time is it you sleep last night?")
        if *role == TurnRole::Asker {
            if let Some(cap) = IS_IT_YOU_VERB_RE.captures(&lower) {
                let subj = cap.get(2).map(|m| m.as_str()).unwrap_or("you");
                let verb = cap.get(3).map(|m| m.as_str()).unwrap_or("go");
                let aux = if PAST_CUE_RE.is_match(&lower) { "did" } else { "do" };
                fixes.push(TurnAuditFix {
                    category: "grammar".to_string(),
                    source: "ast".to_string(),
                    wrong: format!("{} it {subj} {verb}", cap.get(1).unwrap().as_str()),
                    fix: format!("{aux} {subj} {verb}"),
                    message: format!("Extra \"is it\" before \"{subj} {verb}\". Use \"{aux} {subj} {verb}\"."),
                    penalty: 28,
                });
                penalty += 28;
                if lower.starts_with("what time is it you sleep") {
                    upgraded = if PAST_CUE_RE.is_match(&lower) {
                        "What time did you go to sleep last night?".to_string()
                    } else {
                        "What time do you usually go to sleep?".to_string()
                    };
                }
            }
        }

        // 5) Aux + Subject + V-ing / Noun-in-Verb-Slot / Irregular Past after Aux
        if let Some(cap) = AUX_SUBJ_VERB_RE.captures(&lower) {
            let aux = cap.get(1).unwrap().as_str();
            let subj = cap.get(2).unwrap().as_str();
            let verb = cap.get(3).unwrap().as_str();
            if let Some(&base) = ING_TO_BASE.get(verb) {
                has_pos_error = true;
                fixes.push(TurnAuditFix {
                    category: "pos".to_string(),
                    source: "ast".to_string(),
                    wrong: verb.to_string(),
                    fix: base.to_string(),
                    message: format!("Use base verb \"{base}\" instead of \"{verb}\" after \"{aux} {subj}\"."),
                    penalty: 22,
                });
                penalty += 22;
                upgraded = replace_word_ci(&upgraded, verb, base);
            } else if let Some(&base) = NOUN_TO_VERB.get(verb) {
                has_pos_error = true;
                fixes.push(TurnAuditFix {
                    category: "pos".to_string(),
                    source: "ast".to_string(),
                    wrong: verb.to_string(),
                    fix: base.to_string(),
                    message: format!("Use base verb \"{base}\" instead of noun \"{verb}\" after \"{aux} {subj}\"."),
                    penalty: 22,
                });
                penalty += 22;
                upgraded = replace_word_ci(&upgraded, verb, base);
            } else if let Some(&base) = IRREGULAR_PAST_TO_BASE.get(verb) {
                fixes.push(TurnAuditFix {
                    category: "grammar".to_string(),
                    source: "ast".to_string(),
                    wrong: verb.to_string(),
                    fix: base.to_string(),
                    message: format!("After \"{aux}\", use base verb \"{base}\" instead of \"{verb}\"."),
                    penalty: 18,
                });
                penalty += 18;
                upgraded = replace_word_ci(&upgraded, verb, base);
            }
        } else if *role == TurnRole::Answerer {
            if let Some(cap) = SUBJ_NOUN_VERB_RE.captures(&lower) {
                let verb = cap.get(2).unwrap().as_str();
                if let Some(&base) = NOUN_TO_VERB.get(verb) {
                    has_pos_error = true;
                    fixes.push(TurnAuditFix {
                        category: "pos".to_string(),
                        source: "ast".to_string(),
                        wrong: verb.to_string(),
                        fix: base.to_string(),
                        message: format!("Use verb \"{base}\" instead of noun \"{verb}\"."),
                        penalty: 22,
                    });
                    penalty += 22;
                    upgraded = replace_word_ci(&upgraded, verb, base);
                }
            }
        }

        // 6) Tense mismatch with past cue
        if *role == TurnRole::Asker
            && PAST_CUE_RE.is_match(&lower)
            && !Regex::new(r"\b(did|was|were|had|could|would|should)\b").unwrap().is_match(&lower)
        {
            fixes.push(TurnAuditFix {
                category: "grammar".to_string(),
                source: "ast".to_string(),
                wrong: "present".to_string(),
                fix: "did".to_string(),
                message: "Use past tense (\"did\") when referring to past time.".to_string(),
                penalty: 20,
            });
            penalty += 20;
        }

        // 7) Subject-Aux agreement & missing subject
        if SUBJ_AUX_DOES_RE.is_match(&lower) {
            fixes.push(TurnAuditFix {
                category: "grammar".to_string(),
                source: "ast".to_string(),
                wrong: "does".to_string(),
                fix: "do".to_string(),
                message: "Use \"do\" instead of \"does\" with you/they/we/people.".to_string(),
                penalty: 18,
            });
            penalty += 18;
            upgraded = replace_word_ci(&upgraded, "does", "do");
        }
        if SUBJ_AUX_DO_RE.is_match(&lower) {
            fixes.push(TurnAuditFix {
                category: "grammar".to_string(),
                source: "ast".to_string(),
                wrong: "do".to_string(),
                fix: "does".to_string(),
                message: "Use \"does\" with he/she/it.".to_string(),
                penalty: 18,
            });
            penalty += 18;
            upgraded = replace_word_ci(&upgraded, "do", "does");
        }
        if *role == TurnRole::Asker {
            if let Some(cap) = MISSING_SUBJ_RE.captures(&lower) {
                let aux = cap.get(1).unwrap().as_str();
                let verb = cap.get(2).unwrap().as_str();
                fixes.push(TurnAuditFix {
                    category: "grammar".to_string(),
                    source: "ast".to_string(),
                    wrong: format!("{aux} {verb}"),
                    fix: format!("{aux} you {verb}"),
                    message: format!("Add subject \"you\" after \"{aux}\"."),
                    penalty: 20,
                });
                penalty += 20;
                upgraded = Regex::new(&format!(r"(?i)^{}\s+{}", aux, verb))
                    .unwrap()
                    .replace(&upgraded, format!("{aux} you {verb}"))
                    .to_string();
            }
        }

        // 8) Extra article ("what the time") & missing "of" ("what type coffee")
        if let Some(cap) = WHAT_THE_RE.captures(&lower) {
            let wh = cap.get(1).unwrap().as_str();
            let noun = cap.get(2).unwrap().as_str();
            if noun == "time" || noun == "type" || noun == "kind" || noun == "sort" {
                has_collocation_error = true;
                fixes.push(TurnAuditFix {
                    category: "collocation".to_string(),
                    source: "collocation".to_string(),
                    wrong: format!("{wh} the {noun}"),
                    fix: format!("{wh} {noun}"),
                    message: format!("Drop \"the\": say \"{wh} {noun}\"."),
                    penalty: 12,
                });
                penalty += 12;
                upgraded = replace_word_ci(&upgraded, &format!("{wh} the {noun}"), &format!("{wh} {noun}"));
            }
        }
        if let Some(cap) = WHAT_TYPE_MISSING_OF_RE.captures(&lower) {
            let wh = cap.get(1).unwrap().as_str();
            let kind = cap.get(2).unwrap().as_str();
            let next = cap.get(3).unwrap().as_str();
            if next != "of" && next != "is" && next != "do" && next != "are" {
                has_collocation_error = true;
                fixes.push(TurnAuditFix {
                    category: "collocation".to_string(),
                    source: "collocation".to_string(),
                    wrong: format!("{wh} {kind} {next}"),
                    fix: format!("{wh} {kind} of {next}"),
                    message: format!("Add \"of\": say \"{wh} {kind} of {next}\"."),
                    penalty: 10,
                });
                penalty += 10;
                upgraded = replace_word_ci(
                    &upgraded,
                    &format!("{wh} {kind} {next}"),
                    &format!("{wh} {kind} of {next}"),
                );
            }
        }

        // 9) Indefinite article a/an
        if let Some(cap) = A_VOWEL_RE.captures(&lower) {
            let next = cap.get(1).unwrap().as_str();
            if !SAFE_A_VOWEL.contains(next) && !next.starts_with("uni") && !next.starts_with("eu") {
                has_collocation_error = true;
                fixes.push(TurnAuditFix {
                    category: "collocation".to_string(),
                    source: "collocation".to_string(),
                    wrong: format!("a {next}"),
                    fix: format!("an {next}"),
                    message: format!("Use \"an\" before vowel sound \"{next}\"."),
                    penalty: 10,
                });
                penalty += 10;
                upgraded = replace_word_ci(&upgraded, &format!("a {next}"), &format!("an {next}"));
            }
        }

        // 10) Collocation rules (incl. "in future" -> "in the future", "go to beach" -> "go to the beach")
        for rule in COLLOCATIONS.iter() {
            if let Some(m) = rule.re.find(&lower) {
                has_collocation_error = true;
                let matched = m.as_str();
                fixes.push(TurnAuditFix {
                    category: "collocation".to_string(),
                    source: "collocation".to_string(),
                    wrong: rule.wrong.to_string(),
                    fix: rule.fix.to_string(),
                    message: rule.message.to_string(),
                    penalty: rule.penalty,
                });
                penalty += rule.penalty;
                upgraded = replace_word_ci(&upgraded, matched, rule.fix);
            }
        }

        // 11) Real harper-core 3.2.0 Grammar Linter
        let harper_fixes = self.run_harper(corrected_text, &fixes);
        let has_harper_error = !harper_fixes.is_empty();
        for hf in harper_fixes {
            penalty += hf.penalty;
            fixes.push(hf);
        }

        upgraded = capitalize_and_punctuate(&upgraded, role);

        GrammarOutput {
            fixes,
            upgraded_text: upgraded,
            penalty: penalty.min(90),
            has_pos_error,
            has_collocation_error,
            has_harper_error,
        }
    }
}

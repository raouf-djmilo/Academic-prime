// Stage 1: SymSpell (80,000-word English frequency dictionary) + Voice-Guided Phonetic Repair
// Fixes typos using frequency, edit distance, AND what the learner actually spoke aloud
// (e.g., wrote "mayzin" + spoke "amazing" -> "amazing"; wrote "enghaf" + spoke "enough" -> "enough").
use std::collections::{HashMap, HashSet};
use std::path::Path;
use symspell::{AsciiStringStrategy, SymSpell, Verbosity};

use crate::contract::{TopicCard, TurnAuditFix};
use crate::pipeline::{SpellOutput, SpellStage};

pub struct EnglishSpellStage {
    symspell: SymSpell<AsciiStringStrategy>,
    known_words: HashSet<String>,
    explicit_typos: HashMap<&'static str, &'static str>,
}

pub fn phonetic_key(raw: &str) -> String {
    let mut w: String = raw
        .to_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphabetic())
        .collect();
    if w.is_empty() {
        return w;
    }
    w = w
        .replace("ph", "f")
        .replace("gh", "f")
        .replace("ck", "k")
        .replace("qu", "kw")
        .replace("sh", "x")
        .replace("ch", "x")
        .replace("th", "0")
        .replace('c', "k")
        .replace('z', "s")
        .replace('v', "f")
        .replace('q', "k")
        .replace("oo", "u")
        .replace("ee", "i")
        .replace("ea", "i")
        .replace("ou", "u")
        .replace("ow", "u");

    // Strip duplicate adjacent chars
    let mut dedup = String::with_capacity(w.len());
    let mut prev = '\0';
    for ch in w.chars() {
        if ch != prev {
            dedup.push(ch);
            prev = ch;
        }
    }
    if dedup.len() > 2 {
        let mut out = String::new();
        let mut chars = dedup.chars();
        if let Some(first) = chars.next() {
            out.push(first);
        }
        for c in chars {
            if !matches!(c, 'a' | 'e' | 'i' | 'o' | 'u' | 'y') {
                if out.chars().last() != Some(c) {
                    out.push(c);
                }
            }
        }
        out.chars().take(6).collect()
    } else {
        dedup
    }
}

pub fn char_levenshtein(a: &str, b: &str) -> usize {
    let s: Vec<char> = a.chars().collect();
    let t: Vec<char> = b.chars().collect();
    if s.is_empty() {
        return t.len();
    }
    if t.is_empty() {
        return s.len();
    }
    let mut dp: Vec<usize> = (0..=t.len()).collect();
    for i in 1..=s.len() {
        let mut prev = dp[0];
        dp[0] = i;
        for j in 1..=t.len() {
            let temp = dp[j];
            let cost = if s[i - 1] == t[j - 1] { 0 } else { 1 };
            dp[j] = (dp[j] + 1).min(dp[j - 1] + 1).min(prev + cost);
            prev = temp;
        }
    }
    dp[t.len()]
}

pub fn sim_ratio(a: &str, b: &str) -> f64 {
    let max_len = a.len().max(b.len());
    if max_len == 0 {
        return 1.0;
    }
    1.0 - (char_levenshtein(a, b) as f64 / max_len as f64)
}

fn preserve_case(orig: &str, fixed: &str) -> String {
    if orig.chars().next().map(|c| c.is_uppercase()).unwrap_or(false) {
        let mut chars = fixed.chars();
        match chars.next() {
            Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
            None => String::new(),
        }
    } else {
        fixed.to_string()
    }
}

impl EnglishSpellStage {
    pub fn load_from_file(dict_path: &Path) -> Result<Self, String> {
        let mut symspell: SymSpell<AsciiStringStrategy> = symspell::SymSpellBuilder::default()
            .max_dictionary_edit_distance(2)
            .prefix_length(7)
            .count_threshold(1)
            .build()
            .map_err(|e| format!("Failed building SymSpell: {e}"))?;

        let raw_content = std::fs::read_to_string(dict_path)
            .map_err(|e| format!("Failed reading {}: {e}", dict_path.display()))?;

        let mut known_words = HashSet::with_capacity(85_000);
        // Load word frequency dictionary (line format: "word frequency")
        for line in raw_content.lines() {
            let mut parts = line.split_whitespace();
            if let (Some(word), Some(freq_str)) = (parts.next(), parts.next()) {
                let lower = word.to_lowercase();
                if lower.chars().all(|c| c.is_ascii_alphabetic()) {
                    known_words.insert(lower);
                    if let Ok(freq) = freq_str.parse::<i64>() {
                        let _ = symspell.load_dictionary_line(&format!("{word} {freq}"), 0, 1, " ");
                    }
                }
            }
        }

        // Essential single-letter & safe contractions/vocab
        for safe in [
            "a", "i", "ok", "wifi", "ebook", "ebooks", "barista", "latte", "espresso",
            "podcast", "podcasts", "playlist", "playlists", "workout", "workouts",
            "checkup", "overpacking", "don't", "doesn't", "didn't", "can't", "won't",
            "isn't", "aren't", "wasn't", "weren't", "i'm", "it's", "that's", "there's",
            "we're", "they're", "you're", "i've", "you've", "i'll", "you'll", "i'd",
        ] {
            known_words.insert(safe.to_string());
        }

        let mut explicit_typos = HashMap::new();
        explicit_typos.insert("cofe", "coffee");
        explicit_typos.insert("coffe", "coffee");
        explicit_typos.insert("cofee", "coffee");
        explicit_typos.insert("morining", "morning");
        explicit_typos.insert("mornig", "morning");
        explicit_typos.insert("morninge", "morning");
        explicit_typos.insert("taype", "type");
        explicit_typos.insert("cokis", "cookies");
        explicit_typos.insert("coki", "cookie");
        explicit_typos.insert("examan", "exam");
        explicit_typos.insert("howe", "how");
        explicit_typos.insert("teh", "the");
        explicit_typos.insert("becuase", "because");
        explicit_typos.insert("definately", "definitely");
        explicit_typos.insert("tommorow", "tomorrow");
        explicit_typos.insert("resturant", "restaurant");
        explicit_typos.insert("langauge", "language");
        explicit_typos.insert("freind", "friend");
        explicit_typos.insert("writting", "writing");
        explicit_typos.insert("speeking", "speaking");
        explicit_typos.insert("listning", "listening");

        Ok(Self {
            symspell,
            known_words,
            explicit_typos,
        })
    }

    pub fn dict_size(&self) -> usize {
        self.known_words.len()
    }

    fn voice_guided_match(&self, wrong_lower: &str, spoken_tokens: &[String]) -> Option<String> {
        let wrong_phon = phonetic_key(wrong_lower);
        let mut best: Option<(f64, String)> = None;
        for spk in spoken_tokens {
            if spk.len() < 3 || !self.known_words.contains(spk) {
                continue;
            }
            let spk_phon = phonetic_key(spk);
            let s_ratio = sim_ratio(wrong_lower, spk);
            let phon_match = !wrong_phon.is_empty() && wrong_phon == spk_phon;
            let tail_match = wrong_lower.len() >= 4
                && spk.len() >= 4
                && (spk.contains(wrong_lower)
                    || sim_ratio(wrong_lower, &spk[spk.len().saturating_sub(wrong_lower.len())..])
                        >= 0.65);
            let phon_sim = sim_ratio(&wrong_phon, &spk_phon);

            if (phon_match && (wrong_phon.len() >= 3 || s_ratio >= 0.45) && s_ratio >= 0.30)
                || (tail_match && phon_sim >= 0.55)
                || (s_ratio >= 0.55 && phon_sim >= 0.55)
                || (s_ratio >= 0.65)
            {
                let score = s_ratio * 0.55
                    + phon_sim * 0.35
                    + if phon_match { 0.2 } else { 0.0 }
                    + if tail_match { 0.1 } else { 0.0 };
                if best.as_ref().map(|(b, _)| score > *b).unwrap_or(true) {
                    best = Some((score, spk.clone()));
                }
            }
        }
        best.map(|(_, w)| w)
    }
}

impl SpellStage for EnglishSpellStage {
    fn run(
        &self,
        written_text: &str,
        spoken_text: &str,
        topic: &TopicCard,
        question_context: Option<&str>,
    ) -> SpellOutput {
        let spoken_tokens: Vec<String> = spoken_text
            .to_lowercase()
            .split(|c: char| !c.is_ascii_alphabetic() && c != '\'')
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
            .collect();

        let mut priority_words: HashSet<String> = HashSet::new();
        for src in topic
            .concept_graph
            .core
            .iter()
            .chain(topic.concept_graph.actions.iter())
            .chain(topic.concept_graph.objects.iter())
        {
            priority_words.insert(src.to_lowercase());
        }
        for w in topic.title.split_whitespace() {
            priority_words.insert(w.to_lowercase());
        }
        if let Some(q) = question_context {
            for w in q.split(|c: char| !c.is_ascii_alphabetic()) {
                if w.len() >= 3 {
                    priority_words.insert(w.to_lowercase());
                }
            }
        }

        let mut corrected_parts: Vec<String> = Vec::new();
        let mut corrected_tokens: Vec<String> = Vec::new();
        let mut fixes: Vec<TurnAuditFix> = Vec::new();

        for raw_piece in written_text.split_whitespace() {
            let leading: String = raw_piece
                .chars()
                .take_while(|c| !c.is_ascii_alphabetic() && *c != '\'')
                .collect();
            let trailing: String = raw_piece
                .chars()
                .rev()
                .take_while(|c| !c.is_ascii_alphabetic() && *c != '\'')
                .collect::<String>()
                .chars()
                .rev()
                .collect();
            let core_start = leading.len();
            let core_end = raw_piece.len().saturating_sub(trailing.len());
            if core_start >= core_end {
                corrected_parts.push(raw_piece.to_string());
                continue;
            }
            let core = &raw_piece[core_start..core_end];
            let lower = core.to_lowercase();

            // Do not corrupt single-letter tokens (truncated answer guard handles trailing 1-char tokens!)
            if lower.len() <= 2
                || lower.chars().any(|c| c.is_ascii_digit())
                || (self.known_words.contains(&lower) && !self.explicit_typos.contains_key(lower.as_str()))
            {
                corrected_parts.push(raw_piece.to_string());
                corrected_tokens.push(lower);
                continue;
            }

            // 1) Voice-Guided Phonetic Repair wins FIRST when speaker actually said the intended word
            if let Some(voiced) = self.voice_guided_match(&lower, &spoken_tokens) {
                if voiced != lower {
                    fixes.push(TurnAuditFix {
                        category: "spelling".to_string(),
                        source: "phonetic_repair".to_string(),
                        wrong: lower.clone(),
                        fix: voiced.clone(),
                        message: format!("{lower} -> {voiced} (matched spoken word)"),
                        penalty: 12,
                    });
                    corrected_parts.push(format!("{leading}{}{trailing}", preserve_case(core, &voiced)));
                    corrected_tokens.push(voiced);
                    continue;
                }
            }

            // 2) Explicit high-frequency learner typo override
            if let Some(&mapped) = self.explicit_typos.get(lower.as_str()) {
                fixes.push(TurnAuditFix {
                    category: "spelling".to_string(),
                    source: "symspell".to_string(),
                    wrong: lower.clone(),
                    fix: mapped.to_string(),
                    message: format!("{lower} -> {mapped}"),
                    penalty: 12,
                });
                corrected_parts.push(format!("{leading}{}{trailing}", preserve_case(core, mapped)));
                corrected_tokens.push(mapped.to_string());
                continue;
            }

            // 3) SymSpell 80k lookup with topic-vocab + phonetic tie-breaking
            let suggestions = self.symspell.lookup(&lower, Verbosity::Top, 2);
            if let Some(best) = suggestions.first() {
                let fix = if let Some(topic_hit) = suggestions
                    .iter()
                    .find(|s| priority_words.contains(&s.term.to_lowercase()))
                {
                    topic_hit.term.to_lowercase()
                } else {
                    best.term.to_lowercase()
                };
                if fix != lower && best.distance <= 2 {
                    fixes.push(TurnAuditFix {
                        category: "spelling".to_string(),
                        source: "symspell".to_string(),
                        wrong: lower.clone(),
                        fix: fix.clone(),
                        message: format!("{lower} -> {fix}"),
                        penalty: 12,
                    });
                    corrected_parts.push(format!("{leading}{}{trailing}", preserve_case(core, &fix)));
                    corrected_tokens.push(fix);
                    continue;
                }
            }

            corrected_parts.push(raw_piece.to_string());
            corrected_tokens.push(lower);
        }

        let score = 100u32.saturating_sub((fixes.len() as u32) * 14).max(15);
        SpellOutput {
            corrected_text: corrected_parts.join(" "),
            corrected_tokens,
            fixes,
            score,
        }
    }
}

// Stage 6: TaskSpec Constraint Gate (8 Ready Future Academic & Difficulty Tasks)
use regex::Regex;

use crate::contract::{TaskSpec, TurnAuditAst};
use crate::pipeline::{TaskOutput, TaskStage};

pub struct EnglishTaskStage;

impl TaskStage for EnglishTaskStage {
    fn run(
        &self,
        task_spec: Option<&TaskSpec>,
        ast: &TurnAuditAst,
        written_text: &str,
        spoken_text: &str,
    ) -> TaskOutput {
        let Some(spec) = task_spec else {
            return TaskOutput {
                passed: true,
                note: None,
            };
        };
        let lower = written_text.to_lowercase();
        let spoken_lower = spoken_text.to_lowercase();

        match spec.kind.as_str() {
            "open" | "" => TaskOutput {
                passed: true,
                note: None,
            },
            "tense_past" | "past_simple" => {
                if ast.detected_tense == "past_simple" {
                    TaskOutput {
                        passed: true,
                        note: Some("Past tense task met.".to_string()),
                    }
                } else {
                    TaskOutput {
                        passed: false,
                        note: Some("Use past simple tense (did / was / were / yesterday).".to_string()),
                    }
                }
            }
            "tense_future" | "future" => {
                if ast.detected_tense == "future" {
                    TaskOutput {
                        passed: true,
                        note: Some("Future tense task met.".to_string()),
                    }
                } else {
                    TaskOutput {
                        passed: false,
                        note: Some("Use future tense (will / going to).".to_string()),
                    }
                }
            }
            "present_continuous" | "present_cont" => {
                if ast.detected_tense == "present_cont" {
                    TaskOutput {
                        passed: true,
                        note: Some("Present continuous task met.".to_string()),
                    }
                } else {
                    TaskOutput {
                        passed: false,
                        note: Some("Use am/is/are + verb-ing.".to_string()),
                    }
                }
            }
            "negative_question" | "negative" => {
                if ast.polarity == "negative" {
                    TaskOutput {
                        passed: true,
                        note: Some("Negative form task met.".to_string()),
                    }
                } else {
                    TaskOutput {
                        passed: false,
                        note: Some("Use a negative form (don't / didn't / won't).".to_string()),
                    }
                }
            }
            "conditional_would" | "conditional" => {
                if lower.contains("would") {
                    TaskOutput {
                        passed: true,
                        note: Some("Conditional task met.".to_string()),
                    }
                } else {
                    TaskOutput {
                        passed: false,
                        note: Some("Include \"would\" in your sentence.".to_string()),
                    }
                }
            }
            "polite_indirect" => {
                let re = Regex::new(
                    r"\b(could\s+you\s+tell\s+me|would\s+you\s+mind|do\s+you\s+know|may\s+i\s+ask|can\s+you\s+explain)\b",
                )
                .unwrap();
                if re.is_match(&lower) {
                    TaskOutput {
                        passed: true,
                        note: Some("Polite indirect question met.".to_string()),
                    }
                } else {
                    TaskOutput {
                        passed: false,
                        note: Some(
                            "Start politely (e.g. \"Could you tell me...\" or \"Do you know...\")."
                                .to_string(),
                        ),
                    }
                }
            }
            "must_include" => {
                let missing = spec
                    .must_include
                    .iter()
                    .find(|w| !lower.contains(&w.to_lowercase()));
                match missing {
                    None => TaskOutput {
                        passed: true,
                        note: Some("Required word included.".to_string()),
                    },
                    Some(word) => TaskOutput {
                        passed: false,
                        note: Some(format!("Include required word: \"{word}\".")),
                    },
                }
            }
            "taboo_forbid" | "taboo" => {
                let hit = spec.taboo_words.iter().find(|w| {
                    let clean: String = w.chars().filter(|c| c.is_ascii_alphabetic()).collect();
                    if clean.is_empty() {
                        return false;
                    }
                    let re = Regex::new(&format!(r"\b{}\b", regex::escape(&clean.to_lowercase()))).unwrap();
                    re.is_match(&lower) || re.is_match(&spoken_lower)
                });
                match hit {
                    None => TaskOutput {
                        passed: true,
                        note: Some("Taboo rule respected.".to_string()),
                    },
                    Some(word) => TaskOutput {
                        passed: false,
                        note: Some(format!("Avoid taboo word: \"{word}\".")),
                    },
                }
            }
            _ => TaskOutput {
                passed: true,
                note: None,
            },
        }
    }
}

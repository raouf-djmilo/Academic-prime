// Stage 7: Strict WER (S + D + I) Alignment + Calibrated Pace Band
use crate::contract::{AcousticMetricsInput, WordAlignment};
use crate::packs::en::ast::tokenize_words;
use crate::packs::en::spell::{phonetic_key, sim_ratio};
use crate::pipeline::{SpeechOutput, SpeechStage};

pub fn classify_pace_band(wpm: u32) -> &'static str {
    if wpm == 0 {
        "No Speech"
    } else if wpm < 90 {
        "Slow"
    } else if wpm < 110 {
        "Steady"
    } else if wpm <= 155 {
        "Natural & Confident"
    } else if wpm <= 170 {
        "Brisk"
    } else {
        "Fast"
    }
}

fn score_pair(expected: &str, spoken: &str) -> (&'static str, f64, f64) {
    if expected == spoken {
        return ("exact", 1.0, 0.0);
    }
    let sim = sim_ratio(expected, spoken);
    let pk_e = phonetic_key(expected);
    let pk_s = phonetic_key(spoken);
    if (!pk_e.is_empty() && pk_e == pk_s) || sim >= 0.78 {
        ("near", sim.max(0.80), 0.25)
    } else {
        ("miss", sim, 1.0)
    }
}

pub struct EnglishSpeechStage;

impl SpeechStage for EnglishSpeechStage {
    fn run(
        &self,
        expected_text: &str,
        spoken_text: &str,
        acoustics: &AcousticMetricsInput,
    ) -> SpeechOutput {
        let exp = tokenize_words(expected_text);
        let spk = tokenize_words(spoken_text);

        let effective_active_sec = if acoustics.active_speech_sec > 0.35 {
            acoustics.active_speech_sec
        } else if acoustics.voiced_sec > 0.35 {
            acoustics.voiced_sec
        } else {
            acoustics.duration_sec
        }
        .max(1.2);

        let wpm = if spk.is_empty() && acoustics.voiced_sec < 0.3 {
            0
        } else {
            let wc = if !spk.is_empty() { spk.len() } else { exp.len().max(1) };
            ((wc as f64 / effective_active_sec) * 60.0)
                .round()
                .clamp(35.0, 290.0) as u32
        };
        let pace_label = classify_pace_band(wpm).to_string();

        if exp.is_empty() {
            return SpeechOutput {
                speak_score: 0,
                voice_match_pct: 0,
                pace_wpm: wpm,
                pace_label,
                alignments: vec![],
                extra_spoken_words: spk,
            };
        }
        if spk.is_empty() {
            let alignments = exp
                .iter()
                .map(|w| WordAlignment {
                    expected: w.clone(),
                    spoken: None,
                    status: "miss".to_string(),
                    similarity: 0.0,
                })
                .collect();
            return SpeechOutput {
                speak_score: 0,
                voice_match_pct: 0,
                pace_wpm: wpm,
                pace_label,
                alignments,
                extra_spoken_words: vec![],
            };
        }

        // Needleman-Wunsch WER alignment
        let m = exp.len();
        let n = spk.len();
        let mut dp = vec![vec![0.0f64; n + 1]; m + 1];
        for i in 0..=m {
            dp[i][0] = i as f64;
        }
        for j in 0..=n {
            dp[0][j] = j as f64;
        }
        for i in 1..=m {
            for j in 1..=n {
                let (_, _, sub_cost) = score_pair(&exp[i - 1], &spk[j - 1]);
                dp[i][j] = (dp[i - 1][j - 1] + sub_cost)
                    .min(dp[i - 1][j] + 1.0)
                    .min(dp[i][j - 1] + 0.9);
            }
        }

        let mut alignments = Vec::new();
        let mut extra_rev = Vec::new();
        let mut subs = 0.0f64;
        let mut dels = 0.0f64;
        let mut ins = 0.0f64;
        let (mut i, mut j) = (m, n);

        while i > 0 || j > 0 {
            if i > 0 && j > 0 {
                let (status, sim, sub_cost) = score_pair(&exp[i - 1], &spk[j - 1]);
                if (dp[i][j] - (dp[i - 1][j - 1] + sub_cost)).abs() < 1e-6 {
                    if status == "miss" {
                        subs += 1.0;
                    } else if status == "near" {
                        subs += 0.25;
                    }
                    alignments.push(WordAlignment {
                        expected: exp[i - 1].clone(),
                        spoken: Some(spk[j - 1].clone()),
                        status: status.to_string(),
                        similarity: (sim * 100.0).round() / 100.0,
                    });
                    i -= 1;
                    j -= 1;
                    continue;
                }
            }
            if j > 0 && (i == 0 || (dp[i][j] - (dp[i][j - 1] + 0.9)).abs() < 1e-6) {
                ins += 1.0;
                extra_rev.push(spk[j - 1].clone());
                j -= 1;
                continue;
            }
            if i > 0 {
                dels += 1.0;
                alignments.push(WordAlignment {
                    expected: exp[i - 1].clone(),
                    spoken: None,
                    status: "miss".to_string(),
                    similarity: 0.0,
                });
                i -= 1;
            }
        }
        alignments.reverse();
        extra_rev.reverse();

        let wer_match = (1.0 - (subs + dels + ins) / m as f64).max(0.0);
        let voice_match_pct = (wer_match * 100.0).round().clamp(0.0, 100.0) as u32;

        // Gaussian pace score centered around 132 WPM (sigma=38)
        let pace_score = if wpm == 0 {
            0.0
        } else {
            let z = (wpm as f64 - 132.0) / 38.0;
            (-0.5 * z * z).exp() * 100.0
        };
        let speak_score = (0.65 * voice_match_pct as f64 + 0.35 * pace_score)
            .round()
            .clamp(0.0, 100.0) as u32;

        SpeechOutput {
            speak_score,
            voice_match_pct,
            pace_wpm: wpm,
            pace_label,
            alignments,
            extra_spoken_words: extra_rev,
        }
    }
}

use std::path::Path;

use audit_engine::auth::{compute_hmac_hex, verify_signed_request};
use audit_engine::build_engine_state;
use audit_engine::contract::TurnAuditRequest;
use audit_engine::pipeline::runner::run_audit;
use serde::Deserialize;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoldenExpect {
    min_write: Option<u32>,
    max_write: Option<u32>,
    min_topic: Option<u32>,
    max_topic: Option<u32>,
    min_qa_match: Option<u32>,
    max_qa_match: Option<u32>,
    max_overall: Option<u32>,
    min_coherence: Option<u32>,
    max_coherence_prob: Option<f64>,
    max_fixes: Option<usize>,
    must_fix_pair: Option<[String; 2]>,
    must_fix_source: Option<String>,
    must_contain_upgrade: Option<String>,
    expect_incomplete: Option<bool>,
    expect_no_upgrade: Option<bool>,
    expect_task_passed: Option<bool>,
    expect_pace_label: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoldenCase {
    id: String,
    #[serde(flatten)]
    request: TurnAuditRequest,
    expect: GoldenExpect,
}

#[test]
fn golden_eval_benchmark() {
    let manifest_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    let data_dir = manifest_dir.join("data");
    let state = build_engine_state(&data_dir, "test-secret".to_string(), 60)
        .expect("Engine state must initialize from 80k frequency dictionary");

    let json_path = manifest_dir.join("tests").join("golden_cases.json");
    let raw = std::fs::read_to_string(&json_path).expect("Must read golden_cases.json");
    let cases: Vec<GoldenCase> = serde_json::from_str(&raw).expect("Must parse golden_cases.json");
    assert!(cases.len() >= 24, "Expected at least 24 golden benchmark cases");

    let mut total_ms_sum = 0.0f64;
    for case in &cases {
        let res = run_audit(&state, &case.request);
        total_ms_sum += res.telemetry.total_ms;

        let e = &case.expect;
        if let Some(min_w) = e.min_write {
            assert!(
                res.write_score >= min_w,
                "[{}] write_score {} < min {} (fixes={:?})",
                case.id, res.write_score, min_w, res.fixes
            );
        }
        if let Some(max_w) = e.max_write {
            assert!(
                res.write_score <= max_w,
                "[{}] write_score {} > max {} (fixes={:?})",
                case.id, res.write_score, max_w, res.fixes
            );
        }
        if let Some(min_t) = e.min_topic {
            assert!(res.topic_score >= min_t, "[{}] topic_score {} < min {}", case.id, res.topic_score, min_t);
        }
        if let Some(max_t) = e.max_topic {
            assert!(res.topic_score <= max_t, "[{}] topic_score {} > max {}", case.id, res.topic_score, max_t);
        }
        if let Some(min_qa) = e.min_qa_match {
            assert!(res.qa_match_score.unwrap_or(0) >= min_qa, "[{}] qa_match {:?} < min {}", case.id, res.qa_match_score, min_qa);
        }
        if let Some(max_qa) = e.max_qa_match {
            assert!(res.qa_match_score.unwrap_or(100) <= max_qa, "[{}] qa_match {:?} > max {}", case.id, res.qa_match_score, max_qa);
        }
        if let Some(max_o) = e.max_overall {
            assert!(res.overall_score <= max_o, "[{}] overall_score {} > max {}", case.id, res.overall_score, max_o);
        }
        if let Some(min_c) = e.min_coherence {
            assert!(res.coherence_score >= min_c, "[{}] coherence_score {} < min {}", case.id, res.coherence_score, min_c);
        }
        if let Some(max_cp) = e.max_coherence_prob {
            assert!(
                res.coherence_probability <= max_cp,
                "[{}] coherence_probability {} > max {}",
                case.id, res.coherence_probability, max_cp
            );
        }
        if let Some(max_f) = e.max_fixes {
            assert!(res.fixes.len() <= max_f, "[{}] expected <= {} fixes, got {:?}", case.id, max_f, res.fixes);
        }
        if let Some(ref pair) = e.must_fix_pair {
            let found = res.fixes.iter().any(|f| {
                f.wrong.eq_ignore_ascii_case(&pair[0]) && f.fix.eq_ignore_ascii_case(&pair[1])
            });
            assert!(
                found,
                "[{}] missing fix pair ({} -> {}), got {:?}",
                case.id, pair[0], pair[1], res.fixes
            );
        }
        if let Some(ref src) = e.must_fix_source {
            let found = res.fixes.iter().any(|f| f.source == *src);
            assert!(found, "[{}] missing fix source '{}', got {:?}", case.id, src, res.fixes);
        }
        if let Some(ref sub) = e.must_contain_upgrade {
            let up = res.suggested_upgrade.clone().unwrap_or_default();
            assert!(
                up.to_lowercase().contains(&sub.to_lowercase()),
                "[{}] upgrade '{}' missing '{}'",
                case.id, up, sub
            );
        }
        if let Some(inc) = e.expect_incomplete {
            assert_eq!(res.ast.is_incomplete, inc, "[{}] ast.is_incomplete mismatch", case.id);
        }
        if e.expect_no_upgrade == Some(true) {
            assert!(res.suggested_upgrade.is_none(), "[{}] expected no suggestedUpgrade, got {:?}", case.id, res.suggested_upgrade);
        }
        if let Some(tp) = e.expect_task_passed {
            assert_eq!(res.task_passed, tp, "[{}] task_passed mismatch (note={:?})", case.id, res.task_note);
        }
        if let Some(ref pl) = e.expect_pace_label {
            assert_eq!(res.pace_label, *pl, "[{}] pace_label '{}' != '{}' (wpm={})", case.id, res.pace_label, pl, res.pace_wpm);
        }
    }

    let avg_ms = total_ms_sum / cases.len() as f64;
    println!("GOLDEN_EVAL_PASS cases={} avg_ms={:.3}ms", cases.len(), avg_ms);
}

#[test]
fn hmac_signature_and_replay_window() {
    let secret = "super-secret-key-123";
    let body = br#"{"hello":"world"}"#;
    let now_ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs()
        .to_string();

    let sig = compute_hmac_hex(secret, &now_ts, body).unwrap();
    assert!(verify_signed_request(secret, &now_ts, &sig, body, 60).is_ok());
    assert_eq!(
        verify_signed_request(secret, &now_ts, "deadbeef", body, 60),
        Err("SIGNATURE_MISMATCH")
    );
    assert_eq!(
        verify_signed_request(secret, "1700000000", &sig, body, 60),
        Err("TIMESTAMP_EXPIRED")
    );
}

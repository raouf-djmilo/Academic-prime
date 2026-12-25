// Axum HTTP Server for services/audit-engine (Phase A)
// Endpoints:
//   GET  /health         -> readiness + loaded language packs
//   POST /v1/audit-turn  -> HMAC-SHA256 authenticated TurnAuditContract evaluation
use std::net::SocketAddr;
use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Json};
use axum::routing::{get, post};
use axum::Router;
use serde_json::json;
use tower_http::cors::{Any, CorsLayer};
use tower_http::limit::RequestBodyLimitLayer;
use tracing::{error, info};

use audit_engine::auth::verify_signed_request;
use audit_engine::build_engine_state;
use audit_engine::config::EngineConfig;
use audit_engine::contract::TurnAuditRequest;
use audit_engine::pipeline::runner::{run_audit, EngineState};

async fn health_handler(State(state): State<Arc<EngineState>>) -> impl IntoResponse {
    let langs: Vec<String> = state.packs.keys().cloned().collect();
    Json(json!({
        "ok": true,
        "engine": "rust-axum",
        "version": env!("CARGO_PKG_VERSION"),
        "languages": langs,
        "authRequired": state.require_auth,
    }))
}

async fn audit_turn_handler(
    State(state): State<Arc<EngineState>>,
    headers: HeaderMap,
    body: Bytes,
) -> impl IntoResponse {
    if state.require_auth {
        let ts = headers
            .get("x-audit-timestamp")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        let sig = headers
            .get("x-audit-signature")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        if let Err(code) = verify_signed_request(
            &state.hmac_secret,
            ts,
            sig,
            &body,
            state.max_timestamp_skew_sec,
        ) {
            return (
                StatusCode::UNAUTHORIZED,
                Json(json!({ "ok": false, "error": code })),
            )
                .into_response();
        }
    }

    let req: TurnAuditRequest = match serde_json::from_slice(&body) {
        Ok(r) => r,
        Err(e) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "ok": false, "error": format!("Invalid request JSON: {e}") })),
            )
                .into_response();
        }
    };

    let resp = run_audit(&state, &req);
    (StatusCode::OK, Json(resp)).into_response()
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "audit_engine=info".into()),
        )
        .init();

    let cfg = EngineConfig::from_env();
    let state = match build_engine_state(
        &cfg.data_dir,
        cfg.hmac_secret.clone(),
        cfg.max_timestamp_skew_sec,
    ) {
        Ok(s) => s,
        Err(e) => {
            error!("Failed initializing audit engine: {e}");
            std::process::exit(1);
        }
    };

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_headers(Any)
        .allow_methods(Any);

    let app = Router::new()
        .route("/health", get(health_handler))
        .route("/v1/audit-turn", post(audit_turn_handler))
        .layer(RequestBodyLimitLayer::new(64 * 1024))
        .layer(cors)
        .with_state(state);

    let addr = SocketAddr::from(([0, 0, 0, 0], cfg.port));
    info!("audit-engine listening on http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("Failed binding HTTP listener");
    axum::serve(listener, app)
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
            info!("Shutting down audit-engine cleanly...");
        })
        .await
        .expect("Server error");
}

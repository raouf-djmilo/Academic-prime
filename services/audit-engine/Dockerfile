# Multi-stage Linux build for services/audit-engine (Phase A — ready for Phase B ONNX/ort)
FROM rust:1.86-slim-bookworm AS builder

WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends pkg-config libssl-dev && rm -rf /var/lib/apt/lists/*

# Cache dependencies first
COPY Cargo.toml ./
RUN mkdir -p src && echo "fn main() {}" > src/main.rs && cargo build --release && rm -rf src

# Build actual source
COPY src ./src
COPY data ./data
RUN touch src/main.rs && cargo build --release --locked || cargo build --release

FROM debian:bookworm-slim AS runtime
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/target/release/audit-engine /usr/local/bin/audit-engine
COPY data ./data

ENV PORT=8080
ENV DATA_DIR=/app/data
ENV RUST_LOG=audit_engine=info,tower_http=info

EXPOSE 8080
CMD ["/usr/local/bin/audit-engine"]

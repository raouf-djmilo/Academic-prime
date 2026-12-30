export interface WorkersAiBinding {
  run: (
    model: string,
    input: Record<string, unknown>,
    options?: { returnRawResponse?: boolean }
  ) => Promise<unknown>;
}

export interface VoxAuditEnv {
  AI?: WorkersAiBinding;
  GEMINI_API_KEY: string;
  TELEGRAM_BOT_TOKEN: string;
  AUDIT_SIGNING_SECRET?: string;
  ECHO_SETTLE_SECRET?: string;
  GEMINI_MODEL: string;
  MAX_AUDIO_BYTES: string;
  MAX_AUDIO_SEC: string;
  ALLOWED_ORIGINS: string;
}

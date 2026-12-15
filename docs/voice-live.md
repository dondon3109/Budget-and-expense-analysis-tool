# Voice Live Transcription — Gemini 3.5 Transcribe Live

**Status:** Live in production (Phases 1-3). Batch `POST /transcriptions` remains fallback.

This runbook covers the realtime path `Browser/Mobile --WSS--> Worker /api/app/assistant/voice/stream --WSS--> Gemini Live` using `gemini-3.5-transcribe-live`. Gemini Live is the only realtime path; every other STT model is batch only.

## 1. When live is used

| Model (provider_configs)                                      | Endpoint                                     | Live?                                                      |
| ------------------------------------------------------------- | -------------------------------------------- | ---------------------------------------------------------- |
| `@cf/openai/whisper-large-v3-turbo` (`cloudflare_workers_ai`) | `POST /transcriptions`                       | No — `/stream` returns `400 stt_not_streaming`             |
| `gemini-3.5-transcribe` (`google`)                            | `POST /transcriptions` via `generateContent` | No — `/stream` returns `400 stt_not_streaming` (REST-only) |
| `gemini-3.5-transcribe-live` (`google`)                       | `WSS /stream` → Gemini Bidi                  | **Yes**                                                    |
| `chirp_3` (`google`)                                          | `POST /transcriptions` via Speech V2 REST    | No — `/stream` returns `400 stt_not_streaming` (REST-only) |

The Web client (`AssistantVoiceControl`) always starts **both** `MediaRecorder` (batch) and `AudioWorklet` (live) concurrently. If `liveTranscript` arrives, it is used directly; otherwise the `Blob` is posted to `/transcriptions`. Mobile (`expo-audio` `AudioStream` 16k Int16) does the same via `startMobileVoiceStream`.

## 2. Activation (admin)

1. **Create credential** `Admin → AI & Voice Models → Credentials` → `google` → paste a Google AI Studio API key (`AIzaSy...` standard keys or `AQ....` Auth keys). The key is encrypted at rest (`provider_credentials.encrypted_secret`, AES-256-GCM) and never leaves the Worker except in the `x-goog-api-key` header to `generativelanguage.googleapis.com` (never a query string, which reaches edge and Worker logs).

2. **Create config** `STT → google / gemini-3.5-transcribe-live` → link the credential → **Activate**. This sets `provider_configs.is_active` and calls `providerRegistry.invalidate('stt')` (30s TTL otherwise).

3. **Worker env** `ASSISTANT_VOICE_ENABLED=true` (or `wrangler.jsonc` `vars`). `FISH_AUDIO_API_KEY` controls `speechAvailable` for TTS, not STT.

Verify: `GET /api/app/admin/provider-configs/health` → `stt: google / gemini-3.5-transcribe-live ••••7890 (encrypted)` and `GET /api/app/assistant/voice/preferences` → `transcriptionModel: "gemini-3.5-transcribe-live"`.

## 3. Architecture

```
Web:  MediaStream 16kHz → AudioWorklet (patches/pcm-worklet.js, Int16) --ArrayBuffer(256ms)--> WSS /stream
Mobile: AudioStream 16kHz Int16 PCM --base64 JSON {type:"audio",pcm}--> WSS /stream
Worker:  Hono GET /stream (auth: single-use ?ticket= minted by POST /api/app/assistant/voice/ticket, tenant global)
         → providerRegistry.getActive('stt'); not google or not the live model → 400 stt_not_streaming
         → getDecryptedSecret; not an AI Studio key (AIza or AQ.) → 503 gemini_missing_key
         → wss://generativelanguage.googleapis.com/ws/.../BidiGenerateContent (key in x-goog-api-key)
           setup: {model:"models/gemini-3.5-transcribe-live", generationConfig:{responseModalities:["TEXT"]}, inputAudioTranscription:{}}
           realtime_input: {media_chunks: [{mime_type:"audio/pcm;rate=16000", data:b64}]} (also sent as realtimeInput for compat)
           <- serverContent.inputTranscription.text || modelTurn.parts[].text (accumulated until turnComplete)
           -> browser {type:"partial"|"final", transcript, t_worker_first_partial, latency_worker_to_first_partial}
```

Batch fallback: `POST /transcriptions` → `google-stt.ts` REST `generateContent` for `gemini-3.5-transcribe` (blocks `gemini-3.5-transcribe-live` with `400 live_requires_stream`).

## 4. Env & feature flags

- `ASSISTANT_VOICE_ENABLED` — `true` to expose voice UI. Frontend `__ASSISTANT_VOICE_ENABLED__` (vite `define`) gates `AssistantVoiceControl`. Tests set `false`.
- `ASSISTANT_VOICE_REVIEW_REQUIRED` — `true` (default) forces `submissionMode="review"`; `Send automatically` was removed. No `STT` impact.
- `ASSISTANT_VOICE_STREAM_TIMEOUT_MS` — ceiling for one live socket, default `300000` (5 minutes). Raising it above 5 minutes also raises the concurrency bound in section 9, whose rate limit window is 5 minutes. At the ceiling the Worker closes with code `1000`, so the session ends cleanly instead of showing a failure. Clients do not auto-reconnect; starting a new session mints a fresh single-use ticket.
- `GOOGLE_STT_API_KEY` / `GOOGLE_CLOUD_PROJECT` — legacy env fallbacks (migrate to DB credential).

## 5. Testing

- **Unit:** `pnpm vitest run apps/web/tests/voice-stream.test.ts apps/api/tests/voice-stream.test.ts` — checks `AudioWorklet` fallback, PCM `ArrayBuffer` send, `partial`/`final`, `t_worker_first_partial` latency forwarding, `rate_limit` → `"Voice mode is busy..."`, `gemini_missing_key` 503, and that live setup contains `inputAudioTranscription` and `models/gemini-3.5-transcribe-live`.
- **Manual Web:** Chrome 120+ → enable `gemini-3.5-transcribe-live` → mic → `ws` panel shows `101` to `generativelanguage`, `partial` grey within ~250ms, `final` commits on silence/stop. Check console `[voice] live latency {t_worker_first_partial, latency}`.
- **Manual Mobile:** Dev-client build (not Expo Go) → `expo-audio` `AudioStream` must be `function` (`typeof AudioModule.AudioStream`). If missing, client returns no-op session and falls back to file upload (no WSS opened).
- **Negative:** Activate `gemini-3.5-transcribe` (REST) and hit live button → `400 stt_not_streaming` toast. Activate live with no credential → `503 gemini_missing_key`.

## 6. Latency instrumentation

Worker emits `t_worker_first_partial` and `latency_worker_to_first_partial` (`Date.now() - tWorkerOpen`) on first `partial`. Client forwards to `onLatency` (`voiceStream.ts` + `mobile/voice-stream.ts`) and logs `console.debug("[voice] live latency")`. Wire to PostHog by adding `onLatency` handler in `AssistantVoiceControl`/`assistant-voice-hooks` — no transcript content is sent, only timing.

## 7. Troubleshooting

| Symptom                                         | Code                                                                                                                        | Fix                                                                                                                                                                                                                                                       |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `400 stt_not_streaming` on `/stream`            | active provider is `cloudflare`, `gemini-3.5-transcribe`, or `chirp_3`                                                      | Activate `gemini-3.5-transcribe-live`                                                                                                                                                                                                                     |
| `503 gemini_missing_key`                        | live model but credential is empty, OAuth (`ya29`), or not an AI Studio key                                                 | Link a Google AI Studio API key (`AIzaSy...` or `AQ....`)                                                                                                                                                                                                 |
| `WebSocket connection to voice stream failed.`  | Worker never completed the 101 handshake (auth/origin 4xx, or outbound Gemini `fetch()` used `wss://` which Workers reject) | Confirm the ticket from `POST /api/app/assistant/voice/ticket` (unknown, expired or replayed tickets return `401 invalid_voice_ticket`) and `ALLOWED_ORIGINS`; Worker now upgrades Gemini over `https://`. Check Worker logs for `gemini_connect_failed`. |
| `1011 gemini_connect_failed`                    | key invalid, quota, or network                                                                                              | Check key, `generativelanguage` status, WAF                                                                                                                                                                                                               |
| No `partial` but `final` arrives                | `AudioWorklet` fallback to `ScriptProcessor` with 4096 buffer                                                               | Expected 256ms chunks; check `audioContext.sampleRate` is 16000 (iOS may use 48000 — still sent as 16k, accuracy drops)                                                                                                                                   |
| Mobile shows no partial                         | `typeof AudioModule.AudioStream !== "function"` in Expo Go                                                                  | Use dev-client build; Expo Go does not bundle `AudioStream`                                                                                                                                                                                               |
| Mobile dev shows no partial on a physical phone | Dev API resolved to phone-local `localhost:8787` (unreachable laptop)                                                       | Same WiFi, run API with `pnpm --filter @zoption/api dev:lan` (the default `dev` binds only `127.0.0.1:8787`); Zoption Dev now derives `http://<expo-host>:8787` automatically unless `EXPO_PUBLIC_API_URL` pins it                                        |
| Mobile dummy session, no partials               | Dev build pointed at an API whose active STT is not a live model (or a prod API, which rejects dummy tokens)                | Activate `gemini-3.5-transcribe-live` on that API; dummy streams against local dev once `DEV_ACCESS_TOKEN_ENABLED=true`, never production                                                                                                                 |
| Mobile keeps recording after silence            | Expected until now — no VAD existed                                                                                         | Client auto-stops after ~2s of continuous silence (mic-calibrated RMS threshold); batch transcript follows                                                                                                                                                |
| `429 Voice mode is busy`                        | `rate_limit` from Google                                                                                                    | Backoff, check quota                                                                                                                                                                                                                                      |

## 8. Fallback guarantee

Every recording also captures `MediaRecorder` (web) or `AudioRecorder` file (mobile) at `250ms`/`HIGH_QUALITY`. If `isStopped` or `liveSessionRef` is null, or `liveTranscript` empty on `stop`, the `Blob` is posted to `/transcriptions`. This preserves function when live is misconfigured.

## 9. Security

- `createAuthMiddleware` (`auth.ts`) accepts the Supabase JWT only from the `Authorization` header. The stream uses a single-use 60-second ticket from `POST /api/app/assistant/voice/ticket` instead: redemption deletes the row, and an unknown, expired or replayed ticket returns `401 invalid_voice_ticket`.
- A client that can set headers (scripts, tests) may open `GET /stream` with the `Authorization: Bearer` token instead of a ticket. The limits below are keyed by path and tenant, so both ways are rate limited and metered the same.
- Both the ticket route and `GET /stream` run `AssistantVoiceService.requireConsent` before any `providerRegistry` lookup, so an unconsented tenant gets `409 assistant_consent_required` or `409 assistant_voice_consent_required` and never reaches a provider. Google API key never touches the browser and reaches Google in the `x-goog-api-key` header, never the query string.

### Limits and metering

The stream reaches a platform-funded Gemini Live session, and every new workspace's 7-day Pro trial passes the Pro gate, so a session is bounded on every axis below. Values live in `apps/api/src/http/rate-limit-policy.ts` and `apps/api/src/routes/voice-stream.ts`.

| Limit                          | Value                                                       | On breach                                      |
| ------------------------------ | ----------------------------------------------------------- | ---------------------------------------------- |
| `POST /ticket` per tenant      | 6 a minute (`tenant-assistant-voice-ticket-minute`)         | `429 rate_limit_exceeded`                      |
| `GET /stream` opens per tenant | 6 a minute and 10 per fixed 5-minute window                 | `429 rate_limit_exceeded` before the upgrade   |
| Monthly AI pool                | 1 `ai_usage` action per opened stream (`docs/assistant.md`) | `409 monthly_limit_reached` before the upgrade |
| Session duration               | 5 minutes (`ASSISTANT_VOICE_STREAM_TIMEOUT_MS`)             | close `1000 max_duration`                      |
| Bytes sent by the client       | 16 MiB per session (`STREAM_MAX_SESSION_BYTES`)             | close `1000 max_bytes`                         |
| One client frame               | 256 KiB (`STREAM_MAX_FRAME_BYTES`)                          | close `1009 frame_too_large`                   |
| Finalized transcript           | 20,000 characters (`STREAM_MAX_TRANSCRIPT_CHARS`)           | close `1000 max_transcript`                    |

The unit is drawn after the provider and upgrade checks and before the Gemini connection, so a misconfigured provider spends nothing. There is no live-socket counter: the existing limiter only counts fixed windows and cannot release a slot when a socket closes. Because a socket lives at most 5 minutes and every open inside that span falls in one of two 5-minute windows, one tenant can hold at most 20 sockets at once. Five minutes of mobile base64 audio is about 13 MB, so a real session reaches the duration ceiling before the byte cap.

See also: `docs/assistant.md` (assistant consent), `apps/api/src/assistant/google-stt.ts` (REST path).

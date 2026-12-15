import { parseVoiceLanguage } from "@zoption/shared";
import { Hono } from "hono";

import type { AppEnvironment, Bindings } from "../types";
import { providerRegistry } from "../provider-registry";
import type { AssistantVoiceService } from "../assistant/voice-service";
import { isGoogleGenerativeLanguageApiKey, parseGoogleSecret } from "../assistant/google-stt";
import { billingRepository } from "../db/billing";
import { consumeAiUsage } from "../db/billing-usage";
import { VOICE_TICKET_TTL_SECONDS, voiceTicketRepository } from "../db/voice-tickets";

/**
 * Realtime STT WebSocket proxy:
 *   Browser --WSS--> Worker (/api/app/assistant/voice/stream) --WSS--> Google Gemini Live API
 *
 * Auth: Supabase JWT via createAuthMiddleware (Authorization Bearer header). The browser cannot set
 * headers on a WebSocket handshake, so it first mints a single-use ticket with
 * POST /api/app/assistant/voice/ticket and passes that as ?ticket= instead of the access token.
 * Both routes run the voice consent gate and the Pro entitlement gate before reaching a provider.
 * Opening the stream draws one unit from the monthly AI pool, whichever way it authenticated.
 * Active config is global (providerRegistry.getActive('stt')), not per-tenant — affects all users immediately (invalidate).
 * Latency instrumentation: t_mic_start from client header/param, t_stream_open/first_partial/final, forwarded to client.
 */
function createWebSocketResponse(client: WebSocket): Response {
  try {
    return new Response(null, { status: 101, webSocket: client });
  } catch {
    const res = new Response(null, { status: 200 });
    (res as unknown as Record<string, unknown>).webSocket = client;
    Object.defineProperty(res, "status", { value: 101 });
    return res;
  }
}

/**
 * Workers `fetch()` WebSocket upgrades travel over HTTP(S). Passing `wss://` is
 * rejected (`Fetch API cannot load wss://...`), which aborted the client
 * handshake before a 101 could be returned.
 */
const DEFAULT_STREAM_MAX_DURATION_MS = 5 * 60 * 1_000;

/**
 * Bytes one session may send upstream. Mobile sends base64 JSON (about 43 KB a second of 16 kHz
 * Int16 audio), so five minutes is about 13 MB; the cap sits above that so a real session reaches
 * the duration ceiling first.
 */
export const STREAM_MAX_SESSION_BYTES = 16 * 1024 * 1024;
/** One frame. Clients send 100 to 256 ms of audio per frame, a few KB to tens of KB. */
export const STREAM_MAX_FRAME_BYTES = 256 * 1024;
/** Characters of finalized transcript one session keeps; minutes of speech fit well inside. */
export const STREAM_MAX_TRANSCRIPT_CHARS = 20_000;

function configuredNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Ceiling for one live socket. Bounding a single connection bounds the platform-funded provider
 * cost without shared per-tenant counters, which would lock a tenant out if one leaked.
 */
function streamMaxDurationMs(env: Bindings): number {
  return configuredNumber(env.ASSISTANT_VOICE_STREAM_TIMEOUT_MS, DEFAULT_STREAM_MAX_DURATION_MS);
}

export function websocketUpgradeUrl(url: string): string {
  if (url.startsWith("wss://")) return `https://${url.slice("wss://".length)}`;
  if (url.startsWith("ws://")) return `http://${url.slice("ws://".length)}`;
  return url;
}

type AcceptableSocket = {
  binaryType?: string;
  accept: (options?: { allowHalfOpen?: boolean }) => void;
};

function acceptProxySocket(socket: AcceptableSocket): void {
  // binaryType must be set before accept(); after 2026-03-17 it defaults to "blob".
  socket.binaryType = "arraybuffer";
  try {
    // Half-open is required for proxying once web_socket_auto_reply_to_close is on
    // (compatibility_date >= 2026-04-07); otherwise a close on one side tears down
    // the other before we can forward it.
    socket.accept({ allowHalfOpen: true });
  } catch {
    socket.accept();
  }
}

function decodeSocketData(data: unknown): Promise<string | null> {
  if (typeof data === "string") return Promise.resolve(data);
  if (data instanceof ArrayBuffer) {
    return Promise.resolve(new TextDecoder().decode(data));
  }
  if (ArrayBuffer.isView(data)) {
    return Promise.resolve(new TextDecoder().decode(data));
  }
  if (data && typeof (data as Blob).arrayBuffer === "function") {
    return (data as Blob)
      .arrayBuffer()
      .then((buf) => new TextDecoder().decode(buf))
      .catch(() => null);
  }
  return Promise.resolve(null);
}

function closeAfterHandshake(socket: WebSocket, code: number, reason: string): void {
  // Closing the pair before the 101 response is returned aborts the browser
  // handshake and surfaces as "WebSocket connection to voice stream failed."
  setTimeout(() => {
    try {
      socket.close(code, reason);
    } catch {
      // already closed
    }
  }, 0);
}

export function createVoiceStreamRoutes(assistantVoiceService: AssistantVoiceService) {
  const routes = new Hono<AppEnvironment>();

  /** Exchange an authenticated session for the single-use ticket the socket URL carries. */
  routes.post("/ticket", async (context) => {
    const tenantId = context.get("tenant").tenantId;
    await assistantVoiceService.requireConsent(context.env, tenantId);
    // A live platform-funded socket stays Pro-only on top of the monthly AI pool the stream draws
    // on. "ai_usage" is the capability the clients know; this route and the stream are the AI
    // surfaces that still return upgrade_required.
    await billingRepository.requirePaidPlan(context.env, tenantId, "ai_usage");
    const { ticket, expiresAt } = await voiceTicketRepository.mint(
      context.env,
      context.get("authUser").id,
      VOICE_TICKET_TTL_SECONDS,
    );
    return context.json({ ticket, expiresAt });
  });

  routes.get("/stream", async (context) => {
    const env = context.env;
    const tenant = (context as unknown as { get: (k: string) => { tenantId: string } }).get(
      "tenant",
    );

    // The stream reaches the same providers as the POST voice routes, so it runs the same
    // consent and entitlement gates before any provider lookup or socket upgrade. A live
    // platform-funded socket stays Pro-only, and each one also draws on the monthly AI pool below.
    await assistantVoiceService.requireConsent(env, tenant.tenantId);
    await billingRepository.requirePaidPlan(env, tenant.tenantId, "ai_usage");

    // Check active STT config (global)
    const sttCfg = await providerRegistry.getActive(env, "stt");
    if (!sttCfg) {
      return context.json(
        { error: "stt_not_configured", message: "STT provider not configured." },
        503,
      );
    }

    // Non-google (cloudflare) has no realtime streaming — instruct to use POST
    if (sttCfg.provider !== "google") {
      return context.json(
        {
          error: "stt_not_streaming",
          message: `Active STT provider ${sttCfg.provider} does not support realtime streaming. Use POST /transcriptions or activate google.`,
        },
        400,
      );
    }

    // Only the dedicated live transcription model streams. REST models (gemini-3.5-transcribe,
    // chirp_3) use POST /transcriptions and must not be routed here.
    if (sttCfg.model !== "gemini-3.5-transcribe-live") {
      return context.json(
        {
          error: "stt_not_streaming",
          message: `Active model ${sttCfg.model} is REST-only. Activate gemini-3.5-transcribe-live for realtime streaming or use POST /transcriptions.`,
        },
        400,
      );
    }

    const cred = await providerRegistry.getDecryptedSecret(env, sttCfg);
    const parsed = cred.secret ? parseGoogleSecret(cred.secret) : null;
    const token = parsed?.token || "";
    if (!isGoogleGenerativeLanguageApiKey(token)) {
      return context.json(
        {
          error: "gemini_missing_key",
          message:
            "Gemini Live transcription requires a Google AI Studio API key credential. Link a valid API key in AI & Voice Models.",
        },
        503,
      );
    }

    const upgrade = context.req.header("upgrade");
    if (upgrade?.toLowerCase() !== "websocket") {
      return context.json(
        { error: "upgrade_required", message: "WebSocket upgrade required." },
        426,
      );
    }

    // One session is one billable unit, drawn before the provider is reached so a trial's monthly
    // AI pool bounds live voice too. This runs after the auth middleware, so a bearer token that
    // skips the ticket is metered the same as a ticket. Over the pool it answers the same
    // 409 monthly_limit_reached as the other AI routes, before the 101.
    await consumeAiUsage(env, tenant.tenantId);

    // WebSocketPair is available in workerd
    const pair = new (
      globalThis as unknown as { WebSocketPair: new () => { 0: WebSocket; 1: WebSocket } }
    ).WebSocketPair();
    const client = (pair as unknown as Record<string, WebSocket>)[0] as WebSocket;
    const server = (pair as unknown as Record<string, WebSocket>)[1] as WebSocket;

    // Accept client. binaryType and half-open close behavior must be set before accept().
    acceptProxySocket(server);

    // At the ceiling the server closes with the normal code instead of an error frame, so the
    // session ends cleanly rather than surfacing a failure, and one connection cannot hold a
    // funded socket indefinitely. Neither client auto-reconnects, and a new session mints a
    // fresh single-use ticket.
    const maxDurationTimer = setTimeout(() => {
      try {
        server.close(1000, "max_duration");
      } catch {
        // Already closed.
      }
    }, streamMaxDurationMs(env));
    server.addEventListener("close", () => clearTimeout(maxDurationTimer));

    // Close cleanly, the same way as the duration ceiling, when a session sends more than a real
    // recording would or builds a transcript longer than one could.
    let closedForLimit = false;
    const closeForLimit = (code: number, reason: string) => {
      if (closedForLimit) return;
      closedForLimit = true;
      try {
        server.close(code, reason);
      } catch {
        // Already closed.
      }
    };
    let sessionBytes = 0;
    const acceptFrame = (bytes: number): boolean => {
      if (closedForLimit) return false;
      if (bytes > STREAM_MAX_FRAME_BYTES) {
        closeForLimit(1009, "frame_too_large");
        return false;
      }
      sessionBytes += bytes;
      if (sessionBytes > STREAM_MAX_SESSION_BYTES) {
        closeForLimit(1000, "max_bytes");
        return false;
      }
      return true;
    };

    const tWorkerOpen = Date.now();
    let tFirstPartial: number | null = null;

    // Helper to forward safely
    const trySend = (ws: WebSocket, data: string | ArrayBuffer) => {
      try {
        if ((ws as unknown as { readyState: number }).readyState === 1) ws.send(data);
      } catch (_e) {
        void _e;
      }
    };

    const requestedLanguage = parseVoiceLanguage(context.req.query("lang"));
    const isTagalog = requestedLanguage === "fil";
    const isEnglishOnly = requestedLanguage === "en";

    // The key travels in the x-goog-api-key header, never in the query string, which reaches logs.
    const geminiUrl = websocketUpgradeUrl(
      "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent",
    );
    let geminiWs: WebSocket | null = null;
    const pendingPcm: Uint8Array[] = [];
    const pendingJson: string[] = [];

    // Send initial setup payload to Gemini Live
    const modelName = sttCfg.model.includes("/") ? sttCfg.model : `models/${sttCfg.model}`;

    const isTranscribeLive = sttCfg.model === "gemini-3.5-transcribe-live";
    const languageCodes = isTagalog
      ? ["fil-PH", "en-US"]
      : isEnglishOnly
        ? ["en-US"]
        : ["en-US", "fil-PH"];
    const setupPayload = isTranscribeLive
      ? {
          setup: {
            model: modelName,
            generationConfig: {
              responseModalities: ["TEXT"],
            },
            // This enables the input transcript events returned by the dedicated STT model.
            inputAudioTranscription: {
              languageCodes,
            },
          },
        }
      : {
          setup: {
            model: modelName,
            generationConfig: {
              responseModalities: ["TEXT"],
            },
            systemInstruction: {
              parts: [
                {
                  text: isTagalog
                    ? "You are a real-time speech-to-text transcriber for a budget and finance app. Transcribe the user's spoken words verbatim into text in real time. The user may speak in Tagalog, Filipino, English, or Taglish. Do not reply to questions, do not add commentary, and do not wrap in markdown or quotes. Return only the transcribed speech."
                    : isEnglishOnly
                      ? "You are a real-time speech-to-text transcriber for a budget and finance app. Transcribe the user's spoken words verbatim into text in real time in English. Do not reply to questions, do not add commentary, and do not wrap in markdown or quotes. Return only the transcribed speech."
                      : "You are a real-time speech-to-text transcriber for a budget and finance app. Transcribe the user's spoken words verbatim into text in real time. The user may speak in English, Tagalog, Filipino, or Taglish. Automatically detect the spoken language. Do not reply to questions, do not add commentary, and do not wrap in markdown or quotes. Return only the transcribed speech.",
                },
              ],
            },
          },
        };
    let loggedSetupComplete = false;
    let finalizedTranscript = "";
    const geminiOnMessage = (event: MessageEvent) => {
      void decodeSocketData((event as unknown as { data: unknown }).data).then((raw) => {
        if (!raw || !raw.startsWith("{")) return;
        try {
          const msg = JSON.parse(raw) as {
            error?: { code?: number; message?: string };
            serverContent?: {
              modelTurn?: {
                parts?: Array<{ text?: string }>;
              };
              inputTranscription?: { text?: string };
              interimInputTranscription?: { text?: string };
              turnComplete?: boolean;
            };
            inputTranscription?: { text?: string };
            input_transcription?: { text?: string };
            interimInputTranscription?: { text?: string };
            interim_input_transcription?: { text?: string };
          };
          if (msg.error) {
            console.error("[voice-stream] Gemini Live error:", JSON.stringify(msg.error));
            trySend(
              server,
              JSON.stringify({
                type: "error",
                code: "gemini_error",
                message: msg.error.message || `Gemini Live error ${msg.error.code || ""}`.trim(),
              }),
            );
            return;
          }
          if ((msg as Record<string, unknown>).setupComplete && !loggedSetupComplete) {
            console.log("[voice-stream] Gemini Live setupComplete");
            loggedSetupComplete = true;
          }
          const finalInputText =
            msg.serverContent?.inputTranscription?.text ||
            ((msg as Record<string, unknown>)["inputTranscription"] as string | undefined) ||
            ((msg as Record<string, unknown>)["input_transcription"] as string | undefined) ||
            "";
          const interimInputText =
            msg.serverContent?.interimInputTranscription?.text ||
            msg.interimInputTranscription?.text ||
            msg.interim_input_transcription?.text ||
            "";
          const modelText =
            msg.serverContent?.modelTurn?.parts?.map((p) => p.text || "").join("") || "";
          const finalText = finalInputText || modelText;
          if (finalText || interimInputText) {
            if (finalText) {
              // Gemini sends incremental fragments carrying their own spacing, so append
              // them verbatim. The session is one recording, and the client replaces its
              // transcript on every frame, so each frame must carry the whole text so far.
              if (finalizedTranscript.length + finalText.length > STREAM_MAX_TRANSCRIPT_CHARS) {
                closeForLimit(1000, "max_transcript");
                return;
              }
              finalizedTranscript += finalText;
            }
            const transcript = `${finalizedTranscript}${interimInputText}`.trim();
            const isFinal = Boolean(finalText || msg.serverContent?.turnComplete);
            if (tFirstPartial === null) {
              tFirstPartial = Date.now();
            }
            // Spoken financial detail must not reach the log pipeline: metadata only.
            console.log(
              JSON.stringify({
                event: "voice_stream_transcript",
                transcriptLength: transcript.length,
                isFinal,
              }),
            );
            trySend(
              server,
              JSON.stringify({
                type: isFinal ? "final" : "partial",
                transcript,
                isFinal,
                t_worker_first_partial: tFirstPartial,
                latency_worker_to_first_partial: tFirstPartial - tWorkerOpen,
              }),
            );
          } else if (msg.serverContent?.turnComplete && finalizedTranscript) {
            if (tFirstPartial === null) tFirstPartial = Date.now();
            trySend(
              server,
              JSON.stringify({
                type: "final",
                transcript: finalizedTranscript.trim(),
                isFinal: true,
                t_worker_first_partial: tFirstPartial,
                latency_worker_to_first_partial: tFirstPartial - tWorkerOpen,
              }),
            );
          }
        } catch (_e) {
          void _e;
        }
      });
    };

    const geminiOnClose = () => {
      try {
        server.close(1000);
      } catch (_e) {
        void _e;
      }
    };
    const geminiOnError = () => {
      trySend(
        server,
        JSON.stringify({
          type: "error",
          code: "gemini_error",
          message: "Google Gemini Live session disconnected.",
        }),
      );
      try {
        server.close(1011);
      } catch (_e) {
        void _e;
      }
    };

    const sendPcm = (bytes: Uint8Array) => {
      if (!geminiWs || (geminiWs as unknown as { readyState: number }).readyState !== 1) {
        if (pendingPcm.length < 64) pendingPcm.push(bytes);
        return;
      }
      let binary = "";
      const len = bytes.byteLength;
      for (let i = 0; i < len; i++) {
        binary += String.fromCharCode(bytes[i]!);
      }
      trySend(
        geminiWs,
        JSON.stringify({
          realtimeInput: {
            mediaChunks: [{ mimeType: "audio/pcm;rate=16000", data: btoa(binary) }],
          },
        }),
      );
    };

    const sendGeminiJson = (payload: string) => {
      if (!geminiWs || (geminiWs as unknown as { readyState: number }).readyState !== 1) {
        if (pendingJson.length < 16) pendingJson.push(payload);
        return;
      }
      trySend(geminiWs, payload);
    };

    const flushPending = () => {
      const queuedPcm = pendingPcm.splice(0, pendingPcm.length);
      const queuedJson = pendingJson.splice(0, pendingJson.length);
      for (const bytes of queuedPcm) sendPcm(bytes);
      for (const payload of queuedJson) sendGeminiJson(payload);
    };

    const failGeminiConnect = (message: string, status?: number) => {
      trySend(
        server,
        JSON.stringify({
          type: "error",
          code: "gemini_connect_failed",
          message,
          ...(status !== undefined ? { status } : {}),
        }),
      );
      closeAfterHandshake(server, 1011, "gemini_connect_failed");
    };

    const connectGemini = async () => {
      try {
        const geminiResp = (await fetch(geminiUrl, {
          headers: { Upgrade: "websocket", "x-goog-api-key": token },
        } as unknown as RequestInit)) as unknown as {
          status: number;
          webSocket: WebSocket | null;
        };

        if (geminiResp.status !== 101 || !geminiResp.webSocket) {
          console.error(
            `[voice-stream] gemini_connect_failed HTTP ${geminiResp.status} (no webSocket=${!geminiResp.webSocket})`,
          );
          failGeminiConnect(
            `Failed to connect to Google Gemini Live API (HTTP ${geminiResp.status}). Check Google API key in Provider Configs.`,
            geminiResp.status,
          );
          return;
        }

        geminiWs = geminiResp.webSocket;
        acceptProxySocket(geminiWs);
        geminiWs.addEventListener("message", geminiOnMessage as EventListener);
        geminiWs.addEventListener("close", geminiOnClose as EventListener);
        geminiWs.addEventListener("error", geminiOnError as EventListener);
        console.log(`[voice-stream] Gemini Live setup sent for ${modelName}`);
        trySend(geminiWs, JSON.stringify(setupPayload));
        flushPending();
      } catch (error) {
        console.error(
          "[voice-stream] gemini_connect_failed",
          error instanceof Error ? error.message : error,
        );
        failGeminiConnect("Unable to establish connection to Google Gemini Live API.");
      }
    };

    const geminiPromise = connectGemini();
    try {
      context.executionCtx.waitUntil(
        geminiPromise.then(
          () => undefined,
          () => undefined,
        ),
      );
    } catch {
      // Unit tests and environments without ExecutionContext still keep the accepted socket.
    }

    server.addEventListener("message", (event) => {
      const data = (event as unknown as { data: string | ArrayBuffer | Blob }).data;
      const frameBytes =
        typeof data === "string"
          ? data.length
          : data instanceof ArrayBuffer
            ? data.byteLength
            : data.size;
      if (!acceptFrame(frameBytes)) return;

      if (typeof data !== "string") {
        if (data instanceof ArrayBuffer) {
          sendPcm(new Uint8Array(data));
          return;
        }
        void data
          .arrayBuffer()
          .then((buf) => sendPcm(new Uint8Array(buf)))
          .catch(() => undefined);
      } else if (data.startsWith("{")) {
        try {
          const parsed = JSON.parse(data) as Record<string, unknown>;
          const pcmData =
            (parsed["data"] as string | undefined) || (parsed["pcm"] as string | undefined);
          if ((parsed["type"] as string) === "audio" && pcmData) {
            sendGeminiJson(
              JSON.stringify({
                realtimeInput: {
                  mediaChunks: [{ mimeType: "audio/pcm;rate=16000", data: pcmData }],
                },
              }),
            );
          } else if ((parsed["type"] as string) === "stop") {
            sendGeminiJson(
              JSON.stringify({
                realtimeInput: {
                  audioStreamEnd: true,
                },
              }),
            );
          }
        } catch (_e) {
          void _e;
        }
      }
    });

    server.addEventListener("close", () => {
      if (geminiWs) {
        try {
          geminiWs.close(1000);
        } catch (_e) {
          void _e;
        }
      }
    });

    return createWebSocketResponse(client);
  });

  return routes;
}

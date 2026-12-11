import type { FamilyPlanState, WorkspaceRole } from "@zoption/shared";

export interface EmailSender {
  send(message: {
    to: string;
    from: { email: string; name?: string };
    subject: string;
    html: string;
    text: string;
    /** Extra message headers, such as `List-Unsubscribe`. */
    headers?: Record<string, string>;
  }): Promise<unknown>;
}

export interface Bindings {
  DB: D1Database;
  RATE_LIMIT?: DurableObjectNamespace;
  JOBS?: Queue;
  AVATARS?: R2Bucket;
  /** Private family receipt photos, read only through the signed-in API. */
  RECEIPTS?: R2Bucket;
  AI?: Ai;
  // Deployed environments bind it so /health names the serving version for the release canary.
  CF_VERSION_METADATA?: WorkerVersionMetadata;
  ALLOWED_ORIGINS?: string;
  SUPABASE_URL?: string;
  SUPABASE_JWT_AUDIENCE?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  RESEND_API_KEY?: string;
  WEB_APP_URL?: string;
  /** Public site origin that share links point at (`<origin>/s#<token>`). */
  PUBLIC_SITE_URL?: string;
  /** Secret; Expo requires it only when the project turns on enhanced push security. */
  EXPO_ACCESS_TOKEN?: string;
  DEV_USER_ID?: string;
  DEV_ACCESS_TOKEN_ENABLED?: string;
  EMAIL_FROM?: string;
  BUG_REPORT_TO?: string;
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_MODEL?: string;
  OPENAI_API_KEY?: string;
  OPENAI_API_URL?: string;
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_API_URL?: string;
  GEMINI_API_KEY?: string;
  GEMINI_API_URL?: string;
  GOOGLE_AI_STUDIO_API_KEY?: string;
  META_API_KEY?: string;
  META_API_URL?: string;
  MUSE_SPARK_API_KEY?: string;
  MUSE_SPARK_API_URL?: string;
  DEEPSEEK_API_URL?: string;
  ASSISTANT_ENABLED?: string;
  ASSISTANT_PROVIDER?: string;
  ASSISTANT_TIME_ZONE?: string;
  ASSISTANT_PROVIDER_TIMEOUT_MS?: string;
  ASSISTANT_OVERALL_TIMEOUT_MS?: string;
  ASSISTANT_MEMORY_MODEL_PASS?: string;
  ASSISTANT_VOICE_ENABLED?: string;
  ASSISTANT_VOICE_REVIEW_REQUIRED?: string;
  ASSISTANT_VOICE_PROVIDER_TIMEOUT_MS?: string;
  ASSISTANT_VOICE_STREAM_TIMEOUT_MS?: string;
  RECEIPT_ENTRY_ENABLED?: string;
  /** "true" lets people create families; off until the Family plan ships. */
  FAMILY_WORKSPACES_ENABLED?: string;
  RECEIPT_VISION_MODEL?: string;
  RECEIPT_VISION_PROVIDER_TIMEOUT_MS?: string;
  AI_ENTRY_PROVIDER_TIMEOUT_MS?: string;
  FISH_AUDIO_API_KEY?: string;
  PROVIDER_CREDENTIAL_ENCRYPTION_KEY?: string;
  FISH_AUDIO_TTS_MODEL?: string;
  POSTHOG_AI_OBSERVABILITY_ENABLED?: string;
  POSTHOG_HOST?: string;
  POSTHOG_PROJECT_TOKEN?: string;
  POSTHOG_AI_ENVIRONMENT?: string;
  // Oldest app release sync still serves; it must match the oldest frozen sync contract.
  MOBILE_SYNC_MINIMUM_APP_VERSION?: string;
  PAYPAL_ENVIRONMENT?: "sandbox" | "production";
  // One PayPal plan id per plan and interval, plus the weekly Budget launch promo plan; see
  // `PLAN_ID_VARIABLES` in billing/plan-ids.ts.
  PAYPAL_BUDGET_WEEKLY_PLAN_ID?: string;
  PAYPAL_BUDGET_WEEKLY_PROMO_PLAN_ID?: string;
  PAYPAL_BUDGET_MONTHLY_PLAN_ID?: string;
  PAYPAL_BUDGET_ANNUAL_PLAN_ID?: string;
  PAYPAL_PRO_MONTHLY_PLAN_ID?: string;
  PAYPAL_PRO_ANNUAL_PLAN_ID?: string;
  PAYPAL_FAMILY_BUDGET_MONTHLY_PLAN_ID?: string;
  PAYPAL_FAMILY_BUDGET_ANNUAL_PLAN_ID?: string;
  PAYPAL_FAMILY_PRO_MONTHLY_PLAN_ID?: string;
  PAYPAL_FAMILY_PRO_ANNUAL_PLAN_ID?: string;
  PAYPAL_CLIENT_ID?: string;
  PAYPAL_CLIENT_SECRET?: string;
  PAYPAL_WEBHOOK_ID?: string;
  DODO_PAYMENTS_ENVIRONMENT?: "test_mode" | "live_mode";
  DODO_BUDGET_WEEKLY_PRODUCT_ID?: string;
  DODO_BUDGET_WEEKLY_PROMO_PRODUCT_ID?: string;
  DODO_BUDGET_MONTHLY_PRODUCT_ID?: string;
  DODO_BUDGET_ANNUAL_PRODUCT_ID?: string;
  DODO_PRO_MONTHLY_PRODUCT_ID?: string;
  DODO_PRO_ANNUAL_PRODUCT_ID?: string;
  DODO_FAMILY_BUDGET_MONTHLY_PRODUCT_ID?: string;
  DODO_FAMILY_BUDGET_ANNUAL_PRODUCT_ID?: string;
  DODO_FAMILY_PRO_MONTHLY_PRODUCT_ID?: string;
  DODO_FAMILY_PRO_ANNUAL_PRODUCT_ID?: string;
  DODO_PAYMENTS_API_KEY?: string;
  DODO_PAYMENTS_WEBHOOK_KEY?: string;
  /** The Play build's application id; Play subscriptions are read under it. */
  GOOGLE_PLAY_PACKAGE_NAME?: string;
  /** The `zoption-play-billing` service account's JSON key, set only with `wrangler secret put`. */
  GOOGLE_PLAY_SERVICE_ACCOUNT_JSON?: string;
  /** `true` grants a plan for a Play license tester's test purchase; anything else refuses it. */
  GOOGLE_PLAY_ALLOW_TEST_PURCHASES?: string;
  OPS_EGRESS_TOKEN?: string;
  GITHUB_BUGFIX_DISPATCH_TOKEN?: string;
}

export interface AuthUser {
  id: string;
  email?: string;
  role?: string;
}

export interface TenantContext {
  tenantId: string;
  defaultAccountId: string;
  /** False until first-run onboarding finishes; the gate in `app.ts` keys off it. */
  onboardingComplete: boolean;
  /** Set only when the request acts in a family workspace; absent means the caller's own. */
  membership?: {
    role: WorkspaceRole;
    /** A closed family is read only for everyone until it is deleted. */
    closing: boolean;
    /** Unpaid families take no invitations; a lapsed family is read only until it is paid. */
    plan: FamilyPlanState;
  };
}

export interface AppEnvironment {
  Bindings: Bindings;
  Variables: {
    authUser: AuthUser;
    accessToken: string;
    tenant: TenantContext;
  };
}

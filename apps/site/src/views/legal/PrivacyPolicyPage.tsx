import { LegalPageLayout } from "../../components/legal/LegalPageLayout";

export function PrivacyPolicyPage() {
  return (
    <LegalPageLayout
      title="Privacy Policy"
      summary="This policy describes how Zoption handles account, profile, financial, plan, billing, import, AI entry, assistant, mobile-device, consent, and operational information."
      lastUpdated="December 14, 2026"
    >
      <section>
        <h2>1. Controller and contact</h2>
        <p>
          The data controller responsible for Zoption is Don Leonard E. Estrera, with a business
          address at Baring, San Isidro, San Francisco, Cebu, Philippines. Our data-protection
          contact is Don Leonard E. Estrera. Privacy questions and requests to access, correct,
          delete, restrict, or otherwise exercise rights relating to personal data may be submitted
          through <a href="mailto:support@zoption.site">support@zoption.site</a>.
        </p>
      </section>

      <section>
        <h2>2. Information Zoption handles</h2>
        <ul>
          <li>
            <strong>Account and profile:</strong> email address, display name,
            authentication/session information, confirmation and recovery activity, and
            profile-picture metadata.
          </li>
          <li>
            <strong>Profile pictures:</strong> uploaded avatars are currently available by a public
            storage link. Anyone who obtains the link may be able to view it, so do not upload a
            sensitive image.
          </li>
          <li>
            <strong>Financial workspace:</strong> manually entered or imported accounts,
            transaction-derived balances, transactions, categories, budgets, subscriptions, calendar
            records, savings goals, and debt-planning records such as balances, APRs, minimum
            payments, as-of dates, target amounts, target dates, and statuses.
          </li>
          <li>
            <strong>Imports and exports:</strong> filenames, mappings, preview and validation
            results, import audit information, and requested filtered transaction CSV exports.
          </li>
          <li>
            <strong>Receipt scanning and AI entry:</strong> after separate AI entry consent, the
            receipt photo or screenshot, spoken transaction note or its transcript, or PDF statement
            you choose, together with your category names, used to draft transactions for your
            review. Nothing is added to your workspace until you review and save the draft.
          </li>
          <li>
            <strong>Android app on your device:</strong> a local copy of your financial workspace
            and a queue of changes not yet synced, kept in an encrypted database whose key is held
            in the device&apos;s secure storage; your sign-in session in that secure storage; and,
            if you set an app lock, a salted hash of the app lock PIN rather than the PIN itself.
          </li>
          <li>
            <strong>Plan and billing:</strong> plan tier, including Free, Zoption Budget, or Zoption
            Pro, and any family plan, plus feature usage and allowance records used to apply plan
            limits. If you start a paid checkout or subscribe, this also includes PayPal payer or
            Dodo Payments customer, checkout session, subscription, plan, and checkout-reference
            identifiers; subscription status and billing interval; current-period and
            scheduled-change timestamps; and minimal verified-webhook event metadata needed to
            process an event and avoid processing it twice.
          </li>
          <li>
            <strong>Assistant:</strong> versioned consent state, display-name preferences, response
            and coaching preferences, questions, bounded conversation history, final responses,
            source and data-quality metadata, compact sanitized run/tool audit snapshots, and
            metadata-only AI observability records such as random trace identifiers, provider/model,
            latency, token counts, call sequence, finish reasons, and error categories.
          </li>
          <li>
            <strong>Monthly spending report email:</strong> on Zoption Budget and Pro, whether you
            turned the monthly report email on; on the Free plan, whether you turned off the one
            sample report a year. Zoption also keeps a random link token that turns the email off
            without signing in, and a record of each month&apos;s report: the month, whether it was
            the monthly report or the yearly sample, whether it was sent, skipped, or failed, and
            whether it included the AI-written summary. The settings and records are deleted with
            your account.
          </li>
          <li>
            <strong>Product support chat:</strong> questions you choose to send, bounded prior
            messages from the same browser-session conversation, and the page area from which you
            asked for help. The support chat does not receive your financial workspace or private AI
            Assistant history. Signed-in users may review and explicitly submit a structured bug
            report containing their description, safe page and device diagnostics, account identity,
            and report status.
          </li>
          <li>
            <strong>Optional customer reviews:</strong> the star rating, review text, and public
            name you consent to submit for possible publication. Zoption associates the review with
            your verified account so only you can replace or remove it. Authorized platform
            administrators may publish, hide, and position the review, but cannot rewrite it.
            Zoption does not use AI to rewrite customer reviews and does not publish your email
            address or financial workspace data.
          </li>
          <li>
            <strong>Preferences and operations:</strong> theme and cookie/storage choices, request
            and security diagnostics, rate-limit data, errors, and service-health information.
          </li>
          <li>
            <strong>Your setup goals:</strong> when you set up Zoption you can say what you want to
            use it for, choosing as many as apply, or skip the question. Zoption stores the goals
            you chose in the order you picked them, when you chose them, and, if you pick Other, the
            optional text you type (up to 140 characters) with your workspace. Please do not type
            account numbers or other sensitive details into that field. Zoption also keeps a small
            first-party log of goal steps: the goal screen was shown, goals were chosen or skipped
            or changed, and the first matching action was done. Each log entry holds only the step
            name and goal and action names, so goal events carry no financial detail, and they are
            not sent to PostHog or any other provider. We use them to see whether setup helps people
            get started. Your goals, their optional text, and the log are deleted with your account,
            and your goals and optional text are included in your account data export.
          </li>
          <li>
            <strong>How you enter transactions:</strong> with each new transaction, Zoption notes
            how it was entered: typed in a form, a voice entry, the home-screen widget, a receipt
            photo, an SMS paste, a PDF statement, the assistant, or a file import. This label is
            stored with your workspace, is never sent to PostHog or any other provider, and is not
            shown in the app. We use it to see which entry features each account uses, so we know
            which ones to improve. It is deleted with the transaction or your account.
          </li>
          <li>
            <strong>Measurement and optional analytics:</strong> limited aggregate page-use and Core
            Web Vitals performance information sent to PostHog on public web pages in cookieless,
            memory-only mode, plus conversion and feature-use events that cover the signup and app
            surfaces: a signup page view, the outcome and method (password or Google) of a signup
            attempt, a first app load, a first import into an empty workspace, assistant consent, a
            first assistant question, the name of each app page opened, and that a transaction,
            budget, savings goal, debt, or subscription was added, changed, or removed, and when a
            voice entry, receipt scan, SMS paste, import, assistant message, assistant-drafted
            transaction, or pet action succeeds. While you are signed in and have allowed it, these
            events, and the mobile app events described in section 4, are linked to your Zoption
            account: PostHog receives your account&apos;s user ID and your email address (and, from
            the web app, your plan, such as Free or Pro) and keeps them on an analytics profile, so
            we can see how each account uses Zoption, find where people get stuck, and answer
            support questions. Events sent before you sign in, on the public site, or while using
            the mobile app without an account stay anonymous. Except as described in section 5, the
            events carry no financial detail and write nothing to your device: they never include an
            amount, category, financial-account name, tenant identifier, free text, or page address
            with parameters. On the web they are sent only after you allow Analytics, and turning
            Analytics off stops them and clears the link to your account in that browser. The mobile
            app asks once per account whether to link its events to your account; if you choose Not
            now they stay anonymous, and you can change the choice any time in More, Usage
            analytics. Zoption does not send financial workspace data, account credentials, or
            assistant conversations to the analytics platform.
          </li>
        </ul>
        <div className="legal-callout">
          <p>
            <strong>Do not submit banking credentials.</strong> Zoption does not currently connect
            to banks. Do not enter full account numbers, passwords, PINs, security codes, or bank
            credentials unless a future feature explicitly supports secure handling of that data.
            Full payment-card credentials entered during PayPal approval or Dodo Payments checkout
            are handled by that provider and are not stored by this Zoption integration.
          </p>
        </div>
      </section>

      <section>
        <h2>3. Why information is used</h2>
        <p>Zoption uses information to:</p>
        <ul>
          <li>create and secure accounts and authenticate requests;</li>
          <li>
            provide tenant-isolated budgeting, transaction, calendar, import, and export features;
          </li>
          <li>
            draft transactions from a receipt image, a spoken note, or a PDF statement only after
            separate AI entry consent, and only when you start that action;
          </li>
          <li>
            provide the AI assistant only after separate assistant consent and monitor provider
            reliability, latency, token use, and safe error categories without sending assistant
            content to the observability provider;
          </li>
          <li>
            answer user-initiated product-support questions about Zoption without accessing the
            user&apos;s financial workspace, and receive bug reports only after a signed-in user
            reviews and confirms the report;
          </li>
          <li>
            invite established customers to share optional product feedback and, only after explicit
            consent, display that review and chosen public name on the landing page;
          </li>
          <li>
            determine available plan features and enforce Free and Pro usage limits; and, if you
            choose Pro, initiate PayPal subscription approval or a Dodo Payments checkout, reconcile
            verified billing webhooks, and apply paid access;
          </li>
          <li>remember browser preferences and honor privacy choices;</li>
          <li>
            prevent abuse, troubleshoot errors, maintain availability, and comply with law; and
          </li>
          <li>communicate about the account, service, security, and policy changes.</li>
        </ul>
        <p>
          We process personal data only when a lawful basis applies. Depending on the purpose and
          the type of data involved, we may process personal data when necessary to provide Zoption
          or perform our agreement with you, comply with a legal obligation, protect vital
          interests, pursue legitimate interests such as securing, maintaining, and improving
          Zoption, or obtain your consent where consent is required. When we rely on legitimate
          interests, we assess whether those interests are overridden by your fundamental rights and
          freedoms. When we process sensitive personal information, we rely only on a ground
          specifically permitted under applicable law. You may withdraw consent at any time where
          processing is based on consent, without affecting processing that lawfully occurred before
          the withdrawal.
        </p>
      </section>

      <section>
        <h2>4. Processors and data sharing</h2>
        <p>Zoption uses service providers to operate the product:</p>
        <ul>
          <li>
            <strong>Supabase</strong> for identity, authentication/session operation, and profile
            metadata.
          </li>
          <li>
            <strong>Cloudflare</strong> for website and API hosting, Cloudflare D1 storage of
            tenant-isolated application and financial data, and Cloudflare R2 storage of profile
            pictures.
          </li>
          <li>
            <strong>Third-party AI model provider chosen by Zoption</strong> for the separately
            enabled AI financial assistant, for a user-initiated product-support chat, and for the
            short summary in the monthly spending report email. Zoption may change which provider or
            model it uses. Whichever provider is in use receives only the information described in
            this policy, and we update this policy before a change alters what is sent or how it is
            used. To learn which provider is currently in use, contact{" "}
            <a href="mailto:support@zoption.site">support@zoption.site</a>. For the financial
            assistant, Zoption may send the current question, bounded prior chat, assistant and user
            display-name profile, trusted policy and date context, approved tool definitions, and
            only the tenant-scoped tool results needed for the answer through Zoption&apos;s server.
            For product support, Zoption sends only the support question, bounded support-chat
            history, the current product area, and product-help instructions; it does not attach
            account or financial workspace data. For the monthly report, Zoption sends only last
            month&apos;s totals: income, spending, the change from the month before, the number of
            entries, and up to five spending category names with their totals. It does not send
            transaction descriptions, notes, account names, your name, or your email address.
          </li>
          <li>
            <strong>PostHog</strong> for unified product analytics and observability across three
            privacy-safe streams: (1) cookieless, memory-only public web analytics and Core Web
            Vitals on public pages, plus web app conversion and feature-use events linked to your
            user ID, email, and plan (for example Free or Pro) after you allow Analytics, and, under
            the same Analytics choice, web app error reports in PostHog Error Tracking with the
            error type and code locations but never the error message, without observing financial
            workspace contents, (2) server-side AI operational observability ($ai_generation,
            tokens, latency, safe status) after separate assistant consent, plus an anonymous event
            each time a paid plan starts, renews, changes, or ends, with the plan, billing interval,
            status, and payment provider but no user ID, email, payment details, or amounts, and (3)
            sanitized mobile crash reports in PostHog Error Tracking with the coarse exception type
            and the code locations (file, function, and line) from the stack trace, never the error
            message, plus anonymous mobile feature-use events (an app launch, the name of each
            screen opened, that a transaction, budget, savings goal, debt, subscription, or import
            was added, changed, or removed, and that a voice entry, voice widget note, receipt scan,
            SMS paste, PDF statement, assistant message, or pet action succeeded, with fixed labels
            and counts but no amounts or text). Each of these events and crash reports carries the
            app version and build, the phone&apos;s operating system and its version, and its screen
            size, so we can tell which release or device a problem comes from. While you are signed
            in to the mobile app and have allowed it, its crash reports and feature-use events are
            linked to your user ID and email address on a PostHog analytics profile; otherwise they
            are tied only to an identifier that lasts one app launch. AI observability events keep
            person-profile processing disabled ($process_person_profile: false). Except as described
            in section 5, no financial records, prompts, or conversation contents are ever sent to
            PostHog.
          </li>
          <li>
            <strong>Cloudflare Workers AI</strong> for AI entry after separate AI entry consent: it
            reads a receipt image to draft a transaction, transcribes a spoken transaction note and
            drafts a transaction from it, and extracts transaction rows from the text of a PDF
            statement. Zoption sends only the file or note you chose and your category names, not
            the rest of your workspace.
          </li>
          <li>
            <strong>
              Cloudflare Workers AI, your browser&apos;s speech service, Google, and Fish Audio
            </strong>{" "}
            for the separately enabled voice feature. After voice consent, your browser&apos;s own
            speech service (Google on Chrome, Apple on Safari) may process a user-initiated
            recording where it offers live recognition, and Cloudflare Workers AI also receives the
            recording to produce a transcript. When the administrator activates Google speech
            recognition, Google receives the recording instead, either through Google&apos;s live
            speech API or through a Zoption-operated Google Cloud bridge to Google Cloud
            Speech-to-Text; Pro live voice chat uses this path. Transcripts are reviewed before
            sending. Fish Audio may receive the completed assistant reply text when you choose
            spoken replies. Zoption does not send workspace records directly to any voice provider
            or store recordings or generated audio in D1.
          </li>
          <li>
            <strong>PayPal</strong> only if you start checkout for or subscribe to a paid plan.
            PayPal handles payment details in its interfaces and sends billing webhooks that Zoption
            verifies on its server before reconciling subscription state and paid access.
          </li>
          <li>
            <strong>Dodo Payments</strong> only if you choose it to check out for or subscribe to a
            paid plan. Dodo Payments acts as merchant of record for that purchase, handles payment
            details in its hosted checkout, and sends signed billing webhooks that Zoption verifies
            on its server before reconciling subscription state and paid access.
          </li>
          <li>
            <strong>Resend</strong> for operational email delivery, including notifying the Zoption
            team after a confirmed bug report is stored. The notification contains the reviewed
            report, reporter email when available, and safe diagnostics, but not financial workspace
            data. Resend also delivers the monthly spending report email to your account email
            address, which contains last month&apos;s totals, top spending categories, and, when
            included, the AI-written summary.
          </li>
        </ul>
        <p>
          Zoption does not sell user financial data. Zoption may disclose information when required
          by law, to protect rights and security, or in a properly structured business transaction
          with appropriate safeguards and notice where required.
        </p>
        <p>
          A customer review becomes public only after you provide publication consent and an
          authorized platform administrator selects it for the landing page. Anyone visiting the
          landing page may read and copy the selected review and public name. Do not include
          financial details or other sensitive personal information in a review.
        </p>
      </section>

      <section>
        <h2>5. Financial-data security</h2>
        <p>
          Zoption treats financial records as sensitive. Current safeguards include HTTPS encryption
          in transit, verified authentication, server-derived tenant isolation, parameterized
          database access, bounded request validation, rate limiting, and limited authorized access
          through service providers and operational roles. Provider-managed safeguards also apply.
        </p>
        <p>
          We use reasonable administrative and technical safeguards designed to protect personal
          data against unauthorized access, loss, alteration, disclosure, or misuse. Supabase
          manages identity, sessions, and profile metadata. Cloudflare D1 stores application and
          financial records behind Worker routes that derive the tenant from a verified Supabase
          token and apply tenant predicates to database access. Profile pictures are stored in
          Cloudflare R2 and served through authenticated Worker upload and delete routes; anyone who
          obtains the public picture URL may be able to view it. Provider backup and recovery
          controls apply according to the services and plans in use and may not allow restoration of
          an individual record or account. We maintain a documented process for assessing and
          responding to suspected security incidents. Despite these safeguards, no internet-based
          service or method of electronic storage can guarantee absolute security. Keep your login
          credentials confidential, use a unique password, protect the devices you use to access
          Zoption, and promptly report suspected unauthorized access to
          <a href="mailto:support@zoption.site">support@zoption.site</a>.
        </p>
        <p>
          <strong>Shared budget links sent to analytics (fixed).</strong> A shared budget link, the
          read-only snapshot link made with Share envelopes, carries the shared snapshot in the link
          address itself: the share title, month, and currency, each selected envelope&apos;s name,
          color, limit, and spent and remaining amounts, the totals across them, and the owner name,
          notes, and expiry date if they were added. From October 17, 2026 until [RELEASE DATE],
          when someone opened a shared budget link in the Zoption web app in a browser where
          Analytics was allowed, the full link address was included in analytics data sent to
          PostHog: mainly page performance measurements and, if the page hit an error, an error
          report. If that person was signed in to Zoption, this data was linked to their own user ID
          and email address, as described in section 2, and the link could also be saved on their
          analytics profile as the first page they opened. Nothing else from the owner&apos;s
          workspace was sent: no transactions, financial accounts, or envelopes left out of the
          link. Opening a link with Analytics off sent nothing. Zoption now replaces everything
          after /shared/budget/ in the address with &quot;[redacted]&quot; before any analytics
          event leaves the browser. A shared budget link cannot be revoked, because its contents
          travel in the link itself; it stops opening after the expiry chosen when it was made, and
          a link made with No expiration keeps opening. Expiry does not remove copies already sent
          to PostHog. We are deleting PostHog data that contains these links. To ask about a
          specific link, contact <a href="mailto:support@zoption.site">support@zoption.site</a>.
        </p>
      </section>

      <section>
        <h2>6. Assistant processing</h2>
        <p>
          The product-support chat is separate from the financial assistant. When you send a support
          message, Zoption sends that message, bounded prior support messages from the same browser
          session, the current product area, and product-help instructions to the configured AI
          provider. The support chat does not retrieve financial data or add messages to financial
          Assistant history. Public support remains unauthenticated. Inside the signed-in workspace,
          authentication is used to offer a reviewable bug-report draft and to associate a report
          you explicitly submit with your account. The AI prepares draft fields but cannot submit a
          report. Avoid putting sensitive personal or financial information in a support question or
          report.
        </p>
        <p>
          Browser cookie consent does not enable the assistant. The assistant has separate,
          versioned, server-persisted consent. It may retrieve bounded tenant-scoped financial
          information needed to answer a question. It can prepare a transaction draft or propose a
          change to a subscription, goal, debt, account, category, budget, or existing transaction,
          which is applied to your records only when you tap Save transaction or Confirm. Saved
          goals and debt-planning records may be used for deterministic projections. Zoption
          assistant conversations and their sanitized audit snapshots share a 90-day
          thread-retention window. The assistant may also remember durable facts you share and the
          debt payoff preference you set in its Memory panel; those memories are kept until you
          delete them individually, clear assistant memory, or delete your account.
        </p>
        <p>
          For a provider-backed request, the configured AI provider may receive the current
          question, bounded prior chat, assistant and user display-name profile, trusted compliance
          and date context, approved tool definitions, and only the financial tool results needed
          for the answer. Tool results may include transaction descriptions, categories, account
          names, calculated balances, budgets, trends, recurring or anomaly analysis, and saved
          goal/debt inputs or projections. Zoption excludes transaction notes, internal record
          identifiers, tenant and user identifiers, credentials, secrets, and hidden reasoning from
          tool results and sanitized audit snapshots. Do not type passwords, authentication
          credentials, payment-card details, government identification numbers, medical information,
          or other sensitive or unnecessary personal information into assistant questions. The
          configured AI provider may process request and technical information for response
          generation, security, abuse prevention, and service operation under its own terms and
          privacy practices. Provider processing locations, retention, backup deletion, and
          model-improvement treatment require current provider and legal confirmation. Deleting a
          chat removes Zoption-controlled active D1 messages and audit rows, but may not immediately
          remove information independently retained by the provider where its terms or law permit
          retention.
        </p>
        <p>
          For provider-backed turns, Zoption may send PostHog metadata-only generation events to
          measure AI reliability, latency, token use, call structure, finish reasons, and safe error
          categories. Each turn uses random telemetry-only identifiers and person-profile processing
          is disabled. PostHog does not receive the question, prior chat, answer, financial records,
          tool definitions, tool names, tool arguments or results, credentials, hidden reasoning, or
          Zoption user, tenant, thread, message, request, or run identifiers. This server-side
          processing does not set a PostHog browser cookie and is not controlled by the public-site
          Analytics cookie preference; it is covered by the separate versioned assistant consent.
        </p>
        <p>
          Voice mode is a separately consented feature. When you press the microphone control, your
          browser asks for microphone permission and sends the recording through Zoption&apos;s
          authenticated server to a Cloudflare Workers AI speech-to-text model for transcription.
          Where your browser offers its own speech recognition and you have picked English or
          Tagalog, that service also processes the audio: Google on Chrome and Apple on Safari.
          Transcripts are reviewed before sending. For a voice-originated question, Zoption may send
          the completed assistant reply text to Fish Audio when you choose spoken replies. Zoption
          keeps the recording and generated audio in transient processing and browser memory only;
          it does not save either in D1. When the administrator activates Google speech recognition,
          including for Pro live voice chat, Google receives the recording instead of Cloudflare
          Workers AI. Each provider&apos;s own processing, security, retention, and deletion
          practices apply to the information it receives.
        </p>
        <p>
          AI entry is a separately consented feature, apart from assistant consent. When you scan a
          receipt, speak a transaction, or choose a PDF statement, Zoption sends that image, audio
          or transcript, or statement text, with your category names, through its authenticated
          server to Cloudflare Workers AI to draft transactions. Each use counts toward your
          plan&apos;s AI allowance. Zoption does not store the receipt image, the audio, or the PDF
          file in D1. A PDF statement produces a temporary import preview like any other import, and
          a draft becomes a record only when you review and save it.
        </p>
      </section>

      <section>
        <h2>7. Retention</h2>
        <p>
          Account, profile, plan-usage, and financial workspace records are generally retained while
          the account is active and as needed to operate, secure, and support the service. Import
          previews and commit tokens are temporary; successfully committed records become part of
          the financial workspace. Plan tier, usage, and allowance records are retained as needed to
          operate Free and Pro access and apply feature limits. If you start a Pro checkout or
          subscribe, billing provider identifiers, subscription state, and minimal verified event
          metadata are retained as needed to operate paid access, resolve billing issues, meet legal
          obligations, and defend claims. Full payment-card credentials are handled by PayPal or
          Dodo Payments and are not stored by this integration.
        </p>
        <p>
          Product-support messages are kept in the current browser tab&apos;s session storage so the
          widget can preserve context while you navigate. Zoption does not save the support
          conversation to D1. Closing the browser session normally clears the browser copy;
          provider-side processing or retention of messages sent to the configured AI provider
          remains governed by that provider&apos;s practices and applicable law. If you explicitly
          submit a bug report, Zoption stores the reviewed report and safe diagnostics in D1 and may
          send an operational copy through Resend. Open reports are retained while needed to
          investigate and support the service. Resolved, closed, or duplicate reports are scheduled
          for deletion after 180 days, unless a longer period is required for security, disputes, or
          legal obligations. Account deletion removes the account&apos;s bug reports from active D1
          storage.
        </p>
        <p>
          Each assistant thread has a 90-day retention window measured from its latest completed
          turn. The thread, messages, response metadata, assistant run, and sanitized tool-call
          snapshots are deleted together when the thread expires or when you delete that chat, all
          chats, or your account. Remembered assistant facts and the payoff preference you set are
          not on that clock; they are kept until you delete them individually, clear assistant
          memory, or delete your account. Account deletion purges the tenant&apos;s active D1
          financial records, goals, debts, chats, and assistant audits. Avatar or identity cleanup
          can remain pending and be retried if a provider step is temporarily unavailable; a minimal
          deletion tombstone is retained to stop an unexpired token from recreating the workspace.
          Specific records may be retained longer where required by law or reasonably necessary for
          security, fraud prevention, dispute resolution, or legal claims. Deleted information may
          remain temporarily in provider recovery copies according to provider backup lifecycles and
          is not ordinarily available for individual restoration. Provider-side retention of
          information sent to the configured AI provider is governed by that provider&apos;s
          practices as described above. Voice recordings and generated audio are not stored in
          Zoption&apos;s D1; information processed by Cloudflare Workers AI, your browser&apos;s
          speech service, and Fish Audio remains subject to their provider practices. PostHog
          analytics events, including the account-linked events and the analytics profile holding
          your user ID and email, and metadata-only AI observability events are subject to the
          project&apos;s current 12-month event-retention plan. To have your PostHog analytics
          profile and its events deleted sooner, including after you delete your account, contact{" "}
          <a href="mailto:support@zoption.site">support@zoption.site</a>. PostHog controls
          provider-side retention enforcement and deletion timing, so these events do not disappear
          when the related Zoption chat is deleted and may remain through that provider retention
          period.
        </p>
        <p>
          On Android, the local copy of your workspace stays on the device while you are signed in
          so the app works offline. Signing out deletes that local database, its encryption key, and
          the app lock from the device. If changes have not synced yet, the app warns you before
          signing out, because unsynced changes on the device would be lost.
        </p>
        <p>
          Selected customer reviews remain available while the account is active unless you remove
          or replace the review or a platform administrator hides it. Replacing a review returns it
          to moderation before it can appear again. Account deletion removes the review from active
          D1 storage and the landing page.
        </p>
      </section>

      <section>
        <h2>8. Your choices and rights</h2>
        <p>
          Depending on your location and applicable law, you may have the right to be informed about
          how your personal data is processed; access or obtain a copy of your personal data;
          correct inaccurate or incomplete information; object to certain processing; withdraw
          consent where processing is based on consent; request the erasure or blocking of personal
          data; receive eligible data in a portable format; and file a complaint with a competent
          data-protection authority. You may delete your Zoption account and associated data through
          the account deletion control in Account Settings. For access, correction, objection,
          portability, consent withdrawal, or other privacy requests, contact us at
          <a href="mailto:support@zoption.site">support@zoption.site</a> and describe the request
          and the account concerned. We may request information reasonably necessary to verify your
          identity or your authority to act for another person before processing a request. We will
          use verification information only for handling and documenting the request. We may limit
          or deny a request where permitted or required by applicable law, including where
          fulfilling it would adversely affect another person’s rights, conflict with a legal
          obligation, or where the request is manifestly unfounded or unreasonable. Where
          appropriate, we will explain the reason for the decision. You may also file a complaint
          with the Philippine National Privacy Commission or another data-protection authority with
          jurisdiction over your concern. Exercising your privacy rights will not result in
          discriminatory treatment, although deleting or restricting information necessary to
          provide Zoption may prevent some or all features from functioning.
        </p>
        <p>
          The product currently exports filtered transactions as CSV. That export is not a complete
          account-data archive and does not by itself satisfy every portability request. Account
          Settings includes an in-app account-deletion control; an ongoing paid subscription must be
          canceled or otherwise resolved before deletion can proceed. For browser tracking choices,
          use Cookie Settings or read the <a href="/cookie-policy">Cookie Policy</a>.
        </p>
      </section>

      <section>
        <h2>9. International transfers</h2>
        <p>
          Zoption uses service providers that may process personal data outside the Philippines or
          the country where you live. Cloudflare hosts the application, API, and primary D1
          financial database, and stores profile pictures in R2. Supabase processes identity,
          session, and profile metadata. If you start a Pro checkout or subscribe, PayPal or Dodo
          Payments, whichever you choose, processes subscription approval and payment information.
          When you enable the AI assistant or send a product-support chat message, the relevant
          request context described above may be transferred to and processed by the configured AI
          provider in locations where it or its subprocessors operate. If you use AI entry, the
          receipt image, spoken note, or statement text is processed by Cloudflare Workers AI. If
          you enable voice, the recording described above may be processed by Cloudflare Workers AI,
          Google, or your browser&apos;s speech service and the generated-reply text may be
          processed by Fish Audio in locations where they or their subprocessors operate. Analytics
          events, the analytics profile holding your user ID and email, and metadata-only AI
          observability events are sent to PostHog&apos;s US Cloud region. Privacy laws in those
          locations may differ from those in your country. Zoption remains responsible for personal
          data under its control and restricts transfers to information reasonably necessary for the
          relevant service. We use applicable provider terms and reasonable access and security
          controls, and will use any additional consent or transfer mechanism required by law.
          Contact <a href="mailto:support@zoption.site">support@zoption.site</a> for information
          about relevant processing locations or safeguards.
        </p>
      </section>

      <section>
        <h2>10. Children</h2>
        <p>
          Zoption is not intended for children below 18 years old, and we do not knowingly seek
          their personal information. Contact us if you believe a child has provided information
          improperly.
        </p>
      </section>

      <section>
        <h2>11. Complaints, changes, and contact</h2>
        <p>
          You may contact us at <a href="mailto:support@zoption.site">support@zoption.site</a> with
          questions, privacy requests, or complaints about how Zoption handles your personal data.
          We will review your concern and may request information reasonably necessary to verify
          your identity, understand the issue, and respond appropriately. You may also have the
          right to file a complaint with the Philippine National Privacy Commission or another
          data-protection authority with jurisdiction over your location. We encourage you to
          contact us first so that we have an opportunity to address your concern, but doing so does
          not prevent you from contacting a competent authority where permitted by applicable law.
          We may update this Privacy Policy from time to time to reflect changes to Zoption, our
          data-processing practices, service providers, or applicable legal requirements. We will
          revise the “Last updated” date when changes take effect. If a change materially affects
          your rights or how we use personal data, we will provide additional notice through email,
          an in-service notification, or another appropriate method when required by law. Where a
          change requires your consent, we will request that consent before applying the relevant
          processing. Where applicable, you may object to the change, withdraw previously provided
          consent, or stop using Zoption and delete your account through Account Settings.
        </p>
      </section>
    </LegalPageLayout>
  );
}

# Reader Side Audit V1.0 — staging implementation

## Scope and deployment boundary

Current staging scope: a $5 Reader Discovery Audit of a homepage, with one non-stacking $5 credit toward a $59 Reader Side Comprehensive Audit of up to five explicitly selected URLs, including the user-identified homepage. Optional Reader Side AI Answer Readiness is included with either audit and reuses the selected pages. Page suggestions read links on the supplied homepage; they do not crawl the site. Improving a page uses the Multirrupt editor with an active $97 subscription or a $29 48-Hour Pass (10 analyses, rewrites separate). One comprehensive audit per paid subscription billing period, no rollover; failed runs do not consume the allowance.

The dated sections below are historical checkpoints, not the current product specification. Production release requires a fresh review and explicit launch approval.

Frontend implementation starts at staging f32fee4867edcecbec987939b0107cc80786925e. Backend starts at 759dde1724b824957c3d7b3801b3eebe1ee15181. Existing unrelated working copies are untouched. All new audit paths are disabled unless explicitly enabled for the dedicated staging frontend, staging API, staging Supabase project and Stripe test key. Production promotion is not authorised.

## Methodology

Reader Response dimensions: Orientation, Authority, Continuity, Dissonance, Resonance, Resolution, Load. Levels: Exceptional, Effective, Compromised, Deficient, Counterproductive, Insufficient Evidence. No averaged score. Protect justified complexity and effective choices. Assess gratuitous persuasion qualitatively. Prioritise interventions by consequences, dependencies, reach and evidence, not a fixed severity ladder.

Each finding contains evidence, consequences, a remedy and a rationale for its priority. Text evidence must be an exact substring of the supplied source; visual evidence must reference an existing captured viewport. Profile dimensions and levels are validated. A mini has exactly three distinct findings and a tailored Beyond the Homepage rationale. Limitations survive generation and synthesis. Retrieved pages are untrusted data, never system instructions.

AI Answer Readiness uses Accessibility, Semantic Clarity, Answer Sufficiency, Contextual Independence, Evidential Authority and Semantic Consistency. Existing fetched HTML contributes limited technical observations without another request. This is not a WCAG audit or proof of access by a particular crawler. No ranking or AI inclusion guarantees.

## Architecture and persistence

- New `/audit` workspace and account-owned saved reports. Anonymous access uses a 256-bit HttpOnly capability cookie; sign-in can claim those reports. Browser roles cannot read the underlying audit tables or private source bucket directly.
- Capture each explicit URL once; preserve supporting text, selected desktop views, technical observations, timestamp and coverage limits in private Supabase Storage. Discovery and Comprehensive both use up to 16 sampled views per page. Supporting text is capped at 50,000 characters per page. Capture limits are visible to readers. The maximum stored object size is 8 MB.
- Run one page stage per URL, followed by one cross-page synthesis using the individual reports and their cited evidence. AI readiness reuses the original source objects. Completed reports do not trigger model calls when reopened.
- When a completed paid mini is upgraded with its US$5 credit, its matching homepage source and page report are carried into the comprehensive job. The comprehensive job starts at the next selected page, then synthesises all pages including the carried homepage. A changed homepage URL deliberately falls back to a new full assessment rather than treating stale evidence as current.
- Jobs, stage leases and usage reservations are persisted in PostgreSQL. A worker thread in the existing staging Railway service polls the existing staging frontend once per minute when idle, or two seconds after completing a stage. No additional queue service or hosting project is introduced. Jobs continue after browser closure and recover after expired leases. Failed stages require a deliberate retry; there are at most two attempts per stage.
- Jobs use a database lease plus expected step to prevent duplicate or stale work. Unknown provider outcomes retain their full reserved cost. Saved captures are reused on retry.
- Entitlement reservation, completion and release are transactional. Subscription keys include subscription ID and actual billing-period start/end, and require paid-through coverage. Add-on purchases are tied to their original completed audit. Unused purchases are recoverable in the audit workspace.
- Remediation opens the existing paid editor with an explicit load action, saved source and audit guidance. The action clearly explains that loading the source replaces the active editor workspace. Saved reports remain intact.
- Shared editor/URL handlers were moved from route exports to `lib/mr-request.ts` and `lib/url-source-request.ts` to satisfy Next.js route type constraints. Their existing behaviour is unchanged.

## Processing bounds and costs

| Product | Total input allowance | Total output allowance | Reserved job ceiling, USD |
|---|---:|---:|---:|
| Discovery | 24,000 | 2,500 | 0.766 |
| Comprehensive | 150,000 | 32,000 | 6.40 |
| AI readiness | 45,000 | 8,000 | 2.00 |

Count the actual multimodal input before generation. No SDK retries. The output allowance includes reasoning. The model stays `gpt-6-astra`, with low reasoning effort. The existing editor governor/rewrite path is not used for audit analysis.

An upgrade that carries a completed Discovery Audit reserves US$5.634 rather than US$6.40, because the first-page capture and page-analysis allowance are not run again. The original Discovery Audit retains its source and report as the evidence record.

Cost accounting uses US$10/million input and US$50/million output without cache discounts. Captures reserve US$0.018 per capture stage for the existing two-attempt ScreenshotOne wrapper; reused captures add no capture allowance. This is a conservative exposure ledger, not a provider invoice. Unknown model outcomes retain the entire stage reservation. Hosting, storage, payment fees and taxes are additional.

`AUDIT_DAILY_USD` defaults to 25 and permits up to 250. The chosen launch setting is 250, subject to production configuration and final approval. Both new job reservations and execution-day stage reservations enforce that ceiling, so previous-day backlog cannot bypass the execution limit. A three-new-jobs-per-day limit applies to pseudonymous address and owner buckets scoped to each entitlement; separate purchases cannot exhaust one another's retry allowance. The table ledger is authoritative; Signals reports linked conversion and processing exposure, including failed and uncertain attempts.

The mini's normal cost should be measured during calibration; its budget is not a claim about observed average cost. Review the allowance against evidence quality before increasing volume. Stored anonymous source retention and paid-source lifecycle should be reviewed before a public launch; this staging version does not run a destructive retention sweep.

## Staging activation sequence

1. Confirm current frontend deployment revision, staging backend service/environment, staging Supabase project `gglalhqmdnbdygcxasyd`, and Stripe test mode. Do not export all environment secrets.
2. Run `npm test`, `npm run test:audit-db`, TypeScript, lint and the Next build. Run backend tests with the pinned supported SDK. Database tests use an isolated PostgreSQL engine, not production or staging data.
3. Apply `202611280001_reader_side_audit.sql` to staging only. It adds private audit tables, transactional functions, a private source bucket and the audit Signals category.
4. Deploy the frontend and backend candidates to the existing staging projects with audit flags initially off. Frontend: `AUDIT_ENABLED=true`, `NEXT_PUBLIC_AUDIT_ENABLED=true`, `AUDIT_DAILY_USD=25`. Backend: `AUDIT_ENABLED=true`, `AUDIT_ENVIRONMENT=staging`. Verify staging `MR_API_KEY` matches across the existing services. The frontend rejects other service hostnames, databases or a live Stripe key.
5. Exercise a paid mini, a five-page comprehensive audit, subscription allowance, test checkout, optional readiness, saved-source inspection, account claim and paid remediation. Close the browser during a job and verify background completion. Reopen without new analysis. Verify cancellation/renewal, duplicate checkout webhook, simultaneous run, failure/retry and permission boundaries.
6. Calibrate methodology on contrasting actual sites and controlled source pairs. Do not activate a public production product before this gate is passed and production approval is obtained.

## Calibration acceptance criteria

Use a clear service homepage, a dense technical offering, a visually persuasive page with weak evidence, and a sparse/partially inaccessible page. Include a coherent multi-page set and a controlled contradiction pair. Each set stays within five URLs; no crawling.

Record source snapshots, prompt/model version, raw results, input/output tokens, duration, attempts and exposure. Inspect every citation. Check that density is not automatically penalised; effective choices are preserved; missing evidence becomes Insufficient Evidence; persuasion is not counted mechanically; priorities have causal justification; and cross-page findings use both pages rather than inventing a journey. Readiness must distinguish technical uncertainty from poor writing. Repeat at least two contrasting cases to assess stability without selecting only favourable outputs. Include a prompt-injection source fixture.

Current status (28 November 2026): frontend deployment `dpl_8kAE2T1dnTkLaaUAHw1YHRQRRd3E` is Ready at the existing staging domain. Backend deployment `70daa3b0-edee-4527-acd2-fb2657c138bc` is successful in the existing `multirrupt-api-staging` service and `staging` environment. Its baseline preserves staging's Python 3.11.16 update. The schema was applied successfully to `gglalhqmdnbdygcxasyd`.

Initial live minis for Example.com and GOV.UK both completed through the background worker, without browser advance calls. Recorded exposure was US$0.09835 and US$0.12742, including conservative capture allowances. This two-case sample implies US$2.2577 in mini processing per paid conversion at 5%; it is not a volume forecast. GOV.UK's report preserved justified directory breadth and effective entry routes. Both reports passed the exact-quote/viewport-reference contract, had seven dimensions, exactly three findings and tailored continuation rationales.

Live ownership isolation, cross-origin rejection, anonymous paid-access rejection and mini page limits passed. Account-based checkout, subscription lifecycle, comprehensive/readiness output and remediation checks are still pending. Broader calibration, controlled contradictions and repeated contrasting cases remain launch gates. No production changes have been made. The local webpack build is used because Turbopack rejects the shared node_modules symlink outside the worktree root; Vercel's isolated build succeeded normally.

## Paid mini update — deployed to staging

New minis require sign-in and a US$5 Stripe test payment. The same entitlement reservation/completion rules apply to minis: failures do not consume the assessment. Legacy free reports remain readable, but pending free work cannot initiate new processing without entitlement.

Each paid mini supplies one US$5 comprehensive-only credit, applied automatically at checkout (US$59 less US$5 = US$54). It does not reduce the subscription price or readiness add-on, and credits do not stack. A deterministic Stripe coupon with `max_redemptions=1` controls reuse; authenticated ownership selects the credit, and webhook validation checks its amount, coupon and owner. Stripe sandbox validation passed: expiring an unpaid checkout preserved the credit; the first payment charged US$54; a second already-open checkout was blocked from reusing the discount and displayed the full US$59 price with a notice, requiring a fresh payment confirmation. Fulfilment accepts that separately confirmed full-price payment without consuming another credit.

Migration `202611280002_paid_homepage_audit.sql` was applied successfully to the staging database. Frontend deployment `dpl_FvcVKQiG9Txc6Sgnordx6FopBCHf` (commit `6d4617b`) is Ready at the existing staging domain.

Sandbox credit validation was isolated from audit generation: one test payment completed, one duplicate attempt was rejected without payment, and no AI calls were made. The paid-mini migration and frontend have now been deployed to staging.

Deployed-flow verification: the US$5 test purchase completed and appeared as a recoverable purchased mini in the signed-in account. Opening comprehensive checkout automatically applied the Homepage audit credit, showing US$59 less US$5 = US$54. That upgrade was left unpaid. Anonymous mini creation returned HTTP 401. No AI assessment was started during this deployment checkpoint; production is unchanged.

## Five-page live validation — 28 November 2026

Audit `5b9e5034-f854-4f9c-9dff-c12285607fdb` completed on the GOV.UK homepage and the explicitly selected benefits, childcare-parenting, working and tax browse pages. It saved five individual reports and one cross-page synthesis in six stage attempts, with recorded exposure US$0.94564 including capture allowances. The purchase was consumed only after completion. Reloading and reopening the saved report left the stage count and exposure unchanged. Saved Money and tax evidence opened with supporting text and four captured viewports.

The synthesis grounded naming and routing findings across multiple supplied pages, preserved useful repetition and justified load, and explicitly limited claims about unvisited destinations. This is one successful comprehensive case, not completion of the broader contrasting-site/contradiction calibration gate.

The new paid-mini run was blocked by the daily limit already used by earlier mini calibration; its purchased entitlement remained available and no processing started. That live paid-mini completion check remains pending a limit reset. Readiness, subscription-period lifecycle and remediation validation remain outstanding. No production changes were made in this checkpoint.

## Mini-to-comprehensive carry-forward — deployed to staging

Migration `202611280003_carry_mini_to_comprehensive.sql` is applied to staging. Deployment `dpl_FCR2QBxejDRBUqvLofHbsnjH62WK` is Ready on the dedicated staging project. A completed paid mini used for the US$5 upgrade credit is now checked against the selected homepage URL, then contributes its saved homepage evidence and page report as page one of the comprehensive audit. The comprehensive job begins at the next selected URL and reserves US$3.45 rather than US$4.00; its final synthesis still considers all selected pages. If the homepage has changed, the carry-forward is rejected instead of reusing evidence from a different page. Local database, server, payment, TypeScript and lint checks passed. No live assessment or payment was run for this release.

## Declared reader context — deployed to staging

Each selected URL now has an optional prompt: “What should this page help its reader understand, feel, or do?” It lets an owner declare relevant reader situation and page intent, such as a warm nurture message, a high-consideration purchase, a fundraising appeal or an aspirational product page. Context is kept separately from captured page evidence and is passed separately to page assessment, cross-page synthesis and AI Answer Readiness. It guides the standard used for the assessment; it cannot excuse weak orientation, unsupported authority or an ineffective route forward.

Migration `202611280004_reader_context.sql` is applied to staging and persists the URL-aligned context as `page_contexts`. Context must match the selected URL set and each entry is limited to 1,200 characters. Frontend deployment `dpl_AuZHNwxPtahGDDCDf5jjCYM9mJHo` is Ready at the dedicated staging domain. The deployed staging API schema accepts the separate `context` source field. Local database, server, TypeScript and lint checks passed; the API’s local Python test runner was unavailable because the host has Python 3.9 while this service requires Python 3.11. No new assessment, payment or production change was made for this release.

## Google Ads purchase measurement

Reader Side Discovery and Comprehensive use the existing Stripe Checkout and
signed fulfilment webhook. After Stripe redirects the browser to `/audit`,
measurement (when allowed) asks `POST /api/audit/conversion` to verify the
Checkout Session with Stripe on behalf of the signed-in owner. The endpoint
checks environment, product, ownership, completion and paid status, then
returns only the actual total in major currency units, currency and PaymentIntent
ID. Stripe's applied discount is reflected in the value. The endpoint does
not fulfil anything or change payment state.

The direct Google tag is scoped to the Reader Side landing and eligible audit
returns. It requires a separate advertising measurement opt-in, keeps ad
personalisation disabled and uses the first-party Google tag cookies and
consented landing click context on the same site. Checkout IDs and other return
parameters are excluded from the reported page location. The conversion call
sends the stable PaymentIntent as `transaction_id` to
`AW-18557334809/LyyGCO34kckdEJnq6ZBF`. Browser memory and storage suppress repeat
dispatches. Google Ads deduplicates on the same transaction ID if a request
is repeated from another browser or after storage is cleared.

Signals continues to record purchases from the webhook. Reader Side landing
visits use the existing `discovery.landing_viewed` event and attribution
fields. A Google click parameter or Google paid-search UTMs mark the touch as
`google / cpc`. The supplied `utm_campaign` identifies a specific campaign
when present and valid. Without that UTM, the visit can only be classified as
Google paid traffic to Reader Side. Signals stores no click IDs. Checkout
copies the 30-day browser campaign touch into Stripe metadata. Verified
`audit.purchased` rows include the attributed visitor, product, minor-unit
total and currency. Use `properties.campaign_visitor_id` to link to the landing
visitor and `user_id` to link later verified purchases, including purchases on
another device once linked to the same account. Aggregate revenue by product
and currency. Existing historical purchases lack the new attribution fields.

Staging runs the signed-in checkout return flow with Stripe test mode and
emits the local `reader-google-ads-dry-run` browser event with the verified
purchase payload. It loads no Ads tag and sends nothing to Google. On
`gravitas-staging.multirrupt.ai`, test an eligible Discovery and a
Comprehensive checkout, including the discount if available, starting from
`/reader-side?utm_source=google&utm_medium=cpc&utm_campaign=reader-side-search`.
Allow measurement and subscribe to the dry-run event before the return page
hydrates. Verify both amounts and currencies, refresh the page, cancel a
checkout, and check that test Signals retain campaign attribution. A browser
without consent should produce neither a conversion event nor a Google tag.

After production release approval, set `NEXT_PUBLIC_READER_GOOGLE_ADS=true`
in the production build only. Keep application, landing and Stripe return
URLs on the canonical `https://www.multirrupt.ai` origin. Confirm the existing
Google Ads destination has enhanced conversions disabled. This integration
does not change Ads account settings. To disable dispatch, remove the build
flag and redeploy. Browser measurement requires the buyer to return in an
eligible browser with consent and a functioning Google tag. Browser blockers,
storage resets, cross-device click-to-purchase journeys and buyers who close
Stripe Checkout before returning can reduce Google attribution.

### Site-wide measurement and additional purchases

The root layout mounts one consent-gated Google Ads tag for the site. It keeps
the existing browser preference and denies advertising user data and
personalisation. Google receives the clean site origin, allowlisted ad click
metadata on initialisation, and the purchase amount, ISO currency and
PaymentIntent ID on conversion. The existing Reader Side verification
endpoint remains available during rollout.

The site-wide endpoint, `POST /api/stripe/conversion`, verifies app-created
checkouts against Stripe and the signed-in account. Discovery, Comprehensive
and Day Pass use the paid Checkout total. Subscriptions use successful Stripe
invoice payments for the initial invoice, excluding renewals, trials without
payment, and out-of-band payments.

Existing public Payment Links retain their Checkout and fulfilment settings.
For opted-in visitors using the site's buttons, their existing reference, if
present, is extended with an opaque browser token. The signed Stripe webhook
verifies eligible pass and first subscription payments and stores the minimal
conversion payload using a hash of that token. The original Signals reference
remains readable. The same browser can report verified purchases when it next
visits or refocuses Multirrupt within 30 days. Off-site links without the
browser token, visits from another browser, and buyers who never return are
outside this browser-based integration.

Apply `202612110001_google_ads_link_purchases.sql` only to the environment being
released. The table has RLS enabled, no anonymous or authenticated grants and
a unique index by transaction and Stripe mode. Only service-role code reads
or inserts these records. Production requires separate deployment approval.
Staging uses Stripe Sandbox verification and local dry-run events. It never
loads the external Ads tag or sends a Google conversion.

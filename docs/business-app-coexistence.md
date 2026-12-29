# WhatsApp Business App Coexistence

This is a draft integration for an eligible Meta Solution Partner or Tech Provider.
It is disabled by default. A successful Cloud API test with a test number cannot prove Business App eligibility.
Do not use an active customer number for a rehearsal.

## Validate without Meta

1. Run `node --experimental-strip-types --test scripts/coexistence-checks.mjs` on Node 22.12+.
   This uses synthetic data, a mocked Graph API, the real signature and encryption helpers and a simulated interrupted import.
2. Run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` with the dummy environment in the CI workflow.
3. On an isolated database with migrations through 076, run
   `psql -v ON_ERROR_STOP=1 -f supabase/ci/coexistence-checks.sql`.
   The transaction uses a fictional owner, verifies account isolation and replay behaviour, then rolls back.
4. Exercise 1,205 synthetic messages across 20 threads under the service role with
   `psql -v ON_ERROR_STOP=1 -f supabase/ci/coexistence-volume.sql`.
5. Confirm there are no sessions, pending deliveries or imported contacts from the test.
   A locked setup must make no calls to Meta, and ordinary Cloud API configurations must keep working.

## Before any authorized live pilot

Use a separate, empty WhatsApp configuration in the intended account. The setup RPC rejects an existing connection.
Do not delete a prior configuration or use the standard Cloud API registration form to make room.
Preserve a phone backup. Check consent, data retention, API pricing and provider fees independently.
Verify the provider's Embedded Signup configuration, HTTPS domain, webhook and access scopes.
Record informed authorization for the selected number and data before starting the Meta flow.

The following values are server-only. Never put secrets in source, logs or browser storage.

- `COEX_ACCOUNT_ID` scopes the owner-only setup to one CRM account. It also blocks standard credential replacement and reset via the configuration route.
- `COEX_EXPECTED_DIGITS` contains the expected international number in digits only.
- `COEX_APP_ID` and `COEX_CONFIG_ID` identify the Meta app and Embedded Signup configuration.
- `COEX_VERIFY_TOKEN` must be a high-entropy webhook challenge token. Use a single matching `META_APP_SECRET`, the normal encryption and database secrets, and a supported `META_API_VERSION`.
- `COEX_ENABLED=true` permits the verification handshake. Confirm the app subscribes to
  `messages`, `history`, `smb_app_state_sync` and `smb_message_echoes` before setting
  `COEX_WEBHOOK_FIELDS_CONFIRMED=true`. The latter is an operator attestation.

The owner can then check availability in WhatsApp settings. Use the Business App entry point.
Check the number inside Meta before accepting. The server can check the number and Cloud API status only after Meta completes signup.
The setup path never invokes phone registration. Subscribe the account, then request contact sync once and optionally request consented history once within 24 hours of onboarding.
A refresh reports accepted requests, skipped records, queued deliveries and history progress.
A request marked “check” may already have reached Meta. Review with the provider before taking further action.
Resume only stored deliveries. This does not re-request history. Do not automatically offboard or re-enroll.

## Boundaries

- History covers up to 180 days of individual chats. Groups are excluded. Only recent media can receive follow-up asset IDs (up to 14 days).
  Media uses the existing authenticated proxy, not permanent archival. Unknown formats are represented by text labels.
- Business App messages appear as outbound agent messages without an assigned sender. Imported history does not trigger replies, flows, unread increments or reopening.
  Contact removals are recorded without deleting CRM contacts. Conflicting identities are skipped.
- Incoming deliveries are signed, account-scoped and encrypted before acknowledgement.
  The standard route has a 4 MiB limit. Very large payloads need infrastructure validation.
  Pending work is resumed on another delivery or manually. The service discards the encrypted payload after processing.
- Setting the onboarding flag off stops new setup. It does not unlink Meta or stop already-enrolled webhook processing.
  Automatic offboarding, phone edits and revocations, durable media backup, provider-specific permissions and live-device behaviour require a separate review before production.

[Meta Business App onboarding and payloads](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users/)

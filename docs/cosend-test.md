# Cosend test integration

Under Settings → WhatsApp, the account owner can run a simulation. No account,
network connection to a provider or database migration is required for the simulation.
The six preview rows are fictional. The send transport is supplied by the fixture.
There is no send operation in the HTTP interface.

Run the standalone tests with Node 22.12+:

    node --experimental-strip-types --test scripts/cosend-checks.mjs scripts/coexistence-checks.mjs

The standard Vitest suite includes the owner and callback route checks.

## Optional isolated provider check

Use only a provider-confirmed fictional test connection. Stop if onboarding
requires an active phone, authorization for a real WABA, billing or a payment
method. Do not use the Meta setup wizard, import or subscribe operations for
Cosend. Cosend handles the subscription and one-time import.

1. Apply migration 078 to the isolated test database. The CRM account needs
   its existing WhatsApp settings row as a parent for diagnostics. Its tokens
   and phone ID are never used by this integration. The service-only table
   contains counts and keyed fingerprints. Provider deliveries are deduplicated
   per account and connection by normalized batch. Text is discarded.
2. Set server-only COSEND_TEST_ACCOUNT_ID to the CRM account UUID,
   COSEND_TEST_PHONE_ID and COSEND_TEST_WABA_ID to the test asset IDs,
   COSEND_TEST_KEY to a scoped csk_test_ connection key, and
   COSEND_TEST_RELAY_SECRET to the Stored mode relay secret. Use a supported
   META_API_VERSION. Set COSEND_TEST_ENABLED=true last. Leave the existing
   Meta credentials, callback, phone and session intact.
3. Use the Stored mode number override at /api/whatsapp/cosend/webhook on the
   HTTPS test site. Only the signed Meta-envelope relay is supported. Direct
   mode and the separate Cosend REST event format are incompatible.
4. Run the simulation, then Check test connection. The read-only probe checks
   the number ID on the Runtime API. A signed fictional callback should update
   the latest receipt counts. A successful probe alone cannot verify delivery.
   Disable COSEND_TEST_ENABLED when finished.

No inbox writes, live keys, agent replies, customer automation, media downloads
or real-number onboarding are supported by this test path. Validate the provider
and obtain separate approval before designing any live workflow.

[Cosend developer documentation](https://cosend.app/docs)

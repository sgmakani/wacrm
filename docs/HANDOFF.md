# WACRM handoff · 29 December 2026

**Paused at the owner's request.** Resume only on a new instruction. This is a public, sanitized project record. No credentials, customer data, personal identifiers or private correspondence belong here.

## Where to resume

- Work is in [draft PR #1](https://github.com/sgmakani/wacrm/pull/1) on `feat/business-app-coexistence`. The last deployed code is [99ec525](https://github.com/sgmakani/wacrm/commit/99ec5252040441aae5a06b61bddd6db01bc4a24f). This handoff is documentation only.
- At pause, the isolated Netlify Free site served that revision. Automatic builds were stopped and the configured deployment branch was restored to `main`. A build from main would lose the draft features. The test database is on Supabase Free with migrations through 078.
- The objective is one existing WhatsApp Business number shared by exactly two people with individual WACRM logins, continued phone use, existing chats and contacts preserved, and zero expenditure. No wider team rollout. No guaranteed free 24/7 service has been established.
- Only the owner has access. The second person's Agent invitation is **on hold until the free setup is confirmed**. No outstanding invitations at the last check. Neither the business number nor a personal number was connected.

## What was verified

| Area | Result at pause | Remaining limit |
| --- | --- | --- |
| Original WACRM | Shared inbox, role-based membership and agent replies are built in. Self-hosted WACRM has no per-seat licence fee. | Standard setup assumes a Cloud API number. Upstream does not support the phone coexistence workflow. |
| Meta | Unpublished developer app and test-number messaging exercised. Meta delivered samples for messages, history, contact sync and phone-sent messages. | Temporary test credentials can expire. Sample callbacks cannot prove live sync or number eligibility. No business verification submitted. |
| Coexistence draft | Fictional history, contacts, message echoes, deduplication, import retries and isolation tested, including 1,205 messages over 20 threads. | Live setup locked. Existing Meta test configuration must stay intact. |
| Cosend Free | Empty workspace. Two actual signed dashboard pings returned HTTP 200. Owner simulation passed twice in Settings → WhatsApp → Cosend test. | No connected number, number-specific key or live relay. The ping route accepts only pings. Usage alerts were the only selected event because an event was required. |
| Sales access | Rolled-back database rehearsal verified Agent replies and deals, Viewer read-only access, and cross-account isolation. | Agents can see the shared inbox and have broader operational rights. Assignment does not hide other chats. Standard invitation links can be forwarded. |
| Checks | 2,051 GitHub tests, build, clean migration checks and 42 standalone checks passed on the deployed code. | No real device pair, production inbox delivery or cost controls verified. |

## Decisions and unresolved questions

The CRM seat cost and phone coexistence are separate issues. Direct Meta Cloud API is sufficient for a shared API-only inbox. Keeping the same number active on the phone requires eligible Coexistence onboarding. Do not use the standard registration form to try this on an active number.

Cosend support confirmed that the free dashboard ping works without a number. They do not provide a fictional WhatsApp number for a full Runtime API trial. At the time, Free listed one person and 1,000 sent messages per month. A follow-up was sent asking whether two separate WACRM users may reply using one Cosend integration and whether billable traffic can be blocked without a payment method. **No confirmation recorded.** Check the existing private support thread before contacting them again.

Ordinary API service replies inside the 24-hour customer service window can be free. Provider allowances do not cover every Meta charge. The proposed model would block paid templates, broadcasts, automated sends and out-of-window API follow-ups, with manual phone follow-up where allowed. Those safeguards are still to be implemented and verified.

A linked WhatsApp Business device plus manual CRM tracking was discussed as a fallback. It would lack automatic chat sync and was not approved or activated.

## Resume checklist

1. Recheck the support reply, current pricing, hosting limits and Meta eligibility. If there is no confirmed zero-spend path, report the options and pause before connecting anything.
2. Check the deployed revision, test token status and database state without exposing secrets. Review [Coexistence](business-app-coexistence.md), [Cosend tests](cosend-test.md) and [sales rehearsal](sales-test.md). Re-run synthetic checks in isolation.
3. If the provider route is accepted, build the missing inbox delivery and reply path with account binding, replay protection and enforced zero-spend checks across all send paths. The current adapter only simulates sending, probes a test ID and records diagnostic counts. Cosend manages its own subscription and initial history import.
4. Restrict access to the two verified identities, including invitation redemption. Review Agent permissions and test forwarding and unauthorized access. Wait for owner confirmation before inviting the second person.
5. Obtain explicit approval before a two-device pilot. Prefer a dedicated empty WhatsApp Business test number. Skipping history does not prevent new personal messages reaching the provider. Start with imports off. Verify both directions, phone echoes, duplicate prevention, privacy and cost controls before discussing a live rollout.
6. Review backups, recovery and service availability. Never merge, deploy, spend, publish the Meta app, submit verification, change ownership, replace credentials, register or migrate a number, or import chats under this handoff alone.

## Reference links

- [Upstream WACRM](https://github.com/ArnasDon/wacrm) and [maintainer's Coexistence response](https://github.com/ArnasDon/wacrm/issues/424#issuecomment-5263044524)
- [Upstream setup](https://fabulacrm.tech/docs/whatsapp-setup) and [shared inbox guide](https://fabulacrm.tech/whatsapp-shared-inbox)
- [Meta onboarding](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users/) and [WhatsApp pricing](https://business.whatsapp.com/products/platform-pricing)
- [Cosend pricing](https://cosend.app/pricing), [webhook formats](https://cosend.app/webhooks) and [Coexistence](https://cosend.app/coexistence)

# Sales pilot rehearsal

Use an isolated test account only. Run supabase/ci/sales-rehearsal.sql with
ON_ERROR_STOP on a migrated test database. It creates temporary owner, agent,
viewer and unrelated accounts and rolls the whole transaction back.

| Role | Pilot boundaries |
| --- | --- |
| Owner | Keep ownership, integration keys and setup with the operator. |
| Admin | Can change settings and membership. Do not use for sales staff. |
| Agent | Shared conversations, replies and deals. The role can also access broader operations such as broadcasts. |
| Viewer | Shared read access. No chat replies or deal edits. |

Assignment is not privacy isolation. Before inviting anyone, decide whether
all agents may read the shared inbox and use bulk actions. Require individual
accounts and review data visibility before adding a real number. Keep personal
chats out of this shared workspace.

## Dashboard ping

Use a separate workspace endpoint at /api/whatsapp/cosend/webhook/ping and
store its signing secret in COSEND_PING_SECRET on the server. Only a current
signed ping is accepted. The route stores no body and never sends a message.
It is independent of the WhatsApp relay, which remains disabled by default.
For future trials use a dedicated empty test account and two consenting devices.
Leave history and contact imports off. Check provider charges before any sends.

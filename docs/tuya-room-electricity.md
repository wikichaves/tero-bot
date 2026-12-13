# Tuya places and electricity prototype

## Deployment prerequisites (not applied by this change)

- Install the lockfile dependencies, run `npm run lint` and `npx tsc --noEmit`.
- Run `node --test tests/energy/electricity.test.mjs` (Node 24).
- Review/apply the `Tuya room property mapping` and `Breaker observations` sections in `supabase/schema.sql` before deploying code. No migration file is needed.
- Verify the Ops Telegram credentials and registered admin/gestor recipients.
- Do not describe this as deployed until the schema, UI, cron and Telegram flow are verified.

## Mapping

In `/admin/tuya`, select a destination for each Smart Life place and save the complete home. Home and room IDs, not names, identify mappings. A common area such as Recepción is a separate property with `is_rental=false`; create it in the existing property UI before selecting it.

The transaction disables legacy whole-home inheritance, preserves device record IDs, and updates inherited device assignments. New unknown/unmapped devices are not assigned. It refuses to leave an already assigned device without a destination, rather than silently attributing it to the old house or deleting its historical data. Map that device's room or explicitly assign that device first.

Existing assignments become inheritable when the room mapping is explicitly saved. Individual and bulk assignments made with this version set `assignment_manual=true`; future room syncs preserve those overrides. Moving a device to another property also reattributes its historical readings and clears its primary flag and old floor-plan room. Confirm this is intended before saving. There is no historical effective-date mapping in this prototype.

The legacy home selector is hidden for configured homes. Daily sync reapplies saved place mappings, including newly discovered devices. Newly discovered places default to unmapped; a conflicting existing assignment fails closed. Deleted room mappings disappear on the next successful sync. No switch/relay commands are sent.

## Electricity command

`/electricidad` or `/electricidad Casa Bosque 1` in the Ops bot reports rolling last-24-hour snapshots. Access is limited to admin/gestor. A property uses its primary breaker, or its sole breaker if there is only one. Multiple nonprimary breakers are ambiguous and are never summed. Calibration is applied once. Coverage, stale data, missing readings and counter resets are explicit; no extrapolation or invented zero consumption.

## Notifications

The existing authenticated 10-minute power-outage cron retains the existing fault-log/rule evaluator. The additional observer checks assigned breakers and sends Ops Telegram notices for offline, relay-open and generic fault states, with separate recovery wording. It does not equate offline with outage, relay-open with a confirmed trip, or relay-closed with restored mains voltage. Device firmware fault bitmaps must be verified for each of the four new breakers before claiming a specific trip cause.

Observation/delivery checkpoints survive restarts, a two-minute per-device lease avoids concurrent polling, and successful recipient deliveries are checkpointed independently. Delivery is at-least-once: a crash after send but before checkpoint can duplicate a notification. A healthy initial baseline is silent; an initially abnormal state is reported. Unknown telemetry is a monitoring failure, not a recovery. No recipients/token is an operational failure, not a successful silent run.

Polling can miss events shorter than ten minutes. Existing fault-log outage rules are still required for historical outage detection; this change does not create or validate those rules or assume every firmware uses the existing fault bitmap. Exercise each real breaker safely and confirm the physical house it supplies before relying on alerts.

## Remaining verification

- Database transaction rollback, RLS/service-only RPC, inheritance and manual overrides.
- Live UI save/refresh and Telegram report with authorized and unauthorized accounts.
- Four real breaker models, their DP codes, delivery and recovery.
- No production schema, rules, device assignments or relay states were changed during implementation.

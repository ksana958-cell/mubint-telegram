# 2.2.1 — Clean Chat Hotfix

- Welcome and other service replies expire after one minute; /help and admin /version expire after five minutes in smart/minimal modes.
- Recognized command responses are classified when recorded. Previously tracked generic service replies expire after one minute; older untracked messages are untouched.
- Classic mode, digests, homework reminders and important schedule events retain existing rules. Cleanup runs in the existing 30-second background cycle.

# 2.2.0 — Design Evolution

- Four primary navigation sections, notification bell, today dashboard and month calendar with known-data indicators.
- Homework search, deadline buckets, progress; profile and seasonal settings.
- Classic, smart and minimal Telegram cleanup modes; persisted message IDs, synchronized read receipts and paginated schedule history.
- Optimistic homework edit protection, multi-date Telegram batches, swipe week navigation, cached next-study-day lookup.
- Prior 2.1 features retained. Telegram cannot delete messages after 48 hours; existing untracked history is untouched.

# 2.1.0 — Stability Update

- Telegram command `/version` reports the running package version only to the configured `ADMIN_TELEGRAM_ID` in a private chat, with an admin-only command menu. Version is also exposed by /health and startup logs.
- HEIC/HEIF upload with server-side JPEG conversion (ImageMagick/libheif).
- Homework keys and deadlines distinguish lesson types; legacy records retained.
- Adaptive checks of the next two days, daily 14-day scan, mass-removal confirmation.
- Daily verified SQLite backup, seven retained copies in the database volume.
- Admin backup status and delivery-error count; build checks and regression tests.

## Deployment

Test the branch first, including a real HEIC upload on Android, before merging into main. Docker installs the HEIC decoder. Keep the existing DATABASE_PATH and persistent volume. Backups are local to that volume, not off-site. Before deployment, copy the existing database to separate storage. Ambiguous old homework retains its original identity and deadline; specify its lesson type in the homework editor. No credentials are required in GitHub.

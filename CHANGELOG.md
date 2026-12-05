# 2.3.1 — Navigation Refinement

- Separate current-day dashboard and calendar planning workspace. Today is always the current Moscow date; calendar retains the selected date and locally saved day/week/month mode.
- Month calendar stays open when selecting a day, with separate markers for lessons, tasks, session and personal events; daily agenda below/beside it.
- Collapsible cancelled/removed lessons, corrected dark seasonal colors, no-store HTML responses.
- Browser regression tests for distinct screens and calendar navigation.

# 2.3.0 — Student Productivity

- Independent task IDs, multiple assignments per lesson, standalone tasks and optional deadlines, priorities, links, draft recovery, multiple per-task reminder milestones, private library attachment links and duplication.
- Private material library, documents up to 15 MB each / 100 MB per user, notes, photos and links.
- Exam preparation from cached official schedule, manual completion and topic checklist, personal calendar entries, weekly study-load analytics.
- Opt-in class/exam reminders, weekly recap, overdue task notifications, quiet hours for noncritical messages. New reminders obey Clean Chat.
- Additive SQLite tables; existing task keys, photos and settings retained. Browser drafts are local, not cloud-synced.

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

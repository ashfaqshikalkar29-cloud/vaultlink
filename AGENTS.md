# VaultLink Agent Rules

## Engineering Black Box Rule
- Before modifying code or migrations, read `AvighnaLink/docs/BLACKBOX.md` if accessible.
- Before finishing any PR/commit that changes routes, migrations, security rules, or policies, append a 1-row entry to `AvighnaLink/docs/BLACKBOX.md` (Date, Repo, PR/Commit, Change, Migration/Verification status) and update the Live System Snapshot if state changed.
- Never write secrets, API keys, tokens, or PII into `BLACKBOX.md`.

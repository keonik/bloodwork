---
status: accepted
summary: Blood Browser is pinned by version and SHA-256; Chrome for Testing is trusted on TLS alone.
governs:
  - src/install.blood
---

# What a downloaded browser is checked against

Blood Browser's release is pinned in `install.blood`, checksums included, so that a moved or replaced release asset is refused. Google publishes no checksums for Chrome for Testing, so for it the system `curl` verifying the TLS certificate is the integrity check.

## Rules

- A new Blood Browser version changes `BB_VERSION` and every SHA-256 in `install_blood_browser` together.
- The download is unpacked and made executable under another name, then moved, so that the binary at the final path is never half there.

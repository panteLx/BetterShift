# Security Policy

## Supported Versions

Security fixes are released for the latest version only. Please update before reporting, and see the [Upgrade Guide](docs/UPGRADING.md).

## Reporting a Vulnerability

**Please do not report security issues in public issues, pull requests or Discord.**

Report them privately, using either of these:

- GitHub: [Report a vulnerability](https://github.com/panteLx/BetterShift/security/advisories/new)
- Email: [security@pantelx.com](mailto:security@pantelx.com)

Helpful details:

- Affected version and how you deploy it (Docker, reverse proxy)
- Relevant settings, e.g. `AUTH_ENABLED`, guest access, OIDC or social login
- Steps to reproduce, and what an attacker gains
- Logs or a proof of concept, with secrets and personal data removed

## Disclosure

**Please do not disclose the vulnerability publicly until we have addressed it.**

- Once a fix is released, we disclose the vulnerability publicly.
- If we have not found a fix within 90 days of your report, we disclose it publicly anyway.

We credit you in the advisory unless you prefer to stay anonymous.

## What to Expect

BetterShift is maintained in spare time, so responses are best effort. We will confirm the report and keep you informed while we work on a fix.

## Testing

Only test against your own instance. Do not test against the public demo or other people's installations.

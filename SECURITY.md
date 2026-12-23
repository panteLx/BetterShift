# Security Policy

## Supported Versions

Security fixes are released for the latest version only. Please update before reporting, and see the [Upgrade Guide](docs/UPGRADING.md).

## Reporting a Vulnerability

**Please do not report security issues in public issues, pull requests or Discord.**

Use GitHub's private reporting instead: [Report a vulnerability](https://github.com/panteLx/BetterShift/security/advisories/new).

Helpful details:

- Affected version and how you deploy it (Docker, reverse proxy)
- Relevant settings, e.g. `AUTH_ENABLED`, guest access, OIDC or social login
- Steps to reproduce, and what an attacker gains
- Logs or a proof of concept, with secrets and personal data removed

## What to Expect

BetterShift is maintained in spare time, so responses are best effort. We will confirm the report, work on a fix, publish it in a new release and credit you in the advisory unless you prefer to stay anonymous.

Please give us a reasonable time to release a fix before disclosing the issue publicly.

## Testing

Only test against your own instance. Do not test against the public demo or other people's installations.

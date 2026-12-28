# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem.

Report it privately through **GitHub Security Advisories** on this repository: go to the **Security** tab, then **Report a vulnerability**. Include:

- a description of the issue and its impact,
- steps to reproduce, or a proof of concept,
- the affected component (for example, `backend/`, `packages/document`, or `apps/studio`).

You can expect an acknowledgement within a few business days. We will agree on a fix and disclosure timeline with you before publishing anything.

## Supported versions

Rune is in alpha. Security fixes go into the `main` branch and the next alpha version; older versions are not updated.

## Scope and trust model

- **AI output is untrusted.** Model responses are checked against a fixed form, and Rune writes the document operations itself. Reports of schema bypasses or injected content reaching the document are in scope.
- **Uploads are untrusted.** Images, fonts, and other assets are validated and stored through the asset pipeline. Reports of malicious file handling are in scope.
- **Imported projects are untrusted.** Documents imported from files or other sources are validated and migrated before use.
- **Authentication and sessions** (self-hosted, argon2id password hashing, JWT with rotating refresh tokens) are in scope.
- **Secrets.** Never commit credentials. If you find a real secret in the repository or its history, report it privately as above, and treat it as compromised and rotate it.

The `JWT_SECRET` value used in CI is a labelled, test-only dummy. It is not a secret and must never be used outside automated tests.

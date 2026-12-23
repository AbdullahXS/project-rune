# Versioning and deprecation

The path carries the major version (`/v1`). Within a major version we only add: new endpoints,
new optional request fields and parameters, new response fields, new events, and new values in
response fields such as statuses. Write clients that ignore what they do not know.

We do not remove or rename anything, change a type, make an optional input required, or narrow
accepted values within a version. `tests/unit/test_public_contract.py` compares the running API
with the schema as first released (`backend/openapi-v1.baseline.json`) and fails the build if we
would.

A breaking change means a new major version. The old one keeps working for at least 12 months
after the new one is released; during that time its responses carry `Deprecation` and `Sunset`
headers, and the release notes say what to change. Security fixes may be the exception, and are
announced.

The extension bridge has its own protocol version, negotiated in the handshake. An extension
declares the application versions it supports in `appVersion`.

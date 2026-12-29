# Texts for privacy and terms

Drafts for whoever runs a Rune server. They say what the software really does; everything in square brackets is yours to fill in. **They are not legal advice and nobody has approved them.** Have them checked before you use them.

- [Privacy](privacy.md)
- [Terms](terms.md)

Publish them where you like, then set the addresses in `infrastructure/.env`:

```
PRIVACY_URL=https://example.com/privacy
TERMS_URL=https://example.com/terms
CONTACT=help@example.com
```

Rune links to them in your account. What you leave empty is not shown. The pages your clients open show the contact and the privacy address of the organisation that sent the link, set under Settings, Profile.

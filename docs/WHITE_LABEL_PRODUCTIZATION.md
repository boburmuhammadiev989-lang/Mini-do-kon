# White-label store productization

This branch is a preparation track for turning the current Orif Store demo into a repeatable, client-deployable online-store product.

## Product model

- Keep the current Orif Store as the public demonstration instance.
- Sell either the existing store template with branding/configuration, or a separately scoped custom build.
- After the client's agreement and payment, deploy a separate instance under infrastructure and accounts agreed with that client.
- Do not treat demo orders as real paid orders. Use clearly labelled test mode until a real payment provider and its verified webhooks are configured.

## Non-negotiable deployment boundaries

- Never copy production secrets, OAuth client secrets, Telegram bot tokens, Resend API keys, database/KV credentials, or session secrets into source control.
- Each client instance must have its own environment variables, storage namespace/database, Telegram bot token and webhook, OAuth configuration where applicable, email sender/domain configuration, and admin access controls.
- Do not reuse Orif Store customer records, order history, sessions, tokens, or personal data in a client deployment.
- Do not connect a client's domain or bot before the client controls those assets and has authorized the setup.
- Keep payment processing disabled until the client has an eligible merchant/payment-provider account, configured credentials, verified callbacks/webhooks, and tested refund/cancellation behavior.
- The client is responsible for its seller identity, product claims, tax status, consumer terms, privacy notices, delivery/returns policy, and required registrations. Provide configurable templates, not a claim of universal legal compliance.

## Work plan

### 1. Baseline and regression safety
- Inventory every page, API route, environment variable, external service, and scheduled/webhook integration.
- Record current production commit and deployment separately from GitHub HEAD.
- Create a repeatable smoke-test checklist for sign-in, product CRUD, favorites, cart, checkout, orders, admin permissions, email, Telegram, and account deletion.
- Preserve existing behavior unless a change is required and verified.

### 2. Configuration extraction
- Move brand name, logo, colors, locale defaults, support contacts, currency, store identity, and feature switches into validated configuration.
- Replace hard-coded Orif Store branding in customer-facing pages and email/Telegram templates with configuration values.
- Add startup validation for required environment variables with safe, non-secret error messages.
- Keep secrets server-side only.

### 3. Tenant isolation / deployment model
- For the first sellable version, prefer one isolated deployment and one isolated data store/namespace per client.
- Ensure all data keys, sessions, admin identities, files, and webhook handlers are scoped to that client instance.
- Add a documented provisioning and rollback procedure.
- Do not claim multi-tenant support unless automated isolation tests prove it.

### 4. Demo mode
- Add an explicit demo/test mode indicator.
- In demo mode, label orders as test orders, prevent real card charges, and show the test status in admin and Telegram notifications.
- Keep test data separate from any future client production data.

### 5. Client handoff
- Provide a client onboarding questionnaire, required-access checklist, environment-variable template, deployment checklist, smoke tests, backup/restore notes, and handover record.
- Transfer ownership of domains, bot, hosting, email, payment provider, and other accounts to the client wherever possible.
- Document ongoing support, maintenance, hosting, and third-party costs separately.

## Release gate

Do not describe this product as ready for live customer sales until:
1. the baseline audit and smoke tests pass;
2. secrets and client data are isolated;
3. demo mode cannot charge real money;
4. a fresh client instance can be provisioned without copying personal/demo data;
5. admin authorization and account deletion have been tested;
6. the client's legal seller identity and required notices are supplied and reviewed;
7. the production deployment is verified independently of the GitHub commit.

## Current status

This document is a planning baseline only. It does not certify that the current application is multi-tenant, legally compliant, secure, or ready for production resale. No application code is changed by this document.

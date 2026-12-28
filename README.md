# Orif Store

Fresh rebuild scaffold for Orif Store. This repository is **not** a backup or copy of the previous Vercel deployment.

## Current scope
- Responsive public storefront shell
- Public About, Privacy and Terms pages
- Email one-time passcode (6 digits, 10-minute expiry, 60-second resend cooldown)
- Google OAuth 2.0 authorization-code sign-in
- Signed HttpOnly session cookie
- Account deletion endpoint and privacy-page request route

## Required Vercel environment variables
- `SITE_URL` — canonical site origin, e.g. `https://www.orif.store`
- `UPSTASH_REDIS_REST_URL`
- `UPSTASH_REDIS_REST_TOKEN`
- `RESEND_API_KEY`
- `MAIL_FROM` — verified sender, e.g. `Orif Store <no-reply@your-verified-domain>`
- `SUPPORT_EMAIL`
- `SESSION_SECRET` — random secret with at least 32 bytes
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`

Set secrets only in Vercel Environment Variables. Never commit them.

## Google OAuth
Set this exact authorized redirect URI in Google Cloud Console:
`https://YOUR_DOMAIN/api/auth?action=google-callback`

Configure the OAuth consent screen, verified domain and authorized origins.

## Deployment
1. Provision an Upstash Redis database and configure the REST URL/token.
2. Verify your sender domain in Resend and configure `MAIL_FROM`.
3. Configure all environment variables in Vercel.
4. Configure Google OAuth.
5. Deploy a Preview and test email OTP, Google sign-in, session persistence and account deletion.
6. Migrate and test the real product catalogue, orders, payment methods, admin tools and Telegram integration before changing the production domain.

**Important:** the previous source archive was unavailable. Existing catalogue, order, payment and admin functionality has not been reconstructed here. Do not replace the live store with this scaffold until those features are migrated and verified.

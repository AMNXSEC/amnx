---
kind: Methodology
title: 'Authentication Testing: Sessions, Tokens and'
date: 2026-12-22
tags:
  - authentication
  - sessions
  - jwt
  - mfa
  - bug-bounty
excerpt: 'A practical map of authentication testing: login, password reset, MFA, sessions, JWT and OAuth, with the evidence each bug needs.'
updated: 2026-12-22T10:00:00.000Z
---

Authentication bugs sit at the front door of every application. Most of them are not exotic. A reset token that never expires, an MFA step that can be skipped, a session that keeps working after logout: small gaps with large impact.

This note gives a test order that works for web apps, APIs and mobile backends. Use two accounts, stay in scope, and stop at the first proof.

![Authentication flow and test points](assets/blog/auth-diagram.svg)


# Authentication vs authorization

- **Authentication** proves who the caller is: password, passkey, token, MFA.
- **Authorization** decides what that caller may see or do.

Many findings labelled "auth bypass" are actually authorization bugs. Be exact in your report: name the step that fails and the step that should have stopped it.

# Map the login flow first

Before sending test payloads, write down the full flow:

1. Where does the email or username get submitted? Which endpoint, which method, which body?
2. What is returned on success? Cookie, token in the body, token in a header, redirect?
3. Is there an MFA step? Is it checked in the same request or in a separate request?
4. How is the session refreshed? Is there a refresh token or remember-me cookie?
5. What happens on logout, password change and password reset?

Open the network tab and record every request in that flow. The weak step is usually between two requests that both look correct alone.

# Login endpoint

The login endpoint should give the same answer for an unknown email and a wrong password. Check:

- **Account enumeration.** Compare status codes, response bodies, headers, timing and lockout messages for a valid email with a wrong password and for an unknown email. `email is wrong` vs `password is wrong` is the classic leak.
- **Rate limiting and lockout.** Test slowly. A few failed attempts should trigger a delay, a captcha or a cooldown. Check that the limit is per account, not only per IP.
- **Error handling.** If the response includes stack traces, database errors or internal ids after a bad input, fix that in the report.
- **Password policy and storage.** Note weak rules only as information, not as a standalone finding.

# Password reset flow

Reset flows are a common source of account takeover. Request a reset for account B and inspect the token:

- **Token strength.** Long and random? Or short, numeric, or based on the email and timestamp?
- **Token lifetime.** Does the link still work after hours or days? Try it once, twice, and after another reset.
- **Single use.** If the token works twice, that is a bug. A new reset request should invalidate the old token.
- **Binding.** Does the token belong to the account it was sent to? Try the token with another email in the request.
- **Host header and link origin.** Does the app build the reset link from `Host` or `X-Forwarded-Host`? A wrong host can leak the token to an attacker domain.
- **Reset link in response.** Does the API return the token in the response body that the user can read?
- **Password change.** After a reset, are all other sessions killed?

# MFA and second factors

Test the steps, not only the login form:

- **Skip the MFA step.** Complete the password step and call the endpoint that normally runs after MFA directly. Check if the session or token already works.
- **Change the response.** If the MFA check is in a separate request, see if a truthful server response is required. Do not stop at a UI block; send the request directly.
- **Code reuse.** A one-time code must work once. Try the same code twice and after expiry.
- **Brute force and missing rate limit.** Test on your own account with a small number of attempts. A 6-digit code without limits is a finding if the program allows it.
- **Backup codes.** Single use? Rate limited? Long enough?
- **Disabling MFA.** Does disabling MFA ask for the password or a current code?

# Sessions and cookies

The session is the key. Check how it is created, used and killed:

- **Rotation on login.** A new session id should be issued after login. If the same id works before and after login, that is session fixation.
- **Cookie flags.** `Secure`, `HttpOnly`, `SameSite` set on every session cookie.
- **Logout.** After logout, replay the old session cookie. It must be rejected on the server, not only removed from the browser.
- **Password change and reset.** All other sessions must end.
- **Idle and absolute expiry.** Check if a session lives forever.
- **Concurrent sessions.** Note how many sessions are allowed, if the program cares.

# JWT and API tokens

Many APIs use a signed token instead of a session cookie. Inspect the payload and the checks:

- **Signature verification.** Change one field or the `alg` header and check the server rejects the token. A server that trusts `alg: none` or a mismatched key is broken.
- **Expiry.** `exp` and `nbf` must be checked by the verifier, not just written in the token.
- **Audience and issuer.** Tokens for service A must not work on service B.
- **Revocation.** After logout, password change or account disable, old refresh tokens should stop working.
- **Secrets in URLs.** Tokens in query strings end up in logs, history and referrer headers.

# OAuth and single sign-on

When the app delegates login to Google, GitHub or a company IdP, check the flow edges:

- **`redirect_uri`.** Does the server accept any path on the allowed domain, or open redirects that leak the code?
- **`state` parameter.** Missing or unchecked state allows login CSRF.
- **PKCE.** Public clients should use `code_challenge`.
- **Code reuse and scope.** Can a code be exchanged twice? Can the client ask for more scope than shown?

# Proving impact

For every auth finding, show the full chain in order:

1. The starting state (for example, the login response before MFA).
2. The exact request or step that fails the check.
3. The resulting access to the victim account or data, shown with a harmless action such as viewing the profile email.

Never take over a real account. Use account B that you own, and stop when the proof is clear.

# Fix

- One shared authentication layer for web, API and mobile.
- Equal responses and timing for unknown and invalid logins.
- Random, single-use, short-lived reset and MFA recovery tokens, bound to the account.
- New session id on login, full invalidation on logout and password change.
- Strict JWT verification: signature, `alg`, `exp`, `aud`, `iss`.
- OAuth: exact `redirect_uri` allowlist, required `state`, PKCE for public clients.
- Rate limits and alerts on login, MFA and reset endpoints.

# Checklist

- Login errors are identical for unknown and wrong accounts.
- Rate limit and lockout exist on login, reset and MFA.
- Reset token is random, single use, short lived and bound to the account.
- MFA step cannot be skipped or replayed.
- Session id changes on login and dies on logout.
- Cookie flags are set.
- JWT fields are verified on the server.
- OAuth `redirect_uri` and `state` are checked.
- Proof shows the full chain with your own two accounts.

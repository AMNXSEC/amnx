---
kind: Write-up
title: "IDOR in Practice: Finding and Proving Broken Object-Level Authorization"
date: 2026-12-20
tags:
  - "idor"
  - "access-control"
  - "api"
  - "bug-bounty"
excerpt: "A repeatable way to find IDOR: map object ids, test them with two accounts, prove the impact, and write a report that lands."
updated: 2026-12-20T10:00:00.000Z
---
IDOR (Insecure Direct Object Reference) is a simple bug with a big name. An endpoint accepts an object identifier, and the server returns or changes that object without checking if the caller owns it. The token is valid. The authorization check is missing.

This is one of the most common high-impact findings in web and API bug bounty, because the fix is easy and the impact is often real: private data, account takeover, or money movement.

![IDOR request flow diagram](assets/blog/idor-diagram.svg)


# What IDOR really is

Every request has two parts the server must check:

- **Authentication**: is the caller a real user? This is the token, cookie or session.
- **Authorization**: may this user access this exact object, in this exact way?

IDOR is the second check missing. The server trusts the object id from the client and loads the row, file or account by id alone. The classic example:

```http
GET /api/invoices/1042 HTTP/1.1
Host: api.example.com
Authorization: Bearer <alice token>
```

Change `1042` to `1043` and the request still succeeds. The token belongs to Alice, but the response contains Bob's invoice. That is IDOR.

# Where it hides

Look for endpoints that take an identifier in the URL, query string, body or GraphQL arguments. Common places:

- **REST resources**: `/api/users/1043`, `/api/orders/8821`, `/api/files/5501`.
- **Query parameters**: `/download?file_id=771`, `/profile?uid=44`.
- **Request bodies**: JSON fields like `{"accountId": 91}` on create, update and transfer calls.
- **Nested and related objects**: `/api/teams/5/members/9`, where one id is checked and the other is not.
- **Batch endpoints**: `/api/messages?ids=1,2,3` or bulk delete calls.
- **GraphQL**: a node lookup by `id` argument, or a field that returns a related object without an ownership check.
- **Files and exports**: PDF invoices, CSV exports, avatar download URLs, attachment links.
- **Legacy and mobile APIs**: older versions (`/v1/`, `/internal/`, `/beta/`) and mobile endpoints often miss the check that the new web app has.

# Test workflow

Use two accounts that you control: account A (the attacker) and account B (the victim). Never touch another real user's data.

1. **Map objects as account B.** Create or use a few objects in B: a profile, an order, a file, a message. Note every id you see, including ids inside JSON fields, hidden inputs, emails and download links.
2. **Capture the requests as account B.** Record method, path, body, headers and the exact response for each object.
3. **Replay the same requests with account A's token.** Keep everything the same, but change only the object id if needed. Use the B token first to confirm the request shape, then switch to the A token.
4. **Compare responses.** A `200` with B's data is a bug. A `403` or `404` is the expected result. Note the difference between `404` (object hidden) and `403` (object exists).
5. **Test writes, not only reads.** `PUT`, `PATCH` and `DELETE` on B's object with A's token are often worse than a read leak. Check whether the object really changed (view it as B).
6. **Try id variations.** Numeric ids (increment, decrement, zero, negative), UUIDs pulled from other endpoints, encoded ids (base64, hex, hashed prefixes), and ids of objects from a different tenant. If ids are UUIDs, do not guess: find them in public endpoints, JS files, old versions, emails or error messages.
7. **Check role and tenant edges.** A low-privilege user against an admin object, a member against another team, a user from tenant 1 against tenant 2.
8. **Check the UI path too.** The web page may block the action, but the API behind it may not. Send the API call directly with the UI token.


# Proving impact

A report needs proof, not a hypothesis. Capture:

- Two accounts with clear labels (A and B).
- The request from B that shows the object exists and its id.
- The same request from A that returns B's data, with the part of the response that contains B's data visible.
- The object shown again inside B's own session, to connect the id to the victim.
- For write bugs: the before and after state in B's view.

Keep the proof minimal. Stop at the first sensitive record. Do not download other users' data, do not change data you do not own beyond the minimum test, and do not chain further without program permission.

# Report example

> **Title:** IDOR on GET /api/invoices/{id} exposes other users' invoices
>
> **Summary:** The endpoint loads an invoice by id without checking the owner. Any logged-in user can read any invoice by changing the id.
>
> **Steps to reproduce:**
> 1. Create account A and account B.
> 2. As B, open invoice 1043 and note the request: `GET /api/invoices/1043`.
> 3. As A, send the same request with A's token.
> 4. The response is `200 OK` and contains B's invoice data (name, address, amount).
>
> **Impact:** Any user can read private financial data of every other user.
>
> **Fix:** On every request, load the invoice and verify that its owner matches the authenticated user before returning data.

# Fix

Authorization must be enforced on the server for every object and every action:

- **Object-level check on every request.** After loading the object, compare its owner or tenant with the token subject. Read, update, delete and export all need the check.
- **Centralize the check.** A single authorization helper used by every route is safer than copies scattered in handlers.
- **Check nested objects.** If the route has two ids, check both. If the body has an `accountId`, do not trust it; use the token subject.
- **Do not rely on ids being hard to guess.** UUIDs lower the risk a little, but they are not an authorization control.
- **Log denied access.** A spike of `403` responses on object ids is a clear attack signal.

# Checklist

- Every object id from the URL, query, body and GraphQL is tested with a second account.
- Read, write, delete and batch calls are all tested.
- Numeric and UUID ids are both checked.
- Response codes are compared for the same id with owner and non-owner tokens.
- Proof shows the exact request, the response data, and the victim's own view.
- The fix is written as an owner check on every request.

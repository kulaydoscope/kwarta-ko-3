# KwartaKo Firestore Security Specification

## 1. Data Invariants

1. **Strict Multi-Tenant Ownership**: Every document under `/users/{userId}` and its subcollections (`accounts`, `liabilities`, `transactions`, `futureExpenses`, `deliveries`, `categories`, `transfers`, `adjustments`, `repayments`, `platforms`, `preferences`) can only be read or written by an authenticated, email-verified user whose `request.auth.uid == userId` AND whose payload `userId == request.auth.uid` (or `id == request.auth.uid` on `/users/{userId}`).
2. **Parent Existence (Master Gate)**: No subcollection record can exist unless the parent `/users/{userId}` document exists (checked via `exists()` or `existsAfter()` for atomic batch creation).
3. **Immutable Identity & Creation Timestamps**: `id`, `userId`, and `createdAt` cannot be modified after creation. `createdAt == request.time` on creation and `updatedAt == request.time` on every write.
4. **Positive Financial Amounts & Monotonic Versions**: Transaction, future expense, delivery, transfer, and repayment amounts must be safe non-negative/positive integers in centavos. `version` must be an integer `>= 1` and cannot decrease on updates.
5. **Bounded Strings & Lists (DoS / Denial-of-Wallet Prevention)**: Every string field enforces strict `.size()` bounds; `dashboardWidgets` enforces `<= 15` items and validates element type on index `0`. IDs in both paths and fields match `^[a-zA-Z0-9_-]+$` and length `<= 128`.
6. **No Ghost Fields**: Every `create` checks `keys().hasAll(...)` and `keys().hasOnly(...)`; every `update` checks `affectedKeys().hasOnly(...)` inside named action branches after running `isValid[Entity](incoming())`.
7. **PII Isolation**: No personal email addresses or phone numbers are exposed in readable profile paths; `/users/{userId}` stores only workspace display metadata and is readable exclusively by the verified owner.

## 2. The "Dirty Dozen" Payloads (Must All Return `PERMISSION_DENIED`)

1. **Cross-User Read (`get`/`list`)**: User A (`uid: "user_a"`) requests `/users/user_b/transactions` or `/users/user_b`.
2. **Unverified Email Write**: User with `request.auth.token.email_verified == false` attempts to create `/users/{uid}/transactions/tx-1`.
3. **Cross-User Ownership Spoof**: User A (`uid: "user_a"`) writes `/users/user_a/transactions/tx-1` with `{ userId: "user_b", ... }`.
4. **Ghost Field Injection on Create**: User writes `/users/user_a/transactions/tx-1` including `{ isAdmin: true, ... }`.
5. **Ghost Field Injection on Update**: User updates `/users/user_a/accounts/acc-1` including `{ shadowBalance: 999999 }`.
6. **ID Poisoning Attack**: User attempts to write `/users/user_a/transactions/${'a'.repeat(300)}` or `/users/user_a/transactions/bad..id`.
7. **Immutable Field Tampering**: User updates `/users/user_a/transactions/tx-1` attempting to alter `createdAt`, `id`, or `userId`.
8. **Forged Client Timestamp**: User creates `/users/user_a/transactions/tx-1` with client-forged `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
9. **Negative / Zero Transaction Amount**: User creates `/users/user_a/transactions/tx-1` with `{ amountCentavos: -5000 }` or `{ amountCentavos: 0 }`.
10. **Denial-of-Wallet Oversized Description**: User creates `/users/user_a/transactions/tx-1` with `{ description: "x".repeat(50000) }`.
11. **Type Confusion on Array Field**: User updates `/users/user_a/preferences/main` with `{ dashboardWidgets: [12345] }` or > 15 items.
12. **Version Regression / Orphaned Subcollection Write**: User creates `/users/user_orphan/transactions/tx-1` without `/users/user_orphan`, or updates `version` from `3` down to `1`.

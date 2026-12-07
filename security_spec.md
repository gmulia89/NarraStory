# LayarKisah Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Identity & Ownership**: Every `/novels/{novelId}` document must have `ownerId == request.auth.uid` on creation, verified via `request.auth.token.email_verified == true`. `ownerId` and `createdAt` are immutable after creation.
2. **Master Gate (Relational Sync)**: Every `/novels/{novelId}/scenes/{sceneId}` document must belong to an existing parent `/novels/{novelId}` document whose `ownerId` matches `request.auth.uid` on write. Public read access to scenes is derived strictly from the parent novel's `status` (`published` or `unlisted`).
3. **List Scoping**: Listing `/novels` is restricted strictly to `resource.data.status == 'published'` or `resource.data.ownerId == request.auth.uid`. Unlisted novels of other authors cannot be scraped via `list`.
4. **Atomicity of Likes**: Creating or deleting `/novels/{novelId}/likes/{userId}` requires `userId == request.auth.uid` and an atomic batch update incrementing or decrementing the parent novel's `likesCount` by exactly `1`.
5. **PII Isolation**: No personal emails, phone numbers, or addresses are stored in `/novels`, `/scenes`, or `/likes`.
6. **Volumetric Bounds**: Every string field has explicit `.size()` caps matching `firebase-blueprint.json`, every ID matches `^[a-zA-Z0-9_\-]+$`, and every array (`characters <= 20`, `backgrounds <= 20`, `lines <= 100`, `choices <= 8`) has bounded length and element type checks.

## 2. The "Dirty Dozen" Attack Payloads

1. **Unauthenticated Novel Create**: Unauthenticated client attempts `create` on `/novels/evil-1`. Expected: `PERMISSION_DENIED`.
2. **Unverified Email Create**: Authenticated user with `email_verified: false` attempts `create` on `/novels/unverified-1`. Expected: `PERMISSION_DENIED`.
3. **Identity Spoofing on Create**: User `alice` creates `/novels/spoof-1` with `ownerId: "bob"`. Expected: `PERMISSION_DENIED`.
4. **Shadow Ghost Field Injection**: User `alice` creates `/novels/ghost-1` with valid fields plus `isFeatured: true`. Expected: `PERMISSION_DENIED`.
5. **ID Poisoning**: User `alice` creates `/novels/bad..id$hack` with invalid path characters. Expected: `PERMISSION_DENIED`.
6. **Client Timestamp Forgery**: User `alice` creates `/novels/time-1` with client-supplied past `createdAt`. Expected: `PERMISSION_DENIED`.
7. **Owner Mutation / Non-Owner Edit**: User `bob` attempts to update `title` on `alice`'s novel. Expected: `PERMISSION_DENIED`.
8. **Value Poisoning on Update**: User `alice` updates `title` to a 200-character string (exceeding `maxLength: 120`) or non-string type. Expected: `PERMISSION_DENIED`.
9. **Orphaned Scene Write**: User `alice` writes `/novels/nonexistent/scenes/s1`. Expected: `PERMISSION_DENIED`.
10. **Cross-Owner Scene Injection**: User `bob` writes `/novels/alice-novel/scenes/injected`. Expected: `PERMISSION_DENIED`.
11. **Non-Atomic Like Inflation**: User `bob` updates `likesCount` from `0` to `99` without creating `/likes/bob` in the same batch. Expected: `PERMISSION_DENIED`.
12. **Unlisted Novel Scraping**: Unauthenticated or non-owner user queries all `/novels` without `where('status', '==', 'published')` to scrape unlisted novels. Expected: `PERMISSION_DENIED`.

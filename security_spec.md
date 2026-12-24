# Security Specification — Squad X Firestore Rules (Phase 0)

## 1. Data Invariants
1. **Strict Ownership**: Every `/auctions/{auctionId}` document belongs to a single verified Firebase Auth UID (`ownerId == request.auth.uid`). No other user can read, list, modify, or delete it.
2. **PII Isolation**: User email addresses are stored exclusively in `/users/{userId}/private/info` and are strictly readable/writable only by `userId == request.auth.uid`. Public profile docs at `/users/{userId}` contain no email, phone, or address.
3. **Master Gate Relational Sync**: Every document inside `/auctions/{auctionId}/players/{playerId}`, `/auctions/{auctionId}/teams/{teamId}`, and `/auctions/{auctionId}/bids/{bidId}` requires the parent `/auctions/{auctionId}` document to exist and have `ownerId == request.auth.uid`.
4. **Immutable Ownership & Creation Time**: `ownerId`, `auctionId`, `uid`, and `createdAt` can never be changed after creation.
5. **Strict Server Timestamps**: `createdAt` must equal `request.time` on create; `updatedAt` must equal `request.time` on create and update.
6. **Terminal State Locking**: Once an auction reaches `status: 'archived'`, no further updates are allowed on the auction metadata (except keeping the record read-only or deleting it by the owner).
7. **Append-Only Bid Ledger**: `/auctions/{auctionId}/bids/{bidId}` documents cannot be updated after creation — only created (by owner) or deleted (by owner during auction reset/cleanup).
8. **Zero Shadow Fields & Mandatory Size Limits**: Every string, map, and document key set is strictly validated via `hasAll` / `hasOnly` and `.size()` checks inside standalone `isValid[Entity]` helpers on both create and update.
9. **Path Variable Hardening**: Every single-document operation (`get`, `create`, `update`, `delete`) enforces `isValidId()` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
10. **Secure List Queries**: Every `allow list` rule enforces `resource.data.ownerId == request.auth.uid` — never delegating filtering to the client.
11. **Verified Email Mandate**: Standard writes require `request.auth.token.email_verified == true`.
12. **No Unbounded Arrays**: Players, teams, and bids are stored in subcollections, never inside arrays on the auction document.

## 2. The "Dirty Dozen" Attack Payloads
1. **Identity Spoofing on Auction Create**: Attacker `uid-attacker` sends `POST /auctions/auc-1` with `{ ownerId: "uid-victim", ... }` -> **DENIED**.
2. **Unverified Email Write**: Authenticated user with `email_verified: false` tries to create `/auctions/auc-1` -> **DENIED**.
3. **Shadow / Ghost Field Injection**: Owner sends `create` on `/auctions/auc-1` with extra field `isAdmin: true` -> **DENIED**.
4. **Cross-User PII Read**: `uid-attacker` attempts `get /users/uid-victim/private/info` -> **DENIED**.
5. **Blanket Auction Scraping**: `uid-attacker` issues unfiltered `list /auctions` without `where('ownerId', '==', 'uid-attacker')` -> **DENIED**.
6. **Orphaned Player Write**: Owner creates `/auctions/nonexistent/players/p1` -> **DENIED** (parent `get()` fails).
7. **Cross-Tenant Subcollection Hijack**: `uid-attacker` creates `/auctions/victim-auc/players/p-evil` with `ownerId: "uid-attacker"` -> **DENIED** (parent `ownerId != auth.uid`).
8. **ID Poisoning Attack**: Owner creates `/auctions/AAAA...<1500 chars>` -> **DENIED** (`isValidId` rejects).
9. **Value Poisoning on Update**: Owner updates `/auctions/auc-1` with `title: 12345` or 500-char string -> **DENIED** (`isValidAuction` rejects).
10. **Timestamp Spoofing**: Owner creates `/auctions/auc-1` with `createdAt: "2020-01-01T00:00:00Z"` instead of `serverTimestamp()` -> **DENIED**.
11. **Immutable Field Mutation**: Owner updates `/auctions/auc-1` changing `ownerId` or `createdAt` -> **DENIED**.
12. **Update After Terminal State**: Owner updates `/auctions/auc-archived` where existing `status == 'archived'` -> **DENIED** (and bid ledger `allow update: if false`).

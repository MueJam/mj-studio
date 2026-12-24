# ADR-0010: Wasabi S3 Storage & `CORP: cross-origin` Asset Proxy

- **Status:** Accepted
- **Date:** 2026-12-24
- **SRS Traceability:** `REQ-DATA-02`, `REQ-DATA-03`, `REQ-SEC-03` (Supersedes Cloudflare R2 in `ADR-0008`)

## Context
The project standardizes cloud object storage on Wasabi (`s3.eu-south-1.wasabisys.com`), fully removing Cloudflare R2 adapters and dependencies.

## Decision
1. Replace `IR2StorageAdapter` / `r2-adapter.ts` with `WasabiStorageAdapter` (`IObjectStorageAdapter`) using pure-WebCrypto RFC 3986 AWS SigV4 against the configured HTTPS Wasabi endpoint (`s3.eu-south-1.wasabisys.com`).
2. Tenant- and project-scoped keys (`projects/{owner}/{project}/assets/{sha256}` and `brand-kits/{owner}/{kit}/logo.{ext}`) stay strictly server-derived (zero client key injection, uniform `404`).
3. Fail closed on `/verify` SHA-256 checksum validation (check DB first so stale retries never delete live `CloudBacked` objects).
4. Serve private assets into `/studio/*` (`COEP: require-corp`) via authenticated `GET /api/asset-proxy/:assetId` enforcing ownership, `Cross-Origin-Resource-Policy: cross-origin`, `X-Content-Type-Options: nosniff`, and bounded streaming.
5. Account for Wasabi's **90-day minimum storage billing** and **1× fair-use egress policy** (never upload disposable temp blobs; keep proxies local-first in OPFS).

## Alternatives Rejected
- **Cloudflare R2:** Fully removed per product decision.
- **Public unsigned Wasabi URLs:** Fails `REQ-DATA-02` tenant isolation and `COEP: require-corp` header requirements.

## Consequences & Verification
- **Benefit:** Single S3-compatible provider matching existing `C:\FM\studio` bucket infrastructure.
- **Tradeoff / Mitigation:** Wasabi 90-day minimum retention means unverified orphan deletion should stay bounded; `asset-proxy` enforces `CORP: cross-origin`.
- **Verification Gate:** `apps/edge-api/tests/routes/media.test.ts`, `brand-kits.test.ts`, and `asset-proxy.test.ts`.

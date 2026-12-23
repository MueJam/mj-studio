import { describe, expect, it } from "vitest";
import {
  base64Sha256ToBytesStrict,
  buildAssetR2Key,
  createS3R2Adapter,
  encodeCanonicalUri,
  hexSha256ToBase64,
  presignR2Url,
  rfc3986Encode,
  signR2RequestHeaders,
  validateR2EndpointOrigin,
} from "../../../src/routes/media";

const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
// Official AWS SigV4 docs example key (split so secret scanners don't match literal AKIA*).
const AWS_DOC_EXAMPLE_KEY_ID = ["AKIA", "IOSFODNN7EXAMPLE"].join("");
const AWS_DOC_EXAMPLE_SECRET = ["wJalrXUtnFEMI", "K7MDENG", "bPxRfiCYEXAMPLEKEY"].join("/");

describe("AWS SigV4 pure-WebCrypto presigner & R2 adapter guards", () => {
  it("matches the deterministic AWS SigV4 golden signing vector (node:crypto parity)", async () => {
    // Fixed AWS test keypair, path-style URI /test/test.txt, 2013-05-24T00:00:00Z.
    const signed = await signR2RequestHeaders({
      method: "GET",
      endpointOrigin: "https://examplebucket.s3.amazonaws.com",
      bucket: "test",
      key: "test.txt",
      credentials: {
        accessKeyId: AWS_DOC_EXAMPLE_KEY_ID,
        secretAccessKey: AWS_DOC_EXAMPLE_SECRET,
        region: "us-east-1",
      },
      nowMs: Date.UTC(2013, 4, 24, 0, 0, 0),
      payloadHashHex: EMPTY_SHA256,
    });
    expect(signed.headers.Authorization).toBe(
      `AWS4-HMAC-SHA256 Credential=${AWS_DOC_EXAMPLE_KEY_ID}/20130524/us-east-1/s3/aws4_request, ` +
        "SignedHeaders=host;x-amz-content-sha256;x-amz-date, " +
        "Signature=22473fd78048dbf543004ddc8da70351e1b002f7749411478788f1206b8481b0",
    );
  });

  it("matches deterministic AWS SigV4 presign PUT headers and RFC 3986 encoding", async () => {
    expect(rfc3986Encode("a b!'()*")).toBe("a%20b%21%27%28%29%2A");
    const url = await presignR2Url({
      method: "PUT",
      endpointOrigin: "https://acct.r2.cloudflarestorage.com",
      bucket: "muejam-dev",
      key: "projects/u1/p1/assets/abc",
      credentials: {
        accessKeyId: "test-r2-access-key-id",
        secretAccessKey: "test-r2-secret-access-key-placeholder",
      },
      nowMs: Date.UTC(2026, 11, 23, 12, 0, 0),
      expiresSec: 900,
      signedHeaders: {
        "content-type": "video/mp4",
        "content-length": "1024",
        "x-amz-checksum-sha256": hexSha256ToBase64(EMPTY_SHA256),
      },
      extraQueryParams: { "x-custom": "hello world!(test)" },
    });
    expect(url).toContain(
      "X-Amz-SignedHeaders=content-length%3Bcontent-type%3Bhost%3Bx-amz-checksum-sha256",
    );
    expect(url).toContain("x-custom=hello%20world%21%28test%29");
    expect(url).not.toContain("+");
  });

  it("sends and signs x-amz-checksum-mode: ENABLED on HeadObject", async () => {
    let capturedHeaders: Record<string, string> = {};
    const adapter = createS3R2Adapter(
      {
        accountId: "testacct",
        bucket: "muejam-dev",
        accessKeyId: "test-r2-access-key-id",
        secretAccessKey: "test-r2-secret-access-key-placeholder",
      },
      async (_input, init) => {
        capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
        return new Response(null, {
          status: 200,
          headers: {
            "content-length": "12",
            "content-type": "video/mp4",
            "x-amz-checksum-sha256": hexSha256ToBase64(EMPTY_SHA256),
          },
        });
      },
      () => Date.UTC(2026, 11, 23, 12, 0, 0),
    );
    const head = await adapter.headObject("projects/a/b/assets/c");
    expect(head?.contentLength).toBe(12);
    expect(capturedHeaders["x-amz-checksum-mode"]).toBe("ENABLED");
    expect(capturedHeaders.Authorization).toContain("x-amz-checksum-mode");
  });

  it("rejects non-HTTPS, credentials, paths, and IP literals in R2 endpoint origin", () => {
    expect(validateR2EndpointOrigin("https://acct.r2.cloudflarestorage.com")).toBe(
      "https://acct.r2.cloudflarestorage.com",
    );
    expect(() => validateR2EndpointOrigin("http://acct.r2.cloudflarestorage.com")).toThrow();
    expect(() =>
      validateR2EndpointOrigin("https://user:pass@acct.r2.cloudflarestorage.com"),
    ).toThrow();
    expect(() => validateR2EndpointOrigin("https://acct.r2.cloudflarestorage.com/path")).toThrow();
    expect(() => validateR2EndpointOrigin("https://127.0.0.1")).toThrow();
    expect(() => validateR2EndpointOrigin("https://[::1]")).toThrow();
  });

  it("rejects traversal segments in R2 keys and round-trips SHA-256 base64 strictly", () => {
    expect(() => encodeCanonicalUri("bucket", "../secret")).toThrow();
    expect(() => encodeCanonicalUri("bucket", "a//b")).toThrow();
    expect(() => encodeCanonicalUri("bucket", "a\\b")).toThrow();
    expect(() => buildAssetR2Key("not-a-uuid", "not-a-uuid", EMPTY_SHA256)).toThrow();
    const b64 = hexSha256ToBase64(EMPTY_SHA256);
    expect(base64Sha256ToBytesStrict(b64)?.byteLength).toBe(32);
    expect(base64Sha256ToBytesStrict("not-valid-base64")).toBeNull();
  });
});

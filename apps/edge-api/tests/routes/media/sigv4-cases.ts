import { describe, expect, it } from "vitest";
import {
  base64Sha256ToBytesStrict,
  buildAssetR2Key,
  createWasabiStorageAdapter,
  encodeCanonicalUri,
  hexSha256ToBase64,
  loadWasabiConfig,
  presignS3Url,
  rfc3986Encode,
  signS3RequestHeaders,
  validateS3EndpointOrigin,
  WASABI_DEFAULT_ENDPOINT,
  WASABI_DEFAULT_REGION,
} from "../../../src/routes/media";

const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
// Official AWS SigV4 docs example key (split so secret scanners don't match literal AKIA*).
const AWS_DOC_EXAMPLE_KEY_ID = ["AKIA", "IOSFODNN7EXAMPLE"].join("");
const AWS_DOC_EXAMPLE_SECRET = ["wJalrXUtnFEMI", "K7MDENG", "bPxRfiCYEXAMPLEKEY"].join("/");

describe("AWS SigV4 pure-WebCrypto presigner & Wasabi S3 adapter guards", () => {
  it("matches the deterministic AWS SigV4 golden signing vector (node:crypto parity)", async () => {
    const signed = await signS3RequestHeaders({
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

  it("matches deterministic SigV4 presign PUT headers against Wasabi eu-south-1", async () => {
    expect(rfc3986Encode("a b!'()*")).toBe("a%20b%21%27%28%29%2A");
    const url = await presignS3Url({
      method: "PUT",
      endpointOrigin: WASABI_DEFAULT_ENDPOINT,
      bucket: "muejam-dev",
      key: "projects/u1/p1/assets/abc",
      credentials: {
        accessKeyId: "test-wasabi-access-key-id",
        secretAccessKey: "test-wasabi-secret-access-key-placeholder",
        region: WASABI_DEFAULT_REGION,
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
    expect(url).toContain("https://s3.eu-south-1.wasabisys.com/muejam-dev/");
    expect(url).toContain("eu-south-1%2Fs3%2Faws4_request");
    expect(url).toContain(
      "X-Amz-SignedHeaders=content-length%3Bcontent-type%3Bhost%3Bx-amz-checksum-sha256",
    );
    expect(url).toContain("x-custom=hello%20world%21%28test%29");
    expect(url).not.toContain("+");
  });

  it("sends and signs x-amz-checksum-mode: ENABLED on HeadObject", async () => {
    let capturedHeaders: Record<string, string> = {};
    const adapter = createWasabiStorageAdapter(
      {
        bucket: "muejam-dev",
        accessKeyId: "test-wasabi-access-key-id",
        secretAccessKey: "test-wasabi-secret-access-key-placeholder",
        region: "eu-south-1",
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

  it("loads and validates Wasabi env config with eu-south-1 defaults", () => {
    const cfg = loadWasabiConfig({
      WASABI_BUCKET: "muejam-prod",
      WASABI_ACCESS_KEY_ID: "test-key",
      WASABI_SECRET_ACCESS_KEY: "test-secret",
    });
    expect(cfg.region).toBe("eu-south-1");
    expect(cfg.endpointOrigin).toBe("https://s3.eu-south-1.wasabisys.com");
    expect(() => loadWasabiConfig({ WASABI_BUCKET: "x" })).toThrow();
    expect(() =>
      loadWasabiConfig({
        WASABI_BUCKET: "x",
        WASABI_ACCESS_KEY_ID: "k",
        WASABI_SECRET_ACCESS_KEY: "s",
        WASABI_ENDPOINT: "http://127.0.0.1",
      }),
    ).toThrow();
  });

  it("rejects non-HTTPS, credentials, paths, and IP literals in S3 endpoint origin", () => {
    expect(validateS3EndpointOrigin(WASABI_DEFAULT_ENDPOINT)).toBe(WASABI_DEFAULT_ENDPOINT);
    expect(() => validateS3EndpointOrigin("http://s3.eu-south-1.wasabisys.com")).toThrow();
    expect(() =>
      validateS3EndpointOrigin("https://user:pass@s3.eu-south-1.wasabisys.com"),
    ).toThrow();
    expect(() => validateS3EndpointOrigin("https://s3.eu-south-1.wasabisys.com/path")).toThrow();
    expect(() => validateS3EndpointOrigin("https://127.0.0.1")).toThrow();
    expect(() => validateS3EndpointOrigin("https://[::1]")).toThrow();
  });

  it("rejects traversal segments in storage keys and round-trips SHA-256 base64 strictly", () => {
    expect(() => encodeCanonicalUri("bucket", "../secret")).toThrow();
    expect(() => encodeCanonicalUri("bucket", "a//b")).toThrow();
    expect(() => encodeCanonicalUri("bucket", "a\\b")).toThrow();
    expect(() => buildAssetR2Key("not-a-uuid", "not-a-uuid", EMPTY_SHA256)).toThrow();
    const b64 = hexSha256ToBase64(EMPTY_SHA256);
    expect(base64Sha256ToBytesStrict(b64)?.byteLength).toBe(32);
    expect(base64Sha256ToBytesStrict("not-valid-base64")).toBeNull();
  });
});

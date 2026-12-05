import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import tls from "node:tls";
import { describe, expect, it } from "vitest";
import { CLIENT_GROUPS, opensslOffersHybridGroup, preferHybridGroups } from "../../server/tls-groups";

const ROOT = join(__dirname, "../..");

function selfSigned(): { key: Buffer; cert: Buffer } {
  const dir = mkdtempSync(join(tmpdir(), "tokeny-tls-"));
  execFileSync(
    "openssl",
    [
      "req", "-x509", "-newkey", "ec",
      "-pkeyopt", "ec_paramgen_curve:prime256v1",
      "-keyout", "key.pem", "-out", "cert.pem",
      "-days", "1", "-nodes", "-subj", "/CN=localhost",
    ],
    { cwd: dir, stdio: "pipe" },
  );
  return {
    key: readFileSync(join(dir, "key.pem")),
    cert: readFileSync(join(dir, "cert.pem")),
  };
}

/** Client uses the process default group list (no ecdhCurve override). */
function clientHandshake(port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = tls.connect(
      { host: "127.0.0.1", port, servername: "localhost", rejectUnauthorized: false },
      () => {
        socket.end();
        resolve();
      },
    );
    socket.on("error", reject);
  });
}

function serverHandshake(ecdhCurve: string, creds: { key: Buffer; cert: Buffer }): Promise<void> {
  return new Promise((resolve, reject) => {
    const server = tls.createServer({ key: creds.key, cert: creds.cert, ecdhCurve }, (socket) => {
      socket.end();
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      clientHandshake(port).then(
        () => server.close(() => resolve()),
        (err) => server.close(() => reject(err)),
      );
    });
  });
}

describe("TLS hybrid group preference", () => {
  it("pins the Node and nginx images that link OpenSSL 3.5", () => {
    const docker = readFileSync(join(ROOT, "Dockerfile"), "utf8");
    expect(docker).toContain("FROM node:22.23.5-alpine AS builder");
    expect(docker).toContain("FROM nginx:1.31.10-alpine3.24 AS production");
    expect(docker).not.toMatch(/ssl_ciphers|tls-cipher-list|cipher_suite/i);
  });

  it("sets the default group list to the hybrid, and keeps classical groups", () => {
    expect(opensslOffersHybridGroup()).toBe(true);
    expect(preferHybridGroups()).toBe(true);
    expect(tls.DEFAULT_ECDH_CURVE).toBe(CLIENT_GROUPS);
    expect(CLIENT_GROUPS.split(":")).toEqual(["X25519MLKEM768", "X25519", "P-256", "P-384"]);
  });

  it("offers the hybrid and still handshakes with an X25519-only or P-256-only peer", async () => {
    const creds = selfSigned();
    await serverHandshake("X25519MLKEM768", creds);
    await serverHandshake("X25519", creds);
    await serverHandshake("P-256", creds);
  });
});

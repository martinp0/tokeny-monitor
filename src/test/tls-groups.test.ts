import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import tls from "node:tls";
import { afterAll, describe, expect, it } from "vitest";
import { CLIENT_GROUPS, opensslOffersHybridGroup, preferHybridGroup } from "../../server/tls-groups";

const dockerfile = readFileSync("Dockerfile", "utf8");

function fixtureCert(): { key: Buffer; cert: Buffer; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), "tokeny-tls-"));
  execFileSync(
    "openssl",
    ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-keyout", "key.pem", "-out", "cert.pem", "-days", "1", "-nodes", "-subj", "/CN=localhost"],
    { cwd: dir, stdio: "ignore" },
  );
  return {
    key: readFileSync(join(dir, "key.pem")),
    cert: readFileSync(join(dir, "cert.pem")),
    dir,
  };
}

function handshake(material: { key: Buffer; cert: Buffer }, serverGroups: string, clientGroups: string): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const server = tls.createServer({ key: material.key, cert: material.cert, ecdhCurve: serverGroups }, (socket) => {
      socket.end();
    });
    const fail = (error: Error) => {
      server.close();
      reject(error);
    };
    server.on("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address === null || typeof address === "string") return fail(new Error("no port"));
      const socket = tls.connect({
        host: "127.0.0.1",
        port: address.port,
        servername: "localhost",
        ecdhCurve: clientGroups,
        rejectUnauthorized: false,
      }, () => {
        const protocol = socket.getProtocol();
        socket.end();
        server.close();
        resolve(protocol);
      });
      socket.on("error", fail);
    });
  });
}

describe("TLS client groups", () => {
  const material = fixtureCert();
  afterAll(() => rmSync(material.dir, { recursive: true, force: true }));

  it("pins the Node and nginx images whose OpenSSL offers the hybrid", () => {
    expect(dockerfile).toMatch(/^FROM node:22\.23\.5-alpine AS builder$/m);
    expect(dockerfile).toMatch(/^FROM nginx:1\.30\.8-alpine AS production$/m);
    expect(dockerfile).not.toMatch(/ssl_ciphers|ssl_ecdh_curve/);
    expect(readFileSync("server/app.ts", "utf8")).toMatch(/import "\.\/tls-groups\.js";/);
  });

  it("prefers X25519MLKEM768 and keeps the classical groups current peers still negotiate", () => {
    expect(CLIENT_GROUPS.split(":")).toEqual(["X25519MLKEM768", "X25519", "prime256v1", "secp384r1"]);
    expect(preferHybridGroup()).toBe(true);
    expect(tls.DEFAULT_ECDH_CURVE).toBe(CLIENT_GROUPS);
    expect(opensslOffersHybridGroup()).toBe(true);
  });

  it("offers the hybrid and still completes against a classical-only peer", async () => {
    expect(opensslOffersHybridGroup()).toBe(true);
    await expect(handshake(material, "X25519MLKEM768", CLIENT_GROUPS)).resolves.toBe("TLSv1.3");
    await expect(handshake(material, "X25519", CLIENT_GROUPS)).resolves.toBe("TLSv1.3");
    await expect(handshake(material, "prime256v1", CLIENT_GROUPS)).resolves.toBe("TLSv1.3");
    await expect(handshake(material, "secp384r1", CLIENT_GROUPS)).resolves.toBe("TLSv1.3");
  });
});

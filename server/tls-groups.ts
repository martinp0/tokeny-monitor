// Outbound TLS groups for this process. Set before any other server import opens a socket.
// OpenSSL 3.5 names the TLS 1.3 hybrid X25519MLKEM768. X25519 and P-256 stay after it:
// api.stripe.com still negotiates X25519, and www.cnb.cz still negotiates P-256.
// P-384 stays for the same reason. Nothing here is a cipher-suite string.
import tls from "node:tls";

export const CLIENT_GROUPS = "X25519MLKEM768:X25519:prime256v1:secp384r1";

export function opensslOffersHybridGroup(): boolean {
  try {
    tls.createSecureContext({ ecdhCurve: "X25519MLKEM768" });
    return true;
  } catch {
    return false;
  }
}

/** Prefer the hybrid on OpenSSL builds that offer it. Leave the default alone otherwise. */
export function preferHybridGroup(): boolean {
  if (!opensslOffersHybridGroup()) return false;
  tls.DEFAULT_ECDH_CURVE = CLIENT_GROUPS;
  return true;
}

preferHybridGroup();

// TLS client groups for outbound HTTPS (provider APIs, Stripe, ČNB, Neon).
// Node passes `ecdhCurve` through to OpenSSL as the TLS 1.3 group list.
// No cipher-suite string: this only names groups the linked OpenSSL already implements.
import tls from "node:tls";

/** Hybrid first. Classical groups stay after it. */
export const CLIENT_GROUPS = "X25519MLKEM768:X25519:P-256:P-384";

/**
 * True when this process's OpenSSL accepts the hybrid group.
 * Node 22.20+ bundles OpenSSL 3.5, which does. Older OpenSSL throws
 * "Failed to set ECDH curve" and must keep its own default.
 */
export function opensslOffersHybridGroup(): boolean {
  try {
    tls.createSecureContext({ ecdhCurve: "X25519MLKEM768" });
    return true;
  } catch {
    return false;
  }
}

/**
 * Prefer X25519MLKEM768 for every TLS client and server that uses the default
 * group list (`tls.connect`, `https`, `fetch`, `pg`).
 *
 * Classical groups stay in the list. A hybrid-only ClientHello is refused by
 * api.stripe.com (it negotiates X25519) and by www.cnb.cz (it negotiates P-256).
 * Returns false without changing the default when OpenSSL has no hybrid group.
 */
export function preferHybridGroups(): boolean {
  if (!opensslOffersHybridGroup()) return false;
  tls.DEFAULT_ECDH_CURVE = CLIENT_GROUPS;
  return true;
}

preferHybridGroups();

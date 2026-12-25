import { createECDH, hkdfSync } from "crypto";
import { config } from "../../config";

/**
 * Web Push (VAPID) key pair, derived from the server's JWT secret so there is
 * no extra secret to store. Changing JWT_ACCESS_SECRET changes it too; browsers
 * then simply subscribe again the next time the app opens.
 */
function derive() {
  const ecdh = createECDH("prime256v1");
  for (let i = 0; ; i += 1) {
    const priv = Buffer.from(
      hkdfSync("sha256", config.jwt.accessSecret, "kayf", `vapid-v1/${i}`, 32),
    );
    try {
      ecdh.setPrivateKey(priv); // throws for the (astronomically rare) invalid scalar
      return {
        publicKey: ecdh.getPublicKey().toString("base64url"),
        privateKey: priv.toString("base64url"),
      };
    } catch {
      if (i > 5) throw new Error("could not derive a VAPID key");
    }
  }
}

export const vapid = derive();

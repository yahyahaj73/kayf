import * as storage from './secure-storage';

/**
 * Web / iPhone PWA app lock using WebAuthn with the device's built-in
 * authenticator. In Safari on iPhone this shows Face ID / Touch ID, and the
 * phone passcode if biometrics fail — the same experience as the native app.
 *
 * This is a local presence check that guards the UI on this device. The
 * server login (username + password) is still required separately.
 */
const ENABLED_KEY = 'devchat.appLockEnabled';
const CREDENTIAL_KEY = 'devchat.appLockCredential';

const toB64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const randomChallenge = () => crypto.getRandomValues(new Uint8Array(32));

export async function isAvailable(): Promise<boolean> {
  if (typeof window === 'undefined' || !window.PublicKeyCredential) return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export async function describeMethod(): Promise<string> {
  return 'Face ID أو البصمة أو رمز الجوال';
}

export async function authenticate(_message?: string): Promise<boolean> {
  const id = await storage.getItem(CREDENTIAL_KEY);
  if (!id) return false;
  try {
    const cred = await navigator.credentials.get({
      publicKey: {
        challenge: randomChallenge(),
        allowCredentials: [{ type: 'public-key', id: fromB64(id) }],
        userVerification: 'required',
        timeout: 60_000,
      },
    });
    return !!cred;
  } catch {
    return false;
  }
}

export async function isEnabled(): Promise<boolean> {
  return (await storage.getItem(ENABLED_KEY)) === '1';
}

/** Makes this browser's key for Face ID / fingerprint once. */
export async function prepare(): Promise<boolean> {
  if (await storage.getItem(CREDENTIAL_KEY)) return true;
  if (!(await isAvailable())) return false;
  try {
    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge: randomChallenge(),
        rp: { name: 'كيف' },
        user: {
          id: crypto.getRandomValues(new Uint8Array(16)),
          name: 'devchat-lock',
          displayName: 'كيف',
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 }, // ES256
          { type: 'public-key', alg: -257 }, // RS256
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'discouraged',
        },
        timeout: 60_000,
      },
    })) as PublicKeyCredential | null;
    if (!cred) return false;
    await storage.setItem(CREDENTIAL_KEY, toB64(cred.rawId));
    return true;
  } catch {
    return false;
  }
}

export async function enable(): Promise<boolean> {
  if (!(await prepare())) return false;
  await storage.setItem(ENABLED_KEY, '1');
  return true;
}

export async function disable(): Promise<boolean> {
  if (!(await authenticate())) return false;
  await storage.removeItem(ENABLED_KEY);
  // The key stays: «قفل المحادثة» may use it.
  return true;
}

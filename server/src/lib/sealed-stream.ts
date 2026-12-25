import {
  createCipheriv,
  createDecipheriv,
  createECDH,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  hkdfSync,
} from "crypto";
import { Transform, TransformCallback } from "stream";

/**
 * Files only the owner can open: encrypted to his public key (P-256), so what
 * makes the file can't read it back. The private key stays on his phone,
 * protected by his password.
 *
 * Format: "KAYFBAK1" | one-time public key (65) | frames.
 * Frame:  length (4, big endian) | AES-256-GCM(piece) + tag.
 * Nonce:  counter (11) | last frame? (1), so pieces can't be moved, dropped or cut off.
 */
const MAGIC = Buffer.from("KAYFBAK1");
const PIECE = 1024 * 1024;

const fileKey = (secret: Buffer, once: Buffer, recipient: Buffer) =>
  Buffer.from(
    hkdfSync(
      "sha256",
      secret,
      Buffer.concat([once, recipient]),
      "kayf-backup-v1",
      32,
    ),
  );
function nonce(n: number, last: boolean) {
  const b = Buffer.alloc(12);
  b.writeUInt32BE(n, 7);
  b[11] = last ? 1 : 0;
  return b;
}

export class SealStream extends Transform {
  private readonly key: Buffer;
  private readonly head: Buffer;
  private parts: Buffer[] = [];
  private size = 0;
  private n = 0;

  constructor(recipientBase64: string) {
    super();
    const recipient = Buffer.from(recipientBase64, "base64");
    const e = createECDH("prime256v1");
    const once = e.generateKeys();
    this.key = fileKey(e.computeSecret(recipient), once, recipient);
    this.head = Buffer.concat([MAGIC, once]);
    this.push(this.head);
  }

  private frame(piece: Buffer, last: boolean) {
    const c = createCipheriv("aes-256-gcm", this.key, nonce(this.n++, last));
    const ct = Buffer.concat([c.update(piece), c.final(), c.getAuthTag()]);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(ct.length);
    this.push(Buffer.concat([len, ct]));
  }

  override _transform(
    chunk: Buffer,
    _enc: BufferEncoding,
    done: TransformCallback,
  ) {
    this.parts.push(chunk);
    this.size += chunk.length;
    if (this.size > PIECE) {
      const all = Buffer.concat(this.parts);
      let at = 0;
      // The last piece is only known at the end: always keep something back.
      for (; all.length - at > PIECE; at += PIECE)
        this.frame(all.subarray(at, at + PIECE), false);
      this.parts = [Buffer.from(all.subarray(at))];
      this.size = all.length - at;
    }
    done();
  }

  override _flush(done: TransformCallback) {
    this.frame(Buffer.concat(this.parts), true);
    done();
  }
}

/** Opens such a file (restore script and tests; the owner's page does the same). */
export function openSealed(file: Buffer, privateKeyPkcs8: Buffer): Buffer {
  if (!file.subarray(0, 8).equals(MAGIC)) throw new Error("NOT_A_BACKUP");
  const once = file.subarray(8, 73);
  const priv = createPrivateKey({
    key: privateKeyPkcs8,
    format: "der",
    type: "pkcs8",
  });
  const spkiHead = Buffer.from(
    "3059301306072a8648ce3d020106082a8648ce3d030107034200",
    "hex",
  );
  const recipient = createPublicKey(priv)
    .export({ format: "der", type: "spki" })
    .subarray(spkiHead.length);
  const secret = diffieHellman({
    privateKey: priv,
    publicKey: createPublicKey({
      key: Buffer.concat([spkiHead, once]),
      format: "der",
      type: "spki",
    }),
  });
  const key = fileKey(secret, once, Buffer.from(recipient));
  const out: Buffer[] = [];
  let at = 73;
  for (let n = 0; at < file.length; n += 1) {
    const len = file.readUInt32BE(at);
    const ct = file.subarray(at + 4, at + 4 + len);
    at += 4 + len;
    if (ct.length !== len) throw new Error("CUT_OFF");
    const d = createDecipheriv(
      "aes-256-gcm",
      key,
      nonce(n, at === file.length),
    );
    d.setAuthTag(ct.subarray(len - 16));
    out.push(d.update(ct.subarray(0, len - 16)), d.final());
  }
  if (!out.length) throw new Error("CUT_OFF");
  return Buffer.concat(out);
}

//! Kayf end-to-end encryption.
//!
//! A thin wrapper over vodozemac's Olm (Double Ratchet) — no cryptography of
//! our own. It is **stateless**: every call takes the encrypted "pickles" of
//! the account / session it needs and returns the updated pickles. The app
//! stores those pickles; the 32-byte pickle key never leaves the device.
//!
//! One entry point, `call(op, json) -> json`, is exposed to the web (wasm) and
//! to Android (JNI), so both platforms share exactly this code.

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde::Deserialize;
use serde_json::{json, Value};
use vodozemac::olm::{
    Account, AccountPickle, OlmMessage, PreKeyMessage, Session, SessionConfig, SessionPickle,
};
use vodozemac::{Curve25519PublicKey, Ed25519PublicKey, Ed25519Signature};
use zeroize::Zeroizing;

#[cfg(feature = "wasm")]
mod wasm;
#[cfg(feature = "android")]
mod android;

type R = Result<Value, String>;

fn err<E: std::fmt::Display>(code: &'static str) -> impl FnOnce(E) -> String {
    move |e| format!("{code}: {e}")
}

fn pickle_key(b64: &str) -> Result<Zeroizing<[u8; 32]>, String> {
    let raw = Zeroizing::new(B64.decode(b64).map_err(err("BAD_PICKLE_KEY"))?);
    let arr: [u8; 32] = raw.as_slice().try_into().map_err(|_| "BAD_PICKLE_KEY: must be 32 bytes".to_string())?;
    Ok(Zeroizing::new(arr))
}

fn load_account(p: &str, key: &[u8; 32]) -> Result<Account, String> {
    Ok(Account::from_pickle(AccountPickle::from_encrypted(p, key).map_err(err("BAD_ACCOUNT"))?))
}

fn load_session(p: &str, key: &[u8; 32]) -> Result<Session, String> {
    Ok(Session::from_pickle(SessionPickle::from_encrypted(p, key).map_err(err("BAD_SESSION"))?))
}

fn curve(k: &str) -> Result<Curve25519PublicKey, String> {
    Curve25519PublicKey::from_base64(k).map_err(err("BAD_KEY"))
}

fn message(kind: u8, body: &str) -> Result<OlmMessage, String> {
    let bytes = B64.decode(body).map_err(err("BAD_MESSAGE"))?;
    OlmMessage::from_parts(kind as usize, &bytes).map_err(err("BAD_MESSAGE"))
}

fn message_json(m: &OlmMessage) -> (usize, String) {
    let (kind, bytes) = m.to_parts();
    (kind, B64.encode(bytes))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Args {
    key: Option<String>,
    account: Option<String>,
    session: Option<String>,
    their_identity_key: Option<String>,
    their_one_time_key: Option<String>,
    count: Option<usize>,
    plaintext: Option<String>,
    kind: Option<u8>,
    body: Option<String>,
    message: Option<String>,
    public_key: Option<String>,
    signature: Option<String>,
}

fn need<T>(v: Option<T>, name: &'static str) -> Result<T, String> {
    v.ok_or_else(|| format!("MISSING_ARG: {name}"))
}

/// Dispatches one operation. `args` and the result are JSON.
pub fn call(op: &str, args: &str) -> Result<String, String> {
    let a: Args = serde_json::from_str(args).map_err(err("BAD_ARGS"))?;
    let out = match op {
        "createAccount" => create_account(&a),
        "identityKeys" => identity_keys(&a),
        "generateKeys" => generate_keys(&a),
        "sign" => sign(&a),
        "verify" => verify(&a),
        "outbound" => outbound(&a),
        "inbound" => inbound(&a),
        "matches" => matches(&a),
        "encrypt" => encrypt(&a),
        "decrypt" => decrypt(&a),
        _ => Err(format!("UNKNOWN_OP: {op}")),
    }?;
    Ok(out.to_string())
}

fn create_account(a: &Args) -> R {
    let key = pickle_key(need(a.key.as_deref(), "key")?)?;
    let account = Account::new();
    Ok(json!({ "account": account.pickle().encrypt(&key) }))
}

fn identity_keys(a: &Args) -> R {
    let key = pickle_key(need(a.key.as_deref(), "key")?)?;
    let account = load_account(need(a.account.as_deref(), "account")?, &key)?;
    let ik = account.identity_keys();
    Ok(json!({ "curve25519": ik.curve25519.to_base64(), "ed25519": ik.ed25519.to_base64() }))
}

/// New one-time keys (+ a fallback key) to upload. They are marked as
/// published at once; keys the server never received simply go unused.
fn generate_keys(a: &Args) -> R {
    let key = pickle_key(need(a.key.as_deref(), "key")?)?;
    let mut account = load_account(need(a.account.as_deref(), "account")?, &key)?;
    let count = a.count.unwrap_or(20).min(50);
    account.generate_one_time_keys(count);
    if account.fallback_key().is_empty() {
        account.generate_fallback_key();
    }
    let otks: serde_json::Map<String, Value> = account
        .one_time_keys()
        .into_iter()
        .map(|(id, k)| (id.to_base64(), Value::String(k.to_base64())))
        .collect();
    let fallback: serde_json::Map<String, Value> = account
        .fallback_key()
        .into_iter()
        .map(|(id, k)| (id.to_base64(), Value::String(k.to_base64())))
        .collect();
    account.mark_keys_as_published();
    Ok(json!({ "account": account.pickle().encrypt(&key), "oneTimeKeys": otks, "fallbackKey": fallback }))
}

fn sign(a: &Args) -> R {
    let key = pickle_key(need(a.key.as_deref(), "key")?)?;
    let account = load_account(need(a.account.as_deref(), "account")?, &key)?;
    let sig = account.sign(need(a.message.as_deref(), "message")?);
    Ok(json!({ "signature": sig.to_base64() }))
}

fn verify(a: &Args) -> R {
    let pk = Ed25519PublicKey::from_base64(need(a.public_key.as_deref(), "publicKey")?).map_err(err("BAD_KEY"))?;
    let sig = Ed25519Signature::from_base64(need(a.signature.as_deref(), "signature")?).map_err(err("BAD_SIGNATURE"))?;
    let ok = pk.verify(need(a.message.as_deref(), "message")?.as_bytes(), &sig).is_ok();
    Ok(json!({ "valid": ok }))
}

fn outbound(a: &Args) -> R {
    let key = pickle_key(need(a.key.as_deref(), "key")?)?;
    let account = load_account(need(a.account.as_deref(), "account")?, &key)?;
    let session = account
        .create_outbound_session(
            SessionConfig::version_1(),
            curve(need(a.their_identity_key.as_deref(), "theirIdentityKey")?)?,
            curve(need(a.their_one_time_key.as_deref(), "theirOneTimeKey")?)?,
        )
        .map_err(err("SESSION_FAILED"))?;
    Ok(json!({ "session": session.pickle().encrypt(&key), "sessionId": session.session_id() }))
}

/// First message from someone new (a pre-key message): creates the session and
/// uses up our one-time key, so the account pickle changes too.
fn inbound(a: &Args) -> R {
    let key = pickle_key(need(a.key.as_deref(), "key")?)?;
    let mut account = load_account(need(a.account.as_deref(), "account")?, &key)?;
    let body = B64.decode(need(a.body.as_deref(), "body")?).map_err(err("BAD_MESSAGE"))?;
    let pre = PreKeyMessage::from_bytes(&body).map_err(err("BAD_MESSAGE"))?;
    let result = account
        .create_inbound_session(
            SessionConfig::version_1(),
            curve(need(a.their_identity_key.as_deref(), "theirIdentityKey")?)?,
            &pre,
        )
        .map_err(err("SESSION_FAILED"))?;
    let plaintext = String::from_utf8(result.plaintext).map_err(err("BAD_PLAINTEXT"))?;
    Ok(json!({
        "account": account.pickle().encrypt(&key),
        "session": result.session.pickle().encrypt(&key),
        "sessionId": result.session.session_id(),
        "plaintext": plaintext,
    }))
}

/// Does this pre-key message belong to a session we already have?
fn matches(a: &Args) -> R {
    let key = pickle_key(need(a.key.as_deref(), "key")?)?;
    let session = load_session(need(a.session.as_deref(), "session")?, &key)?;
    let body = B64.decode(need(a.body.as_deref(), "body")?).map_err(err("BAD_MESSAGE"))?;
    let pre = PreKeyMessage::from_bytes(&body).map_err(err("BAD_MESSAGE"))?;
    Ok(json!({ "matches": pre.session_id() == session.session_id() }))
}

fn encrypt(a: &Args) -> R {
    let key = pickle_key(need(a.key.as_deref(), "key")?)?;
    let mut session = load_session(need(a.session.as_deref(), "session")?, &key)?;
    let m = session.encrypt(need(a.plaintext.as_deref(), "plaintext")?).map_err(err("ENCRYPT_FAILED"))?;
    let (kind, body) = message_json(&m);
    Ok(json!({ "session": session.pickle().encrypt(&key), "kind": kind, "body": body }))
}

fn decrypt(a: &Args) -> R {
    let key = pickle_key(need(a.key.as_deref(), "key")?)?;
    let mut session = load_session(need(a.session.as_deref(), "session")?, &key)?;
    let m = message(need(a.kind, "kind")?, need(a.body.as_deref(), "body")?)?;
    let bytes = session.decrypt(&m).map_err(err("DECRYPT_FAILED"))?;
    let plaintext = String::from_utf8(bytes).map_err(err("BAD_PLAINTEXT"))?;
    Ok(json!({ "session": session.pickle().encrypt(&key), "plaintext": plaintext }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn c(op: &str, v: Value) -> Value {
        serde_json::from_str(&call(op, &v.to_string()).unwrap()).unwrap()
    }

    #[test]
    fn two_people_talk() {
        let ka = B64.encode([7u8; 32]);
        let kb = B64.encode([9u8; 32]);
        let alice = c("createAccount", json!({"key": ka}))["account"].as_str().unwrap().to_string();
        let bob = c("createAccount", json!({"key": kb}))["account"].as_str().unwrap().to_string();
        let a_ik = c("identityKeys", json!({"key": ka, "account": alice}));
        let b_ik = c("identityKeys", json!({"key": kb, "account": bob}));
        let gen = c("generateKeys", json!({"key": kb, "account": bob, "count": 5}));
        let bob = gen["account"].as_str().unwrap().to_string();
        let otk = gen["oneTimeKeys"].as_object().unwrap().values().next().unwrap().as_str().unwrap().to_string();
        assert_eq!(gen["fallbackKey"].as_object().unwrap().len(), 1);

        // Signed key bundle verifies, a tampered one doesn't.
        let sig = c("sign", json!({"key": kb, "account": bob, "message": otk}))["signature"].as_str().unwrap().to_string();
        assert_eq!(c("verify", json!({"publicKey": b_ik["ed25519"], "message": otk, "signature": sig}))["valid"], true);
        assert_eq!(c("verify", json!({"publicKey": b_ik["ed25519"], "message": "x", "signature": sig}))["valid"], false);

        // Alice → Bob (pre-key message)
        let out = c("outbound", json!({"key": ka, "account": alice, "theirIdentityKey": b_ik["curve25519"], "theirOneTimeKey": otk}));
        let enc = c("encrypt", json!({"key": ka, "session": out["session"], "plaintext": "مرحبا"}));
        assert_eq!(enc["kind"], 0);
        let a_sess = enc["session"].as_str().unwrap().to_string();
        let inb = c("inbound", json!({"key": kb, "account": bob, "theirIdentityKey": a_ik["curve25519"], "body": enc["body"]}));
        assert_eq!(inb["plaintext"], "مرحبا");
        assert_eq!(inb["sessionId"], out["sessionId"]);
        let b_sess = inb["session"].as_str().unwrap().to_string();
        assert_eq!(c("matches", json!({"key": kb, "session": b_sess, "body": enc["body"]}))["matches"], true);

        // The one-time key is used up: the same pre-key message can't open a second session.
        let bob2 = inb["account"].as_str().unwrap().to_string();
        assert!(call("inbound", &json!({"key": kb, "account": bob2, "theirIdentityKey": a_ik["curve25519"], "body": enc["body"]}).to_string()).is_err());

        // Bob → Alice (normal message), then Alice decrypts.
        let reply = c("encrypt", json!({"key": kb, "session": b_sess, "plaintext": "هلا 👋"}));
        assert_eq!(reply["kind"], 1);
        let dec = c("decrypt", json!({"key": ka, "session": a_sess, "kind": 1, "body": reply["body"]}));
        assert_eq!(dec["plaintext"], "هلا 👋");

        // Wrong pickle key can't open the session; tampered ciphertext is rejected.
        assert!(call("decrypt", &json!({"key": kb, "session": a_sess, "kind": 1, "body": reply["body"]}).to_string()).is_err());
        let mut raw = B64.decode(reply["body"].as_str().unwrap()).unwrap();
        let last = raw.len() - 1;
        raw[last] ^= 1;
        let bad = c("encrypt", json!({"key": kb, "session": reply["session"], "plaintext": "x"}));
        let _ = bad;
        assert!(call("decrypt", &json!({"key": ka, "session": dec["session"], "kind": 1, "body": B64.encode(raw)}).to_string()).is_err());
    }

    #[test]
    fn rejects_bad_input() {
        assert!(call("nope", "{}").is_err());
        assert!(call("createAccount", "{\"key\":\"short\"}").is_err());
        assert!(call("createAccount", "not json").is_err());
    }
}

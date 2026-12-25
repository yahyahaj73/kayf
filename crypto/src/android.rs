use jni::objects::{JClass, JString};
use jni::sys::jstring;
use jni::JNIEnv;

/// Android entry point: expo.modules.kayfcrypto.KayfCryptoNative.call(op, args).
/// Errors become a Java RuntimeException with the error code as message.
#[no_mangle]
pub extern "system" fn Java_expo_modules_kayfcrypto_KayfCryptoNative_call<'l>(
    mut env: JNIEnv<'l>,
    _class: JClass<'l>,
    op: JString<'l>,
    args: JString<'l>,
) -> jstring {
    let result = (|| -> Result<String, String> {
        let op: String = env.get_string(&op).map_err(|e| e.to_string())?.into();
        let args: String = env.get_string(&args).map_err(|e| e.to_string())?.into();
        crate::call(&op, &args)
    })();
    match result {
        Ok(s) => match env.new_string(s) {
            Ok(js) => js.into_raw(),
            Err(_) => std::ptr::null_mut(),
        },
        Err(e) => {
            let _ = env.throw_new("java/lang/RuntimeException", e);
            std::ptr::null_mut()
        }
    }
}

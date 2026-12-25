use wasm_bindgen::prelude::*;

/// Web entry point. Throws a string error code on failure.
#[wasm_bindgen]
pub fn call(op: &str, args: &str) -> Result<String, JsValue> {
    crate::call(op, args).map_err(|e| JsValue::from_str(&e))
}

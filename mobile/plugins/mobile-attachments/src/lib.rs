//! Android attachment support for the phone app:
//! - Streams `content://` URIs returned by Android's file/photo picker into Neuron's attachments folder.
//! - Registers `ViewCompat.setOnReceiveContentListener` on the WebView so images pasted from Android keyboards
//!   (Samsung Keyboard, Gboard…) are staged and delivered to the active composer.
//!
//! The webview has no direct access to plugin commands: `mobile/src-tauri` calls [`MobileAttachments`] from its own
//! `import_attachments` command.

use std::path::Path;

use tauri::plugin::{Builder, TauriPlugin};
use tauri::{Manager, Runtime};

#[derive(Debug)]
pub enum Error {
    /// Not on Android.
    Unsupported,
    /// The picked content exceeds the configured byte limit (carries the file's display name).
    TooLarge(String),
    /// Error raised by the Kotlin plugin (message from Android).
    Plugin(String),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Unsupported => f.write_str("Android content URIs are only supported on Android"),
            Error::TooLarge(name) => write!(f, "file too large: {name}"),
            Error::Plugin(message) => f.write_str(message),
        }
    }
}

impl std::error::Error for Error {}

pub type Result<T> = std::result::Result<T, Error>;

/// Metadata of a `content://` URI copied by the Android plugin.
#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CopiedUri {
    pub name: String,
    pub mime: String,
    pub size: u64,
}

#[cfg(target_os = "android")]
pub struct MobileAttachments<R: Runtime>(tauri::plugin::PluginHandle<R>);

#[cfg(not(target_os = "android"))]
pub struct MobileAttachments<R: Runtime>(std::marker::PhantomData<fn() -> R>);

#[cfg(target_os = "android")]
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct CopyUriArgs<'a> {
    uri: &'a str,
    dest_path: &'a str,
    max_bytes: u64,
}

#[cfg(target_os = "android")]
fn plugin_error(err: tauri::plugin::mobile::PluginInvokeError) -> Error {
    let msg = err.to_string();
    if let Some(rest) = msg.split("TOO_LARGE:").nth(1) {
        let name = rest.trim().trim_end_matches('"').trim();
        return Error::TooLarge(name.to_string());
    }
    Error::Plugin(msg)
}

impl<R: Runtime> MobileAttachments<R> {
    /// Streams a `content://` URI to `dest`, failing with [`Error::TooLarge`] if it exceeds `max_bytes`.
    /// Blocking: call it off the async runtime.
    pub fn copy_uri(&self, uri: &str, dest: &Path, max_bytes: u64) -> Result<CopiedUri> {
        #[cfg(target_os = "android")]
        {
            let dest_path = dest
                .to_str()
                .ok_or_else(|| Error::Plugin("non UTF-8 destination path".into()))?;
            self.0
                .run_mobile_plugin::<CopiedUri>(
                    "copyUri",
                    CopyUriArgs {
                        uri,
                        dest_path,
                        max_bytes,
                    },
                )
                .map_err(plugin_error)
        }
        #[cfg(not(target_os = "android"))]
        {
            let _ = (uri, dest, max_bytes);
            Err(Error::Unsupported)
        }
    }
}

/// Access to [`MobileAttachments`] from an `AppHandle`, `App` or `Window`.
pub trait MobileAttachmentsExt<R: Runtime> {
    fn mobile_attachments(&self) -> &MobileAttachments<R>;
}

impl<R: Runtime, T: Manager<R>> MobileAttachmentsExt<R> for T {
    fn mobile_attachments(&self) -> &MobileAttachments<R> {
        self.state::<MobileAttachments<R>>().inner()
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("mobile-attachments")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let plugin = MobileAttachments(api.register_android_plugin(
                "dev.neuron.mobileattachments",
                "MobileAttachmentsPlugin",
            )?);
            #[cfg(not(target_os = "android"))]
            let plugin = {
                let _ = api;
                MobileAttachments::<R>(std::marker::PhantomData)
            };
            app.manage(plugin);
            Ok(())
        })
        .build()
}

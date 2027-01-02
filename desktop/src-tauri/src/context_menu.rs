//! Let WebView2 execute its own clipboard/IME commands, but never expose browser chrome.
use tauri::WebviewWindow;
use webview2_com::{
    ContextMenuRequestedEventHandler, take_pwstr,
    Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_11, ICoreWebView2ContextMenuRequestedEventArgs,
        COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND, COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_SEPARATOR,
    },
};
use windows::core::{BOOL, Interface, PWSTR, Result};

// WebView2 supplies unlocalized lower-camel-case names (not the translated labels).
fn allowed(name: &str, editable: bool, selection: bool) -> bool {
    if !editable {
        return selection && name == "copy";
    }
    matches!(
        name,
        "emoji" | "cut" | "copy" | "paste" | "pasteAsPlainText" | "pasteAsText"
            | "selectAll" | "writingDirection" | "spellCheck" | "undo" | "redo"
    )
}

// Retain separators only between retained actions, without changing the native order.
fn retained(items: &[Option<&str>], editable: bool, selection: bool) -> Vec<bool> {
    let mut keep = vec![false; items.len()];
    let mut pending_separator = None;
    let mut action_seen = false;
    for (i, item) in items.iter().enumerate() {
        match item {
            None if action_seen => pending_separator = Some(i),
            Some(name) if allowed(name, editable, selection) => {
                if let Some(separator) = pending_separator.take() {
                    keep[separator] = true;
                }
                keep[i] = true;
                action_seen = true;
            }
            _ => {}
        }
    }
    keep
}

fn filter(args: &ICoreWebView2ContextMenuRequestedEventArgs) -> Result<()> {
    // WebView2 callbacks run on the UI thread. All COM interfaces and returned
    // strings are used/freed within this callback.
    unsafe {
        let target = args.ContextMenuTarget()?;
        let (mut editable, mut selection) = (BOOL::default(), BOOL::default());
        target.IsEditable(&mut editable)?;
        target.HasSelection(&mut selection)?;
        if !editable.as_bool() && !selection.as_bool() {
            return args.SetHandled(true);
        }
        let items = args.MenuItems()?;
        let mut count = 0;
        items.Count(&mut count)?;
        let mut names = Vec::with_capacity(count as usize);
        for index in 0..count {
            let item = items.GetValueAtIndex(index)?;
            let mut kind = COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND(0);
            item.Kind(&mut kind)?;
            if kind == COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_SEPARATOR {
                names.push(None);
            } else {
                let mut name = PWSTR::null();
                item.Name(&mut name)?;
                names.push(Some(take_pwstr(name)));
            }
        }
        let borrowed: Vec<_> = names.iter().map(|name| name.as_deref()).collect();
        let keep = retained(&borrowed, editable.as_bool(), selection.as_bool());
        if !keep.iter().any(|value| *value) {
            return args.SetHandled(true);
        }
        for index in (0..count).rev() {
            if !keep[index as usize] {
                items.RemoveValueAtIndex(index)?;
            }
        }
        Ok(())
    }
}

pub fn install(window: &WebviewWindow) -> tauri::Result<()> {
    window.with_webview(|webview| {
        // The event registration lives as long as this single main webview.
        let result = unsafe {
            (|| -> Result<()> {
                let core: ICoreWebView2_11 = webview.controller().CoreWebView2()?.cast()?;
                let handler = ContextMenuRequestedEventHandler::create(Box::new(|_, args| {
                    if let Some(args) = args {
                        if let Err(error) = filter(&args) {
                            eprintln!("Notepad context menu: {error}");
                            // Fail closed rather than displaying unrelated browser commands.
                            args.SetHandled(true)?;
                        }
                    }
                    Ok(())
                }));
                let mut token = 0;
                core.add_ContextMenuRequested(&handler, &mut token)?;
                Ok(())
            })()
        };
        if let Err(error) = result {
            // DOM filtering still suppresses non-editing menus on older runtimes.
            eprintln!("Notepad context menu setup: {error}");
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn editable_menu_keeps_native_text_commands_not_browser_tools() {
        let items = [Some("emoji"), None, Some("cut"), Some("copy"), Some("paste"),
            Some("pasteAsPlainText"), Some("selectAll"), None, Some("writingDirection"),
            None, Some("moreTools"), Some("reload"), Some("print"), Some("saveAs")];
        assert_eq!(retained(&items, true, false),
            vec![true,true,true,true,true,true,true,true,true,false,false,false,false,false]);
    }
    #[test]
    fn plain_surface_has_no_menu_and_selected_read_only_text_gets_only_copy() {
        let items = [Some("back"), None, Some("copy"), None, Some("selectAll"), Some("moreTools")];
        assert_eq!(retained(&items, false, false), vec![false; 6]);
        assert_eq!(retained(&items, false, true), vec![false,false,true,false,false,false]);
    }
    #[test]
    fn no_duplicate_or_boundary_separators() {
        let items = [None, Some("cut"), None, Some("reload"), None, Some("paste"), None];
        assert_eq!(retained(&items, true, true), vec![false,true,false,false,true,true,false]);
    }
}

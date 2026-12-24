import React from "react";
import ReactDOM from "react-dom/client";
import App from "@/App";
import "./index.css";
import { QueryProvider } from "@/providers/QueryProvider";
import { ToasterRoot } from "@/components/common/error-toast/ErrorToast";
import { ThemeProvider } from "@/providers/ThemeProvider";
import { AppErrorBoundary } from "@/components/common/AppErrorBoundary";
import { AppContextMenu } from "@/components/common/context-menu/AppContextMenu";
import { WindowResizeHandles } from "@/components/layout/window-chrome/WindowResizeHandles";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";

// Detect and apply system theme synchronously before React renders
// This prevents flash of unstyled content on startup
const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
if (prefersDark) {
  document.documentElement.classList.add("dark");
}

// Fetch the bundled terminal font now rather than on first use. xterm's WebGL renderer caches each
// glyph it draws for good, so a weight that arrives after the first draw leaves fallback letters
// mixed into the text. Relies on index.css having no remote `@import`: one keeps the `@font-face`
// rules pending on the dev server, and `fonts.load` then silently matches nothing.
for (const weight of [400, 700]) {
  void document.fonts.load(`${weight} 13px "FiraCode Nerd Font Mono"`);
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryProvider>
      <ThemeProvider>
        <ToasterRoot />
        {/* Mounted here rather than inside App so it also covers the loading and
            Home screens, which App returns early for. */}
        <AppContextMenu />
        {/* Mounted alongside AppContextMenu for the same reason: the window must stay
            resizable on the loading and Home screens too. */}
        <WindowResizeHandles />
        <AppErrorBoundary>
          <App />
        </AppErrorBoundary>
      </ThemeProvider>
    </QueryProvider>
  </React.StrictMode>,
);

// The window starts hidden to avoid a flash of unstyled content. Never block
// React startup on this native IPC call: a failed or delayed window show must
// not leave a visible but empty webview.
void getCurrentWindow()
  .show()
  .catch((error: unknown) => {
    console.error("Failed to show the main window:", error);
  });

// Set by the backend while the window is minimized or covered, which WebView2 never notices on its
// own. `.window-hidden` in index.css pauses every animation. See `core/window_occlusion.rs`.
void listen<boolean>("window-hidden", (event) => {
  document.documentElement.classList.toggle("window-hidden", event.payload);
});

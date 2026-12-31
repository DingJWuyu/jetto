# The browser tab on macOS

Use [an isolated Mac desktop](NATIVE.md) on Apple silicon and Intel. Test the Edit menu and Command shortcuts with focus in the tab, the address box and the chat. Check full screen, the Dock and a detached chat.

The window uses a separate Chromium view for a website. [Window](../../.github/workflows/window.yml) runs the [browser flows](../../ui/test/e2e/README.md) with a loopback server and the pretend agent. Use a disposable account for manual checks.

1. Open a task, start a local site and visit it in the tab. Check the address, Back, Forward, Reload, zoom and Find. Switch tasks and restore the tab.
2. Open a project page, point to an element and check the picture and source in the chat. Ask the pretend agent about the visible page.
3. Check a download and its system dialog. Test Escape, copying selected text and a request for the clipboard. A website has no access to the Jetto bridge.
4. Open another window. Check focus and tab position when moving, resizing and returning to the task. Close the page and quit.

Keep results with the system version, display scale and flow name. Use test content in pictures.

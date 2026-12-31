# Linux desktop checks

Use a disposable desktop with a private account, session bus and display. Test X11 and Wayland separately. Record the distribution, compositor, scale and available tray or panel. The [package tests](TESTING.md) describe the supported distributions and installation checks.

## Build and start

[Build the unpacked program](../../README.md#build) or install a [Linux package](README.md). Check that the system allows a Chromium sandbox. On Ubuntu 24.04 the portable downloads can ask for permission. Test both choices in separate profiles as described in [TESTING.md](TESTING.md#check-permission-on-ubuntu-2404).

For the unpacked build, run these commands from the repository root on the disposable display.

```sh
box=$(mktemp -d)
JETTO_DATA="$box/data" target/window/jetto --fake
```

## Desktop

1. Type a message, check the answer and open a second window. Check the title bar buttons, drag, maximize and restore. On Wayland the compositor chooses the position.
2. Open the folder picker, choose a project, open the editor and try [the browser tab](BROWSER.md). Paste an image into a draft. Check the draft after closing the chat and starting again.
3. Test the tray with a panel and without one. Check notifications and their actions with the system service running. A second start with the same data folder should bring the app forward.
4. Quit and check that only the expected work remains. Use the [installed package checklist](TESTING.md#4-check-the-desktop) to check the actual sign-in entry in the disposable account.
5. Record the results for each session without personal paths or messages. Discard the test account after review.

[Window](../../.github/workflows/window.yml) runs the real window on private displays. [Window packages](../../.github/workflows/window-packages.yml) checks installed files and startup. The jobs use fresh data and pretend agents.

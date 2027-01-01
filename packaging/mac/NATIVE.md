# Check a local Jetto.app on a Mac

Use a disposable account on a Mac of the target architecture. The [build instructions](README.md) prepare, sign and check the app. [Testing a download](TESTING.md) covers Gatekeeper, the disk image and the install script.

## Check the bundle

From the repository root after the build, check the signature and run the speech program’s own test.

```sh
app=target/mac/window/Jetto.app
codesign --verify --deep --strict "$app"
node packaging/mac/oldest.mjs "$app"
node packaging/speech.mjs check "$app/Contents/MacOS/jetto-dictation"
```

## Check the desktop

Use a private data folder and the pretend agent. Keep the test folder for the second start.

```sh
box=$(mktemp -d)
JETTO_DATA="$box/first" "$app/Contents/MacOS/jetto" --fake
```

1. Add a disposable project, ask the agent to answer and leave a draft in a separate chat window. Quit and open the same folder again. Check both windows, the draft and the reply.
2. Start with `JETTO_DATA="$box/second"` and check that neither the chat nor its draft appears.
3. Press Command-Q twice during a task. Cancel the single confirmation and check that the task continues. Check Quit from the Dock with a separate chat open.
4. Check the red, yellow and green buttons, full screen, the menus, the Dock count and [the browser tab](BROWSER.md). Test the microphone on a machine with permission.
5. Record the macOS version, processor, display scale and results without personal paths. Discard the test account after review.

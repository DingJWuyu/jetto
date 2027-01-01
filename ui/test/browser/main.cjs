// A page of the demo in the same Chromium as Jetto. The test drives it over the DevTools pipe.
const { app, BrowserWindow } = require('electron')

let page
app.whenReady().then(async () => {
  app.dock?.hide()
  page = new BrowserWindow({
    show: false,
    // Chromium delivers wheel events beyond the native surface but does not scroll there.
    // Cover the desktop sizes used by the mouse tests, including on a smaller display.
    width: 1920, height: 1080, enableLargerThanScreen: true,
    // A hidden page still has to draw every frame, take input and fire its timers.
    webPreferences: { sandbox: true, offscreen: true, backgroundThrottling: false, spellcheck: false },
  })
  await page.loadURL('about:blank')
}).catch(error => {
  console.error(error)
  app.exit(1)
})

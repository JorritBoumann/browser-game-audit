## Game audit: 49/100 (D)

`fixtures/games/sloppy`

| Area | Score | Passed | Warnings | Failed |
| --- | ---: | ---: | ---: | ---: |
| Loading | 100 | 9 | 0 | 0 |
| Rendering | 85 | 3 | 2 | 0 |
| Frame rate | n/a | 0 | 0 | 0 |
| Input | 67 | 2 | 0 | 1 |
| Phone | 43 | 2 | 3 | 3 |
| Embedding | 46 | 2 | 1 | 2 |
| Pause and resume | 20 | 1 | 0 | 2 |
| Errors and hygiene | 86 | 2 | 2 | 0 |

### What to fix

- ❌ **Survives blocked storage** (`embedding.storage-blocked`): With localStorage blocked the game drew nothing: The operation is insecure.. _Wrap every localStorage and sessionStorage access in try/catch and fall back to memory. Browsers that block third-party storage throw on the first access, and an uncaught throw at startup leaves a blank frame._
- ❌ **Works from a subfolder** (`embedding.relative-paths`): Served from /games/some-game/ the game broke: /game.js could not be loaded. _Use relative URLs ("./game.js", not "/game.js"). With Vite set base: "./". Portals and itch.io serve your files from a folder you do not choose._
- ❌ **Game keys do not scroll the page** (`input.keys-scroll`): Pressing the arrow keys and Space scrolled the page by 630 pixels while the game had focus. _Call event.preventDefault() in the keydown handler for the keys the game uses (arrows, Space, and Tab if used)._
- ❌ **Pauses when the tab is hidden** (`lifecycle.pauses-when-hidden`): The game kept running when the page was told it is hidden (4.0% of the screen changing) and registers no visibilitychange, blur or pagehide listener. _Pause on visibilitychange (document.hidden) and on window blur. Otherwise the clock runs and the player loses while looking at another tab, and timers keep the device busy in the background._
- ❌ **Sound stops when the tab is hidden** (`lifecycle.audio-stops`): 1 audio source kept running after the page was hidden. _Call audioContext.suspend() (and pause media elements) when the page is hidden, and resume on return. Portals also require the game to be silent while an ad plays._
- ❌ **Viewport tag** (`mobile.viewport-meta`): No viewport tag with width=device-width. A phone lays the page out 1622 pixels wide and shrinks it to fit, so everything is tiny. _Add <meta name="viewport" content="width=device-width, initial-scale=1"> to the page head._
- ❌ **Fits a phone screen** (`mobile.fits-screen`): The canvas is laid out 1602 by 1202 pixels in a page 1622 pixels wide, on a 750 by 342 phone screen: part of the game is off screen. _Size the canvas to the window (100vw by 100dvh, or the largest box that keeps the aspect ratio) and give html and body overflow: hidden and no margin._
- ❌ **Dragging does not scroll the page** (`mobile.no-page-scroll`): Dragging a finger over the game scrolled the page by 82 pixels. _Set touch-action: none on the canvas (or on html and body for a full-screen game) so the browser does not scroll, zoom or navigate back while the player drags._
- ⚠️ **Playable by touch** (`mobile.touch`): Only mouse listeners are registered. A tap arrives as a click, but dragging and multi-touch will not work. _Add pointer events (pointerdown, pointermove, pointerup) for the main controls. They cover mouse, touch and pen with one code path. A keyboard-only game needs on-screen controls on a phone._
- ⚠️ **Fits the frame it is given** (`embedding.fits-frame`): In a 960 by 540 frame the game needs 1622 by 3324 pixels, so it is cut off or scrolls inside the frame. _Size the game from its own window (the frame), not from the screen or a fixed size. Portals choose the frame size, and it changes with the visitor's screen._
- ⚠️ **Canvas resolution matches its size** (`rendering.resolution`): The canvas draws 400 by 300 pixels into 1602 by 1202 on screen (0.25 drawn pixels per screen pixel, device pixel ratio 1). _The canvas is stretched: it draws fewer pixels than it covers, so the game looks blurry. Set canvas.width and height from its on-screen size times the device pixel ratio, and update them on resize._
- ⚠️ **Uses the available screen** (`rendering.fills-viewport`): The canvas (1602 by 1202) is larger than the 1280 by 720 window, so part of the game is off screen. _Scale the canvas to the window while keeping its aspect ratio. Portals show games at many sizes, and a fixed-size canvas is either cut off or tiny._
- ⚠️ **No blocking dialogs** (`hygiene.dialogs`): The game opened 1 browser dialog (alert: Welcome to my game!). _alert(), confirm() and prompt() freeze the page, look out of place, and are blocked in many embedded frames. Draw messages inside the game._
- ⚠️ **Pixel ratio is capped on phones** (`mobile.pixel-ratio`): On the phone profile (device pixel ratio 3) the canvas draws 0.25 pixels per screen pixel: 400 by 300. _The canvas is stretched on phones and looks blurry. Size it from its on-screen size times a capped device pixel ratio._
- ⚠️ **Page has a title and language** (`hygiene.page-basics`): The page is missing a title and a lang attribute. _Set <title> and <html lang="…">. The title is what shows in tabs, history and shares._
- ⚠️ **Usable with the phone held upright** (`mobile.portrait`): Held upright (342 by 750) the game is laid out 1602 pixels wide in a page 1368 wide and runs off the screen. _Handle resize and orientation change: refit the canvas to the new window size. If the game only works sideways, show a clear rotate hint that fits the upright screen._

### Portal size limits

- ✅ Poki: Within the limits (first download 8 MB): first download 3 kB, total 3 kB, 2 files.
- ✅ CrazyGames: Within the limits (first download 50 MB, total 250 MB, 1500 files): first download 3 kB, total 3 kB, 2 files.
- ✅ CrazyGames mobile homepage: Within the limits (first download 20 MB): first download 3 kB, total 3 kB, 2 files.
- ✅ GameSnacks: Within the limits (first download 15 MB): first download 3 kB, total 3 kB, 2 files.

_Frame rate was measured on a software renderer and is not part of the score._

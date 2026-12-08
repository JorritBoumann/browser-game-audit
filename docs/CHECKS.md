# Checks

Every check the audit can report: what it measures, how, and where the line is. Ids are stable, so you can skip one with `--skip` or look one up from `report.json`.

A check ends as **pass**, **warning**, **fail**, **info** (measured, no verdict) or **skipped**. The number after the title is its weight inside its category. How weights become a score is at the end.

The audit runs the game in Chromium in up to four ways: on a 1280 by 720 desktop window, on a phone held sideways (844 by 390, touch, pixel ratio 3), inside an iframe on another origin, and with storage blocked.

## Loading

| Id | Title | Weight | Measured how | Pass | Warning | Fail |
| --- | --- | ---: | --- | --- | --- | --- |
| `loading.first-frame` | Time to first frame | 2 | Screenshots of the game surface every 250 ms from navigation until it shows more than a flat colour | 3 s or less | up to 8 s | over 8 s, or never within 20 s |
| `loading.initial-size` | Download before gameplay | 3 | Bytes over the wire (after compression) for every request started before the game was in play | 8 MB or less | up to 20 MB | over 20 MB |
| `loading.total-size` | Total download | 1 | The same, up to the moment the page goes quiet | 50 MB or less | up to 250 MB | over 250 MB |
| `loading.requests` | Requests before gameplay | 1 | Number of requests started before gameplay | 100 or fewer | up to 300 | over 300 |
| `loading.compression` | Text files are compressed | 1 | JavaScript, JSON, CSS, HTML, SVG and Wasm responses over 20 kB without a `content-encoding` | all compressed | some are not | over 500 kB uncompressed |
| `loading.failed-requests` | No failed requests | 2 | Responses of 400 and up, and requests that failed outright | none | only a favicon, or only requests to other hosts | one of the game's own files |

`loading.compression` is **info** for a local folder: this tool serves it without compression, so there is nothing to judge.

`loading.first-frame` is **info** when a WebGL or WebGPU game takes over three seconds in a browser that draws on the CPU. Compiling shaders there takes seconds that a GPU does in milliseconds.

### Portal size limits

`portal.poki`, `portal.crazygames`, `portal.crazygames-mobile`, `portal.gamesnacks`: the measured first download, total and file count against each portal's published limit. Weight 0: they are listed next to the score and never change it. The limits, their sources and the date they were read are in [`src/portals.ts`](../src/portals.ts). Add your own with `budgets` in the config file.

## Rendering

| Id | Title | Weight | Measured how | Pass | Warning | Fail |
| --- | --- | ---: | --- | --- | --- | --- |
| `rendering.surface` | Game surface found | 0.5 | The largest visible canvas in any frame of the page | a canvas | | |
| `rendering.not-blank` | Draws a first frame | 3 | Share of pixels that differ from the most common colour, and the number of distinct colours | content within 20 s | | still one flat colour |
| `rendering.api` | Graphics API | 1 | Every `getContext` call and WebGPU adapter request the page makes | WebGPU, WebGL 2 or Canvas 2D | WebGL 1 only | every context request refused |
| `rendering.resolution` | Canvas resolution matches its size | 1 | Canvas backing size against its size on screen | 0.7 drawn pixels per screen pixel or more | fewer (stretched, blurry) | |
| `rendering.fills-viewport` | Uses the available screen | 1 | Canvas box against the window | spans the window in one direction, or covers 60% | smaller, or larger than the window | |

`rendering.surface` is **info** when there is no canvas: the page is then audited as a DOM game and screenshots cover the whole page.

A blank canvas is the failure this tool was built around. A WebGL game can clear to one colour forever without a single error, and every test that only looks for exceptions stays green.

## Frame rate

| Id | Title | Weight | Measured how | Pass | Warning | Fail |
| --- | --- | ---: | --- | --- | --- | --- |
| `performance.frame-rate` | Frame rate | 3 | Gaps between animation frames in the game's own frame, while keys are held, for `--seconds` | 95% of frames in 20 ms or less | up to 34 ms | slower |
| `performance.long-tasks` | Main thread stays free | 2 | `longtask` entries: time over 50 ms per task, as a share of the sample | 2% or less | up to 10% | more |
| `performance.memory` | JavaScript memory | 1 | `JSHeapUsedSize` from the DevTools protocol after the sample | 256 MB or less | up to 512 MB | more |

**On a machine without a GPU, frame rate and long tasks are info and the category reads "not measured".** A browser drawing on the CPU says nothing about a player's device, and a number that looks like a measurement but is not one is worse than none. The report names the renderer it ran on. Use `--trust-frame-rate` to score anyway.

GPU memory (textures, geometry) is not visible from outside the page and is not measured.

## Input

| Id | Title | Weight | Measured how | Pass | Warning | Fail |
| --- | --- | ---: | --- | --- | --- | --- |
| `input.start` | Starts with one click or key | 2 | Screenshot before and after: click the game, Enter, Space (or your `--start` steps) | the screen changed | nothing changed | |
| `input.keyboard` | Responds to the keyboard | 2 | Key listeners registered by the page; screen change while keys are held against idle | listens for keys | no listeners at all | |
| `input.keys-scroll` | Game keys do not scroll the page | 2 | `defaultPrevented` on arrow keys and Space, and the page's scroll position after pressing them | cancelled | not cancelled, nothing to scroll here | the page scrolled |
| `input.methods` | Input methods | info | Which of keyboard, pointer, touch and gamepad the page listens for | | | |

`input.keyboard` is **info** for a game with pointer listeners and no key listeners: it is played with the mouse or by touch.

Listeners are counted only when the page's own scripts add them. Automation tools inject helpers that add listeners too.

If `input.start` warns, the audit is probably looking at a menu, and everything measured "during play" describes that menu. Tell it how to start your game with `--start`.

## Phone

Runs on the phone profile. This is Chromium emulating a phone's screen, touch and pixel density. It is not Safari: check a real iPhone as well.

| Id | Title | Weight | Measured how | Pass | Warning | Fail |
| --- | --- | ---: | --- | --- | --- | --- |
| `mobile.renders` | Draws on a phone | 3 | As `rendering.not-blank`, on the phone profile | content within 20 s | | flat colour |
| `mobile.viewport-meta` | Viewport tag | 2 | `<meta name="viewport">` with `width=device-width` | present | | missing |
| `mobile.fits-screen` | Fits a phone screen | 2 | Canvas box and page scroll size against the viewport | fits, covers half or more | page scrolls, or covers less than half | canvas runs off screen |
| `mobile.touch` | Playable by touch | 3 | Touch and pointer listeners; screen change during a drag | touch or pointer listeners | mouse listeners only | no pointer input at all |
| `mobile.no-page-scroll` | Dragging does not scroll the page | 2 | Scroll position before and after a finger drag over the game | unchanged | | the page scrolled |
| `mobile.tap-starts` | A tap starts the game | 1 | As `input.start`, with a tap | the screen changed | nothing changed | |
| `mobile.pixel-ratio` | Pixel ratio is capped on phones | 1 | Drawn pixels per screen pixel on a 3x screen | 0.7 to 2.2 | above 2.2 (wasteful) or below 0.7 (blurry) | |
| `mobile.frame-rate` | Frame rate on the phone profile | 3 | As `performance.frame-rate`, while a finger drags | as desktop | as desktop | as desktop |
| `mobile.portrait` | Usable with the phone held upright | 0.5 | Viewport switched to upright: does the game still fit the width | fits | runs off screen | |

`mobile.frame-rate` runs on the audit machine's hardware with a phone-sized screen. It tells you about the cost of your pixel ratio, not about a phone's GPU.

## Embedding

Portals put your game in an iframe on their own site, in a folder they choose, in browsers that may block storage for third-party frames.

| Id | Title | Weight | Measured how | Pass | Warning | Fail |
| --- | --- | ---: | --- | --- | --- | --- |
| `embedding.loads-in-iframe` | Runs inside an iframe on another site | 3 | A portal-like page on another origin frames the game at 960 by 540 | first frame drawn | | nothing drawn, or the host forbids framing |
| `embedding.fits-frame` | Fits the frame it is given | 2 | Canvas and scroll size inside that frame | fits | cut off or scrolls | |
| `embedding.keys-in-frame` | Keys reach the game and stay there | 2 | After one click on the game: do key events arrive in its frame, and does the outer page scroll | arrive, no scroll | do not arrive | outer page scrolls |
| `embedding.storage-blocked` | Survives blocked storage | 2 (3 when blank) | `localStorage` and `sessionStorage` throw on access | draws, no errors | draws, throws | draws nothing |
| `embedding.relative-paths` | Works from a subfolder | 2 (3 when broken) | A local folder is served again under `/games/some-game/`; for a URL, the page is scanned for root-absolute `src` and `href` | loads and draws | root-absolute URLs found | breaks in the subfolder |

When the host forbids framing, the report quotes the header that does it (`X-Frame-Options` or `frame-ancestors`).

If the game draws nothing when opened directly, the embedding checks are skipped. One cause should produce one failure.

## Pause and resume

The tab is not really hidden, because a hidden tab cannot be screenshotted. The page is told it is hidden through the same events and properties a real tab switch produces.

| Id | Title | Weight | Measured how | Pass | Warning | Fail |
| --- | --- | ---: | --- | --- | --- | --- |
| `lifecycle.pauses-when-hidden` | Pauses when the tab is hidden | 2 | Screen change over 600 ms after `visibilitychange`, `blur` and `pagehide` | clearly less movement than before | still moving, but the game listens for these events | still moving, no listeners |
| `lifecycle.audio-stops` | Sound stops when the tab is hidden | 2 | State of every `AudioContext`, and playing media elements, after hiding | none running | | something still playing |
| `lifecycle.resumes` | Resumes after returning | 1 | Visible again, then a click and Enter, Space, Escape, P in turn | moving again | still not moving | |

These are **info** when the game was not animating before the test, or has no sound.

## Errors and hygiene

| Id | Title | Weight | Measured how | Pass | Warning | Fail |
| --- | --- | ---: | --- | --- | --- | --- |
| `hygiene.errors` | No JavaScript errors | 3 | Uncaught exceptions and `console.error` during the whole desktop run | none | logged errors | uncaught exceptions |
| `hygiene.dialogs` | No blocking dialogs | 1 | `alert`, `confirm`, `prompt` | none | any | |
| `hygiene.third-party` | Requests to other hosts | 1 | Hosts contacted other than the game's own site | none | any; ad and analytics hosts are named | |
| `hygiene.page-basics` | Page has a title and language | 0.5 | `<title>` and `<html lang>` | both | one missing | |
| `hygiene.https` | Served over HTTPS | 2 | The URL's scheme (remote targets only) | https | | http |

## The score

1. A pass counts 1, a warning 0.5, a fail 0, times the check's weight. Info and skipped checks do not count.
2. A category's score is the weighted mean of its checks, 0 to 100.
3. The total is the weighted mean of the categories that have a score:

   | Loading | Rendering | Frame rate | Input | Phone | Embedding | Pause and resume | Errors and hygiene |
   | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
   | 20 | 15 | 15 | 10 | 15 | 12 | 6 | 7 |

4. A failed check of weight 3 or more caps the total at 49. A game that draws nothing, cannot be touched on a phone, or breaks when embedded is not a C.
5. A category whose main measurement could not be scored has no score and is left out of the total. That is the frame-rate category on a machine without a GPU.

Grades: A from 90, B from 75, C from 60, D from 45, F below.

The weights are a judgement, written down so you can disagree with it. The checks are the useful part: read the failures, not the number.

# browser-game-audit

Lighthouse for browser games. Point it at a game and it opens the game in a real browser, plays it for a few seconds, and writes a scored report on what a player and a portal will run into.

```bash
game-audit https://example.com/my-game/
game-audit ./dist --min-score 80
```

![The report for a game with problems](docs/sloppy-game-report.png)

Lighthouse measures web pages. A game is one canvas, so Lighthouse tells you almost nothing about it. A game fails in its own ways: it draws a flat colour without throwing an error, it breaks when a portal serves it from a subfolder, the arrow keys scroll the page it is embedded in, it keeps playing music in a background tab, it cannot be touched on a phone. This tool checks for those.

## What it checks

40 checks in eight areas. Each one says what was measured, with numbers, and what to do about it.

| Area | Examples |
| --- | --- |
| **Loading** | Megabytes downloaded before the player can play, split from what loads later. Time to first frame. Failed and uncompressed files. |
| **Rendering** | Whether the canvas shows anything at all. Graphics API in use. Stretched or undersized canvas. |
| **Frame rate** | Frame pacing and main-thread stalls while keys are held. JavaScript memory. |
| **Input** | Starts with one click or key. Game keys that leak through and scroll the page. |
| **Phone** | Viewport tag, fit, touch input, drag that scrolls the page, uncapped pixel ratio, upright screen. |
| **Embedding** | Runs in an iframe on another origin. Survives blocked storage. Works from a subfolder. Keys reach the frame. |
| **Pause and resume** | Stops, goes silent and comes back when the tab is hidden. |
| **Errors and hygiene** | Uncaught errors, blocking dialogs, requests to other hosts. |

It also compares the measured download with the published size limits of Poki, CrazyGames and GameSnacks.

Every check, how it is measured and where the thresholds are: [docs/CHECKS.md](docs/CHECKS.md).

![Findings with advice](docs/findings.png)

## Install

You need Node.js 22.18 or later.

```bash
npm install --save-dev github:JorritBoumann/browser-game-audit
npx playwright install chromium
```

Then:

```bash
npx game-audit ./dist
```

The target is a URL, or a folder with an `index.html`. A folder is served locally for the audit, and served a second time from a subfolder to see whether the game survives that.

Reports go to `./audit-report/`: `report.html` (one self-contained file), `report.json`, `report.md`, `badge.svg` and screenshots of what the audit saw.

## In CI

```yaml
- run: npm ci && npm run build
- uses: JorritBoumann/browser-game-audit@main
  with:
    target: dist
    min-score: 80
```

The step writes the report to the job summary, uploads it as an artifact, and fails when the score is under `min-score`. Outputs: `score` and `grade`.

## Options

```
--out <folder>        Where to write the report. Default: ./audit-report
--no-files            Print the terminal report only.
--json                Print the report as JSON.
--verbose             List the checks that passed too.
--min-score <n>       Exit with code 1 when the score is below n.
--profiles <list>     desktop, phone or both. Default: both.
--start <steps>       How to get into gameplay. Default: click, Enter, Space.
                      Steps: click, click:X:Y (0 to 1), key:NAME, wait:MILLISECONDS
--keys <list>         Keys held while measuring. Default: arrows, W A S D, Space.
--seconds <n>         Seconds of play sampled for frame rate. Default: 5.
--skip <ids>          Check ids to leave out.
--no-embed            Leave out the iframe, blocked-storage and subfolder checks.
--channel <name>      chromium (default), chrome or msedge.
--headed              Show the browser window.
```

The same settings can live in `game-audit.config.json` next to your game. See [game-audit.config.example.json](game-audit.config.example.json). Add your own portal limits there under `budgets`.

**If your game does not start with a click, Enter or Space, tell the audit how.** Otherwise it measures your menu and says so:

```bash
game-audit ./dist --start "click:0.5:0.8,wait:1000,key:KeyX"
```

## As a library

```ts
import { audit, markdownReport } from 'browser-game-audit';

const report = await audit({ target: './dist', profiles: ['desktop'] });
console.log(report.score, report.checks.filter((check) => check.status === 'fail'));
```

For a coding agent, `game-audit ./dist --json` gives a list of failed checks with ids, measurements and advice: a ready-made list of what to fix next.

## What it cannot tell you

- **Whether the game is fun.** It checks that a game works where it will be played, not that anyone wants to play it.
- **Frame rate without a GPU.** On a CI runner the browser draws on the CPU. The audit then reports frame times without a verdict and leaves the area out of the score, because a number that looks like a measurement and is not one is worse than none. Run it on a machine with a GPU to score frame rate.
- **Safari.** The phone profile is Chromium with a phone's screen, touch and pixel density. Test on a real iPhone too.
- **Anything behind your start screen that it cannot reach.** If `input.start` warns, give it `--start` steps.
- **GPU memory.** Not visible from outside the page.

The score is a weighted judgement, and the weights are written down in [docs/CHECKS.md](docs/CHECKS.md) so you can disagree with them. The list of failures is the useful part.

## How it works

The audit runs Chromium through Playwright, four times: a desktop window, a phone held sideways, inside an iframe on another origin, and with storage blocked.

- Downloads are recorded through the DevTools protocol, with compressed and uncompressed sizes, and split at the moment gameplay starts.
- What the game shows is read from screenshots of the game canvas. The page cannot reliably read back its own WebGL pixels, and a frame on another origin cannot be read at all.
- A small script injected before the game's own code observes without changing anything: which graphics contexts the game asks for, which events it listens to, whether it cancels game keys, what its audio contexts are doing, and how evenly animation frames arrive.
- Hiding the tab is simulated with the same events and properties a real tab switch produces.

It has 30 tests. They run the audit against five small games in [`fixtures/games`](fixtures/games), each built to fail in one of the ways real games do.

## Examples

- [Beacon Run](examples/beacon-run/report.md), the game in my [AI browser game starter](https://github.com/JorritBoumann/ai-browser-game-starter): 100.
- [A game that works on its author's laptop and nowhere else](examples/sloppy-game/report.md): 49, with eight failures.

Beacon Run did not start at 100. The first audit of it found two real problems. With WebGPU forced on in a browser with no GPU, the game drew nothing: the adapter ran on the CPU and dropped its device mid-frame. And when paused, part of the scene kept animating. Both are fixed in the starter. Auditing my other games then showed where this tool itself was wrong (it failed a 3D game for shader compile time on a CPU renderer, and blamed a game for a font host my network blocked), and those are fixed here.

## Where this comes from

I build browser games with AI agents and work on [Stateloop](https://stateloop.ai), where we pay browser game developers when their gameplay trains robots. I look at a lot of other people's browser games, and the same handful of problems keeps a good game from running where it needs to run. This is the checklist, automated. Claude Code wrote the code.

## Licence

MIT.

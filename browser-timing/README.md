# Timing in the browser

Measures how long the layout (`layoutDiscreteSearch`) and the overlap detection
(`findOcclusions`) take where the app really runs: in Chrome and in Firefox, and
in Chrome with the processor slowed down. The same code is also timed in the
test runner, which is where the thesis first took its numbers, and in plain
Node, so the columns can be compared.

## Running it

With the dependencies installed (`npm ci`):

```
node browser-timing/run.mjs --quick    # a couple of minutes: checks that everything works
node browser-timing/run.mjs            # the measurement: twenty minutes or so
```

It needs Node 18 or later, Chrome (Chromium, Edge or Brave also do) and Firefox.
The browsers are found on their own; if one is not, say where it is with
`--chrome <path>` or `--firefox <path>`. `--help` lists the other options.

For numbers worth keeping, close other programs, keep a laptop plugged in, and
leave the machine alone while it runs.

On Windows with WSL, run it inside WSL, where the project is, and have both
browsers there, so that everything is measured in the same system. Chrome has to
be the one installed in that Linux, because the script holds a pipe to it. For
Firefox, Mozilla's build for Linux can be unpacked in any folder and given with
`--firefox <path>`; nothing has to be installed. If the Linux has no Firefox,
the script falls back on the Firefox of Windows, hidden and with a temporary
profile, and the report says "(on Windows)": those numbers then come from a
different system than the rest.

The report is printed at the end and saved in `browser-timing/results/`, as a
`.md` to read and a `.json` with every number. An environment that fails does
not stop the others: it is listed under "Failed" with the reason.

## What is measured

**The diagrams.** The five examples the app ships, and four synthetic diagrams
of 10, 20, 40 and 80 entities (51, 104, 211 and 424 elements): entities with
three attributes each, joined in a chain, with one more relationship every three
entities. All of them are built by the app's own pipeline, the way the layout
tests build theirs (`test/app/util/layout/fixtures.ts`), and every environment
receives the same file.

**The layout.** One call of `layoutDiscreteSearch` with the default parameters.
Two tables:

- _time of one call_: the median of 21 samples, taken after the code has run for
  a moment (150 ms), as it has in a session where the layout has already been
  used a few times;
- _the first call on a freshly loaded page_: the page (for Node, the process) is
  loaded again for every call, with the scripts under an address the browser has
  not seen before, so nothing is compiled or optimised yet. This is what the
  first click costs. Three loads in each round.

**The overlap detection.** One pass from the nodes to the marks, as in
`test/app/util/layout/occlusionExamples.test.ts`, on the five examples in two
states: after a layout ("ordered"), and with every element where the app first
puts it ("default").

**The environments.**

| id                                    | what it is                                                                   |
| ------------------------------------- | ---------------------------------------------------------------------------- |
| `jest`                                | inside a Jest test, where the thesis first measured                          |
| `node`                                | plain Node, without the test runner                                          |
| `chrome`                              | Chrome at full speed                                                         |
| `firefox`                             | Firefox at full speed (a different JavaScript engine)                        |
| `chrome-4x`, `chrome-6x`, `chrome-8x` | Chrome with "CPU throttling" at 4, 6 and 8 times, the switch of its DevTools |

Node and the browsers run the very same files: `timed.ts` and what it imports,
compiled one to one with the project's TypeScript, not bundled or minified. The
browsers run hidden (`--headed` shows them), each with a temporary profile, and
get the page from a server that only this machine can reach.

In the slowed runs the warm-up and the samples last as many times longer, so
that they hold as many calls as at full speed and the engine has optimised the
code just as far. What differs is then only the speed of the processor.

**The rounds.** All of the above is done three times, each time in a browser or
a process started anew, and the report gives the median of the three; for the
first call, the median of the nine loads. An engine does not always settle on
the same speed for the same code, so a single run can land on a fast or a slow
one.

## Reading the report

- _clock step_ is the finest step each environment's clock takes. Short calls
  are repeated within a sample so that it does not matter.
- _fixed arithmetic_ is a loop of integer multiplications, timed at the start
  and at the end of each environment. If the two differ by more than 15%, or if
  one round's differ that much from another's, the report gives them all:
  something else was using the processor. The medians over the rounds make up
  for one odd round. For the slowed runs it also gives the slowdown that was
  actually obtained.
- _clock of this Linux_ only appears inside WSL. There the clock of Linux does
  not always keep Windows' time: on the machine this was written for it ran 6%
  slow for a while, 2% slow later and in step after that, and what it measured
  came out short by as much. So while each environment is measured, the script
  compares the clock of Linux with Windows' stopwatch every two seconds, and
  multiplies that environment's times by what it finds. The column gives the
  difference. Windows' stopwatch is taken as right; on that machine it kept
  step with the clock of another computer.
- A `*` marks a layout whose refinement stage reached its 250 ms limit and
  stopped early in at least a quarter of the samples, which is what the limit
  is for once the processor is slow. The note under the table says in how many
  samples, and in how many of them the layout came out different from the one a
  run without the limit gives. Where it happened in fewer samples, a second
  note lists them without a mark. The limit goes by the calendar clock
  (`Date.now`), so a call also stops early if that clock is set forward under
  it, which inside WSL can happen every half minute.
- If the rounds differ by more than a quarter for some number, the report lists
  it: take that number as less certain. A round in which the fixed arithmetic
  was slower too does not count: there the whole machine was slower, which the
  warning above already says.
- The report says whether every environment produced the same layout.

## What is not measured

- What the browser does around the algorithm: measuring the attribute labels
  before the layout, and drawing the diagram again after it.
- Safari.

## The runs behind the thesis

`results/` keeps the two reports the thesis takes its times from. Both measured
commit `e4d1ac2` on 13 December 2026, with the default options. The chapter on
the implementation gives the laptop's times, the slower of the two machines, and
the annex on the measurement gives the desktop's.

| report            | machine                                                         | browsers                                    |
| ----------------- | --------------------------------------------------------------- | ------------------------------------------- |
| `20261213-183749` | laptop: Intel Core i7-10850H, Ubuntu 26.04                      | Chrome 159, Firefox 154                     |
| `20261213-183228` | desktop: AMD Ryzen 5 7600X, Ubuntu 24.04 in WSL 2 on Windows 11 | Chrome 157, Firefox 161, both in that Linux |

`20261213-172158` is an earlier run on the desktop, with Firefox on the Windows
side. The thesis does not use it. It is kept for what it shows: the same version
of Firefox took 4% to 13% longer per call inside WSL than on Windows, so the two
systems should not be mixed in one measurement.

## Notes

- The script that made the synthetic diagrams for the thesis was not kept, so
  `prepare.jest.ts` rebuilds them from the description. The number of elements
  matches for every size; which entities the extra relationships join is a
  guess.
- To know when the refinement stops early, the run counts how often the layout
  reads the clock (`Date.now`), which it only does to check its time limit. That
  adds one function call per reading, a few dozen per layout.
- Nothing is installed and no project file is touched. `prepare.jest.ts` is not
  picked up by `npm test`.
- The report names the commit that was measured. In a copy of the code that is
  not a git checkout, say what it is with `--code <text>`.
- A Firefox installed as a snap is handled. For another sandboxed Firefox that
  cannot read the temporary folder, pass `--firefox-profile-root <dir>` with a
  folder it can read.

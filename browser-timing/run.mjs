#!/usr/bin/env node
/**
 * Times the layout and the overlap detection in the test runner, in plain Node
 * and in real browsers, on this machine, and prints one report.
 *
 *   node browser-timing/run.mjs            the full run (twenty minutes or so)
 *   node browser-timing/run.mjs --quick    a short run, to check everything works
 *   node browser-timing/run.mjs --help     the options
 *
 * Needs nothing beyond the project's own dependencies, plus the browsers.
 * See README.md for what is measured and how.
 */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(HERE, "..");
const require = createRequire(import.meta.url);

const USAGE = `Usage: node browser-timing/run.mjs [options]

  --quick                 few samples: checks that every environment works (a minute or two)
  --skip <ids>            environments to leave out, comma separated:
                          jest, node, chrome, firefox, chrome-4x, chrome-6x,
                          chrome-8x
  --throttle <rates>      how many times slower to make Chrome, comma separated
                          (default: 4,6,8); "none" to leave the slowed runs out
  --chrome <path>         the Chrome (or Chromium, Edge, Brave) program to use
  --firefox <path>        the Firefox program to use
  --headed                show the browser windows instead of running them hidden
  --rounds <n>            how many times to do everything, each time in a newly
                          started browser or process (default: 3)
  --samples <n>           samples per round in the main tables (default: 21)
  --loads <n>             fresh page loads per diagram and round for the
                          first-call times (default: 3); 0 to leave those out
  --timeout <minutes>     how long one environment may take (default: 30)
  --firefox-profile-root <dir>
                          where to create Firefox's temporary profile, for a
                          sandboxed Firefox that cannot read the default place
  --chrome-arg <arg>      an extra argument for Chrome; may be repeated
  --work-dir <dir>        where to put the intermediate files, and keep them
  --code <text>           what to call the version of the code in the report,
                          when this copy is not a git checkout
  -h, --help              this text
`;

const fail = (message) => {
  console.error(`\n${message}\n`);
  process.exit(1);
};

let values;
try {
  ({ values } = parseArgs({
    options: {
      quick: { type: "boolean" },
      skip: { type: "string" },
      throttle: { type: "string" },
      chrome: { type: "string" },
      firefox: { type: "string" },
      headed: { type: "boolean" },
      rounds: { type: "string" },
      samples: { type: "string" },
      loads: { type: "string" },
      timeout: { type: "string" },
      "firefox-profile-root": { type: "string" },
      "chrome-arg": { type: "string", multiple: true },
      "work-dir": { type: "string" },
      code: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  }));
} catch (error) {
  fail(`${error.message}\n\n${USAGE}`);
}
if (values.help) {
  console.log(USAGE);
  process.exit(0);
}

const numberOf = (text, name, least) => {
  const number = Number(text);
  if (text.trim() === "" || !Number.isFinite(number) || number < least)
    fail(`--${name} needs a number of at least ${least}, got "${text}".`);
  return number;
};

const measureOptions = values.quick
  ? { samples: 5, minSampleMs: 5, warmupMs: 30, maxCaseMs: 3000 }
  : {};
if (values.samples !== undefined)
  measureOptions.samples = Math.round(numberOf(values.samples, "samples", 1));

const loads =
  values.loads !== undefined
    ? Math.round(numberOf(values.loads, "loads", 0))
    : values.quick
    ? 1
    : 3;
const rounds =
  values.rounds !== undefined
    ? Math.round(numberOf(values.rounds, "rounds", 1))
    : values.quick
    ? 1
    : 3;
const timeoutMs = numberOf(values.timeout ?? "30", "timeout", 1) * 60_000;
const skipped = new Set(
  (values.skip ?? "")
    .split(",")
    .map((id) => id.trim().toLowerCase())
    .filter(Boolean),
);
const throttle = (values.throttle ?? "4,6,8").trim().toLowerCase();
const rates =
  throttle === "none" || throttle === ""
    ? []
    : throttle
        .split(",")
        .map((rate) => numberOf(rate, "throttle", 1))
        .filter((rate) => rate > 1);

// --- what has to be in place -------------------------------------------------

const need = (relative, hint) => {
  if (!fs.existsSync(path.join(APP, relative)))
    fail(`Cannot find ${relative} in ${APP}.\n${hint}`);
};
const WRONG_BRANCH =
  "This checkout does not have the layout code. Switch to the branch with the\n" +
  "thesis work (feat/diagram-editing-tools) and run this again.";
const NOT_INSTALLED = "Install the dependencies first: npm ci";
need("src/app/util/layout/index.ts", WRONG_BRANCH);
need("src/app/util/occlusion.ts", WRONG_BRANCH);
need("test/app/util/layout/fixtures.ts", WRONG_BRANCH);
need("node_modules/jest/bin/jest.js", NOT_INSTALLED);
need("node_modules/typescript/package.json", NOT_INSTALLED);
need(
  "src/ERDoc/parser/peggy/generated.js",
  "Generate the parser first: npm run build:parser",
);

// --- Windows' programs, from a Linux that runs inside Windows (WSL) -----------

const IN_WSL = process.platform === "linux" && /microsoft/i.test(os.release());
const WINDOWS_DRIVE = "/mnt/c";
const WINDOWS_CMD = `${WINDOWS_DRIVE}/Windows/System32/cmd.exe`;
const WINDOWS_POWERSHELL = `${WINDOWS_DRIVE}/Windows/System32/WindowsPowerShell/v1.0/powershell.exe`;

/** WSL can start a program of Windows, but cannot hold extra pipes to it. */
const isWindowsProgram = (binary) => IN_WSL && /\.exe$/i.test(binary);

const outputOf = (command, args) => {
  const result = spawnSync(command, args, {
    // Windows' programs complain when started from a Linux folder
    cwd: IN_WSL ? WINDOWS_DRIVE : undefined,
    encoding: "utf8",
    timeout: 30_000,
  });
  return result.status === 0 ? result.stdout.trim() : undefined;
};

const windowsVersion = () =>
  /Version ([\d.]+)/.exec(
    outputOf(WINDOWS_CMD, ["/d", "/c", "ver"]) ?? "",
  )?.[1];

/** A Linux path the way Windows writes it. */
const windowsPath = (linuxPath) => {
  const shown = outputOf("wslpath", ["-w", linuxPath]);
  if (!shown)
    throw new Error(`Could not turn ${linuxPath} into a Windows path.`);
  return shown;
};

/** Windows' folder for temporary files, the way Linux sees it. */
const windowsTemp = () => {
  const shown = outputOf(WINDOWS_CMD, ["/d", "/c", "echo %TEMP%"]);
  const here = shown ? outputOf("wslpath", ["-u", shown]) : undefined;
  if (!here || !fs.existsSync(here))
    throw new Error(
      "Could not find Windows' folder for temporary files. Say where to " +
        "create Firefox's profile, on a Windows drive, with " +
        "--firefox-profile-root <dir>.",
    );
  return here;
};

/**
 * The address under which a program of Windows reaches a server in this Linux:
 * 127.0.0.1 when the two share their network ("mirrored"), localhost otherwise.
 */
const hostForWindows = () =>
  outputOf("wslinfo", ["--networking-mode"]) === "mirrored"
    ? "127.0.0.1"
    : "localhost";

/**
 * Ends the programs of Windows with this name whose command line holds the
 * mark. Ending the Linux side of such a program does not always end the
 * program, and its process id on Windows is not known here. The mark is the
 * name of a folder this script has just created, so nothing else can carry it.
 */
const endWindowsProgram = (name, mark) => {
  const script =
    `Get-CimInstance Win32_Process | Where-Object { $_.Name -eq '${name}' ` +
    `-and $_.CommandLine -like '*${mark}*' } | ForEach-Object { ` +
    "Stop-Process -Id $_.ProcessId -Force }";
  spawnSync(
    WINDOWS_POWERSHELL,
    [
      "-NoProfile",
      "-NonInteractive",
      "-EncodedCommand",
      Buffer.from(script, "utf16le").toString("base64"),
    ],
    { cwd: WINDOWS_DRIVE, stdio: "ignore", timeout: 30_000 },
  );
};

/**
 * Windows' stopwatch, read from this Linux.
 *
 * A Linux inside Windows does not always keep Windows' time. On the machine
 * this was written for its clock ran 6% slow for a while and 2% slow later,
 * and every time measured with it came out short by as much. Windows' own
 * stopwatch kept step with a clock outside the machine, so it is the
 * reference here: a PowerShell stays open and answers with the stopwatch each
 * time it is sent a line.
 */
const startOutsideClock = async () => {
  if (!IN_WSL || !isFile(WINDOWS_POWERSHELL)) return undefined;
  const script =
    "while ($true) { $line = [Console]::In.ReadLine(); " +
    "if ($line -eq $null) { break }; [Console]::Out.WriteLine(('{0} {1}' -f " +
    "[Diagnostics.Stopwatch]::GetTimestamp(), " +
    "[Diagnostics.Stopwatch]::Frequency)) }";
  const child = track(
    spawn(
      WINDOWS_POWERSHELL,
      [
        "-NoProfile",
        "-NonInteractive",
        "-EncodedCommand",
        Buffer.from(script, "utf16le").toString("base64"),
      ],
      { cwd: WINDOWS_DRIVE, stdio: ["pipe", "pipe", "ignore"] },
    ),
  );
  child.on("error", () => {});
  child.stdin.on("error", () => {});

  const waiting = [];
  let buffered = "";
  // once an answer has been given up on, the answers no longer match the
  // questions, and no reading can be trusted
  let lost = false;
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffered += chunk;
    let end;
    while ((end = buffered.indexOf("\n")) >= 0) {
      waiting.shift()?.(buffered.slice(0, end).trim());
      buffered = buffered.slice(end + 1);
    }
  });
  const once = (patienceMs) =>
    new Promise((resolve) => {
      if (lost || hasExited(child)) return resolve(undefined);
      const timer = setTimeout(() => {
        lost = true;
        resolve(undefined);
      }, patienceMs);
      const before = performance.now();
      waiting.push((line) => {
        const after = performance.now();
        clearTimeout(timer);
        const [ticks, frequency] = line.split(" ").map(Number);
        resolve(
          Number.isFinite(ticks) && frequency > 0
            ? {
                hereMs: (before + after) / 2,
                outsideMs: (ticks / frequency) * 1000,
                tookMs: after - before,
              }
            : undefined,
        );
      });
      child.stdin.write("x\n");
    });

  // the first answer pays for starting PowerShell
  if ((await once(30_000)) === undefined) {
    child.stdin.end();
    return undefined;
  }
  return {
    /** Both clocks at one moment: the quickest of three readings. */
    read: async () => {
      let best;
      for (let attempt = 0; attempt < 3; attempt++) {
        const reading = await once(5000);
        if (reading && (best === undefined || reading.tookMs < best.tookMs))
          best = reading;
      }
      return best;
    },
    /** PowerShell leaves when it has nothing more to read. */
    close: () => child.stdin.end(),
  };
};

/**
 * How the two clocks compare over a set of readings: the milliseconds of the
 * outside clock that go by for each one of this machine's, over the whole set
 * and over stretches of ten seconds, to see whether it held still.
 */
const clockRate = (readings) => {
  if (readings.length < 2) return undefined;
  const between = (from, to) =>
    (to.outsideMs - from.outsideMs) / (to.hereMs - from.hereMs);
  const first = readings[0];
  const last = readings[readings.length - 1];
  if (last.hereMs - first.hereMs < 1000) return undefined;
  const rate = between(first, last);
  const stretches = [];
  let from = first;
  for (const reading of readings)
    if (reading.hereMs - from.hereMs >= 10_000) {
      stretches.push(between(from, reading));
      from = reading;
    }
  return {
    rate,
    lowest: Math.min(rate, ...stretches),
    highest: Math.max(rate, ...stretches),
    seconds: (last.hereMs - first.hereMs) / 1000,
  };
};

/**
 * Reads both clocks every two seconds, from now until the function it gives
 * back is called, which says how they compared in between.
 */
const followClock = async (clock) => {
  const readings = [];
  let last = Promise.resolve();
  const take = () =>
    (last = last.then(async () => {
      const reading = await clock.read();
      // a reading that took long was held up, and says little about when
      if (reading !== undefined && reading.tookMs < 5) readings.push(reading);
    }));
  await take();
  const timer = setInterval(take, 2000);
  return async () => {
    clearInterval(timer);
    await take();
    return clockRate(readings);
  };
};

// --- finding the browsers ----------------------------------------------------

const isFile = (file) => {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
};

const onPath = (name) => {
  const extensions = process.platform === "win32" ? [".exe", ""] : [""];
  for (const directory of (process.env.PATH ?? "").split(path.delimiter))
    for (const extension of extensions) {
      const candidate = path.join(directory, name + extension);
      if (directory && isFile(candidate)) return candidate;
    }
  return undefined;
};

const under = (variable, ...rest) =>
  process.env[variable] ? path.join(process.env[variable], ...rest) : undefined;

const findBrowser = (given, names, windows, mac, fromWsl = []) => {
  if (given !== undefined) {
    const resolved = isFile(given) ? given : onPath(given);
    if (resolved === undefined) fail(`Cannot find the program "${given}".`);
    return resolved;
  }
  const candidates =
    process.platform === "win32"
      ? [...windows, ...names.map(onPath)]
      : process.platform === "darwin"
      ? [...mac, ...names.map(onPath)]
      : [...names.map(onPath), ...(IN_WSL ? fromWsl : [])];
  return candidates.find((candidate) => candidate && isFile(candidate));
};

const chromeBinary = () =>
  findBrowser(
    values.chrome,
    [
      "google-chrome",
      "google-chrome-stable",
      "chromium",
      "chromium-browser",
      "chrome",
      "microsoft-edge",
      "brave-browser",
    ],
    [
      under("PROGRAMFILES", "Google", "Chrome", "Application", "chrome.exe"),
      under(
        "PROGRAMFILES(X86)",
        "Google",
        "Chrome",
        "Application",
        "chrome.exe",
      ),
      under("LOCALAPPDATA", "Google", "Chrome", "Application", "chrome.exe"),
      under(
        "PROGRAMFILES(X86)",
        "Microsoft",
        "Edge",
        "Application",
        "msedge.exe",
      ),
      under("PROGRAMFILES", "Microsoft", "Edge", "Application", "msedge.exe"),
    ],
    [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
    ],
  );

const firefoxBinary = () =>
  findBrowser(
    values.firefox,
    ["firefox", "firefox-esr"],
    [
      under("PROGRAMFILES", "Mozilla Firefox", "firefox.exe"),
      under("PROGRAMFILES(X86)", "Mozilla Firefox", "firefox.exe"),
    ],
    ["/Applications/Firefox.app/Contents/MacOS/firefox"],
    // without a Firefox of its own, a Linux inside Windows uses Windows' one
    [
      `${WINDOWS_DRIVE}/Program Files/Mozilla Firefox/firefox.exe`,
      `${WINDOWS_DRIVE}/Program Files (x86)/Mozilla Firefox/firefox.exe`,
    ],
  );

/**
 * A Firefox installed as a snap sees its own /tmp and no hidden folders, so it
 * cannot read a profile created in the usual temporary place.
 */
const isSnap = (binary) => {
  try {
    const real = fs.realpathSync(binary);
    if (real.includes("/snap/") || path.basename(real) === "snap") return true;
    // Ubuntu's /usr/bin/firefox is a short script that hands over to the snap
    return (
      fs.statSync(real).size < 16_384 &&
      fs.readFileSync(real, "utf8").includes("/snap/")
    );
  } catch {
    return false;
  }
};

// --- child processes ---------------------------------------------------------

const children = new Set();
const temporary = new Set();
/** How to end what this script started that ending its children does not end. */
const enders = new Set();

const track = (child) => {
  children.add(child);
  child.once("exit", () => children.delete(child));
  return child;
};

const hasExited = (child) =>
  child.exitCode !== null || child.signalCode !== null;

const exited = (child, withinMs) =>
  new Promise((resolve) => {
    if (hasExited(child)) return resolve(true);
    const timer = setTimeout(() => resolve(false), withinMs);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve(true);
    });
  });

/** Ends a program this script started, and whatever it started in turn. */
const kill = (child, signal) => {
  try {
    if (process.platform === "win32")
      spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
      });
    else child.kill(signal);
  } catch {
    // already gone
  }
};

const stop = async (child) => {
  if (hasExited(child)) return;
  kill(child, "SIGTERM");
  if (!(await exited(child, 3000))) kill(child, "SIGKILL");
  await exited(child, 3000);
};

const removeTemporary = () => {
  for (const directory of temporary) {
    try {
      fs.rmSync(directory, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 200,
      });
    } catch {
      // a browser may still be letting go of its profile; it is in a
      // temporary place either way
    }
  }
  temporary.clear();
};

const temporaryDirectory = (root, prefix) => {
  fs.mkdirSync(root, { recursive: true });
  const directory = fs.mkdtempSync(path.join(root, prefix));
  temporary.add(directory);
  return directory;
};

for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    for (const end of enders) end();
    for (const child of children) kill(child, "SIGKILL");
    removeTemporary();
    process.exit(130);
  });

/** Runs a program to the end, showing its output. */
const run = (command, args, options) =>
  new Promise((resolve, reject) => {
    const child = track(spawn(command, args, { stdio: "inherit", ...options }));
    child.once("error", reject);
    child.once("exit", (code, signal) =>
      code === 0
        ? resolve()
        : reject(
            new Error(
              `${path.basename(command)} ended with ${
                signal ? `signal ${signal}` : `code ${code}`
              }`,
            ),
          ),
    );
  });

/** The last lines a program wrote to its error output, for a failure message. */
const tailOf = (stream, lines = 12) => {
  let text = "";
  stream?.setEncoding("utf8");
  stream?.on("data", (chunk) => {
    text = (text + chunk).slice(-8000);
  });
  return () => {
    const tail = text.trim().split("\n").slice(-lines).join("\n");
    return tail ? `\nIts last words:\n${tail}` : "";
  };
};

// --- from TypeScript to files a browser can load -------------------------------

/**
 * Compiles timed.ts and everything it imports, one file to one ES module.
 *
 * With the TypeScript the project already has, so there is nothing to install.
 * Nothing is bundled or minified: Node and the browsers load the very same
 * files, and a time in one column differs from the time in another only by the
 * engine that ran them.
 */
const compile = (entry, outDir) => {
  const ts = require("typescript");
  const compilerOptions = {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2020,
    isolatedModules: true,
    esModuleInterop: true,
  };
  const relativeToApp = (file) =>
    path.relative(APP, file).split(path.sep).join("/");

  const outputOf = (source) => {
    const relative = path.relative(APP, source);
    if (relative.startsWith("..") || path.isAbsolute(relative))
      throw new Error(`${source} is outside the project.`);
    return path.join(
      outDir,
      source.endsWith(".json")
        ? `${relative}.mjs`
        : relative.replace(/\.[jt]sx?$/, ".mjs"),
    );
  };

  const resolve = (from, specifier) => {
    const base = path.resolve(path.dirname(from), specifier);
    for (const suffix of [
      "",
      ".ts",
      ".tsx",
      ".js",
      ".json",
      "/index.ts",
      "/index.tsx",
      "/index.js",
    ])
      if (isFile(base + suffix)) return base + suffix;
    throw new Error(
      `${relativeToApp(from)} imports "${specifier}", which cannot be found.`,
    );
  };

  const outputs = new Map();
  const queue = [entry];
  while (queue.length > 0) {
    const source = queue.pop();
    if (outputs.has(source)) continue;
    const target = outputOf(source);
    outputs.set(source, target);

    let code;
    if (source.endsWith(".json")) {
      code = `export default ${fs.readFileSync(source, "utf8")};\n`;
    } else {
      code = ts.transpileModule(fs.readFileSync(source, "utf8"), {
        compilerOptions,
        fileName: source,
      }).outputText;
      // the imports the compiler left in are the ones that exist at run time;
      // point each at the compiled file, last first so positions stay valid
      const imports = ts
        .preProcessFile(code, true, true)
        .importedFiles.slice()
        .sort((a, b) => b.pos - a.pos);
      for (const { fileName: specifier, pos } of imports) {
        if (!specifier.startsWith("."))
          throw new Error(
            `${relativeToApp(source)} imports the package "${specifier}". ` +
              "The timed code is meant to stand on its own, so that it runs " +
              "the same in every environment.",
          );
        const start = code.indexOf(specifier, pos);
        if (start < 0 || start > pos + 1)
          throw new Error(
            `Could not rewrite the import of "${specifier}" in ` +
              `${relativeToApp(source)}.`,
          );
        const dependency = resolve(source, specifier);
        queue.push(dependency);
        let relative = path
          .relative(path.dirname(target), outputOf(dependency))
          .split(path.sep)
          .join("/");
        if (!relative.startsWith(".")) relative = `./${relative}`;
        code =
          code.slice(0, start) +
          relative +
          code.slice(start + specifier.length);
      }
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, code);
  }
  return [...outputs.keys()].map(relativeToApp).sort();
};

const NODE_RUN = `import { readFileSync, writeFileSync } from "node:fs";
import { DEFAULT_OPTIONS, runAll } from "./modules/browser-timing/timed.mjs";

const read = (name) =>
  JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const results = await runAll(
  read("./inputs.json"),
  () => performance.now(),
  { ...DEFAULT_OPTIONS, ...read("./options.json") },
  (text) => console.log("  [node] " + text),
);
writeFileSync(new URL("./node.json", import.meta.url), JSON.stringify(results));
`;

const NODE_FIRST = `import { readFileSync } from "node:fs";
import { firstCall } from "./modules/browser-timing/timed.mjs";

const inputs = JSON.parse(
  readFileSync(new URL("./inputs.json", import.meta.url), "utf8"),
);
console.log(
  JSON.stringify(
    firstCall(inputs, Number(process.argv[2]), () => performance.now()),
  ),
);
`;

/**
 * The page a browser is sent to.
 *
 * With "first" in its address it makes one first call, reports it, and moves on
 * to a fresh copy of itself for the next one: a new page each time, because the
 * point is a call nothing has warmed up. Without it, it does the main run.
 */
const PAGE = `<!doctype html>
<meta charset="utf-8" />
<title>ERdoc Playground: timing</title>
<pre id="log"></pre>
<script type="module">
  const query = new URLSearchParams(location.search);
  const env = query.get("env");
  const rate = Number(query.get("rate") || 1);
  const post = (path, body) =>
    fetch(path + "?env=" + encodeURIComponent(env), {
      method: "POST",
      body: JSON.stringify(body),
    });
  const log = (text) => {
    document.getElementById("log").textContent += text + "\\n";
    post("/progress", { text }).catch(() => {});
  };
  const now = () => performance.now();
  const read = async (name) => (await fetch(name)).json();

  const main = async () => {
    const inputs = await read("./inputs.json");

    if (query.has("first")) {
      const index = Number(query.get("first"));
      const load = Number(query.get("load"));
      const loads = Number(query.get("loads"));
      // the same files under an address no page has loaded before: a browser
      // keeps what it compiled for an address it has already seen, and that
      // would make every load after the first one less than cold
      const fresh = "./fresh/" + index + "-" + load + "-" + Date.now();
      const timed = await import(fresh + "/modules/browser-timing/timed.mjs");
      await post("/first", {
        index,
        load,
        ...timed.firstCall(inputs, index, now),
      });
      const next = new URLSearchParams({ env, rate });
      if (load + 1 < loads) {
        next.set("first", index);
        next.set("load", load + 1);
        next.set("loads", loads);
      } else if (index + 1 < inputs.layout.length) {
        next.set("first", index + 1);
        next.set("load", 0);
        next.set("loads", loads);
      }
      location.replace("page.html?" + next);
      return false;
    }

    log("main run");
    const timed = await import("./modules/browser-timing/timed.mjs");
    const base = { ...timed.DEFAULT_OPTIONS, ...(await read("./options.json")) };
    // slowed down, the same work takes "rate" times as long. Stretch the time
    // allowances to match, so that a slowed run makes as many calls as a run
    // at full speed and the engine has optimised the code just as far
    const options = {
      ...base,
      minSampleMs: base.minSampleMs * rate,
      warmupMs: base.warmupMs * rate,
      maxCaseMs: base.maxCaseMs * rate,
    };
    await post("/result", {
      userAgent: navigator.userAgent,
      crossOriginIsolated: self.crossOriginIsolated === true,
      results: await timed.runAll(inputs, now, options, log),
    });
    return true;
  };

  main()
    .catch(async (error) => {
      await post("/result", { error: String((error && error.stack) || error) });
      return true;
    })
    .then((finished) => {
      // only Firefox honours this, with the preference its profile is given
      if (finished) window.close();
    });
</script>
`;

// --- the page server -----------------------------------------------------------

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

/**
 * These make the page "cross-origin isolated", which is what a browser asks for
 * before it lets a page read a clock finer than a tenth of a millisecond.
 */
const HEADERS = {
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-embedder-policy": "require-corp",
  "cache-control": "no-store",
};

/** env id -> what to do with what its page sends */
const waiting = new Map();

const startServer = (root) =>
  new Promise((resolve, reject) => {
    const server = http.createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");

      if (request.method === "POST") {
        let body = "";
        request.setEncoding("utf8");
        request.on("data", (chunk) => (body += chunk));
        request.on("end", () => {
          response.writeHead(204, HEADERS).end();
          const waiter = waiting.get(url.searchParams.get("env"));
          const kind = url.pathname.slice(1);
          if (waiter === undefined) return;
          if (!["progress", "first", "result"].includes(kind)) return;
          try {
            waiter[kind](JSON.parse(body));
          } catch (error) {
            waiter.result({ error: `Unreadable report: ${error.message}` });
          }
        });
        return;
      }

      // "/fresh/<anything>/x" is "x": see the page for why
      const pathname = url.pathname.replace(/^\/fresh\/[^/]+(?=\/)/, "");
      let file = "";
      try {
        file = path.join(root, decodeURIComponent(pathname));
      } catch {
        // not an address this server gave out
      }
      const type = CONTENT_TYPES[path.extname(file)];
      if (
        !file.startsWith(root + path.sep) ||
        type === undefined ||
        !isFile(file)
      ) {
        response.writeHead(404, HEADERS).end();
        return;
      }
      response.writeHead(200, { "content-type": type, ...HEADERS });
      fs.createReadStream(file).pipe(response);
    });
    server.once("error", reject);
    // this machine only: nothing else on the network can reach it
    server.listen(0, "127.0.0.1", () => resolve(server));
  });

/**
 * Collects what a browser's page reports.
 *
 * Gives up if the page says nothing for the first minute and a half (the
 * browser did not start, or could not load the page), if the browser goes away
 * first, or if the whole thing takes longer than the timeout.
 */
const reportFrom = (id, label, child, errorTail, cases) => {
  let cancel;
  const promise = new Promise((resolve, reject) => {
    let contacted = false;
    const firstCalls = cases.map(() => []);
    const finish = (settle, value) => {
      clearTimeout(firstContact);
      clearTimeout(overall);
      waiting.delete(id);
      settle(value);
    };
    cancel = () => finish(resolve, undefined);

    const firstContact = setTimeout(() => {
      if (!contacted)
        finish(
          reject,
          new Error(
            `${label} started but never loaded the page.${errorTail()}`,
          ),
        );
    }, 90_000);
    const overall = setTimeout(
      () =>
        finish(
          reject,
          new Error(
            `${label} did not finish within ${timeoutMs / 60_000} minutes.`,
          ),
        ),
      timeoutMs,
    );
    child.once("error", (error) =>
      finish(
        reject,
        new Error(`${label} could not be started: ${error.message}`),
      ),
    );
    child.once("exit", (code) => {
      // on Windows, Firefox's launcher hands over to the real program and
      // leaves with code 0; anything else this early is a failure
      if (waiting.has(id) && code !== 0)
        finish(
          reject,
          new Error(`${label} closed before it finished.${errorTail()}`),
        );
    });

    waiting.set(id, {
      progress: ({ text }) => {
        contacted = true;
        console.log(`  [${id}] ${text}`);
      },
      first: (message) => {
        contacted = true;
        const calls = firstCalls[message.index];
        if (calls === undefined) return;
        calls.push(message);
        if (calls.length === loads)
          console.log(
            `  [${id}] first call: ${message.name}  ${calls
              .map((call) => formatMs(call.ms))
              .join(", ")} ms`,
          );
      },
      result: (message) =>
        message.error === undefined
          ? finish(resolve, { ...message, firstCalls })
          : finish(
              reject,
              new Error(`${label} reported an error:\n${message.error}`),
            ),
    });
  });
  // a failure is handled where the promise is awaited; this only keeps Node
  // from stopping on it when something else fails first
  promise.catch(() => {});
  return { promise, cancel };
};

// --- Chrome ------------------------------------------------------------------

/**
 * A connection to Chrome's DevTools protocol over a pair of pipes.
 *
 * Pipes rather than the usual socket, so that this needs no WebSocket (Node
 * only has its own from version 22) and no port. Messages are JSON, each ended
 * by a zero byte.
 */
const devtools = (child) => {
  const [, , , toChrome, fromChrome] = child.stdio;
  const pending = new Map();
  let nextId = 1;
  let buffered = "";

  fromChrome.setEncoding("utf8");
  fromChrome.on("data", (chunk) => {
    buffered += chunk;
    let end;
    while ((end = buffered.indexOf("\0")) >= 0) {
      let message;
      try {
        message = JSON.parse(buffered.slice(0, end));
      } catch {
        message = {};
      }
      buffered = buffered.slice(end + 1);
      const request = pending.get(message.id);
      if (request === undefined) continue;
      pending.delete(message.id);
      if (message.error) request.reject(new Error(message.error.message));
      else request.resolve(message.result);
    }
  });
  const closed = () => {
    for (const request of pending.values())
      request.reject(new Error("Chrome closed the connection."));
    pending.clear();
  };
  fromChrome.on("close", closed);
  toChrome.on("error", closed);

  return (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      toChrome.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    });
};

const measureInChrome = async (binary, env, pageUrl, root, cases) => {
  const profile = temporaryDirectory(root, "chrome-profile-");
  const child = track(
    spawn(
      binary,
      [
        ...(values.headed ? [] : ["--headless=new"]),
        "--remote-debugging-pipe",
        `--user-data-dir=${profile}`,
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-extensions",
        "--disable-sync",
        "--disable-default-apps",
        "--disable-component-update",
        "--disable-background-networking",
        // a page that is not in front must not have its timers slowed down
        "--disable-background-timer-throttling",
        "--disable-backgrounding-occluded-windows",
        "--disable-renderer-backgrounding",
        "--mute-audio",
        ...(values["chrome-arg"] ?? []),
        "about:blank",
      ],
      { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] },
    ),
  );
  const errorTail = tailOf(child.stderr);
  const report = reportFrom(env.id, env.label, child, errorTail, cases);

  try {
    const send = devtools(child);
    let version;
    try {
      version = await send("Browser.getVersion");
      const { targetInfos } = await send("Target.getTargets");
      const targetId =
        targetInfos.find((target) => target.type === "page")?.targetId ??
        (await send("Target.createTarget", { url: "about:blank" })).targetId;
      const { sessionId } = await send("Target.attachToTarget", {
        targetId,
        flatten: true,
      });
      // the same switch as "CPU throttling" in DevTools' Performance panel
      if (env.rate > 1)
        await send(
          "Emulation.setCPUThrottlingRate",
          { rate: env.rate },
          sessionId,
        );
      await send("Page.navigate", { url: pageUrl }, sessionId);
    } catch (error) {
      throw new Error(
        `${env.label} could not be driven: ${error.message}${errorTail()}`,
      );
    }

    const message = await report.promise;
    await send("Browser.close").catch(() => {});
    return {
      runtime: `${version.product.replace("/", " ")} (V8 ${version.jsVersion})`,
      ...message,
    };
  } finally {
    report.cancel();
    if (!(await exited(child, 5000))) await stop(child);
  }
};

// --- Firefox -----------------------------------------------------------------

const FIREFOX_PREFERENCES = {
  // nothing on first start but the page
  "browser.shell.checkDefaultBrowser": false,
  "browser.startup.homepage_override.mstone": "ignore",
  "browser.aboutwelcome.enabled": false,
  "startup.homepage_welcome_url": "",
  "startup.homepage_welcome_url.additional": "",
  "datareporting.policy.dataSubmissionEnabled": false,
  "datareporting.healthreport.uploadEnabled": false,
  "toolkit.telemetry.reportingpolicy.firstRun": false,
  "app.update.auto": false,
  "app.update.disabledForTesting": true,
  "browser.sessionstore.resume_from_crash": false,
  "browser.tabs.warnOnClose": false,
  "browser.warnOnQuit": false,
  // lets the page close its own window when it is done, which ends Firefox
  "dom.allow_scripts_to_close_windows": true,
  // by default Firefox rounds what a page reads off the clock
  "privacy.reduceTimerPrecision": false,
  // a page that is not in front must not be given less of the processor
  "dom.ipc.processPriorityManager.enabled": false,
  "dom.ipc.processPriorityManager.backgroundUsesEcoQoS": false,
};

const measureInFirefox = async (binary, env, pageUrl, root, cases) => {
  // Windows' Firefox, started from a Linux inside Windows
  const onWindows = isWindowsProgram(binary);
  const profileRoot =
    values["firefox-profile-root"] !== undefined
      ? path.resolve(values["firefox-profile-root"])
      : onWindows
      ? windowsTemp()
      : isSnap(binary)
      ? path.join(os.homedir(), "snap", "firefox", "common")
      : root;
  const profile = temporaryDirectory(profileRoot, "erdoc-timing-profile-");
  fs.writeFileSync(
    path.join(profile, "user.js"),
    Object.entries(FIREFOX_PREFERENCES)
      .map(
        ([name, value]) =>
          `user_pref(${JSON.stringify(name)}, ${JSON.stringify(value)});\n`,
      )
      .join(""),
  );

  const child = track(
    spawn(
      binary,
      [
        ...(values.headed ? [] : ["--headless"]),
        // its own instance, never a new tab in a Firefox that is already open
        "--no-remote",
        "--new-instance",
        // on Windows the program first started hands over to another and
        // leaves; this makes it stay for as long as Firefox does
        ...(onWindows || process.platform === "win32"
          ? ["--wait-for-browser"]
          : []),
        "--profile",
        onWindows ? windowsPath(profile) : profile,
        pageUrl,
      ],
      {
        stdio: ["ignore", "ignore", "pipe"],
        ...(onWindows ? { cwd: profileRoot } : {}),
      },
    ),
  );
  const end = onWindows
    ? () => endWindowsProgram("firefox.exe", path.basename(profile))
    : undefined;
  if (end) enders.add(end);
  const report = reportFrom(
    env.id,
    env.label,
    child,
    tailOf(child.stderr),
    cases,
  );

  try {
    const message = await report.promise;
    const version = /Firefox\/([\d.]+)/.exec(message.userAgent ?? "");
    return {
      runtime:
        (version ? `Firefox ${version[1]}` : "Firefox") +
        (onWindows ? " (on Windows)" : ""),
      ...message,
    };
  } finally {
    report.cancel();
    // the page closes its window and Firefox leaves with it; if not, end it
    if (!(await exited(child, 10_000))) {
      end?.();
      await stop(child);
    }
    if (end) enders.delete(end);
  }
};

// --- Node --------------------------------------------------------------------

const measureInNode = async (work, cases) => {
  // a new process for every first call: nothing compiled, nothing warmed up
  const firstCalls = cases.map((name, index) => {
    const calls = [];
    for (let load = 0; load < loads; load++) {
      const result = spawnSync(
        process.execPath,
        [path.join(work, "node-first.mjs"), String(index)],
        { cwd: work, encoding: "utf8" },
      );
      if (result.status !== 0)
        throw new Error(`Node could not time ${name}:\n${result.stderr}`);
      calls.push(JSON.parse(result.stdout));
    }
    if (loads > 0)
      console.log(
        `  [node] first call: ${name}  ${calls
          .map((call) => formatMs(call.ms))
          .join(", ")} ms`,
      );
    return calls;
  });

  console.log("  [node] main run");
  await run(process.execPath, [path.join(work, "node-run.mjs")], { cwd: work });
  return {
    runtime: `Node ${process.version} (V8 ${process.versions.v8})`,
    results: JSON.parse(fs.readFileSync(path.join(work, "node.json"), "utf8")),
    firstCalls,
  };
};

// --- the report ----------------------------------------------------------------

const formatMs = (value) => {
  if (value === undefined || value === null || Number.isNaN(value)) return "-";
  if (value >= 100) return value.toFixed(0);
  if (value >= 10) return value.toFixed(1);
  if (value >= 1) return value.toFixed(2);
  return value.toFixed(3);
};

const medianOf = (numbers) => {
  if (numbers.length === 0) return undefined;
  const sorted = [...numbers].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};

const sumOf = (numbers) => numbers.reduce((total, value) => total + value, 0);

/** A clock that takes `rate` ms of the outside clock for each of its own. */
const clockWords = (rate) => {
  const percent = (rate - 1) * 100;
  if (Math.abs(percent) < 0.05) return "in step";
  return `${Math.abs(percent).toFixed(1)}% ${percent > 0 ? "slow" : "fast"}`;
};

/** A layout counts as reaching the time limit from this share of its samples. */
const REGULARLY = 0.25;

/**
 * An environment's rounds as one set of numbers: each time is the median of
 * what the rounds gave, with the lowest and the highest kept beside it, and
 * each count is the total.
 */
const combine = (env) => {
  if (env.rounds.length === 0) return env;
  // where this machine's clock was checked against an outside one, each
  // round's times are brought to the outside clock by what was measured then
  const rates = env.rounds.map((round) => round.clock?.rate ?? 1);
  const across = (pick) => env.rounds.map((round) => pick(round.results));
  const inRounds = (pick) =>
    across((results) => pick(results).medianMs).map(
      (value, round) => value * rates[round],
    );
  // how fast the machine was in each round, by the fixed arithmetic
  const before = inRounds((results) => results.calibration);
  const after = inRounds((results) => results.calibrationAfter);
  const speeds = before.map((value, round) => (value + after[round]) / 2);
  const usual = medianOf(speeds);
  const timing = (pick) => {
    const medians = inRounds(pick);
    // what each round would have given at the machine's usual speed, so that
    // a round in which everything was slower does not count as disagreement
    const levelled = medians.map(
      (value, round) => (value * usual) / speeds[round],
    );
    return {
      medianMs: medianOf(medians),
      lowMs: Math.min(...medians),
      highMs: Math.max(...medians),
      spread:
        (Math.max(...levelled) - Math.min(...levelled)) / medianOf(levelled),
      samples: sumOf(across((results) => pick(results).samples)),
    };
  };
  const [first] = env.rounds;
  const checked = env.rounds.filter((round) => round.clock?.rate !== undefined);
  return {
    ...env,
    results: {
      clockStepMs: Math.max(...across((results) => results.clockStepMs)),
      calibration: timing((results) => results.calibration),
      calibrationAfter: timing((results) => results.calibrationAfter),
      layout: first.results.layout.map((layout, index) => ({
        name: layout.name,
        entities: layout.entities,
        elements: layout.elements,
        ...timing((results) => results.layout[index]),
        fingerprint: [
          ...new Set(across((results) => results.layout[index].fingerprint)),
        ].join("+"),
        stoppedEarly: sumOf(
          across((results) => results.layout[index].stoppedEarly),
        ),
        changed: sumOf(across((results) => results.layout[index].changed)),
      })),
      detection: first.results.detection.map((detection, index) => ({
        name: detection.name,
        state: detection.state,
        elements: detection.elements,
        ...timing((results) => results.detection[index]),
        marks: [
          ...new Set(across((results) => results.detection[index].marks)),
        ].join("/"),
      })),
    },
    firstCalls: first.firstCalls?.map((_, index) =>
      env.rounds.flatMap((round, at) =>
        (round.firstCalls?.[index] ?? []).map((call) => ({
          ...call,
          ms: call.ms * rates[at],
          calibrationMs: call.calibrationMs * rates[at],
        })),
      ),
    ),
    speeds,
    ends: before.map((value, round) => [value, after[round]]),
    uneven: (Math.max(...speeds) - Math.min(...speeds)) / usual > 0.15,
    drifted: before.some(
      (value, round) => Math.abs(after[round] - value) / value > 0.15,
    ),
    // this machine's clock against the outside one, where that was checked
    clock:
      checked.length > 0
        ? {
            rate: medianOf(checked.map((round) => round.clock.rate)),
            lowest: Math.min(...checked.map((round) => round.clock.lowest)),
            highest: Math.max(...checked.map((round) => round.clock.highest)),
            // within one round, the most it moved
            moved: Math.max(
              ...checked.map(
                (round) => round.clock.highest - round.clock.lowest,
              ),
            ),
          }
        : undefined,
    clockUnchecked: env.rounds.some((round) => round.clock?.unchecked),
  };
};

/** A table as text: aligned for a terminal, or as Markdown. */
const table = (header, rows, markdown) => {
  const all = [header, ...rows].map((row) => row.map(String));
  // Markdown wants at least three dashes under a heading
  const widths = header.map((_, column) =>
    Math.max(markdown ? 3 : 0, ...all.map((row) => row[column].length)),
  );
  const numeric = header.map((_, column) =>
    all.slice(1).every((row) => /^[-\d.,*\\<]*$/.test(row[column])),
  );
  const line = (row) => {
    const cells = row.map((cell, column) =>
      numeric[column]
        ? cell.padStart(widths[column])
        : cell.padEnd(widths[column]),
    );
    return markdown ? `| ${cells.join(" | ")} |` : `  ${cells.join("   ")}`;
  };
  const rule = markdown
    ? `| ${widths
        .map((width, column) =>
          numeric[column] ? `${"-".repeat(width - 1)}:` : "-".repeat(width),
        )
        .join(" | ")} |`
    : `  ${widths.map((width) => "-".repeat(width)).join("   ")}`;
  return [line(all[0]), rule, ...all.slice(1).map(line)].join("\n");
};

const render = (report, markdown) => {
  const environments = report.environments.map(combine);
  const done = environments.filter((env) => env.results !== undefined);
  const failed = environments.filter((env) => env.error !== undefined);
  const heading = (text) => (markdown ? `\n## ${text}\n` : `\n${text}\n`);
  const item = (text) => `${markdown ? "- " : "  "}${text}`;
  const note = (text) => ["", `${markdown ? "" : "  "}${text}`];
  const star = markdown ? "\\*" : "*";
  const out = [];

  if (markdown) out.push("# Timing of the layout and the overlap detection");
  out.push(
    heading("Machine"),
    item(
      `${report.machine.cpu} (${report.machine.threads} threads), ` +
        `${report.machine.memoryGb} GB, ${report.machine.os}`,
    ),
    item(
      `code: ${
        report.code.label ??
        (report.code.commit ?? "unknown commit") +
          (report.code.branch ? ` on ${report.code.branch}` : "") +
          (report.code.modified ? ", with uncommitted changes" : "")
      }`,
    ),
    item(
      `measured ${report.generatedAt}: ${report.rounds} ` +
        `${report.rounds === 1 ? "round" : "rounds"} of ` +
        `${report.options.samples} samples, and ${report.loads} fresh ` +
        `${report.loads === 1 ? "load" : "loads"} per first call and round` +
        (report.quick
          ? " -- QUICK RUN: a check that things work, not a measurement"
          : ""),
    ),
    item(
      "every number below is a median: over the samples of a round, and then " +
        "over the rounds, each of which starts the browser or process anew" +
        (report.loads > 0
          ? "; a first-call time is the median of its loads, those of every " +
            "round taken together"
          : ""),
    ),
  );
  // whether this machine's clock was checked against an outside one
  const clockChecked = done.some(
    (env) => env.clock !== undefined || env.clockUnchecked,
  );
  const clockCell = (env) =>
    env.clock === undefined
      ? env.clockUnchecked
        ? "not checked"
        : "not used"
      : env.clock.highest - env.clock.lowest > 0.005
      ? `${clockWords(env.clock.lowest)} to ${clockWords(env.clock.highest)}`
      : clockWords(env.clock.rate);
  if (clockChecked) {
    // "not used" is an environment that ran outside this Linux
    const kept = done.every((env) =>
      ["in step", "not used"].includes(clockCell(env)),
    );
    out.push(
      item(
        kept
          ? "the clock of this Linux was compared with Windows' stopwatch " +
              "while everything was measured, and kept in step with it (see " +
              "Environments)"
          : "the clock of this Linux does not keep Windows' time: the times " +
              "measured with it are multiplied to make up for it (see " +
              "Environments)",
      ),
    );
  }

  const fullSpeed = done.find((env) => env.id === "chrome");
  out.push(
    heading("Environments"),
    table(
      [
        "id",
        "what ran the code",
        "clock step (ms)",
        "fixed arithmetic (ms)",
        "again at the end (ms)",
        "measured slowdown",
        ...(clockChecked ? ["clock of this Linux"] : []),
      ],
      done.map((env) => [
        env.id,
        env.runtime,
        env.results.clockStepMs < 0.001
          ? "<0.001"
          : env.results.clockStepMs.toFixed(3),
        formatMs(env.results.calibration.medianMs),
        formatMs(env.results.calibrationAfter.medianMs),
        env.rate > 1 && fullSpeed
          ? `${(
              env.results.calibration.medianMs /
              fullSpeed.results.calibration.medianMs
            ).toFixed(1)} times (asked for ${env.rate})`
          : "",
        ...(clockChecked ? [clockCell(env)] : []),
      ]),
      markdown,
    ),
  );
  if (clockChecked) {
    out.push(
      ...note(
        "The last column is how the clock of this Linux ran against " +
          "Windows' stopwatch while each environment was measured. Every " +
          "time in this report that was taken with that clock is already " +
          'multiplied to make up for the difference; "in step" is a ' +
          'difference under 0.05%. "not used" is an environment that ran ' +
          "on Windows and was timed by Windows' clock.",
      ),
    );
    const moved = done.filter((env) => env.clock?.moved > 0.01);
    if (moved.length > 0)
      out.push(
        ...note(
          "Warning: the clock of this Linux changed speed in the middle of " +
            `a round of ${moved.map((env) => env.id).join(", ")}. That ` +
            "round's times are corrected by its average, which is wrong for " +
            "part of them.",
        ),
      );
    const unchecked = done.filter((env) => env.clockUnchecked);
    if (unchecked.length > 0)
      out.push(
        ...note(
          "Warning: the clock of this Linux could not be checked in every " +
            `round of ${unchecked.map((env) => env.id).join(", ")}. Those ` +
            "rounds' times are as this Linux measured them.",
        ),
      );
  } else if (report.machine.clocks !== undefined) {
    const { steadyMs, wallMs } = report.machine.clocks;
    if (steadyMs >= 60_000 && Math.abs(wallMs / steadyMs - 1) > 0.01)
      out.push(
        ...note(
          "Warning: this machine's two clocks disagree. During the run its " +
            `calendar clock advanced ${(wallMs / 1000).toFixed(1)} s and ` +
            "the steady clock, which times everything here, " +
            `${(steadyMs / 1000).toFixed(1)} s. If the steady clock is the ` +
            "one that is wrong, every time in this report is off by as much.",
        ),
      );
  }

  if (done.length > 0) {
    const cases = done[0].results.layout;
    /** What to say of the layouts whose refinement stopped early. */
    const stoppedNotes = (entries, unit) => {
      const words = (entry) =>
        `${entry.what} (${entry.stopped} of ${entry.of} ${unit}, ` +
        `${entry.changed === 0 ? "none" : entry.changed} with a different ` +
        "layout)";
      const regular = entries.filter(
        (entry) => entry.stopped >= entry.of * REGULARLY,
      );
      const isolated = entries.filter(
        (entry) => entry.stopped > 0 && entry.stopped < entry.of * REGULARLY,
      );
      return [
        ...(regular.length > 0
          ? note(
              `${star} the refinement stage reached its 250 ms limit and ` +
                `stopped early: ${regular.map(words).join("; ")}.`,
            )
          : []),
        ...(isolated.length > 0
          ? note(
              "Now and then the refinement also stopped early in: " +
                `${isolated.map(words).join("; ")}. Such a call was slow ` +
                "enough to reach the limit, was held up, or had the " +
                "computer's calendar clock set forward under it: the limit " +
                "goes by that clock.",
            )
          : []),
      ];
    };
    /**
     * Where the rounds gave clearly different numbers for the same thing, once
     * the machine's own speed in each round is allowed for.
     */
    const apart = (env, timing, what) =>
      timing.spread > 0.25
        ? [
            `${what} in ${env.id} (${formatMs(timing.lowMs)} to ` +
              `${formatMs(timing.highMs)})`,
          ]
        : [];
    const apartNote = (list) =>
      list.length > 0
        ? note(
            "The rounds differ by more than a quarter for: " +
              list.slice(0, 8).join("; ") +
              (list.length > 8 ? `; and ${list.length - 8} more` : "") +
              ". Take those numbers as less certain.",
          )
        : [];

    out.push(
      heading("Layout: time of one call, in milliseconds"),
      table(
        ["diagram", "entities", "elements", ...done.map((env) => env.id)],
        cases.map((layout, index) => [
          layout.name,
          layout.entities,
          layout.elements,
          ...done.map((env) => {
            const timing = env.results.layout[index];
            return `${formatMs(timing.medianMs)}${
              timing.stoppedEarly > 0 &&
              timing.stoppedEarly >= timing.samples * REGULARLY
                ? star
                : ""
            }`;
          }),
        ]),
        markdown,
      ),
      ...stoppedNotes(
        done.flatMap((env) =>
          env.results.layout.map((timing) => ({
            what: `${timing.name} in ${env.id}`,
            stopped: timing.stoppedEarly,
            of: timing.samples,
            changed: timing.changed,
          })),
        ),
        "samples",
      ),
      ...apartNote(
        done.flatMap((env) =>
          env.results.layout.flatMap((timing) =>
            apart(env, timing, timing.name),
          ),
        ),
      ),
    );

    const different = cases.flatMap((layout, index) => {
      const groups = new Map();
      for (const env of done) {
        const print = env.results.layout[index].fingerprint;
        groups.set(print, [...(groups.get(print) ?? []), env.id]);
      }
      return groups.size > 1
        ? [
            `${layout.name} (${[...groups.values()]
              .map((ids) => ids.join(", "))
              .join(" / ")})`,
          ]
        : [];
    });
    out.push(
      ...note(
        different.length === 0
          ? "Every environment produced the same layout for every diagram."
          : "The finished layout is not the same in every environment for: " +
              `${different.join("; ")}.`,
      ),
    );

    const withFirst = done.filter((env) =>
      env.firstCalls?.some((calls) => calls.length > 0),
    );
    if (withFirst.length > 0) {
      out.push(
        heading(
          "Layout: the first call on a freshly loaded page, in milliseconds",
        ),
        table(
          [
            "diagram",
            "entities",
            "elements",
            ...withFirst.map((env) => env.id),
          ],
          cases.map((layout, index) => [
            layout.name,
            layout.entities,
            layout.elements,
            ...withFirst.map((env) => {
              const calls = env.firstCalls[index];
              const stopped = calls.filter((call) => call.stoppedEarly).length;
              return `${formatMs(medianOf(calls.map((call) => call.ms)))}${
                stopped > 0 && stopped >= calls.length * REGULARLY ? star : ""
              }`;
            }),
          ]),
          markdown,
        ),
        ...stoppedNotes(
          withFirst.flatMap((env) =>
            env.firstCalls
              .filter((calls) => calls.length > 0)
              .map((calls) => ({
                what: `${calls[0].name} in ${env.id}`,
                stopped: calls.filter((call) => call.stoppedEarly).length,
                of: calls.length,
                changed: calls.filter((call) => call.changed).length,
              })),
          ),
          "loads",
        ),
      );

      // the pages loaded for the first calls must have run at the same speed
      // as the main run, or the slowdown was not in effect for them
      const uneven = withFirst.flatMap((env) => {
        const ratio =
          medianOf(
            env.firstCalls.flatMap((calls) =>
              calls.map((call) => call.calibrationMs),
            ),
          ) / env.results.calibration.medianMs;
        return ratio < 0.6 || ratio > 1.6
          ? [`${env.id} (${ratio.toFixed(2)} times)`]
          : [];
      });
      if (uneven.length > 0)
        out.push(
          ...note(
            "Warning: the pages loaded for the first calls ran the fixed " +
              "arithmetic at a different speed than the main run in " +
              `${uneven.join(", ")}. Do not use those first-call numbers.`,
          ),
        );
    }

    const detections = done[0].results.detection;
    out.push(
      heading("Overlap detection: time of one pass, in milliseconds"),
      table(
        ["diagram", "state", "elements", "marks", ...done.map((env) => env.id)],
        detections.map((detection, index) => {
          const marks = [
            ...new Set(done.map((env) => env.results.detection[index].marks)),
          ];
          return [
            detection.name,
            detection.state,
            detection.elements,
            marks.join("/"),
            ...done.map((env) =>
              formatMs(env.results.detection[index].medianMs),
            ),
          ];
        }),
        markdown,
      ),
      ...apartNote(
        done.flatMap((env) =>
          env.results.detection.flatMap((timing) =>
            apart(env, timing, `${timing.name} (${timing.state})`),
          ),
        ),
      ),
    );

    const unsteady = done.filter((env) => env.uneven || env.drifted);
    if (unsteady.length > 0)
      out.push(
        ...note(
          "Warning: the fixed arithmetic did not take the same time " +
            "throughout. At the start and at the end of each round, in " +
            `milliseconds: ${unsteady
              .map(
                (env) =>
                  `${env.id} ${env.ends
                    .map(
                      ([before, after]) =>
                        `${formatMs(before)} and ${formatMs(after)}`,
                    )
                    .join(", ")}`,
              )
              .join("; ")}. Something else was using the processor at ` +
            "those moments. The medians over the rounds make up for one odd " +
            "round; if most of them are odd, close other programs and run " +
            "it again.",
        ),
      );
  }

  if (failed.length > 0) {
    out.push(heading("Failed"));
    for (const env of failed)
      out.push(
        item(
          `${env.id}, after ${env.rounds.length} of ${report.rounds} ` +
            `${report.rounds === 1 ? "round" : "rounds"}: ` +
            env.error.split("\n").join(markdown ? " " : "\n      "),
        ),
      );
  }

  return `${out.join("\n")}\n`;
};

// --- the run -------------------------------------------------------------------

const git = (...args) => {
  const result = spawnSync("git", args, { cwd: APP, encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : undefined;
};

const main = async () => {
  const clocksAtStart = { steadyMs: performance.now(), wallMs: Date.now() };
  const kept = values["work-dir"] !== undefined;
  const work = kept
    ? path.resolve(values["work-dir"])
    : temporaryDirectory(os.tmpdir(), "erdoc-timing-");
  fs.mkdirSync(work, { recursive: true });

  const environments = [
    { id: "jest", label: "Jest" },
    { id: "node", label: "Node" },
    { id: "chrome", label: "Chrome", rate: 1 },
    { id: "firefox", label: "Firefox" },
    ...rates.map((rate) => ({
      id: `chrome-${rate}x`,
      label: `Chrome, ${rate} times slower`,
      rate,
    })),
  ]
    .filter((env) => !skipped.has(env.id))
    .map((env) => ({ ...env, rounds: [] }));
  const wants = (id) => environments.some((env) => env.id === id);

  // 1. the diagrams, and the timing inside the test runner
  const readJson = (name) =>
    JSON.parse(fs.readFileSync(path.join(work, name), "utf8"));
  fs.writeFileSync(
    path.join(work, "options.json"),
    JSON.stringify(measureOptions),
  );
  const inJest = (timed) =>
    run(
      process.execPath,
      [
        path.join(APP, "node_modules", "jest", "bin", "jest.js"),
        "--testMatch",
        "**/browser-timing/prepare.jest.ts",
      ],
      {
        cwd: APP,
        env: {
          ...process.env,
          BROWSER_TIMING_OUT: work,
          BROWSER_TIMING_OPTIONS: JSON.stringify(measureOptions),
          BROWSER_TIMING_IN_JEST: timed ? "1" : "0",
        },
      },
    );
  console.log("\nPreparing the diagrams...");
  await inJest(false);
  const cases = readJson("inputs.json").layout.map((layout) => layout.name);

  // 2. the same code as plain modules
  const sources = compile(
    path.join(HERE, "timed.ts"),
    path.join(work, "modules"),
  );
  console.log(
    `\nCompiled ${sources.length} source files for Node and the browsers.`,
  );
  fs.writeFileSync(path.join(work, "node-run.mjs"), NODE_RUN);
  fs.writeFileSync(path.join(work, "node-first.mjs"), NODE_FIRST);
  fs.writeFileSync(path.join(work, "page.html"), PAGE);
  const { DEFAULT_OPTIONS } = await import(
    pathToFileURL(path.join(work, "modules", "browser-timing", "timed.mjs"))
      .href
  );

  // 3. every environment in turn, never two at once, and the whole turn again
  //    for each round
  const server = await startServer(work);
  const clock = await startOutsideClock();
  if (clock !== undefined)
    console.log(
      "\nThis Linux runs inside Windows: its clock is checked against " +
        "Windows' stopwatch.",
    );
  const pageUrl = (env, host = "127.0.0.1") => {
    const query = new URLSearchParams({ env: env.id, rate: env.rate ?? 1 });
    if (loads > 0) {
      query.set("first", "0");
      query.set("load", "0");
      query.set("loads", String(loads));
    }
    return `http://${host}:${server.address().port}/page.html?${query}`;
  };
  const chrome = environments.some((env) => env.rate !== undefined)
    ? chromeBinary()
    : undefined;
  const firefox = wants("firefox") ? firefoxBinary() : undefined;
  const firefoxHost =
    firefox !== undefined && isWindowsProgram(firefox)
      ? hostForWindows()
      : undefined;

  const measure = async (env) => {
    if (env.id === "jest") {
      await inJest(true);
      return {
        runtime: `Jest ${require("jest/package.json").version} on Node ${
          process.version
        }`,
        results: readJson("jest.json"),
      };
    }
    if (env.id === "node") return measureInNode(work, cases);
    if (env.rate !== undefined) {
      if (chrome === undefined)
        throw new Error(
          "Chrome was not found. Say where it is with --chrome <path>.",
        );
      if (isWindowsProgram(chrome))
        throw new Error(
          "A Chrome of Windows cannot be driven from inside WSL. Install " +
            "Chrome in this Linux, or run this script with Node for Windows.",
        );
      return measureInChrome(chrome, env, pageUrl(env), work, cases);
    }
    if (firefox === undefined)
      throw new Error(
        "Firefox was not found. Say where it is with --firefox <path>.",
      );
    return measureInFirefox(
      firefox,
      env,
      pageUrl(env, firefoxHost),
      work,
      cases,
    );
  };

  for (let round = 1; round <= rounds; round++) {
    for (const env of environments) {
      // one failure is enough: no point in waiting for it again
      if (env.error !== undefined) continue;
      console.log(
        `\n${env.label}${rounds > 1 ? `, round ${round} of ${rounds}` : ""}...`,
      );
      const compared = clock ? await followClock(clock) : undefined;
      try {
        const { runtime, ...outcome } = await measure(env);
        // only what ran in this Linux was timed by this Linux's clock
        if (compared !== undefined && !(env.id === "firefox" && firefoxHost)) {
          outcome.clock = (await compared()) ?? { unchecked: true };
          if (outcome.clock.rate !== undefined)
            console.log(
              `  [${env.id}] the clock of this Linux was ` +
                `${clockWords(outcome.clock.rate)} against Windows'`,
            );
        }
        env.runtime = runtime;
        env.rounds.push(outcome);
      } catch (error) {
        console.error(`  ${error.message.split("\n").join("\n  ")}`);
        env.error = error.message;
      } finally {
        await compared?.();
      }
    }
  }
  server.close();
  clock?.close();

  // 4. the report
  const cpus = os.cpus();
  const report = {
    generatedAt: new Date().toISOString(),
    quick: values.quick === true,
    machine: {
      cpu: (cpus[0]?.model ?? "unknown processor").trim(),
      threads: cpus.length,
      memoryGb: Math.round(os.totalmem() / 2 ** 30),
      os:
        `${os.type()} ${os.release()} (${os.arch()})` +
        (IN_WSL
          ? `, which is WSL inside Windows ${windowsVersion() ?? ""}`.trimEnd()
          : ""),
      clocks: {
        steadyMs: performance.now() - clocksAtStart.steadyMs,
        wallMs: Date.now() - clocksAtStart.wallMs,
      },
    },
    code: {
      label: values.code,
      commit: git("rev-parse", "--short", "HEAD"),
      branch: git("rev-parse", "--abbrev-ref", "HEAD"),
      modified:
        (git("status", "--porcelain", "--untracked-files=no") ?? "") !== "",
    },
    options: { ...DEFAULT_OPTIONS, ...measureOptions },
    rounds,
    loads,
    sources,
    environments,
  };

  const stamp = report.generatedAt
    .replace(/\..*$/, "")
    .replace(/[-:]/g, "")
    .replace("T", "-");
  const resultsDir = path.join(HERE, "results");
  fs.mkdirSync(resultsDir, { recursive: true });
  const base = path.join(resultsDir, `${values.quick ? "quick-" : ""}${stamp}`);
  fs.writeFileSync(`${base}.json`, `${JSON.stringify(report, null, 2)}\n`);
  fs.writeFileSync(`${base}.md`, render(report, true));

  console.log(render(report, false));
  console.log(`Saved as:\n  ${base}.md\n  ${base}.json`);
  if (kept) console.log(`Intermediate files kept in:\n  ${work}`);

  removeTemporary();
  return environments.some((env) => env.error !== undefined) ? 1 : 0;
};

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(`\n${error.stack ?? error}\n`);
    for (const end of enders) end();
    for (const child of children) kill(child, "SIGKILL");
    removeTemporary();
    process.exit(1);
  },
);

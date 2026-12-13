/**
 * The code that gets timed, and the loop that times it.
 *
 * Everything imported here is pure: the layout and the overlap detection know
 * nothing about React or the DOM. That is what lets this one file run in the
 * test runner, in plain Node and in each browser, so the only thing that
 * changes between two columns of the results is the engine underneath.
 */

import { toAbsoluteRects } from "../src/app/util/alignmentCandidates";
import type { PositionedNode } from "../src/app/util/alignmentCandidates";
import { buildContainerMap } from "../src/app/util/erGraph";
import {
  DEFAULT_LAYOUT_PARAMS,
  layoutDiscreteSearch,
} from "../src/app/util/layout";
import type {
  LayoutInputEdge,
  LayoutInputNode,
  LayoutParams,
} from "../src/app/util/layout";
import { outlinePolygon } from "../src/app/util/nodeOutline";
import { findOcclusions } from "../src/app/util/occlusion";
import type { Route, Shape } from "../src/app/util/occlusion";

// the project's tsconfig has no DOM lib; every environment has the first of
// these, and all but the test runner have the second
declare const setTimeout: (handler: () => void, timeout: number) => unknown;
declare const MessageChannel:
  | undefined
  | (new () => {
      port1: { onmessage: (() => void) | null; close: () => void };
      port2: { postMessage: (message: unknown) => void };
    });

export type LayoutCase = {
  name: string;
  group: "example" | "synthetic";
  entities: number;
  /** every node: entities, relationships, triangles, boxes and attributes */
  elements: number;
  nodes: LayoutInputNode[];
  edges: LayoutInputEdge[];
};

export type DetectionCase = {
  name: string;
  /** "ordered": after a layout. "default": every node where the app first puts it. */
  state: "ordered" | "default";
  elements: number;
  nodes: LayoutInputNode[];
  edges: LayoutInputEdge[];
};

export type Inputs = { layout: LayoutCase[]; detection: DetectionCase[] };

/**
 * One pass of the overlap detection, from the nodes to the marks.
 *
 * The same steps as test/app/util/layout/occlusionExamples.test.ts: outlines
 * from each node's real shape, lines drawn centre to centre.
 */
export const detect = (nodes: LayoutInputNode[], edges: LayoutInputEdge[]) => {
  const typeOf = new Map(nodes.map((node) => [node.id, node.type ?? ""]));
  const containers = buildContainerMap(nodes);

  const rects = toAbsoluteRects(nodes as PositionedNode[], {
    structuralOnly: false,
  });
  const centres = new Map(
    rects.map((rect) => [
      rect.id,
      { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 },
    ]),
  );

  const shapes: Shape[] = rects.map((rect) => {
    const type = typeOf.get(rect.id) ?? "";
    return {
      id: rect.id,
      polygon: outlinePolygon(
        { type, width: rect.width, height: rect.height },
        centres.get(rect.id)!,
      ),
      occludesEdges: type !== "aggregation",
      containerIds: containers.get(rect.id) ?? [],
    };
  });

  const routes: Route[] = edges.flatMap((edge) => {
    const from = centres.get(edge.source);
    const to = centres.get(edge.target);
    return from === undefined || to === undefined
      ? []
      : [
          {
            id: edge.id,
            sourceId: edge.source,
            targetId: edge.target,
            points: [from, to],
          },
        ];
  });

  return findOcclusions(shapes, routes);
};

/** A short code for where a layout put everything: same code, same layout. */
export const fingerprint = (
  positions: Map<string, { x: number; y: number }>,
): string => {
  let hash = 0x811c9dc5;
  for (const id of Array.from(positions.keys()).sort()) {
    const position = positions.get(id)!;
    const text = `${id}:${Math.round(position.x * 100)}:${Math.round(
      position.y * 100,
    )};`;
    for (let index = 0; index < text.length; index++) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
  }
  return ("0000000" + (hash >>> 0).toString(16)).slice(-8);
};

/**
 * The layout without the wall-clock limit on its refinement stage.
 *
 * Only used to know what the finished layout is: a timed run that comes out
 * different was cut short by the limit. That is expected once the processor is
 * slowed down, and it is worth knowing which numbers it applies to.
 */
const UNLIMITED: LayoutParams = {
  ...DEFAULT_LAYOUT_PARAMS,
  refine: { ...DEFAULT_LAYOUT_PARAMS.refine, timeBudgetMs: Infinity },
};

/**
 * Counts how often the code under test reads the wall clock.
 *
 * The refinement stage reads it once as it starts and then every 32 steps, to
 * see whether its time limit has passed (layout/refine.ts); nothing else in the
 * layout reads it. So a call that reads it fewer times than a call with no
 * limit is a call that stopped early. Comparing the two layouts would not do:
 * the refinement keeps the best arrangement it has seen, so a call can stop
 * early and still return the same one.
 *
 * The cost is one more function call per reading: a few dozen in a layout.
 */
const watchClock = () => {
  const original = Date.now;
  let reads = 0;
  Date.now = () => {
    reads++;
    return original();
  };
  return {
    reads: () => reads,
    stop: () => {
      Date.now = original;
    },
  };
};

// read once: inside a test, looking `Math` up costs more than the multiplication
const { imul } = Math;

/**
 * A fixed amount of arithmetic, to see how fast the environment itself is.
 *
 * Integer multiplications, each waiting for the one before. A loop of square
 * roots and divisions was tried first: on one machine it took a fifth longer
 * in one process out of ten, with nothing else different, and the layout did
 * not. This one took the same time in every process on both machines tried.
 */
const spin = () => {
  // "| 0" so that the number is a 32-bit integer from the first step on
  let hash = 2166136261 | 0;
  for (let index = 0; index < 6_000_000; index++)
    hash = imul(hash ^ index, 16777619);
  return hash;
};

export type Clock = () => number;

export type MeasureOptions = {
  /** how many samples the median is taken over */
  samples: number;
  /** a sample repeats the call until it lasts this long, so a coarse clock cannot distort it */
  minSampleMs: number;
  /** how long the code runs before anything is recorded, so the engine has compiled it */
  warmupMs: number;
  /** when to stop sampling a slow case early (never below five samples) */
  maxCaseMs: number;
};

export const DEFAULT_OPTIONS: MeasureOptions = {
  samples: 21,
  minSampleMs: 20,
  warmupMs: 150,
  maxCaseMs: 15_000,
};

export type Timing = {
  medianMs: number;
  minMs: number;
  maxMs: number;
  samples: number;
  callsPerSample: number;
};

/**
 * Hands control back for an instant, so a page stays responsive.
 *
 * Through a message rather than a timer where there is a choice: a browser
 * makes a timer wait at least 4 ms, and a processor left idle that long between
 * samples may lower its speed, which then shows up as slower samples.
 */
const pause = () =>
  new Promise<void>((resolve) => {
    if (typeof MessageChannel === "undefined") {
      setTimeout(resolve, 0);
      return;
    }
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });

export type Hooks<T> = {
  /** just before the clock starts on a sample */
  before?: () => void;
  /** once it has stopped: what the sample's last call returned, and how many calls it made */
  after?: (result: T, calls: number) => void;
};

/** The median time of one call, in milliseconds. */
export const measure = async <T>(
  run: () => T,
  now: Clock,
  options: MeasureOptions,
  hooks: Hooks<T> = {},
): Promise<Timing> => {
  const started = now();

  let calls = 0;
  do {
    run();
    calls++;
  } while (
    (calls < 3 || now() - started < options.warmupMs) &&
    now() - started < options.maxCaseMs / 3
  );
  // averaged over the whole warm-up, so it holds even where the clock only
  // ticks once a millisecond
  const perCall = (now() - started) / calls;
  const callsPerSample =
    perCall >= options.minSampleMs
      ? 1
      : Math.max(1, Math.ceil(options.minSampleMs / Math.max(perCall, 1e-4)));

  const samples: number[] = [];
  while (
    samples.length < options.samples &&
    (samples.length < 5 || now() - started < options.maxCaseMs)
  ) {
    // between samples, never inside one
    await pause();
    hooks.before?.();
    const before = now();
    let result = run();
    for (let index = 1; index < callsPerSample; index++) result = run();
    samples.push((now() - before) / callsPerSample);
    hooks.after?.(result, callsPerSample);
  }

  samples.sort((a, b) => a - b);
  const middle = Math.floor(samples.length / 2);
  return {
    medianMs:
      samples.length % 2 === 1
        ? samples[middle]
        : (samples[middle - 1] + samples[middle]) / 2,
    minMs: samples[0],
    maxMs: samples[samples.length - 1],
    samples: samples.length,
    callsPerSample,
  };
};

/** The smallest step the clock was seen to take. */
const clockStep = (now: Clock): number => {
  let smallest = Infinity;
  const started = now();
  let last = started;
  while (now() - started < 25) {
    const current = now();
    if (current > last) {
      smallest = Math.min(smallest, current - last);
      last = current;
    }
  }
  return smallest;
};

export type FirstCall = {
  name: string;
  /** the one call, in milliseconds */
  ms: number;
  /** whether the refinement reached its time limit and stopped early */
  stoppedEarly: boolean;
  /** whether that left a different layout than with no limit */
  changed: boolean;
  /** the fixed arithmetic right afterwards: how fast the environment was */
  calibrationMs: number;
};

/**
 * One layout, called once and timed: what the first click costs on a page that
 * has just loaded, before the engine has compiled or optimised anything.
 *
 * It only means that if nothing has called the layout since the page loaded,
 * so each of these gets a page (or a process) of its own.
 */
export const firstCall = (
  inputs: Inputs,
  index: number,
  now: Clock,
): FirstCall => {
  const item = inputs.layout[index];
  const clock = watchClock();
  try {
    const before = now();
    const result = layoutDiscreteSearch(item.nodes, item.edges);
    const ms = now() - before;
    const reads = clock.reads();

    const finished = layoutDiscreteSearch(item.nodes, item.edges, UNLIMITED);
    const fullReads = clock.reads() - reads;

    let calibrationMs = Infinity;
    for (let round = 0; round < 5; round++) {
      const started = now();
      spin();
      calibrationMs = Math.min(calibrationMs, now() - started);
    }
    return {
      name: item.name,
      ms,
      stoppedEarly: reads < fullReads,
      changed:
        fingerprint(result.positions) !== fingerprint(finished.positions),
      calibrationMs,
    };
  } finally {
    clock.stop();
  }
};

export type LayoutTiming = Timing & {
  name: string;
  group: LayoutCase["group"];
  entities: number;
  elements: number;
  /** of the finished layout, the one the time limit does not cut short */
  fingerprint: string;
  /** in how many samples the refinement reached its time limit and stopped early */
  stoppedEarly: number;
  /** in how many samples the layout differs from the finished one */
  changed: number;
};

export type DetectionTiming = Timing & {
  name: string;
  state: DetectionCase["state"];
  elements: number;
  marks: number;
};

export type Results = {
  clockStepMs: number;
  /** the fixed arithmetic, before and after everything else */
  calibration: Timing;
  calibrationAfter: Timing;
  layout: LayoutTiming[];
  detection: DetectionTiming[];
};

export const runAll = async (
  inputs: Inputs,
  now: Clock,
  options: MeasureOptions = DEFAULT_OPTIONS,
  onProgress: (text: string) => void = () => {},
): Promise<Results> => {
  const clockStepMs = clockStep(now);

  onProgress("calibration");
  const calibration = await measure(spin, now, options);

  const layout: LayoutTiming[] = [];
  const clock = watchClock();
  try {
    for (const item of inputs.layout) {
      onProgress(`layout: ${item.name}`);
      const readsBefore = clock.reads();
      const finished = fingerprint(
        layoutDiscreteSearch(item.nodes, item.edges, UNLIMITED).positions,
      );
      const fullReads = clock.reads() - readsBefore;

      let sampleStart = 0;
      let stoppedEarly = 0;
      let changed = 0;
      const timing = await measure(
        () => layoutDiscreteSearch(item.nodes, item.edges),
        now,
        options,
        {
          before: () => {
            sampleStart = clock.reads();
          },
          after: (result, calls) => {
            if (clock.reads() - sampleStart < fullReads * calls) stoppedEarly++;
            if (fingerprint(result.positions) !== finished) changed++;
          },
        },
      );
      layout.push({
        ...timing,
        name: item.name,
        group: item.group,
        entities: item.entities,
        elements: item.elements,
        fingerprint: finished,
        stoppedEarly,
        changed,
      });
    }
  } finally {
    clock.stop();
  }

  const detection: DetectionTiming[] = [];
  for (const item of inputs.detection) {
    onProgress(`detection: ${item.name} (${item.state})`);
    let marks = 0;
    const timing = await measure(
      () => detect(item.nodes, item.edges),
      now,
      options,
      {
        after: (result) => {
          marks = result.length;
        },
      },
    );
    detection.push({
      ...timing,
      name: item.name,
      state: item.state,
      elements: item.elements,
      marks,
    });
  }

  onProgress("calibration, again");
  const calibrationAfter = await measure(spin, now, options);

  return { clockStepMs, calibration, calibrationAfter, layout, detection };
};

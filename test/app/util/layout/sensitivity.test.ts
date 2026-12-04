/**
 * What moving one layout parameter does, measured on thirty diagrams.
 *
 * `metricsBaseline.test.ts` records what the layout achieves with the values in
 * `params.ts`. This asks the question next to it: is any of those values
 * holding the result back? Each one is moved to either side of where it stands,
 * one at a time, and the whole corpus is laid out again.
 *
 * What it found when it was written is that the values are a position on a set
 * of trades and not an optimum. More room between elements buys fewer overlaps
 * and crossings with area. A heavier crossings weight buys crossings with edges
 * through elements. Of the 56 changes, 44 trade one measure for another, 5 only
 * lose, 5 change nothing, and the 2 that gain do it by under 2% while what they
 * lose stays inside the noise between seeds.
 *
 * No change is at least as good on every measure, and that is the one thing the
 * sweep asserts. The rest it prints, because the size of each trade is the
 * result.
 *
 * The sweep lays the corpus out more than a thousand times and takes a minute
 * and a half, so it only runs when asked:
 *
 *     LAYOUT_SENSITIVITY=1 npx jest test/app/util/layout/sensitivity.test.ts
 *
 * What always runs is the check that every diagram of the corpus still parses
 * and is laid out.
 */

import {
  PositionedNode,
  Rect,
  toAbsoluteRects,
} from "../../../../src/app/util/alignmentCandidates";
import {
  findAggregatedNodeIds,
  isAttributeNode,
} from "../../../../src/app/util/erGraph";
import { layoutDiscreteSearch } from "../../../../src/app/util/layout";
import { buildLayoutGraph } from "../../../../src/app/util/layout/buildLayoutGraph";
import {
  rectsOverlap,
  visualRectOf,
} from "../../../../src/app/util/layout/geometry";
import {
  DrawnSegment,
  boundingBox,
  diagramMetrics,
  edgesThroughNodes,
  hierarchyMetrics,
} from "../../../../src/app/util/layout/metrics";
import {
  DEFAULT_LAYOUT_PARAMS,
  LayoutParams,
} from "../../../../src/app/util/layout/params";
import { EXAMPLES, HIERARCHY_ERDOC, fromErDoc, withSizes } from "./fixtures";
import { EXTRA_DIAGRAMS, STUDY_DIAGRAMS } from "./sensitivityCorpus";

/**
 * Five shipped examples, eleven diagrams from the user study, the hierarchy
 * fixture and thirteen written for this measurement.
 */
const CORPUS: { name: string; erDoc: string }[] = [
  ...EXAMPLES.map(({ name, erDoc }) => ({ name, erDoc })),
  ...STUDY_DIAGRAMS,
  { name: "vehicles", erDoc: HIERARCHY_ERDOC },
  ...EXTRA_DIAGRAMS,
];

const STRUCTURAL = ["entity", "relationship", "isA", "aggregation"];

/**
 * What is counted on a finished layout. Lower is better for every one of them.
 *
 * - `overlaps`: pairs of shapes drawn over each other, plus attributes drawn
 *   over anything that is not their owner
 * - `throughNodes`: edges that pass under an element they do not join
 * - `crossings`, `unaligned`: over every edge, the attributes' included
 * - `area`, `length`: of the bounding box of what is drawn, and of all edges
 * - `invertedIsa`: subclasses not drawn below their superclass
 */
const MEASURES = [
  "overlaps",
  "throughNodes",
  "crossings",
  "unaligned",
  "area",
  "length",
  "invertedIsa",
] as const;
type Measure = (typeof MEASURES)[number];
type Measured = Record<Measure, number>;

const measure = (erDoc: string, params: LayoutParams): Measured => {
  const { nodes, edges } = fromErDoc(erDoc);
  const { positions, sizes } = layoutDiscreteSearch(nodes, edges, params);
  // aggregations are scored at the box the layout cut for them
  const typed = withSizes(nodes, sizes) as unknown as PositionedNode[];
  const placed = typed.map((node) => ({
    ...node,
    position: positions.get(node.id) ?? node.position,
  }));
  const rects = toAbsoluteRects(placed, { structuralOnly: false });
  const byId = new Map(rects.map((rect) => [rect.id, rect]));
  const nodeById = new Map(placed.map((node) => [node.id, node]));
  const parentOf = new Map(placed.map((node) => [node.id, node.parentNode]));
  const centres = new Map(
    rects.map((rect) => [
      rect.id,
      { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 },
    ]),
  );

  const segments: DrawnSegment[] = [];
  for (const edge of edges) {
    const a = centres.get(edge.source);
    const b = centres.get(edge.target);
    if (a !== undefined && b !== undefined)
      segments.push({ a, b, from: edge.source, to: edge.target });
  }

  // an aggregation's members are represented at the top level by the box that
  // contains them, as in metricsBaseline.test.ts
  const contained = findAggregatedNodeIds(placed);
  const structural: Rect[] = rects.filter(
    (rect) =>
      !contained.has(rect.id) &&
      STRUCTURAL.includes(nodeById.get(rect.id)?.type ?? ""),
  );
  const structuralIds = new Set(structural.map((rect) => rect.id));
  const metrics = diagramMetrics(structural, segments);
  const throughNodes = edgesThroughNodes(
    structural,
    segments.filter(
      (segment) =>
        structuralIds.has(segment.from) && structuralIds.has(segment.to),
    ),
    (rectId, nodeId) => parentOf.get(nodeId) === rectId,
  );

  // overlaps are judged on what is drawn, as in examples.test.ts: a diamond
  // and a triangle cover less than the box React Flow gives them
  const visual = rects.map((rect) =>
    visualRectOf(
      rect.id,
      nodeById.get(rect.id)?.type ?? "",
      { x: rect.x, y: rect.y },
      rect.width,
      rect.height,
    ),
  );
  const visualById = new Map(visual.map((rect) => [rect.id, rect]));

  const attributeCollisions = new Set<string>();
  for (const node of placed) {
    if (!isAttributeNode(node as never)) continue;
    const mine = visualById.get(node.id);
    if (mine === undefined) continue;
    for (const other of visual) {
      if (other.id === node.id) continue;
      if (other.id === parentOf.get(node.id)) continue;
      if (parentOf.get(other.id) === node.id) continue;
      if (nodeById.get(other.id)?.type === "aggregation") continue;
      if (rectsOverlap(mine, other))
        attributeCollisions.add([node.id, other.id].sort().join("/"));
    }
  }

  let shapeOverlaps = 0;
  const shapes = visual.filter((rect) =>
    STRUCTURAL.includes(nodeById.get(rect.id)?.type ?? ""),
  );
  for (let i = 0; i < shapes.length; i++)
    for (let j = i + 1; j < shapes.length; j++) {
      // a member and the aggregation box around it are meant to overlap
      if (parentOf.get(shapes[i].id) === shapes[j].id) continue;
      if (parentOf.get(shapes[j].id) === shapes[i].id) continue;
      if (rectsOverlap(shapes[i], shapes[j])) shapeOverlaps++;
    }

  const graph = buildLayoutGraph(typed as never, edges as never, params);
  const isa = hierarchyMetrics(
    graph,
    centres,
    typed.map((node) => node.id),
  );
  const box = boundingBox(visual);

  return {
    overlaps: shapeOverlaps + attributeCollisions.size,
    throughNodes,
    crossings: metrics.crossings,
    unaligned: metrics.edges - metrics.axisAlignedEdges,
    area: box.width * box.height,
    length: metrics.totalEdgeLength,
    invertedIsa: isa.links - isa.downward,
  };
};

describe("sensitivity corpus", () => {
  it("has thirty diagrams", () => {
    expect(CORPUS).toHaveLength(30);
    expect(new Set(CORPUS.map(({ name }) => name)).size).toBe(30);
  });

  it.each(CORPUS)("lays out $name", ({ erDoc }) => {
    const { nodes, edges } = fromErDoc(erDoc);
    expect(nodes.length).toBeGreaterThan(1);
    const { positions } = layoutDiscreteSearch(nodes, edges);
    expect(positions.size).toBe(nodes.length);
    const measured = measure(erDoc, DEFAULT_LAYOUT_PARAMS);
    expect(measured.area).toBeGreaterThan(0);
    expect(measured.invertedIsa).toBe(0);
  });
});

const D = DEFAULT_LAYOUT_PARAMS;
type Variant = { name: string; params: LayoutParams };

const values = (
  name: string,
  tried: number[],
  change: (value: number) => Partial<LayoutParams>,
): Variant[] =>
  tried.map((value) => ({
    name: `${name} ${value}`,
    params: { ...D, ...change(value) },
  }));

const weight = (key: keyof typeof D.weights, tried: number[]): Variant[] =>
  values(`weights.${key}`, tried, (value) => ({
    weights: { ...D.weights, [key]: value },
  }));

/**
 * Each value moved to both sides of where it stands, by enough to matter and
 * by more than that. The value in `params.ts` is never in its own list.
 */
const VARIANTS: Variant[] = [
  ...values("gridStep", [40, 50, 70, 80], (gridStep) => ({ gridStep })),
  ...values("maxSteps", [2, 4, 6, 7, 12], (maxSteps) => ({ maxSteps })),
  ...values("minSeparation", [15, 30, 60, 75], (minSeparation) => ({
    minSeparation,
  })),
  ...values("haloFactor", [0, 0.3, 0.8, 1], (haloFactor) => ({ haloFactor })),
  ...values("attributeGap", [10, 20, 40, 50], (attributeGap) => ({
    attributeGap,
  })),
  ...values("aggregationPadding", [20, 60], (aggregationPadding) => ({
    aggregationPadding,
  })),
  // at the unrelaxed value the rung does nothing, which is the same as not
  // having it
  ...values("relax.maxStepsCeiling", [D.maxSteps, 32], (maxStepsCeiling) => ({
    relax: { ...D.relax, maxStepsCeiling },
  })),
  ...values(
    "relax.minSeparationFloor",
    [0, D.minSeparation],
    (minSeparationFloor) => ({ relax: { ...D.relax, minSeparationFloor } }),
  ),
  ...weight("throughNode", [0, 50, 75, 300, 1000]),
  ...weight("crossings", [0, 50, 200, 400]),
  ...weight("isaDown", [0, 400]),
  ...weight("aspect", [0, 8, 12, 50, 100]),
  ...weight("unaligned", [0, 100]),
  ...weight("compactness", [0, 0.1, 0.6, 1.2]),
  ...weight("length", [0, 0.08, 0.2]),
  {
    name: "refine off",
    params: { ...D, refine: { ...D.refine, enabled: false } },
  },
  ...values("refine.iterations", [150, 2400], (iterations) => ({
    refine: { ...D.refine, iterations },
  })),
  // not a tuned number but a choice of what counts as a tree: at 3 a lone
  // subclass is left to the search
  ...values("hierarchy.minMembers", [3], (minMembers) => ({
    hierarchy: { ...D.hierarchy, minMembers },
  })),
];

/** The refinement is the only random stage, so the seed is all that varies. */
const SEEDS = 20;

/**
 * The corpus totals, one entry per seed.
 *
 * The time budget is lifted so that the iteration count is the only limit.
 * These diagrams finish far inside 250ms, but a result that could depend on how
 * busy the machine is would not be a measurement.
 */
const totalsPerSeed = (params: LayoutParams): Measured[] => {
  // without refinement nothing is random, and one run is the whole story
  const seeds = params.refine.enabled ? SEEDS : 1;
  return Array.from({ length: seeds }, (_, index) => {
    const seeded: LayoutParams = {
      ...params,
      refine: { ...params.refine, seed: index + 1, timeBudgetMs: 600_000 },
    };
    const totals = Object.fromEntries(
      MEASURES.map((key) => [key, 0]),
    ) as Measured;
    for (const { erDoc } of CORPUS) {
      const measured = measure(erDoc, seeded);
      for (const key of MEASURES) totals[key] += measured[key];
    }
    return totals;
  });
};

const mean = (numbers: number[]) =>
  numbers.reduce((sum, value) => sum + value, 0) / numbers.length;

/**
 * A variant against the current values, seed by seed.
 *
 * A difference is `real` when it is more than twice its standard error away
 * from zero. Pairing by seed matters: the seed alone moves the corpus totals by
 * about one overlap, two edges through an element and four crossings, which is
 * more than most of these changes do.
 */
const compare = (variant: Measured[], current: Measured[], key: Measure) => {
  const differences = current.map(
    (totals, seed) => (variant[seed] ?? variant[0])[key] - totals[key],
  );
  const difference = mean(differences);
  const variance =
    differences.reduce((sum, value) => sum + (value - difference) ** 2, 0) /
    (differences.length - 1);
  const standardError = Math.sqrt(variance / differences.length);
  return {
    difference,
    real: difference !== 0 && Math.abs(difference) >= 2 * standardError,
  };
};

const sweep = process.env.LAYOUT_SENSITIVITY === "1" ? describe : describe.skip;

sweep("layout sensitivity", () => {
  it("finds no value that is at least as good on every measure", () => {
    const current = totalsPerSeed(D);
    const base = Object.fromEntries(
      MEASURES.map((key) => [key, mean(current.map((totals) => totals[key]))]),
    ) as Measured;

    const pad = (text: string, width: number) => text.padStart(width);
    const lines = [
      `layout sensitivity: ${CORPUS.length} diagrams, ${SEEDS} seeds, one value changed at a time`,
      "change against the current values, same seed. * = beyond the noise between seeds",
      "",
      "variant".padEnd(30) + MEASURES.map((key) => pad(key, 13)).join(""),
      "current values".padEnd(30) +
        MEASURES.map((key) =>
          pad(
            key === "area" || key === "length"
              ? Math.round(base[key]).toString()
              : base[key].toFixed(2),
            13,
          ),
        ).join(""),
      "",
    ];

    const verdicts: Record<string, string[]> = {
      "trades one measure for another": [],
      "only loses": [],
      "changes nothing": [],
      "only gains": [],
    };
    const dominating: string[] = [];

    for (const { name, params } of VARIANTS) {
      const totals = totalsPerSeed(params);
      const changes = MEASURES.map((key) => ({
        key,
        ...compare(totals, current, key),
      }));
      const gains = changes.filter(
        ({ real, difference }) => real && difference < 0,
      );
      const losses = changes.filter(
        ({ real, difference }) => real && difference > 0,
      );
      const verdict =
        gains.length > 0 && losses.length > 0
          ? "trades one measure for another"
          : losses.length > 0
          ? "only loses"
          : gains.length > 0
          ? "only gains"
          : "changes nothing";
      verdicts[verdict].push(name);

      // judged on the plain means, so a variant needs no margin over the
      // noise to count as better on a measure
      if (
        changes.every(({ difference }) => difference <= 0) &&
        changes.some(({ difference }) => difference < 0)
      )
        dominating.push(name);

      lines.push(
        name.padEnd(30) +
          changes
            .map(({ key, difference, real }) => {
              // nothing to take a percentage of when the current total is zero
              const shown =
                base[key] === 0
                  ? `${difference >= 0 ? "+" : ""}${difference.toFixed(2)}`
                  : `${difference >= 0 ? "+" : ""}${(
                      (100 * difference) /
                      base[key]
                    ).toFixed(1)}%`;
              return pad(shown + (real ? "*" : " "), 13);
            })
            .join("") +
          `   ${verdict}`,
      );
    }

    lines.push("");
    for (const [verdict, names] of Object.entries(verdicts))
      lines.push(
        `${names.length} ${verdict}` +
          (verdict === "only gains" && names.length > 0
            ? `: ${names.join(", ")}`
            : ""),
      );
    // eslint-disable-next-line no-console
    console.log(lines.join("\n"));

    expect(dominating).toEqual([]);
  }, 3_600_000);
});

/**
 * Builds the diagrams the timing run uses, and times them in the test runner.
 *
 * The diagrams come out of the app's real pipeline (`fromErDoc`: parser, then
 * `erToReactflowElements`, then the sizes the tests give each node), so every
 * environment is handed exactly what the layout tests are. The timing done here
 * is the one the thesis already reports: the code called inside Jest.
 *
 * Not part of the test suite: the name does not match Jest's pattern, so
 * `npm test` never picks it up. run.mjs asks for it by path.
 */

import { mkdirSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { layoutDiscreteSearch } from "../src/app/util/layout";
import type { LayoutInputEdge, LayoutInputNode } from "../src/app/util/layout";
import {
  EXAMPLES,
  fromErDoc,
  withSizes,
} from "../test/app/util/layout/fixtures";
import { DEFAULT_OPTIONS, fingerprint, runAll } from "./timed";
import type { Inputs, MeasureOptions } from "./timed";

const OUT = process.env.BROWSER_TIMING_OUT ?? join(tmpdir(), "erdoc-timing");
const OPTIONS: MeasureOptions = {
  ...DEFAULT_OPTIONS,
  ...JSON.parse(process.env.BROWSER_TIMING_OPTIONS ?? "{}"),
};
/** "0" to only build the diagrams. */
const TIMED = process.env.BROWSER_TIMING_IN_JEST !== "0";

/** How many entities each synthetic diagram has. */
const SYNTHETIC_SIZES = [10, 20, 40, 80];

/** The number of elements the thesis gives for each of those sizes. */
const EXPECTED_ELEMENTS: Record<number, number> = {
  10: 51,
  20: 104,
  40: 211,
  80: 424,
};

/**
 * Entities with three attributes each, joined in a chain by relationships, plus
 * one more relationship every three entities: the diagrams the thesis describes
 * for its timing table.
 *
 * Rebuilt from that description, since the script that made the originals was
 * not kept in the repository. It gives the same number of elements for each
 * size, which is checked below; which entities the extra relationships join is
 * a guess (each one skips two entities).
 */
const syntheticErDoc = (entities: number): string => {
  const blocks: string[] = [];
  for (let index = 0; index < entities; index++)
    blocks.push(
      `entity E${index} {\n  id${index} key\n  a${index}\n  b${index}\n}`,
    );
  for (let index = 0; index + 1 < entities; index++)
    blocks.push(`relation R${index}(E${index}, E${index + 1})`);
  for (let index = 3; index + 3 < entities; index += 3)
    blocks.push(`relation X${index}(E${index}, E${index + 3})`);
  return blocks.join("\n\n");
};

/** Exactly the fields the app hands the layout (layout/toReactflow.ts, `toInput`). */
const toInput = (node: LayoutInputNode): LayoutInputNode => ({
  id: node.id,
  type: node.type,
  parentNode: node.parentNode,
  hidden: node.hidden,
  width: node.width,
  height: node.height,
  position: { x: node.position.x, y: node.position.y },
  data: { erId: node.data?.erId },
});

const positionsOf = (nodes: LayoutInputNode[], edges: LayoutInputEdge[]) =>
  fingerprint(layoutDiscreteSearch(nodes, edges).positions);

/**
 * A diagram as every environment receives it: plain objects, through JSON.
 *
 * Fails if that changes the layout in any way, so what is timed is what the
 * layout tests exercise.
 */
const diagramOf = (erDoc: string) => {
  const built = fromErDoc(erDoc);
  const plain: { nodes: LayoutInputNode[]; edges: LayoutInputEdge[] } =
    JSON.parse(
      JSON.stringify({
        nodes: built.nodes.map(toInput),
        edges: built.edges.map((edge) => ({
          id: edge.id,
          source: edge.source,
          target: edge.target,
        })),
      }),
    );
  expect(positionsOf(plain.nodes, plain.edges)).toBe(
    positionsOf(built.nodes, built.edges),
  );
  return plain;
};

/** The diagram after a layout: everything moved, and each box at its new size. */
const ordered = (nodes: LayoutInputNode[], edges: LayoutInputEdge[]) => {
  const { positions, sizes } = layoutDiscreteSearch(nodes, edges);
  return withSizes(nodes, sizes).map((node) => ({
    ...node,
    position: positions.get(node.id) ?? node.position,
  }));
};

const entitiesIn = (nodes: LayoutInputNode[]) =>
  nodes.filter((node) => node.type === "entity").length;

/** A clock with a finer step than the one jsdom gives a test. */
const now = () => {
  const [seconds, nanoseconds] = process.hrtime();
  return seconds * 1e3 + nanoseconds / 1e6;
};

jest.setTimeout(60 * 60 * 1000);

test("prepares the diagrams and times them in the test runner", async () => {
  const inputs: Inputs = { layout: [], detection: [] };

  for (const example of EXAMPLES) {
    const { nodes, edges } = diagramOf(example.erDoc);
    inputs.layout.push({
      name: example.name,
      group: "example",
      entities: entitiesIn(nodes),
      elements: nodes.length,
      nodes,
      edges,
    });
    inputs.detection.push(
      {
        name: example.name,
        state: "ordered",
        elements: nodes.length,
        nodes: ordered(nodes, edges),
        edges,
      },
      {
        name: example.name,
        state: "default",
        elements: nodes.length,
        nodes,
        edges,
      },
    );
  }

  for (const size of SYNTHETIC_SIZES) {
    const { nodes, edges } = diagramOf(syntheticErDoc(size));
    expect(entitiesIn(nodes)).toBe(size);
    expect(nodes.length).toBe(EXPECTED_ELEMENTS[size]);
    inputs.layout.push({
      name: `synthetic-${size}`,
      group: "synthetic",
      entities: size,
      elements: nodes.length,
      nodes,
      edges,
    });
  }

  mkdirSync(OUT, { recursive: true });
  const serialised = JSON.stringify(inputs);
  writeFileSync(join(OUT, "inputs.json"), serialised);

  if (!TIMED) return;
  const results = await runAll(
    JSON.parse(serialised) as Inputs,
    now,
    OPTIONS,
    (text) => process.stdout.write(`  [jest] ${text}\n`),
  );
  writeFileSync(join(OUT, "jest.json"), JSON.stringify(results));
});

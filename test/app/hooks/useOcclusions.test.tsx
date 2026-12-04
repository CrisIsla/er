import { act, render } from "@testing-library/react";
import {
  Edge,
  HandleElement,
  Node,
  Position,
  ReactFlowProvider,
  internalsSymbol,
  useStoreApi,
} from "reactflow";
import {
  DiagramSettingsProvider,
  useDiagramSettings,
} from "../../../src/app/hooks/useDiagramSettings";
import { useOcclusions } from "../../../src/app/hooks/useOcclusions";
import { Occlusion } from "../../../src/app/util/occlusion";

let marks: Occlusion[];
let store: ReturnType<typeof useStoreApi>;
let setSetting: ReturnType<typeof useDiagramSettings>["setSetting"];

const Probe = () => {
  marks = useOcclusions(false);
  store = useStoreApi();
  setSetting = useDiagramSettings().setSetting;
  return null;
};

const WIDTH = 100;
const HEIGHT = 50;

/** An entity as the diagram hands it to React Flow: placed, not yet measured. */
const entity = (id: string, x: number, y = 0): Node => ({
  id,
  type: "entity",
  position: { x, y },
  data: {},
});

/** One handle in the middle of each side, which is where a role-less edge attaches. */
const handles: HandleElement[] = [
  { position: Position.Left, x: 0, y: HEIGHT / 2 },
  { position: Position.Right, x: WIDTH, y: HEIGHT / 2 },
  { position: Position.Top, x: WIDTH / 2, y: 0 },
  { position: Position.Bottom, x: WIDTH / 2, y: HEIGHT },
].map((handle) => ({ id: null, width: 0, height: 0, ...handle }));

const mount = (nodes: Node[], edges: Edge[]) => {
  render(
    <ReactFlowProvider>
      <DiagramSettingsProvider>
        <Probe />
      </DiagramSettingsProvider>
    </ReactFlowProvider>,
  );
  act(() => {
    setSetting("highlightOcclusions", true);
    // on the handles, which is the route these tests are about: aimed at the
    // centres, a line is worked out from the outlines and needs no handle
    setSetting("edgeAnchor", "side");
    store.getState().setNodes(nodes);
    store.getState().setEdges(edges);
  });
};

/**
 * What React Flow's measuring pass leaves in the store, written the way
 * `updateNodeDimensions` writes it: the node's box and where its handles sit,
 * the handles under `internalsSymbol` as an ordinary property.
 */
const measure = () =>
  act(() => {
    const { nodeInternals } = store.getState();
    for (const [id, node] of nodeInternals)
      nodeInternals.set(id, {
        ...node,
        [internalsSymbol]: {
          ...node[internalsSymbol],
          handleBounds: { source: handles, target: handles },
        },
        width: WIDTH,
        height: HEIGHT,
      });
    store.setState({ nodeInternals: new Map(nodeInternals) });
  });

/**
 * What a controlled diagram does after every change, a drag above all: the
 * nodes come back in through `setNodes`, which rebuilds every node's internals
 * and puts the handles back under a symbol that is no longer enumerable.
 */
const setAgain = (move: (node: Node) => Node = (node) => node) =>
  act(() => {
    const { getNodes, setNodes } = store.getState();
    setNodes(getNodes().map((node) => move({ ...node })));
  });

const at = (id: string, x: number, y: number) => (node: Node) =>
  node.id === id ? { ...node, position: { x, y } } : node;

// `a` and `b` are joined by a line along y = 25, and `between` sits on it
const diagram = () =>
  mount(
    [entity("a", 0), entity("between", 150), entity("b", 400)],
    [{ id: "a->b", source: "a", target: "b" }],
  );

const lineUnderBetween = [
  expect.objectContaining({
    kind: "edge",
    edgeId: "a->b",
    shapeId: "between",
    spans: [
      [
        { x: 150, y: 25 },
        { x: 250, y: 25 },
      ],
    ],
  }),
];

describe("useOcclusions", () => {
  it("says nothing until the nodes have been measured", () => {
    diagram();

    expect(marks).toEqual([]);
  });

  it("marks a line that runs under a shape", () => {
    diagram();
    measure();

    expect(marks).toEqual(lineUnderBetween);
  });

  // The marks used to be worked out from copies of the nodes, and a copy does
  // not carry a property that is not enumerable. So the handles were only
  // there in the pass right after measuring, and the first drag -- which sets
  // the nodes again -- left every edge without a route and every line mark gone.
  it("keeps the mark once the nodes have been set again, as a drag does", () => {
    diagram();
    measure();

    // dragged along the line it is on: the line still runs under `between`
    setAgain(at("b", 420, 0));

    expect(marks).toEqual(lineUnderBetween);
  });

  it("drops the mark when the shape is dragged off the line", () => {
    diagram();
    measure();

    setAgain(at("between", 150, 200));

    expect(marks).toEqual([]);
  });

  it("marks a line a shape is dragged onto", () => {
    mount(
      [entity("a", 0), entity("between", 150, 200), entity("b", 400)],
      [{ id: "a->b", source: "a", target: "b" }],
    );
    measure();
    expect(marks).toEqual([]);

    setAgain(at("between", 150, 0));

    expect(marks).toEqual(lineUnderBetween);
  });
});

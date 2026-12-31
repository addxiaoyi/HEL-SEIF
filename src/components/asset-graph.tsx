import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type MouseEventHandler,
} from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  BaseEdge,
  Handle,
  MiniMap,
  MarkerType,
  Position,
  useNodesState,
  useNodesInitialized,
  useReactFlow,
  useUpdateNodeInternals,
  type Node,
  type NodeProps,
  type EdgeProps,
} from "@xyflow/react";
import {
  Globe,
  Expand,
  Map,
  Shield,
  Server,
  Mail,
  KeyRound,
  Sparkles,
  Maximize,
  Shrink,
  Minus,
  Plus,
  RotateCcw,
  Link2,
  FileText,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import "@xyflow/react/dist/style.css";
import {
  resourceGraph,
  resourceKey,
  resourceRelationPath,
  type ResourceRow,
  type Relation,
} from "@/lib/resource-relations.mjs";
import { updateResourceRelation } from "@/lib/resource-relation-actions";
import { useDocuments } from "@/lib/documents";
import { toast } from "sonner";
import { KIND_LABEL } from "@/lib/status";
import { t } from "@/lib/i18n";
import { reduceMotion } from "@/lib/motion";
import { useSettings } from "@/lib/settings";
import { openFromEvent } from "@/lib/open-asset";
import { StatusBadge } from "./ui/status-badge";
import { Button } from "./ui/button";
import { useAppStore } from "@/lib/store";
import { ResourceRelationsPanel } from "./resource-relations-panel";
import "./resource-relations.css";

type AssetNode = Node<{ asset: ResourceRow; vertical: boolean }, "asset">;
const GRAPH_NODE_LIMIT = 300;
const OVERFLOW_PAGE_SIZE = 24;
const ICONS = {
  domain: Globe,
  cert: Shield,
  server: Server,
  mail: Mail,
  ai: Sparkles,
  secret: KeyRound,
  service: Globe,
  document: FileText,
};
async function openResource(asset: ResourceRow, event: MouseEvent<HTMLElement>) {
  const button = event.currentTarget;
  const graph = button.closest(".asset-graph");
  const inFullscreen = graph && document.fullscreenElement === graph;
  if (asset.kind !== "document" && !inFullscreen) {
    openFromEvent(event, asset.kind, asset.id);
    return;
  }
  const { left: x, top: y, width: w, height: h } = button.getBoundingClientRect();
  if (inFullscreen) {
    try {
      await document.exitFullscreen();
    } catch {
      toast.error(t("无法退出关系图全屏。"));
      return;
    }
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
  if (asset.kind !== "document") {
    useAppStore.getState().setExpanded({ kind: asset.kind, id: asset.id, origin: { x, y, w, h } });
    return;
  }
  try {
    await useDocuments.getState().open(asset.id);
    useAppStore.getState().setView("docs");
  } catch (error) {
    toast.error(error instanceof Error ? error.message : String(error));
  }
}

function GraphNode({ id, data, isConnectable }: NodeProps<AssetNode>) {
  const updateNodeInternals = useUpdateNodeInternals();
  useEffect(() => updateNodeInternals(id), [id, data.vertical, updateNodeInternals]);
  const asset = data.asset;
  const Icon = ICONS[asset.kind];
  const openAsset: MouseEventHandler<HTMLButtonElement> = (event) =>
    void openResource(asset, event);
  return (
    <div className="asset-graph-node" data-asset-id={asset.id} data-asset-kind={asset.kind}>
      <Handle
        type="target"
        position={data.vertical ? Position.Top : Position.Left}
        isConnectable={isConnectable}
      />
      <div className="graph-node-meta">
        <span>
          <Icon className="size-4" />
          {t(asset.kind === "document" ? "文档" : KIND_LABEL[asset.kind])}
        </span>
        {asset.kind !== "document" && <StatusBadge status={asset.status} pending={asset.pending} />}
      </div>
      <button className="nodrag asset-name" title={t("查看 {0}", asset.name)} onClick={openAsset}>
        <span>{asset.name}</span>
        <small>{asset.detail}</small>
      </button>
      <Handle
        type="source"
        position={data.vertical ? Position.Bottom : Position.Right}
        isConnectable={isConnectable}
      />
    </div>
  );
}
const nodeTypes = { asset: GraphNode };
function ResourceEdge(props: EdgeProps) {
  const path = resourceRelationPath({
    sourceX: props.sourceX,
    sourceY: props.sourceY,
    targetX: props.targetX,
    targetY: props.targetY,
    vertical: Boolean(props.data?.vertical),
    bypass: Boolean(props.data?.bypass),
    lane: Number(props.data?.lane ?? -40),
  });
  return <BaseEdge id={props.id} path={path} style={props.style} markerEnd={props.markerEnd} />;
}
const edgeTypes = { resource: ResourceEdge };

export default function AssetGraph(props: {
  rows: ResourceRow[];
  resources: ResourceRow[];
  relations: Relation[];
  graphRelations: Relation[];
  impact?: boolean;
  impactServiceCount?: number;
}) {
  const [manage, setManage] = useState(false);
  const [overflowPage, setOverflowPage] = useState(0);
  const overflow = props.rows.slice(GRAPH_NODE_LIMIT);
  const pageCount = Math.max(1, Math.ceil(overflow.length / OVERFLOW_PAGE_SIZE));
  const pageRows = overflow.slice(
    overflowPage * OVERFLOW_PAGE_SIZE,
    (overflowPage + 1) * OVERFLOW_PAGE_SIZE,
  );
  useEffect(() => setOverflowPage(0), [props.rows]);
  return (
    <div className="resource-graph-workspace">
      <div className="resource-graph-intro">
        <p>
          {props.impact
            ? t(
                "当前显示受影响的服务与排查线索。箭头表示服务配置的运行依赖，实线表示已保存关联，虚线表示文档绑定。",
              )
            : t("实线表示已保存关联，虚线表示文档绑定。拖动连线或通过管理面板自由组合资源。")}
          {props.impact && props.impactServiceCount !== undefined
            ? ` ${t("已发现 {0} 项服务影响", props.impactServiceCount)}`
            : ""}
        </p>
        <Button
          variant="outline"
          size="sm"
          aria-expanded={manage}
          onClick={() => setManage(!manage)}
        >
          <Link2 />
          {t("管理资源关联")}
        </Button>
      </div>
      {manage && <ResourceRelationsPanel resources={props.resources} relations={props.relations} />}
      {overflow.length > 0 && (
        <section className="resource-overflow" aria-label={t("画布外的关联资源")}>
          <div className="resource-overflow-head">
            <p className="text-sm text-muted">
              {t("画布显示前 300 项资源，以下清单包含其余 {0} 项。", overflow.length)}
            </p>
            <span className="text-sm text-muted">
              {t("第 {0} / {1} 页", overflowPage + 1, pageCount)}
            </span>
          </div>
          <div className="resource-overflow-list">
            {pageRows.map((asset) => {
              const Icon = ICONS[asset.kind];
              return (
                <button
                  key={resourceKey(asset)}
                  className="resource-overflow-item"
                  title={t("查看 {0}", asset.name)}
                  onClick={(event) => void openResource(asset, event)}
                >
                  <Icon className="size-4 shrink-0" />
                  <span>
                    <strong>{asset.name}</strong>
                    <small>
                      {asset.detail ||
                        t(asset.kind === "document" ? "文档" : KIND_LABEL[asset.kind])}
                    </small>
                  </span>
                </button>
              );
            })}
          </div>
          {pageCount > 1 && (
            <div className="resource-overflow-controls">
              <Button
                size="sm"
                variant="ghost"
                disabled={overflowPage === 0}
                aria-label={t("上一页")}
                onClick={() => setOverflowPage((page) => Math.max(0, page - 1))}
              >
                <ChevronLeft />
                {t("上一页")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={overflowPage >= pageCount - 1}
                aria-label={t("下一页")}
                onClick={() => setOverflowPage((page) => Math.min(pageCount - 1, page + 1))}
              >
                {t("下一页")}
                <ChevronRight />
              </Button>
            </div>
          )}
        </section>
      )}
      <ReactFlowProvider>
        <GraphCanvas
          rows={props.rows.slice(0, GRAPH_NODE_LIMIT)}
          relations={props.graphRelations}
        />
      </ReactFlowProvider>
    </div>
  );
}

function GraphCanvas({ rows, relations }: { rows: ResourceRow[]; relations: Relation[] }) {
  const container = useRef<HTMLDivElement>(null);
  const [vertical, setVertical] = useState(false);
  const [frameSize, setFrameSize] = useState("");
  const [layoutRevision, setLayoutRevision] = useState(0);
  const nodesInitialized = useNodesInitialized();
  const [linkMode, setLinkMode] = useState(false);
  const [minimap, setMinimap] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const graph = useMemo(
    () => resourceGraph(rows, relations, vertical),
    [rows, relations, vertical],
  );
  const [nodes, setNodes, onNodesChange] = useNodesState<AssetNode>(graph.nodes);
  const edges = useMemo(() => {
    const outerBoundary = Math.min(
      0,
      ...nodes.map((node) => (vertical ? node.position.x : node.position.y)),
    );
    return graph.edges.map((edge) => ({
      ...edge,
      markerEnd:
        edge.data.relation.type === "impact" ? { type: MarkerType.ArrowClosed } : undefined,
      data: { ...edge.data, lane: outerBoundary - edge.data.laneOffset },
    }));
  }, [graph.edges, nodes, vertical]);
  const { fitBounds, getNodes, getNodesBounds, zoomIn, zoomOut } = useReactFlow();
  const theme = useSettings((s) => s.resolved);
  const duration = reduceMotion() ? 0 : 180;
  const topology = JSON.stringify([vertical, graph.nodes.map((node) => node.id)]);
  const previousTopology = useRef(topology);
  const routeMargin = Math.max(
    24,
    ...graph.edges.filter((edge) => edge.data.bypass).map((edge) => edge.data.laneOffset + 16),
  );
  const fitGraph = useCallback(
    (transition = 0) => {
      const expectedIds = new Set<string>(JSON.parse(topology)[1]);
      const current = getNodes();
      if (
        !current.length ||
        current.length !== expectedIds.size ||
        current.some(
          (node) => !expectedIds.has(node.id) || !node.measured?.width || !node.measured?.height,
        )
      )
        return;
      const bounds = getNodesBounds(current);
      // 适配须纳入外侧绕线，不能只按卡片边界缩放，否则窄屏会裁掉跨列关联。
      void fitBounds(
        {
          x: bounds.x - (vertical ? routeMargin : 32),
          y: bounds.y - (vertical ? 32 : routeMargin),
          width: bounds.width + (vertical ? routeMargin : 32) + 32,
          height: bounds.height + (vertical ? 32 : routeMargin) + 32,
        },
        { padding: 0.12, duration: transition },
      );
    },
    [fitBounds, getNodes, getNodesBounds, topology, routeMargin, vertical],
  );
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const resize = () => {
      setVertical(element.clientWidth < 600);
      setFrameSize(`${element.clientWidth}:${element.clientHeight}`);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const syncFullscreen = () => setFullscreen(document.fullscreenElement === container.current);
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);
  const toggleFullscreen = async () => {
    const element = container.current;
    if (!element) return;
    const exiting = document.fullscreenElement === element;
    try {
      if (exiting) await document.exitFullscreen();
      else await element.requestFullscreen();
    } catch {
      toast.error(t(exiting ? "无法退出关系图全屏。" : "无法全屏显示关系图。"));
    }
  };
  const fullscreenLabel = t(fullscreen ? "退出关系图全屏" : "全屏查看关系图");
  useEffect(() => {
    // 数据更新保留拖动位置；筛选导致节点集合变化时重新布局并适配。
    const preserve = previousTopology.current === topology;
    previousTopology.current = topology;
    setNodes((previous) =>
      graph.nodes.map((node) => {
        const old = previous.find((item) => item.id === node.id);
        return {
          ...old,
          ...node,
          position: (preserve && old?.position) || node.position,
        };
      }),
    );
  }, [graph.nodes, setNodes, topology]);
  useEffect(() => {
    if (!nodesInitialized) return;
    // 等受控节点和连接点完成测量，再统一适配，避免两套初始 fit 互相覆盖。
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => fitGraph());
    });
    return () => cancelAnimationFrame(frame);
  }, [fitGraph, nodesInitialized, frameSize, layoutRevision]);
  return (
    <div ref={container} className="asset-graph" role="region" aria-label={t("资产关系图")}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        minZoom={0.1}
        maxZoom={1.8}
        nodesConnectable={linkMode}
        onConnect={({ source, target }) => {
          if (!linkMode) return;
          const from = rows.find((row) => encodeURIComponent(resourceKey(row)) === source);
          const to = rows.find((row) => encodeURIComponent(resourceKey(row)) === target);
          if (from && to)
            void updateResourceRelation(from, to).catch((error) =>
              toast.error(t(String(error.message))),
            );
        }}
        edgesFocusable={false}
        deleteKeyCode={null}
        colorMode={theme}
        ariaLabelConfig={{
          "node.a11yDescription.default": t("资产节点"),
          "node.a11yDescription.keyboardDisabled": t("资产节点"),
        }}
      >
        {minimap && nodes.length > 0 && (
          <MiniMap className="graph-minimap" ariaLabel={t("导航小地图")} pannable zoomable />
        )}
      </ReactFlow>
      <div className="graph-toolbar">
        <span className="graph-count">
          {t("{0} 项资源 · {1} 条已确认关联", rows.length, graph.edges.length)}
        </span>
        <div className="graph-controls">
          <Button
            size="icon-sm"
            variant={linkMode ? "solid" : "ghost"}
            aria-pressed={linkMode}
            title={t("连接资产")}
            aria-label={t("连接资产")}
            onClick={() => setLinkMode(!linkMode)}
          >
            <Link2 className="size-4" />
          </Button>
          <Button
            size="icon-sm"
            variant={minimap ? "secondary" : "ghost"}
            aria-pressed={minimap}
            title={t("导航小地图")}
            aria-label={t("导航小地图")}
            onClick={() => setMinimap((visible) => !visible)}
            disabled={nodes.length === 0}
          >
            <Map className="size-4" />
          </Button>
          {document.fullscreenEnabled && (
            <Button
              size="icon-sm"
              variant="ghost"
              title={fullscreenLabel}
              aria-label={fullscreenLabel}
              onClick={toggleFullscreen}
            >
              {fullscreen ? <Shrink className="size-4" /> : <Expand className="size-4" />}
            </Button>
          )}
          <Button
            size="icon-sm"
            variant="ghost"
            title={t("放大")}
            aria-label={t("放大")}
            onClick={() => void zoomIn({ duration })}
          >
            <Plus className="size-4" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            title={t("缩小")}
            aria-label={t("缩小")}
            onClick={() => void zoomOut({ duration })}
          >
            <Minus className="size-4" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            title={t("适应画布")}
            aria-label={t("适应画布")}
            onClick={() => fitGraph(duration)}
          >
            <Maximize className="size-4" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            title={t("重排节点")}
            aria-label={t("重排节点")}
            onClick={() => {
              setNodes(graph.nodes);
              setLayoutRevision((value) => value + 1);
            }}
          >
            <RotateCcw className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}

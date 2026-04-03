import { useEffect, useState } from 'react';
import { GitBranch, Clock, Cpu } from 'lucide-react';

interface SubTask {
  id: string;
  name: string;
  description: string;
  estimated_complexity: number;
  dependencies: string[];
  can_parallelize: boolean;
  status: string;
}

interface TaskGraphData {
  nodes: SubTask[];
  edges: { from: string; to: string }[];
  execution_order: string[][];
  critical_path: string[];
}

interface GraphViewProps {
  taskId: string;
}

const STATUS_COLORS: Record<string, string> = {
  pending: 'border-gray-600 bg-gray-800 text-gray-300',
  in_debate: 'border-blue-500 bg-blue-900/50 text-blue-200',
  resolved: 'border-green-500 bg-green-900/50 text-green-200',
  executing: 'border-yellow-500 bg-yellow-900/50 text-yellow-200 animate-pulse',
  done: 'border-green-400 bg-green-800/50 text-green-100',
};

export function GraphView({ taskId }: GraphViewProps) {
  const [graph, setGraph] = useState<TaskGraphData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!taskId) return;
    setLoading(true);
    fetch(`/api/task/${taskId}/graph`)
      .then(r => r.json())
      .then(data => {
        if (!data.error) setGraph(data);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [taskId]);

  if (loading) {
    return (
      <div className="bg-gray-900 rounded-xl p-6 border border-gray-700 flex items-center justify-center h-48">
        <div className="text-gray-500">Building task graph...</div>
      </div>
    );
  }

  if (!graph) {
    return (
      <div className="bg-gray-900 rounded-xl p-6 border border-gray-700 flex items-center justify-center h-48">
        <div className="text-gray-500">Graph not available yet</div>
      </div>
    );
  }

  const criticalSet = new Set(graph.critical_path);

  return (
    <div className="bg-gray-900 rounded-xl p-4 border border-gray-700">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <GitBranch className="text-green-400" size={18} />
          <h3 className="font-bold text-white">Task Graph</h3>
        </div>
        <div className="flex gap-4 text-xs text-gray-500">
          <span><span className="text-green-400">{graph.nodes.length}</span> subtasks</span>
          <span><span className="text-blue-400">{graph.execution_order.length}</span> parallel groups</span>
          <span><span className="text-red-400">{graph.critical_path.length}</span> critical path</span>
        </div>
      </div>

      {/* Execution groups (columns) */}
      <div className="flex gap-3 overflow-x-auto pb-2">
        {graph.execution_order.map((group, groupIdx) => (
          <div key={groupIdx} className="flex flex-col gap-2 min-w-[160px]">
            <div className="text-xs text-gray-500 text-center">
              Group {groupIdx + 1}
              {groupIdx === 0 && ' (start)'}
              {groupIdx === graph.execution_order.length - 1 && ' (end)'}
            </div>
            {group.map(subtaskId => {
              const node = graph.nodes.find(n => n.id === subtaskId);
              if (!node) return null;
              const isCritical = criticalSet.has(subtaskId);
              const statusColor = STATUS_COLORS[node.status] ?? STATUS_COLORS.pending;

              return (
                <div
                  key={subtaskId}
                  className={`rounded-lg p-2 border text-xs ${statusColor} ${isCritical ? 'ring-1 ring-red-500' : ''}`}
                  title={node.description}
                >
                  <div className="font-medium truncate">{node.name}</div>
                  <div className="flex items-center gap-2 mt-1 text-xs opacity-70">
                    <span className="flex items-center gap-1">
                      <Cpu size={10} />
                      {node.estimated_complexity}/10
                    </span>
                    {node.can_parallelize && (
                      <span className="text-green-400">‖ parallel</span>
                    )}
                    {isCritical && (
                      <span className="text-red-400">⚡ critical</span>
                    )}
                  </div>
                  {node.dependencies.length > 0 && (
                    <div className="mt-1 opacity-60">
                      deps: {node.dependencies.join(', ')}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {/* Legend */}
      <div className="flex gap-3 mt-3 pt-3 border-t border-gray-700">
        {Object.entries(STATUS_COLORS).map(([status, color]) => (
          <div key={status} className="flex items-center gap-1">
            <div className={`w-3 h-3 rounded border ${color}`} />
            <span className="text-xs text-gray-500">{status}</span>
          </div>
        ))}
        <div className="flex items-center gap-1">
          <div className="w-3 h-3 rounded border border-gray-600 ring-1 ring-red-500" />
          <span className="text-xs text-gray-500">critical path</span>
        </div>
      </div>
    </div>
  );
}

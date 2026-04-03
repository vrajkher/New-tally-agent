import { useEffect, useState } from 'react';
import { Swords, TrendingUp, AlertTriangle, CheckCircle, GitFork } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';

interface Solution {
  id: string;
  score: number;
  author_role: string;
  content_preview: string;
  endorsements: number;
  challenges: number;
}

interface ArenaResult {
  subtask_id: string;
  speed_rounds: number;
  depth_rounds: number;
  solutions_proposed: number;
  pollination_count: number;
  combined_winner: Solution | null;
}

interface ArenaEvent {
  type: string;
  data: unknown;
  timestamp: string;
}

interface ArenaViewProps {
  taskId: string;
  events: ArenaEvent[];
}

export function ArenaView({ taskId, events }: ArenaViewProps) {
  const [arenaData, setArenaData] = useState<ArenaResult[]>([]);
  const [activeTab, setActiveTab] = useState<'overview' | 'events'>('overview');

  useEffect(() => {
    if (!taskId) return;
    fetch(`/api/task/${taskId}/arena`)
      .then(r => r.json())
      .then(data => setArenaData(data.arena_results ?? []))
      .catch(() => {});
  }, [taskId, events.length]); // Refresh when new events arrive

  const chartData = arenaData.map(r => ({
    name: r.subtask_id.slice(0, 10),
    speed: r.speed_rounds,
    depth: r.depth_rounds,
    solutions: r.solutions_proposed,
    pollinations: r.pollination_count,
  }));

  const arenaEvents = events.filter(e =>
    ['round:end', 'solution:eliminated', 'cross:pollinate', 'challenge:raised'].includes(e.type)
  ).slice(-20);

  return (
    <div className="bg-gray-900 rounded-xl p-4 border border-gray-700">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Swords className="text-orange-400" size={18} />
          <h3 className="font-bold text-white">Dual Arena</h3>
        </div>
        <div className="flex gap-1">
          {(['overview', 'events'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-3 py-1 text-xs rounded ${
                activeTab === tab
                  ? 'bg-orange-700 text-white'
                  : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {activeTab === 'overview' && (
        <>
          {chartData.length > 0 && (
            <div className="h-36 mb-4">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <XAxis dataKey="name" tick={{ fill: '#9ca3af', fontSize: 11 }} />
                  <YAxis tick={{ fill: '#9ca3af', fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{ background: '#1f2937', border: '1px solid #374151', color: '#f3f4f6' }}
                  />
                  <Bar dataKey="speed" fill="#3b82f6" name="Speed rounds" />
                  <Bar dataKey="depth" fill="#8b5cf6" name="Depth rounds" />
                  <Bar dataKey="solutions" fill="#10b981" name="Solutions" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="space-y-2 max-h-48 overflow-y-auto">
            {arenaData.map(result => (
              <div key={result.subtask_id} className="bg-gray-800 rounded-lg p-3">
                <div className="flex justify-between items-start mb-2">
                  <span className="text-xs text-gray-400">{result.subtask_id}</span>
                  <div className="flex gap-3 text-xs text-gray-500">
                    <span className="text-blue-400">⚡ {result.speed_rounds}r</span>
                    <span className="text-purple-400">🔬 {result.depth_rounds}r</span>
                    <span className="text-green-400">💡 {result.solutions_proposed}</span>
                    <span className="text-yellow-400">🔀 {result.pollination_count}</span>
                  </div>
                </div>
                {result.combined_winner && (
                  <div className="border-t border-gray-700 pt-2">
                    <div className="flex items-center gap-2 mb-1">
                      <CheckCircle size={12} className="text-green-400" />
                      <span className="text-xs text-green-400 font-medium">
                        Winner: {result.combined_winner.author_role} (score: {result.combined_winner.score})
                      </span>
                    </div>
                    <p className="text-xs text-gray-400 line-clamp-2">
                      {result.combined_winner.content_preview}
                    </p>
                    <div className="flex gap-3 mt-1 text-xs text-gray-500">
                      <span>👍 {result.combined_winner.endorsements} endorsements</span>
                      <span>⚠️ {result.combined_winner.challenges} challenges</span>
                    </div>
                  </div>
                )}
              </div>
            ))}
            {arenaData.length === 0 && (
              <div className="text-center text-gray-500 text-sm py-8">
                Arena hasn't started yet...
              </div>
            )}
          </div>
        </>
      )}

      {activeTab === 'events' && (
        <div className="space-y-1 max-h-80 overflow-y-auto">
          {arenaEvents.length === 0 && (
            <div className="text-center text-gray-500 text-sm py-8">No arena events yet...</div>
          )}
          {arenaEvents.map((event, i) => (
            <div key={i} className="flex items-start gap-2 text-xs py-1 border-b border-gray-800">
              <span className="text-gray-600 shrink-0">
                {new Date(event.timestamp).toLocaleTimeString()}
              </span>
              {event.type === 'solution:eliminated' && <AlertTriangle size={12} className="text-red-400 mt-0.5 shrink-0" />}
              {event.type === 'cross:pollinate' && <GitFork size={12} className="text-yellow-400 mt-0.5 shrink-0" />}
              {event.type === 'round:end' && <TrendingUp size={12} className="text-blue-400 mt-0.5 shrink-0" />}
              <span className={`
                ${event.type === 'solution:eliminated' ? 'text-red-300' : ''}
                ${event.type === 'cross:pollinate' ? 'text-yellow-300' : ''}
                ${event.type === 'round:end' ? 'text-blue-300' : ''}
                ${!['solution:eliminated','cross:pollinate','round:end'].includes(event.type) ? 'text-gray-400' : ''}
              `}>
                {event.type}: {JSON.stringify(event.data).slice(0, 80)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

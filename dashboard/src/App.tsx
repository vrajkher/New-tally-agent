import { useState, useEffect, useCallback } from 'react';
import { TaskInput } from './components/TaskInput.js';
import { SwarmView } from './components/SwarmView.js';
import { ArenaView } from './components/ArenaView.js';
import { GraphView } from './components/GraphView.js';
import { GodsEye } from './components/GodsEye.js';
import { CostDashboard } from './components/CostDashboard.js';
import { useWebSocket, WsMessage } from './hooks/useWebSocket.js';
import { Activity, Zap } from 'lucide-react';

type Tab = 'task' | 'graph' | 'swarm' | 'arena' | 'gods-eye' | 'cost';

interface GodsEyeState {
  current_phase: string;
  agents_active: number;
  cost_so_far: number;
  estimated_remaining_cost: number;
  time_elapsed_ms: number;
  injected_requirements: string[];
  paused: boolean;
}

interface ArenaEvent {
  type: string;
  data: unknown;
  timestamp: string;
}

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'task', label: 'Task', icon: '🎯' },
  { id: 'graph', label: 'Graph', icon: '🕸️' },
  { id: 'swarm', label: 'Swarm', icon: '🐝' },
  { id: 'arena', label: 'Arena', icon: '⚔️' },
  { id: 'gods-eye', label: "God's Eye", icon: '👁️' },
  { id: 'cost', label: 'Cost', icon: '💰' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<Tab>('task');
  const [taskId, setTaskId] = useState<string | null>(null);
  const [godsEyeState, setGodsEyeState] = useState<GodsEyeState | null>(null);
  const [arenaEvents, setArenaEvents] = useState<ArenaEvent[]>([]);
  const [costEvents, setCostEvents] = useState<{ cost: number; timestamp: string }[]>([]);

  const handleMessage = useCallback((msg: WsMessage) => {
    if (msg.type === 'state:snapshot') {
      setGodsEyeState(msg.data as GodsEyeState);
    }

    if (['round:end', 'solution:eliminated', 'cross:pollinate', 'challenge:raised'].includes(msg.type)) {
      setArenaEvents(prev => [...prev.slice(-100), { type: msg.type, data: msg.data, timestamp: msg.timestamp }]);
    }

    if (msg.type === 'cost:update') {
      const data = msg.data as { cost_so_far: number };
      setCostEvents(prev => [...prev.slice(-100), { cost: data.cost_so_far, timestamp: msg.timestamp }]);
    }

    if (msg.type === 'phase:changed') {
      const data = msg.data as { to: string };
      setGodsEyeState(prev => prev ? { ...prev, current_phase: data.to } : null);
    }
  }, []);

  const { connected, send } = useWebSocket({ taskId, onMessage: handleMessage });

  // Poll state periodically
  useEffect(() => {
    if (!taskId) return;
    const poll = async () => {
      try {
        const res = await fetch(`/api/task/${taskId}`);
        if (res.ok) {
          const data = await res.json();
          setGodsEyeState(data);
        }
      } catch {}
    };
    poll();
    const interval = setInterval(poll, 8000);
    return () => clearInterval(interval);
  }, [taskId]);

  const handleTaskStarted = (id: string) => {
    setTaskId(id);
    setArenaEvents([]);
    setCostEvents([]);
    setGodsEyeState(null);
    setActiveTab('graph');
  };

  return (
    <div className="min-h-screen bg-gray-950">
      {/* Header */}
      <header className="bg-gray-900 border-b border-gray-700 px-6 py-3">
        <div className="flex items-center justify-between max-w-7xl mx-auto">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 text-xl font-bold text-white">
              <Zap className="text-yellow-400" size={22} />
              SwarmExecutor
            </div>
            <span className="text-xs text-gray-500 border border-gray-700 px-2 py-0.5 rounded">
              MiroFish × OpenClaw
            </span>
          </div>

          <div className="flex items-center gap-3">
            {taskId && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-gray-500">task:</span>
                <span className="text-blue-400 font-mono">{taskId}</span>
              </div>
            )}
            <div className={`flex items-center gap-1 text-xs ${connected ? 'text-green-400' : 'text-red-400'}`}>
              <Activity size={12} />
              {connected ? 'live' : 'disconnected'}
            </div>
            {godsEyeState && (
              <span className="text-xs bg-gray-800 border border-gray-600 px-2 py-1 rounded capitalize text-blue-300">
                {godsEyeState.current_phase}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Tabs */}
      <nav className="bg-gray-900 border-b border-gray-800 px-6">
        <div className="flex gap-1 max-w-7xl mx-auto">
          {TABS.map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              disabled={tab.id !== 'task' && !taskId}
              className={`px-4 py-2.5 text-sm border-b-2 transition-colors ${
                activeTab === tab.id
                  ? 'border-blue-500 text-white'
                  : 'border-transparent text-gray-500 hover:text-gray-300 disabled:opacity-30 disabled:cursor-not-allowed'
              }`}
            >
              <span className="mr-1.5">{tab.icon}</span>
              {tab.label}
            </button>
          ))}
        </div>
      </nav>

      {/* Main content */}
      <main className="max-w-7xl mx-auto px-6 py-6">
        {activeTab === 'task' && (
          <div className="max-w-2xl mx-auto">
            <TaskInput onTaskStarted={handleTaskStarted} />
          </div>
        )}

        {activeTab === 'graph' && taskId && (
          <GraphView taskId={taskId} />
        )}

        {activeTab === 'swarm' && taskId && (
          <SwarmView taskId={taskId} />
        )}

        {activeTab === 'arena' && taskId && (
          <ArenaView taskId={taskId} events={arenaEvents} />
        )}

        {activeTab === 'gods-eye' && taskId && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <GodsEye taskId={taskId} state={godsEyeState} onSend={send} />
            <div className="space-y-4">
              <div className="bg-gray-900 rounded-xl p-4 border border-gray-700">
                <h3 className="font-bold text-white mb-3 text-sm">Event Log</h3>
                <div className="space-y-1 max-h-96 overflow-y-auto">
                  {arenaEvents.slice().reverse().map((e, i) => (
                    <div key={i} className="text-xs text-gray-400 border-b border-gray-800 pb-1">
                      <span className="text-gray-600">{new Date(e.timestamp).toLocaleTimeString()}</span>
                      {' '}<span className="text-blue-400">{e.type}</span>
                      {' '}{JSON.stringify(e.data).slice(0, 60)}
                    </div>
                  ))}
                  {arenaEvents.length === 0 && (
                    <div className="text-gray-600 text-center py-4">No events yet</div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'cost' && taskId && (
          <div className="max-w-xl">
            <CostDashboard taskId={taskId} costEvents={costEvents} />
          </div>
        )}
      </main>
    </div>
  );
}

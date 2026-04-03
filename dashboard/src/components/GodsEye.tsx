import { useState } from 'react';
import { Eye, Send, Pause, Play, XCircle, PlusCircle, MessageSquare } from 'lucide-react';

interface GodsEyeState {
  current_phase: string;
  agents_active: number;
  cost_so_far: number;
  estimated_remaining_cost: number;
  time_elapsed_ms: number;
  injected_requirements: string[];
  paused: boolean;
}

interface GodsEyeProps {
  taskId: string;
  state: GodsEyeState | null;
  onSend: (type: string, data: unknown) => void;
}

export function GodsEye({ taskId, state, onSend }: GodsEyeProps) {
  const [agentId, setAgentId] = useState('');
  const [question, setQuestion] = useState('');
  const [requirement, setRequirement] = useState('');
  const [agentResponse, setAgentResponse] = useState('');
  const [loadingQuery, setLoadingQuery] = useState(false);
  const [activeSection, setActiveSection] = useState<'query' | 'inject' | 'control'>('control');

  const queryAgent = async () => {
    if (!agentId || !question) return;
    setLoadingQuery(true);
    try {
      const res = await fetch(`/api/task/${taskId}/gods-eye/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agent_id: agentId, question }),
      });
      const data = await res.json();
      setAgentResponse(data.response ?? 'No response');
    } catch {
      setAgentResponse('Error querying agent');
    } finally {
      setLoadingQuery(false);
    }
  };

  const injectRequirement = async () => {
    if (!requirement) return;
    await fetch(`/api/task/${taskId}/gods-eye/inject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requirement }),
    });
    setRequirement('');
  };

  const control = async (action: 'pause' | 'resume') => {
    await fetch(`/api/task/${taskId}/gods-eye/${action}`, { method: 'POST' });
  };

  const formatTime = (ms: number): string => {
    const s = Math.floor(ms / 1000);
    const m = Math.floor(s / 60);
    return m > 0 ? `${m}m ${s % 60}s` : `${s}s`;
  };

  return (
    <div className="bg-gray-900 rounded-xl p-4 border border-gray-700">
      <div className="flex items-center gap-2 mb-4">
        <Eye className="text-purple-400" size={18} />
        <h3 className="font-bold text-white">God's Eye Controller</h3>
        {state?.paused && (
          <span className="text-xs bg-yellow-900 text-yellow-300 px-2 py-0.5 rounded border border-yellow-700">
            PAUSED
          </span>
        )}
      </div>

      {/* Status bar */}
      {state && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4 text-xs">
          <div className="bg-gray-800 rounded p-2 text-center">
            <div className="text-gray-500">Phase</div>
            <div className="text-blue-400 font-medium capitalize">{state.current_phase}</div>
          </div>
          <div className="bg-gray-800 rounded p-2 text-center">
            <div className="text-gray-500">Agents</div>
            <div className="text-green-400 font-medium">{state.agents_active}</div>
          </div>
          <div className="bg-gray-800 rounded p-2 text-center">
            <div className="text-gray-500">Cost</div>
            <div className="text-yellow-400 font-medium">${state.cost_so_far.toFixed(4)}</div>
          </div>
          <div className="bg-gray-800 rounded p-2 text-center">
            <div className="text-gray-500">Elapsed</div>
            <div className="text-purple-400 font-medium">{formatTime(state.time_elapsed_ms)}</div>
          </div>
        </div>
      )}

      {/* Section tabs */}
      <div className="flex gap-1 mb-4">
        {(['control', 'query', 'inject'] as const).map(s => (
          <button
            key={s}
            onClick={() => setActiveSection(s)}
            className={`flex-1 text-xs py-1.5 rounded transition-colors ${
              activeSection === s
                ? 'bg-purple-700 text-white'
                : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
            }`}
          >
            {s === 'control' ? '⚙ Control' : s === 'query' ? '💬 Query Agent' : '+ Inject'}
          </button>
        ))}
      </div>

      {activeSection === 'control' && (
        <div className="space-y-3">
          <div className="flex gap-2">
            <button
              onClick={() => control(state?.paused ? 'resume' : 'pause')}
              className={`flex-1 flex items-center justify-center gap-2 py-2 rounded text-sm font-medium transition-colors ${
                state?.paused
                  ? 'bg-green-700 hover:bg-green-600 text-white'
                  : 'bg-yellow-700 hover:bg-yellow-600 text-white'
              }`}
            >
              {state?.paused ? <Play size={14} /> : <Pause size={14} />}
              {state?.paused ? 'Resume' : 'Pause'}
            </button>
          </div>

          {state?.injected_requirements && state.injected_requirements.length > 0 && (
            <div>
              <div className="text-xs text-gray-400 mb-1">Injected Requirements:</div>
              {state.injected_requirements.map((req, i) => (
                <div key={i} className="text-xs bg-blue-900/30 border border-blue-700 rounded p-2 mb-1 text-blue-200">
                  {i + 1}. {req}
                </div>
              ))}
            </div>
          )}

          {state && (
            <div className="text-xs text-gray-500 bg-gray-800 rounded p-2">
              <div>Est. remaining: <span className="text-orange-400">${state.estimated_remaining_cost.toFixed(4)}</span></div>
              <div>Total est: <span className="text-yellow-400">${(state.cost_so_far + state.estimated_remaining_cost).toFixed(4)}</span></div>
            </div>
          )}
        </div>
      )}

      {activeSection === 'query' && (
        <div className="space-y-3">
          <div>
            <label className="text-xs text-gray-400 mb-1 block">Agent ID</label>
            <input
              value={agentId}
              onChange={e => setAgentId(e.target.value)}
              placeholder="agent-abc123..."
              className="w-full bg-gray-800 border border-gray-600 rounded px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-purple-500"
            />
          </div>
          <div>
            <label className="text-xs text-gray-400 mb-1 block">Question</label>
            <textarea
              value={question}
              onChange={e => setQuestion(e.target.value)}
              placeholder="What are your main concerns about the current solution?"
              className="w-full bg-gray-800 border border-gray-600 rounded px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-purple-500 resize-none h-20"
            />
          </div>
          <button
            onClick={queryAgent}
            disabled={loadingQuery || !agentId || !question}
            className="w-full flex items-center justify-center gap-2 bg-purple-700 hover:bg-purple-600 disabled:bg-gray-700 text-white py-2 rounded text-sm transition-colors"
          >
            <MessageSquare size={14} />
            {loadingQuery ? 'Querying...' : 'Ask Agent'}
          </button>
          {agentResponse && (
            <div className="bg-gray-800 rounded p-3 text-xs text-gray-300 max-h-32 overflow-y-auto border border-gray-700">
              <div className="text-purple-400 mb-1 font-medium">Agent Response:</div>
              {agentResponse}
            </div>
          )}
        </div>
      )}

      {activeSection === 'inject' && (
        <div className="space-y-3">
          <div>
            <label className="text-xs text-gray-400 mb-1 block">New Requirement</label>
            <textarea
              value={requirement}
              onChange={e => setRequirement(e.target.value)}
              placeholder="Must work offline&#10;Budget reduced by 50%&#10;Add mobile support..."
              className="w-full bg-gray-800 border border-gray-600 rounded px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 resize-none h-24"
            />
          </div>
          <button
            onClick={injectRequirement}
            disabled={!requirement}
            className="w-full flex items-center justify-center gap-2 bg-blue-700 hover:bg-blue-600 disabled:bg-gray-700 text-white py-2 rounded text-sm transition-colors"
          >
            <PlusCircle size={14} />
            Inject Requirement
          </button>
          <p className="text-xs text-gray-500">
            Requirements are broadcast to all agents in subsequent rounds. Use this to redirect the swarm mid-debate.
          </p>
        </div>
      )}
    </div>
  );
}

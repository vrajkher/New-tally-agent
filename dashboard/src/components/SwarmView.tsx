import { useEffect, useState } from 'react';
import { Users, Brain, Shield, Zap, Target, Eye } from 'lucide-react';

interface Agent {
  id: string;
  name: string;
  role: string;
  model_tier: number;
  expertise: string[];
  assigned_subtasks: string[];
}

interface SwarmViewProps {
  taskId: string;
}

const ROLE_COLORS: Record<string, string> = {
  architect: 'bg-purple-900 border-purple-600 text-purple-200',
  speedcoder: 'bg-blue-900 border-blue-600 text-blue-200',
  security_auditor: 'bg-red-900 border-red-600 text-red-200',
  critic: 'bg-orange-900 border-orange-600 text-orange-200',
  pragmatist: 'bg-green-900 border-green-600 text-green-200',
  specialist: 'bg-cyan-900 border-cyan-600 text-cyan-200',
  optimizer: 'bg-yellow-900 border-yellow-600 text-yellow-200',
  user_advocate: 'bg-pink-900 border-pink-600 text-pink-200',
  contrarian: 'bg-gray-800 border-gray-500 text-gray-200',
};

const ROLE_ICONS: Record<string, React.ComponentType<{ size?: number }>> = {
  architect: Brain,
  security_auditor: Shield,
  speedcoder: Zap,
  optimizer: Target,
  contrarian: Eye,
};

export function SwarmView({ taskId }: SwarmViewProps) {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!taskId) return;
    setLoading(true);
    fetch(`/api/task/${taskId}/swarm`)
      .then(r => r.json())
      .then(data => {
        setAgents(data.agents ?? []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [taskId]);

  const roles = ['all', ...new Set(agents.map(a => a.role))];
  const filtered = filter === 'all' ? agents : agents.filter(a => a.role === filter);

  const roleCounts = agents.reduce((acc, a) => {
    acc[a.role] = (acc[a.role] ?? 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  if (loading) {
    return (
      <div className="bg-gray-900 rounded-xl p-6 border border-gray-700 flex items-center justify-center h-48">
        <div className="text-gray-500">Loading swarm...</div>
      </div>
    );
  }

  return (
    <div className="bg-gray-900 rounded-xl p-4 border border-gray-700">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Users className="text-blue-400" size={18} />
          <h3 className="font-bold text-white">Agent Swarm</h3>
          <span className="text-gray-400 text-sm">({agents.length} agents)</span>
        </div>
        <select
          value={filter}
          onChange={e => setFilter(e.target.value)}
          className="bg-gray-800 border border-gray-600 text-gray-300 text-sm rounded px-2 py-1"
        >
          {roles.map(r => (
            <option key={r} value={r}>
              {r === 'all' ? 'All roles' : `${r} (${roleCounts[r] ?? 0})`}
            </option>
          ))}
        </select>
      </div>

      {/* Role distribution summary */}
      <div className="flex flex-wrap gap-2 mb-4">
        {Object.entries(roleCounts).map(([role, count]) => (
          <span
            key={role}
            className={`text-xs px-2 py-1 rounded border ${ROLE_COLORS[role] ?? 'bg-gray-800 border-gray-600 text-gray-300'}`}
          >
            {role}: {count}
          </span>
        ))}
      </div>

      {/* Agent grid */}
      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2 max-h-64 overflow-y-auto">
        {filtered.map(agent => {
          const Icon = ROLE_ICONS[agent.role] ?? Users;
          const colors = ROLE_COLORS[agent.role] ?? 'bg-gray-800 border-gray-600 text-gray-300';
          return (
            <div
              key={agent.id}
              title={`${agent.name}\n${agent.role}\nTier ${agent.model_tier}\n${agent.expertise.join(', ')}`}
              className={`p-2 rounded border text-center cursor-default transition-transform hover:scale-105 ${colors}`}
            >
              <Icon size={14} className="mx-auto mb-1 opacity-80" />
              <div className="text-xs truncate">{agent.name}</div>
              <div className="text-xs opacity-60">T{agent.model_tier}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

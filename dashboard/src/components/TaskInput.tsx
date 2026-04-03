import React, { useState } from 'react';
import { Play, Loader2, Zap } from 'lucide-react';

interface TaskInputProps {
  onTaskStarted: (taskId: string) => void;
}

export function TaskInput({ onTaskStarted }: TaskInputProps) {
  const [task, setTask] = useState('');
  const [swarmSize, setSwarmSize] = useState(50);
  const [dryRun, setDryRun] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!task.trim()) return;

    setLoading(true);
    setError('');

    try {
      const res = await fetch('/api/task', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task, swarm_size: swarmSize, dry_run: dryRun }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error ?? 'Request failed');
      }

      const data = await res.json();
      onTaskStarted(data.taskId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  };

  const examples = [
    'Build a REST API for a todo app with authentication',
    'Create a React component library with dark mode',
    'Design a microservices architecture for an e-commerce platform',
  ];

  return (
    <div className="bg-gray-900 rounded-xl p-6 border border-gray-700">
      <div className="flex items-center gap-2 mb-4">
        <Zap className="text-yellow-400" size={20} />
        <h2 className="text-lg font-bold text-white">New Swarm Execution</h2>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sm text-gray-400 mb-1">Task Description</label>
          <textarea
            value={task}
            onChange={e => setTask(e.target.value)}
            placeholder="Describe the task you want the swarm to execute..."
            className="w-full bg-gray-800 border border-gray-600 rounded-lg p-3 text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 resize-none h-28"
          />
        </div>

        <div className="flex gap-4">
          <div className="flex-1">
            <label className="block text-sm text-gray-400 mb-1">Swarm Size</label>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min="10"
                max="500"
                step="10"
                value={swarmSize}
                onChange={e => setSwarmSize(Number(e.target.value))}
                className="flex-1 accent-blue-500"
              />
              <span className="text-white font-bold w-12 text-right">{swarmSize}</span>
            </div>
            <div className="flex justify-between text-xs text-gray-500 mt-1">
              <span>10 (fast)</span><span>500 (thorough)</span>
            </div>
          </div>

          <div>
            <label className="block text-sm text-gray-400 mb-1">Mode</label>
            <button
              type="button"
              onClick={() => setDryRun(!dryRun)}
              className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                dryRun
                  ? 'bg-yellow-900 text-yellow-300 border border-yellow-700'
                  : 'bg-green-900 text-green-300 border border-green-700'
              }`}
            >
              {dryRun ? 'Dry Run' : 'Execute'}
            </button>
          </div>
        </div>

        {error && (
          <div className="bg-red-900/50 border border-red-700 text-red-300 rounded-lg p-3 text-sm">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading || !task.trim()}
          className="w-full flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 disabled:text-gray-500 text-white font-bold py-3 rounded-lg transition-colors"
        >
          {loading ? <Loader2 className="animate-spin" size={18} /> : <Play size={18} />}
          {loading ? 'Spawning Swarm...' : 'Launch Swarm'}
        </button>

        <div className="border-t border-gray-700 pt-3">
          <p className="text-xs text-gray-500 mb-2">Examples:</p>
          <div className="space-y-1">
            {examples.map((ex, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setTask(ex)}
                className="w-full text-left text-xs text-gray-400 hover:text-blue-400 truncate transition-colors"
              >
                → {ex}
              </button>
            ))}
          </div>
        </div>
      </form>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { DollarSign, TrendingUp } from 'lucide-react';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, LineChart, Line, XAxis, YAxis } from 'recharts';

interface TierBreakdown {
  calls: number;
  tokens: number;
  cost: number;
}

interface CostData {
  taskId: string;
  totalCost: number;
  totalCalls: number;
  totalTokens: number;
  byTier: {
    tier1?: TierBreakdown;
    tier2?: TierBreakdown;
    tier3?: TierBreakdown;
  };
}

interface CostDashboardProps {
  taskId: string;
  costEvents: { cost: number; timestamp: string }[];
}

const TIER_COLORS = ['#a855f7', '#3b82f6', '#10b981'];
const TIER_LABELS = ['Tier 1 (Premium)', 'Tier 2 (Mid)', 'Tier 3 (Economy)'];

export function CostDashboard({ taskId, costEvents }: CostDashboardProps) {
  const [costData, setCostData] = useState<CostData | null>(null);

  useEffect(() => {
    if (!taskId) return;
    const fetchCost = () => {
      fetch(`/api/task/${taskId}/cost`)
        .then(r => r.json())
        .then(data => {
          if (!data.error) setCostData(data);
        })
        .catch(() => {});
    };

    fetchCost();
    const interval = setInterval(fetchCost, 5000);
    return () => clearInterval(interval);
  }, [taskId]);

  const pieData = costData ? [
    { name: TIER_LABELS[0], value: costData.byTier.tier1?.cost ?? 0 },
    { name: TIER_LABELS[1], value: costData.byTier.tier2?.cost ?? 0 },
    { name: TIER_LABELS[2], value: costData.byTier.tier3?.cost ?? 0 },
  ].filter(d => d.value > 0) : [];

  const lineData = costEvents.slice(-30).map((e, i) => ({
    i,
    cost: e.cost,
    time: new Date(e.timestamp).toLocaleTimeString(),
  }));

  return (
    <div className="bg-gray-900 rounded-xl p-4 border border-gray-700">
      <div className="flex items-center gap-2 mb-4">
        <DollarSign className="text-yellow-400" size={18} />
        <h3 className="font-bold text-white">Cost Dashboard</h3>
      </div>

      {costData && (
        <>
          <div className="grid grid-cols-3 gap-2 mb-4 text-center text-xs">
            <div className="bg-gray-800 rounded p-2">
              <div className="text-gray-500">Total Cost</div>
              <div className="text-yellow-400 font-bold text-lg">${costData.totalCost.toFixed(4)}</div>
            </div>
            <div className="bg-gray-800 rounded p-2">
              <div className="text-gray-500">LLM Calls</div>
              <div className="text-blue-400 font-bold text-lg">{costData.totalCalls}</div>
            </div>
            <div className="bg-gray-800 rounded p-2">
              <div className="text-gray-500">Total Tokens</div>
              <div className="text-green-400 font-bold text-lg">{(costData.totalTokens / 1000).toFixed(1)}K</div>
            </div>
          </div>

          <div className="flex gap-4">
            {/* Pie chart */}
            {pieData.length > 0 && (
              <div className="w-32 h-32 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={pieData} dataKey="value" outerRadius={50} innerRadius={25}>
                      {pieData.map((_, i) => (
                        <Cell key={i} fill={TIER_COLORS[i]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{ background: '#1f2937', border: '1px solid #374151', color: '#f3f4f6', fontSize: 11 }}
                      formatter={(v: number) => `$${v.toFixed(4)}`}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}

            {/* Tier breakdown */}
            <div className="flex-1 space-y-1 text-xs">
              {['tier1', 'tier2', 'tier3'].map((tier, i) => {
                const data = costData.byTier[tier as keyof typeof costData.byTier];
                if (!data) return null;
                return (
                  <div key={tier} className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full shrink-0" style={{ background: TIER_COLORS[i] }} />
                    <div className="flex-1">
                      <div className="flex justify-between text-gray-400">
                        <span>T{i + 1}</span>
                        <span>${data.cost.toFixed(4)}</span>
                      </div>
                      <div className="text-gray-600">{data.calls} calls · {(data.tokens / 1000).toFixed(1)}K tok</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* Cost over time */}
      {lineData.length > 1 && (
        <div className="mt-4">
          <div className="flex items-center gap-1 text-xs text-gray-500 mb-2">
            <TrendingUp size={12} />
            Cost over time
          </div>
          <div className="h-20">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={lineData}>
                <XAxis dataKey="time" tick={false} />
                <YAxis tick={{ fill: '#6b7280', fontSize: 10 }} />
                <Tooltip
                  contentStyle={{ background: '#1f2937', border: '1px solid #374151', color: '#f3f4f6', fontSize: 11 }}
                  formatter={(v: number) => `$${v.toFixed(6)}`}
                />
                <Line type="monotone" dataKey="cost" stroke="#f59e0b" dot={false} strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {!costData && (
        <div className="text-center text-gray-500 text-sm py-6">No cost data yet</div>
      )}
    </div>
  );
}

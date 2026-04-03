interface MetricPoint {
  name: string;
  value: number;
  tags: Record<string, string>;
  timestamp: Date;
}

interface TaskMetrics {
  taskId: string;
  startTime: Date;
  endTime?: Date;
  agentsSpawned: number;
  arenaRoundsCompleted: number;
  solutionsProposed: number;
  solutionsEliminated: number;
  debatesCompleted: number;
  crossPollinations: number;
  selfHealingAttempts: number;
  executionSteps: number;
  finalConfidence: number;
}

class MetricsCollector {
  private points: MetricPoint[] = [];
  private taskMetrics: Map<string, TaskMetrics> = new Map();

  record(name: string, value: number, tags: Record<string, string> = {}): void {
    this.points.push({ name, value, tags, timestamp: new Date() });
  }

  initTask(taskId: string): void {
    this.taskMetrics.set(taskId, {
      taskId,
      startTime: new Date(),
      agentsSpawned: 0,
      arenaRoundsCompleted: 0,
      solutionsProposed: 0,
      solutionsEliminated: 0,
      debatesCompleted: 0,
      crossPollinations: 0,
      selfHealingAttempts: 0,
      executionSteps: 0,
      finalConfidence: 0,
    });
  }

  update(taskId: string, updates: Partial<TaskMetrics>): void {
    const current = this.taskMetrics.get(taskId);
    if (!current) return;
    this.taskMetrics.set(taskId, { ...current, ...updates });
  }

  increment(taskId: string, field: keyof TaskMetrics, by: number = 1): void {
    const current = this.taskMetrics.get(taskId);
    if (!current) return;
    const val = current[field];
    if (typeof val === 'number') {
      this.update(taskId, { [field]: val + by } as Partial<TaskMetrics>);
    }
  }

  complete(taskId: string): void {
    const current = this.taskMetrics.get(taskId);
    if (current) {
      this.update(taskId, { endTime: new Date() });
    }
  }

  getTaskMetrics(taskId: string): TaskMetrics | undefined {
    return this.taskMetrics.get(taskId);
  }

  getDurationMs(taskId: string): number | undefined {
    const m = this.taskMetrics.get(taskId);
    if (!m) return undefined;
    const end = m.endTime ?? new Date();
    return end.getTime() - m.startTime.getTime();
  }

  getSummary(taskId: string): Record<string, unknown> {
    const m = this.taskMetrics.get(taskId);
    if (!m) return {};
    return {
      ...m,
      durationMs: this.getDurationMs(taskId),
      startTime: m.startTime.toISOString(),
      endTime: m.endTime?.toISOString(),
    };
  }
}

export const metrics = new MetricsCollector();
export type { TaskMetrics, MetricPoint };

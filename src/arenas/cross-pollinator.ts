import EventEmitter from 'events';
import { Solution } from './speed-arena.js';
import { SpeedArena } from './speed-arena.js';
import { DepthArena } from './depth-arena.js';
import { logger } from '../utils/logger.js';
import { metrics } from '../utils/metrics.js';

/**
 * CrossPollinator bridges the Speed and Depth arenas.
 * Every 3 speed-arena rounds → top solutions → depth arena for deep review.
 * Every 5 depth-arena rounds → approved solutions → back to speed for iteration.
 */
export class CrossPollinator extends EventEmitter {
  private speedArena: SpeedArena;
  private depthArena: DepthArena;
  private taskId: string;
  private pollinationCount = 0;

  constructor(speedArena: SpeedArena, depthArena: DepthArena, taskId: string) {
    super();
    this.speedArena = speedArena;
    this.depthArena = depthArena;
    this.taskId = taskId;

    this.setupListeners();
  }

  private setupListeners(): void {
    let speedRoundCount = 0;
    let depthRoundCount = 0;

    // After every 3 speed rounds → inject top solutions into depth
    this.speedArena.on('round:end', async ({ round }: { round: { round_number: number } }) => {
      speedRoundCount++;
      if (speedRoundCount % 3 === 0) {
        await this.speedToDepth();
      }
    });

    // After every 5 depth rounds → inject approved solutions back to speed
    this.depthArena.on('round:end', async ({ round }: { round: { round_number: number } }) => {
      depthRoundCount++;
      if (depthRoundCount % 5 === 0) {
        await this.depthToSpeed();
      }
    });
  }

  private async speedToDepth(): Promise<void> {
    const topSolutions = this.speedArena.getSortedSolutions().slice(0, 3);

    if (topSolutions.length === 0) return;

    logger.debug('Cross-pollinating: Speed → Depth', {
      count: topSolutions.length,
      taskId: this.taskId,
    });

    this.depthArena.injectSolutions(topSolutions);
    this.pollinationCount++;
    metrics.increment(this.taskId, 'crossPollinations');

    this.emit('cross:pollinate', {
      direction: 'speed→depth',
      solutions: topSolutions.map(s => s.id),
      count: this.pollinationCount,
    });
  }

  private async depthToSpeed(): Promise<void> {
    // Get depth arena's top approved solutions
    const depthTop = this.depthArena.getSortedSolutions().slice(0, 2);

    if (depthTop.length === 0) return;

    logger.debug('Cross-pollinating: Depth → Speed', {
      count: depthTop.length,
      taskId: this.taskId,
    });

    // Re-inject into speed with a synthesis suggestion
    const refinedSolutions: Solution[] = depthTop.map(s => ({
      ...s,
      id: `xp-${s.id}`,
      content: `[Cross-pollinated from deep review]\n${s.content}`,
      score: Math.floor(s.score * 0.8), // Reset slightly to allow re-competition
      status: 'active' as const,
      endorsements: [],
      challenges: [],
    }));

    const speedSolutions = this.speedArena.getSolutions();
    for (const sol of refinedSolutions) {
      if (!speedSolutions.has(sol.id)) {
        speedSolutions.set(sol.id, sol);
        this.emit('cross:pollinate', {
          direction: 'depth→speed',
          solutionId: sol.id,
          originalId: sol.forked_from,
        });
      }
    }

    this.pollinationCount++;
    metrics.increment(this.taskId, 'crossPollinations');
  }

  getPollinationCount(): number {
    return this.pollinationCount;
  }
}

import { exec } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs/promises';
import * as path from 'path';
import { FinalSolution, SubtaskSolution } from './synthesis.js';
import { llmClient } from '../llm/llm-client.js';
import { PROMPTS } from '../llm/prompt-templates.js';
import { config } from '../config.js';
import { logger } from '../utils/logger.js';
import { metrics } from '../utils/metrics.js';
import { costTracker } from '../utils/cost-tracker.js';
import EventEmitter from 'events';

const execAsync = promisify(exec);

export type StepType = 'create_file' | 'run_command' | 'api_call' | 'run_tests';

export interface ExecutionStep {
  type: StepType;
  path?: string;
  description?: string;
  generate_code?: boolean;
  command?: string;
  test_command?: string;
  url?: string;
  method?: string;
  body?: unknown;
}

export interface ExecutionPlan {
  steps: ExecutionStep[];
}

export interface StepResult {
  type: StepType;
  success: boolean;
  path?: string;
  output?: string;
  error?: string;
  duration_ms: number;
}

export interface ExecutionResult {
  success: boolean;
  steps: StepResult[];
  files_created: string[];
  tests_passed: number;
  tests_failed: number;
  execution_time_ms: number;
  total_cost: number;
  self_healing_attempts: number;
}

export class Executor extends EventEmitter {
  private workspace: string;
  private taskId: string;
  private dryRun: boolean;

  constructor(taskId: string, dryRun = true) {
    super();
    this.taskId = taskId;
    this.workspace = path.join(config.execution.workspace, taskId);
    this.dryRun = dryRun;
  }

  async execute(solution: FinalSolution): Promise<ExecutionResult> {
    const startTime = Date.now();
    const steps: StepResult[] = [];
    let selfHealingAttempts = 0;
    let filesCreated: string[] = [];
    let testsPassed = 0;
    let testsFailed = 0;

    logger.info('Execution starting', {
      taskId: this.taskId,
      subtasks: solution.subtask_solutions.length,
      dryRun: this.dryRun,
    });

    if (!this.dryRun) {
      await fs.mkdir(this.workspace, { recursive: true });
    }

    for (const subtaskSolution of solution.subtask_solutions) {
      this.emit('execution:step', {
        type: 'subtask_start',
        subtaskId: subtaskSolution.subtask_id,
        name: subtaskSolution.subtask_name,
      });

      const plan = await this.planExecution(subtaskSolution);
      metrics.increment(this.taskId, 'executionSteps', plan.steps.length);

      for (const step of plan.steps) {
        let result = await this.executeStep(step, subtaskSolution);

        // Self-healing: retry failed steps up to max attempts
        let healAttempt = 0;
        while (!result.success && healAttempt < config.execution.maxSelfHealingAttempts) {
          logger.warn('Step failed, attempting self-healing', {
            step: step.type,
            error: result.error,
            attempt: healAttempt + 1,
          });

          selfHealingAttempts++;
          healAttempt++;
          metrics.increment(this.taskId, 'selfHealingAttempts');

          this.emit('error:occurred', {
            step,
            error: result.error,
            selfHealAttempt: healAttempt,
          });

          const healedStep = await this.selfHeal(step, result.error ?? '', subtaskSolution.solution);
          if (healedStep) {
            result = await this.executeStep(healedStep, subtaskSolution);
          } else {
            break;
          }
        }

        steps.push(result);

        if (result.path) filesCreated.push(result.path);
        if (result.type === 'run_tests') {
          if (result.success) testsPassed++;
          else testsFailed++;
        }

        this.emit('execution:step', { step: result });
      }
    }

    const executionTimeMs = Date.now() - startTime;
    const totalCost = costTracker.getTaskTotal(this.taskId);

    const executionResult: ExecutionResult = {
      success: steps.every(s => s.success),
      steps,
      files_created: filesCreated,
      tests_passed: testsPassed,
      tests_failed: testsFailed,
      execution_time_ms: executionTimeMs,
      total_cost: totalCost,
      self_healing_attempts: selfHealingAttempts,
    };

    logger.info('Execution complete', {
      taskId: this.taskId,
      success: executionResult.success,
      files: filesCreated.length,
      testsPassed,
      testsFailed,
      healingAttempts: selfHealingAttempts,
      durationMs: executionTimeMs,
    });

    this.emit('execution:complete', executionResult);
    return executionResult;
  }

  private async planExecution(subtaskSolution: SubtaskSolution): Promise<ExecutionPlan> {
    try {
      const plan = await llmClient.completeJSON<ExecutionPlan>(
        PROMPTS.EXECUTION_PLAN_SYSTEM,
        PROMPTS.EXECUTION_PLAN_USER(subtaskSolution.solution, subtaskSolution.subtask_name),
        1,
        { taskId: this.taskId, purpose: `execution-plan-${subtaskSolution.subtask_id}` }
      );

      return {
        steps: Array.isArray(plan.steps) ? plan.steps : [],
      };
    } catch (err) {
      logger.warn('Execution planning failed, using minimal plan', {
        subtaskId: subtaskSolution.subtask_id,
        error: err instanceof Error ? err.message : String(err),
      });
      return { steps: [] };
    }
  }

  private async executeStep(
    step: ExecutionStep,
    subtaskSolution: SubtaskSolution
  ): Promise<StepResult> {
    const start = Date.now();

    if (this.dryRun) {
      logger.info(`[DRY RUN] Would execute: ${step.type}`, {
        path: step.path,
        command: step.command,
      });
      return {
        type: step.type,
        success: true,
        path: step.path,
        output: `[DRY RUN] Step simulated: ${step.type}`,
        duration_ms: Date.now() - start,
      };
    }

    try {
      switch (step.type) {
        case 'create_file':
          return await this.createFile(step, subtaskSolution, start);

        case 'run_command':
          return await this.runCommand(step, start);

        case 'run_tests':
          return await this.runTests(step, start);

        case 'api_call':
          return await this.apiCall(step, start);

        default:
          return {
            type: step.type,
            success: false,
            error: `Unknown step type: ${step.type}`,
            duration_ms: Date.now() - start,
          };
      }
    } catch (err) {
      return {
        type: step.type,
        success: false,
        error: err instanceof Error ? err.message : String(err),
        duration_ms: Date.now() - start,
      };
    }
  }

  private async createFile(
    step: ExecutionStep,
    subtaskSolution: SubtaskSolution,
    start: number
  ): Promise<StepResult> {
    if (!step.path) {
      return { type: 'create_file', success: false, error: 'No path specified', duration_ms: Date.now() - start };
    }

    let content: string;

    if (step.generate_code) {
      const filePath = path.join(this.workspace, step.path);
      content = await llmClient.completeSimple(
        PROMPTS.CODE_GENERATION_SYSTEM,
        PROMPTS.CODE_GENERATION_USER({
          filePath: step.path,
          description: step.description ?? '',
          solution: subtaskSolution.solution,
          context: subtaskSolution.subtask_name,
        }),
        1,
        { taskId: this.taskId, purpose: `code-gen-${step.path}` }
      );

      const fullPath = path.join(this.workspace, step.path);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, content, 'utf8');

      return {
        type: 'create_file',
        success: true,
        path: fullPath,
        output: `File created: ${step.path} (${content.length} chars)`,
        duration_ms: Date.now() - start,
      };
    }

    return {
      type: 'create_file',
      success: false,
      error: 'No content generation strategy',
      duration_ms: Date.now() - start,
    };
  }

  private async runCommand(step: ExecutionStep, start: number): Promise<StepResult> {
    if (!step.command) {
      return { type: 'run_command', success: false, error: 'No command specified', duration_ms: Date.now() - start };
    }

    // Security: block dangerous commands
    const blocked = ['rm -rf', 'sudo', 'mkfs', 'dd if=', 'format c:'];
    if (blocked.some(b => step.command!.toLowerCase().includes(b))) {
      return {
        type: 'run_command',
        success: false,
        error: `Command blocked by security policy: ${step.command}`,
        duration_ms: Date.now() - start,
      };
    }

    const { stdout, stderr } = await execAsync(step.command, {
      cwd: this.workspace,
      timeout: 30000,
    });

    return {
      type: 'run_command',
      success: true,
      output: (stdout + stderr).slice(0, 2000),
      duration_ms: Date.now() - start,
    };
  }

  private async runTests(step: ExecutionStep, start: number): Promise<StepResult> {
    const cmd = step.test_command ?? step.command ?? 'npm test';

    try {
      const { stdout, stderr } = await execAsync(cmd, {
        cwd: this.workspace,
        timeout: 60000,
      });
      return {
        type: 'run_tests',
        success: true,
        output: (stdout + stderr).slice(0, 3000),
        duration_ms: Date.now() - start,
      };
    } catch (err: unknown) {
      const execErr = err as { stdout?: string; stderr?: string; message?: string };
      return {
        type: 'run_tests',
        success: false,
        output: ((execErr.stdout ?? '') + (execErr.stderr ?? '')).slice(0, 3000),
        error: execErr.message,
        duration_ms: Date.now() - start,
      };
    }
  }

  private async apiCall(step: ExecutionStep, start: number): Promise<StepResult> {
    if (!step.url) {
      return { type: 'api_call', success: false, error: 'No URL specified', duration_ms: Date.now() - start };
    }

    const response = await fetch(step.url, {
      method: step.method ?? 'GET',
      body: step.body ? JSON.stringify(step.body) : undefined,
      headers: { 'Content-Type': 'application/json' },
    });

    const text = await response.text();
    return {
      type: 'api_call',
      success: response.ok,
      output: text.slice(0, 1000),
      error: response.ok ? undefined : `HTTP ${response.status}`,
      duration_ms: Date.now() - start,
    };
  }

  private async selfHeal(
    failedStep: ExecutionStep,
    error: string,
    originalSolution: string
  ): Promise<ExecutionStep | null> {
    try {
      interface HealResult {
        diagnosis: string;
        fix: string;
        revised_step: ExecutionStep;
      }

      const result = await llmClient.completeJSON<HealResult>(
        PROMPTS.SELF_HEALING_SYSTEM,
        PROMPTS.SELF_HEALING_USER({
          error,
          failedStep: JSON.stringify(failedStep),
          originalSolution,
        }),
        2,
        { taskId: this.taskId, purpose: 'self-healing' }
      );

      logger.info('Self-healing diagnosis', {
        diagnosis: result.diagnosis,
        fix: result.fix,
      });

      return result.revised_step ?? null;
    } catch {
      return null;
    }
  }
}

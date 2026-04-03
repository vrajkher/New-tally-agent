import chalk from 'chalk';

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

interface LogEntry {
  timestamp: string;
  level: LogLevel;
  message: string;
  context?: Record<string, unknown>;
}

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

const LEVEL_COLORS: Record<LogLevel, (s: string) => string> = {
  debug: chalk.gray,
  info: chalk.blue,
  warn: chalk.yellow,
  error: chalk.red,
};

class Logger {
  private level: LogLevel;
  private format: 'json' | 'pretty';

  constructor(level: LogLevel = 'info', format: 'json' | 'pretty' = 'json') {
    this.level = level;
    this.format = format;
  }

  private shouldLog(level: LogLevel): boolean {
    return LEVEL_PRIORITY[level] >= LEVEL_PRIORITY[this.level];
  }

  private formatEntry(entry: LogEntry): string {
    if (this.format === 'json') {
      return JSON.stringify(entry);
    }

    const color = LEVEL_COLORS[entry.level];
    const prefix = `[${entry.timestamp}] ${color(entry.level.toUpperCase().padEnd(5))}`;
    const msg = `${prefix} ${entry.message}`;

    if (entry.context && Object.keys(entry.context).length > 0) {
      return `${msg}\n  ${chalk.gray(JSON.stringify(entry.context, null, 2))}`;
    }

    return msg;
  }

  private log(level: LogLevel, message: string, context?: Record<string, unknown>): void {
    if (!this.shouldLog(level)) return;

    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      message,
      ...(context ? { context } : {}),
    };

    const formatted = this.formatEntry(entry);

    if (level === 'error') {
      console.error(formatted);
    } else {
      console.log(formatted);
    }
  }

  debug(message: string, context?: Record<string, unknown>): void {
    this.log('debug', message, context);
  }

  info(message: string, context?: Record<string, unknown>): void {
    this.log('info', message, context);
  }

  warn(message: string, context?: Record<string, unknown>): void {
    this.log('warn', message, context);
  }

  error(message: string, context?: Record<string, unknown>): void {
    this.log('error', message, context);
  }
}

export const logger = new Logger(
  (process.env.LOG_LEVEL as LogLevel) || 'info',
  (process.env.LOG_FORMAT as 'json' | 'pretty') || 'pretty'
);

export type { LogLevel, LogEntry };

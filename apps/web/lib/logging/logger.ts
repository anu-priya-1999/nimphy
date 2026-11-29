import { redactValue, serializeSafeError, type SafeErrorPayload } from '@nimphy/domain';

export type LogLevel = 'info' | 'warn' | 'error';

export interface RequestLogRecord {
  readonly timestamp: string;
  readonly level: LogLevel;
  readonly event: string;
  readonly correlationId: string;
  readonly method: string;
  readonly route: string;
  readonly status: number;
  readonly durationMs: number;
  readonly userId?: string;
  readonly error?: SafeErrorPayload;
  readonly meta?: Record<string, unknown>;
}

export interface LogSink {
  write(level: LogLevel, line: string): void;
}

const defaultProcessSink: LogSink = {
  write(level: LogLevel, line: string): void {
    const stream = level === 'error' ? process.stderr : process.stdout;
    stream.write(`${line}\n`);
  },
};

export interface AppLogger {
  log(record: RequestLogRecord): void;
}

/**
 * Selects the structured log level from an HTTP status code.
 */
export function selectLogLevelForStatus(status: number): LogLevel {
  if (status >= 500) {
    return 'error';
  }
  if (status >= 400) {
    return 'warn';
  }
  return 'info';
}

/**
 * Creates a lightweight one-line JSON application logger that scrubs optional metadata
 * and error payloads through `@nimphy/domain` centralized redaction.
 */
export function createLogger(sink: LogSink = defaultProcessSink): AppLogger {
  return {
    log(record: RequestLogRecord): void {
      const sanitizedRecord: Record<string, unknown> = {
        timestamp: record.timestamp,
        level: record.level,
        event: record.event,
        correlationId: record.correlationId,
        method: record.method,
        route: record.route,
        status: record.status,
        durationMs: record.durationMs,
      };

      if (record.userId !== undefined) {
        sanitizedRecord['userId'] = record.userId;
      }

      if (record.error !== undefined) {
        sanitizedRecord['error'] =
          record.error instanceof Error
            ? serializeSafeError(record.error)
            : redactValue(record.error);
      }

      if (record.meta !== undefined) {
        sanitizedRecord['meta'] = redactValue(record.meta);
      }

      sink.write(record.level, JSON.stringify(sanitizedRecord));
    },
  };
}

export const appLogger: AppLogger = createLogger();

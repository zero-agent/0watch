/* eslint-disable no-console */

type LogLevel = 'info' | 'warn' | 'error';

interface LogFields {
  [key: string]: unknown;
}

function serializeError(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack,
    };
  }

  return { message: String(error) };
}

export function createLogger(service: string) {
  function write(level: LogLevel, message: string, fields: LogFields = {}): void {
    const payload: Record<string, unknown> = {
      ts: new Date().toISOString(),
      level,
      service,
      msg: message,
    };

    for (const [key, value] of Object.entries(fields)) {
      payload[key] = value instanceof Error ? serializeError(value) : value;
    }

    const line = JSON.stringify(payload);
    if (level === 'error') {
      console.error(line);
      return;
    }

    if (level === 'warn') {
      console.warn(line);
      return;
    }

    console.log(line);
  }

  return {
    info(message: string, fields?: LogFields): void {
      write('info', message, fields);
    },
    warn(message: string, fields?: LogFields): void {
      write('warn', message, fields);
    },
    error(message: string, fields?: LogFields): void {
      write('error', message, fields);
    },
  };
}

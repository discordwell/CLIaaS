import pino from 'pino';

// In the CLI and the MCP server stdout belongs to the answer (cli/env.ts sets this).
const logger = process.env.CLIAAS_CLI
  ? pino({ level: process.env.LOG_LEVEL || 'error' }, pino.destination(2))
  : pino({
    level: process.env.LOG_LEVEL || 'info',
    transport: process.env.NODE_ENV !== 'production'
      ? { target: 'pino-pretty', options: { colorize: true } }
      : undefined,
    timestamp: pino.stdTimeFunctions.isoTime,
  });

export function createLogger(module: string) {
  return logger.child({ module });
}

/** Create a child logger with module name and request correlation ID. */
export function createRequestLogger(module: string, requestId: string) {
  return logger.child({ module, requestId });
}

export default logger;

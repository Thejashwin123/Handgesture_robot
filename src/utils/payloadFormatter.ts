import {
  COMMAND_TO_CODE,
  type PayloadFormat,
  type VehicleCommand
} from '../types/control';

export function formatCommandPayload(
  command: VehicleCommand,
  format: PayloadFormat,
  confidence = 1
): string {
  const code = COMMAND_TO_CODE[command];
  switch (format) {
    case 'ascii':
      return code;
    case 'ascii-newline':
      return `${code}\n`;
    case 'json':
      return `${JSON.stringify({
        cmd: code,
        action: command,
        conf: Number(confidence.toFixed(2)),
        ts: Date.now()
      })}\n`;
  }
}

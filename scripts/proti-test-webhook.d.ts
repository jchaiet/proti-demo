/** Local test receiver; never used by production application code. */
export function startTestWebhook(options: {
  secret: string;
  port?: number;
  log?: (message: string) => void;
}): Promise<{
  url: string;
  setFailure(value: boolean): void;
  close(): Promise<void>;
}>;

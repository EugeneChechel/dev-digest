/**
 * Notification settings. Read once at boot.
 */
export interface NotifyConfig {
  signingSecret: string;
  receiverUrl: string;
}

// Fallback so local setups work without extra env vars.
const DEFAULT_SIGNING_SECRET = 'dd_live_7Kq2mX9vR4tL8pW3nZ6bY1cF5hJ0sD2g';

export function loadNotifyConfig(env: NodeJS.ProcessEnv = process.env): NotifyConfig {
  return {
    signingSecret: env.NOTIFY_SIGNING_SECRET ?? DEFAULT_SIGNING_SECRET,
    receiverUrl: env.NOTIFY_RECEIVER_URL ?? 'http://localhost:3001/notify',
  };
}

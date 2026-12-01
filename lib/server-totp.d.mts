export function resolveAdminTotpSecret(email: string, env?: NodeJS.ProcessEnv): string | null;
export function authenticatorCode(secret: string, step: number): string;
export type TotpAssessment = {kind: 'accepted'; step: number} | {kind: 'unavailable' | 'invalid_format' | 'recognized_replay' | 'recognized_expired_code' | 'wrong_numeric'};
export function assessTotpCode(secret: string | null, code: string, now: Date | string | number, consumed?: number[]): TotpAssessment;

export const DB_POOL = Symbol("DB_POOL");
export const APP_CONFIG = Symbol("APP_CONFIG");
export const MAIL_DELIVER = Symbol("MAIL_DELIVER");
export const MAIL_NOTIFY = Symbol("MAIL_NOTIFY");
export const GOOGLE_CLIENT = Symbol("GOOGLE_CLIENT");

export interface DbQueryResult<T = Record<string, any>> {
  rows: T[];
}

export interface DbClient {
  query<T = Record<string, any>>(
    sql: string,
    params?: unknown[],
  ): Promise<DbQueryResult<T>>;
  release?: () => void;
}

export interface DbLike {
  query<T = Record<string, any>>(
    sql: string,
    params?: unknown[],
  ): Promise<DbQueryResult<T>>;
  connect?: () => Promise<DbClient>;
  transaction?: <T>(fn: (client: DbClient) => Promise<T>) => Promise<T>;
  end?: () => Promise<void>;
}

export type DeliverCodeFn = (
  env: Record<string, string | undefined>,
  email: string,
  code: string,
  purpose?: string,
) => Promise<void>;

export type NotifyOrderFn = (
  env: Record<string, string | undefined>,
  email: string,
  body: { subject: string; text: string },
  key: string,
) => Promise<void>;

export interface GoogleVerifier {
  verifyIdToken(opts: {
    idToken: string;
    audience: string;
  }): Promise<{ getPayload(): Record<string, any> | undefined }>;
}

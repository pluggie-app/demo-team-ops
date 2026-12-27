import { Gateway } from "../core/gateway";

export interface FunctionEnv {
  PLUGGIE_API_URL: string;
  PLUGGIE_FUNCTION_TOKEN: string;
  PLUGGIE_PROJECT_ID: string;
}
export interface FunctionContext {
  waitUntil(work: Promise<unknown>): void;
}

export const gatewayFor = (env: FunctionEnv): Gateway =>
  new Gateway(env.PLUGGIE_API_URL, env.PLUGGIE_FUNCTION_TOKEN);

export const inBackground =
  (ctx: FunctionContext, what: string) =>
  (work: Promise<unknown>): void => {
    ctx.waitUntil(work.catch((err: unknown) => console.error(`${what} failed`, err)));
  };

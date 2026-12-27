import { z } from "zod";
import { buildRequest, type ApiRequest } from "./http";

function withAccept(req: ApiRequest): ApiRequest {
  return { ...req, headers: { ...req.headers, accept: "application/json, text/event-stream" } };
}

/** Builds the requests of one run against one environment; pure, so a test can check each one. */
export function requestsFor(baseUrl: string, appId: string, environment: string) {
  const env = `${baseUrl}/api/manage/v1/apps/${encodeURIComponent(appId)}/environments/${encodeURIComponent(environment)}`;
  const svcUrl = (service: string, path: string) => `${baseUrl}/api/v1/_svc/${service}${path}`;
  const enc = encodeURIComponent;

  return {
    manage: {
      featureOn: (token: string, feature: string): ApiRequest =>
        buildRequest("PUT", `${env}/features/${enc(feature)}`, token, {}),
      mintToken: (token: string, label: string): ApiRequest =>
        buildRequest("POST", `${env}/tokens`, token, { label, scope: "mcp" }),
      revokeToken: (token: string, id: string): ApiRequest =>
        buildRequest("DELETE", `${env}/tokens/${enc(id)}`, token),
      configPlan: (token: string, document: unknown): ApiRequest =>
        buildRequest("POST", `${env}/config/plan`, token, { document }),
      configApply: (token: string, document: unknown, planHash: string): ApiRequest =>
        buildRequest("POST", `${env}/config/apply`, token, { document, planHash, confirm: true }),
    },
    service: {
      create: (token: string, service: string, path: string, body: unknown): ApiRequest =>
        buildRequest("POST", svcUrl(service, path), token, body),
      update: (
        token: string,
        service: string,
        path: string,
        body: unknown,
        method: "PUT" | "PATCH" = "PATCH",
      ): ApiRequest => buildRequest(method, svcUrl(service, path), token, body),
    },
    /** One MCP tool call over JSON-RPC. */
    mcp: (token: string, tool: string, args: Record<string, unknown>): ApiRequest =>
      withAccept(
        buildRequest("POST", `${baseUrl}/api/mcp`, token, {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: tool, arguments: args },
        }),
      ),
  };
}

export const MintedToken = z.object({
  token: z.string().min(1),
  info: z.object({ id: z.string() }),
});
/** A JSON-RPC answer to tools/call; a refused tool still answers 200 with isError set. */
export const McpAnswer = z.looseObject({
  result: z.looseObject({
    isError: z.boolean().optional(),
    content: z.array(z.looseObject({ text: z.string().optional() })).optional(),
  }),
});

export function mcpText(step: string, answer: z.infer<typeof McpAnswer>): string {
  const text = answer.result.content?.[0]?.text ?? "";
  if (answer.result.isError) throw new Error(`${step} refused: ${text.slice(0, 400)}`);
  return text;
}

// 调中台本人接口的客户端。每个请求都带本人密钥；中台的报错原样带回，状态码也保留。
import type { Settings } from "./config.ts";

export class HubError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type Hub = ReturnType<typeof createHub>;

export function createHub(settings: Pick<Settings, "hubUrl" | "ownerKey">, fetchImpl: typeof fetch = fetch) {
  const headers = { authorization: `Bearer ${settings.ownerKey}` };

  async function call(method: string, path: string, body?: unknown, signal?: AbortSignal) {
    let response: Response;
    try {
      response = await fetchImpl(settings.hubUrl + path, {
        method,
        headers: body === undefined ? headers : { ...headers, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: signal ?? AbortSignal.timeout(15_000),
      });
    } catch (error) {
      throw new HubError(502, `连不上中台（${settings.hubUrl}）：${(error as Error).message}`);
    }
    const text = await response.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      throw new HubError(502, `中台回了看不懂的内容（${response.status}）`);
    }
    if (!response.ok) throw new HubError(response.status, data?.error ?? `中台返回 ${response.status}`);
    return data;
  }

  return {
    health: () => call("GET", "/healthz", undefined, AbortSignal.timeout(3_000)),
    state: (before?: number) => call("GET", before ? `/v1/state?before=${before}` : "/v1/state"),
    why: (id: number) => call("GET", `/v1/runs/${id}/why`),
    cancel: (id: number) => call("POST", `/v1/runs/${id}/cancel`, {}),
    answer: (id: number, body: { choice?: number; text?: string }) => call("POST", `/v1/cards/${id}/answer`, body),
    resolve: (id: number, reason: string) => call("POST", `/v1/cards/${id}/resolve`, { reason }),
    /** 原始日志流（SSE），由 feed.ts 读取 */
    stream: (after: number, signal: AbortSignal) =>
      fetchImpl(`${settings.hubUrl}/v1/stream?after=${after}`, { headers, signal }),
  };
}

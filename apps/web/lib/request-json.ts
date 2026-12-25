export class RequestTooLargeError extends Error {}

function parseObject<T>(json: string): T {
  const value: unknown = JSON.parse(json);
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new SyntaxError("Request body must be a JSON object.");
  }
  return value as T;
}

export async function readJsonBodyLimited<T>(request: Request, maxBytes: number): Promise<T> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new RequestTooLargeError("Request body is too large.");
  if (!request.body) return parseObject<T>(await request.text());

  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let json = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new RequestTooLargeError("Request body is too large.");
    }
    json += decoder.decode(value, { stream: true });
  }
  return parseObject<T>(json + decoder.decode());
}

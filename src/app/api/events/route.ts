import { subscribeToRedmineLiveUpdates } from "@/lib/redmine-live";

export async function GET(request: Request) {
  const encoder = new TextEncoder();
  let unsubscribe = () => {};
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let closed = false;
  let streamController:
    | ReadableStreamDefaultController<Uint8Array>
    | undefined;

  const cleanup = () => {
    if (closed) return;
    closed = true;
    unsubscribe();
    if (heartbeat) clearInterval(heartbeat);
    request.signal.removeEventListener("abort", cleanup);
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      streamController = controller;
      unsubscribe = subscribeToRedmineLiveUpdates((event) => {
        if (closed) return;
        const payload = JSON.stringify(event);
        controller.enqueue(
          encoder.encode(`event: ${event.type}\ndata: ${payload}\n\n`),
        );
      });
      heartbeat = setInterval(() => {
        if (!closed) streamController?.enqueue(encoder.encode(": keepalive\n\n"));
      }, 15_000);
      request.signal.addEventListener("abort", cleanup, { once: true });
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Content-Type": "text/event-stream; charset=utf-8",
      "X-Accel-Buffering": "no",
    },
  });
}

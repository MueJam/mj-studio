type MessageListener = (event: MessageEvent) => void;

/** Deterministic in-process port endpoint with synchronous delivery (queues when unobserved). */
export class FakeEndpoint {
  private peer: FakeEndpoint | undefined;
  private readonly listeners = new Set<MessageListener>();
  private readonly queue: unknown[] = [];

  connect(peer: FakeEndpoint): void {
    this.peer = peer;
  }

  postMessage(message: unknown): void {
    this.peer?.enqueue(message);
  }

  addEventListener(type: "message", handler: MessageListener): void {
    if (type !== "message") return;
    this.listeners.add(handler);
    this.flush();
  }

  removeEventListener(type: "message", handler: MessageListener): void {
    if (type !== "message") return;
    this.listeners.delete(handler);
  }

  emit(message: unknown): void {
    this.enqueue(message);
  }

  private enqueue(message: unknown): void {
    if (this.listeners.size === 0) {
      this.queue.push(message);
      return;
    }
    this.dispatch(message);
  }

  private flush(): void {
    // Bounded by queued messages captured before listener registration.
    while (this.listeners.size > 0 && this.queue.length > 0) {
      const next = this.queue.shift();
      this.dispatch(next);
    }
  }

  private dispatch(message: unknown): void {
    for (const listener of [...this.listeners]) {
      listener({ data: message } as MessageEvent);
    }
  }
}

export function createFakePortPair(): { client: FakeEndpoint; worker: FakeEndpoint } {
  const client = new FakeEndpoint();
  const worker = new FakeEndpoint();
  client.connect(worker);
  worker.connect(client);
  return { client, worker };
}

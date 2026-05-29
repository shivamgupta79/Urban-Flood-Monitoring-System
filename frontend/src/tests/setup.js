import '@testing-library/jest-dom';

// jsdom does not implement EventSource — provide a minimal mock so components
// that open SSE connections don't crash in the test environment.
class MockEventSource {
  constructor(url) {
    this.url = url;
    this.readyState = 0; // CONNECTING
    this._listeners = {};
  }

  addEventListener(type, handler) {
    if (!this._listeners[type]) this._listeners[type] = [];
    this._listeners[type].push(handler);
  }

  removeEventListener(type, handler) {
    if (!this._listeners[type]) return;
    this._listeners[type] = this._listeners[type].filter(h => h !== handler);
  }

  dispatchEvent(event) {
    const handlers = this._listeners[event.type] || [];
    handlers.forEach(h => h(event));
  }

  close() {
    this.readyState = 2; // CLOSED
  }

  // Allow tests to simulate incoming events
  _emit(type, data) {
    const event = { type, data: typeof data === 'string' ? data : JSON.stringify(data) };
    const handlers = this._listeners[type] || [];
    handlers.forEach(h => h(event));
    if (type === 'open' && this.onopen) this.onopen(event);
    if (type === 'error' && this.onerror) this.onerror(event);
    if (type === 'message' && this.onmessage) this.onmessage(event);
  }
}

MockEventSource.CONNECTING = 0;
MockEventSource.OPEN = 1;
MockEventSource.CLOSED = 2;

global.EventSource = MockEventSource;

// Mock fetch globally so tests don't make real network requests
global.fetch = vi.fn(() =>
  Promise.resolve({
    ok: true,
    json: () => Promise.resolve({}),
  })
);

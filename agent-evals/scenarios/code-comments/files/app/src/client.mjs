export class FeedError extends Error {
  constructor(message, { status, retryable = true } = {}) {
    super(message);
    this.name = "FeedError";
    this.status = status;
    this.retryable = retryable;
  }
}

export async function fetchFeed(url, { fetchImpl = fetch } = {}) {
  const response = await fetchImpl(url);
  if (!response.ok) {
    throw new FeedError(`feed answered ${response.status}`, { status: response.status, retryable: response.status >= 500 || response.status === 429 });
  }
  return response.json();
}

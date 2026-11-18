/**
 * A runner's failure: `retry` for transient problems (provider 5xx, timeouts) so the worker re-queues the job, and the
 * provider cost already incurred so the global budget stays truthful. Anything else fails the job and refunds it.
 */
export class RunnerError extends Error {
  constructor(
    message: string,
    readonly costUsd = 0,
    readonly retry = false,
  ) {
    super(message);
    this.name = "RunnerError";
  }
}

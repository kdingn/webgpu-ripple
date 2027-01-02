/** 計算中に届いた依頼のうち、最新のものだけを次に計算する */
export class LatestWorker<Request, Result> {
  readonly #worker: Worker;
  #waiting: Request | undefined;
  #isBusy = false;

  constructor(worker: Worker, onResult: (result: Result) => void) {
    this.#worker = worker;
    worker.onmessage = ({ data }: MessageEvent<Result>) => {
      this.#isBusy = false;
      onResult(data);
      this.#postWaiting();
    };
  }

  post(request: Request): void {
    this.#waiting = request;
    this.#postWaiting();
  }

  #postWaiting(): void {
    if (this.#waiting === undefined || this.#isBusy) return;
    this.#isBusy = true;
    this.#worker.postMessage(this.#waiting);
    this.#waiting = undefined;
  }
}

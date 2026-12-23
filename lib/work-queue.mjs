export function createWorkQueue(concurrency = 2, capacity = 96) {
  const pending = new Map();
  const queue = [];
  let active = 0;
  function pump() {
    while (active < concurrency && queue.length) {
      const task = queue.shift();
      active++;
      Promise.resolve().then(task.work).then(task.resolve, task.reject).finally(() => {
        pending.delete(task.key);
        active--;
        pump();
      });
    }
  }
  return {
    run(key, work) {
      if (pending.has(key)) return pending.get(key);
      if (queue.length >= capacity) return Promise.reject(Object.assign(new Error("Thumbnail queue is busy"), { status: 503 }));
      const promise = new Promise((resolve, reject) => queue.push({ key, work, resolve, reject }));
      pending.set(key, promise);
      pump();
      return promise;
    },
    status() { return { active, queued: queue.length, limit: concurrency }; }
  };
}

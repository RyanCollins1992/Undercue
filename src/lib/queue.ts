// Runs async tasks one at a time, in the order they were added. A failed task
// rejects its own promise and does not stop the tasks after it.
export function serialQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return function run<T>(task: () => Promise<T>): Promise<T> {
    const result = tail.then(task);
    tail = result.catch(() => {});
    return result;
  };
}

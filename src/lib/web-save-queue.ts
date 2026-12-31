type FlushOutcome = "saved" | "reloaded";

interface SaveQueueOptions {
  write: (value: string) => Promise<void>;
  isConflict: (error: unknown) => boolean;
  recover: () => Promise<void>;
  onError: (error: unknown) => void;
  delay?: number;
}

/** 合并短时间内的编辑，串行保存；失败的最新草稿只保留在内存里，等待重试。 */
export function createWebSaveQueue({
  write,
  isConflict,
  recover,
  onError,
  delay = 400,
}: SaveQueueOptions) {
  let saved: string | null = null;
  let pending: string | null = null;
  let active: string | null = null;
  let writing: Promise<FlushOutcome> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let needsReload = false;

  function cancelTimer() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }

  async function drain(): Promise<FlushOutcome> {
    if (needsReload) {
      await recover();
      needsReload = false;
      return "reloaded";
    }
    while (pending !== null) {
      const value = pending;
      pending = null;
      active = value;
      try {
        await write(value);
        saved = value;
      } catch (error) {
        if (isConflict(error)) {
          // 排队快照都基于旧版本，不能拿新版本号重放它们。
          pending = null;
          needsReload = true;
          await recover();
          needsReload = false;
          return "reloaded";
        }
        // A lost response can leave the server ahead of the last acknowledged snapshot.
        saved = null;
        pending ??= value;
        throw error;
      } finally {
        active = null;
      }
    }
    return "saved";
  }

  function flush(): Promise<FlushOutcome> {
    cancelTimer();
    if (writing) return writing;
    if (pending === null && !needsReload) return Promise.resolve("saved");
    writing = Promise.resolve()
      .then(drain)
      .finally(() => {
        writing = null;
      });
    return writing;
  }

  function retry() {
    void flush().catch(onError);
  }

  return {
    enqueue(value: string) {
      cancelTimer();
      if (needsReload) return;
      // 改完又撤回原值时取消尚未发送的保存；请求已发出则排队写回原值。
      pending = value === saved && !writing ? null : value;
      if (pending !== null) timer = setTimeout(retry, delay);
    },
    acknowledge(value: string | null) {
      saved = value;
    },
    hasPending: () => pending !== null || writing !== null || needsReload,
    latest: () => pending ?? active ?? saved,
    isRecovering: () => needsReload,
    flush,
    retry,
  };
}

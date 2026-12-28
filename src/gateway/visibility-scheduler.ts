/**
 * v1.42：宿主 hook 内触发的可见性同步调度器。
 * 在 guard/pre-execute 唤醒栈中绝不直接调用宿主 restrict，改为微任务一次合并执行，
 * 避免宿主工具执行管线重入/回环；同一会话条目只需保留一次待执行任务。
 */
const pending = new WeakSet<object>()

export function scheduleVisibilityOnce(
  key: object,
  run: () => void,
  onError?: (err: unknown) => void,
): void {
  if (pending.has(key)) return
  pending.add(key)
  queueMicrotask(() => {
    pending.delete(key)
    try {
      run()
    } catch (err) {
      try {
        onError?.(err)
      } catch {
        // 错误观测自身异常绝不上抛到微任务全局
      }
    }
  })
}

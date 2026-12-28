import { useRef, useState } from 'react';
import { ClientError, generateIdempotencyKey } from '../../../api/client.js';

type Write = (key: string) => Promise<boolean>;
type Failure = { message: string; conflict?: boolean; lineIds?: string[]; retry?: () => Promise<boolean> };

export function useOrderAction(onClose: () => void, onSuccess: () => void, onConflict?: () => void) {
  const [failure, setFailure] = useState<Failure>();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const refresh = !!(failure?.conflict || failure?.retry);

  function close() {
    if (running.current) return;
    onClose();
    if (refresh) onConflict?.();
  }

  async function submit(write: Write) {
    if (running.current || failure?.conflict) return;
    running.current = true;
    setBusy(true);
    const key = generateIdempotencyKey();
    // 未知结果保留首次请求的原始参数和幂等键。
    const send = failure?.retry ?? (() => write(key));
    try {
      if (!await send()) throw new Error('缺少确认结果');
    } catch (err) {
      if (!(err instanceof ClientError) || err.status >= 500 || err.status === 408 || err.code === 'OPERATION_IN_PROGRESS') {
        setFailure({ message: '结果尚未确认，请重试原请求，或关闭后核对原单记录。', retry: send });
      } else {
        const related = err.details?.relatedIds;
        setFailure({
          message: err.message,
          conflict: err.status === 409 || err.code === 'RETURN_EXCEEDS_SOURCE',
          lineIds: Array.isArray(related) ? related.filter((id): id is string => typeof id === 'string') : [],
        });
      }
      return;
    } finally {
      running.current = false;
      setBusy(false);
    }
    onClose();
    onSuccess();
  }

  return {
    failure, submit, locked: busy || refresh, clearError: () => setFailure(undefined),
    modal: {
      open: true, closable: !busy, keyboard: !busy, mask: { closable: false }, confirmLoading: busy,
      onCancel: close, cancelButtonProps: { disabled: busy }, cancelText: refresh ? '关闭并刷新' : '取消',
    },
  };
}

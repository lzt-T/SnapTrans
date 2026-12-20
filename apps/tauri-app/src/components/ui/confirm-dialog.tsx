import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface ConfirmDialogProps {
  /** 是否打开确认弹窗 */
  open: boolean;
  /** 弹窗标题 */
  title: string;
  /** 说明文案 */
  description: string;
  /** 确认按钮文案 */
  confirmLabel: string;
  /** 是否为危险操作（采用玫瑰红主色按钮） */
  destructive?: boolean;
  /** 取消或关闭回调 */
  onCancel: () => void;
  /** 确认回调 */
  onConfirm: () => void;
}

/** 通用轻量化二次确认弹窗，复用极简墨白 Dialog 原语 */
export default function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  destructive = false,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  const { t } = useTranslation();

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="px-5 py-4">
          <DialogDescription className="text-sm leading-relaxed text-[var(--color-ink-secondary)]">
            {description}
          </DialogDescription>
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            onClick={onConfirm}
            className={
              destructive
                ? 'bg-[#e11d48] text-white hover:bg-[#be123c] focus-visible:ring-[#e11d48]/40'
                : undefined
            }
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

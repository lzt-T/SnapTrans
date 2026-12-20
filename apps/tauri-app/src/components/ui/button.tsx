import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { Slot as SlotPrimitive } from 'radix-ui';
import { cn } from '@/lib/utils';

/** 极简墨白按钮变体配置 */
const buttonVariants = cva(
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-strong)] disabled:cursor-not-allowed',
  {
    variants: {
      variant: {
        default:
          'bg-[var(--color-accent)] text-[var(--color-accent-foreground)] hover:bg-[var(--color-accent-hover)] active:scale-[0.98] disabled:border disabled:border-[var(--color-border-strong)] disabled:bg-[var(--color-surface-muted)] disabled:text-[var(--color-ink-muted)] disabled:hover:bg-[var(--color-surface-muted)] disabled:active:scale-100',
        outline:
          'border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)] active:scale-[0.98] disabled:opacity-50',
        subtle:
          'border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-ink-secondary)] hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-subtle)] hover:text-[var(--color-ink)] active:scale-[0.98] disabled:opacity-50',
        ghost:
          'text-[var(--color-ink-secondary)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)] active:scale-[0.98] disabled:opacity-45',
      },
      size: {
        default: 'h-8 px-4 text-sm',
        sm: 'h-7 px-3 text-xs',
        xs: 'h-7 px-2.5 text-xs',
        icon: 'h-8 w-8 rounded-full',
        'icon-sm': 'h-7 w-7 rounded-full',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  /** 是否将样式透传给子元素 */
  asChild?: boolean;
}

/** 通用按钮组件（shadcn/ui 风格，绑定墨白设计令牌） */
function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Comp = asChild ? SlotPrimitive.Root : 'button';
  return <Comp className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

export { Button, buttonVariants };

interface BrandMarkProps {
  /** 图标边长（像素），默认 28 */
  size?: number;
}

/** SnapTrans 取景瞬译品牌标：四角取景框与几何 S，自动随浅/深主题反相 */
export default function BrandMark({ size = 28 }: BrandMarkProps) {
  return (
    <span
      style={{ width: size, height: size }}
      className="flex shrink-0 items-center justify-center rounded-lg bg-[var(--color-accent)] text-[var(--color-accent-foreground)] transition-colors duration-200"
      aria-hidden="true"
    >
      <svg
        width={Math.round(size * 0.68)}
        height={Math.round(size * 0.68)}
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* 四角取景框 */}
        <path
          d="M4 8.5V6C4 4.9 4.9 4 6 4H8.5M15.5 4H18C19.1 4 20 4.9 20 6V8.5M20 15.5V18C20 19.1 19.1 20 18 20H15.5M8.5 20H6C4.9 20 4 19.1 4 18V15.5"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* 中心几何 S */}
        <path
          d="M14.7 9.4C14.7 8.2 13.5 7.4 12 7.4C10.4 7.4 9.3 8.2 9.3 9.4C9.3 10.6 10.3 11.2 12 11.7C13.7 12.2 14.8 12.9 14.8 14.3C14.8 15.6 13.6 16.6 12 16.6C10.3 16.6 9.2 15.7 9.2 14.5"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

import appIcon from '@/assets/app-icon.png';

interface BrandMarkProps {
  /** 图标边长（像素），默认 28 */
  size?: number;
}

/** SnapTrans 光学棱镜品牌标：磨砂瓷白与烟熏曜石双镜片叠加暖琥珀折光 */
export default function BrandMark({ size = 28 }: BrandMarkProps) {
  return (
    <span
      style={{ width: size, height: size }}
      className="relative flex shrink-0 select-none items-center justify-center overflow-hidden rounded-[22.5%] shadow-xs ring-1 ring-inset ring-black/10 dark:shadow-none dark:ring-white/12"
      aria-hidden="true"
    >
      <img
        src={appIcon}
        alt=""
        width={size}
        height={size}
        draggable={false}
        className="block h-full w-full object-cover"
      />
    </span>
  );
}

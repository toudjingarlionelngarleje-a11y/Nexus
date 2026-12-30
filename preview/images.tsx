import type { ImgHTMLAttributes } from 'react';

declare const VENDIAI_PREVIEW_IMAGES: Record<string, string>;

export default function LocalImage({
  src,
  unoptimized: _unoptimized,
  preload,
  ...props
}: ImgHTMLAttributes<HTMLImageElement> & { src: string; unoptimized?: boolean; preload?: boolean }) {
  const data = VENDIAI_PREVIEW_IMAGES[src];
  if (!data) return null;
  return <img {...props} src={data} {...(preload ? { fetchPriority: 'high' } : {})} />;
}

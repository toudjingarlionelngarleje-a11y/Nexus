import type { ReactNode } from 'react';

const art = {
  ads: (
    <>
      <path d="M30 29h20m-20 7h16m-16 7h11" stroke="#9988E8" strokeWidth="2.3" strokeLinecap="round" />
      <path d="M29 49h14" stroke="#D9CFF8" strokeWidth="2.3" strokeLinecap="round" />
    </>
  ),
  product: (
    <>
      <path
        d="m40 25 11 6.3v13L40 51l-11-6.7v-13L40 25Z"
        fill="#F0EAFE"
        stroke="#9F8AEA"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="m29 31.4 11 6.7 11-6.7M40 38v13m-5.5-22 11 6.5"
        stroke="#9F8AEA"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </>
  ),
  results: (
    <path
      d="M40 26c1 6 3.5 8.7 9 10-5.5 1.1-8 4-9 10-1.1-6-3.5-8.9-9-10 5.5-1.3 7.9-4 9-10Zm11 15c.5 3 1.7 4.3 4.5 5-2.8.6-4 2-4.5 5-.6-3-1.8-4.4-4.5-5 2.7-.7 3.9-2 4.5-5Z"
      fill="#B19BF1"
      stroke="#A489EB"
      strokeWidth=".85"
    />
  ),
};

export function EmptyArt({ kind = 'ads' }: { kind?: keyof typeof art }) {
  return (
    <svg className="empty-art" viewBox="0 0 85 76" width="85" height="76" fill="none" aria-hidden="true">
      <circle cx="42.5" cy="38" r="32" fill="#F5F1FF" />
      <circle cx="42.5" cy="38" r="36" stroke="#E9E0FC" strokeDasharray="2.6 3.2" />
      <rect
        x="31"
        y="21"
        width="33"
        height="41"
        rx="5"
        transform="rotate(10 31 21)"
        fill="#ECE4FE"
        stroke="#DDD0FC"
        strokeWidth="1.3"
      />
      <rect x="23" y="18" width="34" height="43" rx="5" fill="white" stroke="#B7A7EF" strokeWidth="1.5" />
      {art[kind]}
      <path
        d="M67 13v11m-5.5-5.5h11M14 48v8m-4-4h8"
        stroke="#A68DEC"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <circle cx="73" cy="49" r="1.7" fill="#BDAAF1" />
    </svg>
  );
}

export function EmptyState({
  title,
  description,
  children,
  kind = 'ads',
  className = '',
}: {
  title: string;
  description: string;
  children?: ReactNode;
  kind?: keyof typeof art;
  className?: string;
}) {
  return (
    <div className={`empty-state ${className}`}>
      <EmptyArt kind={kind} />
      <p className="empty-title">{title}</p>
      <p className="empty-description">{description}</p>
      {children && <div className="empty-action">{children}</div>}
    </div>
  );
}

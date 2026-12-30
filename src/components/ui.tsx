import type { ButtonHTMLAttributes, ReactNode } from 'react';
import Link from 'next/link';
import { ChevronDown, Info } from 'lucide-react';

export type ActionTone = 'primary' | 'secondary' | 'quiet' | 'hero';

export function Action({
  tone = 'primary',
  className = '',
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: ActionTone }) {
  return <button type={type} className={`action action-${tone} ${className}`} {...props} />;
}

export function ActionLink({
  tone = 'primary',
  className = '',
  href,
  prefetch,
  children,
  onClick,
}: {
  tone?: ActionTone;
  className?: string;
  href: string;
  prefetch?: boolean;
  children: ReactNode;
  onClick?: () => void;
}) {
  return (
    <Link href={href} prefetch={prefetch} className={`action action-${tone} ${className}`} onClick={onClick}>
      {children}
    </Link>
  );
}

export function PageHeading({
  title,
  description,
  action,
  eyebrow,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  eyebrow?: string;
}) {
  return (
    <header className="page-heading">
      <div>
        {eyebrow && <p className="eyebrow page-eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="page-description">{description}</p>}
      </div>
      {action && <div className="page-action">{action}</div>}
    </header>
  );
}

export function Notice({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <div id={id} className="notice">
      <Info size={17} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

export function SelectFrame({ children }: { children: ReactNode }) {
  return (
    <div className="select-frame">
      {children}
      <ChevronDown size={16} aria-hidden="true" />
    </div>
  );
}

export function SectionIcon({
  children,
  color = 'violet',
}: {
  children: ReactNode;
  color?: 'violet' | 'blue' | 'green';
}) {
  return (
    <span className={`section-icon section-icon-${color}`} aria-hidden="true">
      {children}
    </span>
  );
}

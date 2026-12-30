import Image from 'next/image';
import Link from 'next/link';

export function Brand({ inverse = false, onClick }: { inverse?: boolean; onClick?: () => void }) {
  return (
    <Link
      className={`brand${inverse ? ' brand-inverse' : ''}`}
      href="/"
      onClick={onClick}
      aria-label="VendiAI"
    >
      <Image src="/icon.svg" alt="" width={37} height={37} unoptimized className="brand-mark" />
      <span>
        Vendi<span className="brand-ai">AI</span>
      </span>
    </Link>
  );
}

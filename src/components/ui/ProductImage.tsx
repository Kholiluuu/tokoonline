import { useState } from 'react';
import { Package } from 'lucide-react';

export function ProductImage({
  src,
  alt,
  className = '',
}: {
  src?: string | null;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#F5EBD7] text-[#795548] select-none ${className}`}
      >
        <Package className="w-8 h-8 stroke-[1.5] mb-2 opacity-70" />
        <span className="font-display text-xs tracking-wider uppercase text-center px-3 opacity-80">
          {alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
